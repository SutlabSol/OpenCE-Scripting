import { MUTATOR_CATALOG } from "./mutators";
import type {
  AbilityBinding,
  GametypeProject,
  TriggerConditionChip,
  TriggerRule,
} from "./schema";

function lstr(v: string): string {
  return `'${v.replace(/\\/g, "\\\\").replace(/'/g, "\\'").replace(/\r?\n/g, " ")}'`;
}

function numOr(v: unknown, fb: number): number {
  const x = Number(v);
  return Number.isFinite(x) ? x : fb;
}

function hasCustomizedRoles(project: GametypeProject): boolean {
  if (project.roles.length > 1) return true;
  if (project.roleAssignment !== "single" || project.juggernautRole.trim() !== "") return true;
  const r = project.roles[0];
  if (!r) return false;
  return (
    Math.abs(r.speed - 1.0) > 0.001 ||
    Math.abs(r.maxShields - 1.0) > 0.001 ||
    Math.abs(r.health - 1.0) > 0.001 ||
    Math.abs(r.activeCamo - 0) > 0.001 ||
    Math.abs(r.damageMult - 1.0) > 0.001 ||
    Math.abs(r.meleeMult - 1.0) > 0.001 ||
    r.primaryWeapon !== "assault_rifle" ||
    r.secondaryWeapon !== "pistol" ||
    r.fragGrenades !== 2 ||
    r.plasmaGrenades !== 0 ||
    r.startingClip !== -1 ||
    r.startingReserve !== -1 ||
    r.headshotInstakill !== false ||
    r.targetNavpoint !== false ||
    r.allowVehicles !== true ||
    r.allowPickups !== true
  );
}

function hasAnyCheats(project: GametypeProject): boolean {
  const c = project.cheats;
  return (
    c.startingClip >= 0 ||
    c.startingReserve >= 0 ||
    c.infiniteAmmo ||
    c.bottomlessClip ||
    c.noFallDamage ||
    c.reflexiveDamage ||
    c.headshotInstakill
  );
}

function emitConditionChipLua(chip: TriggerConditionChip): string {
  const op = chip.op;
  const cmp = (lhs: string, rhsNum: number) => {
    if (op === "eq") return `(${lhs} == ${rhsNum})`;
    if (op === "neq") return `(${lhs} ~= ${rhsNum})`;
    if (op === "lte") return `(${lhs} <= ${rhsNum})`;
    return `(${lhs} >= ${rhsNum})`;
  };
  const strCmp = (lhs: string, val: string) => {
    const q = lstr(val);
    if (op === "neq") return `(string.lower(tostring(${lhs} or '')) ~= string.lower(${q}))`;
    if (op === "contains") return `(string.find(string.lower(tostring(${lhs} or '')), string.lower(${q}), 1, true) ~= nil)`;
    return `(string.lower(tostring(${lhs} or '')) == string.lower(${q}))`;
  };

  switch (chip.field) {
    case "streak":
      return cmp(`((ctx.killer and ctx.killer.data.streak) or (ctx.player and ctx.player.data.streak) or 0)`, numOr(chip.value, 3));
    case "cash":
      return cmp(`((ctx.player and ctx.player.data.cash) or 0)`, numOr(chip.value, 500));
    case "team": {
      const t = chip.value.toLowerCase() === "blue" ? 1 : chip.value.toLowerCase() === "red" ? 0 : numOr(chip.value, 0);
      return cmp(`(ctx.player and ctx.player:team() or -1)`, t);
    }
    case "health":
      return cmp(`(ctx.player and ctx.player:alive() and ctx.player:health() or 0)`, numOr(chip.value, 0.5));
    case "shields":
      return cmp(`(ctx.player and ctx.player:alive() and ctx.player:shields() or 0)`, numOr(chip.value, 0.5));
    case "is_melee":
      return chip.op === "neq" || chip.value === "false" ? `(ctx.melee ~= true)` : `(ctx.melee == true)`;
    case "is_headshot":
      return chip.op === "neq" || chip.value === "false" ? `(ctx.headshot ~= true)` : `(ctx.headshot == true)`;
    case "is_bot":
      return chip.op === "neq" || chip.value === "false"
        ? `(ctx.player ~= nil and not bots.is_bot(ctx.player.slot))`
        : `(ctx.player ~= nil and bots.is_bot(ctx.player.slot))`;
    case "player_role":
      return strCmp(`(ctx.player and ctx.player.data.role_id)`, chip.value);
    case "killer_role":
      return strCmp(`(ctx.killer and ctx.killer.data.role_id)`, chip.value);
    case "victim_role":
      return strCmp(`(ctx.victim and ctx.victim.data.role_id)`, chip.value);
    case "zone":
      return strCmp(`ctx.zone`, chip.value);
    case "key":
      return strCmp(`ctx.key`, chip.value);
    case "weapon":
      return strCmp(`ctx.weapon`, chip.value);
    default:
      return "true";
  }
}

function buildTriggerPredicate(tr: TriggerRule): string {
  const baseCond = `studio_eval_cond(${lstr(tr.condition)}, ctx)`;
  if (!tr.conditions || tr.conditions.length === 0) return baseCond;
  const chipExprs = tr.conditions.map(emitConditionChipLua).join(" and ");
  if (!tr.condition || tr.condition.toLowerCase() === "always") return `(${chipExprs})`;
  return `(${baseCond} and ${chipExprs})`;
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
  const floatArg = numOr(tr.intArg, 1);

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
    case "hud_text":
      return `do local msg=studio_format_tokens(${a2}, ctx); local t=${tgtExpr}; if t then t:hud_text(msg) else for _,p in ipairs(world.players()) do p:hud_text(msg) end end end`;
    case "screen_flash":
      return `do local t=${tgtExpr}; local sec=math.max(0.1, (${Math.abs(intArg) || 3})*0.1); local c=${a2}; local r,g,b=(c=='red' and 1 or 0.2),(c=='green' and 0.9 or 0.6),(c=='blue' and 1 or 0.2); if t then t:screen_flash(r,g,b,0.45,sec) else for _,p in ipairs(world.players()) do p:screen_flash(r,g,b,0.45,sec) end end end`;
    case "set_timer":
      return `match.set_timer(${Math.max(1, Math.abs(intArg) || 30)}, { warn = 5 })`;
    case "set_scale": {
      const sc = Math.max(0.35, Math.min(3.5, Number(tr.arg2) || (floatArg > 10 ? floatArg / 100 : floatArg) || 1.0));
      return `do local t=${tgtExpr}; if t and t:alive() then t:set_scale(${sc.toFixed(2)}) end end`;
    }
    case "set_speed": {
      const sp = Math.max(0.1, Math.min(3.0, Number(tr.arg2) || (floatArg > 10 ? floatArg / 100 : floatArg) || 1.25));
      return `do local t=${tgtExpr}; if t and t:alive() then t:set_speed(${sp.toFixed(2)}) end end`;
    }
    case "set_gravity": {
      const g = Math.max(0.1, Math.min(3.0, Number(tr.arg2) || (floatArg > 10 ? floatArg / 100 : floatArg) || 0.5));
      return `world.set_gravity(${g.toFixed(2)})`;
    }
    case "set_camera":
      return `do local t=${tgtExpr}; if t then t:set_camera(${(tr.arg2 || "").includes("first") ? "'first_person'" : "'third_person'"}) end end`;
    case "set_camo":
      return `do local t=${tgtExpr}; if t and t:alive() then t:set_camo(${intArg === 0 ? "0.0" : "1.0"}) end end`;
    case "add_vel": {
      const vz = Math.max(-1.0, Math.min(1.5, (intArg || 30) / 100));
      return `do local t=${tgtExpr}; if t and t:alive() then local dx,dy=t:aim_dir(); t:add_vel((dx or 0)*0.15, (dy or 0)*0.15, ${vz.toFixed(2)}) end end`;
    }
    case "aoe_damage": {
      const rad = Math.max(1, Math.min(30, Number(tr.arg2) || 5));
      const dmg = Math.max(0.1, Math.min(10, (Math.abs(intArg) || 60) / 100));
      return `do local t=${tgtExpr}; if t then local x,y,z=t:pos(); if x then world.aoe_damage(x,y,z,${rad.toFixed(1)},${dmg.toFixed(2)},t.slot) end end end`;
    }
    case "spawn_prop":
      return `do local t=${tgtExpr}; local cat=map.scenery_catalog(); local tag=(${a2} ~= '' and ${a2}) or (cat[1] and cat[1].tag); if tag and t then local x,y,z=t:pos(); local dx,dy=t:aim_dir(); world.spawn_prop(tag, x+(dx or 0)*2.5, y+(dy or 0)*2.5, z, 0, 1.0) end end`;
    case "set_model":
      return `do local t=${tgtExpr}; local cat=map.scenery_catalog(); local tag=(${a2} ~= '' and ${a2}) or (cat[1] and cat[1].tag); if tag and t and t:alive() then t:set_model(tag, { third_person=true, slope_align=true }) end end`;
    case "clear_model":
      return `do local t=${tgtExpr}; if t then t:clear_model(); t:set_camera('first_person') end end`;
    case "freeze":
      return `do local t=${tgtExpr}; if t then t:freeze(${intArg === 0 ? "false" : "true"}) end end`;
    case "storage_add": {
      const skey = (tr.arg2 || "points").replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 24) || "points";
      return `do local t=${tgtExpr}; local k=(t and (${lstr(skey + "_")} .. string.gsub(t.name,'[^%w_-]','_')) or ${lstr(skey)}); local cur=tonumber(storage.get(k) or '0') or 0; storage.set(k, tostring(cur + (${intArg || 1}))) end`;
    }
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

function emitAbilitiesLua(abilities: AbilityBinding[]): string[] {
  const active = abilities.filter((a) => a.enabled);
  if (active.length === 0) return [];

  const lines: string[] = [];
  lines.push(`-- Keybind Abilities Studio (${active.length} active bindings)`);
  const hasPortals = active.some((a) => a.effect === "portal_drop_a" || a.effect === "portal_drop_b");
  const hasSlam = active.some((a) => a.effect === "ground_slam_aoe");
  const hasDecoyCycle = active.some((a) => a.effect === "drop_forge_cover" || a.effect === "drop_decoy_prop");
  if (hasDecoyCycle) lines.push(`local _ab_props = {}`);

  lines.push(`studio.on('input_edge', function(pl, key)`);
  lines.push(`  if not pl:alive() then return end`);

  for (const ab of active) {
    lines.push(`  if key == ${lstr(ab.key)} then`);
    lines.push(`    local ok, rem = pl:cooldown(${lstr("ab_" + ab.id)}, ${Math.max(0.2, ab.cooldown)})`);
    lines.push(`    if not ok then pl:hud_text(string.format('%s: %.1fs', ${lstr(ab.name)}, rem)); return end`);
    if (ab.cashCost > 0) {
      lines.push(`    local cash = pl.data.cash or 0`);
      lines.push(`    if cash < ${ab.cashCost} then pl:chat(${lstr("Need $" + ab.cashCost + " for " + ab.name)}); return end`);
      lines.push(`    pl.data.cash = cash - ${ab.cashCost}`);
    }
    const pwr = Math.max(0.05, numOr(ab.power, 0.5));
    const rad = Math.max(1, numOr(ab.radius, 8));
    const hud = lstr(ab.hudText || ab.name);

    switch (ab.effect) {
      case "grapple_hook":
        lines.push(`    local ex,ey,ez = pl:eye_pos(); local dx,dy,dz = pl:aim_dir()`);
        lines.push(`    local hit = ex and dx and world.raycast(ex,ey,ez,dx,dy,dz,${Math.max(8, rad)},pl.slot)`);
        lines.push(`    if hit then local vx,vy,vz=hit.x-ex,hit.y-ey,hit.z-ez; local m=math.max(0.1,math.sqrt(vx*vx+vy*vy+vz*vz)); pl:set_vel(vx/m*${pwr}, vy/m*${pwr}, vz/m*${pwr}+0.14); pl:play_sound('teleporter'); pl:hud_text(${hud}) end`);
        break;
      case "blink_teleport":
        lines.push(`    local ex,ey,ez = pl:eye_pos(); local dx,dy,dz = pl:aim_dir()`);
        lines.push(`    if ex and dx then local hit = world.raycast(ex,ey,ez,dx,dy,dz,${rad},pl.slot); local d = hit and math.max(1, (hit.dist or ${rad}) - 1.0) or ${rad}; pl:set_pos(ex+dx*d, ey+dy*d, ez+dz*d+0.15); pl:play_sound('teleporter'); pl:screen_flash(0.3,0.8,1,0.25,0.15); pl:hud_text(${hud}) end`);
        break;
      case "nitro_dash":
        lines.push(`    local dx,dy = pl:aim_dir(); pl:add_vel((dx or 0)*${pwr}, (dy or 0)*${pwr}, 0.14); pl:play_sound('charge'); pl:hud_text(${hud})`);
        break;
      case "ground_slam_aoe":
        lines.push(`    pl.data._ab_slam = match.seconds() + 3.0; pl:set_vel(0, 0, -${Math.max(0.35, pwr)}); pl:hud_text(${hud})`);
        break;
      case "drop_forge_cover":
      case "drop_decoy_prop":
        lines.push(`    local cat = map.scenery_catalog(); if #cat > 0 then local ex,ey,ez=pl:eye_pos(); local dx,dy=pl:aim_dir(); if #_ab_props >= 20 then local old=table.remove(_ab_props,1); if old then world.delete_prop(old) end end; local s=world.spawn_prop(cat[1].tag, (ex or 0)+(dx or 0)*3.2, (ey or 0)+(dy or 0)*3.2, (ez or 0)-0.6, math.atan(dy or 0, dx or 1), 1.0); if s then table.insert(_ab_props,s); pl:play_sound('reload'); pl:hud_text(${hud}) end end`);
        break;
      case "heal_shield_pulse":
        lines.push(`    pl:set_health(math.min(1.5, pl:health() + ${pwr})); pl:set_shields(math.min(2.0, pl:shields() + ${pwr})); pl:play_sound('charge'); pl:screen_flash(0.2,1,0.5,0.3,0.2); pl:hud_text(${hud})`);
        break;
      case "cloak_burst":
        lines.push(`    pl:set_camo(1.0); pl:play_sound('teleporter'); pl:hud_text(${hud}); timer.after(${Math.max(2, rad)}, function() if pl:alive() then pl:set_camo(0.0) end end)`);
        break;
      case "toggle_third_person":
        lines.push(`    pl.data._ab_tp = not pl.data._ab_tp; pl:set_camera(pl.data._ab_tp and 'third_person' or 'first_person'); pl:hud_text(${hud})`);
        break;
      case "prop_copy_aim":
        lines.push(`    local ex,ey,ez=pl:eye_pos(); local dx,dy,dz=pl:aim_dir(); local hit = ex and dx and world.raycast(ex,ey,ez,dx,dy,dz,${rad},pl.slot); if hit and hit.tag and hit.tag ~= '' then pl:set_model(hit.tag, { third_person=true, slope_align=true }); pl:hud_text(${hud}) end`);
        break;
      case "prop_lock_toggle":
        lines.push(`    pl.data._ab_locked = not pl.data._ab_locked; pl:set_walk_locked(pl.data._ab_locked); pl:hud_text(pl.data._ab_locked and 'LOCKED' or 'UNLOCKED')`);
        break;
      case "swap_aim_target":
        lines.push(`    local px,py,pz=pl:pos(); local best, bd = nil, ${rad}; for _,o in ipairs(world.players()) do if o~=pl and o:alive() then local ox,oy,oz=o:pos(); local d=math.sqrt((px-ox)^2+(py-oy)^2+(pz-oz)^2); if d<bd then bd=d; best=o end end end; if best then local bx,by,bz=best:pos(); best:set_pos(px,py,pz+0.15); pl:set_pos(bx,by,bz+0.15); pl:play_sound('teleporter'); best:play_sound('teleporter'); pl:hud_text(${hud}) end`);
        break;
      case "portal_drop_a":
      case "portal_drop_b": {
        const slotKey = ab.effect === "portal_drop_a" ? "pa" : "pb";
        lines.push(`    local x,y,z=pl:pos(); if x then pl.data._${slotKey} = { x=x, y=y, z=z, cool=0 }; pl:play_sound('teleporter'); pl:hud_text(${hud}) end`);
        break;
      }
      case "active_reload_window":
        lines.push(`    pl:set_ammo(99, -1); pl:set_damage_mult(${Math.max(1.1, pwr + 1.0)}); pl:play_sound('charge'); pl:hud_text(${hud}); timer.after(5.0, function() if pl:alive() then pl:set_damage_mult(1.0) end end)`);
        break;
    }
    lines.push(`  end`);
  }
  lines.push(`end)`);

  if (hasSlam) {
    const slamAb = active.find((a) => a.effect === "ground_slam_aoe")!;
    lines.push(`studio.on('tick', function()`);
    lines.push(`  for _, pl in ipairs(world.players()) do`);
    lines.push(`    if pl:alive() and pl.data._ab_slam then`);
    lines.push(`      local _,_,vz = pl:vel()`);
    lines.push(`      if match.seconds() > pl.data._ab_slam then pl.data._ab_slam = nil`);
    lines.push(`      elseif vz and math.abs(vz) < 0.015 then pl.data._ab_slam = nil; local x,y,z=pl:pos(); world.aoe_damage(x,y,z,${Math.max(2, slamAb.radius)},${Math.max(0.2, slamAb.power)},pl.slot); pl:play_sound('charge') end`);
    lines.push(`    end`);
    lines.push(`  end`);
    lines.push(`end)`);
  }

  if (hasPortals) {
    lines.push(`timer.every(0.2, function()`);
    lines.push(`  local now = match.seconds()`);
    lines.push(`  local portals = {}`);
    lines.push(`  for _, owner in ipairs(world.players()) do`);
    lines.push(`    local pa, pb = owner.data._pa, owner.data._pb`);
    lines.push(`    if pa and pb then table.insert(portals, { pa = pa, pb = pb }) end`);
    lines.push(`  end`);
    lines.push(`  if #portals == 0 then return end`);
    lines.push(`  for _, p in ipairs(world.players()) do`);
    lines.push(`    if p:alive() and (p.data._p_cool or 0) < now then`);
    lines.push(`      local x,y,z = p:pos()`);
    lines.push(`      for _, pair in ipairs(portals) do`);
    lines.push(`        local pa, pb = pair.pa, pair.pb`);
    lines.push(`        if math.sqrt((x-pa.x)^2+(y-pa.y)^2+(z-pa.z)^2) < 1.8 then p.data._p_cool = now + 2.0; p:set_pos(pb.x, pb.y, pb.z+0.2); p:play_sound('teleporter'); break`);
    lines.push(`        elseif math.sqrt((x-pb.x)^2+(y-pb.y)^2+(z-pb.z)^2) < 1.8 then p.data._p_cool = now + 2.0; p:set_pos(pa.x, pa.y, pa.z+0.2); p:play_sound('teleporter'); break end`);
    lines.push(`      end`);
    lines.push(`    end`);
    lines.push(`  end`);
    lines.push(`end)`);
  }

  return lines;
}

/**
 * Generates clean, self-contained Lua 5.4 code implementing all visual tabs
 * (Cheats, Remaps, Forge Props, Roles, Shop, Smart Zones, Triggers, Abilities, and active Mutator Bricks).
 */
export function generateVisualAndMutatorLua(
  project: GametypeProject,
  opts?: { forHybrid?: boolean }
): string {
  const forHybrid = Boolean(opts?.forHybrid);
  const out: string[] = [];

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

  const enabledTriggers = project.triggers.filter((t) => t.enabled);
  const needsHelpers = project.zones.length > 0 || enabledTriggers.length > 0;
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
    out.push(`  s = string.gsub(s, '{key}', tostring(ctx.key or ''))`);
    out.push(`  s = string.gsub(s, '{weapon}', tostring(ctx.weapon or ''))`);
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

  // Roles & Loadouts (skipped in Hybrid mode unless user customized Roles so presets are never clobbered!)
  if (project.roles.length > 0 && (!forHybrid || hasCustomizedRoles(project))) {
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
      out.push(`studio.on('player_leave', function(pl)`);
      out.push(`  if pl and pl.slot == jug_slot then jug_slot = nil end`);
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
    out.push(`    local key = string.match(string.sub(lc, 6), '^%s*(.-)%s*$') or ''`);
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

  // Triggers Evaluator
  if (enabledTriggers.length > 0) {
    out.push(``);
    out.push(`-- Trigger Rules Evaluator`);
    out.push(`local function studio_eval_cond(cond, ctx)`);
    out.push(`  local c = string.lower(tostring(cond or 'always'))`);
    out.push(`  if c == '' or c == 'always' then return true end`);
    out.push(`  if c == 'killer_not_victim' then return ctx.killer ~= nil and ctx.killer ~= ctx.victim end`);
    out.push(`  if c == 'is_melee' then return ctx.melee == true end`);
    out.push(`  if c == 'is_headshot' then return ctx.headshot == true end`);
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
    out.push(`  if string.sub(c, 1, 4) == 'key:' then return tostring(ctx.key or '') == string.sub(c, 5) end`);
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
        out.push(`          if ${buildTriggerPredicate(t)} then ${emitTriggerActionLua(t)} end`);
      }
      out.push(`        end`);
    }
    if (exitTrs.length > 0) {
      out.push(`        if not inside and was_in then`);
      out.push(`          local ctx = { player=pl, zone=z.id }`);
      for (const t of exitTrs) {
        out.push(`          if ${buildTriggerPredicate(t)} then ${emitTriggerActionLua(t)} end`);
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
    const roundEndTrs = enabledTriggers.filter((t) => t.event === "on_round_end");
    const joinTrs = enabledTriggers.filter((t) => t.event === "on_player_join");
    const spawnTrs = enabledTriggers.filter((t) => t.event === "on_player_spawn");
    const killTrs = enabledTriggers.filter((t) => t.event === "on_player_kill" || t.event === "on_kill_streak");
    const deathTrs = enabledTriggers.filter((t) => t.event === "on_player_death");
    const fireTrs = enabledTriggers.filter((t) => t.event === "on_weapon_fire");
    const inputTrs = enabledTriggers.filter((t) => t.event === "on_input_edge");
    const dmgPreTrs = enabledTriggers.filter((t) => t.event === "on_damage_pre");
    const lethalTrs = enabledTriggers.filter((t) => t.event === "on_lethal_damage");
    const chatTrs = enabledTriggers.filter((t) => t.event === "on_chat_command");
    const tickTrs = enabledTriggers.filter((t) => t.event === "on_tick");

    if (matchStartTrs.length > 0) {
      out.push(`studio.on('match_start', function()`);
      out.push(`  local ctx = {}`);
      for (const t of matchStartTrs) {
        out.push(`  if ${buildTriggerPredicate(t)} then ${emitTriggerActionLua(t)} end`);
      }
      out.push(`end)`);
    }
    if (roundEndTrs.length > 0) {
      out.push(`studio.on('match_end', function()`);
      out.push(`  local ctx = {}`);
      for (const t of roundEndTrs) {
        out.push(`  if ${buildTriggerPredicate(t)} then ${emitTriggerActionLua(t)} end`);
      }
      out.push(`end)`);
    }
    if (joinTrs.length > 0) {
      out.push(`studio.on('player_join', function(pl)`);
      out.push(`  local ctx = { player=pl }`);
      for (const t of joinTrs) {
        out.push(`  if ${buildTriggerPredicate(t)} then ${emitTriggerActionLua(t)} end`);
      }
      out.push(`end)`);
    }
    if (spawnTrs.length > 0) {
      out.push(`studio.on('player_spawn', function(pl)`);
      out.push(`  pl.data.streak = 0`);
      out.push(`  local ctx = { player=pl }`);
      for (const t of spawnTrs) {
        out.push(`  if ${buildTriggerPredicate(t)} then ${emitTriggerActionLua(t)} end`);
      }
      out.push(`end)`);
    }
    if (killTrs.length > 0 || deathTrs.length > 0) {
      out.push(`studio.on('kill', function(killer, victim, melee)`);
      out.push(`  if victim then victim.data.streak = 0 end`);
      out.push(`  if killer and killer ~= victim then killer.data.streak = (killer.data.streak or 0) + 1 end`);
      for (const t of killTrs) {
        out.push(`  do local ctx = { player=killer, killer=killer, victim=victim, melee=melee }`);
        out.push(`  if ${buildTriggerPredicate(t)} then ${emitTriggerActionLua(t)} end end`);
      }
      for (const t of deathTrs) {
        out.push(`  do local ctx = { player=victim, killer=killer, victim=victim, melee=melee }`);
        out.push(`  if ${buildTriggerPredicate(t)} then ${emitTriggerActionLua(t)} end end`);
      }
      out.push(`end)`);
    }
    if (fireTrs.length > 0) {
      out.push(`studio.on('weapon_fire', function(pl, weapon)`);
      out.push(`  local ctx = { player=pl, weapon=weapon }`);
      for (const t of fireTrs) {
        out.push(`  if ${buildTriggerPredicate(t)} then ${emitTriggerActionLua(t)} end`);
      }
      out.push(`end)`);
    }
    if (inputTrs.length > 0) {
      out.push(`studio.on('input_edge', function(pl, key)`);
      out.push(`  local ctx = { player=pl, key=key }`);
      for (const t of inputTrs) {
        out.push(`  if ${buildTriggerPredicate(t)} then ${emitTriggerActionLua(t)} end`);
      }
      out.push(`end)`);
    }
    if (dmgPreTrs.length > 0) {
      out.push(`studio.on('damage_pre', function(ev)`);
      out.push(`  local ctx = { player=ev.victim, killer=ev.attacker, victim=ev.victim, headshot=ev.is_headshot }`);
      for (const t of dmgPreTrs) {
        out.push(`  if ${buildTriggerPredicate(t)} then ${emitTriggerActionLua(t)} end`);
      }
      out.push(`end)`);
    }
    if (lethalTrs.length > 0) {
      out.push(`studio.on('lethal_damage', function(ev)`);
      out.push(`  local ctx = { player=ev.victim, killer=ev.attacker, victim=ev.victim }`);
      for (const t of lethalTrs) {
        out.push(`  if ${buildTriggerPredicate(t)} then ${emitTriggerActionLua(t)} end`);
      }
      out.push(`end)`);
    }
    if (chatTrs.length > 0) {
      out.push(`studio.on('chat', function(pl, msg)`);
      out.push(`  local trimmed = string.match(msg or '', '^%s*(.-)%s*$') or ''`);
      out.push(`  local ctx = { player=pl, text=trimmed }`);
      for (const t of chatTrs) {
        const chipCheck =
          t.conditions && t.conditions.length > 0
            ? ` and (${t.conditions.map(emitConditionChipLua).join(" and ")})`
            : "";
        out.push(
          `  if string.lower(trimmed) == string.lower(${lstr(t.condition.trim())})${chipCheck} then ${emitTriggerActionLua(t)}; return true end`
        );
      }
      out.push(`end)`);
    }
    if (tickTrs.length > 0) {
      out.push(`timer.every(1.0, function()`);
      out.push(`  for _, pl in ipairs(world.players()) do`);
      out.push(`    local ctx = { player=pl }`);
      for (const t of tickTrs) {
        out.push(`    if ${buildTriggerPredicate(t)} then ${emitTriggerActionLua(t)} end`);
      }
      out.push(`  end`);
      out.push(`end)`);
    }
  }

  // Keybind Abilities
  if (project.abilities.some((a) => a.enabled)) {
    out.push(``);
    out.push(...emitAbilitiesLua(project.abilities));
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

  const body = out.join("\n").trim();
  if (!body) {
    return forHybrid
      ? ""
      : `-- OpenCE Lua 5.4 Gametype Script: ${project.meta.name} (${project.meta.id})\n`;
  }
  return `-- OpenCE Lua 5.4 Visual Stack: ${project.meta.name} (${project.meta.id})\n\n${body}\n`;
}

/**
 * Patches matching keys inside the top `local CFG = { ... }` block of a preset Lua script
 * so Visual Mode Knobs update constants without forcing users to edit code.
 */
export function injectPresetParamsIntoLua(
  lua: string,
  params: Record<string, number | boolean | string>
): string {
  const keys = Object.keys(params);
  if (keys.length === 0) return lua;

  const cfgRegex = /(local\s+CFG\s*=\s*\{[\s\S]*?\n\})/;
  const match = lua.match(cfgRegex);
  if (!match) return lua;

  let block = match[1];
  for (const k of keys) {
    const val = params[k];
    const lit =
      typeof val === "boolean"
        ? val
          ? "true"
          : "false"
        : typeof val === "number"
        ? String(Number.isFinite(val) ? val : 0)
        : lstr(String(val));
    const escapedKey = k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const lineRe = new RegExp(`^([ \\t]*${escapedKey}\\s*=\\s*)([^,\\n]+)(,?[ \\t]*(?:--.*)?)$`, "m");
    if (lineRe.test(block)) {
      block = block.replace(lineRe, `$1${lit}$3`);
    }
  }
  return lua.replace(match[1], block);
}

export function compileEffectiveLua(project: GametypeProject): string {
  const custom = injectPresetParamsIntoLua(project.script.customLua || "", project.presetParams || {});
  if (project.script.mode === "custom" && custom.trim().length > 0) {
    return custom;
  }
  if (project.script.mode === "hybrid" && custom.trim().length > 0) {
    const visualLayer = generateVisualAndMutatorLua(project, { forHybrid: true });
    if (!visualLayer.trim()) return custom.trimEnd() + "\n";
    return `${custom.trimEnd()}\n\n-- ===== HYBRID VISUAL STACK (Cheats / Forge / Abilities / Mutators) =====\n${visualLayer}`;
  }
  // Ensure even standalone generated mode has a non-empty comment header if cheats/layers are empty
  const generated = generateVisualAndMutatorLua(project, { forHybrid: false });
  return generated.trim()
    ? generated
    : `-- OpenCE Lua 5.4 Gametype Script: ${project.meta.name} (${project.meta.id})\n`;
}

export function hasAnyVisualCustomizationsForHybrid(project: GametypeProject): boolean {
  return (
    hasAnyCheats(project) ||
    project.remaps.length > 0 ||
    project.forgeProps.length > 0 ||
    project.zones.length > 0 ||
    project.shop.length > 0 ||
    project.triggers.some((t) => t.enabled) ||
    project.abilities.some((a) => a.enabled) ||
    project.mutators.some((m) => m.enabled) ||
    hasCustomizedRoles(project)
  );
}
