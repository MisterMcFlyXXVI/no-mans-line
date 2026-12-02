// ─────────────────────────────────────────────────────────────────────────────
// Headless battle simulation. Pure TypeScript, no DOM: stepped at a fixed 60 Hz
// by the host. Emits SimEvents that the renderer and sound engine consume.
// ─────────────────────────────────────────────────────────────────────────────
import {
  ABILITIES,
  ENEMIES,
  FACTIONS,
  PALETTE,
  SELL_RATIO,
  towerById,
  towersFor,
} from '../data/factions';
import type {
  AbilityState,
  BattleCheckpoint,
  BattleStatus,
  DamageType,
  EnemyArchetype,
  EnemyState,
  FactionId,
  GarrisonStats,
  PendingBarrage,
  ProjectileState,
  SimEvent,
  SoldierUnit,
  StageDef,
  StrafeRun,
  TowerArchetype,
  TowerState,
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

export class Simulation {
  readonly stage: StageDef;
  readonly faction: FactionId;
  readonly enemyFaction: FactionId;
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
  abilities: AbilityState[];
  strafes: StrafeRun[] = [];
  barrages: PendingBarrage[] = [];
  padTower: number[];
  wave: WaveRuntime;
  /** Events produced since the host last drained them. */
  events: SimEvent[] = [];
  hooks: SimHooks;

  private nextId = 1;

  constructor(stage: StageDef, checkpoint?: BattleCheckpoint | null, hooks: SimHooks = {}) {
    this.stage = stage;
    this.faction = stage.faction;
    this.enemyFaction = FACTIONS[stage.faction].enemyOf;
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
      countdown: stage.waves[0].prepTime,
      countdownMax: stage.waves[0].prepTime,
      ready: true,
      spawners: [],
      cleared: 0,
    };
    if (checkpoint) this.restore(checkpoint);
  }

  // ── Public queries ────────────────────────────────────────────────────────

  get totalWaves(): number {
    return this.stage.waves.length;
  }

  /** Wave number shown in the HUD (1-based, clamped). */
  get displayWave(): number {
    return Math.max(1, Math.min(this.totalWaves, this.wave.launched));
  }

  get stars(): number {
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

  upgradeCost(t: TowerState): number | null {
    return t.tier < t.def.tiers.length - 1 ? t.def.tiers[t.tier + 1].cost : null;
  }

  sellValue(t: TowerState): number {
    return Math.floor(t.invested * SELL_RATIO);
  }

  // ── Player commands ───────────────────────────────────────────────────────

  build(pad: number, archetype: TowerArchetype): boolean {
    if (this.isOver() || this.padTower[pad] !== -1) return false;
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
    const g = t.def.tiers[t.tier].garrison;
    if (g) {
      for (const s of this.soldiers) {
        if (s.towerId !== t.id) continue;
        s.stats = g;
        s.maxHp = g.hp;
        if (s.state !== 'dead') s.hp = g.hp;
      }
    }
    this.events.push({ type: 'upgrade', x: t.pos.x, y: t.pos.y });
    return true;
  }

  sell(towerId: number): boolean {
    const t = this.towerById(towerId);
    if (!t || this.isOver()) return false;
    const refund = this.sellValue(t);
    this.gold += refund;
    for (const s of this.soldiers) if (s.towerId === t.id) this.removeSoldier(s);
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
    const range = t.def.tiers[t.tier].range;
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
      // Shave ability cooldowns for aggressive play.
      for (const a of this.abilities) a.cooldown = Math.max(0, a.cooldown - w.countdown * 0.5);
      const icon = this.stage.callIcons[0];
      this.events.push({ type: 'callout', x: icon.x, y: icon.y + 40, text: `+${bonus}g EARLY!`, color: PALETTE.amber, big: true });
    }
    this.launchWave();
    return bonus;
  }

  /** Fire a global ability at a world point. */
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
      // Fly in from whichever end is further from the player's exit (looks better heading "up" the road).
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
    }
    a.cooldown = def.cooldown;
    return true;
  }

  checkpoint(): BattleCheckpoint {
    return {
      faction: this.faction,
      stageId: this.stage.id,
      nextWave: this.wave.next,
      gold: this.gold,
      lives: this.lives,
      towers: this.towers.map((t) => ({ pad: t.pad, defId: t.defId, tier: t.tier, rally: { ...t.rally }, invested: t.invested })),
      savedAt: Date.now(),
    };
  }

  isOver(): boolean {
    return this.status === 'victory' || this.status === 'defeat';
  }

  // ── Simulation step ───────────────────────────────────────────────────────

  step(dt: number = FIXED_DT): void {
    if (this.isOver()) return;
    this.time += dt;
    this.updateWaves(dt);
    this.updateEnemies(dt);
    this.updateSoldiers(dt);
    this.updateTowers(dt);
    this.updateProjectiles(dt);
    this.updateAbilities(dt);

    if (this.enemies.some((e) => !e.alive)) this.enemies = this.enemies.filter((e) => e.alive);
    if (this.projectiles.some((p) => !p.alive)) this.projectiles = this.projectiles.filter((p) => p.alive);
    if (this.soldiers.some((s) => !s.alive)) this.soldiers = this.soldiers.filter((s) => s.alive);

    this.checkClear();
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
    const w = this.wave;
    if (w.launched > w.cleared && w.spawners.length === 0 && this.enemies.length === 0) {
      w.cleared = w.launched;
      this.events.push({ type: 'waveCleared', wave: w.cleared });
      if (w.cleared >= this.totalWaves) {
        this.status = 'victory';
        this.events.push({ type: 'victory' });
      }
      this.hooks.onCheckpoint?.(this.checkpoint());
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
      healTimer: def.heal ? def.heal.interval : 0,
      flash: 0,
      anim: this.rng.next() * 10,
      slow: 0,
      alive: true,
    };
    if (!near) this.placeEnemy(e);
    this.enemies.push(e);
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

  private updateEnemies(dt: number): void {
    for (const e of this.enemies) {
      if (!e.alive) continue;
      e.flash = Math.max(0, e.flash - dt);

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
            healed = true;
            this.events.push({ type: 'heal', x: o.pos.x, y: o.pos.y });
          }
          if (healed) this.events.push({ type: 'callout', x: e.pos.x, y: e.pos.y - 22, text: '+HP', color: PALETTE.heal });
        }
      }

      // Blocked by a soldier?
      if (e.blockerId >= 0) {
        const s = this.soldiers.find((x) => x.id === e.blockerId);
        if (!s || !s.alive || s.state === 'dead' || s.targetId !== e.id) {
          e.blockerId = -1;
        } else {
          if (s.state === 'fighting') {
            e.attackTimer -= dt;
            if (e.attackTimer <= 0) {
              e.attackTimer = e.def.attackInterval;
              const dmg = this.rng.range(e.def.meleeDamage[0], e.def.meleeDamage[1]) * (1 - s.stats.armor);
              this.damageSoldier(s, dmg);
            }
          }
          continue;
        }
      }

      e.anim += dt * e.def.speed * 0.12;
      e.dist += e.def.speed * dt;
      const path = this.paths[e.path];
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

  private damageEnemy(e: EnemyState, raw: number, type: DamageType, pierce: number, crit: boolean): void {
    if (!e.alive) return;
    const effArmor = e.def.armor * (1 - pierce);
    let dmg = raw * (1 - effArmor) * (crit ? 2 : 1);
    if (type === 'melee' && e.def.armorClass !== 'infantry') dmg *= 0.25;
    e.hp -= dmg;
    e.flash = 0.12;
    if (crit) this.events.push({ type: 'callout', x: e.pos.x, y: e.pos.y - 26, text: 'CRIT!', color: PALETTE.crimson, big: true });
    if (e.hp <= 0) this.killEnemy(e);
  }

  private killEnemy(e: EnemyState): void {
    e.alive = false;
    this.gold += e.def.bounty;
    this.events.push({ type: 'callout', x: e.pos.x, y: e.pos.y - 14, text: `+${e.def.bounty}g`, color: PALETTE.amber });
    this.events.push({
      type: 'death',
      x: e.pos.x,
      y: e.pos.y,
      armored: e.def.armorClass !== 'infantry',
      faction: this.enemyFaction,
      archetype: e.archetype,
    });
    if (e.def.armorClass !== 'infantry') this.events.push({ type: 'explosion', x: e.pos.x, y: e.pos.y, radius: e.def.radius * 2, heavy: e.archetype === 'tank' });
    if (e.def.onDeathSpawn) {
      for (let i = 0; i < e.def.onDeathSpawn.count; i++) {
        const child = this.spawnEnemy(e.def.onDeathSpawn.archetype, e.path, Math.max(0, e.dist - 6 - i * 10));
        child.lane = (i % 2 === 0 ? -1 : 1) * this.rng.range(4, 12);
        this.placeEnemy(child);
      }
    }
  }

  // ── Soldiers (garrison + reinforcements) ──────────────────────────────────

  private makeSoldier(towerId: number, slot: number, at: Vec2, stats: GarrisonStats): SoldierUnit {
    return {
      id: this.nextId++,
      towerId,
      slot,
      pos: { ...at },
      home: formationPoint(at, slot),
      hp: stats.hp,
      maxHp: stats.hp,
      stats,
      state: 'moving',
      targetId: -1,
      attackTimer: 0,
      respawnTimer: 0,
      lifetime: Infinity,
      dropTimer: 0,
      facing: 1,
      anim: Math.random() * 10,
      flash: 0,
      alive: true,
    };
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
    s.respawnTimer = s.stats.respawn;
  }

  private updateSoldiers(dt: number): void {
    for (const s of this.soldiers) {
      if (!s.alive) continue;
      s.flash = Math.max(0, s.flash - dt);

      if (s.state === 'dead') {
        s.respawnTimer -= dt;
        if (s.respawnTimer <= 0) {
          const t = this.towerById(s.towerId);
          if (!t) {
            s.alive = false;
            continue;
          }
          s.hp = s.maxHp;
          s.pos = { x: t.pos.x, y: t.pos.y + 6 };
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

      // Validate target.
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
          s.attackTimer -= dt;
          if (s.attackTimer <= 0) {
            s.attackTimer = s.stats.attackInterval;
            const crit = this.rng.chance(0.06);
            this.damageEnemy(target, this.rng.range(s.stats.damage[0], s.stats.damage[1]), 'melee', 0, crit);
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
      if (!e.alive || !e.def.blockable) continue;
      const d = dist(e.pos, s.home);
      if (d > ENGAGE_RADIUS) continue;
      // Prefer unblocked enemies; otherwise assist a comrade.
      const score = d + (e.blockerId >= 0 ? 400 : 0);
      if (score < bestScore) {
        bestScore = score;
        best = e;
      }
    }
    if (best) {
      s.targetId = best.id;
      if (best.blockerId < 0) best.blockerId = s.id;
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

  private placeTower(pad: number, defId: string, tier: number, invested: number, rally?: Vec2): TowerState {
    const def = towerById(defId);
    const at = this.stage.pads[pad];
    const range = def.tiers[tier].range;
    let r = rally;
    if (!r) {
      const road = this.nearestRoad(at);
      r = dist(at, road) <= range ? { x: road.x, y: road.y } : { ...at };
    }
    const tower: TowerState = {
      id: this.nextId++,
      defId,
      def,
      pad,
      pos: { ...at },
      tier,
      cooldown: 0.4,
      aim: Math.PI,
      recoil: 0,
      rally: r,
      soldierIds: [],
      invested,
      buildAnim: 1,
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
      if (t.def.archetype === 'barracks') continue;
      t.cooldown -= dt;
      const stats = t.def.tiers[t.tier];
      const target = this.pickTarget(t, stats.range);
      if (target) {
        const desired = Math.atan2(target.pos.y - t.pos.y, target.pos.x - t.pos.x);
        t.aim = approachAngle(t.aim, desired, dt * (t.def.archetype === 'rapid' ? 14 : 6));
      }
      if (!target || t.cooldown > 0) continue;
      t.cooldown = stats.fireInterval;
      t.recoil = 1;
      const crit = this.rng.chance(stats.critChance);
      const dmg = this.rng.range(stats.damage[0], stats.damage[1]);
      const muzzle = { x: t.pos.x + Math.cos(t.aim) * 22, y: t.pos.y - 14 + Math.sin(t.aim) * 12 };

      switch (t.def.archetype) {
        case 'rapid': {
          this.events.push({ type: 'shot', kind: 'mg', x: muzzle.x, y: muzzle.y, tx: target.pos.x, ty: target.pos.y - 6, angle: t.aim });
          this.events.push({ type: 'impact', x: target.pos.x + this.rng.range(-4, 4), y: target.pos.y - this.rng.range(0, 10), armored: target.def.armorClass !== 'infantry' });
          this.damageEnemy(target, dmg, stats.damageType, stats.armorPierce, crit);
          break;
        }
        case 'artillery': {
          const dTarget = dist(t.pos, target.pos);
          const flight = Math.max(0.9, dTarget / stats.projectileSpeed + 0.35);
          const lead = target.blockerId >= 0 ? 0 : target.def.speed * flight;
          const ahead = this.paths[target.path].sample(Math.min(target.dist + lead, this.paths[target.path].length));
          const to = { x: ahead.x + this.rng.range(-6, 6), y: ahead.y + this.rng.range(-6, 6) };
          this.projectiles.push({
            id: this.nextId++, kind: 'shell', from: { ...muzzle }, to, pos: { ...muzzle }, t: 0, duration: flight,
            targetId: -1, damage: dmg, damageType: stats.damageType, armorPierce: stats.armorPierce,
            splash: stats.splash ?? 50, crit, arc: 110 + dTarget * 0.35, heavy: false, alive: true,
          });
          this.events.push({ type: 'shot', kind: t.def.faction === 'allied' ? 'mortar' : 'howitzer', x: muzzle.x, y: muzzle.y, tx: to.x, ty: to.y, angle: t.aim });
          this.events.push({ type: 'whistle', x: to.x, y: to.y, duration: flight });
          break;
        }
        case 'antitank': {
          const dTarget = dist(muzzle, target.pos);
          this.projectiles.push({
            id: this.nextId++, kind: 'ap', from: { ...muzzle }, to: { x: target.pos.x, y: target.pos.y - 6 }, pos: { ...muzzle }, t: 0,
            duration: Math.max(0.06, dTarget / stats.projectileSpeed), targetId: target.id, damage: dmg, damageType: stats.damageType,
            armorPierce: stats.armorPierce, splash: 0, crit, arc: 0, heavy: false, alive: true,
          });
          this.events.push({ type: 'shot', kind: 'cannon', x: muzzle.x, y: muzzle.y, tx: target.pos.x, ty: target.pos.y, angle: t.aim });
          break;
        }
      }
    }
  }

  /** Target selection: "first" (furthest along) with AT guns preferring armour. */
  private pickTarget(t: TowerState, range: number): EnemyState | undefined {
    let best: EnemyState | undefined;
    let bestScore = -Infinity;
    const preferArmor = t.def.archetype === 'antitank';
    for (const e of this.enemies) {
      if (!e.alive) continue;
      if (dist(e.pos, t.pos) > range) continue;
      const progress = e.dist / this.paths[e.path].length;
      let score = progress * 1000;
      if (preferArmor) score += e.def.armorClass === 'heavy' ? 4000 : e.def.armorClass === 'light' ? 2000 : 0;
      if (score > bestScore) {
        bestScore = score;
        best = e;
      }
    }
    return best;
  }

  // ── Projectiles ───────────────────────────────────────────────────────────

  private updateProjectiles(dt: number): void {
    for (const p of this.projectiles) {
      if (!p.alive) continue;
      if (p.kind === 'ap' && p.targetId >= 0) {
        const e = this.enemies.find((x) => x.id === p.targetId && x.alive);
        if (e) p.to = { x: e.pos.x, y: e.pos.y - 6 };
      }
      p.t = Math.min(1, p.t + dt / p.duration);
      p.pos.x = p.from.x + (p.to.x - p.from.x) * p.t;
      p.pos.y = p.from.y + (p.to.y - p.from.y) * p.t - p.arc * 4 * p.t * (1 - p.t);
      if (p.t < 1) continue;
      p.alive = false;
      if (p.kind === 'shell') {
        this.explode(p.to, p.splash, p.damage, p.damageType, p.armorPierce, p.crit, p.heavy);
      } else {
        const e = this.enemies.find((x) => x.id === p.targetId && x.alive);
        if (e) {
          this.events.push({ type: 'impact', x: e.pos.x, y: e.pos.y - 6, armored: e.def.armorClass !== 'infantry' });
          this.damageEnemy(e, p.damage, p.damageType, p.armorPierce, p.crit);
        }
      }
    }
  }

  private explode(at: Vec2, radius: number, damage: number, type: DamageType, pierce: number, crit: boolean, heavy: boolean): void {
    this.events.push({ type: 'explosion', x: at.x, y: at.y, radius, heavy });
    let critShown = false;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const d = dist(e.pos, at);
      if (d > radius + e.def.radius * 0.5) continue;
      const falloff = 1 - 0.5 * Math.min(1, d / radius);
      this.damageEnemy(e, damage * falloff, type, pierce, crit && !critShown);
      if (crit) critShown = true;
    }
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
      for (const e of this.enemies) {
        if (!e.alive || run.hitIds.has(e.id)) continue;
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
        crit: false, arc: 0, heavy: true, alive: true,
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
    // Resumed battles wait for the player to call the wave.
    this.wave.countdown = Infinity;
    this.wave.countdownMax = Infinity;
  }
}

// ── helpers ─────────────────────────────────────────────────────────────────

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
