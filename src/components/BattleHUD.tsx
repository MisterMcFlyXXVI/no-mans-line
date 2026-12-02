// ─────────────────────────────────────────────────────────────────────────────
// In-battle HUD: distressed ink badges (lives / supplies / wave), system
// buttons (pause, mute, speed), ability buttons with radial cooldown fills,
// the Phase-3 hero slot and the early-call wave icons on spawn points.
// ─────────────────────────────────────────────────────────────────────────────
import { FACTIONS } from '../data/factions';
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

export interface HudState {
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
  onCallWave: () => void;
  onManual: () => void;
}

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

  return (
    <div className={`hud faction-${p.faction}`}>
      {/* Top-left: status badges */}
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

      {/* Bottom-left: abilities + hero slot */}
      <div className="hud-bl">
        <div className="hero-slot" aria-label="Hero slot — arrives in Phase 3">
          <InkIcon name="hero" size={34} />
          <span className="hero-label">HERO</span>
          <span className="hero-soon">PHASE 3</span>
        </div>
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
      {hud.waveReady &&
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
            {hud.abilities[p.targeting].kind === 'reinforce' ? 'Tap the road to deploy' : 'Tap a target'} · tap icon to cancel
          </small>
        </div>
      )}
      <div className="sr-only" aria-live="polite">
        {enemy.name} wave {hud.wave}
      </div>
    </div>
  );
}
