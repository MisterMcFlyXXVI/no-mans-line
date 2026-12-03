// ─────────────────────────────────────────────────────────────────────────────
// Stage 1 battlefields for each campaign. Logical space is 1280 × 720.
// HUD-safe zones (avoid pads): top-left, top-right strip, bottom-left corner.
// ─────────────────────────────────────────────────────────────────────────────
import type { FactionId, StageDef } from '../types/game';
import { AXIS_STAGE1_WAVES } from './factions';

export const LOGICAL_W = 1280;
export const LOGICAL_H = 720;

/**
 * CAMPAIGN I — THE PUSH (attack mode). Break out of the beachhead through a
 * pre-built German trench line. Lane 0 runs straight into the killzone; lane 1
 * is a longer, mined flank route. Both merge before the exit.
 */
const ALLIED_STAGE_1: StageDef = {
  id: 'push-1',
  faction: 'allied',
  mode: 'attack',
  name: 'Stage 1 — Omaha Beachhead Breakout',
  subtitle: 'Normandy, June 1944. Punch through the bluffs before the Germans reinforce.',
  theme: 'coast',
  roadWidth: 26,
  relief: {
    bluffs: [[
      { x: 520, y: 900 }, { x: 600, y: 780 }, { x: 720, y: 720 }, { x: 840, y: 670 }, { x: 960, y: 640 },
      { x: 1090, y: 600 }, { x: 1185, y: 510 }, { x: 1245, y: 410 }, { x: 1300, y: 320 }, { x: 1520, y: 250 },
    ], [
      { x: -220, y: 600 }, { x: -60, y: 612 }, { x: 60, y: 668 }, { x: 150, y: 750 }, { x: 205, y: 900 },
    ], [
      { x: -220, y: 72 }, { x: 140, y: 58 }, { x: 400, y: 44 }, { x: 560, y: 32 }, { x: 760, y: 50 },
      { x: 960, y: 62 }, { x: 1100, y: 58 }, { x: 1300, y: 52 }, { x: 1520, y: 76 },
    ]],
    rivers: [{
      w: 22,
      pts: [
        { x: 590, y: -180 }, { x: 565, y: 40 }, { x: 525, y: 170 }, { x: 480, y: 300 }, { x: 430, y: 400 },
        { x: 395, y: 470 }, { x: 330, y: 560 }, { x: 260, y: 660 }, { x: 200, y: 900 },
      ],
    }],
  },
  paths: [
    [
      { x: 1060, y: 820 }, { x: 1015, y: 690 }, { x: 930, y: 600 }, { x: 800, y: 545 }, { x: 670, y: 490 },
      { x: 545, y: 440 }, { x: 420, y: 395 }, { x: 300, y: 335 }, { x: 175, y: 300 }, { x: -80, y: 290 },
    ],
    [
      { x: 1060, y: 820 }, { x: 1015, y: 690 }, { x: 930, y: 600 }, { x: 985, y: 490 }, { x: 1000, y: 375 },
      { x: 935, y: 265 }, { x: 800, y: 212 }, { x: 650, y: 222 }, { x: 510, y: 262 }, { x: 395, y: 305 },
      { x: 300, y: 335 }, { x: 175, y: 300 }, { x: -80, y: 290 },
    ],
  ],
  // Pads sit 42–68 px off the road centreline (footprint-aware); see scripts/map-audit.ts.
  pads: [
    { x: 730, y: 573 }, { x: 598, y: 404 }, { x: 874, y: 290 }, { x: 491, y: 476 }, { x: 234, y: 372 }, { x: 349, y: 266 },
  ],
  callIcons: [{ x: 1000, y: 640, path: 0 }],
  props: [
    { kind: 'hedgerow', x: 760, y: 120, r: 0.05, s: 1.5 },
    { kind: 'hedgerow', x: 395, y: 110, r: -0.1, s: 1.1 },
    { kind: 'hedgerow', x: 1120, y: 200, r: 0.3, s: 1.1 },
    { kind: 'hedgerow', x: 150, y: 520, r: -0.15, s: 1.3 },
    { kind: 'hedgerow', x: 600, y: 640, r: 0.1, s: 1.0 },
    { kind: 'bunker', x: 120, y: 175, r: 0, s: 0.9 },
    { kind: 'ruin', x: 1170, y: 110, r: 0.1, s: 1 },
    { kind: 'hedgehog', x: 1130, y: 640, s: 1 },
    { kind: 'hedgehog', x: 1200, y: 580, s: 0.9 },
    { kind: 'hedgehog', x: 1260, y: 500, s: 1 },
    { kind: 'hedgehog', x: 900, y: 715, s: 0.9 },
    { kind: 'hedgehog', x: 1150, y: 700, s: 1.1 },
    { kind: 'wire', x: 840, y: 650, r: -0.3, s: 1.1 },
    { kind: 'wire', x: 1110, y: 420, r: -1.1, s: 1 },
    { kind: 'crater', x: 760, y: 430, s: 1.1 },
    { kind: 'crater', x: 290, y: 455, s: 0.9 },
    { kind: 'crater', x: 1080, y: 560, s: 1.0 },
    { kind: 'pine', x: 70, y: 120, s: 1.0 },
    { kind: 'pine', x: 40, y: 200, s: 0.9 },
    { kind: 'sandbags', x: 560, y: 560, r: 0.2, s: 1 },
    // Vignettes.
    { kind: 'wreck', x: 860, y: 462, r: 0.35, s: 1 },
    { kind: 'burnedhouse', x: 1196, y: 318, s: 1 },
    { kind: 'barrels', x: 1138, y: 362, s: 1 },
    { kind: 'stonewall', x: 165, y: 628, r: 0.25, s: 1 },
    { kind: 'telegraph', x: 20, y: 236, r: 0, s: 1 },
    { kind: 'barrels', x: 505, y: 612, s: 0.9 },
  ],
  waves: [],
  startGold: 350,
  startLives: 1,
  seed: 1406,
  attack: {
    startSupplies: 350,
    income: 11,
    target: 15,
    timeLimit: 360,
    fortifications: [
      { pad: 0, defId: 'axis_barracks', tier: 0 },
      { pad: 1, defId: 'axis_rapid', tier: 1 },
      { pad: 2, defId: 'axis_rapid', tier: 0 },
      { pad: 3, defId: 'axis_barracks', tier: 1 },
      { pad: 4, defId: 'axis_antitank', tier: 2 },
      { pad: 5, defId: 'axis_artillery', tier: 2, branch: 0, skills: [1, 0] },
    ],
    hazards: [
      { kind: 'mine', x: 993, y: 432, value: 120 },
      { kind: 'mine', x: 972, y: 305, value: 120 },
      { kind: 'mine', x: 722, y: 214, value: 120 },
      { kind: 'mine', x: 362, y: 366, value: 120 },
      { kind: 'wire', x: 575, y: 243, value: 8 },
    ],
    checkpoints: [
      { path: 0, frac: 0.4, bonus: 40 },
      { path: 0, frac: 0.75, bonus: 60 },
      { path: 1, frac: 0.35, bonus: 50 },
      { path: 1, frac: 0.7, bonus: 70 },
    ],
    fork: { x: 925, y: 560, labels: ['Main Road', 'Flank Route'] },
  },
};

/** CAMPAIGN II — THE WALL. Hold a coastal strongpoint against a landing. */
const AXIS_STAGE_1: StageDef = {
  id: 'wall-1',
  faction: 'axis',
  mode: 'defend',
  name: 'Stage 1 — Atlantic Wall Sector 4',
  subtitle: 'Calvados coast, June 1944. Landing craft hit the beach at dawn.',
  theme: 'coast',
  roadWidth: 26,
  relief: {
    bluffs: [[
      { x: 460, y: 900 }, { x: 560, y: 790 }, { x: 690, y: 760 }, { x: 790, y: 730 }, { x: 900, y: 668 },
      { x: 1010, y: 615 }, { x: 1110, y: 565 }, { x: 1190, y: 505 }, { x: 1280, y: 472 }, { x: 1340, y: 400 }, { x: 1520, y: 330 },
    ], [
      { x: -220, y: 640 }, { x: 0, y: 652 }, { x: 140, y: 700 }, { x: 235, y: 790 }, { x: 280, y: 900 },
    ], [
      { x: -220, y: 98 }, { x: 150, y: 84 }, { x: 330, y: 64 }, { x: 500, y: 70 }, { x: 700, y: 58 },
      { x: 900, y: 92 }, { x: 1100, y: 82 }, { x: 1300, y: 76 }, { x: 1520, y: 104 },
    ]],
    rivers: [{
      w: 22,
      pts: [
        { x: 700, y: -180 }, { x: 715, y: 60 }, { x: 740, y: 170 }, { x: 740, y: 290 }, { x: 722, y: 390 },
        { x: 690, y: 470 }, { x: 668, y: 560 }, { x: 650, y: 650 }, { x: 680, y: 740 }, { x: 720, y: 830 },
      ],
    }],
  },
  paths: [
    [
      { x: 990, y: 800 }, { x: 960, y: 662 }, { x: 880, y: 592 }, { x: 760, y: 572 },
      { x: 645, y: 525 }, { x: 545, y: 432 }, { x: 420, y: 402 }, { x: 300, y: 332 },
      { x: 170, y: 302 }, { x: -80, y: 292 },
    ],
    [
      { x: 1370, y: 470 }, { x: 1200, y: 430 }, { x: 1080, y: 360 }, { x: 940, y: 330 },
      { x: 800, y: 352 }, { x: 665, y: 385 }, { x: 545, y: 432 }, { x: 420, y: 402 },
      { x: 300, y: 332 }, { x: 170, y: 302 }, { x: -80, y: 292 },
    ],
  ],
  // Pads sit 42–68 px off the road centreline (footprint-aware); see scripts/map-audit.ts.
  pads: [
    { x: 1107, y: 441 }, { x: 927, y: 381 }, { x: 829, y: 398 }, { x: 1002, y: 285 },
    { x: 838, y: 291 }, { x: 629, y: 342 }, { x: 461, y: 361 }, { x: 421, y: 459 },
    { x: 263, y: 374 }, { x: 199, y: 254 }, { x: 569, y: 536 }, { x: 819, y: 631 },
  ],
  callIcons: [
    { x: 1060, y: 672, path: 0 },
    { x: 1222, y: 372, path: 1 },
  ],
  props: [
    { kind: 'bunker', x: 360, y: 190, r: 0, s: 1 },
    { kind: 'hedgehog', x: 1130, y: 640, s: 1 },
    { kind: 'hedgehog', x: 1200, y: 580, s: 0.9 },
    { kind: 'hedgehog', x: 1270, y: 520, s: 1 },
    { kind: 'hedgehog', x: 900, y: 710, s: 0.9 },
    { kind: 'hedgehog', x: 1050, y: 700, s: 1.1 },
    { kind: 'wire', x: 500, y: 690, r: -0.3, s: 1.2 },
    { kind: 'wire', x: 1150, y: 260, r: -0.6, s: 1.1 },
    { kind: 'wire', x: 960, y: 560, r: 0.4, s: 0.9 },
    { kind: 'sandbags', x: 470, y: 196, r: 0.1, s: 1 },
    { kind: 'sandbags', x: 110, y: 400, r: 1.5, s: 1 },
    { kind: 'crater', x: 860, y: 520, s: 0.9 },
    { kind: 'crater', x: 980, y: 410, s: 0.8 },
    { kind: 'crater', x: 330, y: 610, s: 1.1 },
    { kind: 'ruin', x: 120, y: 560, r: 0, s: 1 },
    { kind: 'pine', x: 90, y: 160, s: 1.0 },
    { kind: 'pine', x: 60, y: 230, s: 0.9 },
    { kind: 'rocks', x: 1220, y: 150, s: 1 },
    { kind: 'hedgerow', x: 880, y: 40, r: 0.05, s: 1.4 },
    // Vignettes.
    { kind: 'wreck', x: 1176, y: 322, r: -0.4, s: 1 },
    { kind: 'burnedhouse', x: 590, y: 126, s: 1 },
    { kind: 'stonewall', x: 305, y: 520, r: -0.2, s: 1 },
    { kind: 'telegraph', x: 960, y: 156, r: -0.1, s: 1 },
    { kind: 'barrels', x: 300, y: 700, s: 1 },
    { kind: 'barrels', x: 560, y: 210, s: 0.85 },
  ],
  waves: AXIS_STAGE1_WAVES,
  startGold: 300,
  startLives: 20,
  seed: 1940,
};

export const STAGES: Record<FactionId, StageDef> = {
  allied: ALLIED_STAGE_1,
  axis: AXIS_STAGE_1,
};

export const stageById = (id: string): StageDef | undefined =>
  Object.values(STAGES).find((s) => s.id === id);

/** Coastline polyline for the 'coast' theme (sea lies to the south-east). */
export const COASTLINE = [
  { x: 640, y: 820 }, { x: 760, y: 760 }, { x: 900, y: 720 }, { x: 1040, y: 690 },
  { x: 1150, y: 620 }, { x: 1240, y: 520 }, { x: 1300, y: 420 }, { x: 1360, y: 330 },
  { x: 1600, y: 280 },
];
