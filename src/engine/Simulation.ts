// ─────────────────────────────────────────────────────────────────────────────
// Headless battle simulation. Pure TypeScript, no DOM: stepped at a fixed 60 Hz
// by the host. Emits SimEvents that the renderer and sound engine consume.
//
// Phase 2 adds Tier-4 specialisations with purchasable skills, ground hazards
// (mines, wire, phosphorus, smoke), status effects and the 14-class roster.
// ─────────────────────────────────────────────────────────────────────────────
import {
  ABILITIES,
  ASSAULT,
  BUNKER,
  ENEMIES,
  SQUADS,
  TECH,
  FACTIONS,
  PALETTE,
  SELL_RATIO,
  towerById,
  towersFor,
} from '../data/factions';
import type {
  AbilityState,
  BattleCheckpoint,
  BattleMode,
  BattleStatus,
  BranchId,
  DamageType,
  EnemyArchetype,
  EnemyState,
  FactionId,
  GarrisonStats,
  Hazard,
  HazardKind,
  ImpactEffect,
  PendingBarrage,
  PendingSalvo,
  ProjectileState,
  SimEvent,
  SoldierUnit,
  StageDef,
  StatusEffects,
  StrafeRun,
  TechDef,
  TowerArchetype,
  TowerState,
  TowerTierStats,
  Vec2,
  WaveRuntime,
} from '../types/game';
import { PathSpline, dist } from './path';
import { Rng } from './rng';

export const FIXED_DT = 1 / 60;

const PAD_RADIUS = 34;
const SOLDIER_SPEED = 78;
const ENGAGE_RADIUS = 72;
const LEASH_RADIUS = 115;
const MAX_REINFORCE_SNAP = 90;
const MAX_MINES_PER_TOWER = 4;
const AMBUSH_IDLE = 2;
/** Formation offsets around a rally point. */
const FORMATION: Vec2[] = [
  { x: 0, y: -12 },
  { x: -15, y: 9 },
  { x: 15, y: 9 },
  { x: 0, y: 20 },
];

export interface SimHooks {
  /** Called whenever a wave is fully cleared (auto-save point). */
  onCheckpoint?: (cp: BattleCheckpoint) => void;
}

// ── Tower stat helpers (shared with the UI) ─────────────────────────────────

export function branchOf(t: TowerState): BranchId | null {
  return t.branch >= 0 ? t.def.branches[t.branch].id : null;
}

export function towerStats(t: TowerState): TowerTierStats {
  return t.branch >= 0 ? t.def.branches[t.branch].stats : t.def.tiers[t.tier];
}

/** Value of skill `i` at its current rank (0 if unpurchased). */
export function skillVal(t: TowerState, i: 0 | 1): number {
  if (t.branch < 0 || t.skills[i] <= 0) return 0;
  return t.def.branches[t.branch].skills[i].values[t.skills[i] - 1];
}

export function towerRange(t: TowerState): number {
  let r = towerStats(t).range;
  if (branchOf(t) === 'kanone') r *= 1 + skillVal(t, 1);
  return r * (1 + t.fortified);
}

const freshStatus = (): StatusEffects => ({
  burn: 0, burnDps: 0, mark: 0, suppress: 0, stun: 0, shred: 0, slow: 0, flee: 0, buffed: false, smoke: 0, blind: 0, healed: 99,
});

export class Simulation {
  readonly stage: StageDef;
  /** The player's faction. */
  readonly faction: FactionId;
  /** Faction of the units walking the road (enemies in defend, the player's squads in attack). */
  readonly enemyFaction: FactionId;
  /** Faction that owns the towers and garrison soldiers. */
  readonly towerFaction: FactionId;
  readonly mode: BattleMode;
  readonly paths: PathSpline[];
  readonly rng: Rng;

  gold: number;
  lives: number;
  status: BattleStatus = 'prep';
  time = 0;

  enemies: EnemyState[] = [];
  towers: TowerState[] = [];
  soldiers: SoldierUnit[] = [];
  projectiles: ProjectileState[] = [];
  hazards: Hazard[] = [];
  abilities: AbilityState[];
  strafes: StrafeRun[] = [];
  barrages: PendingBarrage[] = [];
  salvos: PendingSalvo[] = [];
  padTower: number[];
  wave: WaveRuntime;
  /** Events produced since the host last drained them. */
  events: SimEvent[] = [];
  hooks: SimHooks;
  /** Enemy classes spawned so far in this battle. */
  readonly seen = new Set<EnemyArchetype>();

  // ── Attack-mode state ──
  /** Breakthrough points scored. */
  points = 0;
  /** Mission time remaining (s). */
  timer = 0;
  /** Lane new squads are routed onto. */
  route = 0;
  /** Hold flare: units stop at these path distances until ADVANCE. */
  flare: { pos: Vec2; d: number[] } | null = null;
  /** Per-squad cooldowns (index matches SQUADS). */
  squadCd: number[] = SQUADS.map(() => 0);
  readonly tech = new Set<TechDef['id']>();
  readonly checkpointsHit = new Set<number>();
  private deployQueue: { archetype: EnemyArchetype; path: number; timer: number; camo: boolean }[] = [];

  private nextId = 1;

  constructor(stage: StageDef, checkpoint?: BattleCheckpoint | null, hooks: SimHooks = {}) {
    this.stage = stage;
    this.faction = stage.faction;
    this.mode = stage.mode;
    this.enemyFaction = this.mode === 'attack' ? stage.faction : FACTIONS[stage.faction].enemyOf;
    this.towerFaction = this.mode === 'attack' ? FACTIONS[stage.faction].enemyOf : stage.faction;
    this.paths = stage.paths.map((p) => new PathSpline(p));
    this.rng = new Rng(stage.seed * 7 + 13);
    this.hooks = hooks;
    this.gold = stage.startGold;
    this.lives = stage.startLives;
    this.padTower = stage.pads.map(() => -1);
    this.abilities = ABILITIES[this.faction].map((def) => ({ def, cooldown: 0 }));
    this.wave = {
      next: 0,
      launched: 0,
      countdown: stage.waves[0]?.prepTime ?? Infinity,
      countdownMax: stage.waves[0]?.prepTime ?? Infinity,
      ready: true,
      spawners: [],
      cleared: 0,
    };
    if (this.mode === 'attack' && stage.attack) this.setupAttack();
    else if (checkpoint) this.restore(checkpoint);
  }

  private setupAttack(): void {
    const cfg = this.stage.attack!;
    this.gold = cfg.startSupplies;
    this.timer = cfg.timeLimit;
    this.lives = 0;
    for (const f of cfg.fortifications) {
      const t = this.placeTower(f.pad, f.defId, f.tier, 0, f.rally);
      if (f.branch === 0 || f.branch === 1) {
        t.branch = f.branch;
        t.skills = f.skills ? [...f.skills] : [0, 0];
        this.refreshGarrison(t);
      }
      t.buildAnim = 0;
      t.maxHp = t.hp = bunkerHp(t);
      for (const s of this.soldiers) if (s.towerId === t.id) s.pos = { ...s.home };
    }
    for (const h of cfg.hazards) this.addHazard(h.kind, { x: h.x, y: h.y }, h.kind === 'mine' ? 14 : 46, Infinity, -1, h.value, h.kind === 'wire' ? 0.45 : 0);
  }

  // ── Public queries ────────────────────────────────────────────────────────

  get totalWaves(): number {
    return this.stage.waves.length;
  }

  get displayWave(): number {
    return Math.max(1, Math.min(this.totalWaves, this.wave.launched));
  }

  get stars(): number {
    if (this.mode === 'attack') {
      const left = this.timer / (this.stage.attack?.timeLimit ?? 1);
      return left >= 0.45 ? 3 : left >= 0.2 ? 2 : 1;
    }
    const ratio = this.lives / this.stage.startLives;
    return ratio >= 0.9 ? 3 : ratio >= 0.5 ? 2 : 1;
  }

  padAt(p: Vec2): number {
    let best = -1;
    let bestD = PAD_RADIUS;
    this.stage.pads.forEach((pad, i) => {
      const d = dist(pad, p);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    });
    return best;
  }

  towerById(id: number): TowerState | undefined {
    return this.towers.find((t) => t.id === id);
  }

  towerOnPad(pad: number): TowerState | undefined {
    const id = this.padTower[pad];
    return id >= 0 ? this.towerById(id) : undefined;
  }

  nearestRoad(p: Vec2): { x: number; y: number; dist: number; angle: number; path: number; d: number } {
    let best = { x: p.x, y: p.y, dist: Infinity, angle: 0, path: 0, d: 0 };
    this.paths.forEach((path, i) => {
      const n = path.nearest(p);
      if (n.dist < best.dist) best = { x: n.x, y: n.y, dist: n.dist, angle: n.angle, path: i, d: n.d };
    });
    return best;
  }

  buildCost(archetype: TowerArchetype): number {
    return towersFor(this.faction).find((t) => t.archetype === archetype)!.tiers[0].cost;
  }

  /** Cost of the next Tier 1–3 upgrade (null at Tier 3 or beyond). */
  upgradeCost(t: TowerState): number | null {
    return t.branch < 0 && t.tier < t.def.tiers.length - 1 ? t.def.tiers[t.tier + 1].cost : null;
  }

  canChooseBranch(t: TowerState): boolean {
    return t.branch < 0 && t.tier >= t.def.tiers.length - 1;
  }

  skillCost(t: TowerState, i: 0 | 1): number | null {
    if (t.branch < 0 || t.skills[i] >= 3) return null;
    return t.def.branches[t.branch].skills[i].costs[t.skills[i]];
  }

  sellValue(t: TowerState): number {
    return Math.floor(t.invested * SELL_RATIO);
  }

  isCamouflaged(s: SoldierUnit): boolean {
    if (s.towerId < 0 || s.state === 'fighting') return false;
    const t = this.towerById(s.towerId);
    return !!t && branchOf(t) === 'rangers';
  }

  // ── Player commands ───────────────────────────────────────────────────────

  build(pad: number, archetype: TowerArchetype): boolean {
    if (this.isOver() || this.padTower[pad] !== -1) return false;
    if (this.stage.restrictions?.towers.includes(archetype)) return false;
    const def = towersFor(this.faction).find((t) => t.archetype === archetype)!;
    const cost = def.tiers[0].cost;
    if (this.gold < cost) return false;
    this.gold -= cost;
    const tower = this.placeTower(pad, def.id, 0, cost);
    this.events.push({ type: 'build', x: tower.pos.x, y: tower.pos.y });
    return true;
  }

  upgrade(towerId: number): boolean {
    const t = this.towerById(towerId);
    if (!t || this.isOver()) return false;
    const cost = this.upgradeCost(t);
    if (cost === null || this.gold < cost) return false;
    this.gold -= cost;
    t.tier += 1;
    t.invested += cost;
    t.buildAnim = 1;
    this.refreshGarrison(t);
    this.events.push({ type: 'upgrade', x: t.pos.x, y: t.pos.y });
    return true;
  }

  /** Promote a Tier-3 tower into one of its two Tier-4 specialisations. */
  chooseBranch(towerId: number, idx: 0 | 1): boolean {
    const t = this.towerById(towerId);
    if (!t || this.isOver() || !this.canChooseBranch(t)) return false;
    const b = t.def.branches[idx];
    if (this.gold < b.cost) return false;
    this.gold -= b.cost;
    t.branch = idx;
    t.invested += b.cost;
    t.buildAnim = 1;
    this.refreshGarrison(t);
    this.events.push({ type: 'branch', x: t.pos.x, y: t.pos.y, name: b.name });
    return true;
  }

  buySkill(towerId: number, i: 0 | 1): boolean {
    const t = this.towerById(towerId);
    if (!t || this.isOver()) return false;
    const cost = this.skillCost(t, i);
    if (cost === null || this.gold < cost) return false;
    this.gold -= cost;
    t.skills[i] += 1;
    t.invested += cost;
    const sk = t.def.branches[t.branch].skills[i];
    if (branchOf(t) === 'engineers' && i === 1) this.deployWire(t);
    this.events.push({ type: 'skill', x: t.pos.x, y: t.pos.y, name: sk.name, rank: t.skills[i] });
    return true;
  }

  sell(towerId: number): boolean {
    const t = this.towerById(towerId);
    if (!t || this.isOver()) return false;
    const refund = this.sellValue(t);
    this.gold += refund;
    for (const s of this.soldiers) if (s.towerId === t.id) this.removeSoldier(s);
    this.hazards = this.hazards.filter((h) => h.towerId !== t.id || h.kind === 'fire' || h.kind === 'smoke');
    this.padTower[t.pad] = -1;
    this.towers = this.towers.filter((x) => x !== t);
    this.events.push({ type: 'sell', x: t.pos.x, y: t.pos.y });
    this.events.push({ type: 'callout', x: t.pos.x, y: t.pos.y - 30, text: `+${refund}g`, color: PALETTE.amber });
    return true;
  }

  /** Move a barracks rally flag. Clamped to tower radius and snapped onto the road. */
  setRally(towerId: number, p: Vec2): boolean {
    const t = this.towerById(towerId);
    if (!t || t.def.archetype !== 'barracks') return false;
    const range = towerRange(t);
    let target = { ...p };
    const d = dist(t.pos, target);
    if (d > range) {
      target = { x: t.pos.x + ((target.x - t.pos.x) / d) * range, y: t.pos.y + ((target.y - t.pos.y) / d) * range };
    }
    const road = this.nearestRoad(target);
    if (road.dist < 48 && dist(t.pos, road) <= range + 4) target = { x: road.x, y: road.y };
    t.rally = target;
    for (const s of this.soldiers) {
      if (s.towerId !== t.id) continue;
      s.home = formationPoint(target, s.slot);
      this.releaseTarget(s);
    }
    for (const h of this.hazards) if (h.towerId === t.id && h.kind === 'wire') h.pos = { ...target };
    return true;
  }

  /** Call the pending wave early. Returns gold awarded. */
  callNextWave(): number {
    const w = this.wave;
    if (!w.ready || this.isOver() || w.next >= this.totalWaves) return 0;
    let bonus = 0;
    if (Number.isFinite(w.countdown) && w.countdown > 0) {
      bonus = Math.round(w.countdown * 1.6);
      this.gold += bonus;
      for (const a of this.abilities) a.cooldown = Math.max(0, a.cooldown - w.countdown * 0.5);
      const icon = this.stage.callIcons[0];
      this.events.push({ type: 'callout', x: icon.x, y: icon.y + 40, text: `+${bonus}g EARLY!`, color: PALETTE.amber, big: true });
    }
    this.launchWave();
    return bonus;
  }

  useAbility(slot: number, p: Vec2): boolean {
    const a = this.abilities[slot];
    if (!a || a.cooldown > 0 || this.isOver()) return false;
    const def = a.def;
    if (def.kind === 'strafe') {
      const road = this.nearestRoad(p);
      const ang = road.dist < 120 ? road.angle : 0;
      const half = (def.length ?? 320) / 2;
      const dx = Math.cos(ang) * half;
      const dy = Math.sin(ang) * half;
      const run: StrafeRun = {
        from: { x: p.x + dx, y: p.y + dy },
        to: { x: p.x - dx, y: p.y - dy },
        t: 0,
        duration: 1.05,
        hitIds: new Set(),
        damage: def.damage,
        radius: def.radius,
      };
      this.strafes.push(run);
      this.events.push({ type: 'strafeStart', from: run.from, to: run.to, duration: run.duration });
    } else if (def.kind === 'barrage') {
      this.barrages.push({ at: { ...p }, remaining: def.shells ?? 8, timer: 0.15, def });
      this.events.push({ type: 'whistle', x: p.x, y: p.y, duration: 1.0 });
    } else if (this.mode === 'attack') {
      const road = this.nearestRoad(p);
      if (road.dist > MAX_REINFORCE_SNAP) return false;
      for (let i = 0; i < 3; i++) {
        const e = this.spawnEnemy('assault', road.path, Math.max(1, road.d - i * 12));
        e.maxHp = e.hp = Math.round(e.def.hp * 1.6);
        e.dropTimer = 1.4 + i * 0.15;
        e.camo = true;
      }
      if (this.status === 'prep') this.status = 'running';
      this.events.push({ type: 'parachute', x: road.x, y: road.y });
    } else {
      const road = this.nearestRoad(p);
      if (road.dist > MAX_REINFORCE_SNAP) return false;
      const g = def.garrison!;
      const at = { x: road.x, y: road.y };
      for (let i = 0; i < g.count; i++) {
        const s = this.makeSoldier(-1, i + 1, at, g);
        s.pos = formationPoint(at, i + 1);
        s.home = { ...s.pos };
        s.state = 'dropping';
        s.dropTimer = 0.9;
        s.lifetime = g.lifetime;
        this.soldiers.push(s);
      }
      this.events.push({ type: 'drop', x: at.x, y: at.y });
      if (this.faction === 'allied') this.events.push({ type: 'parachute', x: at.x, y: at.y });
    }
    a.cooldown = def.cooldown;
    return true;
  }

  // ── Attack-mode commands ──────────────────────────────────────────────────

  /** Iron Mode: this squad is not released to the sector. */
  squadLocked(i: number): boolean {
    const sq = SQUADS[i];
    return !!sq && !!this.stage.restrictions?.squads.includes(sq.id);
  }

  canDeploy(i: number): boolean {
    const sq = SQUADS[i];
    return !!sq && this.mode === 'attack' && !this.isOver() && !this.squadLocked(i) && this.squadCd[i] <= 0 && this.gold >= sq.cost;
  }

  /** Deploy a squad onto the currently routed lane. */
  deploySquad(i: number): boolean {
    if (!this.canDeploy(i)) return false;
    const sq = SQUADS[i];
    this.gold -= sq.cost;
    this.squadCd[i] = sq.cooldown;
    for (let k = 0; k < sq.count; k++) this.deployQueue.push({ archetype: sq.archetype, path: this.route, timer: k * 0.45, camo: !!sq.camo });
    if (this.status === 'prep') this.status = 'running';
    const at = this.paths[this.route].sample(40);
    this.events.push({ type: 'deploy', x: at.x, y: at.y, squad: sq.id });
    return true;
  }

  setRoute(r: number): void {
    this.route = Math.max(0, Math.min(this.paths.length - 1, r));
  }

  /** Drop a hold flare on the road (null = ADVANCE). Returns false if too far from a road. */
  setFlare(p: Vec2 | null): boolean {
    if (!p) {
      this.flare = null;
      return true;
    }
    const road = this.nearestRoad(p);
    if (road.dist > 60) return false;
    const pos = { x: road.x, y: road.y };
    this.flare = {
      pos,
      d: this.paths.map((path) => {
        const n = path.nearest(pos);
        return n.dist < 40 ? n.d : -1;
      }),
    };
    return true;
  }

  canBuyTech(id: TechDef['id']): boolean {
    const t = TECH.find((x) => x.id === id);
    return !!t && this.mode === 'attack' && !this.tech.has(id) && this.gold >= t.cost && !this.isOver();
  }

  buyTech(id: TechDef['id']): boolean {
    if (!this.canBuyTech(id)) return false;
    const t = TECH.find((x) => x.id === id)!;
    this.gold -= t.cost;
    this.tech.add(id);
    this.events.push({ type: 'callout', x: 640, y: 300, text: t.name.toUpperCase(), color: PALETTE.amber, big: true });
    return true;
  }

  checkpoint(): BattleCheckpoint {
    return {
      faction: this.faction,
      stageId: this.stage.id,
      nextWave: this.wave.next,
      gold: this.gold,
      lives: this.lives,
      towers: this.towers.map((t) => ({
        pad: t.pad, defId: t.defId, tier: t.tier, rally: { ...t.rally }, invested: t.invested, branch: t.branch, skills: [...t.skills] as [number, number],
      })),
      savedAt: Date.now(),
    };
  }

  isOver(): boolean {
    return this.status === 'victory' || this.status === 'defeat';
  }

  /** Debug / test helper: spawn an enemy on a lane immediately. */
  debugSpawn(archetype: EnemyArchetype, path = 0, atDist = 0): EnemyState {
    return this.spawnEnemy(archetype, path, atDist);
  }

  // ── Simulation step ───────────────────────────────────────────────────────

  step(dt: number = FIXED_DT): void {
    if (this.isOver()) return;
    this.time += dt;
    if (this.mode === 'attack') this.updateAttack(dt);
    else this.updateWaves(dt);
    this.applyFields(dt);
    this.updateHazards(dt);
    this.updateEnemies(dt);
    this.updateSoldiers(dt);
    this.updateTowers(dt);
    this.updateSalvos(dt);
    this.updateProjectiles(dt);
    this.updateAbilities(dt);

    if (this.enemies.some((e) => !e.alive)) this.enemies = this.enemies.filter((e) => e.alive);
    if (this.projectiles.some((p) => !p.alive)) this.projectiles = this.projectiles.filter((p) => p.alive);
    if (this.soldiers.some((s) => !s.alive)) this.soldiers = this.soldiers.filter((s) => s.alive);
    if (this.hazards.some((h) => h.life <= 0)) this.hazards = this.hazards.filter((h) => h.life > 0);

    if (this.mode === 'defend') this.checkClear();
  }

  private updateAttack(dt: number): void {
    for (let i = 0; i < this.squadCd.length; i++) this.squadCd[i] = Math.max(0, this.squadCd[i] - dt);
    for (const q of this.deployQueue) {
      q.timer -= dt;
      if (q.timer > 0) continue;
      const e = this.spawnEnemy(q.archetype, q.path, 0);
      e.camo = q.camo;
      // Player squads are veterans: tougher than their enemy-side counterparts.
      const k = e.def.armorClass === 'infantry' ? 1.6 : 1.8;
      e.maxHp = e.hp = Math.round(e.def.hp * k);
    }
    this.deployQueue = this.deployQueue.filter((q) => q.timer > 0);
    if (this.status !== 'running') return;
    const cfg = this.stage.attack!;
    this.gold += cfg.income * dt;
    this.timer = Math.max(0, this.timer - dt);
    if (this.timer <= 0) {
      this.status = 'defeat';
      this.events.push({ type: 'callout', x: 640, y: 300, text: 'OUT OF TIME', color: PALETTE.crimson, big: true });
      this.events.push({ type: 'defeat' });
    }
  }

  // ── Waves ─────────────────────────────────────────────────────────────────

  private launchWave(): void {
    const w = this.wave;
    const idx = w.next;
    const def = this.stage.waves[idx];
    for (const group of def.groups) w.spawners.push({ group, spawned: 0, timer: group.delay, wave: idx });
    w.next += 1;
    w.launched += 1;
    w.ready = false;
    w.countdown = Infinity;
    if (this.status === 'prep') this.status = 'running';
    this.events.push({ type: 'waveStart', wave: w.launched, total: this.totalWaves });
  }

  private updateWaves(dt: number): void {
    const w = this.wave;
    for (const sp of w.spawners) {
      if (sp.spawned >= sp.group.count) continue;
      sp.timer -= dt;
      while (sp.timer <= 0 && sp.spawned < sp.group.count) {
        this.spawnEnemy(sp.group.enemy, sp.group.path, 0);
        sp.spawned += 1;
        sp.timer += sp.group.interval;
      }
    }
    const spawningDone = w.spawners.every((s) => s.spawned >= s.group.count);
    if (spawningDone && w.spawners.length) w.spawners = [];

    if (!w.ready && w.next < this.totalWaves && spawningDone && w.launched > 0) {
      w.ready = true;
      w.countdown = this.stage.waves[w.next].prepTime;
      w.countdownMax = w.countdown;
    }
    if (w.ready && Number.isFinite(w.countdown)) {
      w.countdown -= dt;
      if (w.countdown <= 0) this.launchWave();
    }
  }

  private checkClear(): void {
    if (this.isOver()) return;
    const w = this.wave;
    if (w.launched > w.cleared && w.spawners.length === 0 && this.enemies.length === 0) {
      w.cleared = w.launched;
      this.events.push({ type: 'waveCleared', wave: w.cleared });
      if (w.cleared < this.totalWaves) {
        // Supply drop for holding the line.
        const drop = 30 + 10 * w.cleared;
        this.gold += drop;
        const icon = this.stage.callIcons[0];
        this.events.push({ type: 'callout', x: Math.min(1100, icon.x), y: 120, text: `SUPPLY DROP +${drop}g`, color: PALETTE.amber, big: true });
      }
      if (w.cleared >= this.totalWaves) {
        this.status = 'victory';
        this.events.push({ type: 'victory' });
      }
      this.hooks.onCheckpoint?.(this.checkpoint());
    }
  }

  // ── Area effects computed each tick (auras, smoke, fortification) ─────────

  private applyFields(dt: number): void {
    for (const e of this.enemies) {
      e.status.buffed = false;
      e.status.slow = 0;
      e.status.blind = 0;
    }
    for (const s of this.soldiers) s.evasion = 0;
    for (const t of this.towers) t.fortified = 0;

    // Officer command auras.
    for (const o of this.enemies) {
      const aura = o.def.traits.aura;
      if (!aura || !o.alive || o.dropTimer > 0) continue;
      for (const e of this.enemies) if (e !== o && dist(e.pos, o.pos) <= aura.radius) e.status.buffed = true;
    }

    for (const t of this.towers) {
      const b = branchOf(t);
      // Jagdpanther smoke screen: evasion for nearby blockers.
      if (b === 'jagdpanther' && t.skills[1] > 0) {
        const ev = skillVal(t, 1);
        for (const s of this.soldiers) if (s.state !== 'dead' && dist(s.pos, t.pos) < 160) s.evasion = Math.max(s.evasion, ev);
      }
      // Field Fortification: range for nearby towers, repairs nearby squads.
      if (b === 'sspioneer' && t.skills[1] > 0) {
        const bonus = skillVal(t, 1);
        for (const o of this.towers) if (o !== t && dist(o.pos, t.pos) < 170) o.fortified = Math.max(o.fortified, bonus);
        const heal = 3 + 3 * t.skills[1];
        for (const s of this.soldiers) {
          if (s.state === 'dead' || s.hp >= s.maxHp) continue;
          const owner = s.towerId >= 0 ? this.towerById(s.towerId) : undefined;
          if (owner && dist(owner.pos, t.pos) < 170) s.hp = Math.min(s.maxHp, s.hp + heal * dt);
        }
      }
    }
  }

  // ── Hazards ───────────────────────────────────────────────────────────────

  private addHazard(kind: HazardKind, pos: Vec2, radius: number, life: number, towerId: number, value: number, value2 = 0, arm = 0): Hazard {
    const h: Hazard = { id: this.nextId++, kind, pos: { ...pos }, radius, life, towerId, value, value2, arm };
    this.hazards.push(h);
    return h;
  }

  private deployWire(t: TowerState): void {
    const existing = this.hazards.find((h) => h.towerId === t.id && h.kind === 'wire');
    const dps = skillVal(t, 1);
    if (existing) existing.value = dps;
    else this.addHazard('wire', t.rally, 46, Infinity, t.id, dps, 0.45);
  }

  private updateHazards(dt: number): void {
    for (const h of this.hazards) {
      if (h.life <= 0) continue;
      h.life -= dt;
      h.arm = Math.max(0, h.arm - dt);
      switch (h.kind) {
        case 'mine': {
          if (h.arm > 0) break;
          for (const e of this.enemies) {
            if (!e.alive || e.dropTimer > 0) continue;
            const d = dist(e.pos, h.pos);
            if (e.def.traits.disarm && d < 24) {
              h.life = 0;
              this.events.push({ type: 'callout', x: h.pos.x, y: h.pos.y - 16, text: 'DISARMED', color: PALETTE.parchment });
              break;
            }
            if (d < 14 + e.def.radius) {
              h.life = 0;
              this.events.push({ type: 'mine', x: h.pos.x, y: h.pos.y });
              this.events.push({ type: 'explosion', x: h.pos.x, y: h.pos.y, radius: 55, heavy: true });
              for (const o of this.enemies) {
                if (!o.alive || o.dropTimer > 0 || dist(o.pos, h.pos) > 55 + o.def.radius) continue;
                o.status.shred = 6;
                this.damageEnemy(o, h.value, 'explosive', 0.7, false);
              }
              break;
            }
          }
          break;
        }
        case 'wire': {
          for (const e of this.enemies) {
            if (!e.alive || e.dropTimer > 0 || dist(e.pos, h.pos) > h.radius) continue;
            if (e.def.traits.disarm) {
              h.life = 0;
              const t = this.towerById(h.towerId);
              if (t) t.t4.wireDown = 15;
              this.events.push({ type: 'callout', x: h.pos.x, y: h.pos.y - 18, text: 'WIRE CUT!', color: PALETTE.parchment });
              break;
            }
            if (e.def.armorClass !== 'infantry') continue;
            e.status.slow = Math.max(e.status.slow, h.value2);
            this.damageEnemy(e, h.value * dt, 'fire', 1, false);
          }
          break;
        }
        case 'fire': {
          for (const e of this.enemies) {
            if (!e.alive || e.dropTimer > 0 || dist(e.pos, h.pos) > h.radius) continue;
            const k = e.def.armorClass === 'infantry' ? 1 : 0.3;
            e.status.shred = Math.max(e.status.shred, 1);
            this.damageEnemy(e, h.value * k * dt, 'fire', 1, false);
          }
          break;
        }
        case 'smoke':
        case 'screen': {
          for (const e of this.enemies) if (e.alive && dist(e.pos, h.pos) <= h.radius) e.status.blind = Math.max(e.status.blind, h.value);
          break;
        }
      }
    }
  }

  // ── Enemies ───────────────────────────────────────────────────────────────

  private spawnEnemy(archetype: EnemyArchetype, path: number, atDist: number, near?: Vec2): EnemyState {
    const def = ENEMIES[archetype];
    const spread = def.armorClass === 'infantry' ? 15 : 5;
    const e: EnemyState = {
      id: this.nextId++,
      archetype,
      def,
      hp: def.hp,
      maxHp: def.hp,
      path,
      dist: atDist,
      lane: this.rng.range(-spread, spread),
      pos: near ? { ...near } : { x: 0, y: 0 },
      heading: 0,
      blockerId: -1,
      attackTimer: def.attackInterval * this.rng.range(0.3, 1),
      healTimer: def.heal ? def.heal.interval : 1,
      flash: 0,
      anim: this.rng.next() * 10,
      status: freshStatus(),
      blockTime: 0,
      noBlock: 0,
      dropTimer: 0,
      deployed: false,
      abilityTimer: this.rng.range(1.5, 3),
      haltTimer: 0,
      smokeUsed: 0,
      panicRolled: false,
      camo: false,
      fireTimer: this.rng.range(0.2, 0.8),
      alive: true,
    };
    if (def.traits.airborne && atDist === 0) {
      // Silk drop behind the front line.
      const len = this.paths[path].length;
      e.dist = len * this.rng.range(0.42, 0.62);
      e.dropTimer = 1.4;
      this.placeEnemy(e);
      this.events.push({ type: 'parachute', x: e.pos.x, y: e.pos.y });
    } else if (!near) this.placeEnemy(e);
    this.enemies.push(e);
    if (!this.seen.has(archetype)) {
      this.seen.add(archetype);
      this.events.push({ type: 'newEnemy', archetype });
    }
    const escort = def.traits.escort;
    if (escort) for (let i = 0; i < escort.count; i++) this.spawnEnemy(escort.archetype, path, Math.max(0, atDist - 14 - i * 12));
    return e;
  }

  private placeEnemy(e: EnemyState): void {
    const s = this.paths[e.path].sample(e.dist);
    const nx = -Math.sin(s.angle);
    const ny = Math.cos(s.angle);
    e.pos.x = s.x + nx * e.lane;
    e.pos.y = s.y + ny * e.lane;
    e.heading = s.angle;
  }

  /** A soldier an enemy's ranged weapon can see (not camouflaged). */
  private rangedSoldierTarget(e: EnemyState, range: number): SoldierUnit | undefined {
    let best: SoldierUnit | undefined;
    let bestD = range;
    for (const s of this.soldiers) {
      if (!s.alive || s.state === 'dead' || s.state === 'dropping' || this.isCamouflaged(s)) continue;
      const d = dist(s.pos, e.pos);
      if (d < bestD) {
        bestD = d;
        best = s;
      }
    }
    return best;
  }

  private hostileShot(e: EnemyState, to: Vec2, kind: 'shell' | 'rocket', damage: number, splash: number, duration: number, arc: number): void {
    this.projectiles.push({
      id: this.nextId++, kind, from: { x: e.pos.x, y: e.pos.y - 10 }, to: { ...to }, pos: { x: e.pos.x, y: e.pos.y - 10 }, t: 0, duration,
      targetId: -1, damage, damageType: 'explosive', armorPierce: 0, splash, crit: false, arc, heavy: false, hostile: true,
      towerId: -1, effect: 'none', heavyMult: 1, alive: true,
    });
  }

  private updateEnemyAbilities(e: EnemyState, dt: number): void {
    const tr = e.def.traits;
    if (e.status.stun > 0) return;
    if (this.mode === 'attack') {
      // Player squads use their ASSAULT profiles instead (see unitFire).
      this.unitFire(e, dt);
      return;
    }
    e.abilityTimer -= dt;
    if (e.abilityTimer > 0) {
      // Crush runs on its own cadence below.
    } else if (tr.grenade) {
      const s = this.rangedSoldierTarget(e, tr.grenade.range);
      e.abilityTimer = s ? tr.grenade.interval : 0.5;
      if (s) {
        this.hostileShot(e, s.pos, 'shell', tr.grenade.damage, tr.grenade.radius, 0.7, 40);
        this.events.push({ type: 'shot', kind: 'grenade', x: e.pos.x, y: e.pos.y, tx: s.pos.x, ty: s.pos.y, angle: 0 });
      }
    } else if (tr.bombard) {
      const s = this.rangedSoldierTarget(e, tr.bombard.range);
      e.abilityTimer = s ? tr.bombard.interval : 0.7;
      if (s) {
        e.haltTimer = tr.bombard.halt;
        for (let i = 0; i < tr.bombard.rockets; i++) {
          const to = { x: s.pos.x + this.rng.range(-26, 26), y: s.pos.y + this.rng.range(-16, 16) };
          this.hostileShot(e, to, 'rocket', tr.bombard.damage, tr.bombard.radius, 0.8 + i * 0.18, 70);
        }
        this.events.push({ type: 'shot', kind: 'rocket', x: e.pos.x, y: e.pos.y, tx: s.pos.x, ty: s.pos.y, angle: e.heading });
      }
    } else if (tr.cannon) {
      const s = this.rangedSoldierTarget(e, tr.cannon.range);
      e.abilityTimer = s ? tr.cannon.interval : 0.5;
      if (s) {
        const d = dist(s.pos, e.pos);
        this.hostileShot(e, s.pos, 'shell', tr.cannon.damage, tr.cannon.radius, Math.max(0.12, d / 800), 0);
        const ang = Math.atan2(s.pos.y - e.pos.y, s.pos.x - e.pos.x);
        this.events.push({ type: 'shot', kind: 'tankgun', x: e.pos.x + Math.cos(ang) * 26, y: e.pos.y - 8 + Math.sin(ang) * 18, tx: s.pos.x, ty: s.pos.y, angle: ang });
      }
    } else {
      e.abilityTimer = 1;
    }
    // Super-heavy crush (uses healTimer as its cadence; bosses never heal).
    if (tr.crush) {
      e.healTimer -= dt;
      if (e.healTimer <= 0) {
        e.healTimer = tr.crush.interval;
        for (const s of this.soldiers) {
          if (s.state === 'dead' || s.state === 'dropping' || dist(s.pos, e.pos) > tr.crush.radius) continue;
          this.damageSoldier(s, tr.crush.damage * (1 - s.stats.armor));
          this.events.push({ type: 'callout', x: s.pos.x, y: s.pos.y - 24, text: 'CRUSHED!', color: PALETTE.crimson });
        }
      }
    }
  }

  private updateEnemies(dt: number): void {
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const st = e.status;
      e.flash = Math.max(0, e.flash - dt);
      st.healed += dt;
      st.stun = Math.max(0, st.stun - dt);
      st.mark = Math.max(0, st.mark - dt);
      st.shred = Math.max(0, st.shred - dt);
      st.flee = Math.max(0, st.flee - dt);
      st.smoke = Math.max(0, st.smoke - dt);
      st.suppress = Math.max(0, st.suppress - dt * 0.12);
      e.noBlock = Math.max(0, e.noBlock - dt);
      if (st.burn > 0) {
        st.burn -= dt;
        this.damageEnemy(e, st.burnDps * dt, 'fire', 0.5, false);
        if (st.burn <= 0) {
          st.burnDps = 0;
          e.panicRolled = false;
        }
        if (!e.alive) continue;
      }

      if (e.dropTimer > 0) {
        e.dropTimer -= dt;
        continue;
      }

      // Combat medic aura.
      if (e.def.heal) {
        e.healTimer -= dt;
        if (e.healTimer <= 0) {
          e.healTimer = e.def.heal.interval;
          let healed = false;
          for (const o of this.enemies) {
            if (!o.alive || o.hp >= o.maxHp || o.def.armorClass !== 'infantry') continue;
            if (dist(o.pos, e.pos) > e.def.heal.radius) continue;
            o.hp = Math.min(o.maxHp, o.hp + e.def.heal.amount);
            o.status.healed = 0;
            healed = true;
            this.events.push({ type: 'heal', x: o.pos.x, y: o.pos.y });
          }
          if (healed) this.events.push({ type: 'callout', x: e.pos.x, y: e.pos.y - 22, text: '+HP', color: PALETTE.heal });
        }
      }

      this.updateEnemyAbilities(e, dt);

      // Smoke defence (super-heavy).
      if (e.def.traits.smoke) {
        const ratio = e.hp / e.maxHp;
        const threshold = e.smokeUsed === 0 ? 0.66 : e.smokeUsed === 1 ? 0.33 : -1;
        if (ratio < threshold) {
          e.smokeUsed += 1;
          st.smoke = 4.5;
          this.events.push({ type: 'smoke', x: e.pos.x, y: e.pos.y, radius: 70 });
          this.events.push({ type: 'callout', x: e.pos.x, y: e.pos.y - 50, text: 'SMOKE!', color: PALETTE.parchment, big: true });
          for (let i = 0; i < 2; i++) this.spawnEnemy('assault', e.path, Math.max(0, e.dist - 20 - i * 12));
        }
      }

      // Blocked by a soldier?
      if (e.blockerId >= 0) {
        const s = this.soldiers.find((x) => x.id === e.blockerId);
        if (!s || !s.alive || s.state === 'dead' || s.targetId !== e.id) {
          e.blockerId = -1;
          e.blockTime = 0;
        } else {
          e.blockTime += dt;
          const slip = e.def.traits.slip;
          if (slip !== undefined && e.blockTime > slip && this.soldiers.filter((x) => x.targetId === e.id && x.state !== 'dead').length <= 1) {
            this.releaseTarget(s);
            e.noBlock = 2;
            e.blockTime = 0;
            this.events.push({ type: 'callout', x: e.pos.x, y: e.pos.y - 26, text: 'SLIPPED!', color: PALETTE.parchment });
          } else {
            if (s.state === 'fighting' && st.stun <= 0) {
              e.attackTimer -= dt / (1 + st.suppress);
              if (e.attackTimer <= 0) {
                e.attackTimer = e.def.attackInterval;
                const miss = this.rng.chance(st.blind) || this.rng.chance(s.evasion);
                if (miss) {
                  if (this.rng.chance(0.3)) this.events.push({ type: 'callout', x: s.pos.x, y: s.pos.y - 26, text: 'MISS', color: PALETTE.parchment });
                } else {
                  let dmg = this.rng.range(e.def.meleeDamage[0], e.def.meleeDamage[1]) * (1 - s.stats.armor);
                  dmg *= e.def.traits.antiGarrison ?? 1;
                  if (st.buffed) dmg *= 1.15;
                  this.damageSoldier(s, dmg);
                }
              }
            }
            continue;
          }
        }
      }

      if (st.stun > 0 || e.haltTimer > 0) {
        e.haltTimer = Math.max(0, e.haltTimer - dt);
        continue;
      }

      const aura = st.buffed ? 0.2 : 0;
      const speed = e.def.speed * (1 + aura) * (1 - st.suppress) * (1 - st.slow);
      e.anim += dt * speed * 0.12;
      if (st.flee > 0) {
        e.dist = Math.max(0, e.dist - speed * 0.8 * dt);
        this.placeEnemy(e);
        e.heading += Math.PI;
        continue;
      }
      let next = e.dist + speed * dt;
      // Attack mode: hold at the rally flare until ADVANCE.
      if (this.flare) {
        const fd = this.flare.d[e.path];
        if (fd >= 0 && e.dist <= fd + 2) {
          const stopAt = fd - (e.id % 6) * 7 - (e.def.armorClass === 'infantry' ? 16 : 0);
          next = Math.min(next, Math.max(e.dist, stopAt));
        }
      }
      if (next === e.dist) {
        e.anim -= dt * speed * 0.12;
        continue;
      }
      e.dist = next;
      const path = this.paths[e.path];
      if (this.mode === 'attack') {
        this.checkCheckpoints(e);
        if (e.camo) this.updateCamo(e);
      }
      if (e.dist >= path.length && this.mode === 'attack') {
        e.alive = false;
        this.points += e.def.livesCost;
        this.events.push({ type: 'breakthrough', x: e.pos.x, y: e.pos.y, points: e.def.livesCost });
        this.events.push({ type: 'callout', x: Math.max(60, e.pos.x), y: e.pos.y - 24, text: `+${e.def.livesCost} BREAKTHROUGH`, color: PALETTE.steel, big: true });
        if (this.points >= (this.stage.attack?.target ?? Infinity) && !this.isOver()) {
          this.status = 'victory';
          this.events.push({ type: 'victory' });
        }
        continue;
      }
      if (e.dist >= path.length) {
        e.alive = false;
        this.lives = Math.max(0, this.lives - e.def.livesCost);
        this.events.push({ type: 'lifeLost', x: e.pos.x, y: e.pos.y, lives: this.lives });
        if (this.lives <= 0 && this.status !== 'defeat') {
          this.status = 'defeat';
          this.events.push({ type: 'defeat' });
        }
        continue;
      }
      this.placeEnemy(e);
    }
  }

  private checkCheckpoints(e: EnemyState): void {
    const cps = this.stage.attack?.checkpoints ?? [];
    cps.forEach((cp, i) => {
      if (cp.path !== e.path || this.checkpointsHit.has(i)) return;
      if (e.dist < cp.frac * this.paths[e.path].length) return;
      this.checkpointsHit.add(i);
      this.gold += cp.bonus;
      this.events.push({ type: 'checkpoint', x: e.pos.x, y: e.pos.y, bonus: cp.bonus });
      this.events.push({ type: 'callout', x: e.pos.x, y: e.pos.y - 30, text: `CHECKPOINT +${cp.bonus}`, color: PALETTE.amber, big: true });
    });
  }

  /** Rangers drop camouflage when they get close to a fortification. */
  private updateCamo(e: EnemyState): void {
    for (const t of this.towers) {
      if (dist(t.pos, e.pos) < 95) {
        e.camo = false;
        return;
      }
    }
    for (const s of this.soldiers) {
      if (s.state !== 'dead' && dist(s.pos, e.pos) < 60) {
        e.camo = false;
        return;
      }
    }
  }

  /** Attack mode: ranged fire of a player unit at garrison troops or bunkers. */
  private unitFire(e: EnemyState, dt: number): void {
    const prof = ASSAULT[e.archetype];
    if (!prof || e.dropTimer > 0) return;
    e.fireTimer -= dt / (1 + e.status.suppress);
    if (e.fireTimer > 0) return;
    let sol: SoldierUnit | undefined;
    let solD = prof.range;
    for (const s of this.soldiers) {
      if (!s.alive || s.state === 'dead' || s.state === 'dropping') continue;
      const d = dist(s.pos, e.pos);
      if (d < solD) {
        solD = d;
        sol = s;
      }
    }
    let tw: TowerState | undefined;
    let twD = prof.range + 24;
    for (const t of this.towers) {
      const d = dist(t.pos, e.pos);
      if (d < twD) {
        twD = d;
        tw = t;
      }
    }
    const useTower = tw && (prof.preferBunker || !sol);
    if (!useTower && !sol) {
      e.fireTimer = 0.25;
      return;
    }
    e.fireTimer = prof.interval * this.rng.range(0.85, 1.15);
    e.camo = false;
    let dmg = this.rng.range(prof.damage[0], prof.damage[1]);
    let pierce = prof.pierce;
    let bunkerMult = prof.vsBunker;
    if ((e.archetype === 'assault' || e.archetype === 'para') && this.tech.has('thompson')) dmg *= 1.4;
    if ((e.archetype === 'tank' || e.archetype === 'heavy') && this.tech.has('sherman76')) {
      dmg *= 1.5;
      pierce = Math.min(1, pierce + 0.3);
    }
    if (e.archetype === 'sapper' && this.tech.has('satchel')) bunkerMult *= 2;
    const tp = useTower ? tw!.pos : sol!.pos;
    const ang = Math.atan2(tp.y - e.pos.y, tp.x - e.pos.x);
    if (prof.splash > 0) {
      const thrown = e.archetype === 'sapper';
      const d = dist(tp, e.pos);
      this.projectiles.push({
        id: this.nextId++, kind: 'shell', from: { x: e.pos.x, y: e.pos.y - 10 }, to: { ...tp }, pos: { x: e.pos.x, y: e.pos.y - 10 }, t: 0,
        duration: thrown ? 0.7 : Math.max(0.12, d / 800), targetId: -1, damage: dmg * prof.vsInfantry, damageType: 'explosive', armorPierce: pierce,
        splash: prof.splash, crit: false, arc: thrown ? 45 : 0, heavy: false, hostile: true, towerId: -1, effect: 'none', heavyMult: 1,
        bunkerMult: bunkerMult / prof.vsInfantry, suppress: prof.suppress, alive: true,
      });
      this.events.push({ type: 'shot', kind: thrown ? 'grenade' : 'tankgun', x: e.pos.x + Math.cos(ang) * 24, y: e.pos.y - 8 + Math.sin(ang) * 16, tx: tp.x, ty: tp.y, angle: ang });
      return;
    }
    this.events.push({ type: 'shot', kind: e.archetype === 'halftrack' ? 'mg' : 'rifle', x: e.pos.x + Math.cos(ang) * 8, y: e.pos.y - 14, tx: tp.x, ty: tp.y - 8, angle: ang });
    if (useTower) this.damageTower(tw!, dmg * bunkerMult, pierce, prof.suppress);
    else this.damageSoldier(sol!, dmg * prof.vsInfantry * (1 - sol!.stats.armor));
  }

  /** Attack mode: damage a fortification; destroys it at 0 HP. */
  private damageTower(t: TowerState, raw: number, pierce: number, suppress: number): void {
    if (this.mode !== 'attack' || t.hp <= 0) return;
    t.hp -= raw * (1 - t.armor * (1 - pierce));
    if (suppress > 0) t.suppressed = Math.max(t.suppressed, suppress);
    t.buildAnim = Math.max(t.buildAnim, 0.08);
    if (t.hp > 0) return;
    const bounty = Math.round(BUNKER[t.def.archetype].bounty * (1 + 0.25 * t.tier + (t.branch >= 0 ? 0.5 : 0)));
    this.gold += bounty;
    for (const s of this.soldiers) if (s.towerId === t.id) this.removeSoldier(s);
    this.hazards = this.hazards.filter((h) => h.towerId !== t.id);
    this.padTower[t.pad] = -1;
    this.towers = this.towers.filter((x) => x !== t);
    const name = t.branch >= 0 ? t.def.branches[t.branch].name : t.def.name;
    this.events.push({ type: 'towerDestroyed', x: t.pos.x, y: t.pos.y, archetype: t.def.archetype, name });
    this.events.push({ type: 'explosion', x: t.pos.x, y: t.pos.y, radius: 60, heavy: true });
    this.events.push({ type: 'callout', x: t.pos.x, y: t.pos.y - 50, text: `${name.toUpperCase()} DESTROYED`, color: PALETTE.amber, big: true });
    this.events.push({ type: 'callout', x: t.pos.x, y: t.pos.y - 26, text: `+${bounty}`, color: PALETTE.amber });
  }

  /** Apply damage; returns true if this hit killed the enemy. */
  private damageEnemy(e: EnemyState, raw: number, type: DamageType, pierce: number, crit: boolean, heavyMult = 1): boolean {
    if (!e.alive || raw <= 0) return false;
    const st = e.status;
    let armor = e.def.armor + (st.buffed ? (ENEMIES.officer.traits.aura?.armor ?? 0) : 0) - (st.shred > 0 ? 0.25 : 0);
    if (this.mode === 'attack' && e.def.armorClass !== 'infantry' && this.tech.has('skirts')) armor += 0.15;
    armor = Math.max(0, Math.min(0.95, armor));
    let dmg = raw * (1 - armor * (1 - pierce)) * (crit ? 2 : 1);
    if (type === 'melee' && e.def.armorClass !== 'infantry') dmg *= 0.25;
    if (e.def.armorClass === 'heavy') dmg *= heavyMult;
    if (st.mark > 0) dmg *= 1.2;
    if (st.smoke > 0) dmg *= 0.5;
    e.hp -= dmg;
    if (type !== 'fire' || raw > 2) e.flash = 0.12;
    if (crit) this.events.push({ type: 'callout', x: e.pos.x, y: e.pos.y - 26, text: 'CRIT!', color: PALETTE.crimson, big: true });
    const dep = e.def.traits.deploy;
    if (dep && !e.deployed && e.hp > 0 && e.hp <= e.maxHp / 2) this.deploy(e);
    if (e.hp <= 0) {
      this.killEnemy(e);
      return true;
    }
    return false;
  }

  private deploy(e: EnemyState): void {
    const dep = e.def.traits.deploy;
    if (!dep || e.deployed) return;
    e.deployed = true;
    for (let i = 0; i < dep.count; i++) {
      const child = this.spawnEnemy(dep.archetype, e.path, Math.max(0, e.dist - 6 - i * 9));
      child.lane = (i - 1) * this.rng.range(6, 12);
      this.placeEnemy(child);
    }
    this.events.push({ type: 'callout', x: e.pos.x, y: e.pos.y - 34, text: 'DISMOUNT!', color: PALETTE.parchment });
  }

  private burn(e: EnemyState, seconds: number, dps: number): void {
    e.status.burn = Math.max(e.status.burn, seconds);
    e.status.burnDps = Math.max(e.status.burnDps, dps);
  }

  private killEnemy(e: EnemyState): void {
    e.alive = false;
    if (this.mode === 'defend') {
      this.gold += e.def.bounty;
      this.events.push({ type: 'callout', x: e.pos.x, y: e.pos.y - 14, text: `+${e.def.bounty}g`, color: PALETTE.amber });
    }
    this.events.push({
      type: 'death', x: e.pos.x, y: e.pos.y, armored: e.def.armorClass !== 'infantry', faction: this.enemyFaction, archetype: e.archetype,
    });
    if (e.def.armorClass !== 'infantry') {
      this.events.push({ type: 'explosion', x: e.pos.x, y: e.pos.y, radius: e.def.radius * 2, heavy: e.def.armorClass === 'heavy' });
    }
    if (e.blockerId >= 0) {
      const s = this.soldiers.find((x) => x.id === e.blockerId);
      if (s) s.targetId = -1;
    }
    const blast = e.def.traits.deathBlast;
    if (blast) {
      this.events.push({ type: 'explosion', x: e.pos.x, y: e.pos.y, radius: blast.radius, heavy: false });
      this.events.push({ type: 'callout', x: e.pos.x, y: e.pos.y - 34, text: 'FWOOSH!', color: PALETTE.amber, big: true });
      for (const o of this.enemies) {
        if (o === e || !o.alive || dist(o.pos, e.pos) > blast.radius) continue;
        this.burn(o, 2, 8);
        this.damageEnemy(o, blast.damage, 'explosive', 0.3, false);
      }
    }
    if (e.def.traits.deploy && !e.deployed) this.deploy(e);
  }

  // ── Soldiers (garrison + reinforcements) ──────────────────────────────────

  private makeSoldier(towerId: number, slot: number, at: Vec2, stats: GarrisonStats): SoldierUnit {
    return {
      id: this.nextId++, towerId, slot, pos: { ...at }, home: formationPoint(at, slot), hp: stats.hp, maxHp: stats.hp, stats,
      state: 'moving', targetId: -1, attackTimer: 0, respawnTimer: 0, lifetime: Infinity, dropTimer: 0, facing: 1,
      anim: Math.random() * 10, flash: 0, idleTime: 0, ambush: false, evasion: 0, alive: true,
    };
  }

  private refreshGarrison(t: TowerState): void {
    const g = towerStats(t).garrison;
    if (!g) return;
    for (const s of this.soldiers) {
      if (s.towerId !== t.id) continue;
      s.stats = g;
      s.maxHp = g.hp;
      if (s.state !== 'dead') s.hp = g.hp;
    }
  }

  private releaseTarget(s: SoldierUnit): void {
    if (s.targetId >= 0) {
      const e = this.enemies.find((x) => x.id === s.targetId);
      if (e && e.blockerId === s.id) e.blockerId = -1;
    }
    s.targetId = -1;
  }

  private removeSoldier(s: SoldierUnit): void {
    this.releaseTarget(s);
    s.alive = false;
  }

  private damageSoldier(s: SoldierUnit, dmg: number): void {
    if (s.state === 'dead' || s.state === 'dropping') return;
    s.hp -= dmg;
    s.flash = 0.12;
    if (s.hp > 0) return;
    this.releaseTarget(s);
    this.events.push({ type: 'soldierDown', x: s.pos.x, y: s.pos.y });
    if (s.towerId < 0) {
      s.alive = false;
      return;
    }
    s.state = 'dead';
    s.ambush = false;
    s.idleTime = 0;
    s.respawnTimer = s.stats.respawn;
  }

  private updateSoldiers(dt: number): void {
    for (const s of this.soldiers) {
      if (!s.alive) continue;
      s.flash = Math.max(0, s.flash - dt);
      const tower = s.towerId >= 0 ? this.towerById(s.towerId) : undefined;
      const b = tower ? branchOf(tower) : null;

      if (s.state === 'dead') {
        s.respawnTimer -= dt;
        if (s.respawnTimer <= 0) {
          if (!tower) {
            s.alive = false;
            continue;
          }
          s.hp = s.maxHp;
          s.pos = { x: tower.pos.x, y: tower.pos.y + 6 };
          s.state = 'moving';
        }
        continue;
      }
      if (s.state === 'dropping') {
        s.dropTimer -= dt;
        if (s.dropTimer <= 0) s.state = 'idle';
        continue;
      }
      if (s.towerId < 0) {
        s.lifetime -= dt;
        if (s.lifetime <= 0) {
          this.removeSoldier(s);
          this.events.push({ type: 'callout', x: s.pos.x, y: s.pos.y - 18, text: 'WITHDRAWN', color: PALETTE.parchment });
          continue;
        }
      }

      // Ambush readiness for camouflaged Rangers.
      if (s.state === 'idle') {
        s.idleTime += dt;
        if (b === 'rangers' && tower && tower.skills[0] > 0 && s.idleTime > AMBUSH_IDLE) s.ambush = true;
      } else if (s.state !== 'fighting') {
        s.idleTime = 0;
      }

      let target = s.targetId >= 0 ? this.enemies.find((e) => e.id === s.targetId && e.alive) : undefined;
      if (target && dist(target.pos, s.home) > LEASH_RADIUS) {
        this.releaseTarget(s);
        target = undefined;
      }
      if (!target) {
        s.targetId = -1;
        target = this.acquireMeleeTarget(s);
      }

      if (target) {
        const side = s.pos.x <= target.pos.x ? -1 : 1;
        const assist = target.blockerId !== s.id;
        const goal = {
          x: target.pos.x + side * (target.def.radius + 6),
          y: target.pos.y + (assist ? (s.slot % 2 === 0 ? -9 : 9) : 0),
        };
        const d = dist(s.pos, goal);
        s.facing = side === -1 ? 1 : -1;
        if (d > 3) {
          this.moveToward(s, goal, dt);
          s.state = d < 6 ? 'fighting' : 'moving';
        } else {
          s.state = 'fighting';
        }
        if (s.state === 'fighting') {
          let rate = 1;
          if (b === 'sturm' && tower && tower.skills[1] > 0) rate += skillVal(tower, 1) * (1 - s.hp / s.maxHp);
          s.attackTimer -= dt * rate;
          if (s.attackTimer <= 0) {
            s.attackTimer = s.stats.attackInterval;
            let dmg = this.rng.range(s.stats.damage[0], s.stats.damage[1]);
            let crit = this.rng.chance(0.06);
            if (s.ambush && tower) {
              dmg *= skillVal(tower, 0) / 2; // crit doubles again → net = skill multiplier
              crit = true;
              s.ambush = false;
              this.events.push({ type: 'callout', x: s.pos.x, y: s.pos.y - 30, text: 'AMBUSH!', color: PALETTE.amber, big: true });
            }
            this.damageEnemy(target, dmg, 'melee', 0, crit);
            this.events.push({ type: 'melee', x: (s.pos.x + target.pos.x) / 2, y: (s.pos.y + target.pos.y) / 2 - 6 });
          }
        }
      } else {
        const d = dist(s.pos, s.home);
        if (d > 2) {
          this.moveToward(s, s.home, dt);
          s.state = 'moving';
        } else {
          s.state = 'idle';
          s.attackTimer = Math.min(s.attackTimer, 0.3);
        }
      }
    }
  }

  private acquireMeleeTarget(s: SoldierUnit): EnemyState | undefined {
    let best: EnemyState | undefined;
    let bestScore = Infinity;
    for (const e of this.enemies) {
      if (!e.alive || !e.def.blockable || e.dropTimer > 0 || e.noBlock > 0 || e.status.flee > 0) continue;
      const d = dist(e.pos, s.home);
      if (d > ENGAGE_RADIUS) continue;
      const score = d + (e.blockerId >= 0 ? 400 : 0);
      if (score < bestScore) {
        bestScore = score;
        best = e;
      }
    }
    if (best) {
      s.targetId = best.id;
      if (best.blockerId < 0) {
        best.blockerId = s.id;
        best.blockTime = 0;
      }
    }
    return best;
  }

  private moveToward(s: SoldierUnit, goal: Vec2, dt: number): void {
    const dx = goal.x - s.pos.x;
    const dy = goal.y - s.pos.y;
    const d = Math.hypot(dx, dy);
    const step = Math.min(d, SOLDIER_SPEED * dt);
    if (d > 0.001) {
      s.pos.x += (dx / d) * step;
      s.pos.y += (dy / d) * step;
      if (Math.abs(dx) > 1) s.facing = dx > 0 ? 1 : -1;
    }
    s.anim += dt * 9;
  }

  // ── Towers ────────────────────────────────────────────────────────────────

  private placeTower(pad: number, defId: string, tier: number, invested: number, rally?: Vec2 | null): TowerState {
    const def = towerById(defId);
    const at = this.stage.pads[pad];
    const range = def.tiers[tier].range;
    let r = rally ?? undefined;
    if (!r) {
      const road = this.nearestRoad(at);
      r = dist(at, road) <= range ? { x: road.x, y: road.y } : { ...at };
    }
    const tower: TowerState = {
      id: this.nextId++, defId, def, pad, pos: { ...at }, tier, branch: -1, skills: [0, 0], cooldown: 0.4, aim: Math.PI, recoil: 0,
      rally: r, soldierIds: [], invested, buildAnim: 1, fortified: 0, hp: 1, maxHp: 1, armor: BUNKER[def.archetype].armor, suppressed: 0,
      t4: { shots: 0, timerA: 2, timerB: 2, idle: 0, lastTarget: -1, streak: 0, scoot: 0, overdrive: 0, overdriveCd: 6, wireDown: 0 },
    };
    this.towers.push(tower);
    this.padTower[pad] = tower.id;
    const g = def.tiers[tier].garrison;
    if (g) {
      for (let i = 0; i < g.count; i++) {
        const s = this.makeSoldier(tower.id, i, { x: at.x, y: at.y + 6 }, g);
        s.home = formationPoint(r, i);
        this.soldiers.push(s);
        tower.soldierIds.push(s.id);
      }
    }
    return tower;
  }

  private updateTowers(dt: number): void {
    for (const t of this.towers) {
      t.buildAnim = Math.max(0, t.buildAnim - dt * 2.5);
      t.recoil = Math.max(0, t.recoil - dt * 4);
      if (t.suppressed > 0) {
        t.suppressed = Math.max(0, t.suppressed - dt);
        continue;
      }
      if (t.def.archetype === 'barracks') {
        this.updateBarracksSkills(t, dt);
        continue;
      }
      this.updateGun(t, dt);
    }
  }

  private nearestVehicle(at: Vec2, range: number): EnemyState | undefined {
    let best: EnemyState | undefined;
    let bestD = range;
    for (const e of this.enemies) {
      if (!e.alive || e.def.armorClass === 'infantry' || e.dropTimer > 0) continue;
      const d = dist(e.pos, at);
      if (d < bestD) {
        bestD = d;
        best = e;
      }
    }
    return best;
  }

  private fireRocketAt(t: TowerState, from: Vec2, target: EnemyState, damage: number): void {
    const d = dist(from, target.pos);
    this.projectiles.push({
      id: this.nextId++, kind: 'rocket', from: { ...from }, to: { x: target.pos.x, y: target.pos.y - 6 }, pos: { ...from }, t: 0,
      duration: Math.max(0.15, d / 520), targetId: target.id, damage, damageType: 'ap', armorPierce: 0.85, splash: 0, crit: false,
      arc: 0, heavy: false, hostile: false, towerId: t.id, effect: 'none', heavyMult: 1, alive: true,
    });
    this.events.push({ type: 'shot', kind: 'bazooka', x: from.x, y: from.y, tx: target.pos.x, ty: target.pos.y, angle: Math.atan2(target.pos.y - from.y, target.pos.x - from.x) });
  }

  private updateBarracksSkills(t: TowerState, dt: number): void {
    const b = branchOf(t);
    if (!b) return;
    const squad = this.soldiers.filter((s) => s.towerId === t.id && s.state !== 'dead' && s.state !== 'dropping');
    t.t4.timerA -= dt;
    t.t4.timerB -= dt;
    switch (b) {
      case 'rangers':
      case 'sspioneer': {
        // Bazooka team / Panzerfaust salvo.
        if (t.skills[0] <= 0 || t.t4.timerA > 0 || !squad.length) break;
        const shooter = squad[0];
        const target = this.nearestVehicle(shooter.pos, 170);
        if (!target) {
          t.t4.timerA = 0.4;
          break;
        }
        this.fireRocketAt(t, { x: shooter.pos.x, y: shooter.pos.y - 14 }, target, skillVal(t, 0));
        t.t4.timerA = b === 'rangers' ? 7 - t.skills[0] : 9.5 - t.skills[0] * 1.5;
        break;
      }
      case 'engineers': {
        if (t.skills[0] > 0 && t.t4.timerA <= 0) {
          t.t4.timerA = 14 - t.skills[0] * 2;
          const mines = this.hazards.filter((h) => h.towerId === t.id && h.kind === 'mine').length;
          if (mines < MAX_MINES_PER_TOWER) {
            const road = this.nearestRoad(t.rally);
            const path = this.paths[road.path];
            const s = path.sample(Math.max(0, Math.min(path.length, road.d + this.rng.range(-70, 40))));
            this.addHazard('mine', { x: s.x + this.rng.range(-8, 8), y: s.y + this.rng.range(-6, 6) }, 14, Infinity, t.id, skillVal(t, 0), 0, 1);
          }
        }
        if (t.skills[1] > 0 && !this.hazards.some((h) => h.towerId === t.id && h.kind === 'wire')) {
          t.t4.wireDown -= dt;
          if (t.t4.wireDown <= 0) this.deployWire(t);
        }
        break;
      }
      case 'sturm': {
        if (t.skills[0] <= 0 || t.t4.timerA > 0 || !squad.length) break;
        // Target an approaching enemy not yet in melee.
        let best: EnemyState | undefined;
        let bestD = 140;
        for (const e of this.enemies) {
          if (!e.alive || e.dropTimer > 0 || e.def.armorClass !== 'infantry') continue;
          const d = dist(e.pos, t.rally);
          if (d < bestD && d > 20) {
            bestD = d;
            best = e;
          }
        }
        if (!best) {
          t.t4.timerA = 0.5;
          break;
        }
        t.t4.timerA = 8 - t.skills[0];
        const from = { x: squad[0].pos.x, y: squad[0].pos.y - 14 };
        this.projectiles.push({
          id: this.nextId++, kind: 'shell', from, to: { ...best.pos }, pos: { ...from }, t: 0, duration: 0.65, targetId: -1,
          damage: skillVal(t, 0), damageType: 'explosive', armorPierce: 0.3, splash: 45, crit: false, arc: 50, heavy: false, hostile: false,
          towerId: t.id, effect: 'none', heavyMult: 1, alive: true,
        });
        this.events.push({ type: 'shot', kind: 'grenade', x: from.x, y: from.y, tx: best.pos.x, ty: best.pos.y, angle: 0 });
        break;
      }
      default:
        break;
    }
  }

  private updateGun(t: TowerState, dt: number): void {
    const b = branchOf(t);
    const stats = towerStats(t);
    const range = towerRange(t);
    t.cooldown -= dt;
    t.t4.scoot = Math.max(0, t.t4.scoot - dt);
    if (b === 'twinmg' && t.skills[0] > 0) {
      t.t4.overdrive = Math.max(0, t.t4.overdrive - dt);
      t.t4.overdriveCd -= dt;
      if (t.t4.overdriveCd <= 0) {
        t.t4.overdriveCd = 10;
        t.t4.overdrive = 3;
        this.events.push({ type: 'callout', x: t.pos.x, y: t.pos.y - 44, text: 'OVERDRIVE!', color: PALETTE.amber, big: true });
      }
    }
    const target = this.pickTarget(t, range);
    if (!target) {
      t.t4.idle += dt;
      return;
    }
    const desired = Math.atan2(target.pos.y - t.pos.y, target.pos.x - t.pos.x);
    const turn = t.def.archetype === 'rapid' || b === 'hellcat' ? 14 : b === 'jagdpanther' ? 3 : 6;
    t.aim = approachAngle(t.aim, desired, dt * turn);
    if (t.cooldown > 0) return;

    let interval = stats.fireInterval;
    if (t.t4.overdrive > 0) interval /= skillVal(t, 0);
    if (t.t4.scoot > 0) interval *= 0.4;
    t.cooldown = interval;
    t.recoil = 1;

    let crit = this.rng.chance(stats.critChance);
    let dmg = this.rng.range(stats.damage[0], stats.damage[1]);
    const muzzle = { x: t.pos.x + Math.cos(t.aim) * 22, y: t.pos.y - 14 + Math.sin(t.aim) * 12 };

    if (t.def.archetype === 'rapid') {
      if (b === 'flamm') {
        this.fireFlame(t, stats, target);
        return;
      }
      let pierce = stats.armorPierce;
      if (b === 'quad50' && t.skills[1] > 0 && (target.archetype === 'para' || target.def.armorClass === 'light')) dmg *= skillVal(t, 1);
      if (b === 'suppressor') {
        if (t.skills[1] > 0 && target.def.armorClass === 'infantry') dmg *= 1 + skillVal(t, 1);
        if (t.skills[0] > 0) target.status.suppress = Math.min(0.5, target.status.suppress + skillVal(t, 0));
      }
      if (b === 'twinmg' && t.skills[1] > 0) pierce = Math.min(1, pierce + 0.12 * t.skills[1]);
      t.t4.shots += 1;
      this.events.push({ type: 'shot', kind: 'mg', x: muzzle.x, y: muzzle.y, tx: target.pos.x, ty: target.pos.y - 6, angle: t.aim });
      this.events.push({ type: 'impact', x: target.pos.x + this.rng.range(-4, 4), y: target.pos.y - this.rng.range(0, 10), armored: target.def.armorClass !== 'infantry' });
      if (b === 'quad50' && t.skills[0] > 0 && t.t4.shots % 6 === 0) this.burn(target, 3, skillVal(t, 0));
      if (b === 'twinmg' && t.skills[1] > 0) this.lineHits(t, target, dmg * 0.6, pierce, skillVal(t, 1));
      this.damageEnemy(target, dmg, stats.damageType, pierce, crit);
      return;
    }

    if (t.def.archetype === 'artillery') {
      if (b === 'calliope' || b === 'nebel') {
        const count = t.skills[0] > 0 ? skillVal(t, 0) : stats.salvo ?? 3;
        const effect: ImpactEffect = b === 'calliope' ? (t.skills[1] > 0 ? 'he' : 'none') : t.skills[1] > 0 ? 'concuss' : 'none';
        const splash = (stats.splash ?? 46) * (b === 'calliope' ? 1 + 0.1 * t.skills[1] : 1);
        const lead = target.blockerId >= 0 ? 0 : target.def.speed * 0.9;
        const ahead = this.paths[target.path].sample(Math.min(target.dist + lead, this.paths[target.path].length));
        this.salvos.push({
          towerId: t.id, from: { x: t.pos.x, y: t.pos.y - 18 }, at: { x: ahead.x, y: ahead.y }, remaining: count, timer: 0,
          spread: 26 + count * 7, damage: dmg, splash, effect, screech: b === 'nebel',
        });
        return;
      }
      const dTarget = dist(t.pos, target.pos);
      const flight = Math.max(0.9, dTarget / stats.projectileSpeed + 0.35);
      const lead = target.blockerId >= 0 ? 0 : target.def.speed * flight;
      const ahead = this.paths[target.path].sample(Math.min(target.dist + lead, this.paths[target.path].length));
      const to = { x: ahead.x + this.rng.range(-6, 6), y: ahead.y + this.rng.range(-6, 6) };
      const effect: ImpactEffect = b === 'wp' ? 'wp' : b === 'kanone' && t.skills[0] > 0 ? 'earthshaker' : 'none';
      this.projectiles.push({
        id: this.nextId++, kind: 'shell', from: { ...muzzle }, to, pos: { ...muzzle }, t: 0, duration: flight, targetId: -1, damage: dmg,
        damageType: stats.damageType, armorPierce: stats.armorPierce, splash: stats.splash ?? 50, crit, arc: 110 + dTarget * 0.35,
        heavy: b === 'kanone', hostile: false, towerId: t.id, effect, heavyMult: 1, alive: true,
      });
      this.events.push({ type: 'shot', kind: t.def.faction === 'allied' ? 'mortar' : 'howitzer', x: muzzle.x, y: muzzle.y, tx: to.x, ty: to.y, angle: t.aim });
      this.events.push({ type: 'whistle', x: to.x, y: to.y, duration: flight });
      return;
    }

    // Anti-tank family.
    let pierce = stats.armorPierce;
    let heavyMult = 1;
    if (b === 'hellcat' && t.skills[0] > 0) heavyMult = skillVal(t, 0);
    if (b === 'pak43') {
      if (t.skills[0] > 0) {
        pierce = 1;
        heavyMult = skillVal(t, 0);
      }
      if (t.skills[1] > 0) {
        t.t4.streak = t.t4.lastTarget === target.id ? t.t4.streak + 1 : 0;
        if (!crit) crit = this.rng.chance(Math.min(0.9, skillVal(t, 1) * t.t4.streak));
      }
    }
    t.t4.lastTarget = target.id;
    if (b === 'jagdpanther' && t.skills[0] > 0 && t.t4.idle >= 4) {
      dmg *= skillVal(t, 0) / 2;
      crit = true;
      this.events.push({ type: 'callout', x: t.pos.x, y: t.pos.y - 44, text: 'AMBUSH!', color: PALETTE.amber, big: true });
    }
    t.t4.idle = 0;

    if (b === 'sniper') {
      this.events.push({ type: 'shot', kind: 'sniper', x: muzzle.x, y: muzzle.y, tx: target.pos.x, ty: target.pos.y - 8, angle: t.aim });
      if (t.skills[1] > 0) target.status.mark = Math.max(target.status.mark, skillVal(t, 1));
      if (t.skills[0] > 0 && target.def.armorClass === 'infantry' && this.rng.chance(skillVal(t, 0))) {
        this.events.push({ type: 'callout', x: target.pos.x, y: target.pos.y - 34, text: 'HEADSHOT!', color: PALETTE.crimson, big: true });
        this.damageEnemy(target, target.hp * 10 + 9999, 'bullet', 1, false);
        return;
      }
      this.damageEnemy(target, dmg, stats.damageType, pierce, crit);
      return;
    }

    const dTarget = dist(muzzle, target.pos);
    this.projectiles.push({
      id: this.nextId++, kind: 'ap', from: { ...muzzle }, to: { x: target.pos.x, y: target.pos.y - 6 }, pos: { ...muzzle }, t: 0,
      duration: Math.max(0.06, dTarget / stats.projectileSpeed), targetId: target.id, damage: dmg, damageType: stats.damageType,
      armorPierce: pierce, splash: 0, crit, arc: 0, heavy: false, hostile: false, towerId: t.id, effect: 'none', heavyMult, alive: true,
    });
    this.events.push({ type: 'shot', kind: 'cannon', x: muzzle.x, y: muzzle.y, tx: target.pos.x, ty: target.pos.y, angle: t.aim });
  }

  /** Depleted-core rounds: extra hits on enemies in a line behind the target. */
  private lineHits(t: TowerState, target: EnemyState, dmg: number, pierce: number, extra: number): void {
    const dx = target.pos.x - t.pos.x;
    const dy = target.pos.y - t.pos.y;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    let hits = 0;
    for (const e of this.enemies) {
      if (hits >= extra) break;
      if (e === target || !e.alive || e.dropTimer > 0) continue;
      const rx = e.pos.x - target.pos.x;
      const ry = e.pos.y - target.pos.y;
      const along = rx * ux + ry * uy;
      if (along < 0 || along > 80) continue;
      if (Math.abs(rx * uy - ry * ux) > 14) continue;
      this.damageEnemy(e, dmg, 'bullet', pierce, false);
      hits++;
    }
  }

  private fireFlame(t: TowerState, stats: TowerTierStats, target: EnemyState): void {
    const range = towerRange(t);
    const cone = ((stats.cone ?? 26) + 12 * t.skills[0]) * (Math.PI / 180);
    const burnDps = 4 + skillVal(t, 0);
    const ang = Math.atan2(target.pos.y - t.pos.y, target.pos.x - t.pos.x);
    t.aim = ang;
    for (const e of this.enemies) {
      if (!e.alive || e.dropTimer > 0) continue;
      const dx = e.pos.x - t.pos.x;
      const dy = e.pos.y - t.pos.y;
      if (Math.hypot(dx, dy) > range + e.def.radius) continue;
      let diff = Math.atan2(dy, dx) - ang;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      if (Math.abs(diff) > cone) continue;
      this.burn(e, 2.5, burnDps);
      if (t.skills[1] > 0 && e.def.armorClass === 'infantry' && !e.panicRolled) {
        e.panicRolled = true;
        if (this.rng.chance(skillVal(t, 1))) {
          e.status.flee = 2;
          if (e.blockerId >= 0) {
            const s = this.soldiers.find((x) => x.id === e.blockerId);
            if (s) this.releaseTarget(s);
          }
          this.events.push({ type: 'callout', x: e.pos.x, y: e.pos.y - 30, text: 'PANIC!', color: PALETTE.amber });
        }
      }
      this.damageEnemy(e, this.rng.range(stats.damage[0], stats.damage[1]), 'fire', stats.armorPierce, false);
    }
    this.events.push({ type: 'flame', x: t.pos.x, y: t.pos.y - 12, angle: ang, range, cone });
  }

  /** Target selection: "first" (furthest along) with role-specific preferences. */
  private pickTarget(t: TowerState, range: number): EnemyState | undefined {
    let best: EnemyState | undefined;
    let bestScore = -Infinity;
    const b = branchOf(t);
    const preferArmor = t.def.archetype === 'antitank' && b !== 'sniper';
    for (const e of this.enemies) {
      if (!e.alive || e.dropTimer > 0) continue;
      const d = dist(e.pos, t.pos);
      if (d > range || (e.camo && d > 70)) continue;
      const progress = e.dist / this.paths[e.path].length;
      let score = progress * 1000;
      if (preferArmor) score += e.def.armorClass === 'heavy' ? 4000 : e.def.armorClass === 'light' ? 2000 : 0;
      if (b === 'sniper') {
        if (e.def.armorClass !== 'infantry') score -= 3000;
        if (e.archetype === 'officer' || e.archetype === 'medic' || e.archetype === 'flamer') score += 2000;
      }
      if (score > bestScore) {
        bestScore = score;
        best = e;
      }
    }
    return best;
  }

  // ── Rocket salvos ─────────────────────────────────────────────────────────

  private updateSalvos(dt: number): void {
    for (const s of this.salvos) {
      s.timer -= dt;
      if (s.timer > 0 || s.remaining <= 0) continue;
      s.timer = s.screech ? 0.18 : 0.11;
      s.remaining -= 1;
      const a = this.rng.range(0, Math.PI * 2);
      const r = Math.sqrt(this.rng.next()) * s.spread;
      const to = { x: s.at.x + Math.cos(a) * r, y: s.at.y + Math.sin(a) * r * 0.7 };
      const d = dist(s.from, to);
      this.projectiles.push({
        id: this.nextId++, kind: 'rocket', from: { ...s.from }, to, pos: { ...s.from }, t: 0, duration: Math.max(0.5, d / 360 + 0.25),
        targetId: -1, damage: s.damage, damageType: 'explosive', armorPierce: 0.55, splash: s.splash, crit: false, arc: 60 + d * 0.15,
        heavy: false, hostile: false, towerId: s.towerId, effect: s.effect, heavyMult: 1, alive: true,
      });
      this.events.push({ type: 'shot', kind: s.screech ? 'nebel' : 'rocket', x: s.from.x, y: s.from.y, tx: to.x, ty: to.y, angle: Math.atan2(to.y - s.from.y, to.x - s.from.x) });
    }
    this.salvos = this.salvos.filter((s) => s.remaining > 0);
  }

  // ── Projectiles ───────────────────────────────────────────────────────────

  private updateProjectiles(dt: number): void {
    for (const p of this.projectiles) {
      if (!p.alive) continue;
      if ((p.kind === 'ap' || p.kind === 'rocket') && p.targetId >= 0) {
        const e = this.enemies.find((x) => x.id === p.targetId && x.alive);
        if (e) p.to = { x: e.pos.x, y: e.pos.y - 6 };
      }
      p.t = Math.min(1, p.t + dt / p.duration);
      p.pos.x = p.from.x + (p.to.x - p.from.x) * p.t;
      p.pos.y = p.from.y + (p.to.y - p.from.y) * p.t - p.arc * 4 * p.t * (1 - p.t);
      if (p.t < 1) continue;
      p.alive = false;
      if (p.hostile) {
        this.hostileImpact(p);
      } else if (p.targetId >= 0) {
        const e = this.enemies.find((x) => x.id === p.targetId && x.alive);
        if (e) {
          this.events.push({ type: 'impact', x: e.pos.x, y: e.pos.y - 6, armored: e.def.armorClass !== 'infantry' });
          if (p.kind === 'rocket') this.events.push({ type: 'explosion', x: e.pos.x, y: e.pos.y, radius: 22, heavy: false });
          const killed = this.damageEnemy(e, p.damage, p.damageType, p.armorPierce, p.crit, p.heavyMult);
          if (killed) this.onTowerKill(p.towerId);
        }
      } else {
        this.explode(p);
      }
    }
  }

  private onTowerKill(towerId: number): void {
    const t = this.towerById(towerId);
    if (t && branchOf(t) === 'hellcat' && t.skills[1] > 0) {
      t.t4.scoot = skillVal(t, 1);
      this.events.push({ type: 'callout', x: t.pos.x, y: t.pos.y - 44, text: 'SCOOT!', color: PALETTE.steel });
    }
  }

  private hostileImpact(p: ProjectileState): void {
    this.events.push({ type: 'explosion', x: p.to.x, y: p.to.y, radius: p.splash, heavy: false });
    for (const s of this.soldiers) {
      if (!s.alive || s.state === 'dead' || s.state === 'dropping') continue;
      if (dist(s.pos, p.to) > p.splash) continue;
      if (this.rng.chance(s.evasion)) continue;
      this.damageSoldier(s, p.damage * (1 - s.stats.armor * 0.5));
    }
    if (this.mode === 'attack') {
      for (const t of [...this.towers]) {
        if (dist(t.pos, p.to) > p.splash + 26) continue;
        this.damageTower(t, p.damage * (p.bunkerMult ?? 1), p.armorPierce, p.suppress ?? 0);
      }
    }
  }

  private explode(p: ProjectileState): void {
    const at = p.to;
    const radius = p.splash;
    const t = p.towerId >= 0 ? this.towerById(p.towerId) : undefined;
    this.events.push({ type: 'explosion', x: at.x, y: at.y, radius, heavy: p.heavy || p.effect === 'earthshaker' });
    let critShown = false;
    let stun = 0;
    let knock = 0;
    if (t && p.effect === 'he') stun = skillVal(t, 1);
    if (t && p.effect === 'concuss') {
      knock = skillVal(t, 1);
      stun = 0.2 * t.skills[1];
    }
    if (t && p.effect === 'earthshaker') stun = skillVal(t, 0);
    for (const e of this.enemies) {
      if (!e.alive || e.dropTimer > 0) continue;
      const d = dist(e.pos, at);
      if (d > radius + e.def.radius * 0.5) continue;
      const falloff = 1 - 0.5 * Math.min(1, d / radius);
      const infantry = e.def.armorClass === 'infantry';
      if (stun > 0 && (infantry || p.effect === 'earthshaker')) e.status.stun = Math.max(e.status.stun, stun);
      if (knock > 0 && infantry && e.blockerId < 0) {
        e.dist = Math.max(0, e.dist - knock);
        this.placeEnemy(e);
      }
      if (p.effect === 'wp' && infantry) this.burn(e, 2, 6);
      this.damageEnemy(e, p.damage * falloff, p.damageType, p.armorPierce, p.crit && !critShown);
      if (p.crit) critShown = true;
    }
    if (t && p.effect === 'wp') {
      if (t.skills[0] > 0) this.addHazard('fire', at, 50, 5, t.id, skillVal(t, 0));
      if (t.skills[1] > 0) {
        this.addHazard('smoke', at, 62, 5, t.id, skillVal(t, 1));
        this.events.push({ type: 'smoke', x: at.x, y: at.y, radius: 62 });
      }
    }
    if (p.effect === 'earthshaker') this.events.push({ type: 'callout', x: at.x, y: at.y - radius * 0.6, text: 'EARTHSHAKER!', color: PALETTE.amber, big: true });
  }

  // ── Abilities ─────────────────────────────────────────────────────────────

  private updateAbilities(dt: number): void {
    for (const a of this.abilities) a.cooldown = Math.max(0, a.cooldown - dt);

    for (const run of this.strafes) {
      run.t = Math.min(1, run.t + dt / run.duration);
      const p = { x: run.from.x + (run.to.x - run.from.x) * run.t, y: run.from.y + (run.to.y - run.from.y) * run.t };
      if (this.rng.chance(0.75)) {
        const ox = this.rng.range(-run.radius, run.radius);
        const oy = this.rng.range(-run.radius, run.radius) * 0.6;
        this.events.push({ type: 'impact', x: p.x + ox, y: p.y + oy, armored: false });
      }
      if (this.rng.chance(0.35)) this.events.push({ type: 'shot', kind: 'strafe', x: p.x, y: p.y, tx: p.x, ty: p.y, angle: 0 });
      if (this.mode === 'attack') {
        for (const t of [...this.towers]) {
          if (run.hitIds.has(1e6 + t.id) || dist(t.pos, p) > run.radius + 50) continue;
          run.hitIds.add(1e6 + t.id);
          this.damageTower(t, this.rng.range(run.damage[0], run.damage[1]) * 1.5, 0.45, 3);
          this.events.push({ type: 'callout', x: t.pos.x, y: t.pos.y - 40, text: 'PINNED!', color: PALETTE.steel });
        }
        for (const sd of this.soldiers) {
          if (sd.state === 'dead' || run.hitIds.has(2e6 + sd.id) || dist(sd.pos, p) > run.radius + 10) continue;
          run.hitIds.add(2e6 + sd.id);
          this.damageSoldier(sd, this.rng.range(run.damage[0], run.damage[1]));
        }
        continue;
      }
      for (const e of this.enemies) {
        if (!e.alive || run.hitIds.has(e.id) || e.dropTimer > 0) continue;
        if (dist(e.pos, p) <= run.radius + e.def.radius) {
          run.hitIds.add(e.id);
          this.damageEnemy(e, this.rng.range(run.damage[0], run.damage[1]), 'bullet', 0.45, false);
        }
      }
    }
    this.strafes = this.strafes.filter((r) => r.t < 1);

    for (const b of this.barrages) {
      b.timer -= dt;
      if (b.timer > 0 || b.remaining <= 0) continue;
      b.timer = 0.2;
      b.remaining -= 1;
      const ang = this.rng.range(0, Math.PI * 2);
      const r = Math.sqrt(this.rng.next()) * b.def.radius;
      const to = { x: b.at.x + Math.cos(ang) * r, y: b.at.y + Math.sin(ang) * r * 0.8 };
      const from = { x: to.x - 120, y: to.y - 560 };
      this.projectiles.push({
        id: this.nextId++, kind: 'shell', from, to, pos: { ...from }, t: 0, duration: 0.55, targetId: -1,
        damage: this.rng.range(b.def.damage[0], b.def.damage[1]), damageType: 'explosive', armorPierce: 0.6, splash: 46,
        crit: false, arc: 0, heavy: true, hostile: false, towerId: -1, effect: 'none', heavyMult: 1, alive: true,
      });
    }
    this.barrages = this.barrages.filter((b) => b.remaining > 0);
  }

  // ── Persistence ───────────────────────────────────────────────────────────

  private restore(cp: BattleCheckpoint): void {
    this.gold = cp.gold;
    this.lives = cp.lives;
    for (const t of cp.towers) {
      if (t.pad < 0 || t.pad >= this.stage.pads.length || this.padTower[t.pad] !== -1) continue;
      try {
        const tower = this.placeTower(t.pad, t.defId, Math.min(t.tier, 2), t.invested, t.rally);
        tower.buildAnim = 0;
        if (t.branch === 0 || t.branch === 1) {
          tower.tier = 2;
          tower.branch = t.branch;
          const sk = t.skills ?? [0, 0];
          tower.skills = [Math.max(0, Math.min(3, sk[0] | 0)), Math.max(0, Math.min(3, sk[1] | 0))];
          this.refreshGarrison(tower);
          if (branchOf(tower) === 'engineers' && tower.skills[1] > 0) this.deployWire(tower);
        }
        for (const s of this.soldiers) if (s.towerId === tower.id) s.pos = { ...s.home };
      } catch {
        /* ignore stale tower ids */
      }
    }
    const next = Math.max(0, Math.min(cp.nextWave, this.totalWaves - 1));
    this.wave.next = next;
    this.wave.launched = next;
    this.wave.cleared = next;
    this.wave.ready = true;
    this.wave.countdown = Infinity;
    this.wave.countdownMax = Infinity;
  }
}

// ── helpers ─────────────────────────────────────────────────────────────────

/** Attack-mode fortification durability. */
export function bunkerHp(t: TowerState): number {
  return Math.round(BUNKER[t.def.archetype].hp * (1 + 0.3 * t.tier) * (t.branch >= 0 ? 1.35 : 1));
}

function formationPoint(rally: Vec2, slot: number): Vec2 {
  const o = FORMATION[slot % FORMATION.length];
  return { x: rally.x + o.x, y: rally.y + o.y };
}

function approachAngle(current: number, target: number, maxStep: number): number {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  if (Math.abs(diff) <= maxStep) return target;
  return current + Math.sign(diff) * maxStep;
}
