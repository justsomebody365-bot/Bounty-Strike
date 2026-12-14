# Status: what works, what was tested, what still needs you

Version 3.4.0. Everything in "Implemented" exists in the code and was exercised by the tests listed below. Nothing here was tested on a physical phone or played by real people.

## Implemented

**Game**
- Free-for-all, 2 teams and 3 teams for 2–6 players (1v1, 1v1v1, 2v2, 2v2v2, 3v3, all 6). No friendly fire. Bots fill empty slots and even out teams.
- Bounty Brawl: $300 per kill, +$100 headshot, $100 on death, $250 gold chests. Shop open at any time: 7 guns (kept all match), Light Vest, Heavy Plate, Helmet (armor is lost on death). First to the kill target or most kills after 8 minutes.
- Gun Run: 8-gun ladder, two kills per gun, one kill with the Zeus Railgun wins. Dying to your own rocket costs progress.
- 8 weapons: pistol, SMG, shotgun (9 pellets), rifle, scoped sniper, LMG, rocket launcher (splash + knockback), piercing railgun. Headshots, damage fall-off, spread that grows with movement and sustained fire, reloads.
- First-person and third-person cameras, switchable mid-match. Third person aims where the crosshair is.
- Health regeneration after 5 s out of combat, health packs, spawn protection, respawn after 3.5 s away from enemies.
- Two maps (Sunken Temple, Iron Depot) with ramps, upper levels and jump-up routes.
- Bots (Rookie / Regular / Veteran): path-finding with jumps, target selection, range keeping, strafing, looting, shopping.
- Touch controls built to avoid mis-taps: the move stick only starts in the lower-left zone, the weapon strip is display-only, FIRE and JUMP act while held, every other button acts only on a clean tap, and a drag that starts on any button just turns the camera. Works in portrait and landscape. Optional aim assist and auto-fire; keyboard + mouse; gamepad.
- First person shows the weapon with armoured forearms and gloved fists, and your soldier still casts its shadow in the world. Render resolution only drops (to 80% at most) when frames are slower than about 24 fps; the quality preset is never changed automatically.
- Profiles (guest), levels, coins, unlockable armor colours / gun finishes / tracers, three daily contracts, leaderboards (wins, kills, level), +25% XP when playing a private room with a friend.

**Multiplayer (when the server is running)**
- Authoritative server at 30 Hz: clients send inputs only. Movement speed, fire rate, ammo, money and purchases are enforced on the server.
- Client-side prediction with the same movement code, reconciliation, 100 ms interpolation of other players, lag-compensated hit detection (up to 350 ms).
- Private rooms with 5-letter codes and invite links, host-controlled settings, ready-up, team switching, kick, rematch voting, back to lobby.
- Quick Match queue (public free-for-all, bots fill after a wait).
- Disconnect: a bot takes over your soldier; reconnecting (or reloading the page) puts you back in the same match.

## How it was tested

| Test | What it does | Result |
|---|---|---|
| `tests/sim-run.mjs` | Bot-only matches in all six mode/team/map combinations | All finish (130–180 s of game time), ~0.05 ms per server tick, ~480 B per snapshot |
| `tests/netplay.mjs` | Real server process, 4 scripted clients over real WebSockets: rooms, wrong code, host-only settings, team balance, ready gate, identical world state, speed-hack and fire-rate limits, hits, kills, pay, shop accept/refuse, disconnect → bot, reconnect, full team match, rewards saved, Gun Run, rematch, matchmaking | **34 / 34 checks pass** |
| `tests/latency.mjs` | Predicting client behind 60±15 ms and 120±30 ms of one-way delay | 60 ms: every correction under 5 cm. 120 ms: median 0, 99th percentile 0.17 m, 93% under 5 cm. Predicted ammo matched 98–99% |
| `tests/browser-flow.mjs` | Headless Chrome against the real server: menu → lobby → full match with a scripted player → results → loadout → ranks | Completed in Bounty Brawl (online) and Gun Run (single-file build, offline); no page errors |
| `tests/browser-two-players.mjs` | Two Chrome clients in one room | Each sees the other exactly where they are when standing; kill/death counts agree on both; reloading the page rejoins the same soldier |
| `tests/browser-touch.mjs` | Real multi-touch events in portrait and landscape: drags that start on SWAP / AIM / RELOAD / JUMP only turn the camera, taps still work, long presses do nothing, FIRE can be dragged, two thumbs at once, top buttons ignore slides | **26 / 26 checks pass** |
| `tests/browser-qa.mjs` | HUD overlap check on 10 phone sizes (portrait and landscape), first-person view at every pitch, aiming down sights with all 8 guns, reload pose | No overlaps, no console warnings; contact sheets reviewed by eye |
| `tests/browser-scenes.mjs` | Staged screenshots: third person, scope, rocket, railgun, 3v3 on Iron Depot | No page errors |

Browser tests ran in headless Chrome with software rendering at 844×390, so they prove the code runs, not how fast it runs on a phone.

## Not done / needs you

- **No server is deployed.** Online play (rooms, Quick Match, global leaderboards) only works after you deploy `server/` — see `docs/DEPLOY.md`. Until then the game runs offline against bots and says so on screen.
- **Not tested on real phones or by real players.** Frame rate, touch feel, aim-assist strength, bot difficulty and weapon balance were only checked with scripted players and bots. Expect to tune numbers in `shared/data.js`. If it runs slow, Settings → Graphics → Fast.
- **Native app builds are not generated.** `capacitor.config.json` and `docs/MOBILE_BUILD.md` describe the steps; you need Android Studio / Xcode and store accounts.
- **Guest profiles only.** A profile is a token saved on the device (and in the server's JSON file). No login, no cloud save across devices, no purchases.
- **Cheating:** the server stops speed, fire-rate, ammo and money cheats. It cannot detect aimbots or wallhacks (clients receive all player positions).
- **Not in this version:** grenades, melee, voice/text chat, spectating after you leave, season pass, achievements, more than two maps.
- **Soldier model license:** see `docs/ASSETS_AND_LICENSES.md` before any commercial release.
- Phone browsers: iPhone Safari cannot go fullscreen or lock orientation from a web page; add the game to the home screen or use the native build for that.
