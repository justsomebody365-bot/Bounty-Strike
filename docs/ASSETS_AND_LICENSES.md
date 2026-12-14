# Assets and licenses

## Third-party

| Asset | Where it is | Source | License / terms |
|---|---|---|---|
| Soldier model + idle/walk/run animations | `client/assets/soldier.glb`, `soldier_diffuse.jpg`, `soldier_normal.jpg` | `examples/models/gltf/Soldier.glb` from the three.js repository (r170). The character is "Vanguard" by T. Choonyung from Adobe Mixamo. `tools/prep-soldier.mjs` splits the textures out, drops the unused T-pose clip and the textures were downscaled to 1024px. | **Adobe Mixamo terms.** Mixamo characters and animations may be used royalty-free in personal and commercial projects, including games. They may not be redistributed as stand-alone assets. Shipping it inside the game is the intended use. **Before a commercial store release, read Adobe's current Mixamo terms yourself (or swap in your own character — any Mixamo-rigged GLB with Idle/Walk/Run clips drops in).** |
| three.js r170 (+ examples: GLTFLoader, SkeletonUtils, Sky, EffectComposer, UnrealBloomPass, RoundedBoxGeometry, BufferGeometryUtils) | npm `three` | https://threejs.org | MIT |
| Rajdhani font | npm `@fontsource/rajdhani` | Indian Type Foundry | SIL Open Font License 1.1 |
| ws | npm `ws` (server) | https://github.com/websockets/ws | MIT |
| Vite, vite-plugin-singlefile, Playwright | dev dependencies only (not shipped) | | MIT / Apache-2.0 |

## Made in this project (no third-party files)

- **Maps** — built from boxes and ramps in `shared/map.js`; visuals in `client/render/world.js`.
- **All textures** — generated at runtime in `client/render/textures.js` (sandstone, concrete, asphalt, corrugated metal, wood crates, container doors, ground paving / yard markings, particles).
- **All 8 weapon models and their icons** — generated from part lists in `client/render/guns.js`. The weapon names are invented.
- **Sky** — three.js `Sky` shader (MIT) with parameters set here.
- **All sound effects and music** — synthesized with the Web Audio API in `client/audio.js`. There are no audio files.
- **UI icons** — Unicode symbols and CSS.

Nothing was downloaded at build time other than the npm packages above and the one model file.
