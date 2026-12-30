//! Creatures. They walk the natural ground, so no chunk data is needed to move them.
use anchor_lang::prelude::*;
use bytemuck::{Pod, Zeroable};
use crate::{items::*, terrain::*, E};

pub const MOBS: usize = 6;
/// Woolbacks and snufflers by day and night, glooms only at night.
pub const KIND: [u8; MOBS] = [1, 1, 2, 2, 3, 3];
const LIFE: [u8; 4] = [0, 24, 30, 48];
const AREA: i32 = 4800;

#[repr(C)]
#[derive(Clone, Copy, Pod, Zeroable)]
pub struct Mob {
    pub pos: [i32; 3],
    pub yaw: i16, // milliradians, 0 faces -z
    pub kind: u8,
    pub hp: u8,
    pub hurt: u32, // slot of the last hit, or when it died
    pub bite: u32,
}

#[repr(C)]
#[derive(Clone, Copy, Pod, Zeroable)]
pub struct Herd {
    pub cx: i32,
    pub cz: i32,
    pub world: [u8; 8],
    pub slot: u64,
    pub tag: u64, // keeps the size different from a Player account
    pub mobs: [Mob; MOBS],
}
pub const HERD_LEN: usize = core::mem::size_of::<Herd>();

const _: () = assert!(HERD_LEN != crate::PLAYER_LEN);

pub fn load_herd<'a>(d: &'a mut [u8], world: &Pubkey) -> Result<&'a mut Herd> {
    require!(d.len() == HERD_LEN, E::BadAccount);
    let h: &mut Herd = bytemuck::from_bytes_mut(d);
    require!(h.world == world.to_bytes()[..8], E::BadAccount);
    Ok(h)
}

/// Eight compass directions, x256.
const WAYS: [(i32, i32); 8] = [(0, -256), (-181, -181), (-256, 0), (-181, 181), (0, 256), (181, 181), (256, 0), (181, -181)];

/// Height a creature stands at, or None for water and solid obstacles.
fn stand(seed: u32, x: i32, z: i32) -> Option<i32> {
    let (bx, bz) = (x.div_euclid(100), z.div_euclid(100));
    let h = surface(seed, bx, bz);
    (h > SEA && passable(block_at(seed, bx, h + 1, bz))).then_some((h + 1) * 100)
}

impl Herd {
    pub fn birth(&mut self, i: usize, seed: u32, salt: u32) {
        let r = hash(seed ^ salt, self.cx, 50 + i as i32, self.cz);
        let x = self.cx * AREA + 200 + (r % 4400) as i32;
        let z = self.cz * AREA + 200 + ((r >> 13) % 4400) as i32;
        let kind = KIND[i];
        let y = stand(seed, x, z);
        self.mobs[i] = Mob { pos: [x, y.unwrap_or(0), z], yaw: 0, kind, hp: if y.is_some() && kind != 3 { LIFE[kind as usize] } else { 0 }, hurt: 0, bite: 0 };
    }

    /// Returns damage dealt to the visiting player.
    pub fn roam(&mut self, seed: u32, slot: u64, unix: i64, me: &[i32; 3], alive: bool) -> u8 {
        let dt = slot.saturating_sub(self.slot).min(60) as i32;
        if dt < 15 { return 0; }
        self.slot = slot;
        let now = slot as u32;
        let night = unix.rem_euclid(1200) > 620;
        let (lo, hi) = ([self.cx * AREA, self.cz * AREA], [(self.cx + 1) * AREA, (self.cz + 1) * AREA]);
        let mut harm = 0u8;
        for i in 0..MOBS {
            let m = self.mobs[i];
            if m.hp == 0 {
                // Return after a minute, never right next to the player.
                if now.wrapping_sub(m.hurt) < 6000 && m.hurt != 0 || (m.kind == 3 && !night) { continue; }
                self.birth(i, seed, now | 1);
                let n = &mut self.mobs[i];
                n.hurt = now.saturating_sub(5000).max(1);
                let far = (n.pos[0] - me[0]).abs().max((n.pos[2] - me[2]).abs()) > 1000;
                if n.kind == 3 && n.pos[1] > 0 && far { n.hp = LIFE[3]; }
                if !far { n.hp = 0; }
                continue;
            }
            let m = &mut self.mobs[i];
            if m.kind == 3 && !night { m.hp = 0; m.hurt = now; continue; }
            let (dx, dz) = (me[0] - m.pos[0], me[2] - m.pos[2]);
            let (gap, dy) = (dx.abs().max(dz.abs()), (me[1] - m.pos[1]).abs());
            let scared = m.kind != 3 && m.hurt > 0 && now.wrapping_sub(m.hurt) < 400;
            let hunting = m.kind == 3 && alive && gap < 1600 && dy < 800;
            let beat = hash(seed ^ i as u32, self.cx, (slot / 250) as i32, self.cz);
            let speed = if scared { 4 } else if hunting { 3 } else if beat & 3 == 0 { 1 } else { 0 };
            if hunting && gap < 130 && dy < 200 {
                if now.wrapping_sub(m.bite) > 100 { m.bite = now; harm = harm.saturating_add(9); }
                continue;
            }
            if speed == 0 { continue; }
            let way = if scared || hunting {
                let (tx, tz) = if scared { (-dx as i64, -dz as i64) } else { (dx as i64, dz as i64) };
                (0..8).max_by_key(|w| WAYS[*w].0 as i64 * tx + WAYS[*w].1 as i64 * tz).unwrap()
            } else { ((beat >> 4) & 7) as usize };
            // Try straight on, then either side.
            for turn in [0usize, 1, 7, 2, 6] {
                let w = (way + turn) & 7;
                let (x, z) = (m.pos[0] + ((WAYS[w].0 * speed * dt) >> 8), m.pos[2] + ((WAYS[w].1 * speed * dt) >> 8));
                if x < lo[0] || z < lo[1] || x >= hi[0] || z >= hi[1] { continue; }
                if let Some(y) = stand(seed, x, z) {
                    if (y - m.pos[1]).abs() > 110 { continue; }
                    m.pos = [x, y, z];
                    m.yaw = (w as i32 * 785) as i16;
                    break;
                }
            }
        }
        harm
    }

    pub fn hit(&mut self, i: usize, me: &[i32; 3], dmg: u8, slot: u64) -> Result<Option<[(u8, u16); 2]>> {
        let m = self.mobs.get_mut(i).ok_or(E::BadAccount)?;
        require!(m.hp > 0, E::NothingThere);
        let gap: i64 = (0..3).map(|a| (me[a] as i64 - m.pos[a] as i64).pow(2)).sum();
        require!(gap <= 550 * 550, E::OutOfReach);
        m.hp = m.hp.saturating_sub(dmg);
        m.hurt = slot as u32;
        if m.hp > 0 { return Ok(None); }
        Ok(Some(match m.kind { 1 => [(WOOL, 1), (RAW_MEAT, 1)], 2 => [(RAW_MEAT, 2), (AIR, 0)], _ => [(GLOOM_DUST, 1), (PEARL, 1)] }))
    }
}
