// ─────────────────────────────────────────────────────────────────────────────
// Star Doctrine: six upgrade branches × five tiers for the active campaign.
// Stars are a shared currency; Reset Stars refunds every allocation for free.
// ─────────────────────────────────────────────────────────────────────────────
import { useState } from 'react';
import { UPGRADE_TREES } from '../data/campaign';
import { FACTIONS } from '../data/factions';
import { branchTiers, buyUpgrade, resetUpgrades, starBudget } from '../game/persistence';
import type { FactionId, SaveData } from '../types/game';
import { InkIcon, type IconName } from './InkIcon';

interface Props {
  faction: FactionId;
  save: SaveData;
  onSaveChange: () => void;
  onClose: () => void;
}

const ROMAN = ['I', 'II', 'III', 'IV', 'V'];

export function UpgradeTreeModal({ faction, save, onSaveChange, onClose }: Props) {
  const [tick, setTick] = useState(0);
  const branches = UPGRADE_TREES[faction];
  const budget = starBudget(faction);
  const info = FACTIONS[faction];

  // `save` is read so React re-renders when the App refreshes its copy.
  void save;
  void tick;

  const refresh = () => {
    onSaveChange();
    setTick((t) => t + 1);
  };

  const buy = (branchId: string) => {
    if (buyUpgrade(faction, branchId)) refresh();
  };

  const reset = () => {
    resetUpgrades(faction);
    refresh();
  };

  return (
    <div className="doctrine" role="dialog" aria-modal="true" aria-label="Star Doctrine">
      <div className={`doctrine-card doc-${faction}`}>
        <header className="doctrine-head">
          <div>
            <div className="doctrine-kicker">
              {info.campaign} · {info.campaignTitle}
            </div>
            <h2>Star Doctrine</h2>
          </div>
          <div className="doctrine-bank">
            <span>
              <InkIcon name="star" size={20} /> {budget.available} <small>READY</small>
            </span>
            <span className="doctrine-sub">
              {budget.earned} EARNED · {budget.spent} COMMITTED
            </span>
          </div>
          <div className="doctrine-head-actions">
            <button className="ink-btn doctrine-reset" onClick={reset} disabled={budget.spent === 0}>
              Reset Stars
            </button>
            <button className="doctrine-close" onClick={onClose} aria-label="Close star doctrine">
              ✕
            </button>
          </div>
        </header>

        <div className="doctrine-trees">
          {branches.map((branch) => {
            const owned = branchTiers(faction, branch.id);
            const next = branch.tiers[owned];
            const affordable = !!next && budget.available >= next.cost;
            return (
              <section className={`doctrine-branch ${owned === branch.tiers.length ? 'is-maxed' : ''}`} key={branch.id}>
                <div className="branch-head">
                  <span className="branch-icon">
                    <InkIcon name={branch.icon as IconName} size={26} />
                  </span>
                  <h3>{branch.name}</h3>
                  <p>{branch.blurb}</p>
                  <div className="branch-count">
                    {owned} / {branch.tiers.length}
                  </div>
                </div>
                <div className="branch-tiers">
                  {branch.tiers.map((tier, i) => {
                    const isOwned = i < owned;
                    const isNext = i === owned;
                    const state = isOwned ? 'is-owned' : isNext ? (affordable ? 'is-next' : 'is-next is-short') : 'is-locked';
                    return (
                      <button
                        key={tier.name}
                        className={`tier-node ${state}`}
                        disabled={!isNext || !affordable}
                        onClick={() => buy(branch.id)}
                        aria-label={`${tier.name}, ${tier.effect} Cost ${tier.cost} stars${isOwned ? ', purchased' : ''}`}
                      >
                        <span className="tier-rank">{isOwned ? '✓' : ROMAN[i]}</span>
                        <span className="tier-body">
                          <b>{tier.name}</b>
                          <i>{tier.effect}</i>
                        </span>
                        <span className="tier-cost">{isOwned ? 'OWNED' : `${tier.cost}★`}</span>
                      </button>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>

        <footer className="doctrine-foot">
          <span>Free reset, any time — stars return to the bank.</span>
          <span>Every committed star stocks +10 supplies at deployment.</span>
        </footer>
      </div>
    </div>
  );
}
