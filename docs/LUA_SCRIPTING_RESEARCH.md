# OpenCE Custom Gametype Creator — Architectural Research Report

> **Status Note (`v0.9.5`):** This initial design report was written against historical commit `c6855d9cd7b70a6b339a19c911f7bce649a323d8`; the current implementation targets `v0.9.5` with `HALO_PORT_NETWORK_VERSION = 45` and additive `Msg 108` / `Msg 109` sync.

**Upstream Baseline Cloned:** `https://github.com/OpenCommunityEdition/OpenCE.git` (`main` branch)
**Local Clone:** [OpenCE](file:///c:/Users/LeviB/Projects/OpenCE%20-%20Gametype%20Creator/OpenCE) (unmodified vanilla checkout)
**Verified Commit:** `c6855d9cd7b70a6b339a19c911f7bce649a323d8` (`2026-12-02 01:30:04 +0000` — `Merge pull request #825 from OpenCommunityEdition/testing`)
**Network Protocol Baseline:** `HALO_PORT_NETWORK_VERSION = 45` (`OLDEST = 43`, `OLDEST_MCC = 44`) in [halo_port_limits.h](../port/linux/include/halo_port_limits.h)

---

## Executive Summary

1. **OpenCE is far better suited for an external "Megalo / SAPP-next" gametype system than retail Halo CE (`haloceded.exe`).** Retail Halo CE required binary memory-hooking DLLs like SAPP because the server binary was closed-source and clients ran lockstep/partial-state netcode. OpenCE replaces Xbox lockstep with a **host-authoritative distributed netcode** ([NETCODE.md](file:///c:/Users/LeviB/Projects/OpenCE%20-%20Gametype%20Creator/OpenCE/port/linux/NETCODE.md)) and already has an official extension layer ([game_modes.c](file:///c:/Users/LeviB/Projects/OpenCE%20-%20Gametype%20Creator/OpenCE/port/linux/game/game_modes.c)) that wraps the base `game_engine` vtable (`SWAT`, `Infection`, `Gun Game`, `Hardcore`) while keeping **100% unmodified vanilla clients** in sync.
2. **You do NOT need to touch OpenCE's renderer, physics, netcode wire protocol, or `HALO_PORT_NETWORK_VERSION` (44) to unlock massive gametype power.** Almost every gameplay primitive—per-player speed, navpoints, max/current shields & health (up to 4x), active camo, full-spectrum vision, freeze/suspension, arbitrary weapon/grenade loadouts & mid-life swaps, vehicle/biped/weapon/equipment spawning & teleporting, damage/melee/headshot multipliers, killzones, custom spawn weighting, chat `!commands`, single-player/global HUD chat notices, and even **up to 1,024 host-driven synced AI actors**—already syncs to **unmodified vanilla Windows, Linux, Android, and Web clients**.
3. **HaloScript (`source/hs/`) is a great *action bridge*, not a standalone gametype language.** `hs_update()` already runs every tick in multiplayer, and `hs_compile_and_evaluate` compiles multi-tick `(begin (sleep N) ...)` coroutines dynamically at runtime. However, `hs_compile_expression` cannot define `(script continuous ...)` or `(global ...)` blocks, has no multiplayer combat/pickup/chat/spawn event hooks, lacks per-player arrays/strings, and its presentation commands (`hud_set_help_text`, screen fades, scenery/device transforms) are gated to Co-op mode on clients. Wrapping `eval_hs` inside a host-side Gametype Rule/Script Reader gives you 250+ HaloScript functions for free without writing a custom parser in `source/hs/`.
4. **Minimal-invasiveness sweet spot:** Add **one self-contained Gametype Runtime/Reader module** (`custom_gametype.c/.h`) and **~6–8 tiny hook sites** in existing OpenCE files (`game_modes.c`, `server_gametypes.c`, `damage.c`, `units.c`, `game_engine.c`, `network_chat.c`, plus optional `server_commands.c`). OpenCE already bundles `tomlc17` ([server_toml.c](file:///c:/Users/LeviB/Projects/OpenCE%20-%20Gametype%20Creator/OpenCE/port/linux/src/server_toml.c)) and `jsmn` ([server_json.c](file:///c:/Users/LeviB/Projects/OpenCE%20-%20Gametype%20Creator/OpenCE/port/linux/src/server_json.c)), so a declarative trigger/action/role/loadout gametype reader requires **zero new third-party dependencies**—and an optional embedded Lua 5.4 reader or live RCON bridge can sit on the exact same hook surface.

---

## 1. Snapshot & Build Baseline

- **Engine Target:** 32-bit x86 (`i686-pc-windows-msvc` ABI via `clang` + `lld` + `ninja`, zero Xbox SDK required — see [port/windows/README.md](file:///c:/Users/LeviB/Projects/OpenCE%20-%20Gametype%20Creator/OpenCE/port/windows/README.md)).
- **Session Capacities** ([halo_port_limits.h](file:///c:/Users/LeviB/Projects/OpenCE%20-%20Gametype%20Creator/OpenCE/port/linux/include/halo_port_limits.h), [halo_port_capacity.h](file:///c:/Users/LeviB/Projects/OpenCE%20-%20Gametype%20Creator/OpenCE/port/linux/include/halo_port_capacity.h)):
  - `HALO_PORT_MAXIMUM_NETWORK_PLAYERS = 128`
  - `HALO_PORT_MAXIMUM_NETWORK_MACHINES = 128`
  - `HALO_PORT_MAXIMUM_OBJECTS_PER_MAP = 8192`
  - `HALO_PORT_MAXIMUM_ACTORS = 1024`
  - `HALO_PORT_MAXIMUM_EFFECTS = 2048`
  - `TICKS_PER_SECOND = 30` (30 Hz fixed simulation tick)

---

## 2. What Vanilla OpenCE Already Has Built In

### 2.1 Binary Variant & Options Layout
- **`struct game_variant`** (`0x68` bytes, [game_engine.h](file:///c:/Users/LeviB/Projects/OpenCE%20-%20Gametype%20Creator/OpenCE/source/game/game_engine.h)): Holds the 12-wchar description, `game_engine_index` (`ctf=1`, `slayer=2`, `oddball=3`, `king=4`, `race=5`; cut stubs `game_engine_bomb.c`, `game_engine_defend.c`, `game_engine_terminator.c` are empty), `universal_variant`, `game_engine_variant` union, and `flags`.
- **`struct game_variant_options`** (`0x2C` bytes, [game_engine.h](file:///c:/Users/LeviB/Projects/OpenCE%20-%20Gametype%20Creator/OpenCE/source/game/game_engine.h#L255-L303)): Appended to 512-byte `.gametype` files at offset `0x100` with magic `'GPVO'` (`PLAYLIST_PROFILE_OPTIONS_VERSION = 2` in [playlist_profile.c](file:///c:/Users/LeviB/Projects/OpenCE%20-%20Gametype%20Creator/OpenCE/source/saved%20games/playlist_profile.c)) and carried in the network settings packet (`HALO_PORT_NETWORK_GAME_VARIANT_OPTIONS_OFFSET`). Includes `time_limit`, `friendly_fire`, `vehicle_set[2]`, `vehicle_counts[2][6]`, `loadout`, `primary_weapon`, `secondary_weapon`, `no_map_weapons`, `mode`, `hardcore`, `infection_*`, `gun_game_*`, `force_team_spawns`, and **5 unused `byte reserved[5]` bytes** (zeroed and ignored by older builds).

### 2.2 The `struct game_engine` Vtable (`0x88` bytes)
Defined in [game_engine.h](file:///c:/Users/LeviB/Projects/OpenCE%20-%20Gametype%20Creator/OpenCE/source/game/game_engine.h#L307-L380), this 32-pointer table gives any mode wrapper total control over:
- Map lifecycle: `initialize_for_new_map`, `dispose_from_old_map`, `game_starting`, `game_ending`, `player_added`
- Per-tick simulation: `update`, `player_update_each_tick`, `player_update`, `objective_weapon_update`
- Combat & scoring: `player_damaged_player`, `player_killed_player`, `get_player_score`, `did_player_win`
- Items & spawns: `allow_pick_up`, `picking_up`, `weapon_dropped`, `starting_location_rating`, `prespawn_player_update`
- HUD/UI formatting (client-local): `format_player_score`, `format_score_name`, `format_team_name`, `format_message`, `player_can_see_goal`

### 2.3 OpenCE's Official Extension Layer (`game_modes.c`)
- [game_modes.c](file:///c:/Users/LeviB/Projects/OpenCE%20-%20Gametype%20Creator/OpenCE/port/linux/game/game_modes.c) intercepts base engines via `game_modes_engine()`, `game_modes_postspawn()`, `game_modes_player_killed()`, and `game_modes_headshot_kills()`.
- [gun_game.c](file:///c:/Users/LeviB/Projects/OpenCE%20-%20Gametype%20Creator/OpenCE/port/linux/game/gun_game.c) demonstrates a **zero-netcode-change** custom mode: it wraps `slayer_engine` on the host, dynamically deletes/spawns/equips weapons in `gun_game_equip()`, adjusts scores via `game_engine_slayer_adjust_score()`, and denies pickups via `allow_pick_up`. Vanilla clients sync naturally through standard object, inventory, and Slayer state packets!
- [menu_functions.c](file:///c:/Users/LeviB/Projects/OpenCE%20-%20Gametype%20Creator/OpenCE/port/linux/game/menu_functions.c#L4208-L4234) and [playlist_profile.c](file:///c:/Users/LeviB/Projects/OpenCE%20-%20Gametype%20Creator/OpenCE/source/saved%20games/playlist_profile.c#L589-L616) automatically expose OpenCE gametypes past index `GAME_MODES_FIRST_DEFAULT_PLAYLIST_PROFILE` (`26`) in the UI's `OPENCE` gametype bank.

### 2.4 Dedicated Server TOML, HTTP API, WebSocket RCON & Event Ring
- **Gametype TOML loader:** [server_toml.c](file:///c:/Users/LeviB/Projects/OpenCE%20-%20Gametype%20Creator/OpenCE/port/linux/src/server_toml.c) & [server_gametypes.c](file:///c:/Users/LeviB/Projects/OpenCE%20-%20Gametype%20Creator/OpenCE/port/linux/game/server_gametypes.c) parse `gametypes/<name>.toml` (64 KiB cap; examples in [deploy/gametypes/](file:///c:/Users/LeviB/Projects/OpenCE%20-%20Gametype%20Creator/OpenCE/deploy/gametypes/btb_slayer.toml)) using `tomlc17` and overlay `[universal]`, `[options]`, and `[ctf|slayer|king|oddball|race]` overrides on a base variant.
- **RCON & Events:** [opence_rcon.py](file:///c:/Users/LeviB/Projects/OpenCE%20-%20Gametype%20Creator/OpenCE/tools/opence_rcon.py) speaks WebSocket subprotocol `opence-rcon-1` (`/ws`) and HTTP (`/api/*`). [server_commands.c](file:///c:/Users/LeviB/Projects/OpenCE%20-%20Gametype%20Creator/OpenCE/port/linux/game/server_commands.c#L1680-L1697) already passes owner-role lines straight to `hs_compile_and_evaluate(line)`.

---

## 3. The Vanilla-Client Sync Audit (Exact Engine Capabilities Matrix)

Understanding **what unmodified vanilla OpenCE clients accept** (`HALO_PORT_NETWORK_VERSION == 44`) determines how wild custom gametypes can be with **zero client mods**.

### 3.1 Fully Synced on Unmodified Vanilla MP Clients

| Capability | Exact Engine / Netcode Mechanism | Notes & Limits |
| :--- | :--- | :--- |
| **Per-player speed multiplier** | `player->speed_multiplier` -> `game_engine_slayer_write_network_state` (`state.speeds[i]`) | Synced unconditionally in Slayer ([game_engine_slayer.c](file:///c:/Users/LeviB/Projects/OpenCE%20-%20Gametype%20Creator/OpenCE/source/game/game_engine_slayer.c#L805-L806)) and Oddball (`speed_with_ball`). |
| **Per-player target navpoint** | `player->multiplayer_special` -> `state.targets[i]` | Synced in Slayer when `kill_in_order` is set ([game_engine_slayer.c](file:///c:/Users/LeviB/Projects/OpenCE%20-%20Gametype%20Creator/OpenCE/source/game/game_engine_slayer.c#L807-L815)). Wrapping Slayer lets us set `kill_in_order = TRUE` for navpoints while overriding scoring! |
| **Health, shields & max shields** | `unit->object.body_vitality`, `shield_vitality`, `maximum_shield_vitality` via `_distributed_message_unit_states` | `VITALITY_SCALE = 16384.0f` packs 0.0 to **4.0x** vitality in 16 bits ([network_distributed.c](file:///c:/Users/LeviB/Projects/OpenCE%20-%20Gametype%20Creator/OpenCE/port/linux/game/network_distributed.c)). Setting `maximum_shield_vitality = 0` disables shields cleanly ([infection.c](file:///c:/Users/LeviB/Projects/OpenCE%20-%20Gametype%20Creator/OpenCE/port/linux/game/infection.c#L757-L782)). |
| **Active Camo & Full-Spectrum Vision** | `unit->unit.active_camouflage` (0..255), `_unit_active_camouflaged_bit`, `player->powerup_durations[2]` | Sent in `_distributed_message_unit_states` ([network_distributed.c](file:///c:/Users/LeviB/Projects/OpenCE%20-%20Gametype%20Creator/OpenCE/port/linux/game/network_distributed.c#L3876-L3882)). |
| **Player Freeze / Suspension & Scripted Poses** | `_distributed_unit_suspended_bit`, `_distributed_unit_part_scripted_pose_bit` | Freezes a unit in place or forces facing/aim/look vectors while input is inhibited ([NETCODE.md](file:///c:/Users/LeviB/Projects/OpenCE%20-%20Gametype%20Creator/OpenCE/port/linux/NETCODE.md#L241-L247)). |
| **Arbitrary Weapon & Grenade Inventory** | `object_new` + `unit_add_weapon_to_inventory` + `weapon_datum` ammo + `_distributed_message_inventories` | Host can give/strip weapons, force swaps, refill magazines/reserves, or give any grenade count at 10 Hz + on-change ([gun_game.c](file:///c:/Users/LeviB/Projects/OpenCE%20-%20Gametype%20Creator/OpenCE/port/linux/game/gun_game.c), [network_objects.c](file:///c:/Users/LeviB/Projects/OpenCE%20-%20Gametype%20Creator/OpenCE/port/linux/game/network_objects.c)). |
| **Dynamic Object Spawning, Deletion, Teleports & Seat Mounting** | `NETWORKED_OBJECT_TYPES` (`_object_mask_biped \| _object_mask_vehicle \| _object_mask_weapon \| _object_mask_equipment`) | Up to 8,192 objects synced at identical datum indices ([network_objects.c](file:///c:/Users/LeviB/Projects/OpenCE%20-%20Gametype%20Creator/OpenCE/port/linux/game/network_objects.c#L60-L65)). Host can spawn/teleport/delete vehicles, powerups, weapons, or mount players in seats (`unit_enter_vehicle`). |
| **Synced AI Actors in Multiplayer (Hidden Gem)** | `ai_update()` ([game.c](file:///c:/Users/LeviB/Projects/OpenCE%20-%20Gametype%20Creator/OpenCE/source/game/game.c)) + `network_actors_host_tick()` + client `network_actors_handle_states/damage/drive()` | **Crucial discovery:** `network_actors_handle_states()`, `network_actors_handle_damage()`, and `network_actors_drive()` in [network_actors.c](file:///c:/Users/LeviB/Projects/OpenCE%20-%20Gametype%20Creator/OpenCE/port/linux/game/network_actors.c) have **NO `network_coop_active()` gate**! Up to **1,024 AI actors** (movement, aiming, firing, melee, leaps, speech, custom animations, vehicle driving, shield flares) sync to vanilla MP clients whenever actor/biped tags exist in the map! |
| **Host-Authoritative Combat & Damage** | [damage.c](file:///c:/Users/LeviB/Projects/OpenCE%20-%20Gametype%20Creator/OpenCE/source/objects/damage.c) + `network_damage.c` + `game_engine_get_damage_multiplier` | Host owns all damage. Supports per-attacker/victim multipliers, SWAT-style universal headshots, melee scaling ([units.c](file:///c:/Users/LeviB/Projects/OpenCE%20-%20Gametype%20Creator/OpenCE/source/units/units.c#L9321)), vampirism/heal-on-kill, thorns/reflection, friendly fire modes, and `damage_new` / `damage_object` killzones or explosions. |
| **5 Base HUD/Objective Backends** | `slayer`, `king` (up to 5 simultaneous hills via `multi_hill` + `moving_hill`), `oddball` (up to 16 balls), `ctf` (1-flag/2-flag/assault/`kills_score`), `race` | Wrapping any of the 5 engines inherits its native HUD waypoints, scoreboard columns, and multiplayer announcer sounds (`game_engine_play_multiplayer_sound`). |
| **Live Team Switching & Armor Recoloring** | `server_team_switch.c` + `infection_color_unit()` | Host can swap `player->team_index` and recolor living units (`base_change_colors` / `outgoing_change_colors`, [infection.c](file:///c:/Users/LeviB/Projects/OpenCE%20-%20Gametype%20Creator/OpenCE/port/linux/game/infection.c#L729-L751)). |
| **Chat Commands & Targeted Notices** | `network_chat_handle_up` + `_distributed_message_chat_down` (`_chat_line_notice_bit`) + `distributed_send_notice_to_machine` | Intercept `!cmd` messages privately without broadcasting, and send HUD chat notices or red console notices to one machine or all machines ([network_chat.c](file:///c:/Users/LeviB/Projects/OpenCE%20-%20Gametype%20Creator/OpenCE/port/linux/game/network_chat.c)). |
| **Spawns & Map Object Remapping** | `starting_location_rating`, `game_engine_remap_weapon / vehicle / equipment` | Force team spawns, dynamic spawn weighting (e.g., wave checkpoints or safe-zone spawns), and per-gametype weapon/vehicle/powerup replacement tables ([game_engine.c](file:///c:/Users/LeviB/Projects/OpenCE%20-%20Gametype%20Creator/OpenCE/source/game/game_engine.c#L8041-L8288)). |

### 3.2 Partial / Client-Predicted (Achievable via Host Workarounds)
- **Gravity, Jump Height, `game_speed`, & `cheat.*` globals:** `cheats_network_client_enforce()` ([cheats.c](file:///c:/Users/LeviB/Projects/OpenCE%20-%20Gametype%20Creator/OpenCE/source/game/cheats.c#L173-L196)) resets client cheats (`infinite_ammo`, `bottomless_clip`, `jetpack`, `super_jump`, `deathless_player`) and `game_speed` every tick, and clients locally predict movement.
  - **Workarounds:** Host-side velocity impulses (within `HOST_ACCEPT_TOLERANCE = 3.5f` / `PREDICTED_RISE_TOLERANCE` in [network_distributed.c](file:///c:/Users/LeviB/Projects/OpenCE%20-%20Gametype%20Creator/OpenCE/port/linux/game/network_distributed.c)) work cleanly for bounce pads, knockback, or launch zones; host-side clip/reserve refills simulate `infinite_ammo` / `bottomless_clip` cleanly (the classic SAPP technique).

### 3.3 NOT Synced on Vanilla MP Clients (Co-op Mode Only)
- All `network_coop_handle_*` handlers in [network_coop.c](file:///c:/Users/LeviB/Projects/OpenCE%20-%20Gametype%20Creator/OpenCE/port/linux/game/network_coop.c) explicitly begin with `if (!coop_client()) return;` (only active when `game_engine_index == game_engine_none` on campaign maps).
- Therefore, in standard MP (`ctf`–`race`) on unmodified clients, the following **do not sync**:
  - `NETWORKED_OBJECT_TYPES` excludes `_object_mask_scenery` and `_object_mask_device` (scenery/doors/elevators/switches).
  - `object_set_scale`, `objects_attach`, `fade_in`/`fade_out`, `cinematic_screen_effect_*`, `cinematic_set_title`, `hud_set_help_text`, `hud_set_objective_text`, `activate_nav_point_*`, and `sound_impulse_start` / `sound_looping_start`.
  - Custom client scoreboard formatting (`format_player_score`, `format_message`) executes locally from the client's copy of the built-in engine.
- **Note on Co-op PvE Modes:** Running a gametype on a campaign map with `game_engine_none` unlocks **all** `network_coop_*` presentation primitives (HUD objective text, chapter titles, screen fades/filters, custom navpoints, scripted music/sounds, device doors/elevators, scenery transforms/scales) on 100% vanilla clients!

---

## 4. Halo CE Custom Gametype Lineage & HaloScript-to-Gametype Deep Dive

### 4.1 How Halo CE & Later Halo Tools Compare

| Approach | How It Works | Strengths | Weaknesses / OpenCE Fit |
| :--- | :--- | :--- | :--- |
| **SAPP** (`haloceded.exe`) | Hooks server binary in memory, injects Lua 5.3 + `events.txt`, pokes player/object structs & runs console commands | Enormous ecosystem of custom modes (Gun Game, Infection, RPG, Battle Royale, `!buy`, teleports) | Fragile memory offsets, dedicated-server-only, can't share a self-contained gametype file for player-hosted lobbies |
| **Chimera / OpenSauce** | Client-side DLL mods adding Lua, custom HUD/render hooks, tag extensions | Rich client HUD & visual effects | Breaks vanilla client compatibility (Windows/Linux/Android/Web) |
| **Halo Reach Megalo** | Declarative/compiled trigger-condition-action bytecode embedded inside the `.variant` gametype file itself | Portable single-file modes, runs on host, syncs via standard engine primitives, safe to share | Requires a clean VM/interpreter inside the engine (~1 small module) |
| **HaloScript-to-Gametype** | Compiles `.hsc` Lisp expressions via `source/hs/` | Zero new syntax for Halo map makers; 250+ built-in functions | Severe structural gaps if used *alone* (detailed below) |

### 4.2 Exact Findings on HaloScript (`source/hs/`)
Inspecting [hs.c](file:///c:/Users/LeviB/Projects/OpenCE%20-%20Gametype%20Creator/OpenCE/source/hs/hs.c), [hs_compile.c](file:///c:/Users/LeviB/Projects/OpenCE%20-%20Gametype%20Creator/OpenCE/source/hs/hs_compile.c), [hs_runtime.c](file:///c:/Users/LeviB/Projects/OpenCE%20-%20Gametype%20Creator/OpenCE/source/hs/hs_runtime.c), and [game.c](file:///c:/Users/LeviB/Projects/OpenCE%20-%20Gametype%20Creator/OpenCE/source/game/game.c):
1. **`hs_update()` ALREADY ticks every frame in multiplayer** (`!(network_game_distributed_client() && network_coop_active())` in [game.c](file:///c:/Users/LeviB/Projects/OpenCE%20-%20Gametype%20Creator/OpenCE/source/game/game.c)).
2. **`hs_compile_expression` + `hs_compile_and_evaluate` ALREADY run multi-tick coroutines** such as `(begin (effect_new ...) (sleep 30) (unit_kill ...))` dynamically at runtime, with `hs_console_source_acquire` preserving string literals across sleeping threads ([hs_compile.c](file:///c:/Users/LeviB/Projects/OpenCE%20-%20Gametype%20Creator/OpenCE/source/hs/hs_compile.c#L190-L250)).
3. **Why pure HaloScript cannot be the primary gametype format alone:**
   - `hs_compile_expression` parses single expressions, **not** scenario `(script continuous ...)` / `(global ...)` declarations (which require `hs_compile` + scenario tag blocks).
   - **Zero multiplayer event hooks:** HaloScript has no `on_kill`, `on_damage`, `on_spawn`, `on_pickup`, `on_chat`, or `allow_pick_up` callbacks.
   - **No per-player variables, lists, or string formatting:** Only a fixed set of global engine primitives (`players`, `list_get`, `list_count`, `unit_*`, `object_*`, `volume_*`, `ai_*`).
   - **Map coupling:** `object_name`, `trigger_volume`, and `cutscene_flag` indices belong to a specific `.map` scenario.
   - **Client sync gap:** As shown in Section 3.3, HS presentation functions (`hud_set_*`, `cinematic_*`, `sound_*`) only broadcast in Co-op.

**Verdict on HaloScript:** **Expose `eval_hs("<expr>")` as a first-class action inside our Gametype Engine** (plus safe per-player context helpers like exposing `last_killer_unit`, `last_victim_unit`, etc., or passing resolved unit/object expressions). That unlocks 250+ built-in HaloScript functions and sleeping coroutines (`ai_place`, `recording_play`, `damage_new`, `volume_test_object`, `switch_bsp`, `device_group_set`, etc.) with **zero changes to `source/hs/`**.

---

## 5. Four Architectural Options (Minimal-Invasiveness Spectrum)

| Option | OpenCE Source Changes | Works In | Expressiveness | Security / Portability |
| :--- | :--- | :--- | :--- | :--- |
| **A. Zero-Change External RCON Sidecar** | **0 lines** | Dedicated server only (`opence-rcon-1`) | Low–Medium (no per-kill/damage/tick/pickup events in `server_events.c`; high latency polling) | External Python/Node process required |
| **B. "OpenCE Megalo" Declarative Rule/Trigger/Role Engine + `eval_hs` (Recommended Core)** | **~6–8 hook sites + 1 new module (`custom_gametype.c/.h`)**, **0 new dependencies** (reuses `tomlc17` / `jsmn`) | Dedicated servers **AND** player-hosted LAN / Internet / Splitscreen (`OPENCE` bank) | **High** (roles, timers, zones, loadouts, multipliers, states, per-player/team vars, chat `!cmds`, `eval_hs`) | **Sandboxed**, safe to download/share, single `.toml`/`.json`/`.ocgt` file |
| **C. SAPP-Next: Embedded Lua 5.4 (or Tiny Bytecode VM)** | Same ~6–8 hook sites + Lua C API bridge (~150–250 KB C) | Dedicated + Player-hosted | **Maximum** (Turing-complete SAPP-style scripts + OpenCE native primitives) | Requires Lua sandbox if sharing untrusted files; larger binary footprint |
| **D. Live External Runtime Bridge (IPC / Extended RCON)** | Hook dispatcher streaming combat/tick/chat events over local WS/pipe | Dedicated / Dev host + external daemon | **Maximum** (Python/TS/Rust/C# external API) | Requires external process running during match; network/IPC latency on tick events |

**Recommended Strategy — Hybrid (B + Live Hot-Reload from D, or C + Live Hot-Reload):**
- OpenCE itself embeds a lightweight, **portable file reader** (Option B's Declarative Trigger/Role/Action VM + `eval_hs`, or Option C's sandboxed Lua) so any exported gametype file runs natively in **both** dedicated servers and player-hosted lobbies with zero external processes.
- An **External Gametype Creator Studio** compiles visual graphs / high-level scripts / HaloScript blocks into that portable gametype file **and** uses OpenCE's existing HTTP/RCON interface (plus a tiny `sv_gametype_reload` command) to live-test and hot-reload gametypes into a running OpenCE instance in real time.

---

## 6. Exact Minimal Patch Footprint in OpenCE Vanilla

To keep OpenCE vanilla untouched outside "reading and running custom gametypes", the entire integration touches **only ~6–8 surgical sites** with **zero changes to `HALO_PORT_NETWORK_VERSION` (44), `network_distributed` wire formats, renderer, or physics**:

1. **Gametype Discovery & Storage (`OPENCE` Bank + Server Rotation):**
   - [game_modes.c](file:///c:/Users/LeviB/Projects/OpenCE%20-%20Gametype%20Creator/OpenCE/port/linux/game/game_modes.c): Extend `game_modes_gametype_count()`, `game_modes_gametype_name()`, `game_modes_gametype()`, and `game_modes_gametype_by_name()` to enumerate custom gametype files from `gametypes/` (appearing automatically in the UI's `OPENCE` bank alongside SWAT, Infection, and Gun Game).
   - [server_gametypes.c](file:///c:/Users/LeviB/Projects/OpenCE%20-%20Gametype%20Creator/OpenCE/port/linux/game/server_gametypes.c): Allow `server_gametype_build()` to load custom script/rule blocks from `gametypes/<name>.toml` (or `.ocgt`) instead of rejecting unknown TOML tables/keys.
2. **Engine Vtable Wrapper:**
   - `game_modes_engine()` in [game_modes.c](file:///c:/Users/LeviB/Projects/OpenCE%20-%20Gametype%20Creator/OpenCE/port/linux/game/game_modes.c#L361-L376): When a custom gametype is active, return a wrapped `struct game_engine` (just like `infection_engine_get` / `gun_game_engine_get`) forwarding `initialize_for_new_map`, `update`, `player_update_each_tick`, `player_killed_player`, `player_damaged_player`, `allow_pick_up`, `picking_up`, `weapon_dropped`, `starting_location_rating`, `prespawn_player_update`, `did_player_win`, and `game_ending`.
3. **Spawn, Kill & Headshot Hooks:**
   - `game_modes_postspawn()`, `game_modes_player_killed()`, `game_modes_headshot_kills()` in [game_modes.c](file:///c:/Users/LeviB/Projects/OpenCE%20-%20Gametype%20Creator/OpenCE/port/linux/game/game_modes.c#L378-L444).
4. **Damage & Melee Scaling:**
   - `game_engine_get_damage_multiplier()` in [game_engine.c](file:///c:/Users/LeviB/Projects/OpenCE%20-%20Gametype%20Creator/OpenCE/source/game/game_engine.c#L8015) and melee multiplier in [units.c](file:///c:/Users/LeviB/Projects/OpenCE%20-%20Gametype%20Creator/OpenCE/source/units/units.c#L9321) (currently calls `infection_melee_multiplier(unit_index)` directly).
5. **Chat Command Intercept:**
   - `network_chat_handle_up()` in [network_chat.c](file:///c:/Users/LeviB/Projects/OpenCE%20-%20Gametype%20Creator/OpenCE/port/linux/game/network_chat.c#L1680) (right beside the existing `!switch` / `!team` / `!endgame` intercepts) to route `!commands` to the active custom gametype without spamming public chat.
6. **Map Weapon / Vehicle / Equipment Remapping:**
   - `game_engine_remap_weapon()`, `game_engine_remap_vehicle()`, `game_engine_remap_equipment()` in [game_engine.c](file:///c:/Users/LeviB/Projects/OpenCE%20-%20Gametype%20Creator/OpenCE/source/game/game_engine.c#L3107,L8041,L8109) so a gametype can swap map pickups (e.g., all Plasma Rifles -> Shotguns, all Warthogs -> Rocket Warthogs, or disable specific tags).
7. *(Optional)* **Live Hot-Reload RCON Command:**
   - 1 entry in [server_commands.c](file:///c:/Users/LeviB/Projects/OpenCE%20-%20Gametype%20Creator/OpenCE/port/linux/game/server_commands.c) (e.g., `sv_gametype_reload`) so the external studio can re-parse the active gametype live during testing.

*(Note: For client-to-client / lobby sharing of custom gametypes, `struct game_variant_options` still has `byte reserved[5]`, or the custom gametype ID/hash can live in a lightweight pre-game/server-side definition; because all custom rules run host-side via the synced primitives in Section 3.1, vanilla clients don't even need the script file to play in a match!)*

---

## 7. Showcase: 15+ Custom Gametypes Possible on 100% Vanilla OpenCE Clients

Every mode below runs **host-authoritatively** using only the verified vanilla-synced primitives from Section 3.1:

| # | Custom Gametype | Base Engine | Exact OpenCE Primitives Used |
| :-: | :--- | :--- | :--- |
| 1 | **One in the Chamber** | `slayer` | Spawn with Pistol loaded with **1 bullet** (`weapon_datum` ammo write); any pistol hit or melee = 1-hit kill (`damage_multiplier`); each kill grants +1 bullet; 3 lives (`universal_variant.lives`). |
| 2 | **Juggernaut / Regicide / VIP** | `slayer` (`kill_in_order=1`) | Leader/Juggernaut gets `maximum_shield_vitality = 2.5f`, `speed_multiplier = 0.85f`, `damage_multiplier = 1.5f`, Rocket/Shotgun loadout, and a global target navpoint (`multiplayer_special`). |
| 3 | **Super Fiesta** | `slayer` | On `postspawn`, roll 2 random weapons from the map's loaded weapon tags + random grenade counts (0–4) + occasional `player_handle_powerup_minor` (camo/overshield). |
| 4 | **Vampire / Bloodlust** | `slayer` / `ctf` | On `player_killed_player` (and/or damage dealt), restore killer's `body_vitality` / `shield_vitality` (including up to `2.0f` overshield) and optionally grant temporary speed burst. |
| 5 | **Kill Confirmed / Headhunter** | `oddball` (`ball_spawn_count=16`) | Drop an Oddball skull at victim's death position (`object_new` + teleport); picking up enemy skull scores +1; picking up teammate's skull denies it (`object_delete` + `allow_pick_up` check). |
| 6 | **Grifball / Hot Potato** | `oddball` / `ctf` | Oddball with custom melee multiplier (`units.c` hook), carrier speed boost (`speed_with_ball`), 1-hit-kill skull melee, or countdown fuse that explodes (`damage_new`) if held too long. |
| 7 | **Territories / Domination / Hardpoint** | `king` (`multi_hill = 2..5`) | OpenCE **already** supports 2–5 simultaneous hills (`king_variant.multi_hill`) and `moving_hill`! Combine with capture-progress scoring, team-specific spawns, or hill buffs (faster shield regen inside hill). |
| 8 | **Battle Royale / Shrinking Ring** | `slayer` (`lives = 1`) | Host tracks an expanding/shrinking 3D sphere or cylinder around map center; outside-zone players take periodic `damage_object` ticks + chat/console storm warnings; spawn loot via `object_new` weapon/equipment drops. |
| 9 | **CS:GO Economy & `!buy` Shop** | `slayer` / `ctf` | Track per-player `$cash` on kills/objectives; players type `!buy sniper`, `!buy os`, `!buy camo`, `!buy hog` in chat (`network_chat_handle_up` intercept); host deducts cash and equips/spawns item. |
| 10 | **Class Warfare (Team Fortress)** | `ctf` / `king` | Players type `!class scout|heavy|sniper|medic|ninja` (or cycle on spawn); host applies distinct `maximum_shield_vitality`, `speed_multiplier`, `active_camouflage`, `damage_multiplier`, and weapon/grenade loadouts. |
| 11 | **Freeze Tag** | `slayer` (teams) | Lethal damage sets `_distributed_unit_suspended_bit` instead of killing, drains shields, and shows navpoint; teammates standing within radius `R` for `T` seconds unfreeze them; round ends when an entire team is frozen. |
| 12 | **Bounce-Pad Parkour / Dodgeball** | `slayer` / `oddball` | Coordinate/volume triggers apply upward/forward velocity impulses to units/vehicles (within `HOST_ACCEPT_TOLERANCE`) or equip infinite-refill Plasma Grenades / Oddballs. |
| 13 | **PvPvE Firefight / Boss Raid** | `slayer` / `king` | **Uses the synced AI Actor discovery!** Host spawns squads of AI actors (`ai_place` / `object_new` + actor attach) via `eval_hs` or engine calls; vanilla MP clients render & fight synced AI alongside PvP scoring! |
| 14 | **Multi-Phase Invasion** | `ctf` / `king` | Dynamic phase state machine: Phase 1 = capture 2 hills (`king`), Phase 2 = spawn vehicles & assault flag (`ctf` or scripted zone), dynamically moving spawn ratings (`starting_location_rating`) and swapping weapon sets mid-match. |
| 15 | **Asymmetric Custom Infection / Escort** | `slayer` | Multiple zombie classes (`alpha`, `stalker` with `active_camouflage = 0.7`, `tank` with `2.5x` shields), survivor weapon upgrades on killstreaks, and live team switching (`infection_color_unit`). |

---

## 8. External Gametype Creator Program Architecture

An external API-style program & studio (**OpenCE Gametype Creator**) should treat OpenCE's minimal reader as its **runtime target**, just as Halo Reach's Forge/Megalo tools target Reach's engine:

```text
+-----------------------------------------------------------------------+
|              External Gametype Creator (API / CLI / GUI)              |
|  - Visual Rule / Role / Trigger Graph & Script Editor                 |
|  - Map Tag Inspector (reads .map weapon/vehicle/biped/volume/flag IDs)|
|  - Validator & Compiler -> Portable Gametype File (.toml/.json/.ocgt) |
|  - Live Dev Loop: pushes updates over HTTP / opence-rcon-1 WebSocket  |
|  - Automated Test Runner: launches OpenCE + debug.network_test + bots |
+-----------------------------------+-----------------------------------+
                                    | Exports file / Hot-reloads via RCON
                                    v
+-----------------------------------------------------------------------+
|             OpenCE Vanilla + Minimal Gametype Reader (~6-8 hooks)     |
|  - Discovers & loads gametypes/ in OPENCE menu bank & server rotation |
|  - Runs Rules/Triggers/Roles + eval_hs() on Host @ 30 Hz              |
|  - Uses ONLY existing synced primitives (vtable, objects, AI, chat)   |
+-----------------------------------+-----------------------------------+
                                    | Standard Netcode v45 (additive Msg 108/109)
                                    v
+-----------------------------------------------------------------------+
|       100% Unmodified Vanilla OpenCE Clients (Win / Linux / Web / APK)|
+-----------------------------------------------------------------------+
```

### Key Architectural Decisions to Confirm Before Implementation

1. **Reader Tier inside OpenCE:**
   - **Option B (Declarative Trigger/Condition/Action VM + `eval_hs`):** Zero new dependencies (uses existing `tomlc17`/`jsmn`), fully sandboxed, structured schema ideal for an external GUI/API builder.
   - **Option C (Embedded Lua 5.4 VM + `eval_hs`):** Familiar SAPP-style scripting with arbitrary math/tables/coroutines, slightly larger footprint (~200 KB) and requires sandboxing `os`/`io`.
   - **Hybrid (Recommended):** Declarative JSON/TOML schema for structured roles, loadouts, zones, and triggers (easy for an API/GUI to generate and inspect), optionally paired with a tiny safe expression/script block or Lua if Turing-complete logic is desired.
2. **Primary Target Scope:**
   - Dedicated server + Player-hosted LAN/Internet/Splitscreen (`OPENCE` menu bank in `game_modes.c`), or Dedicated-server-first?
3. **External Creator Program Interface:**
   - Python/CLI + REST API + Web/Desktop UI (e.g., TypeScript/React/Electron or Python/FastAPI)? Note OpenCE already has Python tooling (`configure.py`, `tools/opence_rcon.py`, `tools/server_sim.py`).
4. **Co-op PvE Mode Support:**
   - Should the Creator also target `game_engine_none` (Co-op campaign maps) as a special "PvE / Firefight / Narrative" mode to unlock `network_coop_*` HUD objective text, fades, titles, devices, and music?
