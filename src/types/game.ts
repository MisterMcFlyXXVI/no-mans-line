// ─────────────────────────────────────────────────────────────────────────────
// NO MAN'S LINE — core type definitions
// Everything the engine, renderer, audio and UI agree on lives here.
// ─────────────────────────────────────────────────────────────────────────────

export interface Vec2 {
  x: number;
  y: number;
}

export type FactionId = 'allied' | 'axis';

/** The four tower roles every faction fields. */
export type TowerArchetype = 'barracks' | 'rapid' | 'artillery' | 'antitank';

/** How a hit interacts with armour. */
export type DamageType = 'bullet' | 'melee' | 'explosive' | 'ap';

export type EnemyArchetype = 'rifleman' | 'fast' | 'medic' | 'halftrack' | 'tank';

export type ArmorClass = 'infantry' | 'light' | 'heavy';

export type AbilityKind = 'strafe' | 'barrage' | 'reinforce';

export type StageTheme = 'bocage' | 'coast';

// ── Towers ──────────────────────────────────────────────────────────────────

export interface GarrisonStats {
  count: number;
  hp: number;
  damage: [number, number];
  attackInterval: number;
  respawn: number;
  /** Armour fraction for the garrison soldier (0..1). */
  armor: number;
}

export interface TowerTierStats {
  /** Cost to build (tier 1) or to upgrade into this tier. */
  cost: number;
  range: number;
  /** Seconds between shots (ignored for barracks). */
  fireInterval: number;
  damage: [number, number];
  damageType: DamageType;
  /** 0..1 — fraction of the target's armour that is ignored. */
  armorPierce: number;
  /** AoE radius for artillery shells. */
  splash?: number;
  /** Shell / round flight speed in px/s (0 = hitscan). */
  projectileSpeed: number;
  /** Chance (0..1) to land a critical hit for 2× damage. */
  critChance: number;
  garrison?: GarrisonStats;
}

/** Phase 2 elite branch placeholder (two per tower at Tier 4). */
export interface TowerBranchDef {
  id: string;
  name: string;
  blurb: string;
  locked: boolean;
}

export interface TowerDef {
  id: string;
  faction: FactionId;
  archetype: TowerArchetype;
  name: string;
  shortName: string;
  description: string;
  /** Tier 1..3 stats (index 0 = Tier 1). */
  tiers: TowerTierStats[];
  /** Dual Tier-4 branches, unlocked in Phase 2. */
  branches: [TowerBranchDef, TowerBranchDef];
}

// ── Enemies ─────────────────────────────────────────────────────────────────

export interface EnemyDef {
  archetype: EnemyArchetype;
  /** Display names per *owning* faction (the faction the enemy fights for). */
  names: Record<FactionId, string>;
  hp: number;
  speed: number;
  /** 0..1 fraction of incoming damage absorbed before pierce. */
  armor: number;
  armorClass: ArmorClass;
  bounty: number;
  livesCost: number;
  /** Can garrison soldiers physically block this unit? */
  blockable: boolean;
  meleeDamage: [number, number];
  attackInterval: number;
  /** Collision / hit radius. */
  radius: number;
  heal?: { amount: number; radius: number; interval: number };
  /** Units disgorged on destruction (halftrack passengers). */
  onDeathSpawn?: { archetype: EnemyArchetype; count: number };
}

// ── Abilities ───────────────────────────────────────────────────────────────

export interface AbilityDef {
  id: string;
  faction: FactionId;
  kind: AbilityKind;
  name: string;
  shortName: string;
  description: string;
  cooldown: number;
  damage: [number, number];
  radius: number;
  /** For reinforce abilities. */
  garrison?: GarrisonStats & { lifetime: number };
  /** Strafing line length / number of barrage shells. */
  length?: number;
  shells?: number;
}

// ── Waves & Stages ──────────────────────────────────────────────────────────

export interface SpawnGroup {
  enemy: EnemyArchetype;
  count: number;
  /** Seconds between spawns inside the group. */
  interval: number;
  /** Seconds after wave start before the first spawn. */
  delay: number;
  /** Index into StageDef.paths. */
  path: number;
}

export interface WaveDef {
  groups: SpawnGroup[];
  /** Countdown (s) granted before this wave auto-launches once callable. */
  prepTime: number;
}

export type PropKind =
  | 'sandbags'
  | 'wire'
  | 'pine'
  | 'hedgerow'
  | 'crater'
  | 'ruin'
  | 'hedgehog'
  | 'bunker'
  | 'farmhouse'
  | 'rocks';

export interface PropDef {
  kind: PropKind;
  x: number;
  y: number;
  /** Rotation in radians. */
  r?: number;
  /** Uniform scale. */
  s?: number;
}

export interface StageDef {
  id: string;
  faction: FactionId;
  name: string;
  subtitle: string;
  theme: StageTheme;
  /** Raw waypoints per lane; smoothed into splines by the engine. */
  paths: Vec2[][];
  /** Road half-width for rendering / snapping. */
  roadWidth: number;
  pads: Vec2[];
  /** Where the early-call icon sits for each path entry. */
  callIcons: { x: number; y: number; path: number }[];
  props: PropDef[];
  waves: WaveDef[];
  startGold: number;
  startLives: number;
  seed: number;
}

// ── Runtime entities ────────────────────────────────────────────────────────

export interface EnemyState {
  id: number;
  archetype: EnemyArchetype;
  def: EnemyDef;
  hp: number;
  maxHp: number;
  path: number;
  /** Distance travelled along the smoothed path. */
  dist: number;
  /** Lateral offset from the centre line (lane jitter). */
  lane: number;
  pos: Vec2;
  heading: number;
  /** Soldier id that is physically blocking us (or -1). */
  blockerId: number;
  attackTimer: number;
  healTimer: number;
  /** Seconds remaining of hit-flash tint. */
  flash: number;
  /** Walk-cycle phase for animation. */
  anim: number;
  slow: number;
  alive: boolean;
}

export type SoldierState = 'idle' | 'moving' | 'fighting' | 'dead' | 'dropping';

export interface SoldierUnit {
  id: number;
  /** Owning tower id, or -1 for ability reinforcements. */
  towerId: number;
  slot: number;
  pos: Vec2;
  home: Vec2;
  hp: number;
  maxHp: number;
  stats: GarrisonStats;
  state: SoldierState;
  targetId: number;
  attackTimer: number;
  respawnTimer: number;
  /** For temporary reinforcements: seconds left. */
  lifetime: number;
  /** Drop-in animation timer (paratroopers / pioneers). */
  dropTimer: number;
  facing: 1 | -1;
  anim: number;
  flash: number;
  alive: boolean;
}

export interface TowerState {
  id: number;
  defId: string;
  def: TowerDef;
  pad: number;
  pos: Vec2;
  /** 0-based tier index (0 = Tier 1). */
  tier: number;
  cooldown: number;
  aim: number;
  recoil: number;
  rally: Vec2;
  soldierIds: number[];
  /** Total gold sunk (for sell value). */
  invested: number;
  /** Build-in animation (1 → 0). */
  buildAnim: number;
}

export type ProjectileKind = 'shell' | 'ap';

export interface ProjectileState {
  id: number;
  kind: ProjectileKind;
  from: Vec2;
  to: Vec2;
  pos: Vec2;
  /** 0..1 flight progress. */
  t: number;
  duration: number;
  targetId: number;
  damage: number;
  damageType: DamageType;
  armorPierce: number;
  splash: number;
  crit: boolean;
  /** Arc height for ballistic shells. */
  arc: number;
  /** Whether this came from a player ability (bigger crater). */
  heavy: boolean;
  alive: boolean;
}

export interface AbilityState {
  def: AbilityDef;
  cooldown: number;
}

export interface StrafeRun {
  from: Vec2;
  to: Vec2;
  t: number;
  duration: number;
  /** Fractions along the line where damage has already been applied. */
  hitIds: Set<number>;
  damage: [number, number];
  radius: number;
}

export interface PendingBarrage {
  at: Vec2;
  remaining: number;
  timer: number;
  def: AbilityDef;
}

export type BattleStatus = 'prep' | 'running' | 'victory' | 'defeat';

export interface WaveRuntime {
  /** Index of the next wave to launch (0-based). */
  next: number;
  /** Waves already launched. */
  launched: number;
  /** Seconds until the next wave launches on its own (Infinity = waits for player). */
  countdown: number;
  /** Total prep window for the pending wave (for the call-icon ring). */
  countdownMax: number;
  /** True while the pending wave can be called early by the player. */
  ready: boolean;
  /** Active spawn cursors for launched waves. */
  spawners: { group: SpawnGroup; spawned: number; timer: number; wave: number }[];
  /** Waves fully cleared (field empty after their last spawn). */
  cleared: number;
}

// ── Events (simulation → renderer / audio) ──────────────────────────────────

export type ShotKind = 'rifle' | 'mg' | 'cannon' | 'mortar' | 'howitzer' | 'strafe';

export type SimEvent =
  | { type: 'shot'; kind: ShotKind; x: number; y: number; tx: number; ty: number; angle: number }
  | { type: 'explosion'; x: number; y: number; radius: number; heavy: boolean }
  | { type: 'impact'; x: number; y: number; armored: boolean }
  | { type: 'whistle'; x: number; y: number; duration: number }
  | { type: 'callout'; x: number; y: number; text: string; color: string; big?: boolean }
  | { type: 'death'; x: number; y: number; armored: boolean; faction: FactionId; archetype: EnemyArchetype }
  | { type: 'soldierDown'; x: number; y: number }
  | { type: 'heal'; x: number; y: number }
  | { type: 'melee'; x: number; y: number }
  | { type: 'waveStart'; wave: number; total: number }
  | { type: 'waveCleared'; wave: number }
  | { type: 'lifeLost'; x: number; y: number; lives: number }
  | { type: 'build'; x: number; y: number }
  | { type: 'upgrade'; x: number; y: number }
  | { type: 'sell'; x: number; y: number }
  | { type: 'drop'; x: number; y: number }
  | { type: 'strafeStart'; from: Vec2; to: Vec2; duration: number }
  | { type: 'victory' }
  | { type: 'defeat' };

// ── Persistence ─────────────────────────────────────────────────────────────

export interface TowerCheckpoint {
  pad: number;
  defId: string;
  tier: number;
  rally: Vec2;
  invested: number;
}

export interface BattleCheckpoint {
  faction: FactionId;
  stageId: string;
  /** Next wave index to launch when resuming. */
  nextWave: number;
  gold: number;
  lives: number;
  towers: TowerCheckpoint[];
  savedAt: number;
}

export interface SaveData {
  version: 1;
  settings: { muted: boolean };
  progress: Record<FactionId, { stage1Cleared: boolean; bestStars: number }>;
  checkpoint: BattleCheckpoint | null;
}
