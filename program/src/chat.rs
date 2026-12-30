use crate::{Player, E, HERD_LEN, PILE_LEN, PLAYER_LEN, CHUNK_LEN};
use anchor_lang::prelude::*;
use bytemuck::{Pod, Zeroable};

/// How many messages a world remembers. New ones replace the oldest.
pub const LINES: usize = 32;
pub const TEXT: usize = 96;
/// Slots a player waits between messages, about 1.5 seconds.
const WAIT: u64 = 150;

#[repr(C)]
#[derive(Clone, Copy, Pod, Zeroable)]
pub struct Line {
    pub owner: [u8; 32],
    pub slot: u64,
    pub time: i64,
    pub name: [u8; 12],
    pub len: u8,
    pub pad: [u8; 3],
    pub text: [u8; TEXT],
}

/// One per world. Lives only on the rollup.
#[repr(C)]
#[derive(Clone, Copy, Pod, Zeroable)]
pub struct Chat {
    pub world: [u8; 8],
    pub count: u64,
    pub lines: [Line; LINES],
}
pub const CHAT_LEN: usize = core::mem::size_of::<Chat>();
const _: () = assert!(CHAT_LEN != PLAYER_LEN && CHAT_LEN != HERD_LEN && CHAT_LEN != PILE_LEN && CHAT_LEN != CHUNK_LEN);

impl Chat {
    pub fn add(&mut self, p: &Player, text: &str, slot: u64, time: i64) -> Result<()> {
        let t = text.trim();
        require!(!t.is_empty() && t.len() <= TEXT && !t.chars().any(char::is_control), E::BadText);
        require!(!self.lines.iter().any(|l| l.len > 0 && l.owner == p.owner && slot.saturating_sub(l.slot) < WAIT), E::TooFast);
        let l = &mut self.lines[(self.count % LINES as u64) as usize];
        l.owner = p.owner;
        l.slot = slot;
        l.time = time;
        l.name = p.name;
        l.len = t.len() as u8;
        l.text = [0; TEXT];
        l.text[..t.len()].copy_from_slice(t.as_bytes());
        self.count += 1;
        Ok(())
    }
}

#[cfg(test)]
#[test]
fn chat_rules() {
    let mut c: Box<Chat> = Box::new(Zeroable::zeroed());
    let mut p: Player = Zeroable::zeroed();
    p.owner = [7; 32];
    p.name = *b"Tester\0\0\0\0\0\0";
    assert!(c.add(&p, "   ", 1000, 5).is_err());
    assert!(c.add(&p, "two\nlines", 1000, 5).is_err());
    assert!(c.add(&p, &"x".repeat(TEXT + 1), 1000, 5).is_err());
    c.add(&p, "  héllo ", 1000, 5).unwrap();
    assert_eq!(&c.lines[0].text[..c.lines[0].len as usize], "héllo".as_bytes());
    assert!(c.add(&p, "again", 1000 + WAIT - 1, 6).is_err());
    let mut q = p;
    q.owner = [8; 32];
    c.add(&q, "hi", 1000, 6).unwrap();
    for i in 0..LINES as u64 { c.add(&p, "x", 2000 + i * WAIT, 7).unwrap(); }
    assert_eq!(c.count, LINES as u64 + 2);
    assert_eq!(c.lines[1].slot, 2000 + (LINES as u64 - 1) * WAIT); // wrapped around
}
