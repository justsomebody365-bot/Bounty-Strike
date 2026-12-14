# Running & deploying the Bounty Strike server

Online multiplayer needs the server running somewhere your friends' phones can reach. **Nothing is deployed for you.** Until you deploy it, the game runs in offline "Vs Bots" mode and says so on screen.

The server is one Node process. It serves the built client **and** the WebSocket game server on the same port, so one deployment gives you a URL you can open on every phone.

## 1. Run locally (same Wi-Fi)

```bash
npm install
npm run build          # builds the client into dist/
npm start              # http://localhost:8080  (game + WebSocket at /ws)
```

On phones on the same network, open `http://<your-computer-LAN-IP>:8080`. For development with hot reload, run `npm start` in one terminal and `npm run dev` in another (Vite on :5173 proxies `/ws` to :8080).

> iOS Safari and Android Chrome only allow some features (fullscreen, installable PWA, vibration on Android) on **HTTPS**. Gameplay works on plain HTTP on a LAN, but deploy with TLS for the full experience.

## 2. Environment variables

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | 8080 | HTTP + WebSocket port |
| `DATA_DIR` | `./data` | Where `store.json` (profiles, tokens) is written. **Must be a persistent volume in production.** |
| `STATIC_DIR` | `./dist` | Built client to serve |
| `LOG_LEVEL` | `info` | `debug` / `info` / `silent` |
| `SIM_SPEED` | 1 | Test-only time multiplier. Never set in production. |

Health check: `GET /health` → `ok`. Status: `GET /api/status`.

## 3. Docker (any host)

```bash
docker build -t bountystrike .
docker run -d -p 8080:8080 -v bountystrike-data:/data --name bountystrike bountystrike
```

Put it behind a TLS reverse proxy (Caddy is the simplest):

```
# Caddyfile
play.example.com {
  reverse_proxy localhost:8080
}
```

Caddy proxies WebSockets automatically. With nginx, add `proxy_http_version 1.1; proxy_set_header Upgrade $http_upgrade; proxy_set_header Connection "upgrade"; proxy_read_timeout 3600s;`.

## 4. Fly.io (recommended: global, cheap, WebSockets just work)

```bash
fly launch --copy-config --no-deploy      # uses fly.toml; pick an app name and region near your players
fly volumes create sb_data --size 1
fly deploy
```

Open `https://<app>.fly.dev`. `fly.toml` keeps one machine always running, because rooms live in memory and an auto-stopped machine would end matches.

## 5. Render.com

New → **Blueprint** → select the repo (uses `render.yaml`: Docker, `/health`, 1 GB disk at `/data`). Free instances sleep when idle and drop live matches, so use at least the Starter plan for real play.

## 6. Railway / other PaaS

Deploy the Dockerfile, expose port 8080, mount a volume at `/data`, and set `DATA_DIR=/data`.

## 7. Pointing clients at the server

- **Browser/PWA:** clients loaded from the server's own URL connect to it automatically (`wss://<same host>/ws`).
- **Native app (Capacitor):** bake the server into the build: `VITE_SERVER_URL=wss://play.example.com npm run build`, then `npx cap sync` (see MOBILE_BUILD.md).
- **Any client:** Settings → Server → enter `wss://play.example.com` → Connect.

## 8. Scaling notes (beyond a few hundred concurrent players)

- One process comfortably hosts hundreds of rooms (≈0.1 ms per room per tick). Scale vertically first.
- Several processes need sticky routing per room code and a shared profile store. Replace `server/store.js` with Postgres or Redis (same 5 methods) and route `room.join` by code (for example a code prefix per instance).
- Back up `DATA_DIR/store.json` regularly (it is a single file written atomically).
