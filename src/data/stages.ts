// ─────────────────────────────────────────────────────────────────────────────
// Stage 1 battlefields for each campaign. Logical space is 1280 × 720.
// HUD-safe zones (avoid pads): top-left, top-right strip, bottom-left corner.
// ─────────────────────────────────────────────────────────────────────────────
import type { FactionId, StageDef } from '../types/game';
import { ALLIED_STAGE1_WAVES, AXIS_STAGE1_WAVES } from './factions';

export const LOGICAL_W = 1280;
export const LOGICAL_H = 720;

/** CAMPAIGN I — THE PUSH. Hold a Normandy crossroads against a counterattack. */
const ALLIED_STAGE_1: StageDef = {
  id: 'push-1',
  faction: 'allied',
  name: 'Stage 1 — Bocage Crossroads',
  subtitle: 'Near Saint-Lô, July 1944. Panzergrenadiers counterattack through the hedgerows.',
  theme: 'bocage',
  roadWidth: 26,
  paths: [
    [
      { x: 1360, y: 150 }, { x: 1180, y: 168 }, { x: 1040, y: 236 }, { x: 900, y: 252 },
      { x: 760, y: 300 }, { x: 620, y: 360 }, { x: 470, y: 352 }, { x: 330, y: 420 },
      { x: 190, y: 452 }, { x: -80, y: 470 },
    ],
    [
      { x: 1360, y: 626 }, { x: 1180, y: 604 }, { x: 1050, y: 530 }, { x: 900, y: 482 },
      { x: 760, y: 422 }, { x: 620, y: 360 }, { x: 470, y: 352 }, { x: 330, y: 420 },
      { x: 190, y: 452 }, { x: -80, y: 470 },
    ],
  ],
  pads: [
    { x: 1120, y: 300 }, { x: 975, y: 365 }, { x: 830, y: 360 }, { x: 700, y: 232 },
    { x: 545, y: 270 }, { x: 545, y: 450 }, { x: 395, y: 300 }, { x: 345, y: 520 },
    { x: 215, y: 360 }, { x: 1130, y: 470 }, { x: 905, y: 575 }, { x: 960, y: 160 },
  ],
  callIcons: [
    { x: 1222, y: 112, path: 0 },
    { x: 1222, y: 672, path: 1 },
  ],
  props: [
    { kind: 'hedgerow', x: 800, y: 130, r: -0.05, s: 1.4 },
    { kind: 'hedgerow', x: 600, y: 170, r: 0.25, s: 1.1 },
    { kind: 'hedgerow', x: 1000, y: 455, r: -0.4, s: 0.9 },
    { kind: 'hedgerow', x: 640, y: 560, r: 0.1, s: 1.5 },
    { kind: 'hedgerow', x: 1150, y: 385, r: 0.05, s: 0.8 },
    { kind: 'hedgerow', x: 300, y: 250, r: -0.2, s: 1.0 },
    { kind: 'farmhouse', x: 470, y: 560, r: 0, s: 1 },
    { kind: 'ruin', x: 1060, y: 105, r: 0.1, s: 1 },
    { kind: 'pine', x: 120, y: 280, s: 1.1 },
    { kind: 'pine', x: 160, y: 230, s: 0.9 },
    { kind: 'pine', x: 760, y: 640, s: 1.0 },
    { kind: 'pine', x: 820, y: 690, s: 1.2 },
    { kind: 'pine', x: 1260, y: 330, s: 1.0 },
    { kind: 'crater', x: 700, y: 455, s: 1.0 },
    { kind: 'crater', x: 860, y: 170, s: 0.8 },
    { kind: 'crater', x: 270, y: 580, s: 1.1 },
    { kind: 'sandbags', x: 120, y: 410, r: 1.4, s: 1 },
    { kind: 'sandbags', x: 120, y: 520, r: 1.7, s: 1 },
    { kind: 'wire', x: 1260, y: 230, r: 1.6, s: 1 },
    { kind: 'wire', x: 1265, y: 540, r: 1.5, s: 1 },
    { kind: 'rocks', x: 1000, y: 650, s: 1 },
  ],
  waves: ALLIED_STAGE1_WAVES,
  startGold: 300,
  startLives: 20,
  seed: 1944,
};

/** CAMPAIGN II — THE WALL. Hold a coastal strongpoint against a landing. */
const AXIS_STAGE_1: StageDef = {
  id: 'wall-1',
  faction: 'axis',
  name: 'Stage 1 — Widerstandsnest 62',
  subtitle: 'Calvados coast, June 1944. Landing craft hit the beach at dawn.',
  theme: 'coast',
  roadWidth: 26,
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
  pads: [
    { x: 1080, y: 480 }, { x: 930, y: 450 }, { x: 765, y: 465 }, { x: 1010, y: 240 },
    { x: 830, y: 255 }, { x: 650, y: 285 }, { x: 470, y: 315 }, { x: 405, y: 500 },
    { x: 250, y: 410 }, { x: 205, y: 205 }, { x: 590, y: 610 }, { x: 815, y: 680 },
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
    { kind: 'wire', x: 700, y: 650, r: -0.3, s: 1.2 },
    { kind: 'wire', x: 1150, y: 260, r: -0.6, s: 1.1 },
    { kind: 'wire', x: 960, y: 560, r: 0.4, s: 0.9 },
    { kind: 'sandbags', x: 560, y: 180, r: 0.1, s: 1 },
    { kind: 'sandbags', x: 110, y: 400, r: 1.5, s: 1 },
    { kind: 'crater', x: 700, y: 455, s: 0.9 },
    { kind: 'crater', x: 980, y: 410, s: 0.8 },
    { kind: 'crater', x: 330, y: 610, s: 1.1 },
    { kind: 'ruin', x: 120, y: 560, r: 0, s: 1 },
    { kind: 'pine', x: 90, y: 160, s: 1.0 },
    { kind: 'pine', x: 60, y: 230, s: 0.9 },
    { kind: 'rocks', x: 1220, y: 150, s: 1 },
    { kind: 'hedgerow', x: 820, y: 150, r: 0.05, s: 1.4 },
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
