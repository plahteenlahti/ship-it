# Ship It

A multiplayer 3D holiday board game for two to six players. Buy domains, build sites on them, and earn credits when other players land there. No account needed: share a link, or play against bots.

Built for [Netlify Unwrapped 2026](https://www.netlify.com/unwrapped/), Track 1 (holiday games), featured primitive: **Netlify Server**.

Live: https://ship-it.netli.fyi

## How to play

1. Open the site and press **Play against bots**, or **Play with friends** and send the invite link. A short guide walks you through your first turns.
2. Roll the dice, then pick up your piece and drop it on the glowing tile (or press **Move it for me**). Passing Launch pays 200 credits.
3. Land on a free domain to buy it. It rises out of the board, and other players who land there pay you.
4. Build sites on your domains from the action bar. Each of the four levels raises what visitors pay. Owning every domain with one ending (all three `.dev`, for example) doubles it.
5. Gifts give a surprise, edge nodes jump you across the board, and snow makes you miss a turn.
6. After the last round, the player worth the most wins.

To test multiplayer alone, open the invite link in a second tab. Each tab is its own player.

Around the board:

- The camera follows whoever is taking their turn. The switch in the corner changes that: **Free** lets you steer, **Top** looks straight down.
- Every site level anyone builds adds a block to the tower in the middle.
- The podiums behind the board are a live leaderboard: taller means worth more, and the squares show each player's domains and how far their sites are built.
- The dark sign in front of the podiums shows the world record for this game's length.

## World ranking

Every finished game counts toward a ranking that all players share. It is on the start screen, and the end screen tells you where your game landed.

- Ranked by what you were worth at the end of your best game. There is one list per game length: 8, 12 and 20 rounds.
- No account. The browser keeps a random id, and the server stores only a hash of it. Three characters from that hash follow your name (`Ada #K7Q`), so two players called Ada stay apart.
- Games against bots count. Bots and players who went broke are not ranked.
- If the server had to play more than a quarter of your moves (you were idle or gone), that game is not counted.
- One browser scores once per game, with the seat it took first.
- The lists update live in every open browser when a game ends anywhere.

## Build your real Netlify sites (optional)

Sign in with Netlify on the start screen. Each time you build on a new domain, the game asks which of your sites goes there, or lets you keep it secret and builds a made-up one. A chosen site shows its name on the tile and its screenshot on the building, and other players can open it from the tile's details.

- The game works fully without signing in.
- The access token stays in your browser tab and is only sent to `api.netlify.com`. The game server never sees it.
- Other players only see the sites you pick.
- Sign-in needs a Netlify OAuth app. Put its client ID in `NEXT_PUBLIC_NETLIFY_CLIENT_ID` (in `netlify.toml`) and set the app's redirect URI to `https://<your-host>/auth`. Without it the sign-in option is hidden.

## How it uses Netlify Server

The whole game runs in [`netlify/server/index.ts`](netlify/server/index.ts), one long-lived Node process:

- **WebSockets.** Every player holds one connection. The server sends each move to the whole table as it happens.
- **State in memory.** Rooms, turns, and the rules engine live in the process, so a move is a function call, not a database round trip. `scale.max = 1` keeps every player on the same instance.
- **Timers.** The server plays the bots, paces their moves to the animations, and takes over for players who drop or go idle. That needs a process that stays up between requests.
- **World ranking in memory, pushed live.** The server counts whose moves were really theirs, scores each finished game, and writes one row per player to Netlify Database. It reads the top lists once at boot and keeps them in memory, so showing the ranking never costs a query. When a list changes it sends the new one down every open socket. `GET /api/leaderboard` returns the top 100 per game length.
- **Screenshot proxy.** `/api/shot` fetches project screenshots from Netlify's CDN (and only from there) so the browser may draw them onto the 3D board.
- **Lifecycle hooks.** `onShutdown` saves every room to Netlify Blobs, waits for score writes that are still on their way, and closes sockets with code 1012. Browsers reconnect, and the new instance restores each room from Blobs, so a redeploy does not end a game. `onHealthCheck` reports room and socket counts.

The frontend is a static Next.js export. It has no API routes: everything dynamic goes through the server at `/api/*`.

## Stack

- Next.js 16 (static export), React 19, TypeScript, Bun
- three.js for the board, dice, pieces, tower, leaderboard and effects (no model files, everything is built in code)
- `ws` on Netlify Server, Netlify Blobs for room snapshots, Netlify Database (Postgres) for scores
- Typeface: [Allo](https://allo.joshpuckett.me/) by Josh Puckett (SIL Open Font License)
- Sound effects: recorded samples from [Kenney](https://kenney.nl)'s CC0 packs (Casino Audio, Impact Sounds)

## Project layout

| Path | What it holds |
| --- | --- |
| `netlify/server/index.ts` | Game server: rooms, WebSocket protocol, bots, timers, persistence, world ranking |
| `netlify/database/migrations/` | The `scores` table. Netlify applies it on deploy |
| `src/game/` | Board data and the rules engine, shared by server and browser |
| `src/three/` | The 3D board scene and its canvas-drawn textures |
| `src/components/` | Start screen, lobby, in-game HUD, first-game guide |
| `src/lib/` | WebSocket client with reconnects, Netlify sign-in, sound effects, log text |

## Run it locally

```bash
bun install
```

```bash
bun dev
```

This starts the page on http://localhost:3000 and the game server on port 8787. Blobs and the database are not available locally, so rooms and scores live in memory only. Add `?mock` to the URL to try the Netlify sign-in flow with a stand-in account.

```bash
bun test
```

Runs 300 simulated bot games against the rules engine.

## Deploy

Netlify Server needs Node.js 24 or later and Netlify CLI 27.17 or later.

```bash
npx -p node@24 -p netlify-cli@latest netlify deploy --build --prod
```

### Removing a score

The ranking takes any name a player types, so the server has a way to remove scores without a deploy. Set an `ADMIN_SECRET` environment variable in Netlify and deploy once. After that:

```bash
curl -X POST -H "Authorization: Bearer $ADMIN_SECRET" "https://<your-host>/api/admin/remove?tag=K7Q"
```

This removes every score with that tag. Add `&name=Ada` to remove only that name. Without the variable the route does not exist.

## Notes

This is an original game. The domain names on the board are made up, and the colors follow Netlify's brand palette.
