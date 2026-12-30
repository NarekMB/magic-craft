#[test]
fn print_samples() {
    use crate::terrain::*;
    for i in 0..60_000i32 {
        let h = hash(77, i, 5, -i);
        let (x, y, z) = ((h % 4000) as i32 - 2000, ((h >> 12) % 128) as i32, ((h >> 5) % 4000) as i32 - 2000);
        println!("S {} {} {} {}", x, y, z, block_at(7341 + (i as u32 % 3) * 1009, x, y, z));
    }
}
