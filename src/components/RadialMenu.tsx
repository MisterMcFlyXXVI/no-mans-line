// ─────────────────────────────────────────────────────────────────────────────
// Radial thumb menu: build ring on empty pads, command ring on built towers.
// Buttons are ≥ 58 px and the whole ring is clamped inside the viewport.
// ─────────────────────────────────────────────────────────────────────────────
import type { CSSProperties, ReactElement } from 'react';
import { towersFor } from '../data/factions';
import type { Simulation } from '../engine/Simulation';
import { type Layout, toScreen } from '../renderer/GraphicNovelRenderer';
import type { TowerArchetype, TowerDef, TowerTierStats } from '../types/game';
import { InkIcon, type IconName } from './InkIcon';

export type Selection = { kind: 'none' } | { kind: 'pad'; pad: number } | { kind: 'tower'; towerId: number };

interface Props {
  layout: Layout;
  sim: Simulation;
  gold: number;
  selection: Selection;
  preview: TowerArchetype | null;
  sellConfirm: boolean;
  onPreview: (a: TowerArchetype) => void;
  onBuild: (a: TowerArchetype) => void;
  onUpgrade: () => void;
  onSell: () => void;
  onRally: () => void;
}

const BTN = 60;
const RING = 80;
/** Horizontal margin keeps buttons clear of notches / rounded corners. */
const MARGIN_X = 52;
const MARGIN_Y = 10;

const BUILD_ANGLES = [-135, -45, 135, 45];

function polar(deg: number, r: number) {
  const a = (deg * Math.PI) / 180;
  return { x: Math.cos(a) * r, y: Math.sin(a) * r };
}

function statRows(def: TowerDef, s: TowerTierStats): [string, string][] {
  if (def.archetype === 'barracks' && s.garrison) {
    const g = s.garrison;
    return [
      ['Squad', `${g.count}×${g.hp}`],
      ['Melee', `${g.damage[0]}–${g.damage[1]}`],
      ['Armour', `${Math.round(g.armor * 100)}%`],
      ['Respawn', `${g.respawn}s`],
    ];
  }
  const rows: [string, string][] = [
    ['Damage', `${s.damage[0]}–${s.damage[1]}`],
    ['Rate', `${(1 / s.fireInterval).toFixed(s.fireInterval < 1 ? 1 : 2)}/s`],
    ['Range', `${s.range}`],
    ['Pierce', `${Math.round(s.armorPierce * 100)}%`],
  ];
  if (s.splash) rows.push(['Blast', `${s.splash}`]);
  return rows;
}

export function RadialMenu(p: Props) {
  const { layout, sim, selection } = p;
  if (selection.kind === 'none') return null;

  const world =
    selection.kind === 'pad' ? sim.stage.pads[selection.pad] : sim.towerById(selection.towerId)?.pos;
  if (!world) return null;
  const tower = selection.kind === 'tower' ? sim.towerById(selection.towerId) : undefined;

  const anchor = toScreen(layout, world);
  const ext = RING + BTN / 2 + 8;
  const cx = Math.min(Math.max(anchor.x, ext + MARGIN_X), layout.cssW - ext - MARGIN_X);
  const cy = Math.min(Math.max(anchor.y, ext + MARGIN_Y), layout.cssH - ext - MARGIN_Y - 14);

  const infoOnRight = cx < layout.cssW / 2;
  const infoStyle: CSSProperties = {
    top: Math.min(Math.max(cy - 80, 8), layout.cssH - 200),
    ...(infoOnRight ? { left: cx + ext + 8 } : { right: layout.cssW - (cx - ext - 8) }),
  };

  let info: { title: string; tier?: string; desc: string; rows: [string, string][]; next?: string } | null = null;

  const buttons: ReactElement[] = [];

  if (selection.kind === 'pad') {
    const defs = towersFor(sim.faction);
    defs.forEach((def, i) => {
      const cost = def.tiers[0].cost;
      const afford = p.gold >= cost;
      const isPreview = p.preview === def.archetype;
      const pos = polar(BUILD_ANGLES[i], RING);
      buttons.push(
        <button
          key={def.id}
          className={`radial-btn ${afford ? '' : 'is-disabled'} ${isPreview ? 'is-preview' : ''}`}
          style={{ left: cx + pos.x - BTN / 2, top: cy + pos.y - BTN / 2, width: BTN, height: BTN }}
          aria-label={`Build ${def.name} for ${cost} supplies`}
          onClick={(e) => {
            e.stopPropagation();
            if (isPreview && afford) p.onBuild(def.archetype);
            else p.onPreview(def.archetype);
          }}
        >
          <InkIcon name={isPreview && afford ? 'check' : (def.archetype as IconName)} size={34} />
          <span className={`cost-tag ${afford ? '' : 'is-short'}`}>{cost}</span>
        </button>,
      );
    });
    const def = p.preview ? defs.find((d) => d.archetype === p.preview) : undefined;
    if (def) {
      info = {
        title: def.name,
        tier: 'TIER I',
        desc: def.description,
        rows: statRows(def, def.tiers[0]),
        next: p.gold >= def.tiers[0].cost ? 'Tap again to deploy' : `Need ${def.tiers[0].cost - p.gold} more supplies`,
      };
    } else {
      info = { title: 'Tactical Pad', desc: 'Choose an emplacement. Tap once to inspect, again to deploy.', rows: [] };
    }
  } else if (tower) {
    const upCost = sim.upgradeCost(tower);
    const afford = upCost !== null && p.gold >= upCost;
    const up = polar(-90, RING);
    buttons.push(
      <button
        key="up"
        className={`radial-btn ${upCost === null ? 'is-locked' : afford ? '' : 'is-disabled'}`}
        style={{ left: cx + up.x - BTN / 2, top: cy + up.y - BTN / 2, width: BTN, height: BTN }}
        aria-label={upCost === null ? 'Tier 4 branches arrive in Phase 2' : `Upgrade for ${upCost}`}
        onClick={(e) => {
          e.stopPropagation();
          if (upCost !== null && afford) p.onUpgrade();
        }}
      >
        <InkIcon name={upCost === null ? 'lock' : 'upgrade'} size={32} />
        <span className={`cost-tag ${upCost === null || afford ? '' : 'is-short'}`}>{upCost === null ? 'T4' : upCost}</span>
      </button>,
    );
    const sellPos = polar(90, RING);
    buttons.push(
      <button
        key="sell"
        className={`radial-btn is-sell ${p.sellConfirm ? 'is-confirm' : ''}`}
        style={{ left: cx + sellPos.x - BTN / 2, top: cy + sellPos.y - BTN / 2, width: BTN, height: BTN }}
        aria-label={p.sellConfirm ? 'Confirm sell' : 'Sell'}
        onClick={(e) => {
          e.stopPropagation();
          p.onSell();
        }}
      >
        <InkIcon name={p.sellConfirm ? 'check' : 'sell'} size={30} />
        <span className="cost-tag is-refund">{p.sellConfirm ? 'SURE?' : `+${sim.sellValue(tower)}`}</span>
      </button>,
    );
    if (tower.def.archetype === 'barracks') {
      const rp = polar(180, RING);
      buttons.push(
        <button
          key="rally"
          className="radial-btn"
          style={{ left: cx + rp.x - BTN / 2, top: cy + rp.y - BTN / 2, width: BTN, height: BTN }}
          aria-label="Move rally point"
          onClick={(e) => {
            e.stopPropagation();
            p.onRally();
          }}
        >
          <InkIcon name="rally" size={32} />
          <span className="cost-tag is-label">RALLY</span>
        </button>,
      );
    }
    const s = tower.def.tiers[tower.tier];
    const next = upCost !== null ? tower.def.tiers[tower.tier + 1] : null;
    info = {
      title: tower.def.name,
      tier: `TIER ${['I', 'II', 'III'][tower.tier]}`,
      desc: tower.def.description,
      rows: statRows(tower.def, s),
      next: next
        ? `Next: ${statRows(tower.def, next).slice(0, 2).map(([k, v]) => `${k} ${v}`).join(' · ')}`
        : `Tier IV: ${tower.def.branches[0].name} / ${tower.def.branches[1].name} — Phase 2`,
    };
  }

  return (
    <div className="radial-layer" onPointerDown={(e) => e.stopPropagation()}>
      <svg className="radial-ring" style={{ left: cx - RING - 4, top: cy - RING - 4 }} width={RING * 2 + 8} height={RING * 2 + 8}>
        <circle cx={RING + 4} cy={RING + 4} r={RING} className="ring-ink" />
        <circle cx={RING + 4} cy={RING + 4} r={RING} className="ring-paper" />
      </svg>
      {(Math.abs(cx - anchor.x) > 2 || Math.abs(cy - anchor.y) > 2) && (
        <svg className="radial-tether" width={layout.cssW} height={layout.cssH}>
          <line x1={anchor.x} y1={anchor.y} x2={cx} y2={cy} />
        </svg>
      )}
      {buttons}
      {info && (
        <div className="dossier-tip" style={infoStyle}>
          <div className="tip-head">
            <span className="tip-title">{info.title}</span>
            {info.tier && <span className="tip-tier">{info.tier}</span>}
          </div>
          <p className="tip-desc">{info.desc}</p>
          {info.rows.length > 0 && (
            <dl className="tip-stats">
              {info.rows.map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
          )}
          {info.next && <p className="tip-next">{info.next}</p>}
        </div>
      )}
    </div>
  );
}
