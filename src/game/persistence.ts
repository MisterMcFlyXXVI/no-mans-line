// ─────────────────────────────────────────────────────────────────────────────
// localStorage persistence: settings, campaign progress and the latest
// between-wave battle checkpoint. All access is defensive (private mode,
// quota errors and corrupt JSON never crash the game).
// ─────────────────────────────────────────────────────────────────────────────
import { ENEMY_ORDER, PREUNLOCKED } from '../data/factions';
import type { BattleCheckpoint, EnemyArchetype, SaveData } from '../types/game';

const KEY = 'no-mans-line/save/v1';

const fresh = (): SaveData => ({
  version: 1,
  settings: { muted: false, boil: true },
  progress: {
    allied: { stage1Cleared: false, bestStars: 0 },
    axis: { stage1Cleared: false, bestStars: 0 },
  },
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
