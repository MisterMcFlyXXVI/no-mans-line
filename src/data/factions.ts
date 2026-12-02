// ─────────────────────────────────────────────────────────────────────────────
// Faction data: palette, tower rosters, enemy archetypes, abilities, waves.
// All balance numbers live here so the engine stays data-driven.
// ─────────────────────────────────────────────────────────────────────────────
import type {
  AbilityDef,
  EnemyArchetype,
  EnemyDef,
  FactionId,
  TowerArchetype,
  TowerDef,
  WaveDef,
} from '../types/game';

/** Graphic-novel master palette. */
export const PALETTE = {
  olive: '#4A5440',
  oliveLight: '#66704F',
  oliveDark: '#353D2E',
  slate: '#3B4652',
  slateLight: '#56636F',
  mud: '#5C4938',
  mudLight: '#7A644D',
  mudDark: '#43352A',
  parchment: '#E6DEC8',
  parchmentDark: '#C9BE9F',
  ink: '#141413',
  amber: '#FFB020',
  crimson: '#C83228',
  steel: '#5A82A6',
  sand: '#C8B88E',
  sea: '#3E5563',
  concrete: '#8E8A7E',
  heal: '#9BD07A',
} as const;

export interface FactionInfo {
  id: FactionId;
  name: string;
  campaign: string;
  campaignTitle: string;
  tagline: string;
  /** Primary uniform / vehicle tint. */
  uniform: string;
  uniformShade: string;
  accent: string;
  livesLabel: string;
  enemyOf: FactionId;
}

export const FACTIONS: Record<FactionId, FactionInfo> = {
  allied: {
    id: 'allied',
    name: 'Allied Expeditionary Force',
    campaign: 'CAMPAIGN I',
    campaignTitle: 'THE PUSH',
    tagline: 'Allied Offensive — Normandy to the Rhine',
    uniform: '#6E7349',
    uniformShade: '#4F5434',
    accent: PALETTE.steel,
    livesLabel: 'Dog Tags',
    enemyOf: 'axis',
  },
  axis: {
    id: 'axis',
    name: 'Wehrmacht Heer',
    campaign: 'CAMPAIGN II',
    campaignTitle: 'THE WALL',
    tagline: 'Axis Defense — Fortress Europe',
    uniform: '#5F6660',
    uniformShade: '#424844',
    accent: PALETTE.crimson,
    livesLabel: 'Iron Crosses',
    enemyOf: 'allied',
  },
};

export const opposing = (f: FactionId): FactionId => (f === 'allied' ? 'axis' : 'allied');

// ── Towers ──────────────────────────────────────────────────────────────────

const lockedBranches = (a: string, b: string): [TowerDef['branches'][0], TowerDef['branches'][1]] => [
  { id: `${a}`, name: a, blurb: 'Elite branch — arrives in Phase 2.', locked: true },
  { id: `${b}`, name: b, blurb: 'Elite branch — arrives in Phase 2.', locked: true },
];

export const TOWERS: TowerDef[] = [
  // ── Allied ──
  {
    id: 'allied_barracks',
    faction: 'allied',
    archetype: 'barracks',
    name: 'Foxhole Rifle Squad',
    shortName: 'Rifle Squad',
    description: 'Three GIs dig in and physically block infantry on the road.',
    tiers: [
      { cost: 70, range: 150, fireInterval: 0, damage: [3, 6], damageType: 'melee', armorPierce: 0, projectileSpeed: 0, critChance: 0.05,
        garrison: { count: 3, hp: 60, damage: [3, 6], attackInterval: 1.0, respawn: 10, armor: 0 } },
      { cost: 110, range: 160, fireInterval: 0, damage: [6, 9], damageType: 'melee', armorPierce: 0, projectileSpeed: 0, critChance: 0.07,
        garrison: { count: 3, hp: 100, damage: [6, 9], attackInterval: 0.95, respawn: 9, armor: 0.15 } },
      { cost: 160, range: 170, fireInterval: 0, damage: [10, 15], damageType: 'melee', armorPierce: 0, projectileSpeed: 0, critChance: 0.1,
        garrison: { count: 3, hp: 150, damage: [10, 15], attackInterval: 0.9, respawn: 8, armor: 0.3 } },
    ],
    branches: lockedBranches('Screaming Eagles', 'Combat Engineers'),
  },
  {
    id: 'allied_rapid',
    faction: 'allied',
    archetype: 'rapid',
    name: 'M2 .50 Cal Nest',
    shortName: '.50 Cal',
    description: 'Ma Deuce shreds infantry and scuffs light armour.',
    tiers: [
      { cost: 90, range: 150, fireInterval: 0.26, damage: [4, 7], damageType: 'bullet', armorPierce: 0.15, projectileSpeed: 0, critChance: 0.05 },
      { cost: 120, range: 162, fireInterval: 0.22, damage: [6, 10], damageType: 'bullet', armorPierce: 0.25, projectileSpeed: 0, critChance: 0.07 },
      { cost: 160, range: 176, fireInterval: 0.18, damage: [9, 14], damageType: 'bullet', armorPierce: 0.35, projectileSpeed: 0, critChance: 0.09 },
    ],
    branches: lockedBranches('Quad Fifty', 'Browning Pair'),
  },
  {
    id: 'allied_artillery',
    faction: 'allied',
    archetype: 'artillery',
    name: '81mm Mortar Pit',
    shortName: '81mm Mortar',
    description: 'Lobbed high-explosive rounds that wreck clustered squads.',
    tiers: [
      { cost: 120, range: 205, fireInterval: 2.8, damage: [20, 34], damageType: 'explosive', armorPierce: 0.5, splash: 56, projectileSpeed: 230, critChance: 0.05 },
      { cost: 160, range: 218, fireInterval: 2.6, damage: [34, 52], damageType: 'explosive', armorPierce: 0.55, splash: 62, projectileSpeed: 240, critChance: 0.07 },
      { cost: 220, range: 232, fireInterval: 2.35, damage: [52, 80], damageType: 'explosive', armorPierce: 0.6, splash: 70, projectileSpeed: 250, critChance: 0.09 },
    ],
    branches: lockedBranches('4.2-inch Chemical Mortar', 'Long Tom Battery'),
  },
  {
    id: 'allied_antitank',
    faction: 'allied',
    archetype: 'antitank',
    name: '76mm AT Gun',
    shortName: '76mm AT',
    description: 'High-velocity armour-piercing rounds. Tank killer.',
    tiers: [
      { cost: 130, range: 185, fireInterval: 2.2, damage: [70, 95], damageType: 'ap', armorPierce: 0.9, projectileSpeed: 950, critChance: 0.1 },
      { cost: 170, range: 200, fireInterval: 2.0, damage: [115, 150], damageType: 'ap', armorPierce: 0.92, projectileSpeed: 1000, critChance: 0.12 },
      { cost: 230, range: 215, fireInterval: 1.8, damage: [175, 230], damageType: 'ap', armorPierce: 1, projectileSpeed: 1050, critChance: 0.15 },
    ],
    branches: lockedBranches('M10 Wolverine', '90mm Jackson'),
  },
  // ── Axis ──
  {
    id: 'axis_barracks',
    faction: 'axis',
    archetype: 'barracks',
    name: 'Wehrmacht Trench',
    shortName: 'Trench',
    description: 'Grenadiers in a timbered trench sortie to hold the road.',
    tiers: [
      { cost: 70, range: 150, fireInterval: 0, damage: [3, 5], damageType: 'melee', armorPierce: 0, projectileSpeed: 0, critChance: 0.05,
        garrison: { count: 3, hp: 70, damage: [3, 5], attackInterval: 1.0, respawn: 10, armor: 0.05 } },
      { cost: 110, range: 160, fireInterval: 0, damage: [5, 8], damageType: 'melee', armorPierce: 0, projectileSpeed: 0, critChance: 0.07,
        garrison: { count: 3, hp: 115, damage: [5, 8], attackInterval: 0.95, respawn: 9, armor: 0.2 } },
      { cost: 160, range: 170, fireInterval: 0, damage: [9, 13], damageType: 'melee', armorPierce: 0, projectileSpeed: 0, critChance: 0.1,
        garrison: { count: 3, hp: 170, damage: [9, 13], attackInterval: 0.9, respawn: 8, armor: 0.35 } },
    ],
    branches: lockedBranches('Fallschirmjäger', 'Sturmpioniere'),
  },
  {
    id: 'axis_rapid',
    faction: 'axis',
    archetype: 'rapid',
    name: 'MG-42 Pillbox',
    shortName: 'MG-42',
    description: "Hitler's buzzsaw — a torrent of lead from reinforced concrete.",
    tiers: [
      { cost: 90, range: 145, fireInterval: 0.16, damage: [3, 4], damageType: 'bullet', armorPierce: 0.1, projectileSpeed: 0, critChance: 0.04 },
      { cost: 120, range: 156, fireInterval: 0.13, damage: [4, 6], damageType: 'bullet', armorPierce: 0.18, projectileSpeed: 0, critChance: 0.06 },
      { cost: 160, range: 170, fireInterval: 0.11, damage: [6, 9], damageType: 'bullet', armorPierce: 0.28, projectileSpeed: 0, critChance: 0.08 },
    ],
    branches: lockedBranches('Twin MG-42 Turret', 'Flammenwerfer Nest'),
  },
  {
    id: 'axis_artillery',
    faction: 'axis',
    archetype: 'artillery',
    name: '10.5cm Howitzer',
    shortName: '10.5cm leFH',
    description: 'Field howitzer — slow, heavy shells with a wide blast.',
    tiers: [
      { cost: 120, range: 215, fireInterval: 3.2, damage: [24, 40], damageType: 'explosive', armorPierce: 0.5, splash: 62, projectileSpeed: 210, critChance: 0.05 },
      { cost: 160, range: 228, fireInterval: 3.0, damage: [40, 60], damageType: 'explosive', armorPierce: 0.55, splash: 68, projectileSpeed: 220, critChance: 0.07 },
      { cost: 220, range: 242, fireInterval: 2.75, damage: [60, 92], damageType: 'explosive', armorPierce: 0.6, splash: 76, projectileSpeed: 230, critChance: 0.09 },
    ],
    branches: lockedBranches('Nebelwerfer', '15cm sFH Battery'),
  },
  {
    id: 'axis_antitank',
    faction: 'axis',
    archetype: 'antitank',
    name: 'Flak 88',
    shortName: 'Flak 88',
    description: 'The legendary Acht-Acht. Long reach, devastating penetration.',
    tiers: [
      { cost: 130, range: 200, fireInterval: 2.5, damage: [78, 104], damageType: 'ap', armorPierce: 0.9, projectileSpeed: 1050, critChance: 0.1 },
      { cost: 170, range: 216, fireInterval: 2.3, damage: [125, 165], damageType: 'ap', armorPierce: 0.93, projectileSpeed: 1100, critChance: 0.12 },
      { cost: 230, range: 232, fireInterval: 2.1, damage: [190, 250], damageType: 'ap', armorPierce: 1, projectileSpeed: 1150, critChance: 0.15 },
    ],
    branches: lockedBranches('Pak 43 Emplacement', 'Flakvierling'),
  },
];

export const TOWER_ORDER: TowerArchetype[] = ['barracks', 'rapid', 'artillery', 'antitank'];

export const towersFor = (f: FactionId): TowerDef[] =>
  TOWER_ORDER.map((a) => TOWERS.find((t) => t.faction === f && t.archetype === a)!);

export const towerById = (id: string): TowerDef => {
  const t = TOWERS.find((d) => d.id === id);
  if (!t) throw new Error(`Unknown tower ${id}`);
  return t;
};

/** Refund ratio when selling. */
export const SELL_RATIO = 0.6;

// ── Enemies ─────────────────────────────────────────────────────────────────

export const ENEMIES: Record<EnemyArchetype, EnemyDef> = {
  rifleman: {
    archetype: 'rifleman',
    names: { allied: 'GI Rifleman', axis: 'Grenadier' },
    hp: 60, speed: 36, armor: 0, armorClass: 'infantry', bounty: 6, livesCost: 1,
    blockable: true, meleeDamage: [3, 6], attackInterval: 1.0, radius: 9,
  },
  fast: {
    archetype: 'fast',
    names: { allied: 'Ranger', axis: 'Stoßtrupp' },
    hp: 80, speed: 60, armor: 0.05, armorClass: 'infantry', bounty: 9, livesCost: 1,
    blockable: true, meleeDamage: [5, 8], attackInterval: 0.8, radius: 9,
  },
  medic: {
    archetype: 'medic',
    names: { allied: 'Combat Medic', axis: 'Sanitäter' },
    hp: 70, speed: 34, armor: 0, armorClass: 'infantry', bounty: 12, livesCost: 1,
    blockable: true, meleeDamage: [2, 3], attackInterval: 1.2, radius: 9,
    heal: { amount: 14, radius: 72, interval: 1.5 },
  },
  halftrack: {
    archetype: 'halftrack',
    names: { allied: 'M3 Halftrack', axis: 'Sd.Kfz. 251' },
    hp: 340, speed: 38, armor: 0.5, armorClass: 'light', bounty: 24, livesCost: 2,
    blockable: false, meleeDamage: [0, 0], attackInterval: 1, radius: 17,
    onDeathSpawn: { archetype: 'rifleman', count: 2 },
  },
  tank: {
    archetype: 'tank',
    names: { allied: 'M4 Sherman', axis: 'Panzer IV' },
    hp: 900, speed: 23, armor: 0.78, armorClass: 'heavy', bounty: 65, livesCost: 3,
    blockable: false, meleeDamage: [0, 0], attackInterval: 1, radius: 22,
  },
};

// ── Abilities ───────────────────────────────────────────────────────────────

export const ABILITIES: Record<FactionId, [AbilityDef, AbilityDef]> = {
  allied: [
    {
      id: 'p47', faction: 'allied', kind: 'strafe', name: 'P-47 Strafing Run', shortName: 'P-47',
      description: 'A Thunderbolt rakes a line of road with eight .50 cals.',
      cooldown: 40, damage: [55, 80], radius: 26, length: 360,
    },
    {
      id: 'para', faction: 'allied', kind: 'reinforce', name: '101st Paratrooper Drop', shortName: 'Paras',
      description: 'Two Screaming Eagles drop onto the road and hold it.',
      cooldown: 24, damage: [0, 0], radius: 0,
      garrison: { count: 2, hp: 120, damage: [8, 12], attackInterval: 0.9, respawn: 0, armor: 0.2, lifetime: 22 },
    },
  ],
  axis: [
    {
      id: 'barrage', faction: 'axis', kind: 'barrage', name: '150mm Artillery Barrage', shortName: 'Barrage',
      description: 'sFH 18 batteries saturate an area with heavy shells.',
      cooldown: 45, damage: [40, 60], radius: 95, shells: 9,
    },
    {
      id: 'pioneer', faction: 'axis', kind: 'reinforce', name: 'Pioneer Squad Drop', shortName: 'Pioniere',
      description: 'Two Pioniere rush in to hold the road.',
      cooldown: 24, damage: [0, 0], radius: 0,
      garrison: { count: 2, hp: 130, damage: [7, 11], attackInterval: 0.9, respawn: 0, armor: 0.25, lifetime: 22 },
    },
  ],
};

// ── Stage 1 wave timelines ──────────────────────────────────────────────────
// Path 0 = northern lane, path 1 = southern lane.

const g = (enemy: EnemyArchetype, count: number, interval: number, delay: number, path: number) => ({
  enemy, count, interval, delay, path,
});

/** Allied Stage 1 — Axis counterattack through the bocage. */
export const ALLIED_STAGE1_WAVES: WaveDef[] = [
  { prepTime: Infinity, groups: [g('rifleman', 8, 1.5, 0, 0)] },
  { prepTime: 22, groups: [g('rifleman', 6, 1.3, 0, 0), g('rifleman', 5, 1.3, 2, 1), g('fast', 4, 1.6, 9, 0)] },
  { prepTime: 22, groups: [g('rifleman', 8, 1.2, 0, 1), g('medic', 2, 4, 3, 1), g('halftrack', 1, 1, 10, 0), g('fast', 4, 1.2, 12, 0)] },
  { prepTime: 24, groups: [g('rifleman', 10, 1.0, 0, 0), g('fast', 6, 1.0, 5, 1), g('medic', 2, 5, 4, 0), g('halftrack', 2, 6, 10, 1)] },
  { prepTime: 25, groups: [g('tank', 1, 1, 0, 0), g('rifleman', 10, 1.0, 3, 1), g('medic', 3, 4, 5, 1), g('fast', 6, 0.9, 12, 0), g('halftrack', 1, 1, 16, 0)] },
  { prepTime: 28, groups: [g('rifleman', 14, 0.8, 0, 0), g('fast', 8, 0.9, 4, 1), g('medic', 3, 4, 6, 0), g('halftrack', 3, 5, 8, 1), g('tank', 2, 9, 14, 0), g('rifleman', 8, 0.8, 18, 1)] },
];

/** Axis Stage 1 — Allied landing force storming the Atlantic Wall. */
export const AXIS_STAGE1_WAVES: WaveDef[] = [
  { prepTime: Infinity, groups: [g('rifleman', 8, 1.5, 0, 1)] },
  { prepTime: 22, groups: [g('rifleman', 6, 1.3, 0, 1), g('rifleman', 5, 1.3, 2, 0), g('fast', 4, 1.5, 8, 1)] },
  { prepTime: 22, groups: [g('rifleman', 9, 1.1, 0, 0), g('medic', 2, 4, 3, 0), g('halftrack', 1, 1, 9, 1), g('fast', 5, 1.1, 12, 1)] },
  { prepTime: 24, groups: [g('rifleman', 10, 1.0, 0, 1), g('fast', 7, 0.9, 5, 0), g('medic', 2, 5, 4, 1), g('halftrack', 2, 6, 10, 0)] },
  { prepTime: 25, groups: [g('tank', 1, 1, 0, 1), g('rifleman', 10, 1.0, 3, 0), g('medic', 3, 4, 5, 0), g('fast', 6, 0.9, 12, 1), g('halftrack', 1, 1, 16, 1)] },
  { prepTime: 28, groups: [g('rifleman', 14, 0.8, 0, 1), g('fast', 8, 0.9, 4, 0), g('medic', 3, 4, 6, 1), g('halftrack', 3, 5, 8, 0), g('tank', 2, 9, 14, 1), g('rifleman', 8, 0.8, 18, 0)] },
];
