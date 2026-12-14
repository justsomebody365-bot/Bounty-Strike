# Bounty Strike

A 2–6 player online arena shooter for phones (and desktop browsers). Kill, get paid, buy bigger guns.

- **Bounty Brawl** — every kill pays $300 (+$100 for a headshot). Open the shop any time: 7 guns to buy (kept for the whole match) and armor (lost when you die). Gold chests on the map pay $250. First to the kill target wins.
- **Gun Run** — everyone starts with the pistol. Two kills move you to the next gun (Pistol → SMG → Shotgun → Rifle → LMG → Sniper → RPG → Railgun). One kill with the Railgun wins.
- **Team layouts** — free-for-all (1v1, 1v1v1 … all 6), 2 teams (1v1, 2v2, 3v3) or 3 teams (1v1v1, 2v2v2). Bots fill and even out teams.
- **First person / third person** — switch any time with the camera button (or `V`).
- **Two maps** — Sunken Temple (sandstone ruins, altar, towers) and Iron Depot (container yard, catwalk, loading docks).
- Bots with three skill levels, daily contracts, levels, unlockable armor colours / gun finishes / tracers, leaderboards.

The server is authoritative: clients send inputs only; movement, shots, damage, money and purchases are decided by the server. Clients predict their own movement with the same code and correct themselves from snapshots; shots are lag-compensated.

## Quick start

```bash
npm install
npm run build      # client → dist/
npm start          # game + WebSocket server on http://localhost:8080
```

Open `http://localhost:8080` (or `http://<your-LAN-IP>:8080` on phones on the same Wi-Fi). Without a reachable server the game falls back to **offline Vs Bots** and says so.

| Command | What it does |
|---|---|
| `npm run dev` | Vite dev server with hot reload (proxies `/ws` to :8080 — run `npm start` too) |
| `npm run build:single` | One self-contained `dist-single/index.html` (offline Vs Bots only) |
| `npm test` | Bot-only matches in every mode, the multiplayer test over real WebSockets, and the latency test |
| `npm run test:flow` / `test:two` / `test:touch` | Real-browser tests (need Chrome + a running server) |

## Controls

| | Touch | Keyboard / mouse | Gamepad |
|---|---|---|---|
| Move | left thumb (floating stick) | WASD | left stick |
| Look | drag on the right half (the FIRE button can be dragged too) | mouse (click to lock) | right stick |
| Fire | FIRE (auto-fire when on target, optional) | left mouse | RT |
| Aim / scope | ⌖ | right mouse or F | LT |
| Jump / reload / swap gun | JUMP (hold) / RELOAD / SWAP (tap) | Space / R / Q, 1–8, wheel | A / X / Y |
| Shop / camera / scores / menu | buttons top-left, tap the score bar | B / V / Tab / Esc | — |

## Project layout

```
shared/     game rules used by BOTH server and client
  data.js       weapons, armor, prices, modes, cosmetics
  map.js        maps as boxes + ramps: collision, ray casts, nav graph + A* for bots
  move.js       deterministic player step (movement + weapon timers) — server authority and client prediction
  game.js       match simulation: shooting + lag compensation, damage, cash, shop, rockets, pickups, modes
  bots.js       bot brain (navigates, fights, loots, shops)
  room.js       lobby → match → results, settings, teams, reconnect, rematch
  hub.js        profiles, rooms by code, matchmaking, rewards, leaderboards
  progression.js levels, coins, unlocks, daily contracts
server/     Node HTTP + WebSocket host for the hub (index.js) and JSON file store (store.js)
client/     Three.js client
  render/       world.js (renderer, sky, post, map visuals) · textures.js (procedural PBR) · soldier.js (skinned model + aim IK)
                guns.js (procedural gun models + icons) · viewmodel.js (first-person gun) · fx.js
  game/session.js  prediction, reconciliation, interpolation, cameras, aim assist, events → visuals
  ui/           hud.js, screens.js, core.js · input.js · audio.js (all sound is synthesized) · net.js
tests/      sim-run, netplay, latency, browser-flow, browser-two-players, browser-scenes, visual-shots
docs/       STATUS.md (what works / what doesn't) · DEPLOY.md · MOBILE_BUILD.md · ASSETS_AND_LICENSES.md
```

Read `docs/STATUS.md` first: it lists exactly what is implemented, what was tested and how, and what still needs you (a deployed server, store accounts, real-device testing).
