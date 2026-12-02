// ─────────────────────────────────────────────────────────────────────────────
// Tactical Field Manual: a classified intelligence binder with two tabs.
//  • Unit Dossier — all 14 enemy classes (locked until encountered).
//  • Ordnance & Towers — Tier 1–3 progression, both Tier-4 branches, skills.
// Portraits are drawn live with the game's own procedural ink sprites.
// ─────────────────────────────────────────────────────────────────────────────
import { useEffect, useRef, useState } from 'react';
import { skillValue } from '../data/branches';
import { ENEMIES, ENEMY_ORDER, FACTIONS, PALETTE, towersFor } from '../data/factions';
import { drawArmor, drawHalftrack, drawInfantry, drawRecon, drawTank, drawTower } from '../renderer/sprites';
import type { EnemyArchetype, EnemyDef, FactionId, TowerDef, TowerState } from '../types/game';
import { InkIcon } from './InkIcon';

interface Props {
  /** Player faction (enemy dossier shows the opposing side). */
  faction: FactionId;
  seen: EnemyArchetype[];
  onClose: () => void;
  /** Allow switching campaigns (title screen). */
  allowSwitch?: boolean;
}

type Tab = 'units' | 'ordnance';

// ── Portrait canvases ───────────────────────────────────────────────────────

function usePortrait(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void, deps: unknown[]) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = w * dpr;
    c.height = h * dpr;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    draw(ctx);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return ref;
}

export function UnitPortrait({ def, faction, locked, size = 64 }: { def: EnemyDef; faction: FactionId; locked: boolean; size?: number }) {
  const ref = usePortrait(
    size,
    size,
    (ctx) => {
      const v = { faction, heading: 0, tread: 0, flash: false, seed: 7 };
      const cx = size / 2;
      const infantry = def.armorClass === 'infantry';
      const k = infantry ? size / 34 : size / (def.radius * 2.3 + 16);
      ctx.save();
      ctx.translate(cx, infantry ? size * 0.86 : size * 0.62);
      ctx.scale(k, k);
      if (infantry) {
        drawInfantry(ctx, 0, 0, { faction, role: def.archetype, facing: 1, anim: 0.6, moving: false, attacking: false, flash: false, scale: def.archetype === 'officer' ? 1.1 : 1 });
      } else if (def.archetype === 'halftrack') drawHalftrack(ctx, 0, 0, v);
      else if (def.archetype === 'recon') drawRecon(ctx, 0, 0, v);
      else if (def.archetype === 'tank') drawTank(ctx, 0, 0, v);
      else drawArmor(ctx, 0, 0, v, def.archetype as 'rocket' | 'heavy' | 'boss');
      ctx.restore();
      if (locked) {
        // Classified: ink silhouette.
        ctx.globalCompositeOperation = 'source-atop';
        ctx.fillStyle = PALETTE.ink;
        ctx.fillRect(0, 0, size, size);
        ctx.globalCompositeOperation = 'source-over';
      }
    },
    [def.archetype, faction, locked, size],
  );
  return <canvas ref={ref} style={{ width: size, height: size }} className="portrait" aria-hidden="true" />;
}

function fakeTower(def: TowerDef, tier: number, branch: number): TowerState {
  return {
    id: 7, defId: def.id, def, pad: 0, pos: { x: 0, y: 0 }, tier, branch, skills: [0, 0], cooldown: 0, aim: -0.5, recoil: 0,
    rally: { x: 0, y: 0 }, soldierIds: [], invested: 0, buildAnim: 0, fortified: 0, hp: 1, maxHp: 1, armor: 0, suppressed: 0,
    t4: { shots: 0, timerA: 0, timerB: 0, idle: 0, lastTarget: -1, streak: 0, scoot: 0, overdrive: 0, overdriveCd: 0, wireDown: 0 },
  };
}

function TowerPortrait({ def, tier, branch, size = 58 }: { def: TowerDef; tier: number; branch: number; size?: number }) {
  const ref = usePortrait(
    size,
    size,
    (ctx) => {
      ctx.save();
      ctx.translate(size / 2, size * 0.6);
      const k = size / 112;
      ctx.scale(k, k);
      drawTower(ctx, fakeTower(def, tier, branch), 0.5);
      ctx.restore();
    },
    [def.id, tier, branch, size],
  );
  return <canvas ref={ref} style={{ width: size, height: size }} className="portrait" aria-hidden="true" />;
}

// ── Unit dossier ────────────────────────────────────────────────────────────

function traitLines(def: EnemyDef): string[] {
  const t = def.traits;
  const out: string[] = [];
  if (def.heal) out.push(`Heals ${def.heal.amount} HP every ${def.heal.interval}s to nearby infantry`);
  if (t.slip) out.push('Slips past a lone blocker');
  if (t.grenade) out.push(`Grenades: ${t.grenade.damage} dmg vs squads`);
  if (t.deathBlast) out.push(`Explodes on death (${t.deathBlast.damage} dmg to own side)`);
  if (t.disarm) out.push('Disarms mines and wire');
  if (t.antiGarrison) out.push(`${t.antiGarrison}× damage vs garrison troops`);
  if (t.aura) out.push(`Command aura: +${Math.round(t.aura.speed * 100)}% speed, +${Math.round(t.aura.armor * 100)}% armour`);
  if (t.airborne) out.push('Parachutes in mid-map');
  if (!def.blockable) out.push('Cannot be blocked by infantry');
  if (t.deploy) out.push(`Deploys ${t.deploy.count} riflemen at 50% HP`);
  if (t.cannon) out.push(`Main gun: ${t.cannon.damage} dmg vs squads`);
  if (t.bombard) out.push(`Halts to fire ${t.bombard.rockets} rockets at blockers`);
  if (t.crush) out.push(`Crushes squads underfoot (${t.crush.damage} dmg)`);
  if (t.smoke) out.push('Pops smoke when wounded (halves damage)');
  if (t.escort) out.push(`Escorted by ${t.escort.count} assault troops`);
  return out;
}

function UnitDossier({ enemyFaction, seen }: { enemyFaction: FactionId; seen: EnemyArchetype[] }) {
  const [sel, setSel] = useState<EnemyArchetype>('rifleman');
  const def = ENEMIES[sel];
  const unlocked = seen.includes(sel);
  return (
    <div className="manual-split">
      <div className="manual-list">
        {ENEMY_ORDER.map((a, i) => {
          const d = ENEMIES[a];
          const ok = seen.includes(a);
          return (
            <button key={a} className={`unit-card ${sel === a ? 'is-sel' : ''} ${ok ? '' : 'is-locked'}`} onClick={() => setSel(a)}>
              <UnitPortrait def={d} faction={enemyFaction} locked={!ok} size={52} />
              <span className="unit-num">{String(i + 1).padStart(2, '0')}</span>
              <span className="unit-name">{ok ? d.names[enemyFaction] : 'CLASSIFIED'}</span>
            </button>
          );
        })}
      </div>
      <div className="manual-detail">
        <div className="detail-head">
          <UnitPortrait def={def} faction={enemyFaction} locked={!unlocked} size={96} />
          <div>
            <div className="detail-kicker">{unlocked ? def.armorClass.toUpperCase() : 'UNKNOWN'} · FILE {ENEMY_ORDER.indexOf(sel) + 1}/14</div>
            <h3>{unlocked ? def.names[enemyFaction] : 'CLASSIFIED'}</h3>
            {!unlocked && <div className="stamp stamp-crimson">REDACTED</div>}
          </div>
        </div>
        {unlocked ? (
          <>
            <dl className="tip-stats detail-stats">
              <div><dt>HP</dt><dd>{def.hp}</dd></div>
              <div><dt>Speed</dt><dd>{def.speed}</dd></div>
              <div><dt>Armour</dt><dd>{Math.round(def.armor * 100)}%</dd></div>
              <div><dt>Bounty</dt><dd>{def.bounty}g</dd></div>
              <div><dt>Lives</dt><dd>{def.livesCost}</dd></div>
              <div><dt>Blockable</dt><dd>{def.blockable ? 'Yes' : 'No'}</dd></div>
            </dl>
            <p className="detail-intel">{def.intel}</p>
            {traitLines(def).length > 0 && (
              <ul className="detail-traits">
                {traitLines(def).map((l) => (
                  <li key={l}>{l}</li>
                ))}
              </ul>
            )}
            <p className="detail-counter">
              <strong>COUNTER:</strong> {def.counter}
            </p>
          </>
        ) : (
          <p className="detail-intel">Intelligence will be declassified once this unit is encountered on the battlefield.</p>
        )}
      </div>
    </div>
  );
}

// ── Ordnance tree ───────────────────────────────────────────────────────────

type Node = { tower: number; tier: number; branch: number };

function OrdnanceTree({ faction }: { faction: FactionId }) {
  const defs = towersFor(faction);
  const [node, setNode] = useState<Node>({ tower: 0, tier: 0, branch: -1 });
  const def = defs[node.tower];
  const branch = node.branch >= 0 ? def.branches[node.branch] : null;
  const stats = branch ? branch.stats : def.tiers[node.tier];
  const isSel = (n: Node) => n.tower === node.tower && n.tier === node.tier && n.branch === node.branch;

  return (
    <div className="manual-split">
      <div className="manual-list ordnance-list">
        {defs.map((d, ti) => (
          <div key={d.id} className="tree-row">
            <div className="tree-title">{d.name}</div>
            <div className="tree-nodes">
              {[0, 1, 2].map((tier) => (
                <button key={tier} className={`tree-node ${isSel({ tower: ti, tier, branch: -1 }) ? 'is-sel' : ''}`} onClick={() => setNode({ tower: ti, tier, branch: -1 })}>
                  <TowerPortrait def={d} tier={tier} branch={-1} size={44} />
                  <span>{['I', 'II', 'III'][tier]}</span>
                </button>
              ))}
              <span className="tree-fork" aria-hidden="true">⟨</span>
              <div className="tree-branches">
                {[0, 1].map((b) => (
                  <button key={b} className={`tree-node is-t4 ${isSel({ tower: ti, tier: 2, branch: b }) ? 'is-sel' : ''}`} onClick={() => setNode({ tower: ti, tier: 2, branch: b })}>
                    <TowerPortrait def={d} tier={2} branch={b} size={44} />
                    <span>{d.branches[b].name}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        ))}
      </div>
      <div className="manual-detail">
        <div className="detail-head">
          <TowerPortrait def={def} tier={node.tier} branch={node.branch} size={96} />
          <div>
            <div className="detail-kicker">{branch ? `TIER IV · BRANCH ${node.branch === 0 ? 'A' : 'B'}` : `TIER ${['I', 'II', 'III'][node.tier]}`}</div>
            <h3>{branch ? branch.name : def.name}</h3>
            <div className="detail-cost">
              <InkIcon name="supplies" size={16} /> {branch ? branch.cost : def.tiers[node.tier].cost}
            </div>
          </div>
        </div>
        <p className="detail-intel">{branch ? branch.blurb : def.description}</p>
        <dl className="tip-stats detail-stats">
          {stats.garrison ? (
            <>
              <div><dt>Squad</dt><dd>{stats.garrison.count}×{stats.garrison.hp}</dd></div>
              <div><dt>Melee</dt><dd>{stats.garrison.damage.join('–')}</dd></div>
              <div><dt>Armour</dt><dd>{Math.round(stats.garrison.armor * 100)}%</dd></div>
              <div><dt>Respawn</dt><dd>{stats.garrison.respawn}s</dd></div>
            </>
          ) : (
            <>
              <div><dt>Damage</dt><dd>{stats.damage.join('–')}</dd></div>
              <div><dt>Rate</dt><dd>{(1 / stats.fireInterval).toFixed(1)}/s</dd></div>
              <div><dt>Range</dt><dd>{stats.range}</dd></div>
              <div><dt>Pierce</dt><dd>{Math.round(stats.armorPierce * 100)}%</dd></div>
              {stats.splash && <div><dt>Blast</dt><dd>{stats.splash}</dd></div>}
              {stats.salvo && <div><dt>Salvo</dt><dd>{stats.salvo}</dd></div>}
            </>
          )}
        </dl>
        {branch && (
          <div className="detail-skills">
            {branch.skills.map((sk, i) => (
              <div key={sk.id} className="skill-card">
                <div className="skill-head">
                  <span className="skill-badge">{i === 0 ? 'A' : 'B'}</span>
                  <strong>{sk.name}</strong>
                </div>
                <p>{sk.description}</p>
                <div className="skill-ranks">
                  {[1, 2, 3].map((r) => (
                    <span key={r}>
                      R{r}: {skillValue(sk, r)} <em>({sk.costs[r - 1]}g)</em>
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
        {!branch && node.tier === 2 && (
          <p className="detail-counter">
            Tier III unlocks a choice: <strong>A — {def.branches[0].name}</strong> or <strong>B — {def.branches[1].name}</strong>.
          </p>
        )}
      </div>
    </div>
  );
}

// ── Modal ───────────────────────────────────────────────────────────────────

export function FieldManualModal({ faction: initial, seen, onClose, allowSwitch }: Props) {
  const [tab, setTab] = useState<Tab>('units');
  const [faction, setFaction] = useState<FactionId>(initial);
  const enemyFaction = FACTIONS[faction].enemyOf;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="overlay manual-overlay" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="binder" role="dialog" aria-modal="true" aria-label="Tactical Field Manual">
        <div className="binder-rings" aria-hidden="true">
          {[0, 1, 2].map((i) => (
            <i key={i} />
          ))}
        </div>
        <header className="binder-head">
          <div>
            <div className="binder-kicker">{faction === 'allied' ? 'WAR DEPARTMENT · FM 7-10' : 'OKH · H.Dv. 130/2a'}</div>
            <h2>Tactical Field Manual</h2>
          </div>
          <div className="stamp stamp-crimson binder-stamp">{faction === 'allied' ? 'CLASSIFIED' : 'GEHEIME KOMMANDOSACHE'}</div>
          <button className="sys-btn binder-close" aria-label="Close field manual" onClick={onClose}>
            ✕
          </button>
        </header>
        <nav className="binder-tabs">
          <button className={tab === 'units' ? 'is-on' : ''} onClick={() => setTab('units')}>
            Unit Dossier
          </button>
          <button className={tab === 'ordnance' ? 'is-on' : ''} onClick={() => setTab('ordnance')}>
            Ordnance &amp; Towers
          </button>
          {allowSwitch && (
            <button className="binder-switch" onClick={() => setFaction(faction === 'allied' ? 'axis' : 'allied')}>
              {faction === 'allied' ? 'Campaign I · The Push' : 'Campaign II · The Wall'} ⇄
            </button>
          )}
        </nav>
        <div className="binder-body">
          {tab === 'units' ? <UnitDossier enemyFaction={enemyFaction} seen={seen} /> : <OrdnanceTree faction={faction} />}
        </div>
      </div>
    </div>
  );
}
