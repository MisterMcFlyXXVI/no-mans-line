// Headless smoke test: a simple bot plays Stage 1 on both sides, buying
// Tier-4 branches and skills; then every enemy class is stress-tested.
// Usage: npm run simtest
import { Simulation, FIXED_DT } from '../src/engine/Simulation.ts';
import { STAGES } from '../src/data/stages.ts';
import { ENEMY_ORDER } from '../src/data/factions.ts';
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

for (const f of ['allied', 'axis'] as FactionId[]) {
  play(f, 'idle', 0);
  play(f, 'bot', 0);
  play(f, 'bot', 1);
  gauntlet(f);
}
