import { BRICK, WIDTH } from './constants.js';

// 字形座標以 42 × 16 的磚塊繪製。
const BRICK_SCALE_X = BRICK.width / 42;
const BRICK_SCALE_Y = BRICK.height / 16;

// 每點為 [x, y, 僅限普通磚]。
const giraffeLetters = [
  [ // G
    [21, 0], [65, 0], [7, 19], [83, 19], [0, 38], [0, 57], [0, 76],
    [43, 76], [86, 76], [0, 95], [86, 95], [7, 114], [81, 114],
    [21, 133], [65, 133],
  ],
  [ // i
    [0, 21, true], [0, 57], [0, 76], [0, 95], [0, 114], [0, 133],
  ],
  [ // r
    [1, 57], [44, 61, true], [0, 76], [0, 95], [0, 114], [0, 133],
  ],
  [ // a
    [14, 57], [58, 57], [60, 76, true], [11, 95], [55, 95],
    [0, 114], [60, 114], [8, 133], [60, 133],
  ],
  [ // f
    [29, 0, true], [16, 19], [11, 38], [0, 57], [43, 57, true],
    [11, 76], [11, 95], [11, 114], [11, 133],
  ],
  [ // f
    [29, 0, true], [16, 19], [11, 38], [0, 57], [43, 57, true],
    [11, 76], [11, 95], [11, 114], [11, 133],
  ],
  [ // e
    [12, 57, true], [56, 57, true], [0, 76], [58, 76], [0, 95], [44, 95],
    [0, 114], [12, 133], [56, 133],
  ],
];

const xmasLetters = [
  [ // X
    [0, 0, true], [106, 0, true], [10, 18], [96, 18],
    [20, 36], [86, 36], [30, 54], [76, 54], [53, 72, true],
    [30, 90], [76, 90], [20, 108], [86, 108], [10, 126], [96, 126],
    [0, 144, true], [106, 144, true],
  ],
  [ // m
    [23, 47, true], [92, 47, true],
    [5, 66, true], [57, 66, true], [111, 66, true],
    [0, 86], [57, 86], [116, 86], [0, 106], [57, 106], [116, 106],
    [0, 125], [57, 125], [116, 125], [0, 144], [57, 144], [116, 144],
  ],
  [ // a
    [13, 54], [57, 54, true], [65, 72, true], [10, 90], [54, 90],
    [0, 108], [65, 108], [0, 126], [65, 126], [10, 144], [65, 144],
  ],
  [ // s
    [15, 54, true], [59, 54, true], [3, 72], [13, 90], [57, 90],
    [64, 108], [61, 126], [10, 144, true], [54, 144, true],
  ],
];

const charityCharacters = [
  [ // 十
    [66, 0, true], [66, 18], [66, 36],
    [0, 54, true], [44, 54, true], [88, 54, true], [132, 54, true],
    [66, 72], [66, 90], [66, 108], [66, 126], [66, 144, true],
  ],
  [ // 方
    [55, 0, true], [0, 36, true], [44, 36], [88, 36, true],
    [43, 54], [43, 72], [87, 72, true], [31, 90], [90, 90],
    [20, 108], [88, 108], [10, 126], [81, 126], [0, 144], [61, 144, true],
  ],
  [ // 五
    [3, 0, true], [46, 0, true], [89, 0, true], [49, 18], [46, 36], [43, 54],
    [0, 72, true], [43, 72, true], [90, 72, true], [43, 90], [90, 90, true],
    [32, 108], [85, 108], [22, 126], [81, 126],
    [0, 144, true], [45, 144, true], [90, 144, true],
  ],
  [ // 甲
    [0, 0, true], [44, 0, true], [88, 0, true], [132, 0, true],
    [0, 19], [66, 19], [132, 19], [0, 38], [66, 38], [132, 38],
    [0, 57, true], [44, 57, true], [88, 57, true], [132, 57, true],
    [0, 76], [66, 76], [132, 76], [0, 95], [66, 95], [132, 95],
    [0, 114, true], [44, 114, true], [88, 114, true], [132, 114, true],
    [66, 132, true], [66, 150, true],
  ],
];

function centerSlots(slots) {
  const left = Math.min(...slots.map(({ x }) => x));
  const right = Math.max(...slots.map(({ x, width }) => x + width));
  const offset = (WIDTH - left - right) / 2;
  return slots.map((slot) => ({ ...slot, x: slot.x + offset }));
}

function wordSlots(letters, spacing, top) {
  let left = 0;
  const slots = letters.flatMap((positions, index) => {
    const glyph = positions.map(([x, y, standardOnly]) => ({
      x: left + x * BRICK_SCALE_X, y: top + y * BRICK_SCALE_Y, ...BRICK, cell: index, standardOnly,
    }));
    const right = Math.max(...glyph.map(({ x, width }) => x + width));
    left = right + (spacing[index] ?? 0) * BRICK_SCALE_X;
    return glyph;
  });
  return centerSlots(slots).sort((a, b) => a.y - b.y || a.x - b.x);
}

const commonSpecials = 'BBB???HHHHHHIITTSPW';
const snowStyles = ['bare', 'double', 'left', 'right'];
export const layouts = [
  {
    name: 'Xmas',
    slots: wordSlots(xmasLetters, [37, 37, 37], 53),
    clearBonus: 1000,
    specials: commonSpecials,
    palette: ['cranberry', 'pistachio', 'gold', 'cranberry'],
  },
  {
    name: 'Giraffe',
    // r 與 a 最寬處錯開，可縮短字距。
    slots: wordSlots(giraffeLetters, [7, 7, -7, 7, 7, 7], 60),
    clearBonus: 1500,
    specials: commonSpecials,
    palette: ['cranberry', 'gold', 'pistachio', 'almond', 'terracotta', 'plum', 'pistachio'],
  },
  {
    name: '十方　五甲',
    slots: wordSlots(charityCharacters, [9, 24, 9], 53),
    clearBonus: 2000,
    specials: 'BBBB????HHHHHHIITTSPW',
    palette: ['gold', 'gold', 'pistachio', 'pistachio'],
  },
];

export const LEVELS = layouts.length;
export const LEVEL_NAMES = layouts.map(({ name }) => name);

const BRICK_KINDS = {
  B: 'extra-ball', '?': 'buff', H: 'hard', I: 'invisible', T: 'tnt',
  S: 'shrink', P: 'shield', W: 'barrier',
};

const SHIELD_NEIGHBOR_GAP = 8;

function shuffle(items) {
  for (let index = items.length - 1; index > 0; index -= 1) {
    const other = Math.floor(Math.random() * (index + 1));
    [items[index], items[other]] = [items[other], items[index]];
  }
  return items;
}

function placeSpecialBricks(slots, specials) {
  const candidates = shuffle(slots.filter(({ standardOnly }) => !standardOnly));
  const top = Math.min(...slots.map(slot => slot.y));
  const span = Math.max(...slots.map(slot => slot.y)) - top;
  const heartSlot = candidates.find(slot => slot.y >= top + 0.2 * span && slot.y <= top + 0.5 * span)
    ?? candidates.reduce((best, slot) =>
      Math.abs(slot.y - top - 0.35 * span) < Math.abs(best.y - top - 0.35 * span) ? slot : best);
  const selected = new Set([heartSlot]);
  const paired = new Set();

  // 先放單顆特殊磚，再允許相鄰兩顆。
  for (const maxNeighbors of [0, 1]) {
    for (const slot of candidates) {
      if (selected.size === specials.length + 1) break;
      if (selected.has(slot)) continue;
      const neighbors = [...selected].filter((other) => areBrickNeighbors(slot, other, 1));
      if (neighbors.length > maxNeighbors || neighbors.some((other) => paired.has(other))) continue;
      selected.add(slot);
      if (neighbors.length === 1) paired.add(slot).add(neighbors[0]);
    }
  }

  // 密集關卡仍優先滿足特殊磚數量。
  const placements = [...selected].filter((slot) => slot !== heartSlot)
    .concat(candidates.filter((slot) => !selected.has(slot)));
  const kinds = new Map(shuffle([...specials]).map((code, index) => [placements[index], BRICK_KINDS[code]]));
  kinds.set(heartSlot, 'heart');
  return kinds;
}

export function makeBricks(level, widthScale) {
  const { slots, palette, specials } = layouts[level - 1];
  const kinds = placeSpecialBricks(slots, specials);
  const snowBySlot = shuffle(slots.map((_, index) => snowStyles[index % snowStyles.length]));

  return slots.map((slot, index) => {
    const { cell, standardOnly, ...bounds } = slot;
    const kind = kinds.get(slot) ?? 'standard';
    return {
      ...bounds,
      x: bounds.x * widthScale,
      width: bounds.width * widthScale,
      kind,
      paint: palette?.[cell],
      snow: snowBySlot[index],
      hitsLeft: kind === 'hard' ? 2 : 1,
      points: 30,
      active: true,
    };
  });
}

export function areBrickNeighbors(a, b, widthScale) {
  const gapX = Math.max(a.x - b.x - b.width, b.x - a.x - a.width);
  const gapY = Math.max(a.y - b.y - b.height, b.y - a.y - a.height);
  return gapX <= SHIELD_NEIGHBOR_GAP * BRICK_SCALE_X * widthScale
    && gapY <= SHIELD_NEIGHBOR_GAP * BRICK_SCALE_Y;
}
