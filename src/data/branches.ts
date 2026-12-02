// ─────────────────────────────────────────────────────────────────────────────
// Tier-4 specialisations: two per tower archetype per faction (16 total),
// each with two purchasable skills of three ranks.
// Skill `values` are per-rank magnitudes; Simulation.ts interprets them.
// ─────────────────────────────────────────────────────────────────────────────
import type { BranchId, SkillDef, TowerBranchDef, TowerTierStats } from '../types/game';

const skill = (
  id: string,
  name: string,
  description: string,
  costs: [number, number, number],
  values: [number, number, number],
  unit: string,
): SkillDef => ({ id, name, description, costs, values, unit });

const melee = (range: number, g: NonNullable<TowerTierStats['garrison']>): TowerTierStats => ({
  cost: 0, range, fireInterval: 0, damage: g.damage, damageType: 'melee', armorPierce: 0, projectileSpeed: 0, critChance: 0.1, garrison: g,
});

export const BRANCHES: Record<BranchId, TowerBranchDef> = {
  // ── Allied barracks ──
  rangers: {
    id: 'rangers',
    name: 'Airborne Rangers',
    blurb: '101st ambushers with Garands and Thompsons. Camouflaged — ranged enemies cannot target them until they engage in melee.',
    cost: 280,
    stats: melee(180, { count: 3, hp: 260, damage: [18, 26], attackInterval: 0.7, respawn: 7, armor: 0.3 }),
    skills: [
      skill('ambush', 'Stealth Ambush', 'First strike from camouflage is a critical hit.', [110, 140, 180], [1.8, 2.15, 2.5], '× dmg'),
      skill('bazooka', 'Bazooka Team', 'One Ranger fires M9 rockets at nearby vehicles.', [130, 160, 190], [100, 140, 190], ' dmg'),
    ],
  },
  engineers: {
    id: 'engineers',
    name: 'Combat Engineers',
    blurb: 'Armoured sappers who fortify the lane and hold it.',
    cost: 260,
    stats: melee(180, { count: 3, hp: 340, damage: [10, 15], attackInterval: 1.0, respawn: 9, armor: 0.5 }),
    skills: [
      skill('mines', 'Anti-Tank Mines', 'Plants buried mines on the road: heavy AoE + armour shred.', [120, 150, 180], [130, 180, 240], ' dmg'),
      skill('wire', 'Concertina Wire', 'Razor wire at the rally point: slows 45% and bleeds.', [100, 130, 160], [6, 10, 14], ' dps'),
    ],
  },
  // ── Allied rapid ──
  quad50: {
    id: 'quad50',
    name: 'M16 Quad-50 Halftrack',
    blurb: 'Four .50 cals on a powered turret. Shreds infantry and light armour.',
    cost: 290,
    stats: { cost: 0, range: 185, fireInterval: 0.07, damage: [5, 8], damageType: 'bullet', armorPierce: 0.4, projectileSpeed: 0, critChance: 0.06 },
    skills: [
      skill('tracer', 'Tracer Saturation', 'Every 6th burst ignites the target (burn).', [100, 140, 170], [8, 12, 16], ' dps'),
      skill('flak', 'Flak Shredder', 'Bonus damage to paratroopers, halftracks and light vehicles.', [110, 140, 180], [1.5, 2, 2.5], '×'),
    ],
  },
  suppressor: {
    id: 'suppressor',
    name: 'Suppressor Post',
    blurb: 'Water-cooled Browning built for crowd control.',
    cost: 260,
    stats: { cost: 0, range: 175, fireInterval: 0.12, damage: [7, 10], damageType: 'bullet', armorPierce: 0.25, projectileSpeed: 0, critChance: 0.06 },
    skills: [
      skill('pin', 'Pinning Fire', 'Hits stack Suppression (up to 50% slower move & attack).', [100, 140, 170], [0.04, 0.06, 0.08], '%/hit'),
      skill('hollow', 'Hollow-Point Belt', 'Bonus damage to unarmoured infantry.', [100, 130, 160], [0.15, 0.25, 0.35], '%'),
    ],
  },
  // ── Allied artillery ──
  wp: {
    id: 'wp',
    name: 'White Phosphorus Battery',
    blurb: '"Willie Pete" shells blanket the impact zone in burning chemical smoke.',
    cost: 300,
    stats: { cost: 0, range: 235, fireInterval: 2.6, damage: [42, 62], damageType: 'explosive', armorPierce: 0.6, splash: 70, projectileSpeed: 240, critChance: 0.08 },
    skills: [
      skill('hellfire', 'Lingering Hellfire', 'Leaves a 5s phosphorus pool that burns infantry and strips armour.', [120, 150, 180], [12, 18, 25], ' dps'),
      skill('blind', 'Blinding Smoke', 'Enemies in the cloud miss attacks against blockers.', [100, 140, 170], [0.2, 0.3, 0.4], '% miss'),
    ],
  },
  calliope: {
    id: 'calliope',
    name: 'T34 Calliope',
    blurb: 'Sherman-mounted 60-tube rocket rack. Saturation salvos.',
    cost: 320,
    stats: { cost: 0, range: 245, fireInterval: 3.6, damage: [30, 45], damageType: 'explosive', armorPierce: 0.55, splash: 46, projectileSpeed: 380, critChance: 0.06, salvo: 3 },
    skills: [
      skill('ripple', 'Ripple Salvo', 'More rockets per salvo across a wider spread.', [130, 160, 190], [4, 5, 6], ' rockets'),
      skill('hewar', 'HE Warheads', '+10% blast radius per rank and stuns infantry.', [120, 150, 180], [0.4, 0.8, 1.2], 's stun'),
    ],
  },
  // ── Allied AT ──
  hellcat: {
    id: 'hellcat',
    name: 'M18 Hellcat',
    blurb: 'Fast open-top tank destroyer with high-velocity AP rounds.',
    cost: 320,
    stats: { cost: 0, range: 225, fireInterval: 1.4, damage: [200, 260], damageType: 'ap', armorPierce: 0.92, projectileSpeed: 1300, critChance: 0.12 },
    skills: [
      skill('hvap', 'HVAP Sabot', 'Bonus damage against heavy tanks (Tigers, Panthers).', [140, 170, 200], [1.25, 1.5, 1.75], '×'),
      skill('scoot', 'Shoot & Scoot', 'Rapid reload after scoring a kill.', [110, 140, 180], [2, 3, 4], 's'),
    ],
  },
  sniper: {
    id: 'sniper',
    name: 'Scout Sniper Nest',
    blurb: 'Camouflaged two-man hide with extreme range.',
    cost: 290,
    stats: { cost: 0, range: 330, fireInterval: 2.0, damage: [80, 110], damageType: 'bullet', armorPierce: 0.5, projectileSpeed: 0, critChance: 0.15 },
    skills: [
      skill('hvt', 'High-Value Target', 'Chance per shot to instantly kill infantry. HEADSHOT!', [140, 170, 200], [0.2, 0.3, 0.4], '%'),
      skill('flare', 'Spotter Flare', 'Marks targets: all towers deal +20% damage to them.', [100, 140, 170], [3, 4, 5], 's'),
    ],
  },
  // ── Axis barracks ──
  sturm: {
    id: 'sturm',
    name: 'Sturmtruppen',
    blurb: 'Assault infantry with StG-44s and stick grenades.',
    cost: 280,
    stats: melee(180, { count: 3, hp: 220, damage: [15, 22], attackInterval: 0.8, respawn: 8, armor: 0.25 }),
    skills: [
      skill('grenades', 'Stielhandgranate Volley', 'Throws bundled grenades at approaching squads.', [120, 150, 180], [40, 60, 85], ' dmg'),
      skill('fury', 'Close-Quarters Fury', 'Attack speed rises as squad HP drops.', [100, 140, 170], [0.3, 0.6, 0.9], '% max'),
    ],
  },
  sspioneer: {
    id: 'sspioneer',
    name: 'Waffen-SS Pioneers',
    blurb: 'Heavily armoured combat engineers with demolition gear.',
    cost: 260,
    stats: melee(180, { count: 3, hp: 360, damage: [10, 14], attackInterval: 1.0, respawn: 9, armor: 0.5 }),
    skills: [
      skill('faust', 'Panzerfaust Salvo', 'Fires disposable AT warheads at Shermans and halftracks.', [130, 160, 190], [150, 200, 260], ' dmg'),
      skill('fort', 'Field Fortification', 'Nearby towers gain range; nearby squads are repaired.', [110, 140, 180], [0.05, 0.1, 0.15], '% range'),
    ],
  },
  // ── Axis rapid ──
  twinmg: {
    id: 'twinmg',
    name: 'Twin-MG Bunker',
    blurb: 'Concrete casemate with two synchronised MG-42s.',
    cost: 290,
    stats: { cost: 0, range: 175, fireInterval: 0.075, damage: [4, 6], damageType: 'bullet', armorPierce: 0.3, projectileSpeed: 0, critChance: 0.05 },
    skills: [
      skill('overdrive', 'Cyclic Overdrive', '3-second hyper-speed burst every 10 seconds.', [120, 150, 180], [1.6, 2.2, 3], '× rate'),
      skill('core', 'Depleted Core Rounds', 'Pierce light armour and hit extra enemies in a line.', [110, 140, 180], [1, 2, 3], ' extra'),
    ],
  },
  flamm: {
    id: 'flamm',
    name: 'Flammenwerfer Nest',
    blurb: 'Pressurised flamethrower bunker that incinerates bottlenecks.',
    cost: 270,
    stats: { cost: 0, range: 115, fireInterval: 0.15, damage: [5, 7], damageType: 'fire', armorPierce: 0.6, projectileSpeed: 0, critChance: 0, cone: 26 },
    skills: [
      skill('napalm', 'Napalm Stream', 'Wider cone of fire with heavier burn.', [110, 140, 180], [6, 10, 15], ' dps'),
      skill('panic', 'Panic Routing', 'Burning infantry may flee back down the road.', [100, 140, 170], [0.1, 0.15, 0.2], '%'),
    ],
  },
  // ── Axis artillery ──
  nebel: {
    id: 'nebel',
    name: 'Nebelwerfer Battery',
    blurb: 'Six-barrelled "Screaming Mimi" rocket launcher.',
    cost: 310,
    stats: { cost: 0, range: 245, fireInterval: 4.0, damage: [36, 52], damageType: 'explosive', armorPierce: 0.55, splash: 55, projectileSpeed: 360, critChance: 0.06, salvo: 3 },
    skills: [
      skill('screaming', 'Screaming Barrage', 'Fires a longer ripple of shrieking rockets.', [130, 160, 190], [4, 5, 6], ' rockets'),
      skill('concuss', 'Concussive Shockwave', 'Knocks back and disorients infantry.', [110, 140, 180], [20, 30, 40], 'px'),
    ],
  },
  kanone: {
    id: 'kanone',
    name: '17cm Kanone',
    blurb: 'Massive siege gun firing bunker-buster shells.',
    cost: 330,
    stats: { cost: 0, range: 300, fireInterval: 5.5, damage: [170, 240], damageType: 'explosive', armorPierce: 0.7, splash: 85, projectileSpeed: 260, critChance: 0.08 },
    skills: [
      skill('earthshaker', 'Earthshaker Shell', 'Deep crater and stuns everything in the blast.', [140, 170, 200], [0.8, 1.4, 2.0], 's stun'),
      skill('counter', 'Counter-Battery Range', 'Increases maximum firing range.', [110, 140, 180], [0.12, 0.24, 0.35], '%'),
    ],
  },
  // ── Axis AT ──
  pak43: {
    id: 'pak43',
    name: 'Pak 43 Emplacement',
    blurb: 'Long-barrelled 88mm anti-tank cannon. Pierces any armour.',
    cost: 330,
    stats: { cost: 0, range: 265, fireInterval: 2.2, damage: [260, 330], damageType: 'ap', armorPierce: 0.95, projectileSpeed: 1400, critChance: 0.1 },
    skills: [
      skill('tungsten', 'PzGr. 40 Tungsten Core', 'Ignores armour completely; bonus vs heavy tanks.', [140, 170, 200], [1.4, 1.8, 2.2], '×'),
      skill('optics', 'Zeroed-In Optics', 'Consecutive hits on one target raise crit chance.', [110, 140, 180], [0.05, 0.1, 0.15], '%/shot'),
    ],
  },
  jagdpanther: {
    id: 'jagdpanther',
    name: 'Jagdpanther Ambush',
    blurb: 'Casemate tank destroyer hidden under camouflage netting.',
    cost: 320,
    stats: { cost: 0, range: 235, fireInterval: 1.9, damage: [230, 290], damageType: 'ap', armorPierce: 0.95, projectileSpeed: 1300, critChance: 0.1 },
    skills: [
      skill('firststrike', 'Ambush First-Strike', 'First shot after 4s idle is a massive crit.', [130, 160, 190], [2, 2.5, 3], '× dmg'),
      skill('screen', 'Nebelkerzen Smoke Screen', 'Smoke around nearby blockers grants evasion.', [110, 140, 180], [0.2, 0.3, 0.4], '% evade'),
    ],
  },
};

/** Format a skill value for display. */
export function skillValue(s: SkillDef, rank: number): string {
  const v = s.values[Math.max(0, Math.min(2, rank - 1))];
  if (s.unit.startsWith('%')) return `${Math.round(v * 100)}${s.unit}`;
  return `${v}${s.unit}`;
}
