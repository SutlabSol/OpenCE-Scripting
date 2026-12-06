# OpenCE Lua 5.4 Studio Scripting Guide (`v0.6.1`)

**OpenCE Scripting** adds host-authoritative, sandboxed Lua 5.4.9 scripting to OpenCE gametypes (`gametypes/<slug>.toml`) while preserving Wire Network Version `44` for vanilla clients on all supported platforms.

## Installing & Playing Studio Gametypes by Platform

1. **Windows / Linux (Desktop & Dedicated Server):**
   - Place `.toml` bundles into the `gametypes/` folder next to `halo.exe` / `halo` (or alongside your dedicated server binary).
   - Release builds already ship all 19 curated presets (`deploy/studio_gametypes/*.toml`) inside `gametypes/`.
   - Start a multiplayer match via **Create Game -> OPENCE / STUDIO** or `sv_map <map> <slug>` on dedicated servers (`sv_gametype_reload` reloads Studio bundles live).

2. **Android APK (`port/android/`):**
   - Open the launcher setup screen and tap **Import Studio gametypes**, or use the launcher long-press shortcut **Import Studio gametypes** (`GametypeImportActivity`) to pick one or more `.toml` files (`<= 256 KiB`).
   - Alternatively push directly with `adb push *.toml /sdcard/Android/data/com.halo.decomp/files/gametypes/`.

3. **Web / Browser Port (`port/web/`):**
   - Open the **Gametypes** tab in the Web launcher (`#gametypes-panel`) and select `.toml` files (`gametypes-worker.js` stores them safely in OPFS `/data/gametypes/`).
   - Start the game and host offline or over WebRTC rooms under **Multiplayer -> Select Gametype -> STUDIO**.

4. **macOS / Linux / Windows / Mobile PWA (`gametype-creator/`):**
   - Native desktop builds (Tauri v2) run on **Windows, Linux, and macOS** (`npm install && npm run build && cargo build --release --manifest-path src-tauri/Cargo.toml`).
   - The static web PWA (`gametype-creator/dist/`) runs in any modern browser on Windows, macOS, Linux, Android, or iOS and exports `.toml` files + pushes to servers over HTTP RCON.

## Host Security Settings (`config.toml`)

Server operators and solo/LAN hosts can control Lua runtime behavior in `config.toml` or via environment variables:

| Setting | Environment Var | Default | Description |
| --- | --- | --- | --- |
| `server.lua_scripts` | `HALO_SERVER_LUA_SCRIPTS` | `true` | Enable or disable host-side Lua 5.4 Studio VMs (`false` runs base C rules only). |
| `server.lua_allow_script_file` | `HALO_SERVER_LUA_SCRIPT_FILE` | `false` | Permit external `.lua` reads via `[studio].script_file` / `[script].file`. Keep `false` when loading untrusted inline-only `.toml` packs. |
| `server.lua_allow_storage` | `HALO_SERVER_LUA_STORAGE` | `true` | Allow `storage.get` / `storage.set` persistence (`_studio_storage_<slug>.dat`). |

## Sandbox Limits

- **Zero OS / I/O / Debug / Coroutine access:** `os`, `io`, `package`, `debug`, `coroutine`, `dofile`, `loadfile`, `load`, and `collectgarbage` are omitted at compile and init time (`port/third_party/lua54/lcorolib.c` excluded).
- **Memory & CPU caps:** 4 MiB allocator cap (`studio_lua_alloc`), 150,000 VM instruction limit with sticky 1-instruction re-arm across `pcall` nesting, and 4,096-byte string pattern/repeat cap.
- **Coordinate & Object Ownership Guards:** Finite bounds checks (`<= 5000`), max 8 spawns/tick (64 owned objects total), and owned-handle enforcement on `world.delete()`.
