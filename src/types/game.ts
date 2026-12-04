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
export type DamageType = 'bullet' | 'melee' | 'explosive' | 'ap' | 'fire';

/** The 14 enemy classes (each faction fields its own equivalent). */
export type EnemyArchetype =
  | 'rifleman'
  | 'scout'
  | 'assault'
  | 'medic'
  | 'flamer'
  | 'sapper'
  | 'officer'
  | 'para'
  | 'recon'
  | 'halftrack'
  | 'tank'
  | 'rocket'
  | 'heavy'
  | 'boss';

export type ArmorClass = 'infantry' | 'light' | 'heavy';

export type AbilityKind = 'strafe' | 'barrage' | 'reinforce';

// ── Heroes ──────────────────────────────────────────────────────────────────

export type HeroId =
  | 'miller'
  | 'kowalski'
  | 'vance'
  | 'callahan'
  | 'richter'
  | 'weber'
  | 'vonfalk'
  | 'krell';

/** Manual active ability carried by a battlefield hero. */
export type HeroAbilityKind =
  | 'grenade'
  | 'bunker'
  | 'satchel'
  | 'carpet'
  | 'rally'
  | 'panzerfaust'
  | 'sabot'
  | 'v1';

/** Passive aura or auto-cast skill carried by a battlefield hero. */
export type HeroSkillKind =
  | 'squadArmor'
  | 'squadHaste'
  | 'squadRange'
  | 'towerRange'
  | 'towerRate'
  | 'selfArmor'
  | 'selfDamage'
  | 'selfSpeed'
  | 'selfEvasion'
  | 'regen'
  | 'autoGrenade'
  | 'autoMg'
  | 'autoHeal'
  | 'autoPanzerfaust'
  | 'autoStrafing'
  | 'autoRepair'
  | 'autoSmoke';

export interface HeroAbilityDef {
  id: string;
  name: string;
  short: string;
  description: string;
  kind: HeroAbilityKind;
  /** Seconds between casts. */
  cooldown: number;
  radius: number;
  damage: [number, number];
  /** Fraction of armour ignored. */
  pierce: number;
  /** Seconds fortifications are stunned (bunker buster / satchel). */
  stun?: number;
  /** Number of bombs for the carpet-bombing line. */
  strikes?: number;
  /** Delay before a delayed strike lands (V-1). */
  delay?: number;
}

export interface HeroSkillDef {
  id: string;
  name: string;
  description: string;
  kind: HeroSkillKind;
  /** Magnitude per rank (rank 1..3). */
  values: [number, number, number];
  /** Aura radius for aura passives. */
  radius: number;
  /** Seconds between auto-casts (auto skills only, 0 for passives). */
  auto: number;
  /** Display unit for the tooltip. */
  unit: string;
}

export interface HeroDef {
  id: HeroId;
  faction: FactionId;
  name: string;
  rank: string;
  role: string;
  blurb: string;
  /** Campaign stage ordinal that unlocks the hero (1, 6, 9, 10). */
  unlockStage: number;
  /** Fixed-camera chassis: foot figure or an upright 3/4 tank. */
  chassis: 'foot' | 'sherman' | 'tiger';
  hp: number;
  speed: number;
  /** 0..1 incoming damage absorbed. */
  armor: number;
  damage: [number, number];
  range: number;
  attackInterval: number;
  damageType: DamageType;
  /** Camouflaged until it opens fire. */
  camo?: boolean;
  ability: HeroAbilityDef;
  skills: [HeroSkillDef, HeroSkillDef, HeroSkillDef];
}

export interface HeroState {
  def: HeroDef;
  level: number;
  /** XP banked before this battle (persisted meta-progress). */
  baseXp: number;
  /** XP earned in this battle, banked on checkpoint / exit. */
  earnedXp: number;
  pos: Vec2;
  move: Vec2 | null;
  hp: number;
  maxHp: number;
  facing: 1 | -1;
  tread: number;
  anim: number;
  attackTimer: number;
  abilityCd: number;
  autoTimer: number;
  alive: boolean;
  respawnTimer: number;
  flash: number;
  castFlash: number;
  /** Seconds of camouflage remaining (Vance). */
  camoTimer: number;
  /** Skill ranks (0..3) derived from level. */
  ranks: [number, number, number];
  abilityRank: number;
  moving: boolean;
}

export type StageTheme = 'bocage' | 'coast' | 'bluff' | 'town' | 'forest' | 'river' | 'marsh' | 'night' | 'winter' | 'industrial';

/** Tier-4 specialisations (8 per faction). */
export type BranchId =
  | 'rangers'
  | 'engineers'
  | 'quad50'
  | 'suppressor'
  | 'wp'
  | 'calliope'
  | 'hellcat'
  | 'sniper'
  | 'sturm'
  | 'sspioneer'
  | 'twinmg'
  | 'flamm'
  | 'nebel'
  | 'kanone'
  | 'pak43'
  | 'jagdpanther';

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
  /** Rockets fired per volley (rocket artillery). */
  salvo?: number;
  /** Flame cone half-angle in degrees. */
  cone?: number;
}

/** A purchasable Tier-4 skill with three ranks. */
export interface SkillDef {
  id: string;
  name: string;
  description: string;
  costs: [number, number, number];
  /** Per-rank magnitude (interpretation is skill-specific). */
  values: [number, number, number];
  /** Display formatter for values, e.g. '%', 's', '×'. */
  unit: string;
}

/** Tier-4 specialisation. */
export interface TowerBranchDef {
  id: BranchId;
  name: string;
  blurb: string;
  cost: number;
  stats: TowerTierStats;
  skills: [SkillDef, SkillDef];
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
  /** Dual Tier-4 branches. */
  branches: [TowerBranchDef, TowerBranchDef];
}

// ── Enemies ─────────────────────────────────────────────────────────────────

export interface EnemyTraits {
  /** Breaks free of a lone blocker after this many seconds. */
  slip?: number;
  /** Lobs grenades at garrison soldiers. */
  grenade?: { damage: number; radius: number; interval: number; range: number };
  /** Explodes on death, damaging nearby enemies (its own side). */
  deathBlast?: { damage: number; radius: number };
  /** Clears mines and wire it walks over. */
  disarm?: boolean;
  /** Melee multiplier against garrison soldiers. */
  antiGarrison?: number;
  /** Command aura buffing nearby allies. */
  aura?: { radius: number; speed: number; armor: number };
  /** Drops mid-map by parachute. */
  airborne?: boolean;
  /** Main gun fired at blockers. */
  cannon?: { damage: number; interval: number; range: number; radius: number };
  /** Halts to bombard blockers with rockets. */
  bombard?: { damage: number; radius: number; interval: number; range: number; rockets: number; halt: number };
  /** Crushes soldiers underfoot. */
  crush?: { damage: number; radius: number; interval: number };
  /** Pops smoke at HP thresholds (damage taken halved while smoked). */
  smoke?: boolean;
  /** Infantry spawned alongside it. */
  escort?: { archetype: EnemyArchetype; count: number };
  /** Deploys passengers at 50% HP (once) or on death. */
  deploy?: { archetype: EnemyArchetype; count: number };
  /** Number of health-bar segments drawn (bosses). */
  bars?: number;
}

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
  traits: EnemyTraits;
  /** Field-manual intelligence. */
  intel: string;
  counter: string;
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

// ── Attack mode: squads, unit fire profiles, tech ─────────────────────────

export interface SquadDef {
  id: string;
  name: string;
  short: string;
  archetype: EnemyArchetype;
  count: number;
  cost: number;
  cooldown: number;
  description: string;
  /** Spawn camouflaged (Rangers). */
  camo?: boolean;
}

/** Ranged fire for player-controlled units in attack mode. */
export interface AssaultProfile {
  range: number;
  damage: [number, number];
  interval: number;
  /** Multiplier vs fortifications. */
  vsBunker: number;
  /** Multiplier vs garrison infantry. */
  vsInfantry: number;
  /** HE splash radius (shell); 0 = hitscan. */
  splash: number;
  /** Seconds of suppression applied to bunkers hit. */
  suppress: number;
  pierce: number;
  /** Prefer bunkers over soldiers (sappers, armour). */
  preferBunker: boolean;
}

export interface TechDef {
  id: 'sherman76' | 'thompson' | 'satchel' | 'skirts';
  name: string;
  description: string;
  cost: number;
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
  | 'rocks'
  | 'wreck'
  | 'burnedhouse'
  | 'stonewall'
  | 'telegraph'
  | 'barrels'
  | 'sunkenlane'
  | 'cobbles'
  | 'facade'
  | 'streetlamp'
  | 'rubble'
  | 'marsh'
  | 'reeds'
  | 'pinecluster'
  | 'church'
  | 'dropzone'
  | 'barricade'
  // Ardennes winter set dressing.
  | 'spruce'
  | 'stormpine'
  | 'snag'
  | 'scrub'
  | 'copse'
  | 'teeth'
  | 'buriedwreck'
  | 'crates'
  | 'signpost'
  | 'farmruin'
  // Theater 4 industrial / Westwall set dressing.
  | 'factory'
  | 'girders'
  | 'streetbarricade'
  | 'rail'
  | 'scorched'
  | 'yard';

/** Illustrated relief baked into the terrain (purely visual). */
export interface StageRelief {
  /** Escarpment edges: high ground lies above (north of) each line; the cliff face drops below it. */
  bluffs?: Vec2[][];
  /** Streams; roads that cross them get timber bridges. */
  rivers?: { pts: Vec2[]; w: number }[];
}

export interface PropDef {
  kind: PropKind;
  x: number;
  y: number;
  /** Rotation in radians. */
  r?: number;
  /** Uniform scale. */
  s?: number;
}

/** 'defend' = classic tower defense; 'attack' = reverse TD (player deploys squads). */
export type BattleMode = 'defend' | 'attack';

/** Challenge variants unlocked by a three-star clear. */
export type ChallengeMode = 'heroic' | 'iron';

/** Iron-mode loadout limits: squad ids / tower archetypes the player may not field. */
export interface StageRestrictions {
  squads: string[];
  towers: TowerArchetype[];
}

/** A pre-built enemy fortification for attack-mode stages. */
export interface FortificationDef {
  pad: number;
  defId: string;
  tier: number;
  branch?: number;
  skills?: [number, number];
  rally?: Vec2;
}

export interface AttackConfig {
  startSupplies: number;
  /** Passive supplies per second. */
  income: number;
  /** Breakthrough points needed to win. */
  target: number;
  /** Mission timer (s). */
  timeLimit: number;
  fortifications: FortificationDef[];
  /** Pre-laid hazards (minefields, wire). */
  hazards: { kind: 'mine' | 'wire'; x: number; y: number; value: number }[];
  /** Road checkpoints that pay out once (fraction along a path). */
  checkpoints: { path: number; frac: number; bonus: number }[];
  /** Settled ground position of each checkpoint flag (outer shoulder, clear of pads and props). */
  flags?: Vec2[];
  /** Fork marker: tap to route new squads onto `paths[0]` or `paths[1]`. */
  fork: { x: number; y: number; labels: [string, string] };
}

/**
 * How lanes enter the map. Inland roads always come from beyond the viewport
 * ('offmap'); the only drawn structure is a beached LCVP on a coastal stage.
 */
export type EntryKind = 'offmap' | 'landing-craft';

/** Which edge of the sheet the sea lies on. */
export type CoastSide = 'south' | 'north' | 'east' | 'west';

/** A stage coastline: wavy waterline `base` px from its edge (x for E/W, y for N/S). */
export interface CoastSpec {
  side: CoastSide;
  base: number;
  amp?: number;
  phase?: number;
}

/** Family of bridge drawn wherever a lane crosses a river. */
export type CrossingKind = 'timber' | 'stone' | 'steel' | 'pontoon' | 'truss' | 'dam';

export interface StageDef {
  id: string;
  faction: FactionId;
  mode: BattleMode;
  attack?: AttackConfig;
  name: string;
  subtitle: string;
  theme: StageTheme;
  relief?: StageRelief;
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
  /** Diegetic entry structure for on-screen lane starts (default off-screen). */
  entry?: EntryKind;
  /** Coastline; present only on coastal stages (LCVP landings). */
  coast?: CoastSpec;
  /** Bridge family used at every river crossing on this map. */
  crossing?: CrossingKind;
  /** Present only on challenge variants (Iron Mode). */
  restrictions?: StageRestrictions;
}

// ── Runtime entities ────────────────────────────────────────────────────────

export interface StatusEffects {
  /** Seconds of burn remaining / damage per second. */
  burn: number;
  burnDps: number;
  /** Spotter mark (bonus damage taken). */
  mark: number;
  /** Suppression 0..0.5 (slows move + attack). */
  suppress: number;
  stun: number;
  /** Armour shred seconds remaining. */
  shred: number;
  /** Movement slow factor this tick (0..1) from wire etc. */
  slow: number;
  /** Fleeing backward (panic) seconds remaining. */
  flee: number;
  /** Officer aura active this tick. */
  buffed: boolean;
  /** Smoke defence seconds remaining (bosses). */
  smoke: number;
  /** Miss chance against blockers (blinding smoke). */
  blind: number;
  /** Seconds since last heal (for the + icon). */
  healed: number;
}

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
  status: StatusEffects;
  /** Seconds spent blocked (for slip-past). */
  blockTime: number;
  /** Seconds during which soldiers can't re-block us. */
  noBlock: number;
  /** Parachute descent remaining (untargetable). */
  dropTimer: number;
  /** Halftrack passengers deployed. */
  deployed: boolean;
  /** Generic special-ability timer (grenade/cannon/bombard/crush). */
  abilityTimer: number;
  /** Halted (rocket carriers firing). */
  haltTimer: number;
  /** Smoke thresholds already used (bosses). */
  smokeUsed: number;
  /** Panic roll already done during this burn. */
  panicRolled: boolean;
  /** Attack mode: camouflaged (towers can't see it until close). */
  camo: boolean;
  /** Attack mode: ranged fire cooldown. */
  fireTimer: number;
  /** Attack mode: hero aura range bonus this tick (0 = none). */
  heroRange?: number;
  /** Attack mode: hero aura movement bonus this tick (0 = none). */
  heroSpeed?: number;
  /** Attack mode: hero aura fire-rate bonus this tick (0 = none). */
  heroRate?: number;
  /** Attack mode: hero smoke evasion this tick (0 = none). */
  heroEvade?: number;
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
  /** Seconds spent idle (camouflage / ambush). */
  idleTime: number;
  /** Next strike is an ambush. */
  ambush: boolean;
  /** Evasion chance from smoke screens this tick. */
  evasion: number;
  /** Extra armour granted by a nearby hero aura this tick. */
  heroArmor?: number;
  /** Extra movement speed granted by a nearby hero aura this tick. */
  heroSpeed?: number;
  /** Extra attack speed granted by a nearby hero aura this tick. */
  heroHaste?: number;
  /** Extra engage radius granted by a nearby hero aura this tick. */
  heroRange?: number;
  alive: boolean;
}

export interface Tier4Runtime {
  shots: number;
  timerA: number;
  timerB: number;
  idle: number;
  lastTarget: number;
  streak: number;
  scoot: number;
  overdrive: number;
  overdriveCd: number;
  /** Wire redeploy cooldown after a sapper cuts it. */
  wireDown: number;
}

export interface TowerState {
  id: number;
  defId: string;
  def: TowerDef;
  pad: number;
  pos: Vec2;
  /** 0-based tier index (0 = Tier 1, 2 = Tier 3). */
  tier: number;
  /** Tier-4 branch index (0/1) or -1. */
  branch: number;
  /** Purchased skill ranks (0..3). */
  skills: [number, number];
  cooldown: number;
  aim: number;
  recoil: number;
  rally: Vec2;
  soldierIds: number[];
  /** Total gold sunk (for sell value). */
  invested: number;
  /** Build-in animation (1 → 0). */
  buildAnim: number;
  /** Range bonus from Field Fortification this tick. */
  fortified: number;
  t4: Tier4Runtime;
  /** Attack mode: fortifications can be destroyed. */
  hp: number;
  maxHp: number;
  armor: number;
  /** Seconds the bunker is pinned (cannot fire). */
  suppressed: number;
  /** Fire-rate bonus from a nearby hero this tick (0 = none). */
  heroRate?: number;
}

export type ProjectileKind = 'shell' | 'ap' | 'rocket';

/** Special on-impact behaviour. */
export type ImpactEffect = 'none' | 'wp' | 'he' | 'concuss' | 'earthshaker';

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
  /** Fired by the enemy at our soldiers. */
  hostile: boolean;
  towerId: number;
  effect: ImpactEffect;
  /** Multiplier vs heavy armour (HVAP / tungsten). */
  heavyMult: number;
  /** Attack mode (hostile shells): multiplier vs bunkers / suppression seconds. */
  bunkerMult?: number;
  suppress?: number;
  alive: boolean;
}

export type HazardKind = 'mine' | 'wire' | 'fire' | 'smoke' | 'screen';

/** Ground effects: mines, wire, phosphorus fire, smoke clouds. */
export interface Hazard {
  id: number;
  kind: HazardKind;
  pos: Vec2;
  radius: number;
  /** Seconds left (Infinity for persistent). */
  life: number;
  towerId: number;
  /** Primary magnitude (damage / dps / miss chance). */
  value: number;
  /** Secondary magnitude (slow / armor strip). */
  value2: number;
  /** Arming delay for mines. */
  arm: number;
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

/** Queued rocket volleys (Calliope / Nebelwerfer ripple fire). */
export interface PendingSalvo {
  towerId: number;
  from: Vec2;
  at: Vec2;
  remaining: number;
  timer: number;
  spread: number;
  damage: number;
  splash: number;
  effect: ImpactEffect;
  screech: boolean;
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

export type ShotKind =
  | 'rifle'
  | 'mg'
  | 'cannon'
  | 'mortar'
  | 'howitzer'
  | 'strafe'
  | 'sniper'
  | 'rocket'
  | 'nebel'
  | 'bazooka'
  | 'tankgun'
  | 'grenade';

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
  | { type: 'flame'; x: number; y: number; angle: number; range: number; cone: number }
  | { type: 'mine'; x: number; y: number }
  | { type: 'smoke'; x: number; y: number; radius: number }
  | { type: 'parachute'; x: number; y: number }
  | { type: 'newEnemy'; archetype: EnemyArchetype }
  | { type: 'waveStart'; wave: number; total: number }
  | { type: 'waveCleared'; wave: number }
  | { type: 'lifeLost'; x: number; y: number; lives: number }
  | { type: 'build'; x: number; y: number }
  | { type: 'upgrade'; x: number; y: number }
  | { type: 'branch'; x: number; y: number; name: string }
  | { type: 'skill'; x: number; y: number; name: string; rank: number }
  | { type: 'sell'; x: number; y: number }
  | { type: 'drop'; x: number; y: number }
  | { type: 'strafeStart'; from: Vec2; to: Vec2; duration: number }
  | { type: 'towerDestroyed'; x: number; y: number; archetype: TowerArchetype; name: string }
  | { type: 'breakthrough'; x: number; y: number; points: number }
  | { type: 'checkpoint'; x: number; y: number; bonus: number }
  | { type: 'deploy'; x: number; y: number; squad: string }
  | { type: 'heroDown'; x: number; y: number; heroId: HeroId; name: string }
  | { type: 'heroRevive'; x: number; y: number; heroId: HeroId; name: string }
  | { type: 'heroAbility'; x: number; y: number; heroId: HeroId; name: string; ability: HeroAbilityKind }
  | { type: 'heroLevel'; x: number; y: number; heroId: HeroId; name: string; level: number }
  | { type: 'victory' }
  | { type: 'defeat' };

// ── Persistence ─────────────────────────────────────────────────────────────

export interface TowerCheckpoint {
  pad: number;
  defId: string;
  tier: number;
  rally: Vec2;
  invested: number;
  branch?: number;
  skills?: [number, number];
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

export interface StageProgress {
  cleared: boolean;
  /** Best stars earned on the standard mission (0..3). */
  bestStars: number;
  heroic: boolean;
  iron: boolean;
}

export interface CampaignProgress {
  /** Keyed by campaign stage id (e.g. 'push-3'). */
  stages: Record<string, StageProgress>;
  /** Star-tree allocations: branch id → tiers purchased (0..5). */
  upgrades: Record<string, number>;
}

/** Persistent hero meta-progress for one campaign. */
export interface HeroLineup {
  selected: HeroId;
  /** Total combat XP per hero (level is derived from this). */
  xp: Record<string, number>;
}

export interface SaveData {
  version: 1;
  settings: { muted: boolean; boil: boolean };
  /** Legacy single-stage progress (still written so old saves keep working). */
  progress: Record<FactionId, { stage1Cleared: boolean; bestStars: number }>;
  /** Per-campaign map progress, challenge completions and star trees. */
  campaign: Record<FactionId, CampaignProgress>;
  /** Active hero and persistent Lv. 1–10 combat XP per campaign. */
  heroes: Record<FactionId, HeroLineup>;
  checkpoint: BattleCheckpoint | null;
  /** Enemy classes encountered (Field Manual unlocks). */
  seen: EnemyArchetype[];
}
