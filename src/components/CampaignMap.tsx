// ─────────────────────────────────────────────────────────────────────────────
// War Room: the illustrated theater map. Four theaters per campaign, twenty
// stage pins along each route, stars earned, and the Heroic / Iron toggles
// that unlock on a three-star clear. All art is inline SVG — no image assets.
// ─────────────────────────────────────────────────────────────────────────────
import { useMemo, useState } from 'react';
import {
  CAMPAIGNS,
  campaignStages,
  challengesUnlocked,
  stagePlayable,
  stageUnlocked,
  theaterOf,
  type CampaignStageDef,
} from '../data/campaign';
import { FACTIONS } from '../data/factions';
import { heroById, levelFromXp } from '../data/heroes';
import { Rng } from '../engine/rng';
import type { BattleCheckpoint, ChallengeMode, FactionId, SaveData } from '../types/game';
import { InkIcon } from './InkIcon';
import { UpgradeTreeModal } from './UpgradeTreeModal';
import { HeroRosterModal } from './HeroRosterModal';

const MAP_W = 1000;
const MAP_H = 720;
const BAND_TOP = 26;
const BAND_H = 170;
const X0 = 46;
const X1 = 954;

interface Props {
  faction: FactionId;
  save: SaveData;
  onDeploy: (stageId: string, challenge: ChallengeMode | null, resume: BattleCheckpoint | null) => void;
  onSaveChange: () => void;
  onExit: () => void;
  onFaction: (f: FactionId) => void;
}

const starD = (cx: number, cy: number, r: number): string => {
  let d = '';
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 === 0 ? r : r * 0.44;
    d += `${i ? 'L' : 'M'}${(cx + Math.cos(a) * rr).toFixed(1)} ${(cy + Math.sin(a) * rr).toFixed(1)} `;
  }
  return `${d}Z`;
};

/** Hand-inked irregular border around one theater band. */
function bandPath(rng: Rng, y0: number, h: number): string {
  const xL = X0;
  const xR = X1;
  const pts: [number, number][] = [];
  const side = 10;
  for (let i = 0; i <= side; i++) pts.push([xL + ((xR - xL) * i) / side, y0 + rng.range(-3, 3)]);
  for (let i = 1; i <= 5; i++) pts.push([xR + rng.range(-2, 3), y0 + (h * i) / 5]);
  for (let i = side - 1; i >= 0; i--) pts.push([xL + ((xR - xL) * i) / side, y0 + h + rng.range(-3, 3)]);
  for (let i = 4; i >= 1; i--) pts.push([xL + rng.range(-3, 2), y0 + (h * i) / 5]);
  return `${pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' ')} Z`;
}

export function CampaignMap({ faction, save, onDeploy, onSaveChange, onExit, onFaction }: Props) {
  const campaign = CAMPAIGNS[faction];
  const info = FACTIONS[faction];
  const progress = save.campaign[faction];
  const stages = campaignStages(faction);
  const [selectedId, setSelectedId] = useState<string>(() => stages[0].id);
  const [challenge, setChallenge] = useState<ChallengeMode | null>(null);
  const [doctrine, setDoctrine] = useState(false);
  const [roster, setRoster] = useState(false);

  const earnedStars = stages.reduce((a, s) => a + (progress.stages[s.id]?.bestStars ?? 0), 0);
  const cleared = stages.filter((s) => progress.stages[s.id]?.cleared).length;
  const activeHero = heroById(save.heroes[faction].selected);
  const activeLevel = activeHero ? levelFromXp(save.heroes[faction].xp[activeHero.id] ?? 0) : 1;
  const activeShort = activeHero ? activeHero.name.split(' ').pop() : null;
  const entry = stages.find((s) => s.id === selectedId) ?? stages[0];
  const theater = theaterOf(faction, entry.id);
  const rec = progress.stages[entry.id] ?? { cleared: false, bestStars: 0, heroic: false, iron: false };
  const unlocked = stageUnlocked(faction, entry.id, progress);
  const playable = stagePlayable(faction, entry, progress);
  const canChallenge = challengesUnlocked(rec.bestStars) && playable;
  const index = stages.findIndex((s) => s.id === entry.id);
  const resume =
    save.checkpoint && save.checkpoint.faction === faction && save.checkpoint.stageId === entry.stageId
      ? save.checkpoint
      : null;

  const bands = useMemo(() => {
    const rng = new Rng(faction === 'allied' ? 77012 : 77013);
    return campaign.theaters.map((t, ti) => {
      const y0 = BAND_TOP + ti * BAND_H;
      const pins = t.stages.map((s) => ({
        id: s.id,
        x: X0 + 34 + s.x * (X1 - X0 - 86),
        y: y0 + 56 + s.y * 82,
      }));
      return { theater: t, y0, h: BAND_H - 16, path: bandPath(rng, y0, BAND_H - 16), pins };
    });
  }, [campaign, faction]);

  const splats = useMemo(() => {
    const rng = new Rng(faction === 'allied' ? 9021 : 9022);
    return Array.from({ length: 14 }, () => ({
      x: rng.range(X0, X1),
      y: rng.range(BAND_TOP, BAND_TOP + BAND_H * 4 - 40),
      r: rng.range(1.2, 4),
    }));
  }, [faction]);

  const pick = (s: CampaignStageDef) => {
    setSelectedId(s.id);
    setChallenge(null);
  };

  return (
    <div className="war-room">
      <div className={`war-room-sheet wr-${faction}`}>
        <svg className="wr-map" viewBox={`0 0 ${MAP_W} ${MAP_H}`} preserveAspectRatio="xMidYMid meet" aria-label={`${info.campaign} ${info.campaignTitle} theater map`}>
          <defs>
            <pattern id="wr-grid" width="50" height="50" patternUnits="userSpaceOnUse">
              <path d="M50 0 H0 V50" fill="none" stroke="#141413" strokeOpacity="0.13" strokeWidth="1" />
            </pattern>
            <pattern id="wr-ht" width="7" height="7" patternUnits="userSpaceOnUse">
              <circle cx="1.6" cy="1.6" r="1" fill="#5C4938" fillOpacity="0.3" />
            </pattern>
            <filter id="wr-rough" x="-4%" y="-6%" width="108%" height="112%">
              <feTurbulence type="fractalNoise" baseFrequency="0.028" numOctaves="2" seed="8" result="n" />
              <feDisplacementMap in="SourceGraphic" in2="n" scale="4" />
            </filter>
          </defs>

          <rect width={MAP_W} height={MAP_H} fill="#E6DEC8" />
          <rect width={MAP_W} height={MAP_H} fill="url(#wr-ht)" />
          <rect width={MAP_W} height={MAP_H} fill="url(#wr-grid)" />

          {/* Sea and coastline decoration, clipped to the sheet so the rough edge never spills. */}
          <clipPath id="wr-sheet">
            <rect width={MAP_W} height={MAP_H} />
          </clipPath>
          <path
            clipPath="url(#wr-sheet)"
            d={faction === 'allied' ? 'M 0 470 C 120 460 250 520 380 720 L 0 720 Z' : 'M 0 0 H 230 C 150 90 90 180 40 300 L 0 300 Z'}
            fill="#9FB0B4"
            stroke="#141413"
            strokeWidth="3"
            filter="url(#wr-rough)"
          />
          <text
            transform={faction === 'allied' ? 'translate(30 690) rotate(-90)' : 'translate(30 260) rotate(-90)'}
            fontFamily="'Courier New', monospace"
            fontSize="14"
            fontWeight="700"
            letterSpacing="3"
            fill="#3B4652"
            opacity="0.75"
          >
            {faction === 'allied' ? 'CHANNEL' : 'NORTH SEA'}
          </text>

          {bands.map((band) => (
            <g key={band.theater.id}>
              <path d={band.path} fill="#DCD2B4" stroke="#141413" strokeWidth="2.6" filter="url(#wr-rough)" />
              <path d={band.path} fill="none" stroke="#141413" strokeOpacity="0.35" strokeWidth="1" strokeDasharray="6 5" />
              <text x={X0 + 14} y={band.y0 + 22} fontFamily="Impact, 'Arial Narrow Bold', sans-serif" fontSize="19" letterSpacing="2.4" fill="#141413">
                {band.theater.name}
              </text>
              <text x={X0 + 15} y={band.y0 + 38} fontFamily="'Courier New', monospace" fontSize="11" fontWeight="700" letterSpacing="0.8" fill="#5C4938">
                {band.theater.region}
              </text>
              {/* Route through the theater's pins. */}
              <polyline
                points={band.pins.map((p) => `${p.x},${p.y}`).join(' ')}
                fill="none"
                stroke="#141413"
                strokeWidth="3"
                strokeDasharray="11 6"
                strokeOpacity="0.6"
                strokeLinecap="round"
              />
            </g>
          ))}

          {splats.map((s, i) => (
            <circle key={i} cx={s.x} cy={s.y} r={s.r} fill="#141413" fillOpacity="0.22" />
          ))}

          {/* Stage pins. */}
          {bands.map((band) =>
            band.pins.map((pin) => {
              const stage = band.theater.stages.find((s) => s.id === pin.id)!;
              const r = progress.stages[stage.id];
              const open = stageUnlocked(faction, stage.id, progress);
              const isSel = stage.id === entry.id;
              const clearedStage = !!r?.cleared;
              const stars = r?.bestStars ?? 0;
              const n = stages.findIndex((s) => s.id === stage.id) + 1;
              return (
                <g
                  key={stage.id}
                  className="wr-pin"
                  role="button"
                  tabIndex={0}
                  aria-label={`Stage ${n}: ${stage.name}${clearedStage ? `, ${stars} stars` : open ? ', available' : ', locked'}`}
                  aria-pressed={isSel}
                  onClick={() => pick(stage)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') pick(stage);
                  }}
                >
                  {isSel && <circle cx={pin.x} cy={pin.y} r="21" fill="none" stroke="#C83228" strokeWidth="2.5" strokeDasharray="4 4" />}
                  <circle cx={pin.x} cy={pin.y - 1} r="13.5" fill="#0E0E0D" fillOpacity="0.35" />
                  <circle
                    cx={pin.x}
                    cy={pin.y}
                    r="13"
                    fill={clearedStage ? (faction === 'allied' ? '#3B4652' : '#C83228') : open ? '#E6DEC8' : '#8E8A7E'}
                    stroke="#141413"
                    strokeWidth="2.6"
                  />
                  {open ? (
                    <text
                      x={pin.x}
                      y={pin.y + 4.4}
                      textAnchor="middle"
                      fontFamily="Impact, 'Arial Narrow Bold', sans-serif"
                      fontSize="13"
                      fill={clearedStage ? '#E6DEC8' : '#141413'}
                    >
                      {n}
                    </text>
                  ) : (
                    <g stroke="#141413" strokeWidth="2.1" fill="none" strokeLinecap="round">
                      <path d={`M ${pin.x - 4.4} ${pin.y - 1.5} v -3.2 a 4.4 4.4 0 0 1 8.8 0 v 3.2`} />
                      <rect x={pin.x - 5.6} y={pin.y - 1.4} width="11.2" height="8.4" rx="1.4" fill="#8E8A7E" />
                    </g>
                  )}
                  {[0, 1, 2].map((k) => (
                    <path
                      key={k}
                      d={starD(pin.x - 8 + k * 8, pin.y + 20, 4.2)}
                      fill={k < stars ? '#FFB020' : '#BDB49A'}
                      stroke="#141413"
                      strokeWidth="1.1"
                    />
                  ))}
                </g>
              );
            }),
          )}

          {/* Theater-to-theater advance arrow. */}
          {bands.slice(0, -1).map((band, i) => {
            const y = band.y0 + band.h;
            const next = bands[i + 1];
            return (
              <g key={`adv-${i}`}>
                <path
                  d={`M ${X1 - 70} ${y + 2} C ${X1 - 20} ${y + 6} ${X0 + 20} ${next.y0 - 8} ${X0 + 70} ${next.y0 - 2}`}
                  fill="none"
                  stroke="#C83228"
                  strokeWidth="3.4"
                  strokeDasharray="9 5"
                  strokeOpacity="0.75"
                />
                <path d={`M ${X0 + 62} ${next.y0 - 8} L ${X0 + 76} ${next.y0 - 2} L ${X0 + 62} ${next.y0 + 5}`} fill="none" stroke="#C83228" strokeWidth="3.4" strokeLinecap="round" />
              </g>
            );
          })}

          {/* Compass rose and sheet caption. */}
          <g transform={`translate(${X1 - 46} ${MAP_H - 34})`} opacity="0.75">
            <circle r="22" fill="none" stroke="#141413" strokeWidth="2" />
            <path d="M0 -19 L5 4 L0 0 L-5 4 Z" fill="#C83228" stroke="#141413" strokeWidth="1.4" />
            <text x="0" y="-25" textAnchor="middle" fontFamily="Impact, sans-serif" fontSize="12" fill="#141413">N</text>
          </g>
          <text x={X0} y={MAP_H - 14} fontFamily="'Courier New', monospace" fontSize="13" fill="#141413" opacity="0.6">
            {`WAR ROOM SHEET ${faction === 'allied' ? '7F' : '11B'} · ${campaign.campaign} · 1:250 000`}
          </text>
        </svg>

        <header className="wr-head">
          <button className="wr-back" onClick={onExit} aria-label="Back to HQ">
            ‹ HQ
          </button>
          <div className="wr-heading">
            <span className="wr-kicker">{campaign.campaign} · WAR ROOM</span>
            <h1 className="wr-title">{campaign.title}</h1>
          </div>
          <div className="wr-tabs" role="tablist" aria-label="Campaign">
            {(['allied', 'axis'] as const).map((f) => (
              <button
                key={f}
                role="tab"
                aria-selected={f === faction}
                className={`wr-tab ${f === faction ? 'is-on' : ''}`}
                onClick={() => f !== faction && onFaction(f)}
              >
                {f === 'allied' ? 'I · PUSH' : 'II · WALL'}
              </button>
            ))}
          </div>
        </header>
      </div>

      <aside className="wr-panel">
        <div className="wr-tally">
          <span>
            <InkIcon name="star" size={18} /> {earnedStars} / {stages.length * 3}
          </span>
          <span>
            {cleared} / {stages.length} SECTORS
          </span>
        </div>
        <button className="wr-roster-btn" onClick={() => setRoster(true)}>
          <InkIcon name="hero" size={20} />
          Hero Roster
          <b>{activeShort ? `${activeShort} · Lv.${activeLevel}` : 'SELECT'}</b>
        </button>
        <button className="wr-doctrine-btn" onClick={() => setDoctrine(true)}>
          <InkIcon name="upgrade" size={20} />
          Star Doctrine
          <b>{earnedStars}★</b>
        </button>

        <div className="wr-stage">
          <div className="wr-stage-op">
            STAGE {index + 1} / {stages.length} · {theater?.name ?? 'THEATER'}
          </div>
          <h2>{entry.name}</h2>
          <p>{entry.brief}</p>
          <div className="wr-stage-stars">
            {[0, 1, 2].map((i) => (
              <InkIcon key={i} name="star" size={20} className={i < rec.bestStars ? 'star-on' : 'star-off'} />
            ))}
            {rec.heroic && <span className="wr-medal">HEROIC</span>}
            {rec.iron && <span className="wr-medal is-iron">IRON</span>}
          </div>
        </div>

        {canChallenge ? (
          <div className="wr-challenges">
            <div className="wr-challenges-head">CHALLENGE ORDERS</div>
            <button
              className={`wr-challenge ${challenge === 'heroic' ? 'is-on' : ''} ${rec.heroic ? 'is-done' : ''}`}
              onClick={() => setChallenge((c) => (c === 'heroic' ? null : 'heroic'))}
              aria-pressed={challenge === 'heroic'}
            >
              <InkIcon name="hero" size={18} />
              <span>
                <b>Heroic</b>
                <i>1 life · tight clock</i>
              </span>
            </button>
            <button
              className={`wr-challenge is-iron ${challenge === 'iron' ? 'is-on' : ''} ${rec.iron ? 'is-done' : ''}`}
              onClick={() => setChallenge((c) => (c === 'iron' ? null : 'iron'))}
              aria-pressed={challenge === 'iron'}
            >
              <InkIcon name="lock" size={18} />
              <span>
                <b>Iron</b>
                <i>{faction === 'allied' ? 'No Sherman or Pershing' : 'No 88mm emplacements'}</i>
              </span>
            </button>
          </div>
        ) : (
          <p className="wr-note">
            {unlocked ? 'Earn 3★ on this sector to unlock Heroic and Iron orders.' : 'Locked until the previous sector is cleared.'}
          </p>
        )}

        <div className="wr-actions">
          {resume && (
            <button className="ink-btn" onClick={() => entry.stageId && onDeploy(entry.stageId, challenge, resume)}>
              Resume · Wave {resume.nextWave + 1}
            </button>
          )}
          <button
            className="ink-btn is-primary"
            disabled={!playable}
            onClick={() => entry.stageId && onDeploy(entry.stageId, challenge, null)}
          >
            {playable ? (challenge ? `Deploy · ${challenge === 'iron' ? 'IRON' : 'HEROIC'}` : 'Deploy ▸') : unlocked ? 'LZ unsurveyed' : 'Sector locked'}
          </button>
        </div>
        <p className="wr-foot">
          {playable
            ? 'Stars banked here can be spent in the Star Doctrine tree.'
            : unlocked
              ? 'This sector is on the map but its battlefield is not surveyed yet.'
              : 'Clear the preceding sectors to open this one.'}
        </p>
      </aside>

      {doctrine && (
        <UpgradeTreeModal faction={faction} save={save} onSaveChange={onSaveChange} onClose={() => setDoctrine(false)} />
      )}
      {roster && <HeroRosterModal faction={faction} save={save} onSaveChange={onSaveChange} onClose={() => setRoster(false)} />}
    </div>
  );
}
