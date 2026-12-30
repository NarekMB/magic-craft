//! Magic Craft block and item ids used by game rules. Tables live in recipes.rs, generated from the web client.
pub use crate::recipes::*;
macro_rules! ids { ($($n:ident = $v:expr;)*) => { $(pub const $n: u8 = $v;)* } }
ids! {
    AIR = 0; GRASS = 1; DIRT = 2; STONE = 3; SAND = 4; SNOWGRASS = 5; OAK = 6; OAK_LEAF = 7;
    WATER = 9; BEDROCK = 10; COAL_ORE = 11; COPPER_ORE = 12; IRON_ORE = 13; CRYSTAL_ORE = 14;
    GLOWCAP = 15; TABLE = 17; FURNACE = 18; BUSH = 22; SANDSTONE = 23; TALLGRASS = 28; RED = 29; YELLOW = 30;
    PINE = 31; PINE_LEAF = 32; BIRCH = 33; BIRCH_LEAF = 34; CACTUS = 37; GRAVEL = 38; BASALT = 39; LAVA = 40;
    CLAY = 41; WOOL = 44; SNOW = 50; RAW_MEAT = 73; GLOOM_DUST = 77; PEARL = 78;
    // Tools: 80 + tier * 4 + kind (0 pickaxe, 1 axe, 2 sword, 3 shovel)
    TOOLS = 80; TOOLS_END = 100;
    // Armor: 100 + tier * 4 + piece (0 helmet, 1 chestplate, 2 leggings, 3 boots)
    ARMOR = 100; ITEMS_END = 112;
}
pub fn is_liquid(b: u8) -> bool { b == WATER || b == LAVA }
pub fn passable(b: u8) -> bool { matches!(b, AIR | GLOWCAP | 16 | BUSH | TALLGRASS | RED | YELLOW) }
pub fn hardness(b: u8) -> (u16, u8, u8) { *HARDNESS.get(b as usize).unwrap_or(&(60, 9, 0)) }
/// Is this item allowed in armor slot i? Empty is always fine.
pub fn wearable(item: u8, i: usize) -> bool { item == 0 || ((ARMOR..ITEMS_END).contains(&item) && (item - ARMOR) as usize % 4 == i) }
pub fn max_stack(i: u8) -> u8 { if i >= TOOLS { 1 } else { 64 } }

/// Does this 3x3 crafting grid form the recipe? Shapes may sit anywhere and may be mirrored.
/// Returns whether it needs a crafting table (anything larger than 2x2).
pub fn match_recipe(r: &Recipe, g: &[u8; 9]) -> Option<bool> {
    let (mut x0, mut y0, mut x1, mut y1, mut n) = (3usize, 3usize, 0usize, 0usize, 0usize);
    for i in 0..9 {
        if g[i] == 0 { continue; }
        n += 1;
        x0 = x0.min(i % 3); x1 = x1.max(i % 3);
        y0 = y0.min(i / 3); y1 = y1.max(i / 3);
    }
    if n == 0 { return None; }
    let (w, h) = (x1 - x0 + 1, y1 - y0 + 1);
    let table = w > 2 || h > 2;
    if r.w == 0 {
        let mut left = r.cells;
        for &v in g.iter().filter(|v| **v != 0) { *left.iter_mut().find(|c| **c == v)? = 0; }
        return left.iter().all(|c| *c == 0).then_some(table);
    }
    if (r.w as usize, r.h as usize) != (w, h) { return None; }
    let same = |flip: bool| (0..w * h).all(|i| {
        let x = if flip { w - 1 - i % w } else { i % w };
        fits(r.cells[i], g[(y0 + i / w) * 3 + x0 + x])
    });
    (same(false) || same(true)).then_some(table)
}
