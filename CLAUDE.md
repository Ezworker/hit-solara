# Hit Solara: Project Rules

Mobile-first 3D open-world crime sandbox. Runs directly on GitHub Pages; later packaged as an Android APK.

## Stack
- Vanilla HTML5, CSS and JavaScript ES modules, plus Three.js from the CDN importmap in `index.html` (version pinned there).
- No bundler, npm install, transpiler or build step. What is committed is what runs.
- Relative paths only: `./data/...`, `./assets/...`, `./js/...`. Never a leading `/` (it breaks on Pages project URLs and in the APK).
- `fetch()` and asset URLs resolve from `index.html`; `import` paths resolve from the importing file.
- Paths are case-sensitive on Pages. Match file names exactly.

## Greybox first
- Every entity requests its mesh through `js/core/AssetManager.js`. Nothing else loads or builds entity models.
- The procedural models are in `js/core/`: `VehicleModels.js`, `CharacterModels.js`, `WeaponModels.js`, `PlantModels.js`, and `ProceduralModels.js` for props. All are drawn with `GeometryWriter` (`box` with a bevel, `tube`, `pipe` for limbs, `sheet` for smooth curved shells).
- A vehicle model needs `body`, four wheels, `brake_lights` (hidden until braking) and, when damaged, `hood`, `bumper_F/R`, `lamp_L`, `scuffs`, `dents`. Its `far` version leaves out small parts.
- AssetManager uses `./assets/models/<name>.glb` for names listed in `data/models.json`, otherwise a lightweight procedural Three.js fallback. To enable a `.glb`, add the file and its name to that list (this avoids a 404 per missing model).
- Build the procedural fallback first. The game must be fully playable with zero `.glb` files.

## Performance: the active bubble
- The world is split into 100m x 100m chunks (1 unit = 1 metre), streamed inside a 160m radius around the player.
- Chunks use 3 LOD tiers. Outside the bubble, nothing is simulated, animated or rendered at full detail.
- Traffic, NPCs, props and effects are pooled and bubble-scoped. Dispose geometry, materials and textures on unload.
- Prefer instancing and shared materials. Avoid per-frame allocations. Clamp frame delta. Cap pixel ratio at 1.5.
- Chunks are built while driving, so `ChunkBuilder` and `Facades` must stay fast: about 4 ms for a typical chunk on a desktop. Building details go into the chunk's one mesh, never into a mesh of their own.
- Pool caps, draw distance, pixel ratio, shadow size and every picture effect per quality level live in `data/graphics.json` (Low/Med/High in the SET menu).
- Breakable props are baked into one mesh per chunk. Add new ones in `data/props.json`, never as separate meshes.

## Surfaces: textures and palettes
- `js/core/TextureFactory.js` paints every texture into offscreen canvases at start-up. No image files. All layers share two texture arrays (`detail`: tint and roughness, `relief`: normal, height, light), so one mesh can mix materials in one draw call. Add a surface to `PLAIN` or a window style to `WINDOWS` there.
- Each vertex names its texture (`surface` attribute). `writer.wear('planks')` or `{ skin: 'planks' }` sets it, otherwise the `SKINS` table in `Surfaces.js` picks one by colour. Textures are placed by world position in metres, so nothing stretches. Plain layers average to neutral: the vertex colour decides the hue.
- Building blocks in `WorldMap` and `Landmarks` carry `windows`, `shop`, `skin` and `dress`. `js/world/Facades.js` adds cornices, awnings, balconies, roof units and pier timber from `dress`. It is only visual: solid blocks alone decide collisions.
- Each district has `base` (60%), `structure` (30%) and `accent` (10%) colours in `data/world.json`, plus `blend` (grass, paving, gravel share of its ground), `walk` and `roof`. Keep new things inside that palette.
- `relief` and `sharpness` in `data/graphics.json` switch normal maps, lit rooms behind windows and texture filtering per quality level. Low has none of them, so shading that matters must also be in the tint.

## Particles and game feel
- `js/core/ParticleSystem.js` is one pool of sprites in one draw call. Kinds, ambient effects and wind are in `data/particles.json`, sprites in `ParticleAtlas.js`. Call `city.particles.emit(kind, count, x, y, z, vx, vy, vz, scale)`.
- `js/world/Trails.js` draws skidmarks, ruts and wakes. `js/gameplay/WheelEffects.js` decides when. `js/world/Ambience.js` adds dust, mist, leaves and chimney smoke around the camera.
- Things that should feel physical use `js/core/Spring.js`: squash and stretch and lean (`PlayerController`), body dive, squat and roll (`Ride` in `VehicleView`), camera lag and jolts (`CameraRig`). These are only for show and never change the physics.
- Camera: `addShake(0..1)` for rumble, `jolt(x, y, z)` for a push in one direction, `kick(amount)` for recoil, `blast(x, z, target)` for explosions. All respect the device's reduced-motion setting.

## Picture: light, sky, water, post-processing
- `js/core/LightingSystem.js` owns the clock, sun and moon, sky fill, haze, exposure and the environment map. All colours and strengths by hour are in `data/atmosphere.json`. Missions only call `environment.setMood(name)`.
- `js/core/SharedUniforms.js` holds the uniforms every shader shares, and replaces three.js's fog. `scene.fog.near` is the haze density and `far` the draw distance.
- `js/core/Surfaces.js` holds the shared materials. A colour's gloss, metal and glow come from the `FINISHES` table there, keyed by the hex used in the model. Give a new lamp, neon trim or chrome part a listed colour, or add its colour to the table. `GroundEffects` finds a car's lamps by those colours.
- Only light a surface emits may bloom. Opaque shaders write that share to alpha. Unlit effects that should bloom use colours brighter than 1.
- `js/core/RenderPipeline.js` draws the frame. Low draws straight to the screen, Med and High go through `EffectComposer`. Anything that must be seen on Low cannot depend on post-processing.
- `js/world/GroundEffects.js` draws contact shadows and vehicle lights for moving things. `ChunkBuilder` bakes contact patches and street-lamp light for fixed things.
- Check a new look at Noon, Golden Hour and Night, on Low and High. Shadow type must stay `PCFShadowMap`: three.js 0.188 removed `PCFSoftShadowMap` and logs a warning.

## Input and debugging
- Landscape touch controls come first; every action also has a keyboard/mouse fallback.
- HUD swaps automatically between on-foot and driving layouts. Steering is switchable: buttons or joystick.
- Respect safe-area insets. Touch targets are at least 44px.
- **The on-screen Error Console (ERR button, `js/ui/ErrorConsole.js`) is permanent.** Never remove, hide or bypass it, and never swallow errors silently.
- `js/main.js` statically imports only the Error Console. Load everything else with dynamic `import()` after it is installed, so load and syntax failures show on screen.

## World: Solara Coast
- Island districts: Driftwood Key, Coral Strip, Bayview Core, Port Solara. West riverside town: Riverbend.
- Connected by Highway 101 and the Solara River.
- Hard boundaries: closed north Hwy 101 bridge, ocean perimeter engine-kill, airspace ceiling.

## Playable trio
Mathew Turner, Ellie Monroe, Ray Mercer. Within 60m, or in the same vehicle, switching is a 0.5s camera glide with no pause (`CharacterSwitch.hop`). Farther away it is the sky-zoom. Never show locked characters as available: ask `sandbox.unlocks`.

## UI
- Translucent dark glass: dark tinted panels, thin light borders, rounded corners. No live `backdrop-filter` blur: it is too slow on phones.
- Subtitles have a player setting: top or bottom of the screen. `HUDController` owns controls and menus, `StatusHud` owns read-only parts.
- HUD is DOM/CSS over the canvas and must not block touches outside its own controls.

## Action systems
- `js/gameplay/ActionLayer.js` connects combat, focus, police, radio and respawns. `main.js` only calls its `frame()` (real time) and `step()` (game time).
- Slow motion is `ActionLayer.timeScale`. Physics steps stay fixed at 1/60 s; never scale a step.
- Report crimes with `ActionLayer.crime(type, x, z)`. Points, star levels, units and roles live in `data/wanted.json`.
- Missions control heat with `WantedSystem.setHeatOverride({ min, max, frozen, noDecay })`, and `null` to release it.
- Police and hostile drivers are people in `PedestrianPool` with a `brain(person, dt)` function.
- Sounds are synthesised in `js/core/Sfx.js`. Spoken lines go through `VoiceSystem.say(tag)`; clips come from the voice generator (see Voices).

## Sandbox systems
- `js/gameplay/Sandbox.js` connects characters, shops, stick-ups, phone, statistics and saves. Like `ActionLayer`, it has `frame()` (real time) and `step()` (game time).
- Characters, perks and start positions: `data/crew.json`. Prices and robbery tuning: `data/economy.json`. Weapon prices: `data/weapons.json`.
- Shop, garage, safehouse and store locations: `zones` in `data/world.json`. Buildings facing another way use `turn` (quarter turns).
- A screen that stops time adds its name to `ActionLayer.paused` and deletes it on close.
- Saves go through `js/core/SaveGame.js`. When the shape changes, raise `SAVE_VERSION`, add a migration, and check every value read back.
- New touch controls must be listed in `CONTROLS` in `js/ui/HUDEditor.js`, so players can move them.
- Vehicles with an `owner` in `vehicleSpawns` are a character's own car: they persist, and their paint and upgrades are saved.

## Story canon: Chapter 1, "Driftwood Heat"
- Mathew and Ellie only. Intro (two years ago), Prologue "Last Call" (Ellie is arrested, 8 months pass), then Out the Gate, Last Few Bucks, Old Habits, Viktor's Villa, No Way Home. It ends in exile in Riverbend.
- Viktor (Chapters 1 and 2) and Victor Halvorsen are different people.

## Story canon: Chapter 2, "Riverbend Exile"
- Laying Low, Bad Timing (Ray Mercer joins), Loose Ends (Viktor dies), Casing the Strip (Dex, played as Ray), The Coral Strip Vault (Heist 1).
- It ends with the vault tray tagged as Victor Halvorsen's property.

## Story canon: Chapter 3, "High Tide"
- New Money, Old Enemies (Halvorsen and Agent Marcus Hale ambush them), Under the Thumb (Hale's blackmail), Causeway Convoy (Heist 2), Cracks in the Crew (Ray once testified for Hale), Bayview Federal Reserve (Heist 3), The Call.
- The Call has three endings: A "Cut the Deal", B "Take the Cash & Run", C "High Tide" (the true ending). After A or B, Ray is locked in free roam until C is finished. Once C is finished, nothing takes Ray away again.
- US English spelling in everything the player reads.

## Story unlocks
- `js/gameplay/Unlocks.js` owns what is open. Items and their "how to unlock" text: `data/unlocks.json`. Missions open items with `grants: { start, pass }` in `data/missions.json`.
- Anything new that the story should gate asks `unlocks.has(id)` or `unlocks.reason(id)`. Zones are matched by kind, safehouses by zone id.
- An ending takes items away with `loses` (see `Unlocks.revoke`), unless the ending named in `keeps` is done. The item's `gone` text says how to get it back.
- DEV mission buttons grant everything earlier missions open. `Unlock All (Sandbox)` opens everything.

## Story missions
- `js/gameplay/MissionEngine.js` runs everything in `data/missions.json`: missions, stages, checkpoints, cutscenes, hints and enemy stats. Add content there, not in code. Like `Sandbox`, it has `frame()` (real time) and `step()` (game time).
- Objective types live in `js/gameplay/Objectives.js` as `{ begin, step, skip }`. Every type needs a working `skip`, because DEV and the tests use it. One-off set pieces go in `MissionEvents.js`.
- A stage with `checkpoint` must describe its whole setup (player, cars, allies), because Retry and DEV jumps build the scene from it alone. Heat is inherited from earlier stages.
- `heat` on a stage is passed to `setHeatOverride`. `{ "max": 0, "frozen": true }` switches the police off.
- A mission with `choices` is offered through a ringing phone and `js/ui/Finale.js`, which also shows the credits. Each ending is its own mission with `parent`. Any ending completes the campaign and turns on Replay in the phone's log.
- `stop_vehicle` chases a car around `stops` until its health falls to `at`. `mood: "sunset"` on a cutscene changes the light.
- Other stage keys: `patrol` (police on foot), `people` (bystanders), `maxStars` (fail above it), `patience` (slower arrests), `barricade`.
- Mission vehicles set `vehicle.mission`, and story people set `keep`, so streaming never removes them. `cleanUp()` must undo everything a mission adds.
- Roles in `PedestrianPool`: `civ`, `cop`/`swat`/`fed`, `gang` (Syndicate enforcers) and `ally` (companions; the player cannot hit them). `KITS` there gives a role its own torso and head. `figure: 'name'` draws a person with a full hero model.
- Story lines live in `data/dialogue_ch1.json` to `data/dialogue_ch3.json`, with ids like `ch2_m6_01` and speaker ids. Never renumber published ids: voice files use them.
- Progress is saved only when a mission is passed or exited, never in the middle of one.

## Heists
- `data/heists.json` holds each heist: gross take, approaches, `slots` with the people for hire (cut, alarm window, vault time, glitch), `door` per approach and blueprint. `js/gameplay/Heists.js` owns plans, payout and vault doors; `js/ui/HeistBoard.js` is the board. Add a heist there, not in code.
- A heist mission sets `heist: true` and `variants: { smart, loud }` instead of `stages`. In its data, `$hacker`, `$driver` and `$gunman` stand for who was hired, and quoted names like `"$window"` for their numbers. `getaway` names the vehicle whose damage is charged.
- It starts from the board (at the hideout or in the phone), never from a start marker. Plans are saved in `campaign.plans`. Finished heists can be played again.

## Voices
- `tools/generate_voices.py` turns every line in `data/dialogue_*.json` into `assets/audio/voices/<line_id>.mp3` and lists the clips in `data/audio.json` (`{ line_id: path }`). Run it with `--dry-run` after changing dialogue.
- Normally it runs from the "Generate voices" GitHub Action. Never list a clip by hand: only files that exist may be in `data/audio.json`.
- A new speaker needs an entry in `CAST` in that script.
- When a line's text changes, delete its `.mp3`, because existing clips are skipped.

## Planned systems (build only in their phase)
- Phase 7C: UI screens.
- Android APK packaging.

## Target folder tree
```
hit-solara/
├── index.html          # viewport, importmap, canvas, HUD markup
├── CLAUDE.md
├── manifest.json       # installable PWA settings
├── css/                # hud.css, and story.css for missions and tutorials
├── js/
│   ├── main.js         # entry point
│   ├── core/           # engine services: AssetManager, loop, input, save
│   ├── world/          # chunks, LOD, districts, roads, water, boundaries
│   ├── entities/       # player, vehicles, NPCs, traffic
│   ├── gameplay/       # missions, wanted, Focus Mode, character switching
│   └── ui/             # HUD, touch controls, menus, ErrorConsole
├── data/               # JSON: map, missions, dialogue, tuning
├── assets/
│   ├── models/         # optional .glb overrides
│   ├── textures/
│   └── audio/
│       ├── voices/     # offline Edge-TTS output
│       └── sfx/
└── tools/              # offline dev scripts, never loaded by the game
```

## Code discipline
- Build only the requested phase. No speculative systems or placeholder modules.
- Keep modules small, with one responsibility each. Put tuning values and content in `data/`, not in code.
- Never rewrite or reformat files the task does not touch. Keep diffs tightly scoped.
- Delete a folder's `.gitkeep` when it gets its first real file.
- Before finishing: serve locally (`python3 -m http.server`), load the page, and confirm the Error Console is empty.
