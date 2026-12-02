// ─────────────────────────────────────────────────────────────────────────────
// Hero Roster: the War Room's command roster. Pick the active hero, inspect
// their persistent meta-level, manual ability and three passive/auto skills.
// Heroes unlock with campaign progress at stages 1 / 6 / 11 / 16.
// ─────────────────────────────────────────────────────────────────────────────
import { campaignStages, stageUnlocked } from '../data/campaign';
import { FACTIONS } from '../data/factions';
import { HERO_MAX_LEVEL, HERO_XP_STEPS, heroRanks, heroesFor, levelFromXp, levelProgress } from '../data/heroes';
import { heroLineup, selectHero } from '../game/persistence';
import type { FactionId, SaveData } from '../types/game';
import { HeroPortrait } from './HeroPortrait';
import { InkIcon } from './InkIcon';

interface Props {
  faction: FactionId;
  save: SaveData;
  onSaveChange: () => void;
  onClose: () => void;
}

const ROMAN = ['—', 'I', 'II', 'III'];

export function HeroRosterModal({ faction, save, onSaveChange, onClose }: Props) {
  const info = FACTIONS[faction];
  const stages = campaignStages(faction);
  const progress = save.campaign[faction];
  const lineup = save.heroes?.[faction] ?? heroLineup(faction);
  const roster = heroesFor(faction);
  // Stage 1 is always surveyed; later heroes need their unlock sector opened.
  const opened = stages.filter((s) => stageUnlocked(faction, s.id, progress)).length;
  const unlockedCount = roster.filter((h) => opened >= h.unlockStage).length;

  const pick = (id: (typeof roster)[number]['id']) => {
    selectHero(faction, id);
    onSaveChange();
  };

  return (
    <div className="doctrine hero-roster" role="dialog" aria-modal="true" aria-label="Hero Roster">
      <div className={`doctrine-card roster-card doc-${faction}`}>
        <header className="doctrine-head">
          <div>
            <div className="doctrine-kicker">
              {info.campaign} · {info.campaignTitle} · WAR ROOM
            </div>
            <h2>Hero Roster</h2>
          </div>
          <div className="doctrine-bank roster-bank">
            <span>
              <InkIcon name="hero" size={20} /> {unlockedCount} / {roster.length} <small>UNLOCKED</small>
            </span>
            <span className="doctrine-sub">XP PERSISTS · Lv. 1–{HERO_MAX_LEVEL}</span>
          </div>
          <div className="doctrine-head-actions">
            <button className="doctrine-close" onClick={onClose} aria-label="Close hero roster">
              ✕
            </button>
          </div>
        </header>

        <div className="roster-grid">
          {roster.map((def) => {
            const xp = lineup.xp[def.id] ?? 0;
            const level = levelFromXp(xp);
            const ranks = heroRanks(level);
            const active = lineup.selected === def.id;
            const unlocked = opened >= def.unlockStage;
            return (
              <article key={def.id} className={`roster-hero ${active ? 'is-active' : ''} ${unlocked ? '' : 'is-locked'}`} title={def.blurb}>
                <div className="roster-portrait">
                  <HeroPortrait id={def.id} level={level} width={92} height={96} />
                  {!unlocked && (
                    <span className="roster-lock">
                      <InkIcon name="lock" size={14} /> SECTOR {def.unlockStage}
                    </span>
                  )}
                  {active && <span className="roster-active">ACTIVE</span>}
                </div>

                <div className="roster-body">
                  <div className="roster-name">
                    <h3>{def.name}</h3>
                    <span>Lv.{level}</span>
                  </div>
                  <div className="roster-role">
                    {def.rank} · {def.role}
                  </div>
                  <div className={`roster-xp ${level >= HERO_MAX_LEVEL ? 'is-max' : ''}`}>
                    <i style={{ width: `${levelProgress(xp) * 100}%` }} />
                  </div>
                  <div className="roster-xp-label">
                    {level >= HERO_MAX_LEVEL ? 'MAX LEVEL' : `${xp} / ${HERO_XP_STEPS[level]} XP`}
                  </div>

                  <div className="roster-ability">
                    <div>
                      <b>{def.ability.name}</b>
                      <span>
                        R{ranks.abilityRank} · {def.ability.cooldown}s
                      </span>
                    </div>
                    <p>{def.ability.description}</p>
                  </div>

                  <ul className="roster-skills">
                    {def.skills.map((skill, i) => (
                      <li key={skill.id} className={ranks.ranks[i] > 0 ? 'is-on' : ''}>
                        <div>
                          <b>{skill.name}</b>
                          <span className={`roster-rank r${ranks.ranks[i]}`}>{ROMAN[ranks.ranks[i]]}</span>
                        </div>
                        <p>{skill.description}</p>
                        <em>
                          {skill.kind.startsWith('auto') ? `AUTO · ${skill.auto}s` : 'PASSIVE'}
                          {skill.unit ? ` · ${skill.unit.toUpperCase()}` : ''}
                        </em>
                      </li>
                    ))}
                  </ul>

                  <button className="ink-btn roster-pick" disabled={!unlocked || active} onClick={() => pick(def.id)}>
                    {active ? 'ACTIVE HERO' : unlocked ? 'Set Active' : `Unlocks at Sector ${def.unlockStage}`}
                  </button>
                </div>
              </article>
            );
          })}
        </div>

        <footer className="doctrine-foot">
          Tap the hero on the battlefield to select, then tap the ground to move. The portrait in the bottom-left fires the manual ability. Killed heroes medevac for 20 seconds.
        </footer>
      </div>
    </div>
  );
}
