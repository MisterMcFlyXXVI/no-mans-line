// ─────────────────────────────────────────────────────────────────────────────
// In-battle HUD: distressed ink badges (lives / supplies / wave), system
// buttons (pause, mute, speed), ability buttons with radial cooldown fills,
// the Phase-3 hero slot and the early-call wave icons on spawn points.
// In attack mode (Campaign I) it becomes a command HUD: supplies, breakthrough
// points, mission clock, Squad Deployment Bar, route arrows, hold/advance flare,
// assault tech panel and German bunker intel.
// ─────────────────────────────────────────────────────────────────────────────
import { ENEMIES, FACTIONS } from '../data/factions';
import { branchOf, towerRange, towerStats } from '../engine/Simulation';
import type { HeroId, TechDef, TowerState } from '../types/game';
import { UnitPortrait } from './FieldManualModal';
import { HeroPortrait } from './HeroPortrait';
import { type Layout, toScreen } from '../renderer/GraphicNovelRenderer';
import type { AbilityKind, FactionId, Vec2 } from '../types/game';
import { InkIcon, type IconName } from './InkIcon';

export interface HudAbility {
  name: string;
  shortName: string;
  kind: AbilityKind;
  cooldown: number;
  max: number;
}

export interface HudSquad {
  name: string;
  short: string;
  archetype: import('../types/game').EnemyArchetype;
  cost: number;
  cooldown: number;
  max: number;
  ready: boolean;
  /** Iron Mode: this squad is not released to the sector. */
  locked: boolean;
}

export interface AttackHud {
  points: number;
  target: number;
  timer: number;
  timeLimit: number;
  income: number;
  route: number;
  routeLabels: [string, string];
  holding: boolean;
  squads: HudSquad[];
  tech: (TechDef & { owned: boolean; affordable: boolean })[];
}

export interface ForkArrow {
  x: number;
  y: number;
  angle: number;
}

export interface HudHero {
  id: HeroId;
  name: string;
  level: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  respawn: number;
  abilityName: string;
  abilityShort: string;
  abilityCd: number;
  abilityMax: number;
  abilityRank: number;
  skills: { name: string; rank: number; kind: 'passive' | 'auto' }[];
}

export interface HudState {
  hero?: HudHero;
  attack?: AttackHud;
  lives: number;
  gold: number;
  wave: number;
  totalWaves: number;
  launched: number;
  waveReady: boolean;
  countdown: number;
  countdownMax: number;
  abilities: HudAbility[];
  over: boolean;
}

interface Props {
  faction: FactionId;
  hud: HudState;
  layout: Layout;
  callIcons: (Vec2 & { path: number })[];
  speed: number;
  muted: boolean;
  targeting: number;
  onPause: () => void;
  onMute: () => void;
  onSpeed: () => void;
  onAbility: (slot: number) => void;
  heroSelected?: boolean;
  heroTargeting?: boolean;
  onHeroAbility?: () => void;
  onCallWave: () => void;
  onManual: () => void;
  // Attack mode
  forkArrows?: ForkArrow[];
  flareTargeting?: boolean;
  techOpen?: boolean;
  onDeploy?: (i: number) => void;
  onRoute?: (r: number) => void;
  onFlare?: () => void;
  onTechToggle?: () => void;
  onTech?: (id: TechDef['id']) => void;
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

const ABILITY_ICON: Record<AbilityKind, IconName> = { strafe: 'strafe', reinforce: 'reinforce', barrage: 'barrage' };

export function BattleHUD(p: Props) {
  const f = FACTIONS[p.faction];
  const enemy = FACTIONS[f.enemyOf];
  const { hud } = p;
  const livesIcon: IconName = p.faction === 'allied' ? 'tag' : 'cross';
  const firstCall = hud.launched === 0;
  const countdownFrac =
    Number.isFinite(hud.countdown) && Number.isFinite(hud.countdownMax) && hud.countdownMax > 0
      ? Math.max(0, Math.min(1, hud.countdown / hud.countdownMax))
      : 1;
  const bonus = Number.isFinite(hud.countdown) ? Math.round(hud.countdown * 1.6) : 0;
  const atk = hud.attack;

  return (
    <div className={`hud faction-${p.faction} ${atk ? 'is-attack' : ''}`}>
      {/* Top-left: status badges */}
      {atk ? (
        <div className="hud-tl">
          <div className="badge" title="Supplies">
            <InkIcon name="supplies" size={24} />
            <span className="badge-val">{Math.floor(hud.gold)}</span>
            <span className="badge-sub">+{atk.income}/s</span>
          </div>
          <div className="badge badge-wave" title="Breakthrough points">
            <span className="badge-label">BREAK</span>
            <span className="badge-val">
              {atk.points}/{atk.target}
            </span>
          </div>
          <div className={`badge ${atk.timer < 60 ? 'is-danger' : ''}`} title="Mission timer">
            <span className="badge-label">TIME</span>
            <span className="badge-val">{clock(atk.timer)}</span>
          </div>
        </div>
      ) : (
      <div className="hud-tl">
        <div className={`badge ${hud.lives <= 5 ? 'is-danger' : ''}`} title={f.livesLabel}>
          <InkIcon name={livesIcon} size={24} />
          <span className="badge-val">{hud.lives}</span>
        </div>
        <div className="badge" title="Supplies">
          <InkIcon name="supplies" size={24} />
          <span className="badge-val">{hud.gold}</span>
        </div>
        <div className="badge badge-wave" title="Wave">
          <span className="badge-label">WAVE</span>
          <span className="badge-val">
            {hud.wave}/{hud.totalWaves}
          </span>
        </div>
      </div>
      )}

      {/* Top-right: system controls */}
      <div className="hud-tr">
        <button className="sys-btn" aria-label="Field manual" onClick={p.onManual}>
          <InkIcon name="manual" size={26} />
        </button>
        <button className="sys-btn" aria-label={p.muted ? 'Unmute' : 'Mute'} onClick={p.onMute}>
          <InkIcon name={p.muted ? 'mute' : 'sound'} size={26} />
        </button>
        <button className={`sys-btn speed-btn ${p.speed > 1 ? 'is-on' : ''}`} aria-label="Toggle fast-forward" onClick={p.onSpeed}>
          <span>{p.speed}×</span>
        </button>
        <button className="sys-btn" aria-label="Pause" onClick={p.onPause}>
          <InkIcon name="pause" size={26} />
        </button>
      </div>

      {/* Bottom-left: hero command portrait + army abilities */}
      <div className="hud-bl">
        {hud.hero && (() => {
          const h = hud.hero;
          const frac = h.abilityMax > 0 ? Math.max(0, Math.min(1, h.abilityCd / h.abilityMax)) : 0;
          const canCast = h.alive && h.abilityCd <= 0 && !hud.over;
          return (
            <div className={`hero-slot is-live ${h.alive ? '' : 'is-down'} ${p.heroSelected ? 'is-selected' : ''} ${p.heroTargeting ? 'is-aiming' : ''}`}>
              <button
                className={`hero-portrait-btn ${canCast ? 'is-ready' : ''}`}
                aria-label={`${h.name}, level ${h.level}. ${h.abilityName}${canCast ? ' ready' : !h.alive ? ` medevac ${Math.ceil(h.respawn)} seconds` : ` cooldown ${Math.ceil(h.abilityCd)} seconds`}`}
                onClick={() => canCast && p.onHeroAbility?.()}
              >
                <HeroPortrait id={h.id} level={h.level} width={66} height={70} />
                <span className="hero-hp">
                  <i style={{ width: `${Math.max(0, Math.min(1, h.hp / h.maxHp)) * 100}%` }} />
                </span>
                {h.alive && h.abilityCd > 0 && (
                  <span className="hero-cd" style={{ background: `conic-gradient(rgba(20,20,19,0.8) ${frac * 360}deg, transparent 0deg)` }}>
                    <span>{Math.ceil(h.abilityCd)}</span>
                  </span>
                )}
                {!h.alive && (
                  <span className="hero-medevac">
                    <i className="hero-grave" aria-hidden="true" />
                    <b>{Math.ceil(h.respawn)}</b>
                    <small>MEDEVAC</small>
                  </span>
                )}
                {p.heroTargeting && <span className="hero-aim">AIM</span>}
              </button>
              <div className="hero-plate">
                <span className="hero-name">{h.name}</span>
                <span className="hero-lv">Lv.{h.level}</span>
                <span className="hero-ability-label">{h.abilityShort} <em>R{h.abilityRank}</em></span>
                <span className="hero-skill-pips">
                  {h.skills.map((s) => (
                    <i key={s.name} className={s.rank > 0 ? 'is-on' : ''} title={`${s.name} — ${s.kind === 'auto' ? 'auto-cast' : 'passive'} rank ${s.rank}/3`}>
                      {s.rank > 0 ? s.rank : '·'}
                    </i>
                  ))}
                </span>
              </div>
            </div>
          );
        })()}
        {hud.abilities.map((a, i) => {
          const frac = a.max > 0 ? a.cooldown / a.max : 0;
          const ready = a.cooldown <= 0;
          return (
            <button
              key={a.name}
              className={`ability-btn ${ready ? 'is-ready' : ''} ${p.targeting === i ? 'is-targeting' : ''}`}
              aria-label={`${a.name}${ready ? '' : ` — ${Math.ceil(a.cooldown)}s`}`}
              onClick={() => ready && p.onAbility(i)}
            >
              <span className="ability-face">
                <InkIcon name={ABILITY_ICON[a.kind]} size={34} />
              </span>
              {!ready && (
                <span className="ability-cd" style={{ background: `conic-gradient(rgba(20,20,19,0.78) ${frac * 360}deg, transparent 0deg)` }}>
                  <span className="ability-sec">{Math.ceil(a.cooldown)}</span>
                </span>
              )}
              <span className="ability-label">{a.shortName}</span>
            </button>
          );
        })}
      </div>

      {/* Early-call icons at spawn points */}
      {atk && (
        <AttackControls
          atk={atk}
          over={hud.over}
          layout={p.layout}
          forkArrows={p.forkArrows ?? []}
          flareTargeting={!!p.flareTargeting}
          techOpen={!!p.techOpen}
          onDeploy={p.onDeploy}
          onRoute={p.onRoute}
          onFlare={p.onFlare}
          onTechToggle={p.onTechToggle}
          onTech={p.onTech}
        />
      )}

      {!atk &&
        hud.waveReady &&
        !hud.over &&
        p.callIcons.map((c) => {
          const raw = toScreen(p.layout, c);
          // Keep icons clear of the top-right system buttons and screen edges.
          const s = {
            x: Math.min(Math.max(raw.x, 44), p.layout.cssW - 44),
            y: Math.min(Math.max(raw.y, raw.x > p.layout.cssW - 290 ? 112 : 70), p.layout.cssH - 44),
          };
          const r = 27;
          const circ = 2 * Math.PI * r;
          return (
            <button
              key={c.path}
              className={`call-icon ${firstCall ? 'is-first' : ''} ${s.y > p.layout.cssH - 110 ? 'label-top' : ''}`}
              style={{ left: s.x - 32, top: s.y - 32 }}
              aria-label={firstCall ? 'Start the first wave' : `Call next wave early for +${bonus} supplies`}
              onClick={p.onCallWave}
            >
              <svg width="64" height="64" className="call-ring">
                <circle cx="32" cy="32" r={r} className="call-ring-bg" />
                <circle
                  cx="32"
                  cy="32"
                  r={r}
                  className="call-ring-fg"
                  strokeDasharray={circ}
                  strokeDashoffset={circ * (1 - countdownFrac)}
                />
              </svg>
              <span className="call-face">
                <InkIcon name={f.enemyOf === 'axis' ? 'skull' : 'star'} size={30} />
              </span>
              <span className="call-label">
                {firstCall ? 'CALL WAVE' : bonus > 0 ? `EARLY +${bonus}` : 'CALL'}
              </span>
            </button>
          );
        })}

      {p.targeting >= 0 && hud.abilities[p.targeting] && (
        <div className="target-banner">
          <span>{hud.abilities[p.targeting].name.toUpperCase()}</span>
          <small>
            {hud.abilities[p.targeting].kind === 'reinforce' ? (atk ? 'Tap the road behind enemy lines' : 'Tap the road to deploy') : 'Tap a target'} · tap icon to cancel
          </small>
        </div>
      )}
      <div className="sr-only" aria-live="polite">
        {enemy.name} wave {hud.wave}
      </div>
    </div>
  );
}

// ── Attack-mode controls ────────────────────────────────────────────────────

function AttackControls(p: {
  atk: AttackHud;
  over: boolean;
  layout: Layout;
  forkArrows: ForkArrow[];
  flareTargeting: boolean;
  techOpen: boolean;
  onDeploy?: (i: number) => void;
  onRoute?: (r: number) => void;
  onFlare?: () => void;
  onTechToggle?: () => void;
  onTech?: (id: TechDef['id']) => void;
}) {
  const { atk } = p;
  return (
    <>
      {/* Painted route arrows at the fork */}
      {p.forkArrows.map((a, i) => {
        const sp = toScreen(p.layout, a);
        const on = atk.route === i;
        return (
          <button
            key={i}
            className={`route-arrow ${on ? 'is-on' : ''}`}
            style={{ left: sp.x - 30, top: sp.y - 30, transform: `rotate(${a.angle}rad)` }}
            aria-label={`Route squads via ${atk.routeLabels[i]}`}
            onClick={() => p.onRoute?.(i)}
          >
            <svg viewBox="0 0 60 60" width="60" height="60" aria-hidden="true">
              <path d="M8 22 H34 V10 L56 30 L34 50 V38 H8 Z" />
            </svg>
          </button>
        );
      })}
      <div className="route-label" style={(() => {
        const a = p.forkArrows[atk.route];
        if (!a) return { display: 'none' };
        const sp = toScreen(p.layout, a);
        return { left: sp.x - 60, top: sp.y - 58 };
      })()}>
        {atk.routeLabels[atk.route]}
      </div>

      {/* Squad Deployment Bar */}
      <div className="squad-bar" role="toolbar" aria-label="Squad deployment">
        {atk.squads.map((q, i) => {
          const frac = q.max > 0 ? q.cooldown / q.max : 0;
          return (
            <button
              key={q.name}
              className={`squad-card ${q.ready ? 'is-ready' : ''} ${q.locked ? 'is-locked' : ''}`}
              aria-label={q.locked ? `${q.name} is not released under Iron orders` : `Deploy ${q.name} for ${q.cost} supplies`}
              disabled={q.locked}
              onClick={() => !p.over && !q.locked && p.onDeploy?.(i)}
            >
              {q.locked && (
                <span className="squad-lock">
                  <InkIcon name="lock" size={18} />
                </span>
              )}
              <span className="squad-portrait">
                <UnitPortrait def={ENEMIES[q.archetype]} faction="allied" locked={false} size={40} />
              </span>
              {q.cooldown > 0 && (
                <span className="squad-cd" style={{ background: `conic-gradient(rgba(20,20,19,0.72) ${frac * 360}deg, transparent 0deg)` }} />
              )}
              <span className="squad-name">{q.short}</span>
              <span className={`squad-cost ${q.ready || q.cooldown > 0 ? '' : 'is-short'}`}>{q.cost}</span>
            </button>
          );
        })}
      </div>

      {/* Orders: hold / advance flare + tech */}
      <div className="orders">
        <button
          className={`order-btn ${atk.holding ? 'is-hold' : ''} ${p.flareTargeting ? 'is-targeting' : ''}`}
          onClick={() => p.onFlare?.()}
          aria-label={atk.holding ? 'Advance' : 'Hold at rally flare'}
        >
          <span className="order-flare" />
          {atk.holding ? 'ADVANCE' : p.flareTargeting ? 'TAP ROAD' : 'HOLD'}
        </button>
        <button className={`order-btn ${p.techOpen ? 'is-on' : ''}`} onClick={() => p.onTechToggle?.()} aria-label="Assault tech">
          <InkIcon name="upgrade" size={20} /> TECH
        </button>
      </div>

      {p.techOpen && (
        <div className="tech-panel">
          <div className="tech-head">ASSAULT TECH · IN-MISSION</div>
          {atk.tech.map((t) => (
            <button
              key={t.id}
              className={`tech-row ${t.owned ? 'is-owned' : t.affordable ? '' : 'is-short'}`}
              onClick={() => !t.owned && t.affordable && p.onTech?.(t.id)}
            >
              <span className="tech-name">{t.name}</span>
              <span className="tech-desc">{t.description}</span>
              <span className="tech-cost">{t.owned ? '✓ FITTED' : t.cost}</span>
            </button>
          ))}
        </div>
      )}
    </>
  );
}

/** Intelligence card for a German fortification tapped in attack mode. */
export function BunkerIntel({ tower, layout }: { tower: TowerState; layout: Layout }) {
  const s = toScreen(layout, tower.pos);
  const st = towerStats(tower);
  const b = branchOf(tower);
  const name = tower.branch >= 0 ? tower.def.branches[tower.branch].name : tower.def.name;
  const left = s.x < layout.cssW / 2 ? s.x + 50 : undefined;
  const right = s.x >= layout.cssW / 2 ? layout.cssW - s.x + 50 : undefined;
  const top = Math.min(Math.max(s.y - 90, 60), layout.cssH - 230);
  return (
    <div className="dossier-tip bunker-intel" style={{ left, right, top }}>
      <div className="tip-head">
        <span className="tip-title">{name}</span>
        <span className="tip-tier">{b ? 'TIER IV' : `TIER ${['I', 'II', 'III'][tower.tier]}`}</span>
      </div>
      <div className="intel-hp">
        <i style={{ width: `${Math.max(0, (tower.hp / tower.maxHp) * 100)}%` }} />
      </div>
      <dl className="tip-stats">
        <div><dt>HP</dt><dd>{Math.max(0, Math.round(tower.hp))}</dd></div>
        <div><dt>Armour</dt><dd>{Math.round(tower.armor * 100)}%</dd></div>
        <div><dt>Range</dt><dd>{Math.round(towerRange(tower))}</dd></div>
        <div>
          <dt>{st.garrison ? 'Squad' : 'Damage'}</dt>
          <dd>{st.garrison ? `${st.garrison.count}×${st.garrison.hp}` : `${st.damage[0]}–${st.damage[1]}`}</dd>
        </div>
      </dl>
      {tower.branch >= 0 && (
        <ul className="tip-skills">
          {tower.def.branches[tower.branch].skills.map((k, i) => (
            <li key={k.id}>
              {k.name} {'●'.repeat(tower.skills[i])}
              {'○'.repeat(3 - tower.skills[i])}
              {tower.skills[i] === 0 ? ' (inactive)' : ''}
            </li>
          ))}
        </ul>
      )}
      <p className="tip-next">{tower.suppressed > 0 ? 'PINNED — cannot fire!' : 'Sappers, Shermans and P-47s wreck bunkers.'}</p>
    </div>
  );
}
