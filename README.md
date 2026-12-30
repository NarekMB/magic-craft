# MagicCraft

An original 3D block-survival game that runs on MagicBlock Ephemeral Rollups. There is no game server: every action is a transaction. Experiment on devnet; not affiliated with any other game.

    npm install
    npm run dev        # http://localhost:5199
    npm run test:play  # plays a full round on a live rollup, add: -- Asia | Europe | US

## Controls
WASD move, Space jump, Control or double-tap W run, Shift sneak, left mouse mine or hit, right mouse place, eat, throw or open, E inventory, T chat, Tab transaction list, 1 to 9 or wheel pick an item, Esc pause.

## How it works
- `program/` is the Solana program. Three worlds (Asia, Europe, US) are each delegated to that region's rollup.
- Terrain is computed from a seed, identically in Rust and JavaScript. Only changes are stored, in 16x16x16 chunks.
- `web/src/items.js` holds every block, item and recipe. After editing it run `npm run gen`, then rebuild and upgrade the program.
- Chat is on chain too: each message is a transaction, and each world keeps its last 32.
- Players use a key made in the browser. No wallet and no SOL needed.

## Upgrading
    cargo build-sbf --tools-version v1.59 --arch v3 --manifest-path program/Cargo.toml --features no-log-ix-name --sbf-out-dir target/deploy
    node scripts/upload.mjs && node scripts/activate.mjs
    node scripts/refresh.mjs   # only if a rollup still runs the old version

## Publishing the site
Vercel builds the web game from `vercel.json`. `.vercelignore` keeps `keys/` and the Solana program off Vercel.

    npx vercel login
    npx vercel          # private preview
    npx vercel --prod   # public

## Playing inside a post on X
The page carries an X Player Card (`twitter:player`), so a posted link can open `/play` in a frame inside the post. X's frame blocks mouse capture and form submits: full screen is allowed, so the game fills the screen on joining (Escape goes back to the post, and the pause menu can turn this off). Without capture, moving the mouse turns the view, resting it at the edge of the frame keeps turning, and the arrow keys look too (`web/src/free.js`). X caches a card per link, so after changing the tags post the link with something new on the end, such as `?v=2`.

## Known limits
- Players, chunks and creatures live only on the rollup. A devnet rollup reset erases them.
- The program limits speed, reach, mining time and crafting, but does not check walking through blocks, and fall and lava damage are reported by the player's own browser.
- Creatures move only while a player is near, and follow the natural ground, not player-built blocks.
