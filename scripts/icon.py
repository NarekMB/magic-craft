# Draws the site icon (an M on a grass block) from a 16x16 pixel grid.
import struct, zlib, pathlib
OUT = pathlib.Path(__file__).parent.parent / 'web/public'; OUT.mkdir(exist_ok=True)
C = dict(g='7cc648', G='5da334', l='a6e36c', d='9a6a3f', D='7d5230', k='241437', w='fff8e6', s='d9c2ff')
G = ['llllllllllllllll', 'gggggggggggggggg', 'gGggggGgggggGggg', 'GggGGgggGggGggGg', 'GGdGGGdGGGGdGGdG'] + [r * 1 for r in
    ['ddddDddddddDdddd', 'dDddddddDddddddd', 'dddddDddddddddDd', 'dddddddddDdddddd', 'dDddddddddddddDd', 'ddddddDdddDddddd', 'dddDdddddddddddd', 'ddddddddDddddDdd', 'dDddddddddddDddd', 'dddddDddddddddDd', 'DDDDDDDDDDDDDDDD']]
M = ['##......##', '###....###', '####..####', '##########', '##.####.##', '##..##..##', '##......##', '##......##', '##......##']
g = [list(r) for r in G]; X, Y = 3, 4; on = {(X + x, Y + y) for y, r in enumerate(M) for x, c in enumerate(r) if c == '#'}
for x, y in on:
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1): g[y + dy][x + dx] = 'k'
for x, y in on: g[y][x] = 's' if y >= Y + len(M) - 2 else 'w'
def png(size, corners):
    k = size / 16; rows = b''
    for y in range(size):
        rows += b'\0'
        for x in range(size):
            a, b = int(x / k), int(y / k); clear = corners and a in (0, 15) and b in (0, 15)
            rows += b'\0\0\0\0' if clear else bytes.fromhex(C[g[b][a]]) + b'\xff'
    chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', size, size, 8, 6, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(rows, 9)) + chunk(b'IEND', b'')
rects = ''.join(f'<path fill="#{C[c]}" d="' + ''.join(f'M{x} {y}h1v1h-1z' for y in range(16) for x in range(16) if g[y][x] == c and not (x in (0, 15) and y in (0, 15))) + '"/>' for c in C)
(OUT / 'icon.svg').write_text(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" shape-rendering="crispEdges">{rects}</svg>')
(OUT / 'apple-touch-icon.png').write_bytes(png(192, False))
ims = [(n, png(n, True)) for n in (16, 32, 48)]; at = 6 + 16 * len(ims); head = struct.pack('<HHH', 0, 1, len(ims))
for n, d in ims: head += struct.pack('<BBBBHHII', n, n, 0, 0, 1, 32, len(d), at); at += len(d)
(OUT / 'favicon.ico').write_bytes(head + b''.join(d for _, d in ims))
