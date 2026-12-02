// ─────────────────────────────────────────────────────────────────────────────
// Title / campaign select: a weathered war-room map table with the distressed
// NO MAN'S LINE cover stamp and two campaign dossiers.
// ─────────────────────────────────────────────────────────────────────────────
import { useMemo, useState } from 'react';
import { FACTIONS } from '../data/factions';
import { STAGES } from '../data/stages';
import { Rng } from '../engine/rng';
import type { BattleCheckpoint, FactionId, SaveData } from '../types/game';
import { FieldManualModal } from './FieldManualModal';
import { InkIcon } from './InkIcon';

interface Props {
  save: SaveData;
  muted: boolean;
  onDeploy: (faction: FactionId, resume: BattleCheckpoint | null) => void;
  onMute: () => void;
}

function MapTable() {
  // Procedural war-room map: coastline, grid, rivers, unit arrows and pins.
  const { coast, splats } = useMemo(() => {
    const rng = new Rng(6644);
    let d = 'M -20 260';
    let y = 260;
    for (let x = 0; x <= 1220; x += 40) {
      y += rng.range(-18, 18) + (x < 500 ? -4 : 3);
      d += ` L ${x} ${y.toFixed(1)}`;
    }
    d += ' L 1220 -20 L -20 -20 Z';
    const splats = Array.from({ length: 26 }, () => ({
      x: rng.range(0, 1200),
      y: rng.range(0, 700),
      r: rng.range(1.5, 7),
    }));
    return { coast: d, splats };
  }, []);

  return (
    <svg className="map-svg" viewBox="0 0 1200 700" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <pattern id="mapgrid" width="60" height="60" patternUnits="userSpaceOnUse">
          <path d="M60 0 H0 V60" fill="none" stroke="#141413" strokeOpacity="0.16" strokeWidth="1" />
        </pattern>
        <pattern id="sea-ht" width="8" height="8" patternUnits="userSpaceOnUse">
          <circle cx="2" cy="2" r="1.3" fill="#3B4652" fillOpacity="0.45" />
          <circle cx="6" cy="6" r="1.3" fill="#3B4652" fillOpacity="0.45" />
        </pattern>
        <filter id="rough">
          <feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="3" seed="4" />
          <feDisplacementMap in="SourceGraphic" scale="6" />
        </filter>
        <radialGradient id="ring" cx="50%" cy="50%" r="50%">
          <stop offset="78%" stopColor="#5C4938" stopOpacity="0" />
          <stop offset="88%" stopColor="#5C4938" stopOpacity="0.35" />
          <stop offset="100%" stopColor="#5C4938" stopOpacity="0" />
        </radialGradient>
        <marker id="arrowR" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
          <path d="M0 0 L10 5 L0 10 Z" fill="#C83228" />
        </marker>
        <marker id="arrowB" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
          <path d="M0 0 L10 5 L0 10 Z" fill="#3B4652" />
        </marker>
      </defs>
      <rect width="1200" height="700" fill="#E6DEC8" />
      <path d={coast} fill="#9FB0B4" filter="url(#rough)" />
      <path d={coast} fill="url(#sea-ht)" />
      <path d={coast} fill="none" stroke="#141413" strokeWidth="3" filter="url(#rough)" />
      <rect width="1200" height="700" fill="url(#mapgrid)" />
      {/* Rivers */}
      <path d="M 300 700 C 340 560 260 480 360 380 S 420 300 380 250" fill="none" stroke="#3B4652" strokeWidth="3" strokeOpacity="0.6" filter="url(#rough)" />
      <path d="M 900 700 C 880 600 960 520 920 420 S 980 330 1000 300" fill="none" stroke="#3B4652" strokeWidth="3" strokeOpacity="0.6" filter="url(#rough)" />
      {/* Front line */}
      <path d="M 120 520 C 300 470 420 560 600 500 S 900 430 1120 480" fill="none" stroke="#141413" strokeWidth="4" strokeDasharray="14 6 3 6" />
      {/* Offensive arrows */}
      <path d="M 260 330 C 300 420 330 470 380 560" fill="none" stroke="#3B4652" strokeWidth="9" strokeOpacity="0.85" markerEnd="url(#arrowB)" />
      <path d="M 640 320 C 660 400 700 460 720 540" fill="none" stroke="#3B4652" strokeWidth="9" strokeOpacity="0.85" markerEnd="url(#arrowB)" />
      <path d="M 980 640 C 940 580 900 540 860 470" fill="none" stroke="#C83228" strokeWidth="8" strokeOpacity="0.85" markerEnd="url(#arrowR)" />
      {/* Coffee ring + ink splatter */}
      <circle cx="1040" cy="150" r="70" fill="url(#ring)" />
      {splats.map((s, i) => (
        <circle key={i} cx={s.x} cy={s.y} r={s.r} fill="#141413" fillOpacity="0.35" />
      ))}
      {/* Pins */}
      {[
        [380, 560, '#C83228'],
        [720, 540, '#C83228'],
        [860, 470, '#3B4652'],
        [200, 420, '#3B4652'],
      ].map(([x, y, c], i) => (
        <g key={i}>
          <line x1={x as number} y1={y as number} x2={(x as number) + 6} y2={(y as number) - 16} stroke="#141413" strokeWidth="2" />
          <circle cx={(x as number) + 6} cy={(y as number) - 18} r="7" fill={c as string} stroke="#141413" strokeWidth="2" />
        </g>
      ))}
      <text x="70" y="660" fontFamily="'Courier New', monospace" fontSize="18" fill="#141413" fillOpacity="0.6">
        SHEET 7F · NORMANDIE · 1:50 000
      </text>
    </svg>
  );
}

function TitleStamp() {
  return (
    <svg className="title-stamp" viewBox="0 0 900 250" role="img" aria-label="NO MAN'S LINE">
      <defs>
        <filter id="distress" x="-5%" y="-10%" width="110%" height="120%">
          <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="11" result="n" />
          <feColorMatrix in="n" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -1.5 1.62" result="holes" />
          <feComposite in="SourceGraphic" in2="holes" operator="in" result="speckled" />
          <feTurbulence type="fractalNoise" baseFrequency="0.02" numOctaves="2" seed="3" result="warp" />
          <feDisplacementMap in="speckled" in2="warp" scale="5" />
        </filter>
        <filter id="distress-soft">
          <feTurbulence type="fractalNoise" baseFrequency="0.7" numOctaves="2" seed="5" result="n" />
          <feColorMatrix in="n" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -1.4 1.5" result="holes" />
          <feComposite in="SourceGraphic" in2="holes" operator="in" />
        </filter>
      </defs>
      {/* Torn parchment backing */}
      <path
        d="M 24 34 L 120 18 L 260 30 L 420 14 L 600 28 L 760 12 L 884 30 L 872 120 L 890 224 L 720 238 L 560 226 L 380 242 L 220 228 L 30 236 L 18 140 Z"
        fill="#E6DEC8"
        stroke="#141413"
        strokeWidth="4"
        transform="rotate(-2.5 450 125)"
        filter="url(#distress-soft)"
      />
      {/* Ink splatter */}
      <g fill="#141413" filter="url(#distress-soft)">
        <circle cx="62" cy="52" r="20" />
        <circle cx="92" cy="30" r="7" />
        <circle cx="40" cy="92" r="5" />
        <circle cx="836" cy="200" r="16" />
        <circle cx="868" cy="178" r="6" />
        <circle cx="812" cy="232" r="4" />
      </g>
      <g transform="rotate(-2.5 450 125)" filter="url(#distress)">
        {/* Stamp border */}
        <rect x="40" y="26" width="820" height="198" fill="none" stroke="#C83228" strokeWidth="10" />
        <rect x="58" y="44" width="784" height="162" fill="none" stroke="#C83228" strokeWidth="3" />
        {/* Main title */}
        <text
          x="450"
          y="146"
          textAnchor="middle"
          fontFamily="Impact, 'Haettenschweiler', 'Arial Narrow Bold', 'Arial Black', sans-serif"
          fontSize="118"
          letterSpacing="4"
          fill="#141413"
          stroke="#E6DEC8"
          strokeWidth="3"
          paintOrder="stroke"
        >
          NO MAN&apos;S LINE
        </text>
        {/* Stencil band */}
        <rect x="160" y="164" width="580" height="34" fill="#C83228" />
        <text x="450" y="189" textAnchor="middle" fontFamily="'Courier New', monospace" fontWeight="700" fontSize="22" letterSpacing="7" fill="#E6DEC8">
          HOLD · THE · LINE · 1944
        </text>
      </g>
    </svg>
  );
}

function Dossier({
  faction,
  save,
  onDeploy,
}: {
  faction: FactionId;
  save: SaveData;
  onDeploy: Props['onDeploy'];
}) {
  const f = FACTIONS[faction];
  const stage = STAGES[faction];
  const prog = save.progress[faction];
  const cp = stage.mode === 'defend' && save.checkpoint && save.checkpoint.faction === faction && save.checkpoint.stageId === stage.id ? save.checkpoint : null;

  return (
    <article className={`dossier dossier-${faction}`}>
      <div className="dossier-tab">{faction === 'allied' ? 'SHAEF · OVERLORD' : 'OKW · ATLANTIKWALL'}</div>
      <div className="dossier-body">
        <div className={`dossier-stamp ${faction === 'allied' ? 'stamp-steel' : 'stamp-crimson'}`}>
          {faction === 'allied' ? 'TOP SECRET' : 'GEHEIM'}
        </div>
        <div className="dossier-photo" aria-hidden="true">
          <InkIcon name={faction === 'allied' ? 'star' : 'cross'} size={44} />
        </div>
        <div className="dossier-kicker">{f.campaign}</div>
        <h2 className="dossier-title">{f.campaignTitle}</h2>
        <p className="dossier-tagline">{f.tagline}</p>
        <p className="dossier-stage">
          <strong>{stage.name}</strong>
          <br />
          {stage.subtitle}
        </p>
        <div className="dossier-meta">
          <span>{stage.mode === 'attack' ? `Assault · ${stage.attack?.target} pts` : `${stage.waves.length} waves`}</span>
          <span>
            {[0, 1, 2].map((i) => (
              <InkIcon key={i} name="star" size={14} className={i < prog.bestStars ? 'star-on' : 'star-off'} />
            ))}
          </span>
        </div>
        <div className="dossier-actions">
          {cp && (
            <button className="ink-btn is-primary" onClick={() => onDeploy(faction, cp)}>
              Resume · Wave {cp.nextWave + 1}
            </button>
          )}
          <button className={`ink-btn ${cp ? '' : 'is-primary'}`} onClick={() => onDeploy(faction, null)}>
            {cp ? 'New Deployment' : 'Deploy ▸'}
          </button>
        </div>
      </div>
    </article>
  );
}

export function TitleScreen({ save, muted, onDeploy, onMute }: Props) {
  const standalone =
    typeof window !== 'undefined' &&
    (window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true);
  const [manual, setManual] = useState(false);
  const ios = typeof navigator !== 'undefined' && /iPad|iPhone|iPod/.test(navigator.userAgent);

  return (
    <div className="title-screen">
      <div className="table-wood" />
      <div className="map-sheet">
        <MapTable />
      </div>
      <div className="title-content">
        <TitleStamp />
        <div className="dossiers">
          <Dossier faction="allied" save={save} onDeploy={onDeploy} />
          <Dossier faction="axis" save={save} onDeploy={onDeploy} />
        </div>
      </div>
      <div className="title-footer">
        <button className="sys-btn" aria-label={muted ? 'Unmute' : 'Mute'} onClick={onMute}>
          <InkIcon name={muted ? 'mute' : 'sound'} size={24} />
        </button>
        <button className="sys-btn" aria-label="Field manual" onClick={() => setManual(true)}>
          <InkIcon name="manual" size={24} />
        </button>
        {ios && !standalone && <span className="install-hint">Tip: Share → Add to Home Screen for full-screen play</span>}
      </div>
      {manual && <FieldManualModal faction="allied" seen={save.seen} allowSwitch onClose={() => setManual(false)} />}
    </div>
  );
}
