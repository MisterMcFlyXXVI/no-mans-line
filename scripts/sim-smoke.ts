// Headless smoke test: a simple bot plays Stage 1 on both sides, buying
// Tier-4 branches and skills; then every enemy class is stress-tested.
// Usage: npm run simtest
import { Simulation, FIXED_DT } from '../src/engine/Simulation.ts';
import { STAGES } from '../src/data/stages.ts';
import { ENEMY_ORDER, SQUADS } from '../src/data/factions.ts';
import type { EnemyArchetype, FactionId, TowerArchetype } from '../src/types/game.ts';

const PLAN: TowerArchetype[] = ['barracks', 'rapid', 'artillery', 'antitank', 'rapid', 'barracks', 'artillery', 'antitank'];

function play(faction: FactionId, skill: 'idle' | 'bot', branchPick: 0 | 1): void {
  const stage = STAGES[faction];
  const sim = new Simulation(stage);
  const padOrder = stage.pads.map((p, i) => ({ i, x: p.x })).sort((a, b) => a.x - b.x).map((p) => p.i);
  let planIdx = 0;
  let steps = 0;
  const kills: Record<string, number> = {};
  let maxMs = 0;
  sim.callNextWave();
  while (!sim.isOver() && steps < 60 * 60 * 30) {
    if (skill === 'bot' && steps % 30 === 0) {
      const upgradable = sim.towers.filter((x) => sim.upgradeCost(x) !== null);
      if (planIdx < PLAN.length && (planIdx < 5 || upgradable.every((t) => t.tier >= 1))) {
        if (sim.build(padOrder[planIdx], PLAN[planIdx])) planIdx++;
      } else {
        // Focused player: push towers to Tier 4 one at a time, then skills.
        for (const t of sim.towers) {
          if (sim.upgrade(t.id)) break;
          if (sim.canChooseBranch(t)) {
            sim.chooseBranch(t.id, branchPick);
            break;
          }
          if (t.branch >= 0 && (sim.buySkill(t.id, 0) || sim.buySkill(t.id, 1))) break;
          if (t.branch >= 0 && (t.skills[0] < 3 || t.skills[1] < 3)) break;
        }
      }
      if (sim.abilities[0].cooldown === 0 && sim.enemies.length > 6) sim.useAbility(0, sim.enemies[0].pos);
      if (sim.abilities[1].cooldown === 0 && sim.enemies.length > 3) sim.useAbility(1, sim.enemies[0].pos);
    }
    const t0 = performance.now();
    sim.step(FIXED_DT);
    maxMs = Math.max(maxMs, performance.now() - t0);
    for (const e of sim.events) if (e.type === 'death') kills[e.archetype] = (kills[e.archetype] ?? 0) + 1;
    sim.events.length = 0;
    steps++;
  }
  const t4 = sim.towers.filter((t) => t.branch >= 0).map((t) => `${t.def.branches[t.branch].id}[${t.skills.join('')}]`);
  console.log(
    `${faction.padEnd(6)} ${skill.padEnd(4)} b${branchPick} → ${sim.status.padEnd(8)} lives=${sim.lives}/${stage.startLives} gold=${sim.gold} wave=${sim.wave.launched}/${sim.totalWaves} ` +
      `t=${sim.time.toFixed(0)}s maxStep=${maxMs.toFixed(2)}ms T4=${t4.join(',')}`,
  );
  if (skill === 'bot') console.log('   kills', JSON.stringify(kills));
}

/** Spawn each enemy class against a fortified line to exercise every mechanic. */
function gauntlet(faction: FactionId): void {
  const stage = STAGES[faction];
  const sim = new Simulation(stage);
  sim.gold = 1e6;
  const arch: TowerArchetype[] = ['barracks', 'rapid', 'artillery', 'antitank'];
  stage.pads.forEach((_, i) => {
    sim.build(i, arch[i % 4]);
    const t = sim.towerOnPad(i)!;
    sim.upgrade(t.id);
    sim.upgrade(t.id);
    sim.chooseBranch(t.id, (i >> 2) % 2 === 0 ? 0 : 1);
    for (let k = 0; k < 3; k++) {
      sim.buySkill(t.id, 0);
      sim.buySkill(t.id, 1);
    }
  });
  sim.callNextWave();
  sim.wave.spawners = [];
  const evts: Record<string, number> = {};
  const out: string[] = [];
  for (const a of ENEMY_ORDER as EnemyArchetype[]) {
    sim.debugSpawn(a, 0);
    let steps = 0;
    while (sim.enemies.length && steps < 60 * 120 && !sim.isOver()) {
      sim.step(FIXED_DT);
      for (const e of sim.events) {
        const k = e.type === 'shot' ? `shot:${e.kind}` : e.type === 'callout' ? `"${e.text.replace(/\+\d+g.*/, '+g')}"` : e.type;
        evts[k] = (evts[k] ?? 0) + 1;
      }
      sim.events.length = 0;
      steps++;
    }
    out.push(`${a}:${(steps / 60).toFixed(0)}s`);
  }
  console.log(`gauntlet ${faction}: lives=${sim.lives} hazards=${sim.hazards.length} ${out.join(' ')}`);
  console.log('   events', Object.keys(evts).sort().join(' '));
}

/** Attack mode (Campaign I): a bot deploys squads, routes lanes and uses support. */
function assault(strategy: 'spam' | 'combined' | 'idle', route: number): void {
  const sim = new Simulation(STAGES.allied);
  const idx = (id: string) => SQUADS.findIndex((q) => q.id === id);
  let steps = 0;
  let maxMs = 0;
  const deployed: Record<string, number> = {};
  const destroyed: string[] = [];
  sim.setRoute(route);
  if (strategy !== 'idle') sim.deploySquad(idx('rifles'));
  while (!sim.isOver() && steps < 60 * 60 * 10) {
    if (strategy !== 'idle' && steps % 30 === 0) {
      const order = strategy === 'spam' ? ['rifles'] : ['pershing', 'sherman', 'sappers', 'medic', 'rangers', 'halftrack', 'rifles'];
      if (strategy === 'combined' && sim.gold > 500) for (const t of ['skirts', 'sherman76', 'satchel'] as const) sim.buyTech(t);
      for (const id of order) {
        // Keep a reserve for armour unless rich.
        const i = idx(id);
        const reserve = strategy === 'combined' && id !== 'pershing' && id !== 'sherman' ? 270 : 0;
        if (sim.canDeploy(i) && sim.gold - SQUADS[i].cost >= reserve) {
          sim.deploySquad(i);
          deployed[id] = (deployed[id] ?? 0) + 1;
          break;
        }
      }
      const tw = sim.towers[0];
      if (tw && sim.abilities[0].cooldown === 0) sim.useAbility(0, tw.pos);
      const neb = sim.towers.find((t) => t.def.archetype === 'artillery');
      if (neb && sim.abilities[1].cooldown === 0) sim.useAbility(1, neb.pos);
    }
    const t0 = performance.now();
    sim.step(FIXED_DT);
    maxMs = Math.max(maxMs, performance.now() - t0);
    for (const e of sim.events) if (e.type === 'towerDestroyed') destroyed.push(`${e.name}@${sim.time.toFixed(0)}s`);
    sim.events.length = 0;
    steps++;
  }
  console.log(
    `attack ${strategy.padEnd(8)} r${route} → ${sim.status.padEnd(8)} pts=${sim.points}/${sim.stage.attack!.target} t=${sim.time.toFixed(0)}s left=${sim.timer.toFixed(0)}s ` +
      `supplies=${sim.gold.toFixed(0)} towersLeft=${sim.towers.length} maxStep=${maxMs.toFixed(2)}ms`,
  );
  console.log('   deployed', JSON.stringify(deployed), 'destroyed', destroyed.join(', '));
}

play('axis', 'idle', 0);
play('axis', 'bot', 0);
play('axis', 'bot', 1);
gauntlet('axis');
assault('idle', 0);
assault('spam', 0);
assault('combined', 0);
assault('combined', 1);
