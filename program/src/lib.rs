use anchor_lang::prelude::*;
use bytemuck::{Pod, Zeroable};
use ephemeral_rollups_sdk::anchor::{delegate, ephemeral};
use ephemeral_rollups_sdk::consts::{EPHEMERAL_VAULT_ID, MAGIC_PROGRAM_ID};
use ephemeral_rollups_sdk::cpi::DelegateConfig;
use ephemeral_rollups_sdk::ephemeral_accounts::EphemeralAccount;

pub mod chat;
pub mod herd;
pub mod items;
pub mod recipes;
pub mod terrain;
use chat::*;
use herd::*;
use items::*;
use terrain::*;

declare_id!("16xzBz2uuGWxMLfTRWqSPkEw9u4D7LSfBnUTy6rLRhU");

pub const CHUNK_LEN: usize = 16 + 4096;
pub const SLOTS: usize = 36;

/// Positions are centimetres. Lives only on the rollup.
#[repr(C)]
#[derive(Clone, Copy, Pod, Zeroable)]
pub struct Player {
    pub owner: [u8; 32],
    pub move_slot: u64,
    pub act_slot: u64,
    pub vital_slot: u64,
    pub pos: [i32; 3],
    pub yaw: i16,
    pub pitch: i16,
    pub hp: u8,
    pub food: u8,
    pub held: u8,
    pub kind: u8, // 1 = before armor existed, 2 = current; guards against passing another account
    pub deaths: u32,
    pub name: [u8; 12],
    pub armor: [u8; 4], // helmet, chestplate, leggings, boots
    pub inv: [[u8; 2]; SLOTS], // item, count
}
pub const PLAYER_LEN: usize = core::mem::size_of::<Player>();

impl Player {
    fn give(&mut self, item: u8, n: u16) -> bool { self.add(item, n) == 0 }
    /// Adds what fits and returns how many did not.
    fn add(&mut self, item: u8, mut n: u16) -> u16 {
        if item == AIR { return 0; }
        let max = max_stack(item);
        for pass in 0..2 {
            for s in self.inv.iter_mut() {
                let fits = if pass == 0 { s[0] == item && s[1] < max } else { s[1] == 0 };
                if !fits { continue; }
                let add = n.min((max - s[1]) as u16);
                *s = [item, s[1] + add as u8];
                n -= add;
                if n == 0 { return 0; }
            }
        }
        n
    }
    /// Removes exactly n, or reports that they were not there.
    fn take(&mut self, item: u8, mut n: u16) -> bool {
        for s in self.inv.iter_mut().filter(|s| s[0] == item && s[1] > 0) {
            let t = n.min(s[1] as u16);
            s[1] -= t as u8;
            n -= t;
            if s[1] == 0 { s[0] = 0; }
        }
        n == 0
    }
    /// Damage left after armor: every point stops 4%.
    fn soak(&self, hit: u8) -> u8 {
        let points: u32 = self.armor.iter().filter(|i| (ARMOR..ITEMS_END).contains(i)).map(|i| DEFENCE[(*i - ARMOR) as usize] as u32).sum();
        ((hit as u32 * (100 - points.min(20) * 4) + 50) / 100) as u8
    }
    fn bare(&self) -> bool { self.inv.iter().all(|s| s[1] == 0) && self.armor == [0; 4] }
    fn damage(&self) -> u8 {
        let h = self.held_item();
        if (TOOLS..TOOLS_END).contains(&h) { let t = (h - TOOLS) / 4 * 5; if (h - TOOLS) % 4 == 2 { 18 + t } else { 9 + t / 2 } } else { 6 }
    }
    fn held_item(&self) -> u8 { self.inv[self.held as usize % 9][0] }
    fn reaches(&self, x: i32, y: i32, z: i32) -> bool {
        let d = |a: i32, b: i32| (a as i64 * 100 + 50 - b as i64).pow(2);
        d(x, self.pos[0]) + d(y, self.pos[1] + 160) + d(z, self.pos[2]) <= 650 * 650
    }
    /// Hunger and healing advance from elapsed rollup slots, about 100 per second.
    fn vitals(&mut self, slot: u64) {
        let ticks = (slot.saturating_sub(self.vital_slot) / 1000).min(20);
        if ticks == 0 { return; }
        self.vital_slot = slot;
        for i in 0..ticks {
            if i % 3 == 0 { self.food = self.food.saturating_sub(1); }
            if self.food > 60 { self.hp = (self.hp + 4).min(100); }
            else if self.food == 0 { self.hp = self.hp.saturating_sub(3).max(5); }
        }
    }
    fn alive(&self) -> Result<()> { require!(self.hp > 0, E::Dead); Ok(()) }
}

/// Items lying where somebody died. Deleted once collected.
#[repr(C)]
#[derive(Clone, Copy, Pod, Zeroable)]
pub struct Pile {
    pub world: [u8; 8],
    pub pos: [i32; 3],
    pub deaths: u32,
    pub owner: [u8; 32],
    pub inv: [[u8; 2]; SLOTS + 4],
}
/// Piles dropped before armor existed.
pub const OLD_PILE_LEN: usize = 128;
pub const PILE_LEN: usize = core::mem::size_of::<Pile>();
const _: () = assert!(PILE_LEN != PLAYER_LEN && PILE_LEN != HERD_LEN);

fn load<'a>(d: &'a mut [u8]) -> Result<&'a mut Player> {
    require!(d.len() == PLAYER_LEN, E::BadAccount);
    let p: &mut Player = bytemuck::from_bytes_mut(d);
    require!(p.kind == 1 || p.kind == 2, E::BadAccount);
    // These bytes used to be the end of a longer name.
    if p.kind == 1 { p.armor = [0; 4]; p.kind = 2; }
    Ok(p)
}

/// Players appear close together, inside a square this many blocks wide.
const SPREAD: u32 = 10;

/// The world account pays for everything stored on its rollup, so its balance measures how full it is.
/// A chunk costs about 0.000134 SOL. Changed chunks stop at the first line, roughly 2,400 per world,
/// and creatures at the second. What is left always lets people join, die and pick things up.
const CHUNK_FLOOR: u64 = 65_000_000;
const HERD_FLOOR: u64 = 25_000_000;
fn has_room(world: &AccountInfo, floor: u64) -> Result<()> {
    require!(world.lamports() >= floor, E::WorldFull);
    Ok(())
}

fn spawn(p: &mut Player, seed: u32, salt: u32, slot: u64) {
    // Everyone starts in their region's wooded lowland, next to trees.
    let home = match seed { 8350 => (-240, 72), 9359 => (0, 216), _ => (0, 0) };
    let (mut x, mut y, mut z) = (home.0, 0, home.1);
    for i in 0..16 {
        let r = hash(seed ^ 15, salt as i32, i, 0);
        x = home.0 + (r % SPREAD) as i32 - SPREAD as i32 / 2;
        z = home.1 + (r / SPREAD % SPREAD) as i32 - SPREAD as i32 / 2;
        let h = surface(seed, x, z);
        y = h + 1;
        // Dry, solid ground with room to stand, not a treetop or a cave mouth.
        if h > SEA + 1 && !passable(block_at(seed, x, h, z)) && passable(block_at(seed, x, y, z)) && block_at(seed, x, y + 1, z) == AIR { break; }
    }
    // If every try was poor, stand on top of whatever is there.
    y = y.max(SEA + 1);
    while y < HEIGHT - 2 && !(passable(block_at(seed, x, y, z)) && passable(block_at(seed, x, y + 1, z))) { y += 1; }
    p.pos = [x * 100 + 50, y * 100, z * 100 + 50];
    p.hp = 100;
    p.food = 100;
    p.move_slot = slot;
    p.act_slot = slot;
    p.vital_slot = slot;
}

fn index(x: i32, y: i32, z: i32) -> usize {
    16 + ((y.rem_euclid(16) << 8) | (z.rem_euclid(16) << 4) | x.rem_euclid(16)) as usize
}

fn check_chunk(c: &AccountInfo, world: &Pubkey, x: i32, y: i32, z: i32) -> Result<()> {
    require!(c.owner == &crate::ID && c.data_len() == CHUNK_LEN, E::BadAccount);
    require!(y >= 0 && y < HEIGHT, E::OutOfReach);
    let d = c.try_borrow_data()?;
    let at = |i: usize| i32::from_le_bytes(d[i..i + 4].try_into().unwrap());
    require!(
        at(0) == x.div_euclid(16) && at(4) == y.div_euclid(16) && at(8) == z.div_euclid(16)
            && d[12..16] == world.to_bytes()[..4],
        E::BadAccount
    );
    Ok(())
}

/// Stored value 0 means untouched terrain, otherwise block id + 1.
fn read_block(d: &[u8], seed: u32, x: i32, y: i32, z: i32) -> u8 {
    match d[index(x, y, z)] { 0 => block_at(seed, x, y, z), v => v - 1 }
}

fn station(ctx: &Context<Edit>, p: &Player, kind: u8, x: i32, y: i32, z: i32) -> Result<()> {
    check_chunk(&ctx.accounts.chunk, &ctx.accounts.world.key(), x, y, z)?;
    let c = ctx.accounts.chunk.try_borrow_data()?;
    require!(p.reaches(x, y, z) && read_block(&c, ctx.accounts.world.seed, x, y, z) == kind, E::NeedsStation);
    Ok(())
}

#[ephemeral]
#[program]
pub mod magiccraft {
    use super::*;

    pub fn init_world(ctx: Context<InitWorld>, region: u8, seed: u32) -> Result<()> {
        require!(region < 3, E::BadAccount);
        let w = &mut ctx.accounts.world;
        w.authority = ctx.accounts.payer.key();
        w.region = region;
        w.seed = seed;
        w.bump = ctx.bumps.world;
        Ok(())
    }

    /// Hands the world to one regional rollup. Fund the world first: it pays chunk rent.
    pub fn delegate_world(ctx: Context<DelegateWorld>, region: u8) -> Result<()> {
        {
            let d = ctx.accounts.world.try_borrow_data()?;
            let w = World::try_deserialize(&mut &d[..])?;
            require_keys_eq!(w.authority, ctx.accounts.payer.key(), E::NotYours);
        }
        ctx.accounts.delegate_world(
            &ctx.accounts.payer,
            &[b"land", &[region]],
            DelegateConfig { validator: Some(ctx.accounts.validator.key()), ..Default::default() },
        )?;
        Ok(())
    }

    pub fn join(ctx: Context<Join>, name: [u8; 16]) -> Result<()> {
        let w = &ctx.accounts.world;
        let (wk, owner) = (w.key(), ctx.accounts.owner.key());
        let (pk, bump) = Pubkey::find_program_address(&[b"player", wk.as_ref(), owner.as_ref()], &crate::ID);
        let info = ctx.accounts.player.to_account_info();
        require_keys_eq!(pk, info.key(), E::BadAccount);
        if info.data_len() > 0 { return Ok(()); }
        EphemeralAccount::new(&w.to_account_info(), &info, &ctx.accounts.vault.to_account_info())
            .with_signer_seeds(&[
                &[b"land", &[w.region], &[w.bump]],
                &[b"player", wk.as_ref(), owner.as_ref(), &[bump]],
            ])
            .create(PLAYER_LEN as u32)?;
        let mut d = info.try_borrow_mut_data()?;
        let p: &mut Player = bytemuck::from_bytes_mut(&mut d);
        p.kind = 2;
        p.owner = owner.to_bytes();
        p.name.copy_from_slice(&name[..12]);
        let salt = u32::from_le_bytes(p.owner[..4].try_into().unwrap());
        spawn(p, w.seed, salt, Clock::get()?.slot);
        Ok(())
    }

    /// Creates storage for a chunk the first time somebody changes it.
    pub fn open_chunk(ctx: Context<OpenChunk>, cx: i32, cy: i32, cz: i32) -> Result<()> {
        let w = &ctx.accounts.world;
        let wk = w.key();
        {
            let info = ctx.accounts.player.to_account_info();
            let mut d = info.try_borrow_mut_data()?;
            let p = load(&mut d)?;
            require!(p.owner == ctx.accounts.owner.key().to_bytes(), E::NotYours);
            let near = |c: i32, v: i32| (c as i64 * 1600 + 800 - v as i64).abs() < 2400;
            require!(near(cx, p.pos[0]) && near(cy, p.pos[1]) && near(cz, p.pos[2]), E::OutOfReach);
        }
        require!((0..HEIGHT / 16).contains(&cy), E::OutOfReach);
        let (x, y, z) = (cx.to_le_bytes(), cy.to_le_bytes(), cz.to_le_bytes());
        let (pk, bump) = Pubkey::find_program_address(&[b"chunk", wk.as_ref(), &x, &y, &z], &crate::ID);
        let info = ctx.accounts.chunk.to_account_info();
        require_keys_eq!(pk, info.key(), E::BadAccount);
        if info.data_len() > 0 { return Ok(()); }
        has_room(&w.to_account_info(), CHUNK_FLOOR)?;
        EphemeralAccount::new(&w.to_account_info(), &info, &ctx.accounts.vault.to_account_info())
            .with_signer_seeds(&[
                &[b"land", &[w.region], &[w.bump]],
                &[b"chunk", wk.as_ref(), &x, &y, &z, &[bump]],
            ])
            .create(CHUNK_LEN as u32)?;
        let mut d = info.try_borrow_mut_data()?;
        d[0..4].copy_from_slice(&x);
        d[4..8].copy_from_slice(&y);
        d[8..12].copy_from_slice(&z);
        d[12..16].copy_from_slice(&wk.to_bytes()[..4]);
        Ok(())
    }

    pub fn step(ctx: Context<Act>, pos: [i32; 3], yaw: i16, pitch: i16, held: u8) -> Result<()> {
        let slot = Clock::get()?.slot;
        let mut d = ctx.accounts.player.try_borrow_mut_data()?;
        let p = ctx.accounts.mine(&mut d)?;
        p.alive()?;
        // About 11 m/s sideways and 40 m/s falling, with allowance for network jitter.
        let dt = slot.saturating_sub(p.move_slot).min(300) as i64;
        let far = |i: usize| (pos[i] as i64 - p.pos[i] as i64).abs();
        require!(far(0).max(far(2)) <= 120 + dt * 11 && far(1) <= 200 + dt * 40, E::TooFast);
        require!(pos[1] > -500 && pos[1] < 20_000, E::OutOfReach);
        p.pos = pos;
        p.yaw = yaw;
        p.pitch = pitch;
        p.held = held % 9;
        p.move_slot = slot;
        p.vitals(slot);
        Ok(())
    }

    pub fn mine(ctx: Context<Edit>, x: i32, y: i32, z: i32) -> Result<()> {
        let slot = Clock::get()?.slot;
        check_chunk(&ctx.accounts.chunk, &ctx.accounts.world.key(), x, y, z)?;
        let mut pd = ctx.accounts.player.try_borrow_mut_data()?;
        let p = load(&mut pd)?;
        require!(p.owner == ctx.accounts.owner.key().to_bytes(), E::NotYours);
        p.alive()?;
        require!(p.reaches(x, y, z), E::OutOfReach);
        let mut c = ctx.accounts.chunk.try_borrow_mut_data()?;
        let b = read_block(&c, ctx.accounts.world.seed, x, y, z);
        require!(b != AIR && !is_liquid(b) && b != BEDROCK, E::NothingThere);
        let (slots, kind, tier) = hardness(b);
        let h = p.held_item();
        let mine_tier = if (TOOLS..TOOLS_END).contains(&h) && (h - TOOLS) % 4 == kind { (h - TOOLS) / 4 + 1 } else { 0 };
        let need = slots as u64 / (1 + 2 * mine_tier as u64);
        // Accept 70% of the time so latency never rejects an honest player.
        require!(slot.saturating_sub(p.act_slot) * 10 >= need * 7, E::TooFast);
        if mine_tier >= tier { p.give(drop_of(b), 1); }
        c[index(x, y, z)] = AIR + 1;
        p.act_slot = slot;
        Ok(())
    }

    pub fn place(ctx: Context<Edit>, x: i32, y: i32, z: i32) -> Result<()> {
        check_chunk(&ctx.accounts.chunk, &ctx.accounts.world.key(), x, y, z)?;
        let mut pd = ctx.accounts.player.try_borrow_mut_data()?;
        let p = load(&mut pd)?;
        require!(p.owner == ctx.accounts.owner.key().to_bytes(), E::NotYours);
        p.alive()?;
        require!(p.reaches(x, y, z), E::OutOfReach);
        let mut c = ctx.accounts.chunk.try_borrow_mut_data()?;
        let b = read_block(&c, ctx.accounts.world.seed, x, y, z);
        require!(b == AIR || is_liquid(b) || b == TALLGRASS, E::NothingThere);
        let s = &mut p.inv[p.held as usize % 9];
        require!(is_block(s[0]) && s[1] > 0, E::Missing);
        c[index(x, y, z)] = s[0] + 1;
        s[1] -= 1;
        if s[1] == 0 { s[0] = 0; }
        p.act_slot = Clock::get()?.slot;
        Ok(())
    }

    /// Crafts from a 3x3 grid. The program checks the shape, not just the ingredients.
    /// Anything larger than 2x2 needs a crafting table at x, y, z.
    pub fn craft(ctx: Context<Edit>, recipe: u8, times: u8, grid: [u8; 9], x: i32, y: i32, z: i32) -> Result<()> {
        let r = RECIPES.get(recipe as usize).ok_or(E::Missing)?;
        require!((1..=64).contains(&times), E::Missing);
        let table = match_recipe(r, &grid).ok_or(E::Missing)?;
        let mut pd = ctx.accounts.player.try_borrow_mut_data()?;
        let p = load(&mut pd)?;
        require!(p.owner == ctx.accounts.owner.key().to_bytes(), E::NotYours);
        p.alive()?;
        if table { station(&ctx, p, TABLE, x, y, z)?; }
        for &item in grid.iter().filter(|i| **i != 0) { require!(p.take(item, times as u16), E::Missing); }
        require!(p.give(r.out, r.n as u16 * times as u16), E::Full);
        Ok(())
    }

    /// Smelts up to one fuel's worth at a furnace. Takes real time: at least 0.6 s per item.
    pub fn smelt(ctx: Context<Edit>, item: u8, fuel: u8, times: u8, x: i32, y: i32, z: i32) -> Result<()> {
        let slot = Clock::get()?.slot;
        let mut pd = ctx.accounts.player.try_borrow_mut_data()?;
        let p = load(&mut pd)?;
        require!(p.owner == ctx.accounts.owner.key().to_bytes(), E::NotYours);
        p.alive()?;
        station(&ctx, p, FURNACE, x, y, z)?;
        let out = smelt_of(item);
        require!(out != 0 && times > 0 && times <= fuel_of(fuel), E::Missing);
        require!(slot.saturating_sub(p.act_slot) >= times as u64 * 60, E::TooFast);
        require!(p.take(item, times as u16) && p.take(fuel, 1), E::Missing);
        require!(p.give(out, times as u16), E::Full);
        p.act_slot = slot;
        Ok(())
    }

    /// Rearranges the inventory. Totals must match exactly, so nothing can be created or lost.
    pub fn arrange(ctx: Context<Act>, inv: [[u8; 2]; SLOTS], armor: [u8; 4]) -> Result<()> {
        let mut d = ctx.accounts.player.try_borrow_mut_data()?;
        let p = ctx.accounts.mine(&mut d)?;
        let mut sum = [0i32; 128];
        for s in p.inv.iter().filter(|s| s[1] > 0) { sum[s[0] as usize & 127] += s[1] as i32; }
        for i in 0..4 {
            require!(wearable(armor[i], i), E::Missing);
            sum[p.armor[i] as usize & 127] += 1;
            sum[armor[i] as usize] -= 1;
        }
        for s in inv.iter() {
            require!(s[0] < ITEMS_END && s[1] <= max_stack(s[0]) && (s[0] == 0) == (s[1] == 0), E::Missing);
            sum[s[0] as usize] -= s[1] as i32;
        }
        // Index 0 is the empty slot, not an item.
        require!(sum[1..].iter().all(|n| *n == 0), E::Missing);
        p.inv = inv;
        p.armor = armor;
        Ok(())
    }

    /// Fills hunger and heals half as much health.
    pub fn eat(ctx: Context<Act>) -> Result<()> {
        let mut d = ctx.accounts.player.try_borrow_mut_data()?;
        let p = ctx.accounts.mine(&mut d)?;
        p.alive()?;
        let s = &mut p.inv[p.held as usize % 9];
        let gain = food_of(s[0]);
        require!(p.food < 100, E::Full);
        require!(gain > 0 && s[1] > 0, E::Missing);
        s[1] -= 1;
        if s[1] == 0 { s[0] = 0; }
        p.food = (p.food + gain).min(100);
        p.hp = (p.hp + gain / 2).min(100);
        Ok(())
    }

    /// Creates the creatures of a 48x48 area the first time somebody visits.
    pub fn open_herd(ctx: Context<OpenChunk>, cx: i32, cz: i32) -> Result<()> {
        let w = &ctx.accounts.world;
        let wk = w.key();
        {
            let info = ctx.accounts.player.to_account_info();
            let mut d = info.try_borrow_mut_data()?;
            let p = load(&mut d)?;
            require!(p.owner == ctx.accounts.owner.key().to_bytes(), E::NotYours);
            let near = |c: i32, v: i32| (c as i64 * 4800 + 2400 - v as i64).abs() < 7200;
            require!(near(cx, p.pos[0]) && near(cz, p.pos[2]), E::OutOfReach);
        }
        let (x, z) = (cx.to_le_bytes(), cz.to_le_bytes());
        let (pk, bump) = Pubkey::find_program_address(&[b"herd", wk.as_ref(), &x, &z], &crate::ID);
        let info = ctx.accounts.chunk.to_account_info();
        require_keys_eq!(pk, info.key(), E::BadAccount);
        if info.data_len() > 0 { return Ok(()); }
        has_room(&w.to_account_info(), HERD_FLOOR)?;
        EphemeralAccount::new(&w.to_account_info(), &info, &ctx.accounts.vault.to_account_info())
            .with_signer_seeds(&[
                &[b"land", &[w.region], &[w.bump]],
                &[b"herd", wk.as_ref(), &x, &z, &[bump]],
            ])
            .create(HERD_LEN as u32)?;
        let mut d = info.try_borrow_mut_data()?;
        let h: &mut Herd = bytemuck::from_bytes_mut(&mut d);
        h.cx = cx;
        h.cz = cz;
        h.world = wk.to_bytes()[..8].try_into().unwrap();
        for i in 0..MOBS { h.birth(i, w.seed, 1); }
        Ok(())
    }

    /// Moves an area's creatures forward. Nearby players send this; the program decides what happens.
    pub fn roam(ctx: Context<Edit>) -> Result<()> {
        let clock = Clock::get()?;
        let mut pd = ctx.accounts.player.try_borrow_mut_data()?;
        let p = load(&mut pd)?;
        require!(p.owner == ctx.accounts.owner.key().to_bytes(), E::NotYours);
        require!(ctx.accounts.chunk.owner == &crate::ID, E::BadAccount);
        let mut hd = ctx.accounts.chunk.try_borrow_mut_data()?;
        let h = load_herd(&mut hd, &ctx.accounts.world.key())?;
        let bite = h.roam(ctx.accounts.world.seed, clock.slot, clock.unix_timestamp, &p.pos, p.hp > 0);
        if bite > 0 {
            p.hp = p.hp.saturating_sub(p.soak(bite));
            if p.hp == 0 { p.deaths += 1; }
        }
        Ok(())
    }

    /// Hits a creature. The last hit collects what it drops.
    pub fn hunt(ctx: Context<Edit>, index: u8) -> Result<()> {
        let slot = Clock::get()?.slot;
        let mut pd = ctx.accounts.player.try_borrow_mut_data()?;
        let p = load(&mut pd)?;
        require!(p.owner == ctx.accounts.owner.key().to_bytes(), E::NotYours);
        p.alive()?;
        require!(slot.saturating_sub(p.act_slot) >= 35, E::TooFast);
        require!(ctx.accounts.chunk.owner == &crate::ID, E::BadAccount);
        let mut hd = ctx.accounts.chunk.try_borrow_mut_data()?;
        let h = load_herd(&mut hd, &ctx.accounts.world.key())?;
        let (pos, dmg) = (p.pos, p.damage());
        if let Some(drops) = h.hit(index as usize, &pos, dmg, slot)? {
            for (item, n) in drops { p.give(item, n); }
        }
        p.act_slot = slot;
        Ok(())
    }

    /// Reports fall damage; the client can only ever hurt itself.
    pub fn hurt(ctx: Context<Act>, amount: u8) -> Result<()> {
        let mut d = ctx.accounts.player.try_borrow_mut_data()?;
        let p = ctx.accounts.mine(&mut d)?;
        p.hp = p.hp.saturating_sub(amount);
        if p.hp == 0 { p.deaths += 1; }
        Ok(())
    }

    pub fn strike(ctx: Context<Strike>) -> Result<()> {
        let slot = Clock::get()?.slot;
        require_keys_neq!(ctx.accounts.player.key(), ctx.accounts.target.key(), E::BadAccount);
        require!(ctx.accounts.target.owner == &crate::ID, E::BadAccount);
        let mut d = ctx.accounts.player.try_borrow_mut_data()?;
        let p = load(&mut d)?;
        require!(p.owner == ctx.accounts.owner.key().to_bytes(), E::NotYours);
        p.alive()?;
        require!(slot.saturating_sub(p.act_slot) >= 35, E::TooFast);
        let mut td = ctx.accounts.target.try_borrow_mut_data()?;
        let t = load(&mut td)?;
        t.alive()?;
        let gap: i64 = (0..3).map(|i| (p.pos[i] as i64 - t.pos[i] as i64).pow(2)).sum();
        require!(gap <= 450 * 450, E::OutOfReach);
        let dmg = p.damage();
        t.hp = t.hp.saturating_sub(t.soak(dmg));
        if t.hp == 0 { t.deaths += 1; }
        p.act_slot = slot;
        Ok(())
    }

    /// Drops a fallen player's whole inventory on the ground. Required before rising again.
    pub fn spill(ctx: Context<OpenChunk>) -> Result<()> {
        let w = &ctx.accounts.world;
        let (wk, owner) = (w.key(), ctx.accounts.owner.key());
        let (pos, deaths, inv) = {
            let mut d = ctx.accounts.player.try_borrow_mut_data()?;
            let p = load(&mut d)?;
            require!(p.owner == owner.to_bytes(), E::NotYours);
            require!(p.hp == 0 && !p.bare(), E::NothingThere);
            let mut inv = [[0u8; 2]; SLOTS + 4];
            inv[..SLOTS].copy_from_slice(&p.inv);
            for i in 0..4 { if p.armor[i] > 0 { inv[SLOTS + i] = [p.armor[i], 1]; } }
            p.inv = [[0; 2]; SLOTS];
            p.armor = [0; 4];
            (p.pos, p.deaths, inv)
        };
        let n = deaths.to_le_bytes();
        let (pk, bump) = Pubkey::find_program_address(&[b"pile", wk.as_ref(), owner.as_ref(), &n], &crate::ID);
        let info = ctx.accounts.chunk.to_account_info();
        require_keys_eq!(pk, info.key(), E::BadAccount);
        require!(info.data_len() == 0, E::BadAccount);
        EphemeralAccount::new(&w.to_account_info(), &info, &ctx.accounts.vault.to_account_info())
            .with_signer_seeds(&[
                &[b"land", &[w.region], &[w.bump]],
                &[b"pile", wk.as_ref(), owner.as_ref(), &n, &[bump]],
            ])
            .create(PILE_LEN as u32)?;
        let mut d = info.try_borrow_mut_data()?;
        *bytemuck::from_bytes_mut::<Pile>(&mut d) = Pile { world: wk.to_bytes()[..8].try_into().unwrap(), pos, deaths, owner: owner.to_bytes(), inv };
        Ok(())
    }

    /// Picks up a pile. Anyone close enough can; what does not fit stays on the ground.
    pub fn gather(ctx: Context<OpenChunk>) -> Result<()> {
        let w = &ctx.accounts.world;
        let info = ctx.accounts.chunk.to_account_info();
        require!(info.owner == &crate::ID && (info.data_len() == PILE_LEN || info.data_len() == OLD_PILE_LEN), E::BadAccount);
        let empty = {
            let mut d = info.try_borrow_mut_data()?;
            require!(d[..8] == w.key().to_bytes()[..8], E::BadAccount);
            let at = |i: usize| i32::from_le_bytes(d[8 + i * 4..12 + i * 4].try_into().unwrap());
            let spot = [at(0), at(1), at(2)];
            let mut pd = ctx.accounts.player.try_borrow_mut_data()?;
            let p = load(&mut pd)?;
            require!(p.owner == ctx.accounts.owner.key().to_bytes(), E::NotYours);
            p.alive()?;
            let gap: i64 = (0..3).map(|i| (p.pos[i] as i64 - spot[i] as i64).pow(2)).sum();
            require!(gap <= 300 * 300, E::OutOfReach);
            for s in d[56..].chunks_exact_mut(2).filter(|s| s[1] > 0) {
                s[1] = p.add(s[0], s[1] as u16) as u8;
                if s[1] == 0 { s[0] = 0; }
            }
            let empty = d[56..].chunks_exact(2).all(|s| s[1] == 0);
            empty
        };
        if empty {
            EphemeralAccount::new(&w.to_account_info(), &info, &ctx.accounts.vault.to_account_info())
                .with_signer_seeds(&[&[b"land", &[w.region], &[w.bump]]])
                .close()?;
        }
        Ok(())
    }

    /// Spends a gloom pearl to appear where it landed, within 48 blocks, at a small cost in health.
    pub fn leap(ctx: Context<Act>, pos: [i32; 3]) -> Result<()> {
        let slot = Clock::get()?.slot;
        let mut d = ctx.accounts.player.try_borrow_mut_data()?;
        let p = ctx.accounts.mine(&mut d)?;
        p.alive()?;
        let gap: i64 = (0..3).map(|i| (pos[i] as i64 - p.pos[i] as i64).pow(2)).sum();
        require!(gap <= 4800 * 4800 && pos[1] > 0 && pos[1] < 20_000, E::OutOfReach);
        require!(p.take(PEARL, 1), E::Missing);
        p.pos = pos;
        p.move_slot = slot;
        p.hp = p.hp.saturating_sub(10).max(1);
        Ok(())
    }

    /// Adds a message to the world's chat. The first message ever creates the chat.
    pub fn say(ctx: Context<OpenChunk>, text: String) -> Result<()> {
        let w = &ctx.accounts.world;
        let wk = w.key();
        let (pk, bump) = Pubkey::find_program_address(&[b"chat", wk.as_ref()], &crate::ID);
        let info = ctx.accounts.chunk.to_account_info();
        require_keys_eq!(pk, info.key(), E::BadAccount);
        let mut pd = ctx.accounts.player.try_borrow_mut_data()?;
        let p = *load(&mut pd)?;
        drop(pd);
        require!(p.owner == ctx.accounts.owner.key().to_bytes(), E::NotYours);
        if info.data_len() == 0 {
            EphemeralAccount::new(&w.to_account_info(), &info, &ctx.accounts.vault.to_account_info())
                .with_signer_seeds(&[
                    &[b"land", &[w.region], &[w.bump]],
                    &[b"chat", wk.as_ref(), &[bump]],
                ])
                .create(CHAT_LEN as u32)?;
        }
        let mut d = info.try_borrow_mut_data()?;
        require!(d.len() == CHAT_LEN, E::BadAccount);
        let c: &mut Chat = bytemuck::from_bytes_mut(&mut d);
        c.world.copy_from_slice(&wk.to_bytes()[..8]);
        let clock = Clock::get()?;
        c.add(&p, &text, clock.slot, clock.unix_timestamp)
    }

    pub fn respawn(ctx: Context<Respawn>) -> Result<()> {
        let mut d = ctx.accounts.player.try_borrow_mut_data()?;
        let p = load(&mut d)?;
        require!(p.owner == ctx.accounts.owner.key().to_bytes(), E::NotYours);
        require!(p.hp == 0 && p.bare(), E::NothingThere);
        let slot = Clock::get()?.slot;
        spawn(p, ctx.accounts.world.seed, slot as u32, slot);
        Ok(())
    }
}

#[account]
#[derive(InitSpace)]
pub struct World {
    pub authority: Pubkey,
    pub seed: u32,
    pub region: u8,
    pub bump: u8,
}

#[derive(Accounts)]
#[instruction(region: u8)]
pub struct InitWorld<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(init, payer = payer, space = 8 + World::INIT_SPACE, seeds = [b"land", &[region][..]], bump)]
    pub world: Account<'info, World>,
    pub system_program: Program<'info, System>,
}

#[delegate]
#[derive(Accounts)]
#[instruction(region: u8)]
pub struct DelegateWorld<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    /// CHECK: world PDA, authority checked in the handler
    #[account(mut, del, seeds = [b"land", &[region][..]], bump)]
    pub world: AccountInfo<'info>,
    /// CHECK: the regional rollup that will run this world
    pub validator: AccountInfo<'info>,
}

#[derive(Accounts)]
pub struct Join<'info> {
    pub owner: Signer<'info>,
    #[account(mut, seeds = [b"land", &[world.region][..]], bump = world.bump)]
    pub world: Account<'info, World>,
    /// CHECK: address checked in the handler
    #[account(mut)]
    pub player: AccountInfo<'info>,
    /// CHECK: rollup rent vault
    #[account(mut, address = EPHEMERAL_VAULT_ID)]
    pub vault: AccountInfo<'info>,
    /// CHECK: rollup system program
    #[account(address = MAGIC_PROGRAM_ID)]
    pub magic_program: AccountInfo<'info>,
}

#[derive(Accounts)]
pub struct OpenChunk<'info> {
    pub owner: Signer<'info>,
    #[account(mut, seeds = [b"land", &[world.region][..]], bump = world.bump)]
    pub world: Account<'info, World>,
    /// CHECK: owned by this program, contents checked in load()
    #[account(mut, owner = crate::ID)]
    pub player: AccountInfo<'info>,
    /// CHECK: address checked in the handler
    #[account(mut)]
    pub chunk: AccountInfo<'info>,
    /// CHECK: rollup rent vault
    #[account(mut, address = EPHEMERAL_VAULT_ID)]
    pub vault: AccountInfo<'info>,
    /// CHECK: rollup system program
    #[account(address = MAGIC_PROGRAM_ID)]
    pub magic_program: AccountInfo<'info>,
}

#[derive(Accounts)]
pub struct Act<'info> {
    pub owner: Signer<'info>,
    /// CHECK: owned by this program, contents checked in load()
    #[account(mut, owner = crate::ID)]
    pub player: AccountInfo<'info>,
}
impl<'info> Act<'info> {
    fn mine<'a>(&self, d: &'a mut [u8]) -> Result<&'a mut Player> {
        let p = load(d)?;
        require!(p.owner == self.owner.key().to_bytes(), E::NotYours);
        Ok(p)
    }
}

#[derive(Accounts)]
pub struct Edit<'info> {
    pub owner: Signer<'info>,
    pub world: Account<'info, World>,
    /// CHECK: owned by this program, contents checked in load()
    #[account(mut, owner = crate::ID)]
    pub player: AccountInfo<'info>,
    /// CHECK: checked in check_chunk() whenever it is used
    #[account(mut)]
    pub chunk: AccountInfo<'info>,
}

#[derive(Accounts)]
pub struct Strike<'info> {
    pub owner: Signer<'info>,
    /// CHECK: owned by this program, contents checked in load()
    #[account(mut, owner = crate::ID)]
    pub player: AccountInfo<'info>,
    /// CHECK: owner checked in the handler, contents in load()
    #[account(mut)]
    pub target: AccountInfo<'info>,
}

#[derive(Accounts)]
pub struct Respawn<'info> {
    pub owner: Signer<'info>,
    pub world: Account<'info, World>,
    /// CHECK: owned by this program, contents checked in load()
    #[account(mut, owner = crate::ID)]
    pub player: AccountInfo<'info>,
}

#[error_code]
pub enum E {
    #[msg("Wrong account")] BadAccount,
    #[msg("Not your player")] NotYours,
    #[msg("Too far away")] OutOfReach,
    #[msg("Too fast")] TooFast,
    #[msg("Nothing to change there")] NothingThere,
    #[msg("Missing items")] Missing,
    #[msg("Needs a station nearby")] NeedsStation,
    #[msg("Already full")] Full,
    #[msg("You have fallen")] Dead,
    #[msg("This world is full")] WorldFull,
    #[msg("That message cannot be sent")] BadText,
}
#[cfg(test)]
mod parity;
#[cfg(test)]
#[test]
fn armor_rules() {
    let mut p: Player = bytemuck::Zeroable::zeroed();
    assert_eq!(p.soak(10), 10);
    p.armor = [104, 105, 106, 107]; // full iron, 15 points, stops 60%
    assert_eq!(p.soak(10), 4);
    p.armor = [108, 109, 110, 111]; // full crystal, 20 points, stops 80%
    assert_eq!(p.soak(10), 2);
    assert!(wearable(104, 0) && !wearable(104, 1) && !wearable(80, 0) && wearable(0, 3));
    p.kind = 1;
    p.name = *b"averylongnam";
    let mut raw = bytemuck::bytes_of(&p).to_vec();
    raw.as_mut_slice()[92..96].copy_from_slice(b"ehey"); // tail of an old 16 letter name
    let mut words = vec![0u64; PLAYER_LEN / 8];
    bytemuck::cast_slice_mut::<u64, u8>(&mut words).copy_from_slice(&raw);
    assert_eq!(load(bytemuck::cast_slice_mut(&mut words)).unwrap().armor, [0; 4]);
}

#[cfg(test)]
#[test]
fn spawns_are_spread_and_safe() {
    for seed in [7341, 8350, 9359] {
        let (mut spots, mut chunks, mut trees) = (std::collections::HashSet::new(), std::collections::HashSet::new(), 0);
        for salt in 0..2000u32 {
            let mut p: Player = bytemuck::Zeroable::zeroed();
            spawn(&mut p, seed, salt.wrapping_mul(2_654_435_761), 1);
            let (x, y, z) = (p.pos[0].div_euclid(100), p.pos[1] / 100, p.pos[2].div_euclid(100));
            assert!(passable(block_at(seed, x, y, z)) && passable(block_at(seed, x, y + 1, z)), "inside a block");
            assert!(!passable(block_at(seed, x, y - 1, z)), "in the air");
            if y != surface(seed, x, z) + 1 { trees += 1; }
            spots.insert((x, z));
            chunks.insert((x.div_euclid(16), z.div_euclid(16)));
        }
        println!("seed {seed}: {} spots in {} chunks, {trees} off the ground", spots.len(), chunks.len());
        assert!(spots.len() > 30 && chunks.len() <= 4 && trees < 5);
    }
}

#[cfg(test)]
#[test]
fn full_world_refuses_new_chunks() {
    // Calls the real instruction: a full world must stop before any account is made.
    let (wk, owner, pk) = (Pubkey::find_program_address(&[b"land", &[1]], &crate::ID), Pubkey::new_unique(), Pubkey::new_unique());
    let mut run = |balance: u64, herd: bool| -> String {
        let mut wd = Vec::new();
        World { authority: owner, seed: 8350, region: 1, bump: wk.1 }.try_serialize(&mut wd).unwrap();
        let mut words = vec![0u64; PLAYER_LEN / 8];
        { let p: &mut Player = bytemuck::from_bytes_mut(bytemuck::cast_slice_mut(&mut words)); p.kind = 2; p.owner = owner.to_bytes(); p.pos = [100, 6400, 100]; }
        let (x, y, z) = (0i32.to_le_bytes(), 4i32.to_le_bytes(), 0i32.to_le_bytes());
        let ck = if herd { Pubkey::find_program_address(&[b"herd", wk.0.as_ref(), &x, &z], &crate::ID).0 } else { Pubkey::find_program_address(&[b"chunk", wk.0.as_ref(), &x, &y, &z], &crate::ID).0 };
        let (mut a, mut b, mut c, mut d, mut e) = (0u64, balance, 0u64, 0u64, 0u64);
        let mut m = 0u64;
        let (none, sys) = (Pubkey::default(), Pubkey::default());
        let accounts = OpenChunk {
            owner: Signer::try_from(Box::leak(Box::new(AccountInfo::new(&owner, true, false, &mut a, &mut [], &none, false)))).unwrap(),
            world: Account::try_from(Box::leak(Box::new(AccountInfo::new(&wk.0, false, true, &mut b, &mut wd, &crate::ID, false)))).unwrap(),
            player: AccountInfo::new(&pk, false, true, &mut c, bytemuck::cast_slice_mut(&mut words), &crate::ID, false),
            chunk: AccountInfo::new(&ck, false, true, &mut d, &mut [], &sys, false),
            vault: AccountInfo::new(&EPHEMERAL_VAULT_ID, false, true, &mut e, &mut [], &none, false),
            magic_program: AccountInfo::new(&MAGIC_PROGRAM_ID, false, false, &mut m, &mut [], &none, true),
        };
        let mut accounts = accounts;
        let ctx = Context::new(&crate::ID, &mut accounts, &[], OpenChunkBumps {});
        let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| if herd { magiccraft::open_herd(ctx, 0, 0) } else { magiccraft::open_chunk(ctx, 0, 4, 0) }));
        format!("{r:?}")
    };
    assert!(run(CHUNK_FLOOR - 1, false).contains("WorldFull"));
    assert!(!run(CHUNK_FLOOR, false).contains("WorldFull"));
    assert!(!run(CHUNK_FLOOR - 1, true).contains("WorldFull"), "creatures outlast building");
    assert!(run(HERD_FLOOR - 1, true).contains("WorldFull"));
}
