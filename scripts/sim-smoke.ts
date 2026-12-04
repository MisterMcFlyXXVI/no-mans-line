// Headless smoke test: a simple bot plays Stage 1 on both sides, buying
// Tier-4 branches and skills; then every enemy class is stress-tested.
// Usage: npm run simtest
import { Simulation, FIXED_DT } from '../src/engine/Simulation.ts';
import { ALLIED_STAGES, ALL_STAGES, AXIS_STAGES, STAGES } from '../src/data/stages.ts';
import { ENEMY_ORDER, SQUADS } from '../src/data/factions.ts';
import { HEROES, HERO_XP_STEPS, heroesFor } from '../src/data/heroes.ts';
import type { EnemyArchetype, FactionId, TowerArchetype } from '../src/types/game.ts';

const PLAN: TowerArchetype[] = ['barracks', 'rapid', 'artillery', 'antitank', 'rapid', 'barracks', 'artillery', 'antitank', 'rapid', 'antitank', 'barracks', 'artillery'];

/** Every campaign battlefield must be structurally sound and survive a short bot drill. */
function stageSweep(): void {
  const ids = new Set<string>();
  const fielded = new Set<EnemyArchetype>();
  let attackCount = 0;
  let defendCount = 0;
  for (const stage of ALL_STAGES) {
    if (ids.has(stage.id)) throw new Error(`stages: duplicate id ${stage.id}`);
    ids.add(stage.id);
    if (stage.paths.length < 2) throw new Error(`${stage.id}: needs at least two lanes`);
    if (stage.pads.length < 4) throw new Error(`${stage.id}: too few tower pads`);
    if (!stage.callIcons.length) throw new Error(`${stage.id}: no lane call icons`);
    if (stage.mode === 'attack') {
      attackCount++;
      if (!stage.attack) throw new Error(`${stage.id}: attack stage has no attack config`);
      const cfg = stage.attack;
      if (cfg.fortifications.length < 4) throw new Error(`${stage.id}: too few fortifications`);
      for (const f of cfg.fortifications) {
        if (f.pad < 0 || f.pad >= stage.pads.length) throw new Error(`${stage.id}: fortification pad ${f.pad} out of range`);
      }
      for (const cp of cfg.checkpoints) {
        if (cp.path < 0 || cp.path >= stage.paths.length) throw new Error(`${stage.id}: checkpoint path ${cp.path} out of range`);
      }
      if (cfg.fork) {
        if (!Number.isFinite(cfg.fork.x) || !Number.isFinite(cfg.fork.y)) throw new Error(`${stage.id}: bad fork`);
      }
    } else {
      defendCount++;
      if (!stage.waves.length) throw new Error(`${stage.id}: defend stage has no waves`);
      for (const w of stage.waves) {
        if (!w.groups.length) throw new Error(`${stage.id}: empty wave`);
        for (const g of w.groups) {
          if (g.count < 1) throw new Error(`${stage.id}: empty spawn group`);
          if (g.path < 0 || g.path >= stage.paths.length) throw new Error(`${stage.id}: wave path ${g.path} out of range`);
          fielded.add(g.enemy);
        }
      }
    }

    // Short live drill: build a plug on the left, call a wave, and for attack
    // stages deploy and route a squad. This catches bad paths, pads and configs.
    const sim = new Simulation(stage);
    sim.gold = 1e6;
    if (stage.mode === 'defend') {
      ['barracks', 'rapid', 'artillery', 'antitank'].forEach((arch, i) => {
        if (i < stage.pads.length) sim.build(i, arch as TowerArchetype);
      });
      sim.callNextWave();
    } else {
      sim.setRoute(0);
      for (const id of ['rifles', 'sappers']) {
        const i = SQUADS.findIndex((q) => q.id === id);
        if (i >= 0 && sim.canDeploy(i)) sim.deploySquad(i);
      }
    }
    let steps = 0;
    while (!sim.isOver() && steps < 60 * 20) {
      if (stage.mode === 'defend' && steps % 240 === 0) sim.callNextWave();
      if (stage.mode === 'attack' && steps % 120 === 0) {
        for (const id of ['rangers', 'medic', 'halftrack', 'sherman']) {
          const i = SQUADS.findIndex((q) => q.id === id);
          if (i >= 0 && sim.canDeploy(i)) {
            sim.deploySquad(i);
            break;
          }
        }
        const tw = sim.towers[0];
        if (tw && sim.abilities[0].cooldown === 0) sim.useAbility(0, tw.pos);
      }
      sim.step(FIXED_DT);
      for (const e of sim.enemies) {
        if (!Number.isFinite(e.pos.x) || !Number.isFinite(e.pos.y) || !Number.isFinite(e.hp)) {
          throw new Error(`${stage.id}: non-finite enemy state at ${sim.time.toFixed(1)}s`);
        }
      }
      sim.events.length = 0;
      steps++;
    }
    const role = stage.mode === 'attack' ? 'ATTACK' : 'DEFEND';
    console.log(
      `${role} ${stage.id.padEnd(7)} ${stage.name.replace(/^Stage \d+ — /, '').padEnd(32)} lanes=${stage.paths.length} pads=${stage.pads.length} ` +
        `${stage.mode === 'attack' ? `forts=${stage.attack!.fortifications.length}` : `waves=${stage.waves.length}`} drill=${(steps / 60).toFixed(0)}s`,
    );
  }
  if (attackCount !== ALLIED_STAGES.length || defendCount !== AXIS_STAGES.length || attackCount < 20) throw new Error(`stages: expected ≥20+20, got ${attackCount} attack / ${defendCount} defend`);
  const missing = ENEMY_ORDER.filter((a) => !fielded.has(a));
  if (missing.length) throw new Error(`stages: Axis waves never field ${missing.join(', ')}`);
  console.log(`stages: ${ALL_STAGES.length} battlefields valid (${attackCount} attack / ${defendCount} defend); all 14 enemy classes fielded`);
}

function play(faction: FactionId, skill: 'idle' | 'bot', branchPick: 0 | 1, stage = STAGES[faction], expectWin = false): void {
  const sim = new Simulation(stage);
  const padOrder = stage.pads.map((p, i) => ({ i, x: p.x })).sort((a, b) => a.x - b.x).map((p) => p.i);
  let planIdx = 0;
  let steps = 0;
  const kills: Record<string, number> = {};
  let maxMs = 0;
  sim.callNextWave();
  while (!sim.isOver() && steps < 60 * 60 * 30) {
    if (skill === 'bot' && steps % 30 === 0) {
      if (planIdx < Math.min(PLAN.length, stage.pads.length)) {
        if (sim.build(padOrder[planIdx], PLAN[planIdx])) planIdx++;
      } else {
        // Focused player: anti-tank first for the late armoured waves, then
        // push towers to Tier 4 and train their branch skills.
        const priority: Record<TowerArchetype, number> = { antitank: 0, artillery: 1, rapid: 2, barracks: 3 };
        const upgraded = [...sim.towers].sort((a, b) => priority[a.def.archetype] - priority[b.def.archetype]);
        for (const t of upgraded) {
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
  if (expectWin && sim.status !== 'victory') throw new Error(`${stage.id}: defense bot could not finish the stage (${sim.status})`);
}

/** Hero command auras and Krell's repair pulse actually change the battle state. */
function passiveDrill(): void {
  const lead = (id: 'miller' | 'callahan'): { speed: number; rate: number; range: number } => {
    const sim = new Simulation(STAGES.allied, null, { hero: { id, xp: HERO_XP_STEPS[9] } });
    const h = sim.hero!;
    const squad = sim.debugSpawn('rifleman', 0, 0);
    squad.pos = { x: h.pos.x + 24, y: h.pos.y };
    sim.step(FIXED_DT);
    return { speed: squad.heroSpeed ?? 0, rate: squad.heroRate ?? 0, range: squad.heroRange ?? 0 };
  };
  const miller = lead('miller');
  if (miller.speed <= 0 || miller.rate <= 0) throw new Error(`passives: Miller speed/rate aura missing (${miller.speed}/${miller.rate})`);
  if (miller.range !== 0) throw new Error('passives: Miller should not grant range');
  const callahan = lead('callahan');
  if (callahan.range <= 0 || callahan.rate <= 0) throw new Error(`passives: Callahan range/rate aura missing (${callahan.range}/${callahan.rate})`);

  const smokeSim = new Simulation(STAGES.allied, null, { hero: { id: 'vance', xp: HERO_XP_STEPS[9] } });
  smokeSim.hero!.autoTimer = 0;
  smokeSim.step(FIXED_DT);
  smokeSim.events.length = 0;
  const smoke = (smokeSim as unknown as { heroSmoke: { t: number; evade: number } }).heroSmoke;
  if (smoke.t <= 0 || smoke.evade < 0.29) throw new Error(`passives: Vance smoke rank value missing (${smoke.evade})`);

  const axis = new Simulation(STAGES.axis, null, { hero: { id: 'krell', xp: HERO_XP_STEPS[9] } });
  axis.gold = 1e6;
  if (!axis.build(0, 'barracks')) throw new Error('passives: could not build a test garrison');
  const krell = axis.hero!;
  const tower = axis.towers[0];
  const garrison = axis.soldiers.find((s) => s.towerId === tower.id);
  if (!garrison) throw new Error('passives: test tower has no garrison');
  garrison.state = 'dead';
  garrison.hp = 0;
  garrison.respawnTimer = 30;
  krell.pos = { ...tower.pos };
  krell.autoTimer = 0;
  for (let i = 0; i < 2; i++) {
    axis.step(FIXED_DT);
    axis.events.length = 0;
  }
  if (garrison.state === 'dead') throw new Error('passives: Krell repair pulse did not revive a garrison slot');
  console.log(
    `passives: Miller ${miller.speed.toFixed(2)} speed / ${miller.rate.toFixed(2)} rate, Callahan ${callahan.range.toFixed(2)} range / ${callahan.rate.toFixed(2)} rate, ` +
      `Vance smoke ${smoke.evade.toFixed(2)}, Krell garrison revived`,
  );
}

/** Campaign I: a hero parked at a bunker must be killed by the fortification and medevac. */
function heroThreat(): void {
  const sim = new Simulation(STAGES.allied, null, { hero: { id: 'miller', xp: 0 } });
  const hero = sim.hero!;
  const tower = sim.towers.find((t) => t.def.archetype !== 'barracks') ?? sim.towers[0];
  if (!tower) throw new Error('attack threat: no fortifications on the assault map');
  tower.maxHp = 5000;
  tower.hp = 5000;
  hero.pos = { x: tower.pos.x - 48, y: tower.pos.y + 6 };
  hero.move = null;
  let steps = 0;
  while (hero.alive && steps < 60 * 45) {
    sim.step(FIXED_DT);
    sim.events.length = 0;
    steps++;
  }
  if (hero.alive) throw new Error(`attack threat: hero survived a bunker at ${tower.pos.x.toFixed(0)},${tower.pos.y.toFixed(0)}`);
  if (Math.round(hero.respawnTimer) !== 20) throw new Error(`attack threat: medevac timer ${hero.respawnTimer}`);
  const diedAt = steps / 60;
  let wait = 0;
  while (!hero.alive && wait < 24) {
    sim.step(FIXED_DT);
    wait += FIXED_DT;
  }
  if (!hero.alive) throw new Error('attack threat: hero did not respawn');
  console.log(`attack threat: Miller down at ${diedAt.toFixed(0)}s, medevac=${wait.toFixed(1)}s, respawn hp=${Math.round(hero.hp)}`);
}

/** Every hero: Lv.10 kits, movement orders, manual ability, medevac and respawn. */
function heroDrill(faction: FactionId): void {
  for (const def of heroesFor(faction)) {
    const sim = new Simulation(STAGES[faction], null, { hero: { id: def.id, xp: HERO_XP_STEPS[9] } });
    const hero = sim.hero!;
    if (hero.level !== 10) throw new Error(`${def.id}: expected Lv.10 from 2500 XP, got ${hero.level}`);
    if (hero.abilityRank !== 3 || hero.ranks.some((r) => r !== 3)) throw new Error(`${def.id}: max-level ranks wrong ${hero.ranks.join('/')}`);
    const start = { ...hero.pos };
    if (!sim.heroAt(start)) throw new Error(`${def.id}: heroAt misses its own figure`);
    if (!sim.orderHero({ x: start.x + 70, y: start.y })) throw new Error(`${def.id}: orderHero refused`);
    let steps = 0;
    while (steps < 60 * 3) {
      sim.step(FIXED_DT);
      sim.events.length = 0;
      steps++;
    }
    const moved = Math.hypot(hero.pos.x - start.x, hero.pos.y - start.y) > 20;
    if (!moved) throw new Error(`${def.id}: orderHero did not move the hero`);

    // Put a live target inside the blast and fire the manual ability.
    const target = { x: hero.pos.x + 45, y: hero.pos.y - 10 };
    let targetHp = 1e9;
    let targetId = -1;
    let targetTowerId = -1;
    if (faction === 'axis') {
      const e = sim.debugSpawn('rifleman', 0, Math.max(0, sim.paths[0].nearest(hero.pos).d - 40));
      e.pos = { ...target };
      targetHp = e.hp;
      targetId = e.id;
    } else {
      const tower = sim.towers[0];
      targetHp = tower.hp;
      targetTowerId = tower.id;
      target.x = tower.pos.x;
      target.y = tower.pos.y;
      // Manual ground abilities are range-limited: get within range first.
      hero.pos = { x: tower.pos.x - 80, y: tower.pos.y + 12 };
    }
    if (def.id === 'miller' && sim.useHeroAbility({ x: hero.pos.x + 500, y: hero.pos.y })) throw new Error('miller: ability accepted an out-of-range target');
    const allowed = sim.useHeroAbility(target);
    if (!allowed) throw new Error(`${def.id}: manual ability refused at full charge`);
    let cast = false;
    for (let i = 0; i < 60 * 3; i++) {
      sim.step(FIXED_DT);
      for (const ev of sim.events) if (ev.type === 'heroAbility' && ev.heroId === def.id) cast = true;
      sim.events.length = 0;
    }
    if (!cast) throw new Error(`${def.id}: no heroAbility event emitted`);
    if (hero.abilityCd <= 0) throw new Error(`${def.id}: ability cooldown did not start`);
    if (sim.isOver()) throw new Error(`${def.id}: battle ended during the ability drill`);
    if (def.ability.kind !== 'rally') {
      const dealt =
        faction === 'axis'
          ? !sim.enemies.some((e) => e.id === targetId && e.hp >= targetHp)
          : !sim.towers.some((t) => t.id === targetTowerId) || sim.towers.some((t) => t.id === targetTowerId && t.hp < targetHp);
      if (!dealt) throw new Error(`${def.id}: ability dealt no damage to its target`);
    }

    // Medevac: kill the hero outright, then wait out the 20s respawn.
    const med = new Simulation(STAGES[faction], null, { hero: { id: def.id, xp: 0 } });
    const hurt = med as unknown as { damageHero: (raw: number, pierce: number) => void };
    // Evasive heroes can dodge a single killing blow — keep swinging.
    for (let i = 0; i < 20 && med.hero!.alive; i++) hurt.damageHero(1e6, 1);
    const down = med.hero!;
    if (down.alive || Math.round(down.respawnTimer) !== 20) throw new Error(`${def.id}: medevac timer not 20s (${down.respawnTimer})`);
    let wait = 0;
    while (!down.alive && wait < 24) {
      med.step(FIXED_DT);
      wait += FIXED_DT;
    }
    if (!down.alive) throw new Error(`${def.id}: did not respawn after 20s`);
    if (Math.abs(wait - 20) > 0.6) throw new Error(`${def.id}: respawned at ${wait.toFixed(1)}s, expected 20s`);

    console.log(
      `hero ${def.id.padEnd(8)} ${HEROES[def.id].rank.padEnd(20)} Lv.${hero.level} ranks=${hero.ranks.join('/')} ability=${def.ability.kind}[${hero.abilityRank}] ` +
        `moved=${moved ? 'y' : 'n'} xpThisFight=${Math.round(hero.earnedXp)} medevac=${wait.toFixed(1)}s`,
    );
  }
}

/** Spawn each enemy class against a fortified line to exercise every mechanic. */
function gauntlet(faction: FactionId, stage = STAGES[faction]): void {
  if (faction !== stage.faction) throw new Error(`gauntlet faction/stage mismatch: ${faction}/${stage.id}`);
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
function assault(strategy: 'spam' | 'combined' | 'idle', route: number, stage = STAGES.allied): void {
  const sim = new Simulation(stage);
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
      // Aim support at the strongpoints covering the chosen lane, not always
      // the first bunker on the map (route 1 may be at the far end of the line).
      const lane = sim.paths[route];
      const laneMid = lane?.sample(lane.length * 0.62);
      const nearest = (list: typeof sim.towers) =>
        [...list].sort((a, b) =>
          Math.hypot(a.pos.x - (laneMid?.x ?? 0), a.pos.y - (laneMid?.y ?? 0)) -
          Math.hypot(b.pos.x - (laneMid?.x ?? 0), b.pos.y - (laneMid?.y ?? 0)),
        )[0];
      const tw = nearest(sim.towers);
      if (tw && sim.abilities[0].cooldown === 0) sim.useAbility(0, tw.pos);
      const neb = nearest(sim.towers.filter((t) => t.def.archetype === 'artillery'));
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
    `attack ${stage.id.padEnd(7)} ${strategy.padEnd(8)} r${route} → ${sim.status.padEnd(8)} pts=${sim.points}/${sim.stage.attack!.target} t=${sim.time.toFixed(0)}s left=${sim.timer.toFixed(0)}s ` +
      `supplies=${sim.gold.toFixed(0)} towersLeft=${sim.towers.length} maxStep=${maxMs.toFixed(2)}ms`,
  );
  console.log('   deployed', JSON.stringify(deployed), 'destroyed', destroyed.join(', '));
  if (strategy === 'combined' && sim.status !== 'victory') throw new Error(`${stage.id}: attack bot could not finish route ${route} (${sim.status})`);
}

stageSweep();
heroDrill('allied');
heroDrill('axis');
passiveDrill();
heroThreat();
play('axis', 'idle', 0);
play('axis', 'bot', 0);
play('axis', 'bot', 1);
gauntlet('axis');
gauntlet('axis', AXIS_STAGES[9]);
for (const stage of AXIS_STAGES.slice(1)) play('axis', 'bot', 0, stage, true);
assault('idle', 0);
assault('spam', 0);
assault('combined', 0);
assault('combined', 1);
for (const stage of ALLIED_STAGES.slice(1)) assault('combined', 0, stage);
for (const stage of ALLIED_STAGES.slice(1)) assault('combined', 1, stage);
