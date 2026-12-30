//! Magic Craft terrain. Integer-only so the browser can compute exactly the same world.
use crate::items::*;

pub const HEIGHT: i32 = 128;
pub const SEA: i32 = 42;

pub fn hash(seed: u32, x: i32, y: i32, z: i32) -> u32 {
    let mut h = seed ^ (x as u32).wrapping_mul(0x9E37_79B1);
    h = (h ^ (h >> 15)).wrapping_mul(0x85EB_CA77) ^ (y as u32).wrapping_mul(0xC2B2_AE3D);
    h = (h ^ (h >> 13)).wrapping_mul(0x27D4_EB2F) ^ (z as u32).wrapping_mul(0x1656_67B1);
    h = (h ^ (h >> 16)).wrapping_mul(0x9E37_79B1);
    h ^ (h >> 15)
}

/// Eased position inside a cell, 0..=256.
fn ease(r: i32, size: i32) -> i32 {
    let t = r * 256 / size;
    (t * t * (768 - 2 * t)) >> 16
}
fn mix(a: i32, b: i32, t: i32) -> i32 { a + (((b - a) * t) >> 8) }

pub fn noise2(seed: u32, x: i32, z: i32, size: i32) -> i32 {
    let (cx, cz) = (x.div_euclid(size), z.div_euclid(size));
    let (tx, tz) = (ease(x.rem_euclid(size), size), ease(z.rem_euclid(size), size));
    let v = |a: i32, b: i32| (hash(seed, cx + a, 0, cz + b) >> 24) as i32;
    mix(mix(v(0, 0), v(1, 0), tx), mix(v(0, 1), v(1, 1), tx), tz)
}

pub fn noise3(seed: u32, x: i32, y: i32, z: i32, size: i32) -> i32 {
    let (cx, cy, cz) = (x.div_euclid(size), y.div_euclid(size), z.div_euclid(size));
    let tx = ease(x.rem_euclid(size), size);
    let ty = ease(y.rem_euclid(size), size);
    let tz = ease(z.rem_euclid(size), size);
    let v = |a: i32, b: i32, c: i32| (hash(seed, cx + a, cy + b, cz + c) >> 24) as i32;
    let lo = mix(mix(v(0, 0, 0), v(1, 0, 0), tx), mix(v(0, 0, 1), v(1, 0, 1), tx), tz);
    let hi = mix(mix(v(0, 1, 0), v(1, 1, 0), tx), mix(v(0, 1, 1), v(1, 1, 1), tx), tz);
    mix(lo, hi, ty)
}

/// Rolling land with mountain ranges.
pub fn surface(seed: u32, x: i32, z: i32) -> i32 {
    let m = noise2(seed ^ 10, x, z, 128) - 140;
    24 + ((noise2(seed ^ 1, x, z, 96) * 34) >> 8)
        + ((noise2(seed ^ 2, x, z, 32) * 14) >> 8)
        + ((noise2(seed ^ 3, x, z, 11) * 4) >> 8)
        + if m > 0 { (m * (60 + (noise2(seed ^ 12, x, z, 24) >> 2))) >> 8 } else { 0 }
}

/// 0 = snowfields, 1 = grassland and forest, 2 = desert
pub fn biome(seed: u32, x: i32, z: i32) -> u8 {
    let n = noise2(seed ^ 4, x, z, 160);
    if n < 92 { 0 } else if n > 164 { 2 } else { 1 }
}

/// One tree candidate per 7x7 cell, so a canopy never crosses cells.
fn tree(seed: u32, x: i32, y: i32, z: i32) -> u8 {
    let (cx, cz) = (x.div_euclid(7), z.div_euclid(7));
    let r = hash(seed ^ 5, cx, 1, cz);
    if r & 3 == 0 { return AIR; }
    let tx = cx * 7 + 2 + ((r >> 4) % 3) as i32;
    let tz = cz * 7 + 2 + ((r >> 8) % 3) as i32;
    let b = biome(seed, tx, tz);
    if b == 2 || (b == 0 && r & 4 == 0) { return AIR; }
    // Forests and open meadows alternate.
    if b == 1 && r & 0x700 != 0 && noise2(seed ^ 11, tx, tz, 64) < 118 { return AIR; }
    let base = surface(seed, tx, tz);
    if base <= SEA + 1 || base > 82 { return AIR; }
    let pine = b == 0;
    let birch = !pine && (r >> 16) & 3 == 0;
    let top = base + if pine { 6 } else { 4 } + ((r >> 12) % 3) as i32;
    if x == tx && z == tz && y > base && y <= top { return if pine { PINE } else if birch { BIRCH } else { OAK }; }
    let (dx, dy, dz) = ((x - tx).abs(), y - top, (z - tz).abs());
    let (sum, wide) = (dx + dz, dx.max(dz));
    let leaf = if pine {
        match dy { 2 => sum == 0, 1 | -1 => sum <= 1, 0 => sum <= 1, -2 | -4 => wide <= 2 && sum <= 3, -3 => sum <= 1, _ => false }
    } else {
        match dy { 1 => sum <= 1, 0 => wide <= 1, -1 | -2 => wide <= 2 && sum <= 3, _ => false }
    };
    if !leaf { AIR } else if pine { PINE_LEAF } else if birch { BIRCH_LEAF } else { OAK_LEAF }
}

fn cave(seed: u32, x: i32, y: i32, z: i32) -> bool {
    (noise3(seed ^ 7, x, y, z, 18) - 128).abs() < 13 && (noise3(seed ^ 8, x, y, z, 18) - 128).abs() < 13
}

pub fn block_at(seed: u32, x: i32, y: i32, z: i32) -> u8 {
    if y < 0 || y >= HEIGHT { return AIR; }
    if y == 0 { return BEDROCK; }
    let h = surface(seed, x, z);
    let b = biome(seed, x, z);
    if y > h {
        if y <= SEA { return WATER; }
        if y < h + 24 { let t = tree(seed, x, y, z); if t != AIR { return t; } }
        if h > SEA + 1 && y <= h + 3 {
            let r = hash(seed ^ 6, x, 2, z) & 1023;
            if b == 2 { return if r < 5 && y <= h + 2 + (r & 1) as i32 { CACTUS } else { AIR }; }
            if y > h + 1 || h > 78 { return AIR; }
            if b == 1 {
                return match r { 0..=11 => BUSH, 12..=199 => TALLGRASS, 200..=214 => RED, 215..=229 => YELLOW, 1019..=1023 => GLOWCAP, _ => AIR };
            }
            return match r { 0..=29 => TALLGRASS, 1013..=1023 => GLOWCAP, _ => AIR };
        }
        return AIR;
    }
    // Winding caves where two noise fields cross; sealed under water, lava at the bottom.
    if y > 3 && (h > SEA + 2 || y < h - 5) && cave(seed, x, y, z) {
        if y <= 9 { return LAVA; }
        if y < h - 6 && hash(seed ^ 13, x, y, z) & 31 == 0 && !cave(seed, x, y - 1, z) { return GLOWCAP; }
        return AIR;
    }
    if y == h {
        if h <= SEA + 1 {
            if h < SEA {
                let c = noise2(seed ^ 14, x, z, 9);
                if c > 175 { return CLAY; }
                if c < 70 { return GRAVEL; }
            }
            return SAND;
        }
        if b == 2 { return SAND; }
        if h > 92 { return SNOW; }
        if h > 80 { return STONE; }
        return if b == 0 { SNOWGRASS } else { GRASS };
    }
    if b == 2 { if y > h - 4 { return SAND; } if y > h - 9 { return SANDSTONE; } }
    else if y > h - 4 && h <= 80 { return DIRT; }
    // Ores form small clusters on a 2-block grid.
    let r = hash(seed ^ 9, x >> 1, y >> 1, z >> 1) & 1023;
    if r < 14 { return COAL_ORE; }
    if r < 26 && y < 60 { return COPPER_ORE; }
    if r < 46 && y < 54 { return IRON_ORE; }
    if r < 51 && y < 18 { return CRYSTAL_ORE; }
    if r > 1015 { return GRAVEL; }
    if y < 20 { BASALT } else { STONE }
}
