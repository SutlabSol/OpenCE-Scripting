# OpenCE Lua 5.4 Studio Scripting Guide (`v0.9.3`)

**OpenCE Scripting** adds host-authoritative, sandboxed Lua 5.4.9 scripting to OpenCE gametypes (`gametypes/<slug>.toml`) and global server scripts (`server.global_scripts`) while preserving Wire Network Version `45` for vanilla clients across desktop, dedicated server, Android, and Web builds.

## Installing & Playing Studio Gametypes by Platform

1. **Windows / Linux (Desktop & Dedicated Server):**
   - Place `.toml` bundles (and optional `.lua` scripts when enabled) into the `gametypes/` folder next to `halo.exe` / `halo` (or alongside your dedicated server binary).
   - Release builds ship curated presets (`deploy/studio_gametypes/*.toml`) inside `gametypes/`.
   - Start a multiplayer match via **Create Game -> OPENCE / STUDIO** or `sv_map <map> <slug>` on dedicated servers (`sv_gametype_reload` reloads Studio bundles and `server.global_scripts` live).

2. **Android APK (`port/android/`):**
   - Open the launcher setup screen and tap **Import Studio gametypes** (or use `GametypeImportActivity`) to pick one or more `.toml` files (`<= 256 KiB`), or push via `adb push *.toml /sdcard/Android/data/com.halo.decomp/files/gametypes/`.

3. **Web / Browser Port (`port/web/`):**
   - Open the **Gametypes** tab in the Web launcher (`#gametypes-panel`) and select `.toml` files (`gametypes-worker.js` stores them in OPFS `/data/gametypes/`).
   - Host offline or over WebRTC rooms under **Multiplayer -> Select Gametype -> STUDIO**.

4. **Cross-Platform Authoring (`gametype-creator/`):**
   - Native desktop builds (Tauri v2) run on **Windows, Linux, and macOS** (`npm install && npm run typecheck && npm run test:core && npm run build && cargo build --release --manifest-path src-tauri/Cargo.toml`).
   - The static web PWA (`gametype-creator/dist/`) runs in any modern browser and exports `.toml` files + pushes to servers over HTTP RCON.

## Host Security Settings (`config.toml`)

| Setting | Environment Var | Default | Description |
| --- | --- | --- | --- |
| `server.lua_scripts` | `HALO_SERVER_LUA_SCRIPTS` | `true` | Enable or disable host-side Lua 5.4 Studio VMs (`false` runs base C rules only). |
| `server.lua_allow_script_file` | `HALO_SERVER_LUA_SCRIPT_FILE` | `false` | Permit external `.lua` reads via `[studio].script_file` / `[script].file` under `gametypes/`. |
| `server.lua_allow_storage` | `HALO_SERVER_LUA_STORAGE` | `true` | Allow `storage.get` / `storage.set` persistence (`_studio_storage_<slug>.dat`). |
| `server.global_scripts` | `HALO_SERVER_GLOBAL_SCRIPTS` | `""` | Comma-separated relative `.lua` paths inside `gametypes/` (up to 8) loaded globally across matches alongside `[script]` or vanilla base gametypes. Path traversal (`..`, absolute paths, non-`.lua`) is rejected. |

## Sandbox Limits

- **Zero OS / I/O / Debug / Coroutine access:** `os`, `io`, `package`, `debug`, `coroutine`, `dofile`, `loadfile`, `load`, and `collectgarbage` are omitted at compile and init time (`port/third_party/lua54/lcorolib.c` excluded).
- **128-Player Scale & Resource Caps:** 8 MiB allocator cap (`studio_lua_alloc`), 400,000 VM instruction watchdog per callback (`STUDIO_LUA_MAX_INSTRUCTIONS`) with sticky 1-instruction re-arm across `pcall` nesting, 4-level recursive hook dispatch cap (`call_depth < 4`), 4,096-byte string pattern/repeat cap, 256 storage keys, max 32 spawns/tick (`256` tracked spawned objects), and 512 per-player cooldown entries.
- **Per-Machine Packed HUD Sync:** `network_studio_fx.c` packs Msg 109 HUD banners strictly for each target client machine across 128-player lobbies while keeping Wire `45`.
- **Allowlisted Console Execution:** `server.command(cmd)` (and SAPP `execute_command(cmd)`) enforces a strict token allowlist (`sv_say`, `say`, `sv_kick`, `kick`, `sv_ban`, `ban`, `sv_map_next`, `map_next`, `sv_end_game`, `end_game`, `sv_teams_balance`, `balance`, `sv_timelimit`, `timelimit`, `sv_players`, `players`, `sv_status`, `status`, `bots`), rejects shell/console metacharacters (`;`, `(`, `)`, `` ` ``, `$`, `|`, control chars), and bounds command length to 240 bytes.

## Events (`studio.on(event, fn)`)

- **Lifecycle & Players:** `match_start`, `match_end`, `tick(match_tick)`, `player_join(pl)`, `player_leave(pl)`, `player_pre_spawn(pl) -> bool`, `player_spawn(pl)`, `player_team_change(pl, old_team, new_team)`, `kill(killer, victim, is_melee)`, `chat(pl, text, channel) -> consumeBool`, `input_edge(pl, key)`.
- **Combat, Weapons & Vehicles:** `damage_pre(ev)` (table `{attacker, victim, multiplier, bypass_shields, is_headshot, cancel}`), `lethal_damage(ev)` (`{attacker, victim, cancel}`), `weapon_fire(pl, tag)`, `weapon_pickup(pl, weapon_obj, slot)`, `weapon_drop(pl, weapon_obj)`, `weapon_reload(pl, weapon_obj, magazine)`, `grenade_throw(pl, grenade_type)`, `projectile_impact(owner_or_nil, proj_tag, x, y, z, hit_obj_or_nil)`, `vehicle_enter(pl, vehicle_obj, seat) -> bool`, `vehicle_exit(pl, vehicle_obj, seat)`.
- **Gametype Objectives:** `flag_pickup(pl, team)`, `flag_score(pl, team)`, `flag_return(pl_or_nil, team)`, `oddball_pickup(pl, ball_obj_or_nil)`, `oddball_drop(pl, ball_obj_or_nil)`, `hill_enter(pl)`, `hill_exit(pl)`, `race_lap(pl, lap_count)`.

## API Namespaces

- **`StudioPlayer` (`pl`):** `slot`, `name`, `data`, `alive()`, `team()`, `set_team(t)`, `score()`, `add_score(d)`, `pos()`, `eye_pos()`, `aim_dir()`, `vel()`, `set_pos(x,y,z)`, `set_vel(vx,vy,vz)`, `add_vel(vx,vy,vz)`, `health()`, `set_health(v)`, `shields()`, `set_shields(v)`, `set_max_vitality(h,s)`, `speed()`, `set_speed(m)`, `set_camo(a)`, `give_weapon(tag, opts)`, `strip_weapons()`, `ammo()`, `set_ammo(clip,res)`, `give_grenades(f,p)`, `active_weapon()`, `kill()`, `freeze(b[, invinc])`, `enter_vehicle(obj, seat)`, `exit_vehicle()`, `vehicle()`, `seat()`, `is_crouching()`, `is_airborne()`, `ping()`, `respawn()`, `set_respawn_time(sec)`, `hud_text(msg)`, `chat(msg)`, `play_sound(tag)`, `screen_flash(r,g,b,a,sec)`, `set_scale(m)`, `set_camera(mode)`, `set_model(tag, opts)`, `clear_model()`, `set_damage_mult(v)`, `set_melee_mult(v)`, `set_headshot_instakill(b)`, `set_allow_vehicles(b)`, `set_allow_pickups(b)`, `set_nav_target(b)`, `set_walk_locked(b)`, `get_prop_model()`, `cooldown(key, sec)`.
- **`StudioObject` (`obj`):** `valid()`, `id()`, `tag()`, `type()`, `pos()`, `set_pos(x,y,z)`, `vel()`, `set_vel(vx,vy,vz)`, `health()`, `shields()`, `set_health(v)`, `set_shields(v)`, `owner()`, `delete()` (owned spawns only).
- **`world`:** `players()`, `player(slot)`, `object(id)`, `objects_in_radius(x,y,z,radius[, type_filter])`, `spawn(tag,x,y,z)`, `delete(obj)`, `spawn_prop(tag,x,y,z,yaw,scale)`, `delete_prop(slot)`, `clear_props()`, `raycast(x,y,z,dx,dy,dz,dist,ignoreSlot)`, `navpoint(slot, target, opts)`, `clear_navpoint(slot)`, `play_sound(tag,x,y,z)`, `set_gravity(mult)`, `aoe_damage(x,y,z,r,scale,ownerSlot)`.
- **`match`:** `broadcast(msg)`, `set_timer(sec, opts)`, `clear_timer()`, `end_round(team, reason)`, `end_game()`, `swap_teams()`, `tick()`, `seconds()`, `score_limit()`, `base_engine()`, `team_score(team)`, `data`.
- **`bots`:** `wanted_count()`, `skill()`, `teams()`, `count()`, `is_bot(slot)`.
- **`server` / `studio` / `map` / `storage` / `timer`:** `server.command(cmd)`, `studio.on`, `studio.off`, `studio.log`, `studio.remap`, `studio.set_cheat`, `map.name`, `map.anchor`, `map.spawns`, `map.scenery_catalog`, `storage.get`, `storage.set`, `timer.after`, `timer.every`, `timer.cancel`.

## SAPP Compatibility Prelude (`STUDIO_LUA_PRELUDE_SAPP`)

Loaded automatically whenever `sapp_compat = true` or a loaded chunk references `register_callback`: exposes `cb.EVENT_*` constants, `register_callback`, `say` / `rprint` / `say_all` / `cprint`, `player_present`, `player_alive`, `get_var`, `execute_command` (routed to allowlisted `server.command`), `sapp_timer`, `spawn_object`, and `destroy_object`.
