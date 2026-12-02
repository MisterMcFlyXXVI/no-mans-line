// ─────────────────────────────────────────────────────────────────────────────
// Radial thumb menu: build ring on empty pads, command ring on built towers.
// Buttons are ≥ 58 px and the whole ring is clamped inside the viewport.
// ─────────────────────────────────────────────────────────────────────────────
import type { CSSProperties, ReactElement } from 'react';
import { towersFor } from '../data/factions';
import { skillValue } from '../data/branches';
import { type Simulation, towerStats } from '../engine/Simulation';
import { type Layout, toScreen } from '../renderer/GraphicNovelRenderer';
import type { TowerArchetype, TowerDef, TowerTierStats } from '../types/game';
import { InkIcon, type IconName } from './InkIcon';

export type Selection = { kind: 'none' } | { kind: 'pad'; pad: number } | { kind: 'tower'; towerId: number };

interface Props {
  layout: Layout;
  sim: Simulation;
  gold: number;
  /** Iron Mode: tower archetypes the sector will not release. */
  banned?: TowerArchetype[];
  selection: Selection;
  preview: TowerArchetype | null;
  sellConfirm: boolean;
  onPreview: (a: TowerArchetype) => void;
  onBuild: (a: TowerArchetype) => void;
  onUpgrade: () => void;
  onSell: () => void;
  onRally: () => void;
  /** Two-tap preview key for branch/skill buttons ('b0','b1','s0','s1'). */
  pick: string | null;
  onPick: (key: string | null) => void;
  onBranch: (idx: 0 | 1) => void;
  onSkill: (idx: 0 | 1) => void;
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

  let info: { title: string; tier?: string; desc: string; rows: [string, string][]; next?: string; skills?: string[] } | null = null;

  const buttons: ReactElement[] = [];

  if (selection.kind === 'pad') {
    const defs = towersFor(sim.faction);
    defs.forEach((def, i) => {
      const cost = def.tiers[0].cost;
      const banned = !!p.banned?.includes(def.archetype);
      const afford = p.gold >= cost && !banned;
      const isPreview = p.preview === def.archetype;
      const pos = polar(BUILD_ANGLES[i], RING);
      buttons.push(
        <button
          key={def.id}
          className={`radial-btn ${afford ? '' : 'is-disabled'} ${isPreview ? 'is-preview' : ''}`}
          style={{ left: cx + pos.x - BTN / 2, top: cy + pos.y - BTN / 2, width: BTN, height: BTN }}
          aria-label={banned ? `${def.name} is not released under Iron orders` : `Build ${def.name} for ${cost} supplies`}
          onClick={(e) => {
            e.stopPropagation();
            if (banned) return;
            if (isPreview && afford) p.onBuild(def.archetype);
            else p.onPreview(def.archetype);
          }}
        >
          <InkIcon name={banned ? 'lock' : isPreview && afford ? 'check' : (def.archetype as IconName)} size={34} />
          <span className={`cost-tag ${afford ? '' : 'is-short'}`}>{banned ? 'LOCK' : cost}</span>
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
        next: p.banned?.includes(def.archetype)
          ? 'Not released under Iron orders'
          : p.gold >= def.tiers[0].cost
            ? 'Tap again to deploy'
            : `Need ${def.tiers[0].cost - p.gold} more supplies`,
      };
    } else {
      info = { title: 'Tactical Pad', desc: 'Choose an emplacement. Tap once to inspect, again to deploy.', rows: [] };
    }
  } else if (tower) {
    const place = (deg: number) => {
      const q = polar(deg, RING);
      return { left: cx + q.x - BTN / 2, top: cy + q.y - BTN / 2, width: BTN, height: BTN };
    };
    const upCost = sim.upgradeCost(tower);
    const s = towerStats(tower);
    const tierLabel = tower.branch >= 0 ? 'TIER IV' : `TIER ${['I', 'II', 'III'][tower.tier]}`;
    info = { title: tower.branch >= 0 ? tower.def.branches[tower.branch].name : tower.def.name, tier: tierLabel, desc: tower.def.description, rows: statRows(tower.def, s) };

    if (upCost !== null) {
      const afford = p.gold >= upCost;
      const next = tower.def.tiers[tower.tier + 1];
      buttons.push(
        <button
          key="up"
          className={`radial-btn ${afford ? '' : 'is-disabled'}`}
          style={place(-90)}
          aria-label={`Upgrade for ${upCost}`}
          onClick={(e) => {
            e.stopPropagation();
            if (afford) p.onUpgrade();
          }}
        >
          <InkIcon name="upgrade" size={32} />
          <span className={`cost-tag ${afford ? '' : 'is-short'}`}>{upCost}</span>
        </button>,
      );
      info.next = `Next: ${statRows(tower.def, next).slice(0, 2).map(([k, v]) => `${k} ${v}`).join(' · ')}`;
    } else if (sim.canChooseBranch(tower)) {
      // Tier-4 branch choice.
      ([0, 1] as const).forEach((i) => {
        const b = tower.def.branches[i];
        const afford = p.gold >= b.cost;
        const key = `b${i}`;
        const picked = p.pick === key;
        buttons.push(
          <button
            key={key}
            className={`radial-btn is-branch ${afford ? '' : 'is-disabled'} ${picked ? 'is-preview' : ''}`}
            style={place(i === 0 ? -128 : -52)}
            aria-label={`Specialise: ${b.name} for ${b.cost}`}
            onClick={(e) => {
              e.stopPropagation();
              if (picked && afford) p.onBranch(i);
              else p.onPick(key);
            }}
          >
            <InkIcon name={picked && afford ? 'check' : (tower.def.archetype as IconName)} size={30} />
            <span className="branch-letter">{i === 0 ? 'A' : 'B'}</span>
            <span className={`cost-tag ${afford ? '' : 'is-short'}`}>{b.cost}</span>
          </button>,
        );
      });
      const pickedIdx = p.pick === 'b0' ? 0 : p.pick === 'b1' ? 1 : null;
      if (pickedIdx !== null) {
        const b = tower.def.branches[pickedIdx];
        info = {
          title: b.name,
          tier: 'TIER IV',
          desc: b.blurb,
          rows: statRows(tower.def, b.stats),
          skills: b.skills.map((k) => `${k.name}: ${k.description}`),
          next: p.gold >= b.cost ? 'Tap again to specialise' : `Need ${b.cost - p.gold} more supplies`,
        };
      } else {
        info.next = `Choose a specialisation: A — ${tower.def.branches[0].name} · B — ${tower.def.branches[1].name}`;
      }
    } else if (tower.branch >= 0) {
      // Tier-4 skills.
      const br = tower.def.branches[tower.branch];
      ([0, 1] as const).forEach((i) => {
        const sk = br.skills[i];
        const rank = tower.skills[i];
        const cost = sim.skillCost(tower, i);
        const afford = cost !== null && p.gold >= cost;
        const key = `s${i}`;
        const picked = p.pick === key;
        buttons.push(
          <button
            key={key}
            className={`radial-btn is-skill ${cost === null ? 'is-maxed' : afford ? '' : 'is-disabled'} ${picked ? 'is-preview' : ''}`}
            style={place(i === 0 ? -128 : -52)}
            aria-label={`${sk.name} rank ${rank}${cost !== null ? `, next ${cost}` : ' (max)'}`}
            onClick={(e) => {
              e.stopPropagation();
              if (picked && afford) p.onSkill(i);
              else p.onPick(key);
            }}
          >
            <span className="skill-letter">{i === 0 ? 'A' : 'B'}</span>
            <span className="rank-pips">
              {[0, 1, 2].map((k) => (
                <i key={k} className={k < rank ? 'on' : ''} />
              ))}
            </span>
            <span className={`cost-tag ${cost === null || afford ? '' : 'is-short'}`}>{cost === null ? 'MAX' : cost}</span>
          </button>,
        );
      });
      const si = p.pick === 's0' ? 0 : p.pick === 's1' ? 1 : null;
      if (si !== null) {
        const sk = br.skills[si];
        const rank = tower.skills[si];
        const cost = sim.skillCost(tower, si);
        info = {
          title: sk.name,
          tier: `RANK ${rank}/3`,
          desc: sk.description,
          rows: [
            ['Now', rank > 0 ? skillValue(sk, rank) : '—'],
            ['Next', rank < 3 ? skillValue(sk, rank + 1) : 'MAX'],
          ],
          next: cost === null ? 'Fully trained' : p.gold >= cost ? 'Tap again to train' : `Need ${cost - p.gold} more supplies`,
        };
      } else {
        info.desc = br.blurb;
        info.skills = br.skills.map((k, i) => `${i === 0 ? 'A' : 'B'} ${k.name} ${'●'.repeat(tower.skills[i])}${'○'.repeat(3 - tower.skills[i])}`);
      }
    }

    const sellPos = place(90);
    buttons.push(
      <button
        key="sell"
        className={`radial-btn is-sell ${p.sellConfirm ? 'is-confirm' : ''}`}
        style={sellPos}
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
      buttons.push(
        <button
          key="rally"
          className="radial-btn"
          style={place(180)}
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
          {info.skills && (
            <ul className="tip-skills">
              {info.skills.map((k) => (
                <li key={k}>{k}</li>
              ))}
            </ul>
          )}
          {info.next && <p className="tip-next">{info.next}</p>}
        </div>
      )}
    </div>
  );
}
