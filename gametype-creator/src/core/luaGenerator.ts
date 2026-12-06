import { MUTATOR_CATALOG } from "./mutators";
import type { GametypeProject, TriggerRule } from "./schema";

function lstr(v: string): string {
  return `'${v.replace(/\\/g, "\\\\").replace(/'/g, "\\'").replace(/\r?\n/g, " ")}'`;
}

function emitTriggerActionLua(tr: TriggerRule): string {
  const tgtExpr =
    tr.arg1 === "killer"
      ? "(ctx.killer)"
      : tr.arg1 === "victim"
      ? "(ctx.victim)"
      : tr.arg1 === "all"
      ? "nil"
      : "(ctx.player or ctx.killer or ctx.victim)";
  const a2 = lstr(tr.arg2 || "");
  const intArg = Math.round(Number(tr.intArg) || 0);

  switch (tr.action) {
    case "add_ammo":
      return `do local t=${tgtExpr}; if t and t:alive() then local c=t:ammo(); t:set_ammo(math.max(0,(c or 0)+(${intArg})), -1) end end`;
    case "add_cash":
      return `do local t=${tgtExpr}; if t then t.data.cash = math.max(0, (t.data.cash or 0) + (${intArg})) end end`;
    case "add_score":
      return `do local t=${tgtExpr}; if t then t:add_score(${intArg}) end end`;
    case "set_role":
      return `do local t=${tgtExpr}; if t and type(apply_role)=='function' then apply_role(t, ${a2}, true) end end`;
    case "give_weapon":
      return `do local t=${tgtExpr}; if t and t:alive() then t:give_weapon(${a2}, { slot=2 }) end end`;
    case "give_equipment": {
      const nadeAmt = Math.max(1, Math.min(8, intArg > 0 ? intArg : 2));
      return (
        `do local t=${tgtExpr}; if t and t:alive() then local eq=string.lower(${a2}); ` +
        `if eq=='overshield' then t:set_shields(2.0) ` +
        `elseif eq=='camo' or eq=='active_camouflage' then t:set_camo(1.0) ` +
        `elseif eq=='health' or eq=='health_pack' then t:set_health(1.0) ` +
        `elseif eq=='frag' or eq=='frag_grenade' then t:give_grenades(${nadeAmt}, -1) ` +
        `elseif eq=='plasma' or eq=='plasma_grenade' then t:give_grenades(-1, ${nadeAmt}) ` +
        `else local x,y,z=t:pos(); world.spawn(${a2}, x, y, z + 0.3) end end end`
      );
    }
    case "teleport_anchor":
      return (
        `do local t=${tgtExpr}; if t and t:alive() then ` +
        `local dst = studio_resolve_target(${a2}); ` +
        `t:set_pos(dst.x, dst.y, dst.z + 0.3); t:play_sound('teleporter') end end`
      );
    case "heal_player":
      return `do local t=${tgtExpr}; if t and t:alive() then t:set_health(1.0); t:set_shields(math.max(t:shields(), 1.0)) end end`;
    case "play_sound":
      return `do local t=${tgtExpr}; if t then t:play_sound(${a2}) else world.play_sound(${a2}) end end`;
    case "end_round": {
      const a1 = (tr.arg1 || "").toLowerCase();
      const teamExpr =
        a1 === "red" ? "0" : a1 === "blue" ? "1" : `(ctx.player and ctx.player:team()) or (ctx.killer and ctx.killer:team()) or -1`;
      return `match.end_round(${teamExpr}, ${a2})`;
    }
    case "chat_notice":
      return (
        `do local msg = studio_format_tokens(${a2}, ctx); ` +
        `if ${lstr((tr.arg1 || "all").toLowerCase())} == 'player' and ctx.player then ctx.player:chat(msg) ` +
        `else match.broadcast(msg) end end`
      );
    default:
      return ``;
  }
}

/**
 * Generates clean, self-contained Lua 5.4 code implementing all visual tabs
 * (Cheats, Remaps, Forge Props, Roles, Shop, Smart Zones, Triggers, and active Mutator Bricks).
 */
export function generateVisualAndMutatorLua(project: GametypeProject): string {
  const out: string[] = [];
  out.push(`-- OpenCE Lua 5.4 Gametype Script: ${project.meta.name} (${project.meta.id})`);
  out.push(``);

  // Cheats & Remaps
  if (project.cheats.startingClip >= 0) out.push(`studio.set_cheat('starting_clip', ${project.cheats.startingClip})`);
  if (project.cheats.startingReserve >= 0) out.push(`studio.set_cheat('starting_reserve', ${project.cheats.startingReserve})`);
  if (project.cheats.infiniteAmmo) out.push(`studio.set_cheat('infinite_ammo', true)`);
  if (project.cheats.bottomlessClip) out.push(`studio.set_cheat('bottomless_clip', true)`);
  if (project.cheats.noFallDamage) out.push(`studio.set_cheat('no_fall_damage', true)`);
  if (project.cheats.reflexiveDamage) out.push(`studio.set_cheat('reflexive_damage', true)`);
  if (project.cheats.headshotInstakill) out.push(`studio.set_cheat('headshot_instakill', true)`);

  for (const rm of project.remaps) {
    out.push(`studio.remap(${lstr(rm.category)}, ${lstr(rm.fromTag)}, ${lstr(rm.toTag)})`);
  }

  // Shared helper utilities (zones/triggers target lookup + token formatter)
  const needsHelpers = project.zones.length > 0 || project.triggers.some((t) => t.enabled);
  const enabledTriggers = project.triggers.filter((t) => t.enabled);
  if (needsHelpers) {
    out.push(``);
    out.push(`local ZONES = {}`);
    out.push(`local HAS_BUY_ZONE = false`);
    out.push(`local function studio_player_in_buy_zone(pl)`);
    out.push(`  if not HAS_BUY_ZONE then return true end`);
    out.push(`  local zs = pl.data._zones`);
    out.push(`  if not zs then return false end`);
    out.push(`  for _, z in ipairs(ZONES) do if z.effect == 'buy_zone' and zs[z.id] then return true end end`);
    out.push(`  return false`);
    out.push(`end`);
    out.push(`local function studio_resolve_target(name)`);
    out.push(`  if name and name ~= '' then`);
    out.push(`    for _, z in ipairs(ZONES) do if z.id == name then return { x=z.x, y=z.y, z=z.z } end end`);
    out.push(`  end`);
    out.push(`  local ax, ay, az = map.anchor(name and name ~= '' and name or 'map_center')`);
    out.push(`  return { x=ax or 0, y=ay or 0, z=az or 0 }`);
    out.push(`end`);
    out.push(`local function studio_format_tokens(fmt, ctx)`);
    out.push(`  local s = tostring(fmt or '')`);
    out.push(`  s = string.gsub(s, '{player}', (ctx.player and ctx.player.name) or '')`);
    out.push(`  s = string.gsub(s, '{killer}', (ctx.killer and ctx.killer.name) or '')`);
    out.push(`  s = string.gsub(s, '{victim}', (ctx.victim and ctx.victim.name) or '')`);
    out.push(`  s = string.gsub(s, '{zone}', tostring(ctx.zone or ''))`);
    out.push(`  s = string.gsub(s, '{streak}', tostring((ctx.killer and ctx.killer.data.streak) or (ctx.player and ctx.player.data.streak) or 0))`);
    out.push(`  s = string.gsub(s, '{cash}', tostring((ctx.player and ctx.player.data.cash) or 0))`);
    out.push(`  return s`);
    out.push(`end`);
  }

  // Forge Props on stock maps
  if (project.forgeProps.length > 0) {
    out.push(``);
    out.push(`-- Stock-Map Runtime Forge Props`);
    out.push(`studio.on('match_start', function()`);
    for (const fp of project.forgeProps.slice(0, 24)) {
      const yawRad = ((fp.yaw * Math.PI) / 180).toFixed(4);
      if (fp.anchor === "coords") {
        out.push(`  world.spawn_prop(${lstr(fp.tag)}, ${fp.x}, ${fp.y}, ${fp.z}, ${yawRad}, ${fp.scale})`);
      } else {
        out.push(`  do local ax, ay, az = map.anchor(${lstr(fp.anchor)})`);
        out.push(`  world.spawn_prop(${lstr(fp.tag)}, ax + (${fp.x}), ay + (${fp.y}), az + (${fp.z}), ${yawRad}, ${fp.scale}) end`);
      }
    }
    out.push(`end)`);
  }

  // Roles & Loadouts (+ Juggernaut Role Transfer)
  if (project.roles.length > 0) {
    out.push(``);
    out.push(`-- Roles & Class Loadouts`);
    out.push(`local ROLES = {`);
    for (const r of project.roles) {
      out.push(
        `  [${lstr(r.id)}] = { label=${lstr(r.label)}, cmd=${lstr(r.chatCommand)}, isDefault=${r.isDefault}, ` +
          `speed=${r.speed}, shields=${r.maxShields}, health=${r.health}, camo=${r.activeCamo}, ` +
          `dmg=${r.damageMult}, melee=${r.meleeMult}, pri=${lstr(r.primaryWeapon)}, sec=${lstr(r.secondaryWeapon)}, ` +
          `frag=${r.fragGrenades}, plasma=${r.plasmaGrenades}, clip=${r.startingClip}, res=${r.startingReserve}, ` +
          `hs=${r.headshotInstakill}, nav=${r.targetNavpoint}, veh=${r.allowVehicles}, pick=${r.allowPickups} },`
      );
    }
    out.push(`}`);
    const defId = project.roles.find((r) => r.isDefault)?.id || project.roles[0].id;
    out.push(`local DEFAULT_ROLE = ${lstr(defId)}`);
    out.push(`local function apply_role(pl, rid, give_weapons)`);
    out.push(`  local r = ROLES[rid] or ROLES[DEFAULT_ROLE]`);
    out.push(`  if not r then return end`);
    out.push(`  pl.data.role_id = ROLES[rid] and rid or DEFAULT_ROLE`);
    out.push(`  if not pl:alive() then return end`);
    out.push(`  pl:set_speed(r.speed)`);
    out.push(`  pl:set_max_vitality(r.health, r.shields)`);
    out.push(`  pl:set_camo(r.camo)`);
    out.push(`  pl:set_damage_mult(r.dmg)`);
    out.push(`  pl:set_melee_mult(r.melee)`);
    out.push(`  pl:set_headshot_instakill(r.hs)`);
    out.push(`  pl:set_allow_vehicles(r.veh)`);
    out.push(`  pl:set_allow_pickups(r.pick)`);
    out.push(`  pl:set_nav_target(r.nav)`);
    out.push(`  pl:give_grenades(r.frag, r.plasma)`);
    out.push(`  if give_weapons and (r.pri ~= 'none' or r.sec ~= 'none') then`);
    out.push(`    pl:strip_weapons()`);
    out.push(`    if r.pri ~= 'none' then pl:give_weapon(r.pri, { slot=2, clip=r.clip, reserve=r.res }) end`);
    out.push(`    if r.sec ~= 'none' and r.sec ~= r.pri then pl:give_weapon(r.sec, { slot=0 }) end`);
    out.push(`  end`);
    out.push(`end`);
    out.push(`studio.on('player_spawn', function(pl)`);
    out.push(`  local rid = pl.data.role_id or DEFAULT_ROLE`);
    out.push(`  apply_role(pl, rid, true)`);
    out.push(`end)`);

    if (project.roleAssignment === "selectable_chat") {
      out.push(`studio.on('chat', function(pl, msg)`);
      out.push(`  local lc = string.lower(msg)`);
      out.push(`  if lc == '!classes' or lc == '!class' then`);
      out.push(`    local list = {}`);
      out.push(`    for _, r in pairs(ROLES) do if r.cmd ~= '' then table.insert(list, r.cmd .. ' (' .. r.label .. ')') end end`);
      out.push(`    pl:chat('Classes: ' .. table.concat(list, ', '))`);
      out.push(`    return true`);
      out.push(`  end`);
      out.push(`  for id, r in pairs(ROLES) do`);
      out.push(`    if r.cmd ~= '' and lc == string.lower(r.cmd) then`);
      out.push(`      apply_role(pl, id, true)`);
      out.push(`      pl:chat('Switched class to ' .. r.label)`);
      out.push(`      return true`);
      out.push(`    end`);
      out.push(`  end`);
      out.push(`end)`);
    }

    if (project.juggernautRole.trim()) {
      const jugId = lstr(project.juggernautRole.trim());
      out.push(``);
      out.push(`-- Juggernaut Transfer Role (${project.juggernautRole.trim()})`);
      out.push(`local JUG_ROLE = ${jugId}`);
      out.push(`local jug_slot = nil`);
      out.push(`studio.on('player_spawn', function(pl)`);
      out.push(`  if jug_slot == nil and ROLES[JUG_ROLE] then`);
      out.push(`    jug_slot = pl.slot`);
      out.push(`    apply_role(pl, JUG_ROLE, true)`);
      out.push(`    match.broadcast(pl.name .. ' is the ' .. ROLES[JUG_ROLE].label .. '!')`);
      out.push(`  elseif pl.slot == jug_slot then`);
      out.push(`    apply_role(pl, JUG_ROLE, true)`);
      out.push(`  end`);
      out.push(`end)`);
      out.push(`studio.on('kill', function(killer, victim)`);
      out.push(`  if victim and victim.slot == jug_slot and ROLES[JUG_ROLE] then`);
      out.push(`    victim.data.role_id = DEFAULT_ROLE`);
      out.push(`    if killer and killer ~= victim then`);
      out.push(`      jug_slot = killer.slot`);
      out.push(`      apply_role(killer, JUG_ROLE, true)`);
      out.push(`      match.broadcast(killer.name .. ' became the ' .. ROLES[JUG_ROLE].label .. '!')`);
      out.push(`    else`);
      out.push(`      jug_slot = nil`);
      out.push(`    end`);
      out.push(`  end`);
      out.push(`end)`);
    }
  }

  // Economy & !buy Shop
  if (project.shop.length > 0) {
    out.push(``);
    out.push(`-- !buy Cash Shop`);
    out.push(`local SHOP = {`);
    for (const it of project.shop) {
      out.push(
        `  [${lstr(it.cmd.toLowerCase())}] = { label=${lstr(it.label)}, cost=${it.cost}, kind=${lstr(it.kind)}, item=${lstr(it.item)}, amt=${it.amount}, buyZoneOnly=${it.buyZoneOnly} },`
      );
    }
    out.push(`}`);
    out.push(`studio.on('player_join', function(pl) pl.data.cash = pl.data.cash or 800 end)`);
    out.push(`studio.on('kill', function(k, v) if k and k ~= v then k.data.cash = (k.data.cash or 800) + 300 end end)`);
    out.push(`studio.on('chat', function(pl, msg)`);
    out.push(`  local lc = string.lower(msg)`);
    out.push(`  if lc == '!cash' or lc == '!money' then pl:chat('Cash: $' .. tostring(pl.data.cash or 0)); return true end`);
    out.push(`  if lc == '!shop' or lc == '!buy' then`);
    out.push(`    local s = {}`);
    out.push(`    for cmd, it in pairs(SHOP) do table.insert(s, '!buy ' .. cmd .. ' ($' .. it.cost .. ')') end`);
    out.push(`    pl:chat('Shop: ' .. table.concat(s, ', '))`);
    out.push(`    return true`);
    out.push(`  end`);
    out.push(`  if string.sub(lc, 1, 5) == '!buy ' then`);
    out.push(`    local key = string.gsub(string.sub(lc, 6), '^%s+', '')`);
    out.push(`    local it = SHOP[key]`);
    out.push(`    if not it then pl:chat('Unknown !buy item.'); return true end`);
    out.push(`    if not pl:alive() then pl:chat('Must be alive to buy.'); return true end`);
    if (needsHelpers) {
      out.push(`    if it.buyZoneOnly and not studio_player_in_buy_zone(pl) then pl:chat('Move into a Buy Zone to purchase!'); return true end`);
    }
    out.push(`    local cash = pl.data.cash or 0`);
    out.push(`    if cash < it.cost then pl:chat('Need $' .. it.cost .. ' (have $' .. cash .. ')'); return true end`);
    out.push(`    pl.data.cash = cash - it.cost`);
    out.push(`    if it.kind == 'weapon' then pl:give_weapon(it.item, { slot=2 })`);
    out.push(`    elseif it.kind == 'grenade' then pl:give_grenades(it.item == 'frag' and it.amt or -1, it.item == 'plasma' and it.amt or -1)`);
    out.push(`    elseif it.kind == 'overshield' then pl:set_shields(2.0)`);
    out.push(`    elseif it.kind == 'camo' then pl:set_camo(1.0)`);
    out.push(`    elseif it.kind == 'health' then pl:set_health(1.0)`);
    out.push(`    elseif it.kind == 'ammo' then pl:set_ammo(99, 200) end`);
    out.push(`    pl:chat('Bought ' .. it.label .. ' ($' .. pl.data.cash .. ' left)')`);
    out.push(`    return true`);
    out.push(`  end`);
    out.push(`end)`);
  }

  // Triggers Evaluator (if any triggers exist, we need it available before Zones & Hooks)
  if (enabledTriggers.length > 0) {
    out.push(``);
    out.push(`-- Trigger Rules Evaluator`);
    out.push(`local function studio_eval_cond(cond, ctx)`);
    out.push(`  local c = string.lower(tostring(cond or 'always'))`);
    out.push(`  if c == '' or c == 'always' then return true end`);
    out.push(`  if c == 'killer_not_victim' then return ctx.killer ~= nil and ctx.killer ~= ctx.victim end`);
    out.push(`  if c == 'is_melee' then return ctx.melee == true end`);
    out.push(`  if string.sub(c, 1, 11) == 'streak_gte:' then`);
    out.push(`    local n = tonumber(string.sub(c, 12)) or 1`);
    out.push(`    local k = ctx.killer or ctx.player`);
    out.push(`    return k ~= nil and (k.data.streak or 0) >= n`);
    out.push(`  end`);
    out.push(`  if c == 'team:red' then return ctx.player ~= nil and ctx.player:team() == 0 end`);
    out.push(`  if c == 'team:blue' then return ctx.player ~= nil and ctx.player:team() == 1 end`);
    out.push(`  if string.sub(c, 1, 9) == 'cash_gte:' then`);
    out.push(`    local n = tonumber(string.sub(c, 10)) or 0`);
    out.push(`    return ctx.player ~= nil and (ctx.player.data.cash or 0) >= n`);
    out.push(`  end`);
    out.push(`  if string.sub(c, 1, 12) == 'victim_role:' then return ctx.victim ~= nil and ctx.victim.data.role_id == string.sub(cond, 13) end`);
    out.push(`  if string.sub(c, 1, 12) == 'killer_role:' then return ctx.killer ~= nil and ctx.killer.data.role_id == string.sub(cond, 13) end`);
    out.push(`  if string.sub(c, 1, 12) == 'player_role:' then return ctx.player ~= nil and ctx.player.data.role_id == string.sub(cond, 13) end`);
    out.push(`  if string.sub(c, 1, 14) == 'role_count_eq:' then`);
    out.push(`    local rid, cnt_s = string.match(string.sub(cond, 15), '^([^:]+):(%d+)$')`);
    out.push(`    if rid and cnt_s then`);
    out.push(`      local n = 0; for _, p in ipairs(world.players()) do if p:alive() and p.data.role_id == rid then n = n + 1 end end`);
    out.push(`      return n == tonumber(cnt_s)`);
    out.push(`    end`);
    out.push(`    return false`);
    out.push(`  end`);
    out.push(`  if string.sub(c, 1, 5) == 'zone:' then return tostring(ctx.zone or '') == string.sub(cond, 6) end`);
    out.push(`  return true`);
    out.push(`end`);
  }

  // Smart Zones
  if (project.zones.length > 0) {
    out.push(``);
    out.push(`-- Smart Map Zones`);
    out.push(`studio.on('match_start', function()`);
    out.push(`  ZONES = {}`);
    out.push(`  HAS_BUY_ZONE = false`);
    out.push(`  local m = string.lower(map.name())`);
    for (const z of project.zones.slice(0, 16)) {
      out.push(`  if ${lstr(z.map)} == '*' or string.find(m, string.lower(${lstr(z.map)}), 1, true) then`);
      if (z.anchor === "coords") {
        out.push(`    local zx, zy, zz = ${z.x}, ${z.y}, ${z.z}`);
      } else {
        out.push(`    local zx, zy, zz = map.anchor(${lstr(z.anchor)})`);
      }
      if (z.effect === "buy_zone") {
        out.push(`    HAS_BUY_ZONE = true`);
      }
      out.push(
        `    table.insert(ZONES, { id=${lstr(z.id)}, name=${lstr(z.name)}, shape=${lstr(z.shape)}, x=zx, y=zy, z=zz, ` +
          `r=${Math.max(0.5, z.radius)}, effect=${lstr(z.effect)}, mag=${z.magnitude}, role=${lstr(z.roleId)}, tgt=${lstr(z.targetAnchor)} })`
      );
      out.push(`  end`);
    }
    out.push(`end)`);

    const enterTrs = enabledTriggers.filter((t) => t.event === "on_zone_enter");
    const exitTrs = enabledTriggers.filter((t) => t.event === "on_zone_exit");

    out.push(`timer.every(0.25, function()`);
    out.push(`  for _, pl in ipairs(world.players()) do`);
    out.push(`    if pl:alive() then`);
    out.push(`      pl.data._zones = pl.data._zones or {}`);
    out.push(`      local px, py, pz = pl:pos()`);
    out.push(`      for _, z in ipairs(ZONES) do`);
    out.push(`        local dx, dy, dz = px - z.x, py - z.y, pz - z.z`);
    out.push(`        local d = (z.shape == 'cylinder') and math.sqrt(dx*dx + dy*dy) or math.sqrt(dx*dx + dy*dy + dz*dz)`);
    out.push(`        local inside = (d <= z.r)`);
    out.push(`        local was_in = pl.data._zones[z.id] == true`);
    out.push(`        pl.data._zones[z.id] = inside`);
    if (enterTrs.length > 0) {
      out.push(`        if inside and not was_in then`);
      out.push(`          local ctx = { player=pl, zone=z.id }`);
      for (const t of enterTrs) {
        out.push(`          if studio_eval_cond(${lstr(t.condition)}, ctx) then ${emitTriggerActionLua(t)} end`);
      }
      out.push(`        end`);
    }
    if (exitTrs.length > 0) {
      out.push(`        if not inside and was_in then`);
      out.push(`          local ctx = { player=pl, zone=z.id }`);
      for (const t of exitTrs) {
        out.push(`          if studio_eval_cond(${lstr(t.condition)}, ctx) then ${emitTriggerActionLua(t)} end`);
      }
      out.push(`        end`);
    }
    out.push(`        if inside then`);
    out.push(`          if z.effect == 'heal' then pl:set_health(math.min(1.0, pl:health() + 0.05 * z.mag))`);
    out.push(`          elseif z.effect == 'damage' then local nh = pl:health() - 0.05 * z.mag; if nh <= 0 then pl:kill() else pl:set_health(nh) end`);
    out.push(`          elseif z.effect == 'impulse' or z.effect == 'launch_pad' then`);
    out.push(`            local vx, vy = pl:aim_dir(); pl:set_vel((vx or 0) * z.mag * 0.4, (vy or 0) * z.mag * 0.4, math.max(0.2, z.mag * 0.6))`);
    out.push(`          elseif z.effect == 'ammo_refill' then pl:set_ammo(-1, 200)`);
    out.push(`          elseif z.effect == 'safe_zone' then pl:set_shields(math.max(pl:shields(), 1.0))`);
    out.push(`          elseif z.effect == 'set_role' and z.role ~= '' and pl.data.role_id ~= z.role and type(apply_role) == 'function' then apply_role(pl, z.role, true)`);
    out.push(`          elseif z.effect == 'teleport' then local dst = studio_resolve_target(z.tgt); pl:set_pos(dst.x, dst.y, dst.z + 0.3); pl:play_sound('teleporter')`);
    out.push(`          elseif z.effect == 'extract_win' and (z.role == '' or pl.data.role_id == z.role) then match.end_round(pl:team(), z.name .. ' Reached') end`);
    out.push(`        end`);
    out.push(`      end`);
    out.push(`    end`);
    out.push(`  end`);
    out.push(`end)`);
  }

  // Event-based Visual Triggers
  if (enabledTriggers.length > 0) {
    const matchStartTrs = enabledTriggers.filter((t) => t.event === "on_match_start" || t.event === "on_round_start");
    const spawnTrs = enabledTriggers.filter((t) => t.event === "on_player_spawn");
    const killTrs = enabledTriggers.filter((t) => t.event === "on_player_kill" || t.event === "on_kill_streak");
    const deathTrs = enabledTriggers.filter((t) => t.event === "on_player_death");
    const chatTrs = enabledTriggers.filter((t) => t.event === "on_chat_command");
    const tickTrs = enabledTriggers.filter((t) => t.event === "on_tick");

    if (matchStartTrs.length > 0) {
      out.push(`studio.on('match_start', function()`);
      out.push(`  local ctx = {}`);
      for (const t of matchStartTrs) {
        out.push(`  if studio_eval_cond(${lstr(t.condition)}, ctx) then ${emitTriggerActionLua(t)} end`);
      }
      out.push(`end)`);
    }
    if (spawnTrs.length > 0) {
      out.push(`studio.on('player_spawn', function(pl)`);
      out.push(`  pl.data.streak = 0`);
      out.push(`  local ctx = { player=pl }`);
      for (const t of spawnTrs) {
        out.push(`  if studio_eval_cond(${lstr(t.condition)}, ctx) then ${emitTriggerActionLua(t)} end`);
      }
      out.push(`end)`);
    }
    if (killTrs.length > 0 || deathTrs.length > 0) {
      out.push(`studio.on('kill', function(killer, victim, melee)`);
      out.push(`  if victim then victim.data.streak = 0 end`);
      out.push(`  if killer and killer ~= victim then killer.data.streak = (killer.data.streak or 0) + 1 end`);
      for (const t of killTrs) {
        out.push(`  do local ctx = { player=killer, killer=killer, victim=victim, melee=melee }`);
        out.push(`  if studio_eval_cond(${lstr(t.condition)}, ctx) then ${emitTriggerActionLua(t)} end end`);
      }
      for (const t of deathTrs) {
        out.push(`  do local ctx = { player=victim, killer=killer, victim=victim, melee=melee }`);
        out.push(`  if studio_eval_cond(${lstr(t.condition)}, ctx) then ${emitTriggerActionLua(t)} end end`);
      }
      out.push(`end)`);
    }
    if (chatTrs.length > 0) {
      out.push(`studio.on('chat', function(pl, msg)`);
      out.push(`  local ctx = { player=pl, text=msg }`);
      for (const t of chatTrs) {
        out.push(`  if string.lower(msg) == string.lower(${lstr(t.condition)}) then ${emitTriggerActionLua(t)}; return true end`);
      }
      out.push(`end)`);
    }
    if (tickTrs.length > 0) {
      out.push(`timer.every(1.0, function()`);
      out.push(`  for _, pl in ipairs(world.players()) do`);
      out.push(`    local ctx = { player=pl }`);
      for (const t of tickTrs) {
        out.push(`    if studio_eval_cond(${lstr(t.condition)}, ctx) then ${emitTriggerActionLua(t)} end`);
      }
      out.push(`  end`);
      out.push(`end)`);
    }
  }

  // Enabled Mutator Bricks
  for (const cfg of project.mutators) {
    if (!cfg.enabled) continue;
    const def = MUTATOR_CATALOG.find((m) => m.id === cfg.id);
    if (def) {
      out.push(``);
      out.push(def.generateLua(cfg.params));
    }
  }

  return out.join("\n").trim() + "\n";
}

export function compileEffectiveLua(project: GametypeProject): string {
  if (project.script.mode === "custom" && project.script.customLua.trim().length > 0) {
    return project.script.customLua;
  }
  return generateVisualAndMutatorLua(project);
}
