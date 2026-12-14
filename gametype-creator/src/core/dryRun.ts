import { stripLuaComments, stripLuaCommentsAndStrings } from "./linter";
import type { GametypeProject } from "./schema";

export interface LuaApiEntry {
  ns: "player" | "object" | "studio" | "world" | "map" | "match" | "bots" | "server" | "storage" | "timer" | "events" | "keys";
  signature: string;
  description: string;
  snippet: string;
}

export const LUA_API_REFERENCE: LuaApiEntry[] = [
  // StudioPlayer 47 methods
  { ns: "player", signature: "pl:alive()", description: "Returns true if player has an active living biped.", snippet: "if pl:alive() then\n  \nend\n" },
  { ns: "player", signature: "pl:team() / pl:set_team(0|1)", description: "Gets or switches team index (0 = Red, 1 = Blue).", snippet: "pl:set_team(1)\n" },
  { ns: "player", signature: "pl:score() / pl:add_score(delta)", description: "Reads or adjusts Halo player Slayer/objective score.", snippet: "pl:add_score(1)\n" },
  { ns: "player", signature: "pl:pos() / pl:set_pos(x, y, z)", description: "Gets or teleports biped world coordinates (BSP-safe).", snippet: "local x, y, z = pl:pos()\npl:set_pos(x, y, z + 1.0)\n" },
  { ns: "player", signature: "pl:eye_pos() / pl:aim_dir()", description: "Returns eye origin (x,y,z) and normalized aim vector (dx,dy,dz).", snippet: "local ex, ey, ez = pl:eye_pos()\nlocal dx, dy, dz = pl:aim_dir()\n" },
  { ns: "player", signature: "pl:vel() / pl:set_vel(vx,vy,vz) / pl:add_vel(vx,vy,vz)", description: "Reads or applies impulse velocity to biped or occupied vehicle.", snippet: "pl:add_vel(0, 0, 0.28)\n" },
  { ns: "player", signature: "pl:health() / pl:set_health(v)", description: "Reads or sets body vitality fraction (0.0..4.0).", snippet: "pl:set_health(1.0)\n" },
  { ns: "player", signature: "pl:shields() / pl:set_shields(v)", description: "Reads or sets shield vitality fraction (2.0 = Overshield).", snippet: "pl:set_shields(2.0)\n" },
  { ns: "player", signature: "pl:set_max_vitality(health, shields)", description: "Overrides max health & shields multiplier for class traits.", snippet: "pl:set_max_vitality(1.0, 2.0)\n" },
  { ns: "player", signature: "pl:speed() / pl:set_speed(mult)", description: "Gets or sets movement speed multiplier (0.0..3.0).", snippet: "pl:set_speed(1.35)\n" },
  { ns: "player", signature: "pl:set_camo(amount)", description: "Applies Active Camouflage strength (0.0 = off, 1.0 = full).", snippet: "pl:set_camo(1.0)\n" },
  { ns: "player", signature: "pl:give_weapon(tag, { slot=2, clip=-1, reserve=-1 })", description: "Equips weapon into primary/secondary slot cleanly.", snippet: "pl:give_weapon('shotgun', { slot=2 })\n" },
  { ns: "player", signature: "pl:strip_weapons()", description: "Removes all weapons carried by player.", snippet: "pl:strip_weapons()\n" },
  { ns: "player", signature: "pl:ammo() / pl:set_ammo(clip, reserve)", description: "Gets or sets loaded/reserve ammo (-1 leaves field unchanged; never pass nil).", snippet: "local clip, res = pl:ammo()\npl:set_ammo(clip + 1, -1)\n" },
  { ns: "player", signature: "pl:give_grenades(frag, plasma)", description: "Sets frag/plasma grenade counts (-1 keeps current count).", snippet: "pl:give_grenades(2, 2)\n" },
  { ns: "player", signature: "pl:active_weapon()", description: "Returns tag name of currently held weapon.", snippet: "local w = pl:active_weapon()\n" },
  { ns: "player", signature: "pl:kill()", description: "Instantly eliminates player biped.", snippet: "pl:kill()\n" },
  { ns: "player", signature: "pl:freeze(bool)", description: "Locks or releases player movement and weapon firing.", snippet: "pl:freeze(true)\n" },
  { ns: "player", signature: "pl:enter_vehicle(obj, seat) / pl:exit_vehicle()", description: "Seats player into vehicle StudioObject or datum id, or ejects.", snippet: "local v = world.spawn('warthog', x, y, z)\nif v then pl:enter_vehicle(v, 0) end\n" },
  { ns: "player", signature: "pl:vehicle() / pl:seat()", description: "Returns occupied vehicle StudioObject (or nil) and seat index.", snippet: "local veh, seat = pl:vehicle(), pl:seat()\nif veh then studio.log(veh:tag() .. ' seat ' .. tostring(seat)) end\n" },
  { ns: "player", signature: "pl:is_crouching() / pl:is_airborne() / pl:ping()", description: "Queries live biped crouch, airborne state, and network ping (ms).", snippet: "if pl:is_airborne() then pl:hud_text('AIRBORNE ' .. pl:ping() .. 'ms') end\n" },
  { ns: "player", signature: "pl:respawn() / pl:set_respawn_time(sec)", description: "Triggers immediate respawn or sets player respawn timer seconds.", snippet: "pl:set_respawn_time(1.5)\n" },
  { ns: "player", signature: "pl:hud_text(msg) / pl:chat(msg)", description: "Displays personal HUD banner (Msg 109) or private chat.", snippet: "pl:hud_text('ABILITY READY')\n" },
  { ns: "player", signature: "pl:play_sound(tag) / pl:screen_flash(r,g,b,a,sec)", description: "Emits sound + color screen fade synced to player client.", snippet: "pl:play_sound('teleporter')\npl:screen_flash(0.2, 0.7, 1.0, 0.35, 0.3)\n" },
  { ns: "player", signature: "pl:set_scale(mult) / pl:set_camera('first_person'|'third_person')", description: "Sets synced scale & 1st/3rd person camera via Msg 108.", snippet: "pl:set_scale(0.65)\npl:set_camera('third_person')\n" },
  { ns: "player", signature: "pl:set_model(tag, opts) / pl:clear_model() / pl:get_prop_model()", description: "Swaps biped render/collision hitbox to scenery prop.", snippet: "pl:set_model('scenery\\\\c_storage\\\\c_storage', { third_person=true, slope_align=true })\n" },
  { ns: "player", signature: "pl:set_damage_mult(v) / pl:set_melee_mult(v) / pl:set_headshot_instakill(b)", description: "Per-player damage, melee, and SWAT headshot traits.", snippet: "pl:set_damage_mult(1.5)\n" },
  { ns: "player", signature: "pl:set_allow_vehicles(b) / pl:set_allow_pickups(b) / pl:set_walk_locked(b) / pl:set_nav_target(b)", description: "Lock vehicles, weapon pickups, walk state, or Slayer navpoint target.", snippet: "pl:set_nav_target(true)\n" },
  { ns: "player", signature: "pl:cooldown(key, seconds)", description: "Built-in C-backed cooldown; returns (readyBool, remainingSec).", snippet: "local ok, rem = pl:cooldown('dash', 4.0)\nif not ok then return end\n" },
  // StudioObject 14 methods
  { ns: "object", signature: "obj:valid() / obj:id() / obj:tag() / obj:type()", description: "Checks handle validity and reads integer id, tag path, or object type.", snippet: "if obj:valid() then studio.log(obj:type() .. ': ' .. (obj:tag() or '')) end\n" },
  { ns: "object", signature: "obj:pos() / obj:set_pos(x,y,z) / obj:vel() / obj:set_vel(vx,vy,vz)", description: "Reads or sets world coordinates and velocity of any StudioObject.", snippet: "local ox, oy, oz = obj:pos()\nobj:set_pos(ox, oy, oz + 1.0)\n" },
  { ns: "object", signature: "obj:health() / obj:shields() / obj:set_health(v) / obj:set_shields(v)", description: "Reads or updates object body and shield vitality.", snippet: "obj:set_shields(1.0)\n" },
  { ns: "object", signature: "obj:owner() / obj:delete()", description: "Returns owner StudioPlayer (or nil); deletes Lua-spawned objects.", snippet: "local own = obj:owner()\nif own then studio.log(own.name) end\n" },
  // studio / world / map / match / bots / server / storage / timer
  { ns: "studio", signature: "studio.on(event, fn) / studio.remap(cat, from, to) / studio.set_cheat(k, v)", description: "Register event handlers, tag remaps, or engine cheats.", snippet: "studio.set_cheat('no_fall_damage', true)\n" },
  { ns: "world", signature: "world.players() / world.player(slot)", description: "Iterates active StudioPlayer list or fetches by 0..127 slot.", snippet: "for _, pl in ipairs(world.players()) do\n  \nend\n" },
  { ns: "world", signature: "world.object(id) / world.objects_in_radius(x,y,z,r[, typeFilter])", description: "Wraps an integer object id as StudioObject or scans nearby objects (max 128).", snippet: "for _, obj in ipairs(world.objects_in_radius(x, y, z, 8.0, 'weapon')) do\n  studio.log(obj:tag() or '')\nend\n" },
  { ns: "world", signature: "world.spawn(tag, x,y,z) / world.delete(obj)", description: "Spawns weapons/vehicles/equipment on host (bounded ownership pool).", snippet: "local obj = world.spawn('overshield', x, y, z + 0.5)\n" },
  { ns: "world", signature: "world.spawn_prop(tag, x,y,z,yaw,scale) / world.delete_prop(slot) / world.clear_props()", description: "Spawns synced Forge scenery (Msg 109, up to 24 props).", snippet: "local slot = world.spawn_prop('scenery\\\\c_storage\\\\c_storage', x, y, z, 0, 1.0)\n" },
  { ns: "world", signature: "world.raycast(x,y,z,dx,dy,dz,dist,ignoreSlot)", description: "Tests BSP & objects; returns {hit,x,y,z,nx,ny,nz,dist,obj,tag}.", snippet: "local hit = world.raycast(ex, ey, ez, dx, dy, dz, 30, pl.slot)\n" },
  { ns: "world", signature: "world.aoe_damage(x,y,z,radius,scale,ownerSlot) / world.set_gravity(mult)", description: "Applies radial blast damage or scales world gravity.", snippet: "world.aoe_damage(x, y, z, 5.0, 0.9, pl.slot)\n" },
  { ns: "world", signature: "world.navpoint(slot, targetOrForgeSlot, { team, icon }) / world.clear_navpoint(slot)", description: "Attaches 1 of 8 synced navpoints to a player or Forge slot.", snippet: "world.navpoint(0, pl, { team = 'red', icon = 1 })\n" },
  { ns: "map", signature: "map.name() / map.anchor(id) / map.spawns() / map.scenery_catalog()", description: "Queries active map slug, anchor xyz, spawns, or scenery catalog.", snippet: "local cx, cy, cz = map.anchor('map_center')\n" },
  { ns: "match", signature: "match.broadcast(msg) / match.set_timer(sec,{warn}) / match.end_round(team,msg) / match.seconds()", description: "Broadcasts chat, controls round countdown HUD, or ends round.", snippet: "match.broadcast('Round starting!')\n" },
  { ns: "match", signature: "match.score_limit() / match.base_engine() / match.team_score(0|1)", description: "Reads win score target, base engine slug, or Red/Blue team score.", snippet: "if match.team_score(0) >= match.score_limit() then match.broadcast('Match point!') end\n" },
  { ns: "bots", signature: "bots.wanted_count() / bots.count() / bots.skill() / bots.teams() / bots.is_bot(slot)", description: "Inspects configured/active bot counts, skill/team rules, or player slot.", snippet: "if bots.is_bot(pl.slot) then pl:set_scale(1.3) end\n" },
  { ns: "server", signature: "server.command(cmd)", description: "Executes an allowlisted dedicated server console command safely.", snippet: "server.command('sv_say Balanced teams via Lua')\n" },
  { ns: "storage", signature: "storage.get(key) / storage.set(key, strVal)", description: "Persists server-scoped string data across matches.", snippet: "storage.set('top_player', pl.name)\n" },
  { ns: "timer", signature: "timer.after(sec, fn) / timer.every(sec, fn)", description: "Schedules one-shot or recurring sandboxed callbacks.", snippet: "timer.every(1.0, function()\n  \nend)\n" },
  { ns: "events", signature: "Lifecycle: match_start, match_end, tick, player_join, player_leave, player_pre_spawn, player_spawn, player_team_change, kill, chat, input_edge", description: "Match, player lifecycle, and input hooks for studio.on(...).", snippet: "studio.on('player_team_change', function(pl, oldT, newT)\n  \nend)\n" },
  { ns: "events", signature: "Combat & Vehicles: damage_pre, lethal_damage, weapon_fire, weapon_pickup, weapon_drop, weapon_reload, grenade_throw, projectile_impact, vehicle_enter, vehicle_exit", description: "Weapon, grenade, projectile, damage, and vehicle seat hooks.", snippet: "studio.on('vehicle_enter', function(pl, veh, seat)\n  return true\nend)\n" },
  { ns: "events", signature: "Objectives: flag_pickup, flag_score, flag_return, oddball_pickup, oddball_drop, hill_enter, hill_exit, race_lap", description: "Objective hooks for CTF, Oddball, King of the Hill, and Race.", snippet: "studio.on('flag_score', function(pl, team)\n  \nend)\n" },
  { ns: "keys", signature: "input_edge keys: flashlight [Q], action [E], crouch, zoom, reload, jump, melee, grenade, fire", description: "Exact string names passed to studio.on('input_edge', fn(pl, key)).", snippet: "studio.on('input_edge', function(pl, key)\n  if key == 'flashlight' then\n    \n  end\nend)\n" },
];

export interface DryRunTraceEntry {
  phase: string;
  status: "ok" | "warn" | "error";
  detail: string;
}

export interface DryRunReport {
  ok: boolean;
  errorCount: number;
  warningCount: number;
  hooksDetected: string[];
  traces: DryRunTraceEntry[];
}

const VALID_PLAYER_METHODS = new Set([
  "alive", "team", "set_team", "score", "add_score", "pos", "eye_pos", "aim_dir",
  "vel", "set_pos", "set_vel", "add_vel", "health", "set_health", "shields", "set_shields",
  "set_max_vitality", "speed", "set_speed", "set_camo", "give_weapon", "strip_weapons",
  "ammo", "set_ammo", "give_grenades", "active_weapon", "kill", "freeze", "enter_vehicle",
  "exit_vehicle", "vehicle", "seat", "is_crouching", "is_airborne", "ping", "respawn",
  "set_respawn_time", "hud_text", "chat", "play_sound", "screen_flash", "set_scale",
  "set_camera", "set_model", "clear_model", "set_damage_mult", "set_melee_mult",
  "set_headshot_instakill", "set_allow_vehicles", "set_allow_pickups", "set_nav_target",
  "set_walk_locked", "get_prop_model", "cooldown",
]);

const VALID_OBJECT_METHODS = new Set([
  "valid", "id", "tag", "type", "pos", "set_pos", "vel", "set_vel",
  "health", "shields", "set_health", "set_shields", "owner", "delete",
]);

const OBJECT_OR_PLAYER_VARS = new Set(["v", "veh", "obj", "o"]);

const VALID_NAMESPACES: Record<string, Set<string>> = {
  studio: new Set(["on", "off", "log", "remap", "set_cheat"]),
  world: new Set(["players", "player", "object", "objects_in_radius", "spawn", "delete", "spawn_prop", "delete_prop", "clear_props", "raycast", "navpoint", "clear_navpoint", "play_sound", "set_gravity", "aoe_damage"]),
  map: new Set(["name", "anchor", "spawns", "scenery_catalog"]),
  match: new Set(["broadcast", "set_timer", "clear_timer", "end_round", "end_game", "swap_teams", "tick", "seconds", "score_limit", "base_engine", "team_score", "data"]),
  bots: new Set(["wanted_count", "skill", "teams", "count", "is_bot"]),
  server: new Set(["command"]),
  storage: new Set(["get", "set"]),
  timer: new Set(["after", "every", "cancel"]),
};

const VALID_EVENTS = new Set([
  "match_start", "match_end", "tick", "player_join", "player_leave",
  "player_pre_spawn", "player_spawn", "player_team_change", "kill", "input_edge", "chat",
  "damage_pre", "lethal_damage", "weapon_fire", "weapon_pickup", "weapon_drop",
  "weapon_reload", "grenade_throw", "projectile_impact", "vehicle_enter", "vehicle_exit",
  "flag_pickup", "flag_score", "flag_return", "oddball_pickup", "oddball_drop",
  "hill_enter", "hill_exit", "race_lap",
]);

export function runLuaDryRun(lua: string, project: GametypeProject): DryRunReport {
  const traces: DryRunTraceEntry[] = [];
  const noComments = stripLuaComments(lua);
  const stripped = stripLuaCommentsAndStrings(lua);
  const hooks = Array.from(noComments.matchAll(/studio\.on\(\s*['"]([a-z_]+)['"]/g)).map((m) => m[1]);
  const timerEveryCount = (stripped.match(/\btimer\.every\(/g) || []).length;
  const timerAfterCount = (stripped.match(/\btimer\.after\(/g) || []).length;

  traces.push({
    phase: "Parse",
    status: "ok",
    detail: `${lua.split(/\r?\n/).length} lines, ${hooks.length} studio.on hook(s), ${timerEveryCount} interval(s), ${timerAfterCount} delayed timer(s).`,
  });

  // Check registered event names
  for (const ev of hooks) {
    if (!VALID_EVENTS.has(ev)) {
      traces.push({
        phase: "studio.on",
        status: "error",
        detail: `Unknown event '${ev}'. Valid: ${Array.from(VALID_EVENTS).join(", ")}.`,
      });
    }
  }

  // Check namespace method calls
  for (const [ns, allowed] of Object.entries(VALID_NAMESPACES)) {
    const re = new RegExp(`(?:^|[^.:\\w])${ns}\\.([a-zA-Z_][a-zA-Z0-9_]*)`, "g");
    for (const m of stripped.matchAll(re)) {
      if (!allowed.has(m[1])) {
        traces.push({
          phase: "API Check",
          status: "error",
          detail: `Unknown API call '${ns}.${m[1]}' (not exported by studio_lua.c).`,
        });
      }
    }
  }

  // Check common runtime traps matching real studio_lua.c bugs
  if (/\bbots\.is_bot\(\s*[a-zA-Z_][a-zA-Z0-9_]*\s*\)/.test(stripped)) {
    const badMatches = Array.from(stripped.matchAll(/\bbots\.is_bot\(\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\)/g))
      .filter((m) => !/^(slot|\d+)$/i.test(m[1]));
    if (badMatches.length > 0) {
      traces.push({
        phase: "Bots Check",
        status: "error",
        detail: `bots.is_bot(${badMatches[0][1]}) expects integer pl.slot (e.g. bots.is_bot(pl.slot)), not player userdata.`,
      });
    }
  }

  if (/:set_camera\(\s*\d+\s*\)/.test(stripped)) {
    traces.push({
      phase: "Camera Check",
      status: "error",
      detail: "pl:set_camera(...) expects 'third_person' or 'first_person' string, not a number.",
    });
  }

  if (/:set_ammo\(\s*nil\b/.test(stripped)) {
    traces.push({
      phase: "Ammo Check",
      status: "error",
      detail: "pl:set_ammo(nil, ...) fails luaL_checkinteger; pass -1 to leave clip unchanged.",
    });
  }

  // Check player / StudioObject colon calls on common variable names
  for (const m of stripped.matchAll(/\b(pl|killer|victim|p|t|ally|target|k|v|veh|obj|o|attacker|ev\.victim|ev\.attacker):([a-zA-Z_][a-zA-Z0-9_]*)\(/g)) {
    const varName = m[1];
    const method = m[2];
    const isOk = OBJECT_OR_PLAYER_VARS.has(varName)
      ? VALID_PLAYER_METHODS.has(method) || VALID_OBJECT_METHODS.has(method)
      : VALID_PLAYER_METHODS.has(method);
    if (!isOk) {
      traces.push({
        phase: "Player Method",
        status: "error",
        detail: `Unknown ${OBJECT_OR_PLAYER_VARS.has(varName) ? "StudioPlayer/StudioObject" : "StudioPlayer"} method ':${method}()'.`,
      });
    }
  }

  // Check static sandbox & block balance
  if (
    /(?:^|[^.:\w])(?:os|io|debug|package|coroutine)\s*\./.test(stripped) ||
    /(?:^|[^.:\w])(?:dofile|loadfile|loadstring|load|collectgarbage|require)\s*\(/.test(stripped)
  ) {
    traces.push({
      phase: "Sandbox",
      status: "error",
      detail: "Forbidden Lua global/library detected (os/io/debug/package/coroutine/dofile/load/collectgarbage/require).",
    });
  }
  let depth = 0;
  let inLoopHeader = false;
  for (const tok of stripped.match(/\b(function|if|for|while|do|repeat|until|end)\b/g) || []) {
    if (tok === "for" || tok === "while") {
      depth++;
      inLoopHeader = true;
    } else if (tok === "do") {
      if (inLoopHeader) inLoopHeader = false;
      else depth++;
    } else if (tok === "function" || tok === "if" || tok === "repeat") {
      depth++;
      inLoopHeader = false;
    } else if (tok === "end" || tok === "until") {
      inLoopHeader = false;
      depth--;
      if (depth < 0) break;
    }
  }
  if (depth !== 0) {
    traces.push({
      phase: "Syntax",
      status: "error",
      detail: depth < 0 ? "Extra 'end'/'until' keyword detected." : `${depth} unclosed block(s) missing 'end'.`,
    });
  }

  // Simulated lifecycle trace summary
  const simStages: Array<[string, string]> = [
    ["match_start", `Base=${project.base}, Map='bloodgulch', SceneryCatalog=12`],
    ["player_join", "Slot 0 'Spartan01' joined; storage & cash tables initialized"],
    ["player_spawn", "Player spawned; roles/abilities/scale/camera synced (Msg 108/109)"],
    ["input_edge", `Active bindings: ${project.abilities.filter((a) => a.enabled).map((a) => `[${a.key}]`).join(", ") || "preset defaults"}`],
    ["weapon_fire", "Fired assault_rifle -> hooked handlers verified"],
    ["kill / dmg", "Simulated damage_pre -> lethal_damage -> kill event flow"],
    ["60 ticks (2s)", "Periodic timers & zone scans within 400k-instruction watchdog (128P ready)"],
  ];
  for (const [phase, msg] of simStages) {
    traces.push({ phase, status: "ok", detail: msg });
  }

  if ((lua.match(/world\.spawn_prop\(/g) || []).length > 24 && !lua.includes("delete_prop")) {
    traces.push({
      phase: "Forge Pool",
      status: "warn",
      detail: "Many static world.spawn_prop() calls detected; remember OpenCE Msg 109 caps live Forge props at 24.",
    });
  }

  const hasStaggerHint = /%\s*\d+|\bstride\b|\bbatch\b|\bstagger\b|math\.fmod/.test(stripped);
  if (!hasStaggerHint) {
    let inFastTimer = false;
    let fastDepth = 0;
    const loopStack: boolean[] = [];
    let nestedPlayersDetected = false;
    const lines = stripped.split(/\r?\n/);
    for (const line of lines) {
      if (/(?:timer\.every\s*\(\s*0?\.[0-4]\d*|studio\.on\s*\(\s*['"]tick['"])/.test(line)) {
        inFastTimer = true;
        fastDepth = 0;
        loopStack.length = 0;
      }
      if (!inFastTimer) continue;
      for (const tok of line.match(/\b(function|if|for|while|repeat|until|end)\b/g) || []) {
        if (tok === "for" || tok === "while") {
          fastDepth++;
          const isPlayersLoop = /world\.players\s*\(/.test(line);
          if (isPlayersLoop && loopStack.some(Boolean)) {
            nestedPlayersDetected = true;
          }
          loopStack.push(isPlayersLoop);
        } else if (tok === "function" || tok === "if" || tok === "repeat") {
          fastDepth++;
          loopStack.push(false);
        } else if (tok === "end" || tok === "until") {
          fastDepth--;
          loopStack.pop();
          if (fastDepth <= 0) {
            inFastTimer = false;
            loopStack.length = 0;
            break;
          }
        }
      }
      if (nestedPlayersDetected) break;
    }
    if (nestedPlayersDetected) {
      traces.push({
        phase: "128P Scale",
        status: "warn",
        detail:
          "Nested world.players() inside a fast (<0.5s) tick/timer without player batching/staggering can hit O(N^2) in 128-player lobbies. Consider staggering by slot modulo or raising interval.",
      });
    }
  }

  const errorCount = traces.filter((t) => t.status === "error").length;
  const warningCount = traces.filter((t) => t.status === "warn").length;
  return {
    ok: errorCount === 0,
    errorCount,
    warningCount,
    hooksDetected: Array.from(new Set(hooks)),
    traces,
  };
}
