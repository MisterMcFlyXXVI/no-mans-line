// Headless smoke test: a simple bot plays Stage 1 on both sides.
// Usage: npm run simtest
import { Simulation, FIXED_DT } from '../src/engine/Simulation.ts';
import { STAGES } from '../src/data/stages.ts';
import type { FactionId, TowerArchetype } from '../src/types/game.ts';

const PLAN: TowerArchetype[] = ['barracks', 'rapid', 'artillery', 'antitank', 'rapid', 'barracks', 'artillery', 'antitank'];

function play(faction: FactionId, skill: 'idle' | 'bot'): void {
  const stage = STAGES[faction];
  const sim = new Simulation(stage);
  // Pads ordered by closeness to the exit (left side first).
  const padOrder = stage.pads.map((p, i) => ({ i, x: p.x })).sort((a, b) => a.x - b.x).map((p) => p.i);
  let planIdx = 0;
  let steps = 0;
  const kills: Record<string, number> = {};
  sim.callNextWave();
  while (!sim.isOver() && steps < 60 * 60 * 20) {
    if (skill === 'bot' && steps % 30 === 0) {
      const upgradable = sim.towers.filter((x) => sim.upgradeCost(x) !== null);
      if (planIdx < PLAN.length && (planIdx < 5 || upgradable.every((t) => t.tier >= 1))) {
        if (sim.build(padOrder[planIdx], PLAN[planIdx])) planIdx++;
      } else {
        const t = sim.towers.filter((x) => sim.upgradeCost(x) !== null).sort((a, b) => a.tier - b.tier)[0];
        if (t) sim.upgrade(t.id);
      }
      if (sim.abilities[0].cooldown === 0 && sim.enemies.length > 6) sim.useAbility(0, sim.enemies[0].pos);
      if (sim.abilities[1].cooldown === 0 && sim.enemies.length > 3) sim.useAbility(1, sim.enemies[0].pos);
    }
    if (sim.wave.ready && sim.wave.launched === 0) sim.callNextWave();
    sim.step(FIXED_DT);
    for (const e of sim.events) if (e.type === 'death') kills[e.archetype] = (kills[e.archetype] ?? 0) + 1;
    sim.events.length = 0;
    steps++;
  }
  console.log(
    `${faction.padEnd(6)} ${skill.padEnd(4)} → ${sim.status.padEnd(8)} lives=${sim.lives}/${stage.startLives} gold=${sim.gold} wave=${sim.wave.launched}/${sim.totalWaves} ` +
      `towers=${sim.towers.map((t) => t.def.archetype[0] + (t.tier + 1)).join(',')} t=${sim.time.toFixed(0)}s kills=${JSON.stringify(kills)}`,
  );
}

for (const f of ['allied', 'axis'] as FactionId[]) {
  play(f, 'idle');
  play(f, 'bot');
}
