// ─────────────────────────────────────────────────────────────────────────────
// Battlefield geometry for all forty stages: lanes, coastlines and relief.
//
// Flow rules (enforced by scripts/map-audit.ts):
//  - Inland roads enter and leave from beyond the viewport (x = -40 / 1320,
//    y = -40 / 760). The only on-screen entry is a beached LCVP whose ramp sits
//    on the wet sand at the coastline of a coastal stage.
//  - Consecutive stages rotate compass orientation; right-to-left is never used
//    twice in a row. Six stages split into two exits of comparable length
//    (within ±10%) — bottom + left or bottom + right.
// Logical field is 1280 × 720.
// ─────────────────────────────────────────────────────────────────────────────
import type { CoastSide, CoastSpec, Vec2 } from '../types/game';

export type XY = [number, number];

/** Compass flow of a stage, used by the audit's rotation check. */
export type Flow = 'BT' | 'TB' | 'LR' | 'RL' | 'DUAL';

export interface LayoutDef {
  flow: Flow;
  lanes: XY[][];
  coast?: CoastSpec;
  bluffs?: XY[][];
  rivers?: { w: number; pts: XY[] }[];
}

// ── Coastline geometry (shared with the terrain renderer) ───────────────────

/** Unit vector from the sea toward the land. */
export function landward(side: CoastSide): Vec2 {
  return side === 'south' ? { x: 0, y: -1 } : side === 'north' ? { x: 0, y: 1 } : side === 'east' ? { x: -1, y: 0 } : { x: 1, y: 0 };
}

/** Waterline offset from the coast's base line at `along` (x for N/S coasts, y for E/W). */
function wobble(c: CoastSpec, along: number): number {
  const a = c.amp ?? 14;
  const ph = c.phase ?? 0;
  return a * Math.sin(along * 0.011 + ph) + a * 0.45 * Math.sin(along * 0.029 + ph * 2.3);
}

/**
 * Waterline polyline across the whole bleed. Its direction is chosen so the sea
 * always lies on the +normal side, n = (-sin θ, cos θ) of travel θ — the same
 * convention the surf renderer uses for its foam offsets.
 */
export function coastLine(c: CoastSpec): Vec2[] {
  const out: Vec2[] = [];
  const horiz = c.side === 'south' || c.side === 'north';
  for (let s = -300; s <= (horiz ? 1580 : 1020); s += 40) {
    const off = c.base + wobble(c, s);
    out.push(horiz ? { x: s, y: off } : { x: off, y: s });
  }
  // south: W→E, north: E→W, east: S→N, west: N→S.
  if (c.side === 'north' || c.side === 'east') out.reverse();
  return out;
}

/** A point on the waterline, nudged `inland` px up the beach. */
export function shore(c: CoastSpec, along: number, inland = 12): XY {
  const off = c.base + wobble(c, along);
  const lw = landward(c.side);
  const horiz = c.side === 'south' || c.side === 'north';
  const p = horiz ? { x: along, y: off } : { x: off, y: along };
  return [Math.round(p.x + lw.x * inland), Math.round(p.y + lw.y * inland)];
}

/** Signed distance of p from the waterline, positive on the sea side. */
export function seaDepth(c: CoastSpec, p: Vec2): number {
  const horiz = c.side === 'south' || c.side === 'north';
  const along = horiz ? p.x : p.y;
  const off = c.base + wobble(c, along);
  const v = horiz ? p.y - off : p.x - off;
  return c.side === 'south' || c.side === 'east' ? v : -v;
}

/** Lane B ends on one of lane A's waypoints, then follows A to its exit. */
function joinOnto(a: XY[], b: XY[]): XY[][] {
  const end = b[b.length - 1];
  const at = a.findIndex(([x, y]) => x === end[0] && y === end[1]);
  if (at < 0) throw new Error('joinOnto: lane B must end on a lane A waypoint');
  return [a, [...b, ...a.slice(at + 1)]];
}

// ── Off-screen anchors ──────────────────────────────────────────────────────

const L = -40;
const R = 1320;
const T = -40;
const B = 760;

// ── Coasts ──────────────────────────────────────────────────────────────────

const OMAHA: CoastSpec = { side: 'south', base: 646, amp: 10, phase: 0.6 };
const HOC: CoastSpec = { side: 'north', base: 92, amp: 12, phase: 2.1 };
const SECTOR4: CoastSpec = { side: 'east', base: 1150, amp: 14, phase: 1.2 };
const CHERBOURG: CoastSpec = { side: 'north', base: 96, amp: 12, phase: 0.2 };
const CALAIS: CoastSpec = { side: 'west', base: 112, amp: 12, phase: 2.6 };

// ── The twenty layouts ──────────────────────────────────────────────────────

export const LAYOUTS: Record<string, LayoutDef> = {
  // CAMPAIGN I — THE PUSH ----------------------------------------------------

  /** Omaha: two LCVPs on the southern surf, two draws merge, the bluff road climbs north. */
  'push-1': {
    flow: 'BT',
    coast: OMAHA,
    lanes: [
      [shore(OMAHA, 780), [770, 560], [800, 484], [870, 440], [930, 404]],
      [shore(OMAHA, 1060), [1070, 556], [1040, 476], [980, 432], [930, 404]],
    ].map((l) => [...l, [860, 360], [700, 332], [520, 300], [420, 236], [470, 160], [620, 118], [720, 60], [740, T]] as XY[]),
    bluffs: [[[-220, 572], [200, 560], [520, 548], [800, 556], [1100, 540], [1520, 556]]],
  },

  /** Pointe du Hoc: LCVPs under the northern cliffs; a double switchback climbs south. */
  'push-2': {
    flow: 'TB',
    coast: HOC,
    lanes: joinOnto(
      [shore(HOC, 560), [540, 160], [380, 186], [230, 222], [214, 282], [330, 312], [560, 314], [820, 316], [1010, 336], [1086, 400], [1010, 456], [780, 468], [540, 478], [380, 512], [356, 580], [470, 626], [720, 646], [860, 690], [880, B]],
      [shore(HOC, 920), [930, 160], [1060, 196], [1140, 250], [1110, 300], [1010, 336]],
    ),
    bluffs: [[[-220, 190], [140, 176], [460, 168], [760, 176], [1100, 168], [1520, 184]]],
  },

  /** Sainte-Mère-Église: in from the west, split round the church square, out east. */
  'push-3': {
    flow: 'LR',
    lanes: [
      [[L, 372], [120, 378], [260, 392], [380, 384], [470, 372], [540, 312], [650, 290], [770, 292], [870, 318], [940, 372], [1040, 388], [1160, 370], [R, 360]],
      [[L, 372], [120, 378], [260, 392], [380, 384], [470, 372], [540, 436], [650, 462], [770, 458], [870, 432], [940, 372], [1040, 388], [1160, 370], [R, 360]],
    ],
  },

  /** Bocage ambush: one sunken lane from the north splits — east to the orchard, south to the farm. */
  'push-4': {
    flow: 'DUAL',
    lanes: [
      [[620, T], [600, 70], [640, 170], [660, 260], [740, 300], [860, 312], [980, 300], [1090, 316], [1180, 344], [R, 336]],
      [[620, T], [600, 70], [640, 170], [660, 260], [700, 360], [800, 420], [920, 436], [1000, 500], [980, 590], [900, 660], [880, B]],
    ],
  },

  /** Carentan: two causeways over the flooded marsh merge west of the locks. */
  'push-5': {
    flow: 'RL',
    lanes: [
      [[R, 236], [1180, 250], [1040, 290], [920, 350], [800, 404]],
      [[R, 566], [1180, 556], [1040, 512], [920, 456], [800, 404]],
    ].map((l) => [...l, [680, 420], [540, 408], [400, 380], [270, 400], [140, 420], [L, 410]] as XY[]),
    rivers: [{ w: 54, pts: [[470, -200], [486, 120], [470, 300], [488, 500], [474, 760], [486, 960]] }],
  },

  /** Saint-Lô: up from the southern rubble, round the cathedral block, out through the north. */
  'push-6': {
    flow: 'BT',
    lanes: [
      [[960, B], [946, 650], [900, 584], [810, 530], [768, 446], [786, 350], [850, 290], [800, 236], [784, 168], [720, 110], [620, 70], [590, T]],
      [[960, B], [946, 650], [900, 584], [996, 520], [1030, 436], [1000, 350], [924, 304], [850, 290], [800, 236], [784, 168], [720, 110], [620, 70], [590, T]],
    ],
  },

  /** Falaise: the pocket road from the north forks — west to Trun, south to Chambois. */
  'push-7': {
    flow: 'DUAL',
    lanes: [
      [[900, T], [880, 80], [830, 180], [780, 270], [660, 312], [520, 300], [380, 330], [250, 304], [130, 320], [L, 316]],
      [[900, T], [880, 80], [830, 180], [780, 270], [760, 370], [680, 430], [560, 444], [450, 480], [430, 570], [520, 640], [660, 690], [720, B]],
    ],
  },

  /** Seine: two approaches from the west merge onto the steel span and drive east. */
  'push-8': {
    flow: 'LR',
    lanes: [
      [[L, 196], [120, 210], [260, 262], [380, 330], [470, 384]],
      [[L, 572], [120, 560], [260, 508], [380, 440], [470, 384]],
    ].map((l) => [...l, [580, 392], [700, 384], [820, 372], [940, 340], [1060, 300], [1170, 300], [R, 310]] as XY[]),
    rivers: [{ w: 96, pts: [[760, -200], [780, 100], [756, 300], [782, 500], [760, 760], [776, 960]] }],
  },

  /** Paris outskirts: two boulevards come down from the north and cross at the étoile. */
  'push-9': {
    flow: 'TB',
    lanes: [
      [[560, T], [580, 80], [600, 200], [632, 300], [660, 392], [780, 440], [900, 500], [980, 580], [920, 650], [830, 690], [810, B]],
      [[800, T], [800, 90], [780, 200], [730, 300], [660, 392], [500, 452], [360, 470], [220, 456], [100, 470], [L, 466]],
    ],
  },

  /** Hürtgen: a logging track winds in from the west and splits — east to Schmidt, south to the dam. */
  'push-10': {
    flow: 'DUAL',
    lanes: [
      [[L, 306], [150, 300], [300, 246], [460, 186], [640, 172], [764, 230], [730, 322], [560, 376], [400, 430], [420, 520], [600, 560], [780, 520], [880, 456], [990, 380], [1100, 310], [1200, 268], [R, 256]],
      [[L, 306], [150, 300], [300, 246], [460, 186], [640, 172], [764, 230], [730, 322], [560, 376], [400, 430], [420, 520], [600, 560], [780, 520], [880, 456], [1000, 520], [1120, 600], [1080, 680], [1060, B]],
    ],
  },

  // CAMPAIGN II — THE WALL ---------------------------------------------------

  /** Sector 4: LCVPs on the eastern surf merge at the dune gap, then split west and south. */
  'wall-1': {
    flow: 'DUAL',
    coast: SECTOR4,
    lanes: [
      [shore(SECTOR4, 250), [1020, 268], [930, 320], [860, 380], [790, 404]],
      [shore(SECTOR4, 520), [1020, 504], [930, 460], [860, 420], [790, 404]],
    ].map((l, i) =>
      i === 0
        ? ([...l, [700, 396], [580, 360], [440, 330], [300, 350], [160, 330], [L, 334]] as XY[])
        : ([...l, [700, 396], [640, 470], [520, 500], [400, 540], [380, 620], [470, 676], [560, B]] as XY[]),
    ),
  },

  /** Cherbourg: landing on the northern shore, round the fort island, south to the city. */
  'wall-2': {
    flow: 'TB',
    coast: CHERBOURG,
    lanes: [
      [shore(CHERBOURG, 560), [580, 170], [660, 222], [720, 246], [724, 296], [650, 350], [630, 430], [664, 510], [724, 556], [704, 640], [644, 700], [624, B]],
      [shore(CHERBOURG, 900), [880, 170], [790, 220], [720, 246], [724, 296], [800, 350], [820, 430], [786, 510], [724, 556], [704, 640], [644, 700], [624, B]],
    ],
  },

  /** Caen arc: two western roads cross at the village and run east. */
  'wall-3': {
    flow: 'LR',
    lanes: [
      [[L, 196], [120, 220], [240, 190], [360, 250], [460, 340], [620, 392], [760, 470], [880, 520], [1000, 480], [1120, 520], [1220, 560], [R, 552]],
      [[L, 560], [120, 532], [240, 566], [360, 500], [460, 444], [620, 392], [760, 316], [880, 268], [1000, 300], [1120, 250], [1220, 214], [R, 222]],
    ],
  },

  /** Villers-Bocage: two southern lanes meet in the sunken road and climb north. */
  'wall-4': {
    flow: 'BT',
    lanes: [
      [[1010, B], [990, 660], [930, 580], [820, 520], [700, 470]],
      [[330, B], [350, 660], [420, 580], [560, 520], [700, 470]],
    ].map((l) => [...l, [700, 400], [800, 336], [920, 280], [960, 210], [860, 150], [700, 130], [600, 80], [580, T]] as XY[]),
  },

  /** Calais: landing on the western shore, two beach exits merge and drive east. */
  'wall-5': {
    flow: 'LR',
    coast: CALAIS,
    lanes: [
      [shore(CALAIS, 240), [240, 252], [340, 300], [440, 360], [520, 392]],
      [shore(CALAIS, 540), [240, 528], [340, 480], [440, 424], [520, 392]],
    ].map((l) => [...l, [620, 396], [740, 380], [880, 350], [1000, 372], [1120, 400], [1200, 392], [R, 390]] as XY[]),
  },

  /** Arnhem: down from the north across the Rhine bridge, then west to the town or south to the ramp. */
  'wall-6': {
    flow: 'DUAL',
    lanes: [
      [[700, T], [700, 60], [706, 160], [690, 250], [780, 300], [730, 356], [620, 384], [540, 384], [440, 396], [320, 380], [200, 404], [90, 396], [L, 400]],
      [[700, T], [700, 60], [706, 160], [690, 250], [780, 300], [730, 356], [740, 430], [640, 470], [520, 500], [400, 504], [300, 530], [280, 610], [340, 690], [370, B]],
    ],
    rivers: [{ w: 120, pts: [[-200, 186], [200, 196], [520, 180], [840, 198], [1160, 184], [1500, 194]] }],
  },

  /** Nijmegen: two eastern approaches merge on the corridor and run west. */
  'wall-7': {
    flow: 'RL',
    lanes: [
      [[R, 196], [1180, 214], [1040, 270], [920, 340], [800, 386]],
      [[R, 566], [1180, 548], [1040, 496], [920, 430], [800, 386]],
    ].map((l) => [...l, [680, 392], [540, 404], [420, 380], [300, 396], [160, 410], [L, 404]] as XY[]),
    rivers: [{ w: 100, pts: [[430, -200], [446, 120], [428, 300], [448, 500], [432, 760], [444, 960]] }],
  },

  /** Oosterbeek: two forest tracks from the north merge, split round the perimeter, exit south. */
  'wall-8': {
    flow: 'TB',
    lanes: [
      [[520, T], [540, 80], [620, 170], [720, 224], [724, 276], [646, 330], [624, 420], [664, 506], [744, 560], [724, 640], [704, B]],
      [[980, T], [950, 80], [840, 170], [720, 224], [724, 276], [806, 330], [828, 420], [800, 506], [744, 560], [724, 640], [704, B]],
    ],
  },

  /** Scheldt: the dyke road from the east forks across the polders — west and south. */
  'wall-9': {
    flow: 'DUAL',
    lanes: [
      [[R, 384], [1180, 380], [1050, 340], [940, 330], [840, 350], [730, 330], [610, 290], [470, 300], [350, 340], [220, 316], [100, 336], [L, 330]],
      [[R, 384], [1180, 380], [1050, 340], [940, 330], [840, 350], [800, 440], [700, 456], [580, 446], [460, 456], [380, 500], [380, 590], [460, 664], [520, B]],
    ],
    rivers: [
      { w: 44, pts: [[1100, -200], [1086, 120], [1102, 300], [1088, 500], [1104, 760], [1090, 960]] },
      { w: 40, pts: [[300, -200], [314, 120], [298, 300], [316, 500], [300, 760], [312, 960]] },
    ],
  },

  /** Eindhoven: Hell's Highway — two western roads merge and run east past the bombed lock-keeper's yard. */
  'wall-10': {
    flow: 'LR',
    lanes: [
      [[L, 178], [120, 196], [260, 252], [360, 330], [440, 384]],
      [[L, 566], [120, 552], [260, 500], [360, 432], [440, 384]],
    ].map((l) => [...l, [560, 404], [660, 470], [780, 470], [860, 400], [940, 330], [1060, 320], [1160, 380], [R, 384]] as XY[]),
  },
  // THEATER 3 — THE ARDENNES (winter, all inland) --------------------------

  /** Bastogne: break out north from the ring, toward Houffalize or east to the relief column. */
  'push-11': {
    flow: 'DUAL',
    lanes: [
      [[640, B], [690, 680], [560, 630], [500, 540], [600, 480], [640, 430], [590, 370], [580, 290], [520, 230], [440, 170], [460, 100], [580, 80], [680, 50], [700, T]],
      [[640, B], [690, 680], [560, 630], [500, 540], [600, 480], [640, 430], [700, 370], [720, 290], [780, 220], [880, 200], [990, 230], [1100, 260], [1200, 250], [R, 250]],
    ],

  },

  /** Foy: two snow tracks from the west merge on the ridge and cross the frozen creek eastward. */
  'push-12': {
    flow: 'LR',
    lanes: [
      [[L, 196], [120, 210], [250, 260], [360, 320], [480, 380]],
      [[L, 560], [120, 548], [250, 500], [360, 440], [480, 380]],
    ].map((l) => [...l, [600, 400], [700, 470], [820, 450], [920, 380], [1040, 340], [1160, 366], [R, 360]] as XY[]),
    rivers: [{ w: 40, pts: [[880, -200], [866, 120], [882, 300], [866, 500], [880, 760], [870, 960]] }],
  },

  /** Elsenborn Ridge: two forest roads meet on the crest and wind down the terraces. */
  'push-13': {
    flow: 'TB',
    lanes: [
      [[380, T], [400, 70], [470, 150], [560, 210], [640, 240]],
      [[920, T], [900, 70], [820, 150], [720, 210], [640, 240]],
    ].map((l) => [...l, [700, 300], [860, 330], [940, 400], [860, 470], [640, 490], [440, 510], [360, 580], [440, 650], [620, 680], [660, B]] as XY[]),
    bluffs: [[[-220, 292], [200, 280], [500, 300], [900, 282], [1200, 298], [1520, 286]]],
  },

  /** St. Vith: the road from the east splits in the town — west to Vielsalm, south to Beho. */
  'push-14': {
    flow: 'DUAL',
    lanes: [
      [[R, 380], [1180, 370], [1060, 330], [960, 350], [860, 400], [760, 380], [640, 330], [520, 280], [420, 340], [300, 300], [180, 350], [80, 330], [L, 340]],
      [[R, 380], [1180, 370], [1060, 330], [960, 350], [860, 400], [800, 480], [700, 520], [560, 500], [430, 520], [360, 590], [420, 670], [520, 700], [540, B]],
    ],
  },

  /** Meuse: columns from the south and west merge, storm the Dinant bridge east, then climb north out of the valley. */
  'push-15': {
    flow: 'BT',
    lanes: [
      [[220, B], [230, 660], [300, 600], [400, 556], [500, 500]],
      [[L, 520], [90, 516], [200, 470], [320, 450], [420, 470], [500, 500]],
    ].map((l) => [...l, [600, 450], [700, 412], [800, 404], [900, 412], [990, 380], [1050, 300], [990, 220], [1040, 140], [1110, 80], [1120, T]] as XY[]),
    rivers: [{ w: 92, pts: [[800, -200], [816, 120], [796, 300], [818, 500], [800, 760], [812, 960]] }],
  },

  /** Schnee Eifel: the Allied column comes down from the north and splits west and south. */
  'wall-11': {
    flow: 'DUAL',
    lanes: [
      [[700, T], [690, 70], [760, 140], [640, 200], [600, 260], [660, 320], [580, 380], [500, 450], [400, 470], [300, 440], [180, 460], [80, 450], [L, 450]],
      [[700, T], [690, 70], [760, 140], [640, 200], [600, 260], [660, 320], [700, 400], [660, 480], [560, 520], [480, 580], [520, 660], [620, 690], [660, B]],
    ],

  },

  /** Losheim Gap: the armoured corridor runs west to east between the wooded ridges. */
  'wall-12': {
    flow: 'LR',
    lanes: [
      [[L, 200], [120, 220], [250, 280], [370, 340], [480, 380]],
      [[L, 560], [120, 540], [250, 490], [370, 430], [480, 380]],
    ].map((l) => [...l, [600, 380], [720, 330], [840, 350], [960, 420], [1080, 430], [1190, 380], [R, 370]] as XY[]),
  },

  /** Malmedy: two winter lanes climb from the south and cross at the crossroads. */
  'wall-13': {
    flow: 'BT',
    lanes: [
      [[320, B], [340, 640], [420, 560], [540, 470], [640, 400], [740, 330], [860, 250], [940, 160], [960, 60], [960, T]],
      [[960, B], [940, 640], [860, 560], [740, 470], [640, 400], [540, 330], [420, 250], [340, 160], [320, 60], [320, T]],
    ],
  },

  /** Houffalize: the Allies come in from the east and switch back down the ridge westward. */
  'wall-14': {
    flow: 'RL',
    lanes: [
      [[R, 190], [1180, 210], [1060, 250], [960, 310]],
      [[R, 520], [1180, 500], [1060, 440], [960, 380]],
    ].map((l) => [...l, [900, 346], [780, 330], [640, 300], [520, 330], [480, 410], [560, 480], [620, 560], [540, 620], [400, 600], [260, 560], [140, 580], [L, 576]] as XY[]),
    bluffs: [[[-220, 212], [200, 222], [480, 206], [760, 220], [1050, 208], [1520, 220]]],
  },

  /** Ardennes Retreat Line: down from the north, split south to Wiltz or east to the Our. */
  'wall-15': {
    flow: 'DUAL',
    lanes: [
      [[560, T], [570, 70], [480, 140], [520, 220], [620, 270], [560, 330], [500, 400], [420, 460], [320, 500], [300, 580], [380, 640], [500, 640], [580, 680], [600, B]],
      [[560, T], [570, 70], [480, 140], [520, 220], [620, 270], [560, 330], [640, 390], [660, 470], [740, 520], [860, 500], [980, 450], [1100, 460], [1200, 430], [R, 430]],
    ],

  },
  // THEATER 4 — THE RHINE (industrial / Westwall; only Remagen and the Roer carry water) --

  /** Siegfried Line: two southern lanes thread the dragon's-teeth belt and climb north. */
  'push-16': {
    flow: 'BT',
    lanes: [
      [[360, B], [370, 650], [430, 570], [540, 520], [640, 470]],
      [[960, B], [940, 650], [860, 580], [750, 520], [640, 470]],
    ].map((l) => [...l, [640, 400], [560, 330], [580, 250], [700, 200], [820, 150], [820, 70], [800, T]] as XY[]),
  },

  /** Aachen: in from the west through the old town, out east to Würselen or south to the station. */
  'push-17': {
    flow: 'DUAL',
    lanes: [
      [[L, 330], [110, 340], [240, 310], [380, 290], [500, 330], [580, 400], [690, 360], [800, 290], [930, 270], [1060, 300], [1180, 286], [R, 286]],
      [[L, 330], [110, 340], [240, 310], [380, 290], [500, 330], [580, 400], [660, 480], [780, 520], [900, 540], [1010, 590], [1040, 660], [1000, 710], [990, B]],
    ],
  },

  /** Remagen: two approaches from the north merge on the Ludendorff bridge and drive south off the bank. */
  'push-18': {
    flow: 'TB',
    lanes: [
      [[420, T], [430, 70], [500, 150], [590, 210], [640, 270]],
      [[900, T], [880, 70], [790, 150], [690, 210], [640, 270]],
    ].map((l) => [...l, [640, 330], [642, 470], [680, 520], [790, 530], [900, 540], [950, 600], [870, 650], [720, 650], [640, 690], [630, B]] as XY[]),
    rivers: [{ w: 112, pts: [[-200, 372], [200, 384], [520, 376], [840, 386], [1160, 374], [1500, 382]] }],
  },

  /** Ruhr Pocket: two eastern roads cross the rail yard and merge westward through the factory district. */
  'push-19': {
    flow: 'RL',
    lanes: [
      [[R, 200], [1180, 220], [1060, 280], [940, 340], [820, 370]],
      [[R, 560], [1180, 540], [1060, 470], [940, 410], [820, 370]],
    ].map((l) => [...l, [700, 350], [580, 296], [460, 316], [370, 400], [250, 430], [130, 404], [L, 404]] as XY[]),
  },

  /** The Final Stronghold: in from the west through the inner ring, out east to the bunker or south to the station. */
  'push-20': {
    flow: 'DUAL',
    lanes: [
      [[L, 420], [110, 410], [220, 460], [330, 430], [400, 350], [480, 300], [560, 320], [680, 280], [800, 240], [930, 250], [1040, 300], [1150, 280], [R, 276]],
      [[L, 420], [110, 410], [220, 460], [330, 430], [400, 350], [480, 300], [560, 320], [620, 400], [740, 420], [860, 400], [980, 430], [1050, 520], [1010, 620], [990, 700], [990, B]],
    ],
  },

  /** Hürtgen bunker complex: two forest roads from the west converge on the casemate line and run east. */
  'wall-16': {
    flow: 'LR',
    lanes: [
      [[L, 190], [120, 206], [250, 260], [360, 330], [470, 380]],
      [[L, 570], [120, 556], [250, 500], [360, 430], [470, 380]],
    ].map((l) => [...l, [590, 400], [700, 460], [820, 440], [920, 370], [1030, 330], [1150, 350], [R, 344]] as XY[]),
  },

  /** Roer Dam: down from the north over the dam crest, then west to Schmidt or south to Düren. */
  'wall-17': {
    flow: 'DUAL',
    lanes: [
      [[640, T], [638, 60], [640, 150], [640, 262], [600, 326], [500, 370], [400, 390], [300, 360], [240, 300], [140, 300], [60, 340], [L, 340]],
      [[640, T], [638, 60], [640, 150], [640, 262], [600, 326], [600, 420], [500, 480], [380, 490], [280, 540], [290, 620], [370, 670], [400, 710], [400, B]],
    ],
    rivers: [{ w: 84, pts: [[-200, 196], [200, 204], [520, 198], [840, 206], [1160, 196], [1500, 204]] }],
  },

  /** Westwall: two lanes climb from the south through the teeth belt and the terraced bunker line. */
  'wall-18': {
    flow: 'BT',
    lanes: [
      [[300, B], [320, 650], [400, 580], [520, 540], [620, 500]],
      [[1000, B], [980, 650], [900, 580], [760, 540], [620, 500]],
    ].map((l) => [...l, [640, 420], [740, 360], [760, 280], [660, 220], [560, 160], [580, 80], [600, T]] as XY[]),
    bluffs: [[[-220, 452], [200, 440], [480, 456], [800, 444], [1100, 458], [1520, 446]]],
  },

  /** Seelow Heights: Soviet-style massed armour comes in from the east and climbs the terraces westward. */
  'wall-19': {
    flow: 'RL',
    lanes: [
      [[R, 150], [1180, 160], [1060, 210], [960, 290], [860, 360]],
      [[R, 620], [1180, 610], [1060, 540], [960, 450], [860, 360]],
    ].map((l) => [...l, [760, 400], [620, 430], [480, 410], [420, 340], [480, 280], [400, 220], [270, 240], [150, 300], [60, 300], [L, 304]] as XY[]),
    bluffs: [
      [[-220, 252], [200, 244], [520, 258], [840, 246], [1160, 256], [1520, 248]],
      [[-220, 526], [200, 534], [520, 520], [840, 532], [1160, 522], [1520, 530]],
    ],
  },

  /** Berlin inner ring: down from the north through the ruins, split south to the Chancellery or east to the Spree. */
  'wall-20': {
    flow: 'DUAL',
    lanes: [
      [[560, T], [570, 60], [460, 110], [380, 170], [440, 240], [560, 250], [660, 200], [760, 230], [720, 300], [600, 350], [520, 420], [400, 450], [300, 500], [290, 580], [380, 640], [500, 660], [580, 700], [590, B]],
      [[560, T], [570, 60], [460, 110], [380, 170], [440, 240], [560, 250], [660, 200], [760, 230], [720, 300], [600, 350], [680, 420], [780, 450], [880, 420], [980, 380], [1100, 400], [1200, 390], [R, 390]],
    ],
  },
};
