// ─────────────────────────────────────────────────────────────────────────────
// localStorage persistence: settings, war-room campaign progress (stages,
// stars, Heroic/Iron clears, star-tree allocations) and the latest
// between-wave battle checkpoint. All access is defensive (private mode,
// quota errors and corrupt JSON never crash the game).
// ─────────────────────────────────────────────────────────────────────────────
import { UPGRADE_TREES, branchById } from '../data/campaign';
import { ENEMY_ORDER, PREUNLOCKED } from '../data/factions';
import { HEROES, clampHeroXp, heroesFor } from '../data/heroes';
import type {
  BattleCheckpoint,
  CampaignProgress,
  ChallengeMode,
  EnemyArchetype,
  FactionId,
  HeroId,
  HeroLineup,
  SaveData,
  StageProgress,
} from '../types/game';

const KEY = 'no-mans-line/save/v1';

const freshCampaign = (): CampaignProgress => ({ stages: {}, upgrades: {} });

const freshLineup = (faction: FactionId): HeroLineup => ({
  selected: heroesFor(faction)[0].id,
  xp: {},
});

const fresh = (): SaveData => ({
  version: 1,
  settings: { muted: false, boil: true },
  progress: {
    allied: { stage1Cleared: false, bestStars: 0 },
    axis: { stage1Cleared: false, bestStars: 0 },
  },
  campaign: { allied: freshCampaign(), axis: freshCampaign() },
  heroes: { allied: freshLineup('allied'), axis: freshLineup('axis') },
  checkpoint: null,
  seen: [...PREUNLOCKED],
});

let cache: SaveData | null = null;

export function loadSave(): SaveData {
  if (cache) return cache;
  let data = fresh();
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<SaveData>;
      if (parsed && parsed.version === 1) {
        data = {
          ...data,
          ...parsed,
          settings: { ...data.settings, ...parsed.settings },
          progress: { ...data.progress, ...parsed.progress },
          campaign: {
            allied: mergeCampaign(parsed.campaign?.allied),
            axis: mergeCampaign(parsed.campaign?.axis),
          },
          heroes: {
            allied: mergeLineup(parsed.heroes?.allied, 'allied'),
            axis: mergeLineup(parsed.heroes?.axis, 'axis'),
          },
          checkpoint: isCheckpoint(parsed.checkpoint) ? parsed.checkpoint : null,
          seen: mergeSeen(parsed.seen),
        };
      }
    }
  } catch {
    /* corrupt or unavailable storage — start fresh */
  }
  cache = data;
  return data;
}

export function writeSave(data: SaveData): void {
  cache = data;
  try {
    localStorage.setItem(KEY, JSON.stringify(data));
  } catch {
    /* storage full or blocked — keep in-memory copy */
  }
}

export function updateSave(mutate: (d: SaveData) => void): SaveData {
  const d = structuredClone(loadSave());
  mutate(d);
  writeSave(d);
  return d;
}

function mergeSeen(v: unknown): EnemyArchetype[] {
  const set = new Set<EnemyArchetype>(PREUNLOCKED);
  if (Array.isArray(v)) for (const a of v) if ((ENEMY_ORDER as string[]).includes(a)) set.add(a as EnemyArchetype);
  return ENEMY_ORDER.filter((a) => set.has(a));
}

function mergeCampaign(v: unknown): CampaignProgress {
  const out = freshCampaign();
  if (!v || typeof v !== 'object') return out;
  const c = v as Partial<CampaignProgress>;
  if (c.stages && typeof c.stages === 'object') {
    for (const [id, raw] of Object.entries(c.stages)) {
      if (!raw || typeof raw !== 'object') continue;
      const s = raw as Partial<StageProgress>;
      out.stages[id] = {
        cleared: !!s.cleared,
        bestStars: clampStars(s.bestStars),
        heroic: !!s.heroic,
        iron: !!s.iron,
      };
    }
  }
  if (c.upgrades && typeof c.upgrades === 'object') {
    for (const [id, raw] of Object.entries(c.upgrades)) {
      const n = Math.floor(Number(raw));
      if (Number.isFinite(n) && n > 0) out.upgrades[id] = Math.min(5, n);
    }
  }
  return out;
}

function mergeLineup(v: unknown, faction: FactionId): HeroLineup {
  const out = freshLineup(faction);
  if (!v || typeof v !== 'object') return out;
  const raw = v as Partial<HeroLineup>;
  if (typeof raw.selected === 'string') {
    const def = HEROES[raw.selected as HeroId];
    if (def && def.faction === faction) out.selected = def.id;
  }
  if (raw.xp && typeof raw.xp === 'object') {
    for (const [id, value] of Object.entries(raw.xp)) {
      const def = HEROES[id as HeroId];
      if (!def || def.faction !== faction) continue;
      out.xp[id] = clampHeroXp(Number(value));
    }
  }
  return out;
}

const clampStars = (v: unknown): number => {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) ? Math.max(0, Math.min(3, n)) : 0;
};

/** Record newly encountered enemy classes (Field Manual unlocks). Returns true if anything changed. */
export function markSeen(list: EnemyArchetype[]): boolean {
  const cur = loadSave().seen;
  const fresh = list.filter((a) => !cur.includes(a));
  if (!fresh.length) return false;
  updateSave((d) => {
    d.seen = mergeSeen([...d.seen, ...fresh]);
  });
  return true;
}

export function saveCheckpoint(cp: BattleCheckpoint | null): void {
  updateSave((d) => {
    d.checkpoint = cp;
  });
}

// ── War Room campaign progress ──────────────────────────────────────────────

const EMPTY_STAGE: StageProgress = { cleared: false, bestStars: 0, heroic: false, iron: false };

export function stageRecord(faction: FactionId, stageId: string): StageProgress {
  return { ...EMPTY_STAGE, ...loadSave().campaign[faction].stages[stageId] };
}

/** Persist a cleared mission: best stars, challenge completions, legacy fields. */
export function recordStageClear(
  faction: FactionId,
  stageId: string,
  stars: number,
  challenge: ChallengeMode | null,
): void {
  const s = clampStars(stars);
  updateSave((d) => {
    const prog = d.campaign[faction];
    const rec = { ...EMPTY_STAGE, ...prog.stages[stageId] };
    rec.cleared = true;
    rec.bestStars = Math.max(rec.bestStars, s);
    if (challenge === 'heroic' && s > 0) rec.heroic = true;
    if (challenge === 'iron' && s > 0) rec.iron = true;
    prog.stages[stageId] = rec;
    const legacy = d.progress[faction];
    if (stageId === 'push-1' || stageId === 'wall-1') legacy.stage1Cleared = true;
    legacy.bestStars = Math.max(legacy.bestStars, s);
  });
}

/** Stars earned across the campaign, stars already committed to the trees, and the balance. */
export function starBudget(faction: FactionId): { earned: number; spent: number; available: number } {
  const prog = loadSave().campaign[faction];
  const earned = Object.values(prog.stages).reduce((a, s) => a + s.bestStars, 0);
  let spent = 0;
  for (const b of UPGRADE_TREES[faction]) {
    const n = prog.upgrades[b.id] ?? 0;
    for (let i = 0; i < Math.min(n, b.tiers.length); i++) spent += b.tiers[i].cost;
  }
  return { earned, spent, available: Math.max(0, earned - spent) };
}

// ── Hero meta-progress ──────────────────────────────────────────────────────

export function heroLineup(faction: FactionId): HeroLineup {
  return loadSave().heroes[faction];
}

export function heroXp(faction: FactionId, id: HeroId): number {
  return loadSave().heroes[faction].xp[id] ?? 0;
}

export function selectedHero(faction: FactionId): HeroId {
  return loadSave().heroes[faction].selected;
}

export function selectHero(faction: FactionId, id: HeroId): void {
  const def = HEROES[id];
  if (!def || def.faction !== faction) return;
  updateSave((d) => {
    d.heroes[faction].selected = id;
  });
}

/** Bank combat XP for a hero, clamped to the Lv. 10 cap. */
export function awardHeroXp(faction: FactionId, id: HeroId, amount: number): void {
  const def = HEROES[id];
  if (!def || def.faction !== faction || !Number.isFinite(amount) || amount <= 0) return;
  updateSave((d) => {
    const cur = d.heroes[faction].xp[id] ?? 0;
    d.heroes[faction].xp[id] = clampHeroXp(cur + amount);
  });
}

/** Tiers purchased in one branch (0..5). */
export const branchTiers = (faction: FactionId, branchId: string): number =>
  loadSave().campaign[faction].upgrades[branchId] ?? 0;

/** Buy the next tier of a branch. Returns false if locked or unaffordable. */
export function buyUpgrade(faction: FactionId, branchId: string): boolean {
  const branch = branchById(faction, branchId);
  if (!branch) return false;
  const owned = branchTiers(faction, branchId);
  if (owned >= branch.tiers.length) return false;
  if (starBudget(faction).available < branch.tiers[owned].cost) return false;
  updateSave((d) => {
    d.campaign[faction].upgrades[branchId] = owned + 1;
  });
  return true;
}

/** Free, instant, total refund of every branch in one campaign. */
export function resetUpgrades(faction: FactionId): void {
  updateSave((d) => {
    d.campaign[faction].upgrades = {};
  });
}

/** Supplies the star tree stocks into every launch (10 per committed star). */
export const supplyBonus = (faction: FactionId): number => starBudget(faction).spent * 10;

function isCheckpoint(v: unknown): v is BattleCheckpoint {
  if (!v || typeof v !== 'object') return false;
  const c = v as BattleCheckpoint;
  return (
    (c.faction === 'allied' || c.faction === 'axis') &&
    typeof c.stageId === 'string' &&
    typeof c.nextWave === 'number' &&
    typeof c.gold === 'number' &&
    typeof c.lives === 'number' &&
    Array.isArray(c.towers)
  );
}
