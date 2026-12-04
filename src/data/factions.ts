// ─────────────────────────────────────────────────────────────────────────────
// Faction data: palette, tower rosters, enemy archetypes, abilities, waves.
// All balance numbers live here so the engine stays data-driven.
// ─────────────────────────────────────────────────────────────────────────────
import { BRANCHES as B } from './branches';
import type {
  AbilityDef,
  AssaultProfile,
  SquadDef,
  TechDef,
  TowerArchetype as TA,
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
    tagline: 'Allied Offensive — Normandy to the Hürtgen',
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
    branches: [B.rangers, B.engineers],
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
    branches: [B.quad50, B.suppressor],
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
    branches: [B.wp, B.calliope],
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
    branches: [B.hellcat, B.sniper],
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
    branches: [B.sturm, B.sspioneer],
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
    branches: [B.twinmg, B.flamm],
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
    branches: [B.nebel, B.kanone],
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
    branches: [B.pak43, B.jagdpanther],
  },
  // ── Boss fortification (attack mode only; never offered to the player) ──
  {
    id: 'axis_kingtiger',
    faction: 'axis',
    archetype: 'antitank',
    name: 'King Tiger',
    shortName: 'Tiger II',
    description: 'Dug-in Tiger II. 150 mm sloped glacis, slow turret, a long 8.8 cm KwK 43 that wrecks anything it hits.',
    tiers: [
      { cost: 0, range: 245, fireInterval: 3.6, damage: [380, 470], damageType: 'ap', armorPierce: 1, projectileSpeed: 1000, critChance: 0.14 },
      { cost: 0, range: 255, fireInterval: 3.4, damage: [420, 520], damageType: 'ap', armorPierce: 1, projectileSpeed: 1050, critChance: 0.15 },
      { cost: 0, range: 265, fireInterval: 3.2, damage: [470, 580], damageType: 'ap', armorPierce: 1, projectileSpeed: 1100, critChance: 0.16 },
    ],
    branches: [B.pak43, B.jagdpanther],
  },
];

/** Boss fortification tuning: hull durability, armour, turret traverse and shell blast. */
export const KING_TIGER = { id: 'axis_kingtiger', hpMult: 3.2, armor: 0.72, turn: 1.3, splash: 34 } as const;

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

const inf = (o: Partial<EnemyDef> & Pick<EnemyDef, 'archetype' | 'names' | 'hp' | 'speed' | 'bounty' | 'intel' | 'counter'>): EnemyDef => ({
  armor: 0, armorClass: 'infantry', livesCost: 1, blockable: true, meleeDamage: [3, 6], attackInterval: 1.0, radius: 9, traits: {}, ...o,
});
const veh = (o: Partial<EnemyDef> & Pick<EnemyDef, 'archetype' | 'names' | 'hp' | 'speed' | 'bounty' | 'armor' | 'armorClass' | 'radius' | 'intel' | 'counter'>): EnemyDef => ({
  livesCost: 2, blockable: false, meleeDamage: [0, 0], attackInterval: 1, traits: {}, ...o,
});

/** The 14-class roster. Names are given for the faction that fields the unit. */
export const ENEMIES: Record<EnemyArchetype, EnemyDef> = {
  rifleman: inf({
    archetype: 'rifleman', names: { allied: 'GI Rifleman', axis: 'Landser' }, hp: 60, speed: 36, bounty: 6,
    intel: 'Standard frontline infantry. Numerous and steady.', counter: 'Anything works. Barracks hold them while MGs cut them down.',
  }),
  scout: inf({
    archetype: 'scout', names: { allied: 'OSS Runner', axis: 'Kradschützen' }, hp: 45, speed: 78, bounty: 5, meleeDamage: [2, 4], radius: 8,
    traits: { slip: 1.2 },
    intel: 'Very fast and lightly equipped. Breaks free of a lone blocker within moments.', counter: 'Stack two squads on one rally point, or let rapid-fire towers catch them.',
  }),
  assault: inf({
    archetype: 'assault', names: { allied: 'US Ranger', axis: 'Fallschirmjäger' }, hp: 110, speed: 46, armor: 0.1, bounty: 12,
    meleeDamage: [8, 12], attackInterval: 0.7, traits: { grenade: { damage: 22, radius: 30, interval: 6, range: 110 } },
    intel: 'Elite assault troops. Hit hard in melee and lob grenades at your squads.', counter: 'Artillery splash before they reach the line; tough Tier-4 blockers.',
  }),
  medic: inf({
    archetype: 'medic', names: { allied: 'Corpsman', axis: 'Sanitäter' }, hp: 70, speed: 34, bounty: 12, meleeDamage: [2, 3], attackInterval: 1.2,
    heal: { amount: 14, radius: 72, interval: 1.5 },
    intel: 'Radiates a healing aura that patches up nearby infantry.', counter: 'Kill first. Snipers and AT guns pick them out of a crowd.',
  }),
  flamer: inf({
    archetype: 'flamer', names: { allied: 'M2 Flamethrower', axis: 'Flammpanzer-Soldat' }, hp: 120, speed: 32, armor: 0.15, bounty: 14,
    meleeDamage: [12, 16], attackInterval: 0.5, traits: { deathBlast: { damage: 60, radius: 55 } },
    intel: 'Melts blockers in seconds. The fuel tanks explode on death, hurting nearby comrades.', counter: 'Kill at range — ideally while it walks among its own squad.',
  }),
  sapper: inf({
    archetype: 'sapper', names: { allied: 'Combat Sapper', axis: 'Pionier' }, hp: 90, speed: 38, armor: 0.1, bounty: 10, meleeDamage: [5, 8],
    attackInterval: 0.9, traits: { disarm: true, antiGarrison: 2 },
    intel: 'Disarms mines and cuts wire. Deals double damage to garrisoned troops.', counter: 'Kill before they reach your minefields; MG fire works well.',
  }),
  officer: inf({
    archetype: 'officer', names: { allied: 'Lieutenant', axis: 'Hauptmann' }, hp: 150, speed: 34, armor: 0.15, bounty: 20, livesCost: 2,
    meleeDamage: [6, 9], radius: 10, traits: { aura: { radius: 95, speed: 0.2, armor: 0.15 } },
    intel: 'Command radius grants nearby troops +20% speed and extra armour.', counter: 'Priority target — snipers and spotter flares.',
  }),
  para: inf({
    archetype: 'para', names: { allied: '101st Screaming Eagles', axis: 'Fallschirmjäger Drop' }, hp: 75, speed: 40, bounty: 9,
    meleeDamage: [5, 8], traits: { airborne: true },
    intel: 'Drops by silk parachute mid-map — behind your front line.', counter: 'Keep defences spread along the whole road. Quad-50 shreds them.',
  }),
  recon: veh({
    archetype: 'recon', names: { allied: 'M8 Greyhound', axis: 'Sd.Kfz. 222' }, hp: 280, speed: 64, armor: 0.35, armorClass: 'light', bounty: 22, radius: 15,
    intel: 'Fast wheeled armoured car. Drives straight through infantry — cannot be blocked.', counter: 'AT guns, mines and armour-piercing MGs.',
  }),
  halftrack: veh({
    archetype: 'halftrack', names: { allied: 'M3 Halftrack', axis: 'Sd.Kfz. 251' }, hp: 380, speed: 38, armor: 0.45, armorClass: 'light', bounty: 28, radius: 17,
    traits: { deploy: { archetype: 'rifleman', count: 3 } },
    intel: 'Armoured transport. Unloads 3 riflemen at half health, or when destroyed.', counter: 'Burst it down fast, with barracks waiting where it unloads.',
  }),
  tank: veh({
    archetype: 'tank', names: { allied: 'M4 Sherman', axis: 'Panzer IV' }, hp: 1000, speed: 23, armor: 0.5, armorClass: 'heavy', bounty: 70, livesCost: 3, radius: 22,
    traits: { cannon: { damage: 45, interval: 4, range: 150, radius: 26 } },
    intel: 'Medium tank, 50% armour. Its main gun shells your squads.', counter: 'AT guns and artillery. Infantry barely scratch it.',
  }),
  rocket: veh({
    archetype: 'rocket', names: { allied: 'Sherman Calliope', axis: 'Panzerwerfer' }, hp: 900, speed: 22, armor: 0.45, armorClass: 'heavy', bounty: 80, livesCost: 3, radius: 22,
    traits: { bombard: { damage: 30, radius: 34, interval: 9, range: 240, rockets: 4, halt: 2.6 } },
    intel: 'Halts at long range to bombard your blockers with rockets.', counter: 'Long-range AT (Pak 43, Hellcat) or a heavy siege gun.',
  }),
  heavy: veh({
    archetype: 'heavy', names: { allied: 'M26 Pershing', axis: 'Tiger I' }, hp: 2600, speed: 18, armor: 0.75, armorClass: 'heavy', bounty: 160, livesCost: 5, radius: 26,
    traits: { cannon: { damage: 80, interval: 3.5, range: 170, radius: 30 } },
    intel: 'Breakthrough tank with 75% armour. Shrugs off small arms.', counter: 'Only Tier-4 AT will do: Hellcat HVAP, Pak 43 tungsten.',
  }),
  boss: veh({
    archetype: 'boss', names: { allied: 'T28 Super Heavy', axis: 'King Tiger II' }, hp: 8000, speed: 13, armor: 0.75, armorClass: 'heavy', bounty: 600, livesCost: 10, radius: 34,
    traits: { crush: { damage: 60, radius: 36, interval: 1 }, cannon: { damage: 90, interval: 3, range: 180, radius: 34 }, smoke: true, escort: { archetype: 'assault', count: 4 }, bars: 3 },
    intel: 'Command Titan. Crushes squads, pops smoke when wounded and travels with an escort.', counter: 'Every AT gun you have, plus stuns and spotter marks.',
  }),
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

const W = (prepTime: number, ...groups: ReturnType<typeof g>[]): WaveDef => ({ prepTime, groups });

/**
 * 8-wave showcase. `lane(a)` swaps paths so both campaigns share the script
 * while entering from their own map's dominant lane.
 */
function showcase(lane: (p: number) => number): WaveDef[] {
  return [
    W(Infinity, g('rifleman', 8, 1.4, 0, lane(0)), g('scout', 4, 1.2, 6, lane(1))),
    W(22, g('rifleman', 6, 1.3, 0, lane(0)), g('rifleman', 5, 1.3, 2, lane(1)), g('medic', 2, 4, 5, lane(0)), g('assault', 4, 1.6, 9, lane(1))),
    W(22, g('rifleman', 8, 1.2, 0, lane(1)), g('sapper', 3, 2, 3, lane(0)), g('officer', 1, 1, 6, lane(0)), g('scout', 6, 0.8, 10, lane(1)), g('recon', 1, 1, 14, lane(0))),
    W(24, g('para', 6, 0.5, 2, lane(0)), g('rifleman', 10, 1.0, 0, lane(1)), g('flamer', 2, 3, 8, lane(0)), g('halftrack', 1, 1, 12, lane(1))),
    W(24, g('assault', 8, 1.0, 0, lane(0)), g('officer', 2, 5, 3, lane(1)), g('medic', 2, 4, 4, lane(1)), g('halftrack', 2, 6, 10, lane(0)), g('recon', 2, 4, 14, lane(1))),
    W(25, g('rifleman', 14, 0.8, 0, lane(0)), g('flamer', 3, 3, 4, lane(1)), g('sapper', 3, 2, 6, lane(1)), g('scout', 8, 0.6, 10, lane(0)), g('recon', 2, 4, 16, lane(1))),
    W(26, g('tank', 1, 1, 0, lane(0)), g('halftrack', 2, 6, 4, lane(1)), g('para', 6, 0.5, 8, lane(1)), g('assault', 8, 0.9, 10, lane(0)), g('medic', 2, 4, 12, lane(0))),
    W(30, g('tank', 2, 10, 0, lane(1)), g('officer', 2, 6, 2, lane(0)), g('rifleman', 16, 0.7, 0, lane(0)), g('assault', 8, 0.9, 6, lane(1)),
      g('flamer', 3, 3, 10, lane(0)), g('halftrack', 2, 6, 14, lane(0)), g('medic', 3, 4, 8, lane(1)), g('recon', 2, 4, 18, lane(1))),
  ];
}

/** Axis Stage 1 — Allied landing force storming the Atlantic Wall. */
export const AXIS_STAGE1_WAVES: WaveDef[] = showcase((p) => 1 - p);

/** Units the Field Manual shows from the start (Stage 1–2 roster). */
export const PREUNLOCKED: EnemyArchetype[] = [
  'rifleman', 'scout', 'assault', 'medic', 'flamer', 'sapper', 'officer', 'para', 'recon', 'halftrack', 'tank',
];

export const ENEMY_ORDER: EnemyArchetype[] = [
  'rifleman', 'scout', 'assault', 'medic', 'flamer', 'sapper', 'officer', 'para', 'recon', 'halftrack', 'tank', 'rocket', 'heavy', 'boss',
];

// ── Attack mode (Campaign I: THE PUSH) ──────────────────────────────────────

/** Squads the Allied player deploys from the Squad Deployment Bar. */
export const SQUADS: SquadDef[] = [
  { id: 'rifles', name: 'GI Rifle Squad', short: 'Rifles', archetype: 'rifleman', count: 3, cost: 60, cooldown: 4,
    description: 'Cheap and fast. Soaks MG fire and captures checkpoints.' },
  { id: 'rangers', name: '101st Rangers', short: 'Rangers', archetype: 'assault', count: 3, cost: 140, cooldown: 10, camo: true,
    description: 'High anti-infantry DPS. Camouflaged until close to a bunker.' },
  { id: 'sappers', name: 'Combat Sappers', short: 'Sappers', archetype: 'sapper', count: 2, cost: 110, cooldown: 10,
    description: 'Clear mines and wire; demolition charges wreck bunkers.' },
  { id: 'medic', name: 'Combat Medic', short: 'Medic', archetype: 'medic', count: 1, cost: 70, cooldown: 8,
    description: 'Heals nearby advancing infantry in an aura.' },
  { id: 'halftrack', name: 'M3 Halftrack', short: 'M3', archetype: 'halftrack', count: 1, cost: 160, cooldown: 12,
    description: 'Fast armoured transport. Unloads 3 riflemen when hit hard or destroyed.' },
  { id: 'sherman', name: 'M4 Sherman', short: 'Sherman', archetype: 'tank', count: 1, cost: 260, cooldown: 18,
    description: 'Heavy armour. HE shells damage and suppress bunkers.' },
  { id: 'pershing', name: 'M26 Pershing', short: 'Pershing', archetype: 'heavy', count: 1, cost: 420, cooldown: 30,
    description: 'Breakthrough armour. 90mm gun shreds Flak 88s and bunkers.' },
];

const prof = (o: Partial<AssaultProfile> & Pick<AssaultProfile, 'range' | 'damage' | 'interval'>): AssaultProfile => ({
  vsBunker: 0.3, vsInfantry: 1, splash: 0, suppress: 0, pierce: 0.2, preferBunker: false, ...o,
});

/** Ranged fire of player units in attack mode (by archetype). */
export const ASSAULT: Partial<Record<EnemyArchetype, AssaultProfile>> = {
  rifleman: prof({ range: 120, damage: [5, 8], interval: 1.0, vsBunker: 0.25 }),
  assault: prof({ range: 115, damage: [10, 14], interval: 0.6, vsBunker: 0.2, vsInfantry: 1.4 }),
  para: prof({ range: 115, damage: [9, 13], interval: 0.65, vsBunker: 0.2, vsInfantry: 1.3 }),
  sapper: prof({ range: 100, damage: [42, 56], interval: 1.8, vsBunker: 2.4, vsInfantry: 0.4, splash: 26, pierce: 0.7, preferBunker: true }),
  halftrack: prof({ range: 135, damage: [6, 9], interval: 0.32, vsBunker: 0.3 }),
  tank: prof({ range: 175, damage: [70, 95], interval: 3.0, vsBunker: 1.6, splash: 40, suppress: 1.5, pierce: 0.5, preferBunker: true }),
  heavy: prof({ range: 195, damage: [140, 180], interval: 2.6, vsBunker: 2.2, splash: 34, suppress: 1.2, pierce: 0.7, preferBunker: true }),
};

/** In-mission Allied assault tech (replaces tower upgrades). */
export const TECH: TechDef[] = [
  { id: 'sherman76', name: 'Sherman 76mm Gun', description: 'Armour deals +50% damage with better penetration.', cost: 220 },
  { id: 'thompson', name: 'Ranger Thompson SMGs', description: 'Rangers and paratroopers deal +40% damage.', cost: 160 },
  { id: 'satchel', name: 'Satchel Demolition Charges', description: 'Sappers deal double damage to bunkers.', cost: 180 },
  { id: 'skirts', name: 'Armored Skirt Plating', description: 'Vehicles gain +15% armour.', cost: 200 },
];

/** Fortification durability in attack mode (Tier 1 base; scales with tier). */
export const BUNKER: Record<TA, { hp: number; armor: number; bounty: number }> = {
  barracks: { hp: 650, armor: 0.3, bounty: 60 },
  rapid: { hp: 900, armor: 0.6, bounty: 80 },
  artillery: { hp: 700, armor: 0.35, bounty: 90 },
  antitank: { hp: 850, armor: 0.45, bounty: 100 },
};
