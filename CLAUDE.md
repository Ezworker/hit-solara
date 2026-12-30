# Hit Solara — Project Rules

Mobile-first 3D open-world crime sandbox. Runs directly on GitHub Pages; later packaged as an Android APK.

## Stack
- Vanilla HTML5, CSS and JavaScript ES modules. **No bundler, no npm build step, no framework.**
- Three.js comes from the CDN importmap in `index.html`, pinned to an exact version. Keep the `three` and `three/addons/` versions identical.
- Relative paths only: `./data/...`, `./assets/...`, `./js/...`. Never start a path with `/` (it breaks on GitHub Pages and in the APK).
- `fetch()` and asset URLs resolve against `index.html`; `import` paths resolve against the importing file.
- File names are case-sensitive on GitHub Pages. Match case exactly.

## Greybox first
- Every entity requests meshes through `js/core/AssetManager.js`. Never call a model loader anywhere else.
- `AssetManager` loads `./assets/models/<name>.glb` if present, otherwise returns lightweight procedural Three.js geometry.
- A missing `.glb` is normal, not an error. The game must be fully playable with `assets/models/` empty.

## Performance: the bubble
- The world is split into 100m × 100m chunks, streamed inside a **160m-radius active bubble** that follows the player.
- Nothing outside the bubble is simulated, spawned or updated. Chunks use 3 LOD tiers.
- Pool traffic, NPCs and effects. Share geometries and materials; use instancing for repeated props.
- Dispose GPU resources on chunk unload. Do not allocate in per-frame code.
- Cap pixel ratio at 2. Units: 1 unit = 1 metre, Y up.

## Input and debugging
- Mobile landscape touch controls come first; desktop keyboard/mouse is the fallback. Every action must work on touch.
- Respect safe-area insets. Touch targets are at least 44px.
- **The on-screen Error Console (ERR button) is permanent.** Never remove, hide or bypass it, and never swallow errors silently.
- `js/main.js` installs error capture before loading anything else, so it loads other modules with dynamic `import()`. Do not add static imports there: a failed one would stop the console from starting.

## World: Solara Coast
- Districts: Driftwood Key, Coral Strip, Bayview Core, Port Solara. West riverside town: Riverbend.
- Connected by Highway 101 and the Solara River.
- Hard boundaries: closed north Hwy 101 bridge, ocean perimeter engine-kill, airspace ceiling.

## Playable trio
- Mathew Turner, Ellie Monroe, Ray Mercer. Switching uses a sky-zoom transition.

## UI
- Translucent dark glass: dark semi-transparent panels, background blur, thin light borders. Reuse the variables in `css/hud.css`.
- On-foot and driving controls swap automatically. Steering is a setting: buttons or joystick.
- Mission text and subtitles have a top/bottom position setting.

## Planned systems (build only when their phase is requested)
- Third-person player; raycast/OBB vehicles with 4-tier damage; pooled traffic and NPCs.
- Focus Mode (Eye toggle: slow-mo + highlights); 1–6 star wanted system and Police Radio.
- 3-chapter campaign: prologue, 16 missions, 3 heists. Offline Edge-TTS voice files.

## Folder tree
```
index.html            Entry page, importmap
css/                  Styles (hud.css)
js/main.js            Boot, render loop, error capture
js/core/              Engine services (AssetManager, input, loop, save)
js/world/             Chunks, terrain, roads, districts, boundaries
js/entities/          Player, vehicles, NPCs
js/gameplay/          Missions, wanted system, Focus Mode, switching
js/ui/                HUD, touch controls, menus, map
data/                 JSON content (world, vehicles, missions)
assets/models/        Optional .glb overrides
assets/textures/
assets/audio/voices/  Offline TTS voice lines
assets/audio/sfx/
tools/                Offline dev scripts, never loaded by the game
```

## Code discipline
- Keep modules small, with one responsibility each.
- Never rewrite or reformat untouched files. Keep diffs scoped to the requested phase.
- Do not build ahead of the current phase.
- Delete a folder's `.gitkeep` once it holds a real file.

## Run locally
`python3 -m http.server 8000`, then open `http://localhost:8000/` (ES modules do not load from `file://`).
