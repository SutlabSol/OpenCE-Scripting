import type { PresetBuilderFn } from "./presetsExpanded";
import type { GametypeProject } from "./schema";

export function buildMassive128Presets(makePreset: PresetBuilderFn): GametypeProject[] {
  return [
    // 40. 128-Player Warzone
    makePreset(
      "warzone_128",
      "128 Warzone",
      "team_slayer",
      "64v64 large-scale warfare! Earn [E] Supply Drops on killstreaks and deploy [Q] Squad Rally Vehicles across huge lobbies.",
      ["massive", "128p", "warzone", "vehicles", "btb"],
      (p) => {
        p.universal.scoreToWin = 150;
        p.universal.respawnTime = 6;
        p.universal.friendIndicators = true;
        p.options.timeLimit = 20;
        p.universal.vehicleSet = "warthog";
      },
      `-- 128-Player Warzone (O(1) event-driven killstreaks & rally drops)
local CFG = {
  airstrike_streak = 5,
  rally_cooldown = 30,
  vehicle_tag = 'warthog',
}
studio.on('match_start', function()
  match.broadcast('128P WARZONE: [Q] Rally Vehicle | [E] 5-Streak Supply Drop!')
end)
studio.on('player_spawn', function(pl)
  pl.data.streak = 0
  pl:hud_text('[Q] Squad Vehicle (' .. CFG.rally_cooldown .. 's) | Streak ' .. CFG.airstrike_streak .. ' -> [E] Drop')
end)
studio.on('kill', function(k, v)
  if k and k ~= v then
    k.data.streak = (k.data.streak or 0) + 1
    local st = k.data.streak
    if st == CFG.airstrike_streak then
      k:hud_text('STREAK ' .. st .. '! Press [E] for Overshield + Rocket Drop!')
      k:play_sound('charge')
    end
  end
  if v then v.data.streak = 0 end
end)
studio.on('input_edge', function(pl, key)
  if not pl:alive() then return end
  local now = match.seconds()
  if key == 'flashlight' then
    if (pl.data.rally_cd or 0) > now then
      pl:hud_text(string.format('Rally ready in %.0fs', pl.data.rally_cd - now))
      return
    end
    pl.data.rally_cd = now + CFG.rally_cooldown
    local x, y, z = pl:pos()
    local v = world.spawn(CFG.vehicle_tag, x + 2.5, y, z + 0.5)
    if v then
      pl:play_sound('teleporter')
      pl:hud_text('SQUAD RALLY VEHICLE DEPLOYED!')
    end
  elseif key == 'action' and (pl.data.streak or 0) >= CFG.airstrike_streak then
    pl.data.streak = 0
    local x, y, z = pl:pos()
    pl:set_shields(2.5)
    world.spawn('rocket_launcher', x, y, z + 0.4)
    pl:play_sound('charge')
    pl:hud_text('WARZONE SUPPLY DROP CLAIMED!')
  end
end)`,
      {
        category: "Massive 128",
        playerCount: "32–128 Players",
        lobbyScale: "32-128",
        presetParamSpecs: [
          { key: "airstrike_streak", label: "Drop Streak Requirement", type: "number", min: 2, max: 10, step: 1, unit: " kills" },
          { key: "rally_cooldown", label: "Rally Vehicle Cooldown", type: "number", min: 10, max: 90, step: 5, unit: " sec" },
          {
            key: "vehicle_tag",
            label: "Rally Vehicle",
            type: "select",
            options: [
              { value: "warthog", label: "Warthog" },
              { value: "ghost", label: "Ghost" },
              { value: "banshee", label: "Banshee" },
            ],
          },
        ],
        presetParams: { airstrike_streak: 5, rally_cooldown: 30, vehicle_tag: "warthog" },
      }
    ),

    // 41. Mega Infection Outbreak
    makePreset(
      "mega_infection",
      "MegaInfect",
      "infection",
      "Up to 128-player Hive Outbreak! Multi-Alpha start, Hive Fury speed ramps as Survivors dwindle, and Last-Man Overshield.",
      ["massive", "128p", "infection", "zombies", "party"],
      (p) => {
        p.universal.scoreToWin = 4;
        p.universal.respawnTime = 3;
        p.options.timeLimit = 12;
      },
      `-- Mega Infection 128P (O(N) 0.5s hive phase monitor)
local CFG = {
  alpha_count = 4,
  infected_speed = 1.38,
  lms_shields = 3.0,
}
local lms_announced = false
local function count_infected(plist)
  local n = 0
  for _, p in ipairs(plist) do
    if p:team() == 1 then n = n + 1 end
  end
  return n
end
studio.on('match_start', function()
  lms_announced = false
  match.broadcast('MEGA INFECTION: Alphas emerge on first spawn — hold out or spread the hive!')
end)
studio.on('player_spawn', function(pl)
  local plist = world.players()
  local want_alphas = (#plist >= 2) and math.min(CFG.alpha_count, math.max(1, math.floor(#plist / 4))) or 0
  if want_alphas > 0 and count_infected(plist) < want_alphas and pl:team() ~= 1 then
    pl:set_team(1)
    match.broadcast(pl.name .. ' spawned as an ALPHA INFECTED!')
  end
  if pl:team() == 1 then
    pl:set_speed(CFG.infected_speed)
    pl:set_melee_mult(2.5)
    pl:strip_weapons()
    pl:give_weapon('oddball_skull', { slot=2 })
    pl:hud_text('HIVE INFECTED: Hunt down Survivors!')
  else
    pl:set_speed(1.0)
    pl:set_melee_mult(1.0)
    pl:hud_text('SURVIVOR: Hold the perimeter!')
  end
end)
timer.every(0.5, function()
  local plist = world.players()
  local humans, infected = 0, 0
  local last_human = nil
  for _, p in ipairs(plist) do
    if p:team() == 1 then infected = infected + 1
    else
      humans = humans + 1
      last_human = p
    end
  end
  if infected == 0 and humans >= 2 and plist[1] then
    plist[1]:set_team(1)
    plist[1]:kill()
    match.broadcast(plist[1].name .. ' selected as ALPHA INFECTED!')
    return
  end
  if not lms_announced and humans == 1 and infected >= 2 and last_human and last_human:alive() then
    lms_announced = true
    last_human:set_shields(CFG.lms_shields)
    last_human:play_sound('charge')
    world.navpoint(0, last_human, { icon = 1 })
    match.broadcast('LAST MAN STANDING: ' .. last_human.name .. '!')
  end
end)`,
      {
        category: "Massive 128",
        playerCount: "16–128 Players",
        lobbyScale: "32-128",
        presetParamSpecs: [
          { key: "alpha_count", label: "Starting Alphas", type: "number", min: 1, max: 16, step: 1 },
          { key: "infected_speed", label: "Infected Speed", type: "number", min: 1.0, max: 2.2, step: 0.05, unit: "x" },
          { key: "lms_shields", label: "Last Man Shield Boost", type: "number", min: 1.0, max: 5.0, step: 0.5, unit: "x" },
        ],
        presetParams: { alpha_count: 4, infected_speed: 1.38, lms_shields: 3.0 },
      }
    ),

    // 42. 128 Squid Trials
    makePreset(
      "squid_128",
      "128 Trials",
      "slayer",
      "128-contestant survival trials! Cycles Red-Light Freeze checks and Low-Gravity Floor-Is-Lava phases in staggered batches.",
      ["massive", "128p", "party", "squid", "minigame"],
      (p) => {
        p.universal.teams = false;
        p.universal.scoreToWin = 50;
        p.options.timeLimit = 10;
      },
      `-- 128 Squid Trial (Staggered modulo batching for 128 slots)
local CFG = {
  phase_seconds = 14,
  move_threshold = 0.45,
}
local trial_mode = 'GREEN'
local phase_end = 0
local stride = 0
studio.on('match_start', function()
  trial_mode = 'GREEN'
  phase_end = match.seconds() + CFG.phase_seconds
  match.broadcast('128 SQUID TRIALS: Watch HUD for RED LIGHT or LAVA warnings!')
end)
studio.on('player_spawn', function(pl)
  local x, y, z = pl:pos()
  pl.data.lx, pl.data.ly, pl.data.lz = x, y, z
  pl:hud_text('TRIAL STATE: ' .. trial_mode)
end)
timer.every(0.2, function()
  local now = match.seconds()
  stride = (stride + 1) % 4
  if now >= phase_end then
    if trial_mode == 'GREEN' then trial_mode = 'RED_LIGHT'
    elseif trial_mode == 'RED_LIGHT' then trial_mode = 'LOW_GRAV'
    else trial_mode = 'GREEN' end
    phase_end = now + CFG.phase_seconds
    world.set_gravity(trial_mode == 'LOW_GRAV' and 0.45 or 1.0)
    match.broadcast('TRIAL SHIFT -> ' .. trial_mode)
  end
  local plist = world.players()
  for _, p in ipairs(plist) do
    if (p.slot % 4) == stride and p:alive() then
      local x, y, z = p:pos()
      local lx = p.data.lx or x
      local ly = p.data.ly or y
      local lz = p.data.lz or z
      local d2 = (x-lx)*(x-lx) + (y-ly)*(y-ly) + (z-lz)*(z-lz)
      p.data.lx, p.data.ly, p.data.lz = x, y, z
      if trial_mode == 'RED_LIGHT' and d2 > (CFG.move_threshold * CFG.move_threshold) then
        p:screen_flash(1, 0, 0, 0.45, 0.3)
        p:kill()
      else
        p:hud_text('PHASE: ' .. trial_mode .. string.format(' (%.0fs)', math.max(0, phase_end - now)))
      end
    end
  end
end)`,
      {
        category: "Massive 128",
        playerCount: "16–128 Players",
        lobbyScale: "32-128",
        presetParamSpecs: [
          { key: "phase_seconds", label: "Phase Duration", type: "number", min: 6, max: 30, step: 2, unit: " sec" },
          { key: "move_threshold", label: "Freeze Tolerance", type: "number", min: 0.2, max: 1.5, step: 0.05, unit: "u" },
        ],
        presetParams: { phase_seconds: 14, move_threshold: 0.45 },
      }
    ),

    // 43. Massive 128 Conquest
    makePreset(
      "conquest_128",
      "Conquest128",
      "team_king",
      "64v64 Battlefield Conquest! Fight across multiple dynamically placed map sectors; majority control drains enemy tickets.",
      ["massive", "128p", "conquest", "objectives", "tactical"],
      (p) => {
        p.universal.scoreToWin = 400;
        p.universal.respawnTime = 6;
        p.options.timeLimit = 25;
      },
      `-- Massive 128 Conquest (O(N * S) capped to 4 sectors on 0.5s tick)
local CFG = {
  starting_tickets = 400,
  cap_radius = 10.0,
  supply_cooldown = 25,
}
local sectors = {}
local tickets = { [0] = 400, [1] = 400 }
local round_ending = false
local function reset_conquest()
  round_ending = false
  tickets[0] = CFG.starting_tickets
  tickets[1] = CFG.starting_tickets
  sectors = {}
  local cat = map.scenery_catalog()
  local prop_tag = (cat[1] and cat[1].tag) or 'scenery\\c_storage\\c_storage'
  local cx, cy, cz = map.anchor('map_center')
  local offsets = { {0,0}, {24,0}, {-24,0}, {0,24} }
  for i, o in ipairs(offsets) do
    local sx, sy, sz = (cx or 0) + o[1], (cy or 0) + o[2], cz or 0
    sectors[i] = { x = sx, y = sy, z = sz, owner = -1 }
    local fslot = world.spawn_prop(prop_tag, sx, sy, sz, 0, 0.85)
    if fslot then world.navpoint(i - 1, fslot, { icon = 1 }) end
  end
  match.broadcast('CONQUEST 128: Capture majority sectors to bleed enemy tickets! [Q] Medic Crate.')
end
studio.on('match_start', reset_conquest)
studio.on('input_edge', function(pl, key)
  if key ~= 'flashlight' or not pl:alive() then return end
  local now = match.seconds()
  if (pl.data.sup_cd or 0) > now then return end
  pl.data.sup_cd = now + CFG.supply_cooldown
  local x, y, z = pl:pos()
  world.spawn('health_pack', x, y, z + 0.3)
  pl:set_shields(1.0)
  pl:hud_text('AMMO & MEDIC CRATE DROPPED!')
end)
timer.every(0.5, function()
  if round_ending then return end
  local plist = world.players()
  local r2 = CFG.cap_radius * CFG.cap_radius
  local red_ctrl, blue_ctrl = 0, 0
  for _, sec in ipairs(sectors) do
    local c0, c1 = 0, 0
    for _, p in ipairs(plist) do
      if p:alive() then
        local px, py, _ = p:pos()
        if (px-sec.x)*(px-sec.x) + (py-sec.y)*(py-sec.y) <= r2 then
          if p:team() == 0 then c0 = c0 + 1 elseif p:team() == 1 then c1 = c1 + 1 end
        end
      end
    end
    if c0 > c1 and c0 > 0 then sec.owner = 0 elseif c1 > c0 and c1 > 0 then sec.owner = 1 end
    if sec.owner == 0 then red_ctrl = red_ctrl + 1 elseif sec.owner == 1 then blue_ctrl = blue_ctrl + 1 end
  end
  if red_ctrl > blue_ctrl then tickets[1] = math.max(0, tickets[1] - (red_ctrl - blue_ctrl))
  elseif blue_ctrl > red_ctrl then tickets[0] = math.max(0, tickets[0] - (blue_ctrl - red_ctrl)) end
  if tickets[0] <= 0 then
    round_ending = true
    match.end_round(1, 'Blue Wins Conquest')
    timer.after(2.0, reset_conquest)
  elseif tickets[1] <= 0 then
    round_ending = true
    match.end_round(0, 'Red Wins Conquest')
    timer.after(2.0, reset_conquest)
  end
end)`,
      {
        category: "Massive 128",
        playerCount: "32–128 Players",
        lobbyScale: "32-128",
        presetParamSpecs: [
          { key: "starting_tickets", label: "Team Tickets", type: "number", min: 150, max: 1000, step: 50 },
          { key: "cap_radius", label: "Sector Radius", type: "number", min: 5, max: 20, step: 1, unit: "u" },
          { key: "supply_cooldown", label: "Medic Crate Cooldown", type: "number", min: 10, max: 60, step: 5, unit: " sec" },
        ],
        presetParams: { starting_tickets: 400, cap_radius: 10.0, supply_cooldown: 25 },
      }
    ),

    // 44. 128P Raid Bosses
    makePreset(
      "raid_boss_128",
      "128P Raid",
      "team_slayer",
      "Colossal Raid Event! Up to 4 Giant Red Titans (scaled 2.0x with AoE Ground Slam [Q]) battle an army of up to 124 Spartans.",
      ["massive", "128p", "raid", "boss", "asymmetric"],
      (p) => {
        p.universal.scoreToWin = 100;
        p.universal.respawnTime = 4;
        p.options.timeLimit = 15;
      },
      `-- 128P Raid Boss (Few Titans vs Massive Spartan Army)
local CFG = {
  boss_scale = 1.9,
  boss_hp = 14.0,
  slam_cooldown = 12,
  max_titans = 4,
}
local function count_titans()
  local n = 0
  for _, p in ipairs(world.players()) do
    if p:team() == 0 then n = n + 1 end
  end
  return n
end
studio.on('match_start', function()
  match.broadcast('128P RAID: Bring down the Red Titans! Titans press [Q] for Ground Slam!')
end)
studio.on('player_spawn', function(pl)
  local plist = world.players()
  local want_titans = math.min(CFG.max_titans, math.max(1, math.floor(#plist / 4)))
  if pl:team() ~= 0 and count_titans() < want_titans then
    pl:set_team(0)
  elseif pl:team() == 0 and count_titans() > want_titans then
    pl:set_team(1)
  end
  if pl:team() == 0 then
    pl:set_scale(CFG.boss_scale)
    pl:set_max_vitality(CFG.boss_hp, CFG.boss_hp)
    pl:set_health(CFG.boss_hp); pl:set_shields(CFG.boss_hp)
    pl:set_melee_mult(5.0)
    pl:hud_text('RAID TITAN: [Q] Shockwave Slam | Smash the Spartan Swarm!')
  else
    pl:set_scale(1.0)
    pl:set_max_vitality(1.0, 1.0)
    pl:set_speed(1.15)
    pl:hud_text('RAID FORCE: Focus fire on the Red Titans!')
  end
end)
studio.on('input_edge', function(pl, key)
  if key ~= 'flashlight' or not pl:alive() or pl:team() ~= 0 then return end
  local now = match.seconds()
  if (pl.data.slam_cd or 0) > now then return end
  pl.data.slam_cd = now + CFG.slam_cooldown
  local x, y, z = pl:pos()
  world.aoe_damage(x, y, z, 11.0, 1.8, pl.slot)
  pl:play_sound('frag')
  pl:hud_text('TITAN GROUND SLAM!')
end)`,
      {
        category: "Massive 128",
        playerCount: "16–128 Players",
        lobbyScale: "32-128",
        presetParamSpecs: [
          { key: "boss_scale", label: "Titan Scale", type: "number", min: 1.3, max: 2.8, step: 0.1, unit: "x" },
          { key: "boss_hp", label: "Titan Vitality Mult", type: "number", min: 5, max: 30, step: 1, unit: "x" },
          { key: "slam_cooldown", label: "Slam Cooldown", type: "number", min: 5, max: 30, step: 1, unit: " sec" },
          { key: "max_titans", label: "Max Titans", type: "number", min: 1, max: 8, step: 1 },
        ],
        presetParams: { boss_scale: 1.9, boss_hp: 14.0, slam_cooldown: 12, max_titans: 4 },
      }
    ),

    // 45. Shrinking Ring Battle Royale 128
    makePreset(
      "safe_zones_128",
      "Ring BR 128",
      "slayer",
      "128-Player Shrinking Storm Battle Royale! Converge on the closing map-center beacon as the storm tightens every second.",
      ["massive", "128p", "battle_royale", "ring", "survival"],
      (p) => {
        p.universal.teams = false;
        p.universal.scoreToWin = 128;
        p.universal.lives = 1;
        p.universal.respawnTime = 5;
        p.options.timeLimit = 12;
      },
      `-- Shrinking Ring BR 128 (O(N) center-distance check only)
local CFG = {
  start_radius = 90.0,
  shrink_per_sec = 0.35,
  storm_dps = 0.16,
}
local ring_r = CFG.start_radius
local cx, cy, cz = 0, 0, 0
local round_ending = false
local function reset_ring_br()
  round_ending = false
  ring_r = CFG.start_radius
  local ax, ay, az = map.anchor('map_center')
  cx, cy, cz = ax or 0, ay or 0, az or 0
  local cat = map.scenery_catalog()
  local prop_tag = (cat[1] and cat[1].tag) or 'scenery\\c_storage\\c_storage'
  local beacon = world.spawn_prop(prop_tag, cx, cy, cz, 0, 1.0)
  if beacon then world.navpoint(0, beacon, { icon = 1 }) end
  match.broadcast('RING BR 128: Safe zone shrinking toward map center!')
end
studio.on('match_start', reset_ring_br)
timer.every(1.0, function()
  if round_ending then return end
  ring_r = math.max(8.0, ring_r - CFG.shrink_per_sec)
  local r2 = ring_r * ring_r
  local plist = world.players()
  local alive_cnt = 0
  local survivor = nil
  for _, p in ipairs(plist) do
    if p:alive() then
      alive_cnt = alive_cnt + 1
      survivor = p
      local px, py, _ = p:pos()
      local d2 = (px - cx)*(px - cx) + (py - cy)*(py - cy)
      if d2 > r2 then
        p:set_health(math.max(0.01, (p:health() or 1.0) - CFG.storm_dps))
        p:screen_flash(0.6, 0.1, 0.9, 0.25, 0.35)
        p:hud_text(string.format('IN STORM! Move to Center! Ring: %.0fu', ring_r))
      else
        p:hud_text(string.format('SAFE ZONE Radius: %.0fu', ring_r))
      end
    end
  end
  if #plist >= 2 and alive_cnt == 1 and survivor then
    round_ending = true
    survivor:add_score(100)
    match.end_round(-1, survivor.name .. ' WINS RING BR!')
    timer.after(2.5, reset_ring_br)
  end
end)`,
      {
        category: "Massive 128",
        playerCount: "16–128 Players",
        lobbyScale: "32-128",
        presetParamSpecs: [
          { key: "start_radius", label: "Initial Safe Radius", type: "number", min: 40, max: 160, step: 10, unit: "u" },
          { key: "shrink_per_sec", label: "Shrink Rate", type: "number", min: 0.1, max: 1.5, step: 0.05, unit: "u/s" },
          { key: "storm_dps", label: "Storm Damage / Sec", type: "number", min: 0.05, max: 0.5, step: 0.05 },
        ],
        presetParams: { start_radius: 90.0, shrink_per_sec: 0.35, storm_dps: 0.16 },
      }
    ),

    // 46. Armored Convoy 128
    makePreset(
      "convoy_128",
      "Convoy 128",
      "team_oddball",
      "64v64 Heavy Convoy Escort! Blue Team guards an oversized Juggernaut Escort VIP with a shield aura against Red Ambushers.",
      ["massive", "128p", "convoy", "vip", "escort"],
      (p) => {
        p.universal.scoreToWin = 180;
        p.universal.respawnTime = 5;
        p.options.timeLimit = 15;
        p.universal.vehicleSet = "warthog";
      },
      `-- Armored Convoy 128 (O(N) aura distance against single VIP)
local CFG = {
  aura_radius = 14.0,
  vip_shields = 3.0,
  vip_scale = 1.3,
}
local vip_slot = nil
local function pick_vip()
  for _, p in ipairs(world.players()) do
    if p:team() == 1 and p:alive() then vip_slot = p.slot; return end
  end
end
studio.on('match_start', function()
  pick_vip()
  match.broadcast('ARMORED CONVOY 128: Blue guards the VIP; Red ambushers take him down!')
end)
studio.on('player_spawn', function(pl)
  if pl.slot == vip_slot then
    pl:set_scale(CFG.vip_scale)
    pl:set_max_vitality(CFG.vip_shields, CFG.vip_shields)
    pl:set_shields(CFG.vip_shields)
    pl:hud_text('CONVOY VIP: Stay with your Blue Escort!')
  else
    pl:set_scale(1.0)
  end
end)
timer.every(0.5, function()
  local vip = vip_slot and world.player(vip_slot) or nil
  if not vip or not vip:alive() then pick_vip(); return end
  local vx, vy, vz = vip:pos()
  world.navpoint(0, vip, { team = 'blue', icon = 1 })
  local r2 = CFG.aura_radius * CFG.aura_radius
  for _, p in ipairs(world.players()) do
    if p:alive() and p:team() == 1 and p ~= vip then
      local px, py, pz = p:pos()
      if (px-vx)*(px-vx) + (py-vy)*(py-vy) + (pz-vz)*(pz-vz) <= r2 then
        p:set_shields(math.min(1.5, (p:shields() or 0) + 0.08))
      end
    end
  end
end)`,
      {
        category: "Massive 128",
        playerCount: "32–128 Players",
        lobbyScale: "32-128",
        presetParamSpecs: [
          { key: "aura_radius", label: "Escort Aura Radius", type: "number", min: 6, max: 25, step: 2, unit: "u" },
          { key: "vip_shields", label: "VIP Shield Mult", type: "number", min: 1.5, max: 5.0, step: 0.5, unit: "x" },
          { key: "vip_scale", label: "VIP Scale", type: "number", min: 1.0, max: 1.8, step: 0.1, unit: "x" },
        ],
        presetParams: { aura_radius: 14.0, vip_shields: 3.0, vip_scale: 1.3 },
      }
    ),

    // 47. Mega Hills 128
    makePreset(
      "mega_koth_128",
      "MegaHills",
      "team_king",
      "128-Player Triple-Hill Chaos! Fight over 3 simultaneous control hills across the map to avoid 128-player chokepoint congestion.",
      ["massive", "128p", "koth", "hills", "btb"],
      (p) => {
        p.universal.scoreToWin = 250;
        p.universal.respawnTime = 4;
        p.options.timeLimit = 15;
      },
      `-- Mega Hills 128 (Triple simultaneous hills, O(N * 3))
local CFG = {
  hill_radius = 9.0,
  streak_shield = true,
}
local hills = {}
studio.on('match_start', function()
  local cat = map.scenery_catalog()
  local prop_tag = (cat[1] and cat[1].tag) or 'scenery\\c_storage\\c_storage'
  local cx, cy, cz = map.anchor('map_center')
  local pts = { {0,0}, {22,12}, {-22,-12} }
  hills = {}
  for i, o in ipairs(pts) do
    local hx, hy, hz = (cx or 0) + o[1], (cy or 0) + o[2], cz or 0
    hills[i] = { x = hx, y = hy, z = hz }
    local fslot = world.spawn_prop(prop_tag, hx, hy, hz, 0, 0.8)
    if fslot then world.navpoint(i - 1, fslot, { icon = 1 }) end
  end
  match.broadcast('MEGA HILLS 128: Three simultaneous control hills active!')
end)
timer.every(0.5, function()
  local plist = world.players()
  local r2 = CFG.hill_radius * CFG.hill_radius
  for _, p in ipairs(plist) do
    if p:alive() then
      local px, py, _ = p:pos()
      local on_hill = false
      for _, h in ipairs(hills) do
        if (px-h.x)*(px-h.x) + (py-h.y)*(py-h.y) <= r2 then on_hill = true; break end
      end
      if on_hill then
        p:add_score(1)
        if CFG.streak_shield then
          p.data.hill_ticks = (p.data.hill_ticks or 0) + 1
          if p.data.hill_ticks >= 6 then
            p.data.hill_ticks = 0
            p:set_shields(2.0)
            p:hud_text('HILL OVERCHARGE!')
          end
        end
      end
    end
  end
end)`,
      {
        category: "Massive 128",
        playerCount: "32–128 Players",
        lobbyScale: "32-128",
        presetParamSpecs: [
          { key: "hill_radius", label: "Hill Control Radius", type: "number", min: 5, max: 18, step: 1, unit: "u" },
          { key: "streak_shield", label: "Hill Overcharge Shield", type: "boolean" },
        ],
        presetParams: { hill_radius: 9.0, streak_shield: true },
      }
    ),
  ];
}
