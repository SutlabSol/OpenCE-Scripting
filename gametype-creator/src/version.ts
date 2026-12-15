export const APP_VERSION = "0.9.5";

export interface ReleaseNoteEntry {
  version: string;
  date: string;
  title: string;
  highlights: string[];
}

export const RELEASE_NOTES: ReleaseNoteEntry[] = [
  {
    version: "0.9.5",
    date: "2026-12-15",
    title: "Multi-Platform CI Parity & v0.9.5 Release",
    highlights: [
      "Updated the texture_stage_memo, test_android_ce_texture_cache, studio_runtime_catalog, and object_bounds_cache test fixtures for CE multipurpose channels, C11 tomlc17 static_assert, and Studio disguised-object checks so Linux CI passes.",
      "Built and published complete v0.9.5 Windows engine and Gametype Creator release archives with all 47 Studio presets and 4 vanilla presets.",
    ],
  },
  {
    version: "0.9.4",
    date: "2026-12-15",
    title: "CI Harness Fix & v0.9.4 Multi-Platform Release",
    highlights: [
      "Fixed the object_bounds_cache C harness test stub for Studio disguised-object collision checks so the full Linux CI test suite passes.",
    ],
  },
  {
    version: "0.9.3",
    date: "2026-12-15",
    title: "128 Studio Gametype Capacity, Forge Sidecar Coexistence & Protocol v45 Docs",
    highlights: [
      "Raised the Studio gametype limit from 64 to 128 (with matching in-game menu and saved-gametype enumeration headroom) so custom gametypes fit alongside the 47 bundled presets.",
      "Added regression checks covering the 128-gametype limit and coexistence between Forge Phase 1 sidecars and Studio runtime props / Prop Hunt catalogs.",
      "Updated scripting documentation and comments to Network Protocol v45.",
    ],
  },
  {
    version: "0.9.2",
    date: "2026-12-15",
    title: "Upstream OpenCE Sync (eb443518, Network v45) & Studio Compatibility",
    highlights: [
      "Synced PropHunt - GT C / OpenCE-Scripting with upstream OpenCommunityEdition/OpenCE main (eb443518, 153 commits): Network Protocol v45 feature negotiation, Forge Phase 1 sidecar playback, Discord Rich Presence, LAN connect by IP, enemy vehicle entry, time-remaining countdown, SDR bloom, and Modern Soft shadow refinements.",
      "Updated all Creator protocol indicators, linter checks, and all 47 exported deploy/studio_gametypes/*.toml bundles to Network v45 compatibility while preserving additive Msg 108/109 FX sync.",
    ],
  },
  {
    version: "0.9.1",
    date: "2026-12-13",
    title: "Gametype Creator Bug Sweep, TOML Compliance & UX Polish",
    highlights: [
      "Fixed critical [studio] TOML validation bug: removed invalid script_mode key from compiled [studio] section across all 47 exported presets so server_toml.c parses every bundle without fallback; added strict [studio] key, ASCII lobby name, slug ID, and script_file parity checks in the linter.",
      "Fixed runtime Lua bugs: DBNO bleedout infinite death-loop guard (_dbno_bleedout), Juggernaut player_leave cleanup, air-apex double-jump via pl:is_airborne(), backslash-safe Halo tag escaping in abilities and killstreak drops, !buy whitespace trimming, chat trigger condition chips, and O(N*P) portal timer loop.",
      "Hardened Rust RCON & Tauri backend: byte-safe chunked HTTP decoding (fixes UTF-8 boundary panic), 5s TCP connect timeout, HTTP header newline sanitization, and automatic gametypes/ directory creation.",
      "Polished Creator UX: atomic React undo/redo history, Ctrl+S save shortcut, .toml / .map drag-and-drop import, Lua editor Tab/Shift+Tab indent & snippet cursor focus, Health/Loadout Mode/Team Vehicles/Auto Team Balance controls, inline two-click delete confirmation, and safe clipboard fallbacks.",
    ],
  },
  {
    version: "0.9.0",
    date: "2026-12-11",
    title: "CE Loader/Shader Parity, Expanded Lua 5.4 Host Events, StudioObject & Global Scripts",
    highlights: [
      "Custom Edition renderer parity: per-draw stage-2 CE multipurpose channel swizzle (t2.bgar) fixes shared multipurpose bitmaps, plus Gearbox/Chimera shader behaviours (gearbox_chicago_multiply, gearbox_bump_attenuation, alternate_bump_attenuation, gearbox_shader_environment_types).",
      "Added 16 host-authoritative Lua gameplay & objective events (vehicle_enter/exit, weapon_pickup/drop/reload, grenade_throw, projectile_impact, flag_pickup/score/return, oddball_pickup/drop, hill_enter/exit, race_lap, player_team_change) with matching SAPP cb.EVENT_* aliases and recursive dispatch guards.",
      "Added StudioObject userdata API (world.object, world.objects_in_radius), extended StudioPlayer/match/bots methods, allowlisted server.command(cmd) (and SAPP execute_command), and composable server.global_scripts across matches.",
    ],
  },
  {
    version: "0.8.2",
    date: "2026-12-08",
    title: "HUD Timer Placement Fix & Studio Gameplay Engine Bugfixes",
    highlights: [
      "Moved Studio HUD countdown timer cleanly below the shield & health bar (corner=1, x=24, y=84) so it no longer overlaps HUD elements.",
      "Fixed systemic Studio C engine bugs: pl:set_speed() now persists across Slayer/Oddball/Race engine updates, pl:give_weapon() spawns weapons at player coordinates and frees slots when holding 2 weapons, pl:add_vel()/set_vel() detach grounded bipeds cleanly so movement impulses launch reliably, pl:freeze(true, false) supports killable freezes for Weeping Angels, and Lua errors display directly in host notices.",
      "Fixed preset script logic in warzone_128, mega_infection, raid_boss_128, weeping_angels, and sumo_hogs across all 47 exported gametypes.",
    ],
  },
  {
    version: "0.8.1",
    date: "2026-12-08",
    title: "Upstream Merge-Rule Cleanups, Palette Fallbacks & C Harness Adversarial Tests",
    highlights: [
      "Centralized Studio FX source/ engine hook prototypes in halo_linux_source_fixups.h so decompiled source files follow upstream OpenCE conventions cleanly.",
      "Documented server.lua_scripts, server.lua_allow_script_file, and server.lua_allow_storage in port/linux/README.md and prioritized scenario equipment/weapon palettes ahead of hardcoded tag fallbacks in network_studio_fx.c.",
      "Updated tools/harness/tests/test_server_toml.py (256 KiB bound + [studio]/[script] + traversal guards) and added test_studio_fx_decode.py covering untrusted Msg 108/109 decoding & 128P HUD packing.",
    ],
  },
  {
    version: "0.8.0",
    date: "2026-12-08",
    title: "128-Player Lobby & Scripting Expansion + 8 Massive Gametypes (47 Total)",
    highlights: [
      "Upgraded OpenCE Studio C runtime for full 128-player lobbies: refactored Msg 109 HUD sync in network_studio_fx.c to pack HUD text per target client machine (preserving Wire v44), and expanded studio_lua.c caps (8 MiB Lua heap, 400k instruction watchdog, 256 storage keys, 256 spawned objects, 32 spawns/tick, 512 cooldowns).",
      "Added 8 Massive 128-Player starter presets (47 total): 128-Player Warzone, Mega Infection, 128 Squid Trial, Massive Conquest, 128P Raid Boss, Shrinking Ring BR, Armored Convoy, and Mega King Hills.",
      "Added Lobby Scale Tuner (Small 2-16 | BTB 16-32 | Massive 32-128) in Mode Knobs to automatically scale Win Score, Match Time, Respawn Timer, and script tuning parameters.",
      "Optimized nested proximity loops in existing presets (Weeping Angels, Freeze Tag, Blink Arena, Squad Revive) and added 128P Scale dry-run analyzer warnings for unbatched fast O(N^2) loops.",
    ],
  },
  {
    version: "0.7.0",
    date: "2026-12-08",
    title: "Halo CE Community Edition UI Overhaul, Frameless Window, Hybrid Mode & 39 Presets",
    highlights: [
      "Authentic Halo CE / OpenCE Community Edition UI overhaul: frameless curved Tauri v2 desktop shell (built-in Minimize / Maximize / Close on a curved top drag bar), OpenCE-Regular display headers, Overpass UI typography, Halo Ring Starfield / Clean Navy backdrop switcher, and Simple vs. Full Studio toggle.",
      "Added Hybrid Stack mode (Visual Rules + Mutators + Abilities + Mode Knobs + Preset Lua combined cleanly) plus schema-driven Visual Mode Knobs on presets for zero-code remixing.",
      "Added Keybind Abilities Studio ([Q]/[E]/[Ctrl]/[RMB]/[R]/[Space]), expanded Mutator Bricks from 12 to 24 with One-Click Combo Packs, upgraded Visual Trigger Condition Chips (5 new events + 15 new actions), and built-in 8-Map Tactical Radar schematics with symmetry mirroring.",
      "Expanded the ready-to-play Starter Preset Library from 19 to 39 modes (Red Light Green Light, Floor Is Lava, Weeping Angels, Agar Titans, Sumo Bumper Hogs, Body Snatchers, Shadow Ninja, Portal Arena, Recoil Flight, Titanfall Parkour, InstaGib Railgun, Gun Roulette, Assassin Contract, Squad Revive DBNO, Active Reload, Build-a-Fort, Moving Payload, Firefight Waves, Giants vs Ants, and Prestige RPG).",
      "Added Installed Gametypes Library browser, 40-step Undo/Redo (Ctrl+Z/Y) with draft autosave, searchable 47-method Lua API cheatsheet, and interactive Event Dry-Run Simulator.",
    ],
  },
  {
    version: "0.6.1",
    date: "2026-12-07",
    title: "Upstream OpenCE Sync (cda675c8) & Linux/Android/Web CI Build Fixes",
    highlights: [
      "Synced OpenCE Scripting with latest upstream OpenCE main (cda675c8, 143 commits): unified network_host_policy, talking timer recordings, DualSense rules & licenses, zlib 1.3.2 deflate, deduplicated third-party build scripts, and lighting/shadow refinements (network protocol v44).",
      "Fixed Linux strict-ANSI Lua build: matched 64-bit lua_Integer ABI in studio_lua.c under -std=gnu89 -D__STRICT_ANSI__ (LLONG_MAX).",
      "Fixed Android & Web linking and non-server base variants: exposed server_gametype_file_name_valid/script_path_valid outside HALO_SERVER_BUILD, implemented AArch64 (arm64_32) setjmp/longjmp in guest_setjmp.s for Lua ldo.c, and added full d->base variant dispatch in studio_gametype_mp_build().",
    ],
  },
  {
    version: "0.6.0",
    date: "2026-12-07",
    title: "Codebase Cleanup, Cross-Platform Expansion & GitHub Release",
    highlights: [
      "Engine cleanup & portability: replaced C99 isfinite() with pure C89 IEEE-754 finite checks (fixing Linux/Android/Web strict-ANSI builds), deduplicated server_gametype_script_path_valid(), removed unused lcorolib.c and dead Lua cooldown prelude helpers, and added official Lua 5.4.9 MIT LICENSE notice.",
      "Expanded all OpenCE platforms: added OPFS Gametypes (.toml) importer worker & UI panel in port/web/site/, added GametypeImportActivity + launcher shortcut in port/android/, and included all 19 Lua Studio presets in Linux/Windows CI releases via deploy/studio_gametypes/.",
      "Consolidated single-repo structure inside OpenCE/ and added cross-platform Linux/macOS/Windows/PWA support + dynamic runtime launch in Gametype Creator.",
    ],
  },
  {
    version: "0.5.3",
    date: "2026-12-07",
    title: "Lua 5.4 Security Hardening & Upstream OpenCE Sync (f31a6545)",
    highlights: [
      "Synchronized OpenCE base engine to upstream main (f31a6545, PR #833).",
      "Hardened host Lua 5.4.9 sandbox: removed luaopen_coroutine watchdog bypass, fixed nested pcall watchdog reset via C cooldowns + sticky 1-instruction re-arm + 3-timeout auto-halt, bounded string pattern/rep ops (4096 B), capped/tracked spawned objects (world.spawn/delete ownership), and validated finite coordinates.",
      "Hardened Msg 109 client packet decoding (network_studio_fx.c): fixed unterminated HUD buffer read, clamped flash/timer ticks, validated nav_type & spatial coordinates, and rate-limited Forge prop recreations.",
      "Added owner config.toml controls (server.lua_scripts, server.lua_allow_script_file, server.lua_allow_storage), strict .lua path validation in server_toml.c & studio_runtime.c, muted-player chat command blocking, and namespaced throttled atomic storage.",
    ],
  },
  {
    version: "0.5.2",
    date: "2026-12-06",
    title: "OpenCE server_rotation.c TOML Rule Compliance & UI/Rust Polish",
    highlights: [
      "Aligned exported [universal], [options], [ctf], [king], [oddball], and [race] rules with port/linux/src/server_rotation.c: team_vehicles = 'gametype', exact vehicle_set/weapon_set enums, exact integer enums for speed_with_ball / trait_with_ball / trait_without_ball / race_type / team_scoring, exact 10-weapon [options] loadout whitelist, and CTF points_per_capture (5..100).",
      "Hardened Studio UI & Compiler: fixed Role color hex picker, Trigger action/Shop kind default state sync, Grenade Shop selector + BuyZone toggle for weapons, Oddball/CTF missing fields in Match Rules, and script_file external-mode clarity.",
      "Hardened Rust/Bridge: enabled WebView native HTTPS fetch for remote catalog URLs, full chunk-safe .map tag-index reads in inspect_map_file(), and build/windows/halo.exe fallback discovery.",
    ],
  },
  {
    version: "0.5.1",
    date: "2026-12-05",
    title: "Lua 5.4 Studio Engine & 19-Preset Bug Sweep + UI Polish",
    highlights: [
      "Engine VM & Host Bridge: fixed player_leave slot dispatch, split lethal_damage from damage_pre (stopping Freeze Tag double-triggering), added pl:ammo() getter, fixed vehicle velocity boost (set_vel/add_vel), reconnected BSP on set_pos teleports, fixed initial map remap ordering & world.spawn object tag lookup, fixed melee kill window for Gun Game, and hardened storage/timer/SAPP shims.",
      "Client FX Sync (Msg 108/109): cleared stale per-map HUD/timer/navpoint/Forge caches on map transitions and fixed split-screen duplicate global world sounds.",
      "Creator & 19 Presets: completed full Visual Trigger + Juggernaut Transfer + Buy-Zone Lua codegen, fixed One in the Chamber +1 round reward, Prop Hunt aim-copy/round-end/!lock/!escape bugs, and polished UI search, toast auto-dismiss, Scenery Catalog filter preview, and safe script_file validation.",
    ],
  },
  {
    version: "0.5.0",
    date: "2026-12-05",
    title: "Sandboxed Lua 5.4 Studio Engine, Stackable Mutator Bricks, SAPP Migrator & Stock-Map Forge",
    highlights: [
      "Replaced legacy hardcoded C gamemode code with an embedded, sandboxed Lua 5.4.9 VM (studio_lua.c: 4 MiB heap limit, 150k-instruction watchdog, zero os/io/debug access).",
      "Added additive Wire v44 Msg 109 (_distributed_message_studio_fx) alongside Msg 108 (_distributed_message_studio_entity) for synchronized client HUD alerts, countdown timers, fade flashes, 3D sounds, player scale, and up to 24 runtime Stock-Map Forge scenery objects.",
      "Added Tier 1 Stackable Mutator Bricks (12 zero-code mechanics), Tier 2 Visual Role/Shop/Forge/Zone/Trigger Rules compiled cleanly to Lua, and Tier 3 Script Studio with live SAPP .lua offset translation & compat shim.",
      "Expanded the built-in Starter Preset Library to 19 ready-to-play Lua gametypes across Slayer, Team Slayer, SWAT, CTF, Oddball, King, Race, Prop Hunt, CS:GO Economy, Search & Destroy, Gun Game, Alpha Infection, Freeze Tag, Boss Battle, Low-Grav Sniper, Zombie Survival, Dodgeball, Juggernaut, and One in the Chamber.",
    ],
  },
  {
    version: "0.4.0",
    date: "2026-12-05",
    title: "Expanded Pure-C Studio Modes, Prop Hunt 2.0 & Scenery Catalog Previewer",
    highlights: [
      "Added Pure-C Search & Destroy Bomb Defusal ([rounds] bomb_defusal + bomb_site zones), Custom 16-Rung Gun Game [ladder], Alpha Infection + Last Man Standing ([infection]), Squad Classes (!classes), VIP Escort, and 12 built-in starter presets.",
      "Expanded Zones (teleport, launch_pad, ammo_refill, safe_zone, extract_win, target_anchor) and Triggers (on_zone_enter/exit, on_kill_streak, give_weapon, give_equipment, teleport_anchor, heal_player, play_sound, end_round, {streak}/{zone} tokens).",
      "Upgraded Prop Hunt with Prop Tag (convert_killed_props), Escape Speed Burst ([G]/!escape), Ground Slope Alignment (!slope), Size-Scaled Speed, Mimic Slayer FFA, CSV Prop Whitelist/Blacklist, and a live .map Scenery Catalog Previewer.",
      "Added One-Click Launch in OpenCE from the Studio header bar while preserving HALO_PORT_NETWORK_VERSION=44.",
    ],
  },
  {
    version: "0.3.0",
    date: "2026-12-03",
    title: "Stock-Map Prop Hunt Engine, Dynamic Hitboxes & 3rd-Person Camera Sync",
    highlights: [
      "Added [prop_hunt] Pure-C configuration card & prop_hunt.toml starter preset: alternating Hide & Seek rounds, Hunter miss penalty, 3D auto/manual taunts, and uniform Prop health.",
      "Supports both Aim-at-Scenery Copy ([E] key) + !prop <n|name> / !props chat cycling, plus [Q] / !lock rotation lock with 3rd-person orbit camera.",
      "Powered by OpenCE additive message _distributed_message_studio_props (108) with dynamic prop collision_model hitbox swapping while preserving HALO_PORT_NETWORK_VERSION=44.",
    ],
  },
  {
    version: "0.2.0",
    date: "2026-12-03",
    title: "Pure-C OpenCE Studio Runtime, Round/Economy Engine & 2D .map Zone Radar",
    highlights: [
      "Zero third-party dependency export: compiles pure declarative OpenCE Studio .toml bundles (no Lua VM needed; vanilla HALO_PORT_NETWORK_VERSION=44 stays 100% compatible).",
      "Added Match Cheats & Ammo section ([cheats]): global Starting Clip, Starting Reserve, Infinite Ammo, Bottomless Clip, No Fall Damage, and Reflexive Friendly Damage.",
      "Added Tactical Round & Freeze-Tag Engine ([rounds] + [[shop]]): 1-life rounds with buy-freeze countdown, MR15/Halftime team & score swap, survivor weapon carryover, and !buy / !shop / !cash economy.",
      "Upgraded Zones with Smart Map Anchors (red_base, blue_base, hill_1..3, map_center), per-map filters, set_role effect, and an interactive 2D Top-Down .map Radar Picker reading scnr spawns & netgame flags.",
      "Replaced starter library with 5 complete stock-map MP presets: CS:GO Economy, Freeze Tag, Juggernaut Arena, One in the Chamber, and Super Fiesta Multi-Hill (Firefight/Co-op dropped).",
    ],
  },
  {
    version: "0.1.1",
    date: "2026-12-03",
    title: "Offline Tauri Production Bundle Fix",
    highlights: [
      "Fixed release .exe failing with localhost connection refused by enabling Tauri custom-protocol embedded frontend assets.",
    ],
  },
  {
    version: "0.1.0",
    date: "2026-12-02",
    title: "Initial OpenCE Gametype Creator Studio",
    highlights: [
      "Universal + Options + Engine-specific rule builders with strict 11-character gametype name enforcement.",
      "Role / Class & Per-Role Loadout Designer, Tag Remaps, Zone Triggers, .map binary inspector, and HTTP RCON push.",
    ],
  },
];
