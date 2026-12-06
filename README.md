# OpenCE Scripting — Halo: Combat Evolved with Sandboxed Lua 5.4 Studio

<p align="center">
  <img src="port/assets/icon/opence-icon.png" alt="OpenCE" width="128">
</p>

<p align="center">
  <a href="https://github.com/SutlabSol/OpenCE-Scripting/releases/latest"><img src="https://img.shields.io/github/v/release/SutlabSol/OpenCE-Scripting?label=Download&style=for-the-badge" alt="Download OpenCE-Scripting"></a>
  <a href="https://github.com/OpenCommunityEdition/OpenCE"><img src="https://img.shields.io/badge/Upstream-OpenCE-blue?style=for-the-badge" alt="Upstream OpenCE"></a>
  <a href="docs/LUA_SCRIPTING.md"><img src="https://img.shields.io/badge/Docs-Lua_5.4_Studio-10b981?style=for-the-badge" alt="Lua 5.4 Studio Guide"></a>
</p>

**OpenCE Scripting** ([SutlabSol/OpenCE-Scripting](https://github.com/SutlabSol/OpenCE-Scripting)) extends [OpenCommunityEdition/OpenCE](https://github.com/OpenCommunityEdition/OpenCE) (synced with upstream `main` `cda675c8`) with a **host-authoritative sandboxed Lua 5.4.9 scripting runtime (`STUDIO` gametypes)**, **SAPP compatibility**, **additive wire replication (`Msg 108` & `Msg 109`)**, and the cross-platform **OpenCE Gametype Creator (`v0.6.1`)**.

- **Zero Custom Maps Required:** Scripts inspect live scenario anchors (`map.anchor`), player spawns (`map.spawns`), and loaded map scenery (`map.scenery_catalog`), letting you play Prop Hunt, CS:GO Economy, Battle Royale, Smash Bros, Freeze Tag, Zombies, Dodgeball, and SAPP ports directly on stock, Custom Edition, and MCC maps.
- **Vanilla Wire Compatibility (`HALO_PORT_NETWORK_VERSION = 44`):** Scripts run **only on the match host or dedicated server**. Joining clients never download or execute Lua code and remain 100% network-compatible via bounded state sync (`_distributed_message_studio_entity` / `_distributed_message_studio_fx`).
- **All OpenCE Platforms Supported:** Works out of the box across **Windows, Linux, Dedicated Servers, Android APK (`GametypeImportActivity`), Web/WASM (`gametypes-worker.js` OPFS importer)**, and **macOS / Linux / Windows / PWA Gametype Creator**.
- **19 Ready-to-Play Presets & 12 Mutator Bricks Included:** All desktop releases pre-package [`deploy/studio_gametypes/*.toml`](deploy/studio_gametypes) into `gametypes/`.

See the quick guide in [docs/LUA_SCRIPTING.md](docs/LUA_SCRIPTING.md) and the full engineering overview in [docs/OpenCE_Lua_Studio_Dev_Brief.html](docs/OpenCE_Lua_Studio_Dev_Brief.html).

---

## Table of Contents (OpenCE Scripting)

- [Architecture & Wire Protocol (`v44` + `Msg 108/109`)](#architecture--wire-protocol-v44--msg-108109)
- [Security Model & Host Controls](#security-model--host-controls)
- [Lua 5.4.9 API & SAPP Compatibility](#lua-549-api--sapp-compatibility)
- [OpenCE Gametype Creator (`gametype-creator/`, `v0.6.1`)](#opence-gametype-creator-gametype-creator-v061)
- [Included Starter Presets (19 Playable Modes)](#included-starter-presets-19-playable-modes)
- [Cross-Platform Usage Guide](#cross-platform-usage-guide)
- [Automated Verification & Test Suites](#automated-verification--test-suites)
- [Upstream OpenCE Features, Building & Licensing](#a-copy-of-halo-combat-evolved-is-required)

---

## Architecture & Wire Protocol (`v44` + `Msg 108/109`)

1. **Single Portable `.toml` Bundle (`gametypes/<slug>.toml`, `<= 256 KiB`):**
   - Extends OpenCE's standard `server_toml.c` format with optional `[studio]` metadata (`description`, `author`, `sapp_compat`, `script_file`) and `[script]` (`lua` inline source, `file`, `sapp_compat`).
   - Standard/vanilla `.toml` gametypes work identically alongside Studio bundles and remain unaffected when no `[studio]`/`[script]` table is loaded.
   - Appear in the multiplayer menu under **Select Gametype → STUDIO** (`port/assets/menus/ce/strings.xml`), on dedicated servers via `sv_map` / `sv_gametype_reload`, and in the dedicated server Web Admin UI with a `STUDIO` badge and **Reload Studio** button.
2. **Additive Replication Messages (`port/linux/game/network_studio_fx.c`):**
   - **Msg `108` (`_distributed_message_studio_entity`):** Replicates per-player dynamic disguise scenery/object definition index (`render_objects.c` + `collision_models.c` dynamic hitbox swap), yaw lock & ground-slope alignment, player scale quantization (`0.25x..4.0x`), 3rd-person orbit camera flag (`director.c`), and entity taunt sound triggers.
   - **Msg `109` (`_distributed_message_studio_fx`):** Replicates native HUD countdown timer state, up to `24` per-slot HUD text banners, screen flash fade cues, `3D` spatial/unspatialized sound triggers, up to `8` dynamic navpoints, and up to `24` runtime Stock-Map Forge scenery props.

---

## Security Model & Host Controls

All Lua execution is **host-authoritative only**; clients execute zero untrusted script code. Both the embedded Lua VM and network/TOML parsers are hardened against untrusted `.toml` bundles and malicious chat/network inputs:

- **Stripped Standard Libraries (`port/third_party/lua54/` + `studio_lua.c`):**
  - `liolib.c`, `loslib.c`, `loadlib.c`, `lcorolib.c`, `ldblib.c`, `linit.c`, `lua.c`, and `luac.c` are omitted at compile time (documenting MIT notice in [`port/third_party/lua54/LICENSE`](port/third_party/lua54/LICENSE)).
  - Only `base`, `table`, `string`, `math`, and `utf8` are opened; `dofile`, `loadfile`, `load`, `collectgarbage`, and `coroutine` are forced to `nil` at state initialization.
- **CPU, Memory & ReDoS Defenses (`studio_lua.c`):**
  - **Custom Allocator Cap (`studio_lua_alloc`):** Strictly enforces a **`4 MiB`** VM heap cap per match.
  - **Sticky Instruction Watchdog:** Arms `LUA_MASKCOUNT` at **`150,000` instructions**. On timeout, `studio_lua_watchdog` re-arms itself with a **`1`-instruction sticky hook** while `call_depth > 0` so nested `pcall` loops cannot escape, and automatically halts the VM after **`3` consecutive timeouts**.
  - **ReDoS & String Expansion Guard:** Wraps `string.find`, `string.match`, `string.gmatch`, `string.gsub`, and `string.rep` with a **`4,096`-byte** string/output cap and **`256`-byte** pattern cap.
  - **C-Side Bounded Cooldowns:** `pl:cooldown(key, sec)` stores state in a fixed C buffer (`128` entries) rather than an unbounded Lua table.
- **World, Entity & Storage Guards:**
  - **Pure C89 Finite Math Checks (`studio_finite_f` / `studio_fx_finite_f`):** IEEE-754 finite checks avoid `-std=gnu89 -D__STRICT_ANSI__` issues and reject `NaN`/`Inf` coordinates beyond `±5000` units (`<= 10000` over Msg `109`).
  - **Owned Spawn Quotas:** Lua `world.spawn()` is capped at **`8` spawns/tick** and **`64` active tracked objects**, and `world.delete()` only removes object handles owned by the active Lua VM.
  - **Chat & Traceback Protection (`network_chat.c`):** Muted players (`chat_mute_find()`) are blocked before `studio_gametype_chat_command()` runs; runtime Lua errors log full details to host logs while broadcasting a generic notice (`"[Studio] Script error (see host log)"`).
  - **Strict TOML & Storage Safety (`server_toml.c`, `studio_runtime.c`):** Whitelists `[studio]` and `[script]` keys/types, rejects non-`.lua` / path-traversal / absolute paths in `server_gametype_script_path_valid()`, and persists `storage.get`/`set` into namespaced, newline-sanitized atomic temp files (`_studio_storage_<slug>.dat`, flushed every 300 ticks, round/map end, and shutdown).
- **Packet Validation (`network_studio_fx.c`):** Rejects unreliable/out-of-state client control messages, validates every Msg `108`/`109` tag group (`SOUND_DEFINITION_TAG`, `OBJECT_DEFINITION_TAG`), clamps timer/flash/nav ticks, strips non-printable HUD characters via bounded copying, and caps client Forge prop rebuilds (`<= 24` ops per `30` ticks).

### Host Configuration Controls (`config.toml` & Env Vars)

| `config.toml` Key | Environment Variable | Default | Purpose |
| --- | --- | --- | --- |
| `server.lua_scripts` | `HALO_SERVER_LUA_SCRIPTS` | `true` | Enable or disable host-side sandboxed Lua 5.4 script execution (`false` runs base C rules only). |
| `server.lua_allow_script_file` | `HALO_SERVER_LUA_SCRIPT_FILE` | `false` | Permit external `[studio].script_file` / `[script].file` `.lua` loads from `gametypes/` (keep `false` for inline-only bundles). |
| `server.lua_allow_storage` | `HALO_SERVER_LUA_STORAGE` | `true` | Allow per-gametype namespaced persistent storage (`storage.get` / `storage.set`). |

---

## Lua 5.4.9 API & SAPP Compatibility

- **Core Lua Namespaces:**
  - `studio`: `on(event, fn)`, `off(id)`, `remap(kind, from_tag, to_tag)`, `set_cheat(name, val)`, `log(msg)`
  - `world`: `players()`, `player(slot)`, `spawn(tag, x, y, z)`, `delete(obj)`, `spawn_prop(tag, x, y, z, yaw, scale)`, `delete_prop(slot)`, `clear_props()`, `raycast(...)`, `navpoint(...)`, `clear_navpoint(slot)`, `play_sound(...)`, `set_gravity(g)`, `aoe_damage(...)`
  - `map`: `name()`, `anchor(name)`, `spawns()`, `scenery_catalog(wl, bl)`
  - `match`: `broadcast(msg)`, `set_timer(sec, opts)`, `clear_timer()`, `end_round(team, reason)`, `end_game()`, `swap_teams()`, `tick()`, `seconds()`, `data`
  - `bots` & `storage` & `timer`: `bots.wanted_count()`, `bots.is_bot(slot)`, `storage.get(k)`, `storage.set(k, v)`, `timer.after(sec, fn)`, `timer.every(sec, fn)`, `timer.cancel(id)`
  - `StudioPlayer` methods: `alive()`, `team()`, `set_team()`, `score()`, `add_score()`, `pos()`, `eye_pos()`, `aim_dir()`, `vel()`, `set_pos()`, `set_vel()`, `add_vel()`, `health()`, `set_health()`, `shields()`, `set_shields()`, `set_max_vitality()`, `speed()`, `set_speed()`, `set_camo()`, `give_weapon()`, `strip_weapons()`, `ammo()`, `set_ammo()`, `give_grenades()`, `active_weapon()`, `kill()`, `freeze()`, `enter_vehicle()`, `exit_vehicle()`, `hud_text()`, `chat()`, `play_sound()`, `screen_flash()`, `set_scale()`, `set_camera()`, `set_model()`, `clear_model()`, `set_damage_mult()`, `set_melee_mult()`, `set_headshot_instakill()`, `set_allow_vehicles()`, `set_allow_pickups()`, `set_nav_target()`, `set_walk_locked()`, `get_prop_model()`, `cooldown(key, sec)`
- **Dispatched Events:** `match_start`, `match_end`, `tick`, `player_join`, `player_leave`, `player_pre_spawn`, `player_spawn`, `kill`, `damage_pre`, `lethal_damage`, `input_edge`, `weapon_fire`, `chat`.
- **SAPP Compatibility & Offline Translator:** Optional `sapp_compat = true` prelude supports `OnScriptLoad`, `OnScriptUnload`, `register_callback`, `cb.EVENT_*`, `say`, `say_all`, `player_present`, `player_alive`, `get_var`, and `timer`/`sapp_timer`. The Gametype Creator also includes an automatic **SAPP Translator** (`src/core/sappTranslator.ts`) that converts Windows Halo PC RAM offset patterns (`read_dword`, `write_float`, `get_dynamic_player`) into portable `StudioPlayer` / `world` calls.

---

## OpenCE Gametype Creator (`gametype-creator/`, `v0.6.1`)

A companion visual studio built with **React + TypeScript + Tailwind + Tauri v2**, available as a native desktop app (**Windows, Linux, macOS**) and an installable cross-platform **Web PWA**:

1. **Tier 1 — 12 Stackable Mutator Bricks (Zero Code):** Mix and configure any combination visually:
   - `grapple_hook` — Grappling Hook (`[Q]` Flashlight)
   - `double_jump` — Air Dash / Double Jump (`[Jump]`)
   - `shrinking_storm` — Battle Royale Storm Ring
   - `vampiric_kills` — Vampiric Lifesteal on Kill
   - `headshot_bonus` — SWAT Headshot Instakill
   - `killstreak_drops` — Killstreak Care Packages
   - `scale_madness` — Mini Spartans / Grow on Streak
   - `low_gravity` — Low Gravity / Moon Physics
   - `smash_knockback` — Smash Bros Knockback Impulse
   - `spawn_protection` — Spawn Protection Invulnerability
   - `forge_cover_pack` — Stock-Map Midfield Forge Cover
   - `third_person_cam` — Third-Person Orbit Camera (`!cam`)
2. **Tier 2 — Visual Mode Designer:** Configure vanilla Halo rules, cheats, custom Role/Class loadouts, `!buy` cash shop, Tag Remaps, Smart Map Zones with interactive **2D `.map` Radar & Scenery Tag Inspector** (parses Xbox `v5`, PC `v7`, Custom Edition `v609`), Stock-Map Forge props (up to `24`), and visual Event Triggers.
3. **Tier 3 — Script Studio, Linter & Deployment:** Full Lua editor with SAPP migration translator, offline `server_toml` + Lua sandbox linter, shareable `#gt=` URL state links, one-click native **Save & Launch** / **Dedicated Server** (`halo` / `halo.exe`), and live **HTTP RCON push + `sv_gametype_reload`**.

```sh
# Run or build Gametype Creator locally
cd gametype-creator
npm ci
npm run typecheck && npm run test:core && npm run build
cargo build --release --manifest-path src-tauri/Cargo.toml   # Optional native desktop binary
```

---

## Included Starter Presets (19 Playable Modes)

| File (`deploy/studio_gametypes/`) | Menu Name | Base Engine | Gameplay Summary |
| --- | --- | --- | --- |
| `alpha_infection.toml` | `Alpha Inf` | `infection` | Strong Alpha Zombies (`[Q]` leap impulse), infection conversion, buffed Last Man Standing. |
| `battle_royale.toml` | `Storm BR` | `slayer` | Shrinking Battle Royale ring centered on `map_center` with supply drops & HUD radar. |
| `crazy_king_chaos.toml` | `Chaos King` | `king` | Moving King of the Hill with random Chaos Mutators every 30s (Mini Spartans, Moon Grav, Vampirism, Titans). |
| `csgo_economy.toml` | `CS:GO S&D` | `team_slayer` | 1-life tactical rounds, `!buy` economy, A/B Bomb Sites (`[E]` plant/defuse), timer, halftime swap. |
| `freeze_tag.toml` | `Freeze Tag` | `team_slayer` | Lethal hits freeze players into ice statues; teammates stand nearby to thaw allies. |
| `grapple_arena.toml` | `Grapple FFA` | `slayer` | High-mobility `[Q]` raycast grappling hook, air dash, and zero fall damage. |
| `gun_game_ladder.toml` | `Gun Game` | `gun_game` | 16-rung reverse progression ladder; melee demotes victims; Oddball Skull kill wins. |
| `horde_mystery_box.toml` | `Horde Box` | `team_slayer` | Works with OpenCE Bots or PvP teams; spend kill cash at the Mystery Box (`[E]`) for random weapons. |
| `juggernaut_titan.toml` | `Titan Boss` | `slayer` | `1.4x` scaled Juggernaut with Overshield + Fuel Rod Gun + navpoint crown transfer on death. |
| `mimic_slayer.toml` | `Mimic FFA` | `slayer` | Free-for-All disguise deathmatch: copy scenery (`[E]`), lock (`[Q]`), ambush with rockets & shotguns. |
| `oddball_hot_potato.toml` | `Hot Potato` | `oddball` | Holding the skull scores points, but every 15s it triggers an AoE detonation unless dropped. |
| `one_in_chamber.toml` | `1 in Chambr` | `slayer` | 1-bullet lethal M6D Pistol + fatal melee; every elimination refunds +1 chambered round. |
| `prop_hunt.toml` | `Prop Hunt` | `team_slayer` | Classic Hide & Seek on stock maps using `[E]` scenery disguise, `[Q]` lock, 3rd-person cam & dynamic hitboxes. |
| `prop_tag.toml` | `Prop Tag` | `team_slayer` | Caught Props immediately convert into Hunters until the final Prop is eliminated. |
| `squad_classes.toml` | `Squad RPG` | `team_slayer` | 5 selectable classes (`!class scout\|heavy\|sniper\|medic\|ghost`) with active `[Q]` abilities. |
| `super_smash_halo.toml` | `Smash Halo` | `slayer` | Hits accumulate knockback `%` instead of health death — high `%` launches fighters flying. |
| `tactical_ctf_forts.toml` | `Fort CTF` | `ctf` | Stock CTF augmented with synced Forge base cover crates & `[Q]` sprint bursts. |
| `turbo_kart_race.toml` | `Turbo Race` | `race` | Vehicle Race featuring `[Q]` Nitro Boost and checkpoint Mystery Boxes (Overshield / Speed / EMP). |
| `vip_escort.toml` | `VIP Escort` | `team_slayer` | Escort the golden VIP to the extraction anchor to win for Red, or assassinate the VIP for Blue. |

---

## Cross-Platform Usage Guide

| Platform | How to Install & Run `.toml` Gametypes |
| --- | --- |
| **Windows / Linux Desktop** | Place `.toml` files in `gametypes/` next to `halo.exe` / `halo` (all 19 presets ship pre-installed in release builds). Select under **Create Game → Select Gametype → STUDIO**. |
| **Dedicated Server** | Drop `.toml` files into the server's `gametypes/` folder. Run `sv_map bloodgulch prop_hunt`, manage via the Web Admin UI (`STUDIO` chips + **Reload Studio**), or run `sv_gametype_reload` to hot-reload without restarting. |
| **Android APK** | Tap **Import Studio gametypes** on initial setup or use the launcher icon shortcut (**Import Studio gametypes** → `GametypeImportActivity`) to pick `.toml` files safely, or push via `adb push *.toml /sdcard/Android/data/com.halo.decomp/files/gametypes/`. |
| **Web / Browser (WASM)** | Open the **Gametypes** panel in the Web launcher (`#gametypes-panel`) and select `.toml` bundles (`gametypes-worker.js` stores them in OPFS `/data/gametypes/`). Host offline or over WebRTC rooms. |
| **Gametype Creator (macOS / Linux / Win / PWA)** | Use the native Tauri desktop app on Windows/Linux/macOS (`gametype-creator/`) or open the static **Web PWA** bundle on any desktop/mobile browser. |

---

## Automated Verification & Test Suites

```sh
# 1. Preset validation & Lua 5.4 sandbox invariants
python -m pytest -q tools/test_studio_lua.py tools/test_deploy_gametypes.py tools/test_checkpoint_epoch.py

# 2. Wire format & dedicated server Admin UI checks
python tools/network_format.py
node --test tools/server_ui_tests/

# 3. Web OPFS gametypes/mods/maps worker checks
node --test "port/web/tests/*.test.js"

# 4. Gametype Creator typecheck & core compiler/linter tests
cd gametype-creator && npm run typecheck && npm run test:core
```

---

## A copy of Halo: Combat Evolved is required

OpenCE does not include the game data. You **must provide your own Xbox disc image** (`.xiso` or `.iso`) of Halo: Combat Evolved. Every version of the game works. The maps of the European (PAL) version were made for a slower console - the game changes them to play as the North American (NTSC) maps do, so players of the two versions can play together.

1. Start the game (`halo.exe` on Windows and `halo` on Linux). 
2. At the first start you will get a pop up message asking for the disc image. Select it in the
   file picker. On Linux and Windows, a disc image (`.iso` or `.xiso`) next
   to the executable is used without the file picker. Where no file picker
   can be shown (on Linux, without the desktop portal or `zenity`), the game
   says to put the disc image next to the executable, and stops.
3. The game extracts the `maps` folder. Then the game starts.

The `maps` folder holds the Xbox maps only. If it holds Halo PC's maps
instead (a Halo PC or Custom Edition install's `maps` folder), the game says
so and stops: Custom Edition maps go in `custom_maps` folder, beside `maps` folder.

On Linux and Windows, the game puts `maps` next to the executable. On
Android, copy the disc image to the phone first. The app puts `maps/` in its
data folder. Refer to [port/android/README.md](port/android/README.md). On
the web, the page copies `maps/` out of the disc image into the browser's
storage for the site - nothing is uploaded ([port/web/README.md](port/web/README.md)).

## Download

### OpenCE Scripting (`v0.6.1`) Releases

Releases of this fork (including pre-installed Lua 5.4 Studio presets and the companion Gametype Creator) are published on [**SutlabSol/OpenCE-Scripting Releases**](https://github.com/SutlabSol/OpenCE-Scripting/releases/latest):

| Package | Contents & Target Platforms | Download |
| --- | --- | --- |
| **Windows Client & Server** | Complete `halo.exe`, `SDL3.dll`, `talking-timer.bin`, `brokers.txt`, `masters.txt`, docs, third-party notices, + `gametypes/` (4 vanilla + 19 Lua Studio presets) | [halo-windows-release.zip](https://github.com/SutlabSol/OpenCE-Scripting/releases/latest/download/halo-windows-release.zip) |
| **Gametype Creator (Windows)** | Native Tauri Windows desktop app (`OpenCE-Gametype-Creator-v0.6.1.exe`) + 19 presets + docs | [OpenCE-Gametype-Creator-v0.6.1-windows.zip](https://github.com/SutlabSol/OpenCE-Scripting/releases/latest/download/OpenCE-Gametype-Creator-v0.6.1-windows.zip) |
| **Gametype Creator (Web PWA)** | Cross-platform static PWA for Windows, macOS, Linux, Android, and iOS browsers | [OpenCE-Gametype-Creator-v0.6.1-web-pwa.zip](https://github.com/SutlabSol/OpenCE-Scripting/releases/latest/download/OpenCE-Gametype-Creator-v0.6.1-web-pwa.zip) |
| **Studio Presets Pack** | All 19 Lua 5.4 Studio `.toml` bundles for drop-in use on Linux, Android, Web, and Dedicated Servers | [OpenCE-Studio-Gametypes-Pack-v0.6.1.zip](https://github.com/SutlabSol/OpenCE-Scripting/releases/latest/download/OpenCE-Studio-Gametypes-Pack-v0.6.1.zip) |
| **Checksums** | SHA-256 verification sums for all release archives (`sha256sum -c SHA256SUMS`) | [SHA256SUMS](https://github.com/SutlabSol/OpenCE-Scripting/releases/latest/download/SHA256SUMS) |

GitHub Actions workflows ([`build.yml`](.github/workflows/build.yml), [`gametype-creator.yml`](.github/workflows/gametype-creator.yml)) also build **Linux**, **Android APK**, **Web/WASM**, and **Linux/macOS/Windows Gametype Creator** targets on push.

### Upstream OpenCE (`OpenCommunityEdition/OpenCE`) Reference Builds

| Platform | Release | Debug | Guide |
| --- | --- | --- | --- |
| Linux | [halo-linux-release.zip](https://github.com/OpenCommunityEdition/OpenCE/releases/latest/download/halo-linux-release.zip) | [halo-linux-debug.zip](https://github.com/OpenCommunityEdition/OpenCE/releases/latest/download/halo-linux-debug.zip) | [Linux](port/linux/README.md) |
| Windows | [halo-windows-release.zip](https://github.com/OpenCommunityEdition/OpenCE/releases/latest/download/halo-windows-release.zip) | [halo-windows-debug.zip](https://github.com/OpenCommunityEdition/OpenCE/releases/latest/download/halo-windows-debug.zip) | [Windows](port/windows/README.md) |
| Android | [halo-android-release.zip](https://github.com/OpenCommunityEdition/OpenCE/releases/latest/download/halo-android-release.zip) | [halo-android-debug.zip](https://github.com/OpenCommunityEdition/OpenCE/releases/latest/download/halo-android-debug.zip) | [Android](port/android/README.md) |
| Web | [halocombatevolved.com](https://halocombatevolved.com/) (or [halo-web-release.zip](https://github.com/OpenCommunityEdition/OpenCE/releases/latest/download/halo-web-release.zip) for your own server) | [halo-web-debug.zip](https://github.com/OpenCommunityEdition/OpenCE/releases/latest/download/halo-web-debug.zip) | [Web](port/web/README.md) |


Release build is recommended for regular play. 

The debug build stops at the first failed check (assertion) and writes it to the log, so use it when you want to find and report problems.

The game updates itself. At start-up it looks for a newer release, and asks
if you want to install it. Refer to "Updates" in
[port/linux/README.md](port/linux/README.md#updates). The web site offers
each new build when it is out.

Each build of the `main` branch that passes on all four platforms is a new
release, and the web site then plays it. The [Releases](https://github.com/OpenCommunityEdition/OpenCE/releases)
page keeps the last five releases. If the latest build has a problem, get
an older build from that page.

Each release also has `SHA256SUMS`, the SHA-256 of each of its files, and
`SHA256SUMS.sig`, that file's Ed25519 signature by the project's release
key, whose public key is [deploy/release-key.pub](deploy/release-key.pub).
`sha256sum -c --ignore-missing SHA256SUMS` checks the downloads, and
`tools/release_sign.sh verify SHA256SUMS` (OpenSSL 3) the signature.

The Linux README also covers the controls, every setting and the multiplayer features. These are almost the same on all platforms. The settings are in `config.toml` next to the game, and many are in the menus too.

The Arch-based distribution release is available on the [AUR](https://aur.archlinux.org/packages/opence-bin).

## Multiplayer 

- **Supports up to 128 players** on up to 128 machines and up to 4 players on each device in split screen.
- **Every platform plays together:** Windows, Linux, Android and the browser all support cross-play! On a local network, the native builds can play LAN. Browser players can play each other in rooms over WebRTC ([port/web/README.md](port/web/README.md)).
- **Peer-to-peer internet hosting:** join through the server browser or an invite link. A host lists a game as public in the server browser, or keeps it private for players with the invite link. With the Discord integration, the host can also send the invite through Discord.
- **Online co-op campaign:** with settings for friendly fire, player collisions and the number of enemies as a multiplier based on per player or static. 
- **New gametypes:** SWAT, Infection, Gun Game and Hardcore (Slayer, CTF, Oddball and King), in Select Gametype's OPENCE bank; Edit Gametypes' OPENCE OPTIONS gives any gametype their rules ([port/linux/README.md](port/linux/README.md), "OpenCE gametypes").
- **Voice Chat:** push to talk (V) or an open microphone (can be changed in the menu's audio settings)
- **Map sharing:** a player who does not have the game's Custom Edition map downloads it from the other players.
- **Moderation:** the host can kick and ban players from the scoreboard menu or the `kick` and `ban` console commands. Players can vote to kick. 
- **Scrollable Scoreboard:** the mouse wheel or PageUp / PageDown scrolls through list of players in large multiplayer lobbies. 
- **A new netcode:** each machine moves its own player at once, and the host makes the decision for the game. Refer to [port/linux/NETCODE.md](port/linux/NETCODE.md).
- **Official dedicated server hosting:** [Zenith Hosting](https://zenith.hosting/host/opence) is the official host for OpenCE Fleet. Get your own dedicated servers in one click, managed from one dashboard.

[![Deploy with Zenith](https://cdn.zenith.hosting/buttons/deploy-with-zenith.svg)](https://zenith.hosting/host/opence)

## Custom Edition Maps

Halo Custom Edition maps are placed in `custom_maps` folder, not in the `maps` folder itself. It requires `bitmaps.map`, `sounds.map`, and `loc.map` in the `custom_maps` folder, which you must copy over from your existing installed copy of Halo Custom Edition. The maps folder is only for Xbox maps that's extracted from your disc image, not Halo Custom Edition. 

Halo PC Gearbox exclusive maps (Ice Fields, Death Island, Danger Canyon, Infinity, Timberland and Gephyrophobia) **are not included by default**. They would need to be copied over from your existing Halo Custom Edition install's `maps` folder into `custom_maps` folder too.

Once that's setup, the maps will appear on CUSTOM SINGLEPLAYER and CUSTOM MULTIPLAYER in the map list in Campaign's New Game, and on the Map screen of Create Game (Internet or LAN). A CUSTOM SINGLEPLAYER map plays as a campaign level, alone or as
online co-op.

Maps that require OpenSauce are not compatible.

Both the server browser and the LAN browser support automatic map downloads - when you join a game it will download the custom maps from other players, with any of `bitmaps.map`, `sounds.map` and `loc.map` you are missing. This works on a LAN and on the
Internet, when the host has map sharing enabled (on by default).
Refer to [docs/custom_edition_caches.md](docs/custom_edition_caches.md).

## MCC maps and campaigns

OpenCE supports Halo 1 MCC maps, including Workshop multiplayer maps and campaign packages. Compatibility is experimental; some maps or scripted features may not work correctly.

### Windows and Linux

1. Install Halo: Combat Evolved through your copy of MCC on Steam.
2. Subscribe to the Halo 1 Workshop maps or campaigns you want and let Steam finish downloading them.
3. Start OpenCE and open the MCC map or campaign selector.

**Steam Discovery and Campaign Missions are enabled by default.** Existing configurations retain your previous choices. Find these settings under **Settings > Network Setup > Map Sharing > MCC Packages**.

OpenCE reads installed Workshop packages directly. When a map needs MCC's shared base resources, it can also read them directly from your installed MCC copy. **You do not normally need to extract or copy those resources yourself.** Package-supplied resources take priority, and Steam does not need to stay open while you play.

If a newly downloaded package is missing, reopen the map list or restart OpenCE. If your Steam installation is not detected, set its installation or library folder in the existing `[paths]` section of `config.toml`:

```toml
[paths]
steam = 'C:\Steam'
```

### Android

Download MCC's shared files and Halo 1 Workshop maps directly in OpenCE:

1. Open **Settings > Network Setup > Steam Workshop**.

2. Sign in with a Steam account that owns **Halo: The Master Chief Collection** and **Halo: Combat Evolved Anniversary**, then complete Steam Guard approval if requested.

3. Use **MCC File Status** to download the shared resources, then **Browse Workshop** to find and install Halo 1 maps or campaigns.

When you join an MCC game while signed in, OpenCE can install its Workshop package and missing shared resources directly from Steam. It checks the package against the host's copy; if it differs or the download fails, the existing host-download prompt remains available. See the [Steam Workshop guide](docs/steam_workshop.md).

**Manual installation remains a fallback:** copy a complete Workshop package folder or ZIP from your PC. Quit OpenCE, long-press its launcher icon, choose **Import MCC maps**, then select **Workshop package**. Import required base resources using **Singleplayer shared resources** or **Multiplayer shared resources**. See the [Android import guide](port/android/README.md#importing-mcc-packages).

Workshop packages are stored on your PC under `steamapps/workshop/content/976730/<workshop ID>`. Keep their maps, package resources, JSON metadata and artwork together.

### Browser

Import your Xbox data first, then use **Custom maps** to import CE files or an MCC package folder. See the [browser import guide](port/web/README.md#custom-edition-and-mcc-imports) for supported layouts and storage limits.

### Local installation

Copy the complete downloaded Workshop folder from `steamapps/workshop/content/976730/<workshop ID>` into `mcc_maps`. Keep its contents unchanged: OpenCE reads the nested maps, metadata and previews, showing the authored mod and level names instead of the numeric folder name. Steam Discovery is not required for local packages.

The manual method still works: create `mcc_maps/MyCampaign` and place `.map` files directly inside it, with any supplied `bitmaps.map` and `sounds.map`. Metadata and previews are optional; without them, the menu uses folder/map names and its placeholder picture. Do not mix resources from different packages.

If Steam Discovery is unavailable or disabled, required base resources can be copied from your MCC installation into these locations:

| MCC installation file | OpenCE destination |
| --- | --- |
| `halo1/maps/bitmaps.map` | `mcc_maps/_shared/singleplayer/bitmaps.map` |
| `halo1/maps/custom_edition/bitmaps.map` | `mcc_maps/_shared/multiplayer/bitmaps.map` |
| `halo1/maps/custom_edition/sounds.map` | `mcc_maps/_shared/multiplayer/sounds.map` |

These are MCC's resources, including its own `custom_edition` directory. Self-contained packages do not need shared resources. See the [package layout guide](docs/mcc_maps.md#installation-and-menus) for manual layouts and supported metadata.

### Selecting a map

Choose **MCC Singleplayer** or **MCC Multiplayer**, open the package and select a level.

Campaign Missions uses the package's metadata for mission order and progression. Supported titles and previews appear automatically.

### Hosting and sharing

**Share Maps** in **Server Setup > Map Sharing** covers CE maps and eligible
MCC packages automatically. MCC downloads ask for the joining player's consent
and install separately, preserving their existing copy. Actual base resources
are never sent: each player must provide matching local copies when required.
A Workshop link opens Steam on desktop, with an explicit browser fallback.
OpenCE does not update manually installed or host-downloaded packages for you.

Dedicated servers use the same sharing setting and can host MCC multiplayer
maps and co-op campaigns. See the [dedicated-server guide](docs/dedicated_server.md#mcc-maps).
MCC loading remains separate from Xbox and Custom Edition loading; see
[MCC support and limits](docs/mcc_maps.md) for details.

## Mods

Mods go in a `mods` folder next to `maps`. Each mod is a folder of Halo PC tag files, as the Halo Editing Kit and Invader make them, with a `mod.toml` describing it. Every mod in the folder is on by default. Mods in the main menu turns them on and off and sets their order. Think of it like a resource pack list, the mod at the top plays over the ones below it. The game also refuses mods that say they cannot be played together. 

Refer to [docs/mods.md](docs/mods.md) to make your own.


## Graphics

The game retains the original look and feel as it did on the Xbox by default. The video settings menus have additional options that go beyond it.

**Display**

| Option | What it does | Default |
| --- | --- | --- |
| DISPLAY MODE, RESOLUTION, WINDOW SIZE | Fullscreen, borderless or windowed, at any resolution (F11 switches) | Borderless, at the display's resolution |
| RESOLUTION SCALING | Draw at the window's resolution, or at the Xbox's 640x480 and scale it up | Native resolution |
| V-SYNC, FRAME RATE LIMIT | Wait for the display, or run free up to a frame cap; works with G-Sync and FreeSync | V-sync on |
| SMOOTH MOTION | A frame for every refresh of the display (60, 120, 240 Hz and more), blended between the game's 30 ticks a second | On |
| INSTANT AIM | In first person, the view turns the frame the mouse moves, not up to two ticks later | On |
| MAIN MENU | Custom Edition's menus, or the original Xbox menus (no server browser, internet play or these settings there; Y or Tab on the Xbox main menu switches back) | PC |
| FOV, VIEWMODEL FOV | Field of view of the view and of the weapon and hands, from 80 to 150 degrees | Stock |

**Image quality**

| Option | What it does | Default |
| --- | --- | --- |
| ANTI-ALIASING | FXAA, SMAA, MSAA or SSAA | Off, as on the Xbox |
| TEXTURE FILTERING | Anisotropic filtering, from 2 to 16 - provides sharper floors, walls and terrain at an angle | Off, as on the Xbox |
| DYNAMIC LIGHTING | Choose which projectiles, muzzle flashes, shields and vehicles light nearby surfaces under Video Setup → Graphics → Dynamic Lighting | Off |
| SHADOW MODE | Under Graphics → Shadows on desktop, choose Hard for crisp edges or Soft for filtered edges. Enabled lights can cast shadows across objects and level geometry. The mode takes effect on the next map load | Classic |
| SHADOW RESOLUTION | Classic object shadows scale up to 1024 pixels. Hard and Soft offer 128, 256, 512, 1024, 2048 or 4096 pixels per side | 128 |
| SUN SHADOWS, DISTANT SUN SHADOWS | Cast shadows in the direction of the map’s sun. Distant Sun Shadows extends their reach, including when zoomed in | Off |
| PER-PIXEL LIGHTING | Lights models for each pixel, without the facets of the Xbox's per-vertex lighting | Off |
| MODEL DETAIL | Keep more model detail at a distance at high resolutions, or always the most detailed | Stock |
| HDR, HDR DISPLAY | Keeps explosions, plasma and the sun's glare past white and tone maps them; on an HDR monitor, shows them brighter than white | Off |
| HIGH-RES HUD, HIGH-RES TEXT | The HUD from hand-drawn redraws at 8x the size, and text in the Overpass font, sharp at any resolution | On |

**Extras**

| Option | What it does | Default |
| --- | --- | --- |
| LEGS | See your own legs when you look down in first person | Off |
| ARM SHIELDS | The energy shield's flare on your first-person arms too | Off |
| SHIELD GLOW, GLOW INTENSITY | Energy shields light up what is around them as they flare | Off |
| SHIELD COLOR | Your own shield in a multiplayer armor color, as your machine draws it | Default |
| OVERSHIELD | The overshield's own color, rising up the body as it charges | Off |
| PASSENGER THIRD PERSON | Third-person view for Warthog and Scorpion passengers (Campaign-only) | Off |


## How to build the game

You do not need the Xbox SDK. The port supplies the SDK declarations that
the game uses. Refer to [port/include/xdk](port/include/xdk/README.md).

To build the game:

1. Install Python and [ninja](https://ninja-build.org/).
2. Install the tools for your platform. Refer to the README for the
   platform.
3. In the root folder of the repository, enter `python configure.py`.
4. Enter `ninja` with the target for the platform:

| Target | Result |
| --- | --- |
| `ninja linux` | `build/linux/halo` |
| `ninja windows` (on Windows, or on Linux after `configure.py --windows-cross`) | `build/windows/halo.exe` and `SDL3.dll` |
| `ninja android_apk` | `port/android/app/build/outputs/apk/debug/app-debug.apk` |
| `ninja web` | `build/web/site/`, the web site (`python tools/web_serve.py` serves it) |

If you enter `ninja` without a target, ninja builds the game for the
computer that you use.

`tools/ci_build.py` makes the same builds as GitHub Actions. For example,
enter `python tools/ci_build.py linux release`.

### Build options

Give these options to `configure.py`:

| Option | Result |
| --- | --- |
| (none) | A debug build. A failed assertion stops the game. |
| `--release` | A release build. The game does not examine assertions, as in the retail game. |
| `--portable` | The Linux and Windows builds operate on all x86-64 processors. The Linux build also operates on older distributions and on SteamOS: refer to "Portable build" in [port/linux/README.md](port/linux/README.md#portable-build). Use this option for builds that you give to other persons. |
| `--lto=thin`, `--lto=off` | Less link-time optimization. The link is faster. |
| `--pgo=off` | No profile-guided optimization. |
| `--pgo=train` | Records a new optimization profile. Refer to "Optimization profiles". |
| `--profile` | A profiling build. It records CPU times. Refer to "Profiling builds". |
| `--web-emcc PATH` | The Emscripten `emcc` for `ninja web` (else the one on the PATH, or `~/emsdk`'s). |

Without `--portable`, the Linux and Windows builds use all the instructions
of the processor that builds them (`-march=native`). Such a build does not
always start on a different computer.

## For developers

### Testing

The tests are listed in [AGENTS.md](AGENTS.md) ("Testing"). Most run
without the game data, in GitHub Actions too.

One check needs the retail maps, so it runs on your own computer (or on a
self-hosted runner), not in GitHub Actions: `tools/net_compare.py` plays
two builds together in a network game on one computer and checks that they
stay in step. Run it when a change can alter how a build calculates the
game, as a change to the simulation, the compiler or the maths does,
before it is merged. For example, to check a build with such a change
against a build without it:

```sh
python tools/net_compare.py --a build/linux/halo --b <other checkout>/build/linux/halo \
    --data <folder with maps/> --maps bloodgulch,beavercreek,hangemhigh --swap
```

Each game prints PASS or FAIL. A FAIL names the first player, tick and
value that differ. Refer to "Comparing two builds" in
[port/linux/NETCODE.md](port/linux/NETCODE.md).

### Optimization profiles

The builds use profiles of the game to optimize the code:

- `pgo/halo_linux.profdata` for Linux and Android.
- `pgo/halo_windows.profdata` for Windows.

The profiles need clang 22 or later. With an older clang, the builds do not
use the profiles.

To record a new profile:

1. Delete the profile.
2. Enter `python configure.py --pgo=train`.
3. Enter `ninja linux` or `ninja windows`.

The build then plays the main menu and the first minute of each campaign
level. This procedure continues for approximately 15 minutes. The game
data must be in `assets/`.

### Profiling builds

A profiling build records where the game spends its time.

1. Enter `python configure.py --profile`, then build as usual.
2. Start a recording. Enter `profile_record` in the console (or the telnet
   console), or set `debug.profile_record = true` in `config.toml`. To
   record each game of a session, also set
   `debug.profile_record_when = "game"`.
3. Stop the recording. Enter `profile_stop`, load another map, or quit.

The game writes numbered `.part<n>.json` files under `profiles/` in its data root
and logs their paths. Parts are retained after the recording stops. Logs go to
standard error; a Windows release build without standard error writes them to
`halo.log` next to `halo.exe`.

`tools/net_report.py` is a helper for developers. Enter
`python tools/net_report.py <recording.part1.json>` to read a recording
as tables. The command also writes `<recording>.summary.txt`, a short text
file.

| Command | Result |
| --- | --- |
| `profile_record [seconds]` | Starts a recording. With a number of seconds, the recording stops after that time. |
| `profile_stop` | Stops the recording. |

`debug.profile_memory` sets the memory of a recording in MB (default 256,
from 4 to 1024). A recording has no length limit:
the game writes a part each time the memory is full. Refer to "Settings" in
[port/linux/README.md](port/linux/README.md).

On Android, the files are in `/sdcard/Android/data/com.halo.decomp/files/profiles/`.
Enter `adb pull` to copy the recording parts to a computer.

A profiling build plays with normal builds. It does not use
`--pgo=train`.


## Credits

The decompilation is of the Xbox build 2342 (`cachebeta.exe`, SHA-256
`4cc87b45f721270392a96f1674ed2b5cd4a7bb4355faeab4531d1cf1884d9520`).
OpenCE starts from the decompilation of
[bnunu/halo-1](https://github.com/bnunu/halo-1), which is a fork of
[punpckhdq/halo](https://github.com/punpckhdq/halo). The artists of the
high-res redraws are in [AUTHORS.md](AUTHORS.md). The main contributors are Jonas Volman (@bnunu) and MrBruh (@cybersecurity). Everyone else who has contributed is on the
[contributors page](https://github.com/OpenCommunityEdition/OpenCE/graphs/contributors).

The high-res HUD (the HIGH-RES HUD setting) is built on the HUD work of
Aerocatia and Jessie in
[Halo PC Restored](https://github.com/Aerocatia/halopc-restored); many
thanks to both of them for it.

## Licence

OpenCE is free software: you can give it to others and change it under the
terms of the GNU Affero General Public License as published by the Free
Software Foundation, version 3 of the License or (at your option) any later
version (`AGPL-3.0-or-later`). It comes with no warranty. The full text is in
[LICENSE](LICENSE).

- **From the change.** The AGPL applies from the commit that made the change,
  and to each release built from that commit or a later one. Earlier
  releases, and the source at every earlier commit, were released under
  [CC0 1.0](LICENSES/CC0-1.0.txt) and stay that way.
- **What OpenCE builds on.** The decompilation of
  [punpckhdq/halo](https://github.com/punpckhdq/halo) is under the AGPL 3.0
  from 17 October 2026, and under CC0 1.0 before that date.
  [bnunu/halo-1](https://github.com/bnunu/halo-1) is under CC0 1.0.
- **Contributions** are under `AGPL-3.0-or-later`. A change taken from a
  project under GPL 3.0 keeps that licence and its notices; the GPL 3.0 and
  the AGPL 3.0 let the two be combined (section 13 of each).
- **Hosts and servers.** If you change the game and let other persons play
  with your version over a network (for example, as the host of an internet
  game, or on a web site), the AGPL asks you to offer them the source of
  your version (section 13). The game as released has its source here, and
  each release's source is its tag (`build-<n>`).
- **Third-party code, fonts and art** keep their own licences, which are
  next to them (`port/third_party` — including Lua `5.4.9` under the MIT Licence in [`port/third_party/lua54/LICENSE`](port/third_party/lua54/LICENSE), `port/assets/fonts`,
  `port/assets/icons`, `port/assets/text_filter`). The release downloads and
  the web site's `licenses.txt` carry their notices.
- **The talking timer's voice** is recorded by Rose on Toast
  (https://www.instagram.com/NyxFinSharkCat/), under CC BY 4.0
  (`port/assets/sound/talking_timer`).
- **Halo is not covered.** The licence covers the work of OpenCE's authors.
  It gives no rights in Halo, its maps or anything else that Microsoft owns.


## Disclaimer
OpenCE (Open Community Edition) is an unofficial fan project. It is not endorsed by or affiliated with Microsoft, Xbox Game Studios, Halo Studios, Activision or Bungie. Halo and Halo: Combat Evolved are trademarks of Microsoft Corporation; Halo © Microsoft Corporation.
No game data is included. You must provide your own copy of the game.
