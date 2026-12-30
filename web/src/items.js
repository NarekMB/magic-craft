// Single source of truth for blocks, items and recipes. `npm run gen` writes program/src/recipes.rs from this file.
export const NAMES = { 1: 'Grass', 2: 'Dirt', 3: 'Stone', 4: 'Sand', 5: 'Snowy Grass', 6: 'Oak Log', 7: 'Oak Leaves', 8: 'Oak Planks', 9: 'Water', 10: 'Bedrock', 11: 'Coal Ore', 12: 'Copper Ore', 13: 'Iron Ore', 14: 'Crystal Ore', 15: 'Glowcap', 16: 'Torch', 17: 'Crafting Table', 18: 'Furnace', 19: 'Cobblestone', 20: 'Glass', 21: 'Stone Bricks', 22: 'Berry Bush', 23: 'Sandstone', 24: 'Copper Block', 25: 'Iron Block', 26: 'Crystal Block', 27: 'Thatch',
  28: 'Tall Grass', 29: 'Red Flower', 30: 'Yellow Flower', 31: 'Pine Log', 32: 'Pine Leaves', 33: 'Birch Log', 34: 'Birch Leaves', 35: 'Pine Planks', 36: 'Birch Planks', 37: 'Cactus', 38: 'Gravel', 39: 'Basalt', 40: 'Lava', 41: 'Clay', 42: 'Bricks', 43: 'Mossy Stone', 44: 'White Wool', 45: 'Red Wool', 46: 'Yellow Wool', 47: 'Teal Wool', 48: 'Basalt Bricks', 49: 'Crystal Lamp', 50: 'Snow Block', 51: 'Coal Block', 52: 'Bookshelf', 53: 'Oak Beam', 54: 'Smooth Stone', 55: 'Iron Plating', 56: 'Iron Lantern', 57: 'Iron Grate', 58: 'Copper Tiles',
  64: 'Stick', 65: 'Coal', 66: 'Copper Ingot', 67: 'Iron Ingot', 68: 'Crystal', 69: 'Berries', 70: 'Berry Pie', 71: 'Raw Copper', 72: 'Raw Iron', 73: 'Raw Meat', 74: 'Cooked Meat', 75: 'Clay Ball', 76: 'Brick', 77: 'Gloom Dust', 78: 'Gloom Pearl' };
export const KINDS = ['Pickaxe', 'Axe', 'Sword', 'Shovel'];
['Wooden', 'Stone', 'Copper', 'Iron', 'Crystal'].forEach((m, t) => KINDS.forEach((k, i) => { NAMES[80 + t * 4 + i] = `${m} ${k}`; }));
export const PIECES = ['Helmet', 'Chestplate', 'Leggings', 'Boots'];
['Copper', 'Iron', 'Crystal'].forEach((m, t) => PIECES.forEach((k, i) => { NAMES[100 + t * 4 + i] = `${m} ${k}`; }));
export const isArmor = i => i >= 100 && i < 112;
export const piece = i => (i - 100) % 4;
/** Each point stops 4% of the damage from creatures and players. */
export const DEFENCE = [1, 3, 2, 1, 2, 6, 5, 2, 3, 8, 6, 3];
export const guard = armor => armor.reduce((n, i) => n + (isArmor(i) ? DEFENCE[i - 100] : 0), 0);
export const LAST_BLOCK = 58;
export const LIQUID = new Set([9, 40]);
export const isBlock = i => i > 0 && i <= LAST_BLOCK && ![9, 10, 40].includes(i);
export const isTool = i => i >= 80 && i < 100;
export const FOOD = { 69: 12, 70: 45, 73: 12, 74: 40 };
export const maxStack = i => i >= 80 ? 1 : 64;
export const SMALL = new Set([15, 16, 22, 28, 29, 30, 56]);
export const LEAVES = new Set([7, 32, 34]);
export const CLEAR = new Set([0, 9, 20, 40, 57, ...SMALL, ...LEAVES]);
export const PASS = new Set([0, 9, 40, ...SMALL]);
export const GLOW = { 15: 7, 16: 12, 26: 6, 40: 10, 49: 14, 56: 14 };
/** [slots by hand (100 = 1 second), tool kind that helps, minimum tier for a drop] */
export function hardness(b) {
  if ([28, 29, 30, 16].includes(b)) return [5, 9, 0];
  if ([7, 32, 34, 15, 22].includes(b)) return [30, 9, 0];
  if ([20, 27, 49, 56].includes(b)) return [40, 9, 0];
  if ([44, 45, 46, 47, 37].includes(b)) return [60, 9, 0];
  if ([1, 2, 4, 5, 38, 41, 50].includes(b)) return [70, 3, 0];
  if ([6, 8, 17, 31, 33, 35, 36, 52, 53].includes(b)) return [200, 1, 0];
  if ([12, 24, 55, 57, 58].includes(b)) return [500, 0, 2];
  if ([13, 25].includes(b)) return [600, 0, 2];
  if ([14, 26].includes(b)) return [800, 0, 4];
  if (b === 39 || b === 48) return [550, 0, 1];
  return [400, 0, 1];
}
export const DROPS = { 1: 2, 5: 2, 3: 19, 11: 65, 12: 71, 13: 72, 14: 68, 22: 69, 7: 0, 32: 0, 34: 0, 20: 0, 28: 0 };
/** Any-of groups usable in shaped recipes. */
export const GROUPS = { 200: [8, 35, 36], 201: [19, 39] };
export const fits = (want, have) => want === have || !!GROUPS[want]?.includes(have);
const P = 200, C = 201, S = 64;
const shaped = (out, n, ...rows) => ({ out, n, w: rows[0].length, h: rows.length, cells: rows.flat() });
const mixed = (out, n, ...cells) => ({ out, n, w: 0, h: 0, cells: cells.sort((a, b) => a - b) });
const full = m => [[m, m, m], [m, m, m], [m, m, m]], four = m => [[m, m], [m, m]];
export const RECIPES = [
  shaped(8, 4, [6]), shaped(35, 4, [31]), shaped(36, 4, [33]), shaped(S, 4, [P], [P]), shaped(17, 1, ...four(P)),
  shaped(16, 4, [65], [S]), shaped(16, 2, [15], [S]), shaped(18, 1, [C, C, C], [C, 0, C], [C, C, C]),
  shaped(21, 4, ...four(3)), shaped(48, 4, ...four(39)), shaped(23, 1, ...four(4)), shaped(42, 1, ...four(76)), shaped(41, 1, ...four(75)), shaped(27, 2, ...four(28)),
  shaped(24, 1, ...full(66)), shaped(25, 1, ...full(67)), shaped(26, 1, ...full(68)), shaped(51, 1, ...full(65)),
  mixed(66, 9, 24), mixed(67, 9, 25), mixed(68, 9, 26), mixed(65, 9, 51), mixed(75, 4, 41),
  mixed(70, 1, 69, 69, 69), mixed(43, 1, 19, 28), mixed(45, 1, 44, 29), mixed(46, 1, 44, 30), mixed(47, 1, 44, 15),
  shaped(49, 1, [77, 68, 77], [68, 16, 68], [77, 68, 77]), shaped(52, 1, [P, P, P], [28, 28, 28], [P, P, P]), shaped(53, 3, [6, 6], [6, 6]), shaped(44, 1, [28, 28, 28], [28, 77, 28], [28, 28, 28]),
  shaped(55, 4, [67, 3], [3, 67]), shaped(56, 2, [67], [16], [67]), shaped(57, 4, ...four(67)), shaped(58, 4, ...four(66)),
  ...[66, 67, 68].flatMap((m, t) => [shaped(100 + t * 4, 1, [m, m, m], [m, 0, m]), shaped(101 + t * 4, 1, [m, 0, m], [m, m, m], [m, m, m]), shaped(102 + t * 4, 1, [m, m, m], [m, 0, m], [m, 0, m]), shaped(103 + t * 4, 1, [m, 0, m], [m, 0, m])]),
  ...[P, C, 66, 67, 68].flatMap((m, t) => [
    shaped(80 + t * 4, 1, [m, m, m], [0, S, 0], [0, S, 0]), shaped(81 + t * 4, 1, [m, m], [m, S], [0, S]),
    shaped(82 + t * 4, 1, [m], [m], [S]), shaped(83 + t * 4, 1, [m], [S], [S])]),
];
/** Furnace: input to output. */
export const SMELT = { 71: 66, 72: 67, 4: 20, 19: 3, 3: 54, 75: 76, 73: 74, 6: 65, 31: 65, 33: 65 };
/** How many items one unit of fuel smelts. */
export const FUEL = { 65: 8, 6: 2, 31: 2, 33: 2, 8: 1, 35: 1, 36: 1 };
/** Trims a 3x3 grid and finds its recipe. Same rules as match_recipe() in the program. */
export function match(grid) {
  const at = grid.map((v, i) => v ? i : -1).filter(i => i >= 0); if (!at.length) return -1;
  const xs = at.map(i => i % 3), ys = at.map(i => Math.floor(i / 3)), x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0 + 1, h = Math.max(...ys) - y0 + 1;
  const sorted = at.map(i => grid[i]).sort((a, b) => a - b);
  return RECIPES.findIndex(r => {
    if (!r.w) return sorted.length === r.cells.length && sorted.every((v, i) => v === r.cells[i]);
    if (r.w !== w || r.h !== h) return false;
    return [false, true].some(flip => r.cells.every((c, i) => fits(c, grid[(y0 + Math.floor(i / w)) * 3 + x0 + (flip ? w - 1 - i % w : i % w)])));
  });
}
export const needsTable = r => r.w > 2 || r.h > 2 || (!r.w && r.cells.length > 4);
