// ─────────────────────────────────────────────────────────────────────────────
// Battlefield Heroes: eight single-unit command figures, four per campaign.
// Each hero carries one manual active ability plus three passive / auto-cast
// skills. Levels 1–10 are meta-progress: combat XP persists between battles.
// ─────────────────────────────────────────────────────────────────────────────
import type { FactionId, HeroAbilityKind, HeroDef, HeroId, HeroSkillKind, HeroState } from '../types/game';

export const HERO_MAX_LEVEL = 10;

/** Cumulative combat XP required to reach each level (index 0 = Lv. 1). */
export const HERO_XP_STEPS: readonly number[] = [0, 90, 220, 400, 640, 940, 1300, 1720, 2200, 2760];

/** Every playable hero, in roster order. */
export const HEROES: Record<HeroId, HeroDef> = {
  // ── Allied ────────────────────────────────────────────────────────────────
  miller: {
    id: 'miller',
    faction: 'allied',
    name: 'Capt. Miller',
    rank: 'Airborne Ranger',
    role: 'Balanced line-breaker',
    blurb: '101st Airborne. Carries the squad when the road turns to mud.',
    unlockStage: 1,
    chassis: 'foot',
    hp: 240,
    speed: 94,
    armor: 0.16,
    damage: [13, 19],
    range: 122,
    attackInterval: 0.62,
    damageType: 'bullet',
    ability: {
      id: 'danger-close',
      name: 'Danger Close Grenade Volley',
      short: 'GRENADE',
      description: 'Lobs a three-round grenade volley onto a target area. Hits infantry hard and shrugs off half of armour.',
      kind: 'grenade',
      cooldown: 12,
      radius: 62,
      damage: [48, 66],
      pierce: 0.45,
      strikes: 3,
    },
    skills: [
      {
        id: 'squad-leader',
        name: 'Squad Leader',
        description: 'Miller sets the pace: nearby riflemen move and fire faster.',
        kind: 'squadHaste',
        values: [0.12, 0.18, 0.24],
        radius: 145,
        auto: 0,
        unit: 'speed',
      },
      {
        id: 'hard-as-nails',
        name: 'Hard as Nails',
        description: 'Miller personally shrugs off incoming fire.',
        kind: 'selfArmor',
        values: [0.08, 0.14, 0.2],
        radius: 0,
        auto: 0,
        unit: 'armour',
      },
      {
        id: 'bandolier',
        name: 'Bandolier',
        description: 'Auto-throws a spare grenade at the nearest pocket of resistance.',
        kind: 'autoGrenade',
        values: [26, 40, 56],
        radius: 48,
        auto: 8.5,
        unit: 'damage',
      },
    ],
  },
  kowalski: {
    id: 'kowalski',
    faction: 'allied',
    name: 'Sgt. “Iron” Kowalski',
    rank: 'Sherman Ace',
    role: 'Armoured spearhead',
    blurb: 'A command Sherman with a crew that has survived every road in Normandy.',
    unlockStage: 6,
    chassis: 'sherman',
    hp: 560,
    speed: 58,
    armor: 0.55,
    damage: [46, 62],
    range: 165,
    attackInterval: 2.3,
    damageType: 'ap',
    ability: {
      id: 'bunker-buster',
      name: '76mm HE Bunker Buster',
      short: '76MM HE',
      description: 'A heavy HE shell that pulverises fortifications and stuns them for 3 seconds.',
      kind: 'bunker',
      cooldown: 16,
      radius: 58,
      damage: [125, 170],
      pierce: 0.8,
      stun: 3,
    },
    skills: [
      {
        id: 'armored-crew',
        name: 'Armored Crew',
        description: 'Extra plate and spall liner keep the crew fighting.',
        kind: 'selfArmor',
        values: [0.06, 0.1, 0.14],
        radius: 0,
        auto: 0,
        unit: 'armour',
      },
      {
        id: 'ace-gunnery',
        name: 'Ace Gunnery',
        description: 'Rangefinder kills: every main-gun hit lands harder.',
        kind: 'selfDamage',
        values: [0.12, 0.2, 0.28],
        radius: 0,
        auto: 0,
        unit: 'damage',
      },
      {
        id: 'coax-mg',
        name: 'Coax MG',
        description: 'The bow gunner automatically rakes the nearest infantry.',
        kind: 'autoMg',
        values: [14, 22, 30],
        radius: 120,
        auto: 4.5,
        unit: 'damage',
      },
    ],
  },
  vance: {
    id: 'vance',
    faction: 'allied',
    name: 'Lt. Vance',
    rank: 'OSS Saboteur',
    role: 'Infiltrator / demolition',
    blurb: 'Silk-scarfed and silent. Leaves enemy armour burning behind the lines.',
    unlockStage: 11,
    chassis: 'foot',
    hp: 195,
    speed: 100,
    armor: 0.1,
    damage: [17, 24],
    range: 86,
    attackInterval: 0.48,
    damageType: 'bullet',
    camo: true,
    ability: {
      id: 'satchel',
      name: 'Satchel Charge Detonation',
      short: 'SATCHEL',
      description: 'Slaps a demolition charge onto a structure or tank. Devastating against armour and fortifications.',
      kind: 'satchel',
      cooldown: 14,
      radius: 52,
      damage: [150, 205],
      pierce: 0.9,
      stun: 2.5,
    },
    skills: [
      {
        id: 'ghost',
        name: 'Ghost',
        description: 'Years of tradecraft: a flat chance to slip any hit.',
        kind: 'selfEvasion',
        values: [0.14, 0.22, 0.3],
        radius: 0,
        auto: 0,
        unit: 'evasion',
      },
      {
        id: 'silent-kill',
        name: 'Silent Kill',
        description: 'Knife work and a suppressor make every shot count.',
        kind: 'selfDamage',
        values: [0.18, 0.3, 0.42],
        radius: 0,
        auto: 0,
        unit: 'damage',
      },
      {
        id: 'smoke-pouch',
        name: 'Smoke Pouch',
        description: 'Pops a smoke grenade over the squad when things get loud.',
        kind: 'autoSmoke',
        values: [0.15, 0.22, 0.3],
        radius: 110,
        auto: 12,
        unit: 'evasion',
      },
    ],
  },
  callahan: {
    id: 'callahan',
    faction: 'allied',
    name: 'Col. Callahan',
    rank: 'Forward Air Controller',
    role: 'Force multiplier',
    blurb: 'Talks to the sky. Every rifle on the line shoots straighter when he calls.',
    unlockStage: 16,
    chassis: 'foot',
    hp: 210,
    speed: 90,
    armor: 0.12,
    damage: [10, 15],
    range: 132,
    attackInterval: 0.95,
    damageType: 'bullet',
    ability: {
      id: 'carpet',
      name: 'B-25 Carpet Bombing Run',
      short: 'CARPET',
      description: 'Calls a bomber line across the target: five bombs, one after another.',
      kind: 'carpet',
      cooldown: 22,
      radius: 54,
      damage: [58, 82],
      pierce: 0.5,
      strikes: 5,
    },
    skills: [
      {
        id: 'radio-net',
        name: 'Radio Net',
        description: 'Forward observers call the range: nearby riflemen engage further out.',
        kind: 'squadRange',
        values: [0.06, 0.1, 0.14],
        radius: 180,
        auto: 0,
        unit: 'range',
      },
      {
        id: 'air-superiority',
        name: 'Air Superiority',
        description: 'Air cover keeps nearby riflemen moving and shooting faster.',
        kind: 'squadHaste',
        values: [0.08, 0.14, 0.2],
        radius: 150,
        auto: 0,
        unit: 'haste',
      },
      {
        id: 'strafing-run',
        name: 'Strafing Run',
        description: 'Calls a pair of fighters for an automatic gun run on the nearest cluster.',
        kind: 'autoStrafing',
        values: [30, 45, 60],
        radius: 52,
        auto: 14,
        unit: 'damage',
      },
    ],
  },

  // ── Axis ──────────────────────────────────────────────────────────────────
  richter: {
    id: 'richter',
    faction: 'axis',
    name: 'Hauptmann Richter',
    rank: 'Wehrmacht Officer',
    role: 'Garrison anchor',
    blurb: 'Iron Cross, iron voice. The line holds where Richter stands.',
    unlockStage: 1,
    chassis: 'foot',
    hp: 265,
    speed: 88,
    armor: 0.2,
    damage: [12, 18],
    range: 96,
    attackInterval: 0.66,
    damageType: 'bullet',
    ability: {
      id: 'iron-cross-rally',
      name: 'Iron Cross Rally',
      short: 'RALLY',
      description: 'A barked order heals and braces every garrison blocker nearby.',
      kind: 'rally',
      cooldown: 18,
      radius: 145,
      damage: [65, 95],
      pierce: 0,
    },
    skills: [
      {
        id: 'defensive-doctrine',
        name: 'Defensive Doctrine',
        description: 'Nearby riflemen fight from cover: +armour in the command radius.',
        kind: 'squadArmor',
        values: [0.07, 0.11, 0.15],
        radius: 150,
        auto: 0,
        unit: 'armour',
      },
      {
        id: 'iron-cross',
        name: 'Iron Cross',
        description: 'Refuses to bleed out: constant self-repair.',
        kind: 'regen',
        values: [2, 4, 6],
        radius: 0,
        auto: 0,
        unit: 'hp/s',
      },
      {
        id: 'rally-shout',
        name: 'Rally Shout',
        description: 'Automatically steadies the nearest wounded garrison.',
        kind: 'autoHeal',
        values: [30, 50, 70],
        radius: 140,
        auto: 10,
        unit: 'heal',
      },
    ],
  },
  weber: {
    id: 'weber',
    faction: 'axis',
    name: 'Oberleutnant Weber',
    rank: 'Fallschirmjäger',
    role: 'Fast redeployment',
    blurb: 'Drops where the line is thinnest and brings an FG-42 and a rocket tube.',
    unlockStage: 6,
    chassis: 'foot',
    hp: 220,
    speed: 108,
    armor: 0.15,
    damage: [19, 27],
    range: 126,
    attackInterval: 0.44,
    damageType: 'bullet',
    ability: {
      id: 'panzerfaust-ambush',
      name: 'Panzerfaust Ambush',
      short: 'PANZERFAUST',
      description: 'A shaped-charge rocket that punches clean through heavy tank armour.',
      kind: 'panzerfaust',
      cooldown: 13,
      radius: 34,
      damage: [175, 235],
      pierce: 1,
    },
    skills: [
      {
        id: 'fallschirmjager',
        name: 'Fallschirmjäger',
        description: 'Light kit, long strides: Weber redeploys faster than anyone.',
        kind: 'selfSpeed',
        values: [0.08, 0.14, 0.2],
        radius: 0,
        auto: 0,
        unit: 'speed',
      },
      {
        id: 'fg42-burst',
        name: 'FG-42 Burst',
        description: 'Select-fire discipline: every burst hits harder.',
        kind: 'selfDamage',
        values: [0.15, 0.25, 0.35],
        radius: 0,
        auto: 0,
        unit: 'damage',
      },
      {
        id: 'panzerfaust-tube',
        name: 'Spare Tube',
        description: 'Auto-fires a Panzerfaust at the heaviest armour in reach.',
        kind: 'autoPanzerfaust',
        values: [70, 110, 150],
        radius: 30,
        auto: 9,
        unit: 'damage',
      },
    ],
  },
  vonfalk: {
    id: 'vonfalk',
    faction: 'axis',
    name: 'Kommandant von Falk',
    rank: 'Tiger Ace',
    role: 'Anti-armour command',
    blurb: 'Tiger I, number 132. Allied tank crews have learned to fear the muzzle brake.',
    unlockStage: 11,
    chassis: 'tiger',
    hp: 690,
    speed: 52,
    armor: 0.7,
    damage: [64, 86],
    range: 178,
    attackInterval: 2.5,
    damageType: 'ap',
    ability: {
      id: 'sabot',
      name: '88mm Sabot Shot',
      short: '88MM SABOT',
      description: 'Tungsten-core shot that ignores heavy Allied tank armour outright.',
      kind: 'sabot',
      cooldown: 15,
      radius: 28,
      damage: [195, 265],
      pierce: 1,
    },
    skills: [
      {
        id: 'tiger-plate',
        name: 'Tiger Plate',
        description: 'Sloped 80mm plate: incoming fire simply does not get through.',
        kind: 'selfArmor',
        values: [0.08, 0.14, 0.2],
        radius: 0,
        auto: 0,
        unit: 'armour',
      },
      {
        id: 'ace-dominance',
        name: '88mm Dominance',
        description: 'A veteran gunner and a stabilised breech: more main-gun damage.',
        kind: 'selfDamage',
        values: [0.1, 0.18, 0.26],
        radius: 0,
        auto: 0,
        unit: 'damage',
      },
      {
        id: 'tiger-coax',
        name: 'Coax MG',
        description: 'The hull gunner automatically cuts down approaching infantry.',
        kind: 'autoMg',
        values: [14, 22, 32],
        radius: 125,
        auto: 5,
        unit: 'damage',
      },
    ],
  },
  krell: {
    id: 'krell',
    faction: 'axis',
    name: 'Generalfeldmarschall Krell',
    rank: 'Fortress Architect',
    role: 'Fortification overcharge',
    blurb: 'Builds bunkers the way other men build cathedrals. Then calls the V-1.',
    unlockStage: 16,
    chassis: 'foot',
    hp: 245,
    speed: 80,
    armor: 0.2,
    damage: [14, 20],
    range: 112,
    attackInterval: 0.88,
    damageType: 'bullet',
    ability: {
      id: 'v1',
      name: 'V-1 Flying Bomb Strike',
      short: 'V-1 STRIKE',
      description: 'A pulse-jet buzz bomb lands on the target area. The crater is the point.',
      kind: 'v1',
      cooldown: 30,
      radius: 115,
      damage: [230, 330],
      pierce: 0.7,
      delay: 1.5,
    },
    skills: [
      {
        id: 'fortress-engineer',
        name: 'Fortress Engineer',
        description: 'Nearby fortifications cycle faster under his direction.',
        kind: 'towerRate',
        values: [0.08, 0.14, 0.2],
        radius: 175,
        auto: 0,
        unit: 'rate',
      },
      {
        id: 'overcharge',
        name: 'Overcharge',
        description: 'Extra rangefinders and laid-in guns extend fortification reach.',
        kind: 'towerRange',
        values: [0.05, 0.09, 0.13],
        radius: 165,
        auto: 0,
        unit: 'range',
      },
      {
        id: 'repair-pulse',
        name: 'Repair Pulse',
        description: 'Combat engineers revive fallen garrison crews and patch nearby wounds.',
        kind: 'autoRepair',
        values: [40, 65, 90],
        radius: 170,
        auto: 9,
        unit: 'heal',
      },
    ],
  },
};

/** Roster order for one campaign. */
export function heroesFor(faction: FactionId): HeroDef[] {
  return Object.values(HEROES)
    .filter((h) => h.faction === faction)
    .sort((a, b) => a.unlockStage - b.unlockStage);
}

export function heroById(id: string | undefined): HeroDef | undefined {
  return id ? HEROES[id as HeroId] : undefined;
}

/** Level (1..10) for a total XP amount. */
export function levelFromXp(xp: number): number {
  let level = 1;
  for (let i = 1; i < HERO_XP_STEPS.length; i++) if (xp >= HERO_XP_STEPS[i]) level = i + 1;
  return level;
}

/** Progress toward the next level, 0..1 (1 at max level). */
export function levelProgress(xp: number): number {
  const level = levelFromXp(xp);
  if (level >= HERO_MAX_LEVEL) return 1;
  const floor = HERO_XP_STEPS[level - 1];
  const next = HERO_XP_STEPS[level];
  return Math.max(0, Math.min(1, (xp - floor) / (next - floor)));
}

/** Skill + ability ranks derived from the hero's level. */
export function heroRanks(level: number): { ranks: [number, number, number]; abilityRank: number } {
  const abilityRank = Math.max(1, Math.min(3, 1 + Math.floor((level - 1) / 3)));
  const ranks = [0, 0, 0] as [number, number, number];
  const gates = [1, 3, 6];
  for (let i = 0; i < 3; i++) {
    if (level >= gates[i]) ranks[i] = Math.min(3, 1 + Math.floor((level - gates[i]) / 2));
  }
  return { ranks, abilityRank };
}

/** Scaled hero health at a level. */
export function heroMaxHp(def: HeroDef, level: number): number {
  return Math.round(def.hp * (1 + 0.13 * (level - 1)));
}

/** Magnitude of a skill at the hero's current rank (0 when locked). */
export function heroSkillValue(hero: HeroState, index: number): number {
  const rank = hero.ranks[index];
  if (rank <= 0) return 0;
  return hero.def.skills[index].values[rank - 1];
}

/** Value of the first skill of a kind (0 when locked/absent). */
export function heroSkillByKind(hero: HeroState, kind: HeroSkillKind): number {
  for (let i = 0; i < 3; i++) {
    if (hero.def.skills[i].kind === kind) return heroSkillValue(hero, i);
  }
  return 0;
}

/** Ability damage after rank and level scaling. */
/** Maximum cast distance for a manual ability (Infinity = air support). */
export function heroAbilityRange(kind: HeroAbilityKind): number {
  switch (kind) {
    case 'grenade':
      return 300;
    case 'bunker':
      return 280;
    case 'satchel':
      return 120;
    case 'panzerfaust':
      return 320;
    case 'sabot':
      return 360;
    case 'carpet':
    case 'v1':
      return Infinity;
    case 'rally':
      return 0;
    default:
      return 0;
  }
}

export function heroAbilityPower(hero: HeroState): { damage: [number, number]; radius: number } {
  const a = hero.def.ability;
  const mult = 1 + 0.2 * (hero.abilityRank - 1) + 0.06 * (hero.level - 1);
  return {
    damage: [a.damage[0] * mult, a.damage[1] * mult],
    radius: a.radius * (1 + 0.06 * (hero.abilityRank - 1)),
  };
}

/** Highest hero level allowed by the campaign (always 10; kept as a guard). */
export function clampHeroXp(xp: number): number {
  if (!Number.isFinite(xp)) return 0;
  return Math.max(0, Math.min(HERO_XP_STEPS[HERO_MAX_LEVEL - 1], Math.round(xp)));
}
