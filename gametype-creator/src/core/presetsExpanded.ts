import type { BaseGametype, GametypeProject, LobbyScale, PresetCategory, PresetParamSpec } from "./schema";

export type PresetBuilderFn = (
  id: string,
  name: string,
  base: BaseGametype,
  description: string,
  tags: string[],
  customize: (p: GametypeProject) => void,
  lua: string,
  extras?: {
    category?: PresetCategory;
    playerCount?: string;
    lobbyScale?: LobbyScale;
    presetParamSpecs?: PresetParamSpec[];
    presetParams?: Record<string, number | boolean | string>;
  }
) => GametypeProject;

export function buildExpandedPresets(makePreset: PresetBuilderFn): GametypeProject[] {
  return [
    // 20. Red Light, Green Light
    makePreset(
      "red_light_green",
      "Red Light",
      "slayer",
      "Race from Red Base to Blue Base! Moving faster than a creep during RED LIGHT triggers an instant elimination shock!",
      ["party", "minigame", "squid", "red_light"],
      (p) => {
        p.universal.teams = false;
        p.universal.scoreToWin = 5;
        p.universal.respawnTime = 2;
        p.universal.radar = false;
        p.options.noMapWeapons = true;
      },
      `-- Red Light, Green Light (Race Red Base -> Blue Base)
local CFG = {
  min_phase_sec = 3.0,
  max_phase_sec = 7.0,
  move_threshold = 0.035,
  win_radius = 4.5,
}
local state = 'green'
local next_flip = 5.0
local round_ending = false

local function start_race()
  round_ending = false
  state = 'green'
  next_flip = match.seconds() + 5.0
  local rx, ry, rz = map.anchor('red_base')
  for _, pl in ipairs(world.players()) do
    if pl:alive() and rx then pl:set_pos(rx + math.random(-2, 2), ry + math.random(-2, 2), rz + 0.3) end
    pl:hud_text('GREEN LIGHT! Sprint toward Blue Base!')
  end
  local bx, by, bz = map.anchor('blue_base')
  world.clear_props()
  local cat = map.scenery_catalog()
  local f = world.spawn_prop((cat[1] and cat[1].tag) or 'crate', bx, by, bz, 0, 1.3)
  if f then world.navpoint(0, f, { team='all', icon=0 }) end
  match.broadcast('RED LIGHT GREEN LIGHT: Reach the Navpoint Flag without moving on RED!')
end

studio.on('match_start', start_race)
studio.on('player_spawn', function(pl)
  local rx, ry, rz = map.anchor('red_base')
  if rx then pl:set_pos(rx + math.random(-2, 2), ry + math.random(-2, 2), rz + 0.3) end
  pl:strip_weapons()
end)

timer.every(0.15, function()
  if round_ending then return end
  local now = match.seconds()
  local plist = world.players()
  if now >= next_flip then
    state = (state == 'green') and 'red' or 'green'
    next_flip = now + CFG.min_phase_sec + math.random() * math.max(0.5, CFG.max_phase_sec - CFG.min_phase_sec)
    match.broadcast(state == 'red' and '>>> RED LIGHT! FREEZE! <<<' or '>>> GREEN LIGHT! RUN! <<<')
    for _, pl in ipairs(plist) do
      if state == 'red' then
        pl:play_sound('beep'); pl:screen_flash(1, 0.1, 0.1, 0.38, 0.4)
        pl:hud_text('RED LIGHT — DO NOT MOVE!')
      else
        pl:play_sound('charge'); pl:screen_flash(0.1, 1, 0.25, 0.25, 0.3)
        pl:hud_text('GREEN LIGHT — GO GO GO!')
      end
    end
  end
  local bx, by, bz = map.anchor('blue_base')
  for _, pl in ipairs(plist) do
    if pl:alive() then
      local px, py, pz = pl:pos()
      if vec_dist(px, py, pz, bx, by, bz) <= CFG.win_radius then
        round_ending = true
        pl:add_score(1)
        match.broadcast(pl.name .. ' CROSSED THE FINISH LINE!')
        match.end_round(-1, pl.name .. ' Survived!')
        timer.after(2.0, start_race)
        return
      end
      if state == 'red' then
        local vx, vy, vz = pl:vel()
        local spd = math.sqrt((vx or 0)^2 + (vy or 0)^2 + (vz or 0)^2)
        if spd > CFG.move_threshold then
          pl:screen_flash(1, 0, 0, 0.75, 0.5)
          pl:play_sound('shield')
          pl:kill()
          match.broadcast(pl.name .. ' moved on RED LIGHT!')
        end
      end
    end
  end
end)`,
      {
        category: "Party",
        playerCount: "2–128 Players",
        presetParamSpecs: [
          { key: "min_phase_sec", label: "Min Phase Seconds", type: "number", min: 1.5, max: 8, step: 0.5, unit: "sec" },
          { key: "max_phase_sec", label: "Max Phase Seconds", type: "number", min: 3, max: 14, step: 0.5, unit: "sec" },
          { key: "move_threshold", label: "Motion Sensitivity", type: "number", min: 0.015, max: 0.12, step: 0.005 },
          { key: "win_radius", label: "Finish Radius", type: "number", min: 2, max: 10, step: 0.5, unit: "u" },
        ],
        presetParams: { min_phase_sec: 3.0, max_phase_sec: 7.0, move_threshold: 0.035, win_radius: 4.5 },
      }
    ),

    // 21. The Floor Is Lava
    makePreset(
      "floor_is_lava",
      "Floor Lava",
      "slayer",
      "Rising molten Z-plane floods the arena! Climb elevated geometry & synced Forge stepping crates while pressing [Q] to Grapple!",
      ["party", "lava", "parkour", "forge"],
      (p) => {
        p.universal.teams = false;
        p.universal.scoreToWin = 15;
        p.cheats.noFallDamage = true;
      },
      `-- The Floor Is Lava (Rising Hazard Plane + [Q] Grapple + Stepping Stones)
local CFG = {
  lava_dps = 0.28,
  rise_per_sec = 0.035,
  grapple_cooldown = 3.0,
  spawn_stones = true,
}
local lava_z = nil

local function init_lava()
  local cx, cy, cz = map.anchor('map_center')
  lava_z = (cz or 0) - 0.6
  if CFG.spawn_stones then
    local cat = map.scenery_catalog()
    if #cat > 0 then
      for i = 1, 8 do
        local ang = (i / 8) * math.pi * 2
        local dist = 5.5 + (i % 2) * 3.5
        world.spawn_prop(cat[1].tag, cx + math.cos(ang)*dist, cy + math.sin(ang)*dist, (cz or 0) + 0.6 + (i % 3)*0.6, ang, 1.1)
      end
    end
  end
  match.broadcast('FLOOR IS LAVA! Climb high! [Q] Grapple Hook enabled!')
end

studio.set_cheat('no_fall_damage', true)
studio.on('match_start', init_lava)
studio.on('player_spawn', function(pl) pl:hud_text('[Q] Grapple Hook | Stay above the rising Lava!') end)
studio.on('input_edge', function(pl, key)
  if key ~= 'flashlight' or not pl:alive() then return end
  local ex, ey, ez = pl:eye_pos()
  local dx, dy, dz = pl:aim_dir()
  local hit = ex and dx and world.raycast(ex, ey, ez, dx, dy, dz, 26.0, pl.slot)
  if hit and pl:cooldown('lava_grap', CFG.grapple_cooldown) then
    local vx, vy, vz = hit.x - ex, hit.y - ey, hit.z - ez
    local m = math.max(0.1, math.sqrt(vx*vx + vy*vy + vz*vz))
    pl:set_vel(vx/m*0.48, vy/m*0.48, vz/m*0.48 + 0.16)
    pl:play_sound('teleporter')
  end
end)
timer.every(1.0, function()
  if not lava_z then init_lava() end
  lava_z = lava_z + CFG.rise_per_sec
  for _, pl in ipairs(world.players()) do
    if pl:alive() then
      local _, _, pz = pl:pos()
      if pz < lava_z then
        local sh = pl:shields()
        if sh > 0 then pl:set_shields(math.max(0, sh - CFG.lava_dps))
        else
          local hp = pl:health() - CFG.lava_dps
          if hp <= 0 then pl:kill() else pl:set_health(hp) end
        end
        pl:screen_flash(1.0, 0.25, 0.05, 0.45, 0.35)
        pl:hud_text(string.format('IN LAVA (Z %.1f)! Climb +%.1fu!', lava_z, lava_z - pz))
      else
        pl:hud_text(string.format('Safe Height (+%.1fu above lava)', pz - lava_z))
      end
    end
  end
end)`,
      {
        category: "Party",
        playerCount: "2–128 Players",
        presetParamSpecs: [
          { key: "lava_dps", label: "Lava Burn / Sec", type: "number", min: 0.1, max: 1.5, step: 0.05 },
          { key: "rise_per_sec", label: "Lava Rise Rate", type: "number", min: 0, max: 0.2, step: 0.005, unit: "u/s" },
          { key: "grapple_cooldown", label: "Grapple Cooldown", type: "number", min: 0.5, max: 10, step: 0.5, unit: "sec" },
          { key: "spawn_stones", label: "Spawn Stepping Props", type: "boolean" },
        ],
        presetParams: { lava_dps: 0.28, rise_per_sec: 0.035, grapple_cooldown: 3.0, spawn_stones: true },
      }
    ),

    // 22. Weeping Angels
    makePreset(
      "weeping_angels",
      "Weep Angels",
      "team_slayer",
      "Red Stone Angels move blazingly fast and 1-hit melee — UNLESS any Blue Survivor is looking at them, which freezes them solid!",
      ["party", "horror", "los", "weeping_angels"],
      (p) => {
        p.universal.scoreToWin = 25;
        p.universal.radar = false;
        p.options.timeLimit = 12;
      },
      `-- Weeping Angels (Don't Blink!)
local CFG = {
  angel_speed = 2.15,
  melee_mult = 5.0,
  fov_cosine = 0.72,
  angel_camo = 0.0,
}
local angel_tag = nil
studio.on('match_start', function()
  local cat = map.scenery_catalog()
  angel_tag = (cat[1] and cat[1].tag) or ''
  match.broadcast('WEEPING ANGELS: Keep eyes on Red Team or they teleport-rush you!')
end)
studio.on('player_spawn', function(pl)
  if pl:team() == 0 then
    pl:set_speed(CFG.angel_speed)
    pl:set_melee_mult(CFG.melee_mult)
    pl:set_max_vitality(2.0, 2.0)
    pl:set_camo(CFG.angel_camo)
    pl:strip_weapons()
    pl:give_weapon('oddball_skull', { slot=2 })
    if angel_tag and angel_tag ~= '' then pl:set_model(angel_tag, { third_person=true, slope_align=true }) end
    pl:hud_text('ANGEL: Freeze when watched! Sprint & 1-hit melee unseen!')
  else
    pl:clear_model(); pl:set_camera('first_person')
    pl:set_speed(1.0); pl:set_max_vitality(1.0, 1.0)
    pl:hud_text('SURVIVOR: Watch the Angels to freeze them!')
  end
end)
local wa_stride = 0
timer.every(0.15, function()
  wa_stride = (wa_stride + 1) % 2
  local list = world.players()
  local angels, survivors = {}, {}
  for _, p in ipairs(list) do
    if p:alive() then
      if p:team() == 0 then angels[#angels + 1] = p
      elseif p:team() == 1 then
        local ex, ey, ez = p:eye_pos()
        local dx, dy, dz = p:aim_dir()
        if ex and dx then
          survivors[#survivors + 1] = { p = p, ex = ex, ey = ey, ez = ez, dx = dx, dy = dy, dz = dz }
        end
      end
    end
  end
  local check_all = #angels <= 16
  for _, ang in ipairs(angels) do
    if check_all or (ang.slot % 2) == wa_stride then
      local ax, ay, az = ang:pos()
      local watched = false
      for _, s in ipairs(survivors) do
        local vx, vy, vz = ax - s.ex, ay - s.ey, (az + 0.5) - s.ez
        local d2 = vx*vx + vy*vy + vz*vz
        if d2 > 0.01 and d2 <= 2500 then
          local dist = math.sqrt(d2)
          local dot = (vx*s.dx + vy*s.dy + vz*s.dz) / dist
          if dot >= CFG.fov_cosine then
            local hit = world.raycast(s.ex, s.ey, s.ez, vx/dist, vy/dist, vz/dist, dist - 0.6, s.p.slot)
            if not hit or (hit.dist or dist) >= (dist - 1.2) then watched = true; break end
          end
        end
      end
      ang:freeze(watched)
      ang:set_walk_locked(watched)
      if watched then ang:hud_text('WATCHED — FROZEN!') else ang:hud_text('UNSEEN — STRIKE!') end
    end
  end
end)`,
      {
        category: "Party",
        playerCount: "2–128 Players",
        presetParamSpecs: [
          { key: "angel_speed", label: "Angel Rush Speed", type: "number", min: 1.2, max: 3.0, step: 0.1, unit: "x" },
          { key: "melee_mult", label: "Angel Melee Mult", type: "number", min: 1.5, max: 6.0, step: 0.5, unit: "x" },
          { key: "fov_cosine", label: "Observer FOV Strictness", type: "number", min: 0.4, max: 0.95, step: 0.05 },
          { key: "angel_camo", label: "Angel Camo", type: "number", min: 0, max: 1, step: 0.1 },
        ],
        presetParams: { angel_speed: 2.15, melee_mult: 5.0, fov_cosine: 0.72, angel_camo: 0.0 },
      }
    ),

    // 23. Agar.io / Snowball Titans
    makePreset(
      "snowball_scale",
      "Agar Titans",
      "slayer",
      "Every kill grows your size, vitality, and damage up to a towering Titan! Dying resets you to an agile 0.55x speedster.",
      ["party", "scale", "agar", "ffa"],
      (p) => {
        p.universal.teams = false;
        p.universal.scoreToWin = 30;
        p.engine.slayer.killInOrder = true;
      },
      `-- Agar.io / Snowball Titans (Msg 108 Live Scaling)
local CFG = {
  start_scale = 0.55,
  growth_per_kill = 0.25,
  max_scale = 3.2,
  bounty_at_scale = 1.8,
}
local function sync_size(pl)
  local sc = math.min(CFG.max_scale, CFG.start_scale + (pl.data.stacks or 0) * CFG.growth_per_kill)
  pl:set_scale(sc)
  pl:set_max_vitality(sc, sc)
  pl:set_damage_mult(1.0 + math.max(0, sc - 1.0) * 0.45)
  pl:set_speed(math.max(0.72, 1.25 - math.max(0, sc - 1.0) * 0.14))
  pl:set_nav_target(sc >= CFG.bounty_at_scale)
  pl:hud_text(string.format('MASS: %.2fx (Kills: %d)', sc, pl.data.stacks or 0))
end
studio.on('player_spawn', function(pl)
  pl.data.stacks = 0
  sync_size(pl)
end)
studio.on('kill', function(k, v)
  if k and k ~= v and k:alive() then
    k.data.stacks = (k.data.stacks or 0) + 1
    sync_size(k)
    k:play_sound('charge')
  end
end)`,
      {
        category: "Party",
        playerCount: "2–128 Players",
        presetParamSpecs: [
          { key: "start_scale", label: "Spawn Scale", type: "number", min: 0.4, max: 1.2, step: 0.05, unit: "x" },
          { key: "growth_per_kill", label: "Scale + / Kill", type: "number", min: 0.05, max: 0.6, step: 0.05 },
          { key: "max_scale", label: "Max Titan Scale", type: "number", min: 1.5, max: 3.5, step: 0.1, unit: "x" },
          { key: "bounty_at_scale", label: "Navpoint Bounty Scale", type: "number", min: 1.2, max: 3.0, step: 0.1 },
        ],
        presetParams: { start_scale: 0.55, growth_per_kill: 0.25, max_scale: 3.2, bounty_at_scale: 1.8 },
      }
    ),

    // 24. Sumo Bumper Hogs
    makePreset(
      "sumo_hogs",
      "Sumo Hogs",
      "slayer",
      "Everyone spawns seated in Warthogs inside a shrinking arena ring! Use [Q] Nitro Ram to knock rivals outside the circle.",
      ["party", "vehicles", "warthog", "sumo"],
      (p) => {
        p.universal.teams = false;
        p.universal.scoreToWin = 15;
        p.universal.vehicleSet = "warthog";
        p.options.noMapWeapons = true;
      },
      `-- Sumo Bumper Hogs (Shrinking Ring + [Q] Nitro Ram)
local CFG = {
  vehicle_tag = 'warthog',
  start_radius = 48,
  min_radius = 10,
  shrink_rate = 0.22,
  nitro_impulse = 0.55,
}
studio.on('match_start', function()
  local cx, cy, cz = map.anchor('map_center')
  local cat = map.scenery_catalog()
  if #cat > 0 then
    for i = 1, 8 do
      local a = (i / 8) * math.pi * 2
      world.spawn_prop(cat[1].tag, cx + math.cos(a)*CFG.min_radius, cy + math.sin(a)*CFG.min_radius, cz, a, 0.9)
    end
  end
  match.broadcast('SUMO HOGS! Stay inside the shrinking ring & ram enemies out! [Q] Nitro')
end)
studio.on('player_spawn', function(pl)
  pl:strip_weapons()
  local cx, cy, cz = map.anchor('map_center')
  local ang = math.random() * math.pi * 2
  local x, y, z = cx + math.cos(ang)*7, cy + math.sin(ang)*7, cz + 0.5
  pl:set_pos(x, y, z)
  local veh = world.spawn(CFG.vehicle_tag, x, y, z + 0.4)
  if veh then timer.after(0.1, function() if pl:alive() then pl:enter_vehicle(veh, 0) end end) end
  pl:hud_text('SUMO HOGS | [Q] Nitro Ram | Stay inside the ring!')
end)
studio.on('input_edge', function(pl, key)
  if key == 'flashlight' and pl:alive() and pl:cooldown('sumo_nitro', 4.0) then
    local dx, dy = pl:aim_dir()
    pl:add_vel((dx or 0) * CFG.nitro_impulse, (dy or 0) * CFG.nitro_impulse, 0.06)
    pl:play_sound('charge')
  end
end)
timer.every(1.0, function()
  local cx, cy = map.anchor('map_center')
  local r = math.max(CFG.min_radius, CFG.start_radius - match.seconds() * CFG.shrink_rate)
  for _, pl in ipairs(world.players()) do
    if pl:alive() then
      local px, py = pl:pos()
      local d = math.sqrt((px - cx)^2 + (py - cy)^2)
      if d > r then
        pl:screen_flash(1, 0.2, 0.2, 0.55, 0.4)
        pl:kill()
        match.broadcast(pl.name .. ' was knocked out of the Sumo Ring!')
      else
        pl:hud_text(string.format('Ring Radius %.0fu | Margin %.0fu | [Q] Nitro', r, r - d))
      end
    end
  end
end)`,
      {
        category: "Party",
        playerCount: "2–128 Players",
        presetParamSpecs: [
          { key: "vehicle_tag", label: "Arena Vehicle", type: "select", options: [
            { value: "warthog", label: "M12 Warthog" },
            { value: "rocket_warthog", label: "Rocket Warthog" },
            { value: "ghost", label: "Ghost" },
            { value: "scorpion", label: "Scorpion Tank" },
          ] },
          { key: "start_radius", label: "Start Ring Radius", type: "number", min: 20, max: 120, step: 5, unit: "u" },
          { key: "min_radius", label: "Final Ring Radius", type: "number", min: 5, max: 30, step: 1, unit: "u" },
          { key: "nitro_impulse", label: "Nitro Ram Power", type: "number", min: 0.2, max: 1.2, step: 0.05 },
        ],
        presetParams: { vehicle_tag: "warthog", start_radius: 48, min_radius: 10, shrink_rate: 0.22, nitro_impulse: 0.55 },
      }
    ),

    // 25. Hot Swap / Body Snatchers
    makePreset(
      "body_swap",
      "Body Swap",
      "slayer",
      "Every kill (or [Zoom] Swap tag) swaps your position & weapon with your target, plus Musical Chairs shuffles every 25s!",
      ["party", "swap", "chaos", "ffa"],
      (p) => {
        p.universal.teams = false;
        p.universal.scoreToWin = 25;
      },
      `-- Hot Swap / Body Snatchers
local CFG = {
  shuffle_sec = 25,
  zoom_swap_cooldown = 8.0,
  swap_on_kill = true,
}
studio.on('player_spawn', function(pl) pl:hud_text('[Zoom] Body Swap | Global Shuffle every ' .. CFG.shuffle_sec .. 's!') end)
studio.on('kill', function(k, v)
  if not CFG.swap_on_kill or not k or not v or k == v or not k:alive() then return end
  local vx, vy, vz = v:pos()
  local vw = v:active_weapon()
  if vx then
    k:set_pos(vx, vy, vz + 0.15)
    k:play_sound('teleporter'); k:screen_flash(0.3, 0.85, 1.0, 0.35, 0.22)
    if vw and vw ~= '' then k:give_weapon(vw, { slot=2 }) end
  end
end)
studio.on('input_edge', function(pl, key)
  if key ~= 'zoom' or not pl:alive() then return end
  local ok, rem = pl:cooldown('bs_zoom', CFG.zoom_swap_cooldown)
  if not ok then pl:hud_text(string.format('Swap cooldown %.1fs', rem)); return end
  local list = world.players()
  local others = {}
  for _, o in ipairs(list) do if o ~= pl and o:alive() then table.insert(others, o) end end
  if #others == 0 then return end
  local tgt = others[math.random(1, #others)]
  local px, py, pz = pl:pos(); local tx, ty, tz = tgt:pos()
  if px and tx then
    pl:set_pos(tx, ty, tz + 0.15); tgt:set_pos(px, py, pz + 0.15)
    pl:play_sound('teleporter'); tgt:play_sound('teleporter')
    pl:chat('Swapped bodies with ' .. tgt.name .. '!')
  end
end)
timer.every(CFG.shuffle_sec, function()
  local alive, pts = {}, {}
  for _, p in ipairs(world.players()) do
    if p:alive() then local x, y, z = p:pos(); if x then table.insert(alive, p); table.insert(pts, { x=x, y=y, z=z }) end end
  end
  if #alive >= 2 then
    for i, p in ipairs(alive) do
      local nxt = pts[(i % #pts) + 1]
      p:set_pos(nxt.x, nxt.y, nxt.z + 0.15); p:play_sound('teleporter'); p:screen_flash(0.7, 0.4, 1, 0.3, 0.25)
    end
    match.broadcast('MUSICAL CHAIRS SHUFFLE!')
  end
end)`,
      {
        category: "Party",
        playerCount: "2–128 Players",
        presetParamSpecs: [
          { key: "shuffle_sec", label: "Global Shuffle Interval", type: "number", min: 10, max: 60, step: 5, unit: "sec" },
          { key: "zoom_swap_cooldown", label: "[Zoom] Swap Cooldown", type: "number", min: 3, max: 20, step: 1, unit: "sec" },
          { key: "swap_on_kill", label: "Steal Victim Position & Gun", type: "boolean" },
        ],
        presetParams: { shuffle_sec: 25, zoom_swap_cooldown: 8.0, swap_on_kill: true },
      }
    ),

    // 26. Shadow Ninja (Hide & Decoy)
    makePreset(
      "shadow_ninja",
      "ShadowNinja",
      "slayer",
      "Full Active Camo Ninjas with Snipers & deadly Melee! Firing breaks cloak & pings your location; press [Q] to drop a decoy + blink.",
      ["party", "stealth", "camo", "ninja"],
      (p) => {
        p.universal.teams = false;
        p.universal.scoreToWin = 25;
        p.universal.radar = false;
        p.options.noMapWeapons = true;
      },
      `-- Shadow Ninja (Camo + Decoy Blink)
local CFG = {
  reveal_sec = 3.0,
  blink_dist = 10.0,
  blink_cooldown = 4.0,
  ninja_speed = 1.28,
}
local nav_seq = 0
local decoys = {}
studio.on('player_spawn', function(pl)
  pl:strip_weapons()
  pl:give_weapon('sniper_rifle', { slot=2 })
  pl:give_weapon('oddball_skull', { slot=0 })
  pl:set_speed(CFG.ninja_speed)
  pl:set_melee_mult(3.5)
  pl:set_camo(1.0)
  pl:hud_text('SHADOW NINJA: Firing reveals you! [Q] Drop Decoy & Blink')
end)
studio.on('weapon_fire', function(pl)
  pl:set_camo(0.0)
  nav_seq = (nav_seq % 4) + 1
  local slot = nav_seq
  world.navpoint(slot, pl, { icon = 1 })
  timer.after(CFG.reveal_sec, function()
    world.clear_navpoint(slot)
    if pl:alive() then pl:set_camo(1.0) end
  end)
end)
studio.on('input_edge', function(pl, key)
  if key ~= 'flashlight' or not pl:alive() then return end
  if not pl:cooldown('ninja_blink', CFG.blink_cooldown) then return end
  local px, py, pz = pl:pos()
  local dx, dy, dz = pl:aim_dir()
  local cat = map.scenery_catalog()
  if #cat > 0 and px then
    if #decoys >= 12 then local old = table.remove(decoys, 1); if old then world.delete_prop(old) end end
    local ds = world.spawn_prop(cat[1].tag, px, py, pz, math.atan(dy or 0, dx or 1), 1.0)
    if ds then table.insert(decoys, ds) end
  end
  local hit = world.raycast(px, py, pz + 0.6, dx, dy, dz, CFG.blink_dist, pl.slot)
  local dist = hit and math.max(1.0, (hit.dist or CFG.blink_dist) - 1.0) or CFG.blink_dist
  pl:set_pos(px + dx*dist, py + dy*dist, pz + math.max(0.2, dz*dist))
  pl:play_sound('teleporter')
end)`,
      {
        category: "Party",
        playerCount: "2–128 Players",
        presetParamSpecs: [
          { key: "reveal_sec", label: "Firing Reveal Duration", type: "number", min: 1, max: 8, step: 0.5, unit: "sec" },
          { key: "blink_dist", label: "[Q] Blink Distance", type: "number", min: 4, max: 20, step: 1, unit: "u" },
          { key: "blink_cooldown", label: "Decoy Cooldown", type: "number", min: 1.5, max: 12, step: 0.5, unit: "sec" },
          { key: "ninja_speed", label: "Ninja Speed", type: "number", min: 1.0, max: 1.8, step: 0.05, unit: "x" },
        ],
        presetParams: { reveal_sec: 3.0, blink_dist: 10.0, blink_cooldown: 4.0, ninja_speed: 1.28 },
      }
    ),

    // 27. Portal / Blink Arena
    makePreset(
      "blink_arena",
      "PortalArena",
      "slayer",
      "Create personal 2-way Teleporter Portals anywhere on stock maps: [Q] sets Portal A, [E] sets Portal B — walk into either to warp!",
      ["movement", "portal", "blink", "arena"],
      (p) => {
        p.universal.teams = false;
        p.universal.scoreToWin = 25;
        p.cheats.noFallDamage = true;
      },
      `-- Portal / Blink Arena ([Q] Portal A, [E] Portal B)
local CFG = {
  portal_radius = 1.9,
  reuse_cooldown = 2.0,
  allow_enemies = true,
}
local portal_props = {}
local function place_portal(pl, which)
  local x, y, z = pl:pos()
  if not x then return end
  local cat = map.scenery_catalog()
  if pl.data[which .. '_slot'] then world.delete_prop(pl.data[which .. '_slot']) end
  local slot = (#cat > 0) and world.spawn_prop(cat[1].tag, x, y, z, 0, 0.75) or nil
  pl.data[which .. '_slot'] = slot
  pl.data[which] = { x=x, y=y, z=z }
  pl:play_sound('teleporter')
  pl:hud_text('Placed Portal ' .. (which == 'pa' and 'A (Blue)' or 'B (Orange)') .. '!')
end
studio.set_cheat('no_fall_damage', true)
studio.on('player_spawn', function(pl) pl:hud_text('[Q] Place Portal A | [E] Place Portal B') end)
studio.on('input_edge', function(pl, key)
  if not pl:alive() then return end
  if key == 'flashlight' then place_portal(pl, 'pa')
  elseif key == 'action' then place_portal(pl, 'pb') end
end)
local ba_stride = 0
timer.every(0.15, function()
  ba_stride = (ba_stride + 1) % 2
  local now = match.seconds()
  local plist = world.players()
  local active_portals = {}
  for _, owner in ipairs(plist) do
    if owner.data.pa and owner.data.pb then
      active_portals[#active_portals + 1] = { owner = owner, a = owner.data.pa, b = owner.data.pb }
    end
  end
  if #active_portals == 0 then return end
  local r2 = CFG.portal_radius * CFG.portal_radius
  local check_all = #plist <= 32
  for _, p in ipairs(plist) do
    if (check_all or (p.slot % 2) == ba_stride) and p:alive() and (p.data.p_cd or 0) < now then
      local px, py, pz = p:pos()
      for _, pr in ipairs(active_portals) do
        if CFG.allow_enemies or p == pr.owner then
          local dax, day, daz = px - pr.a.x, py - pr.a.y, pz - pr.a.z
          local dbx, dby, dbz = px - pr.b.x, py - pr.b.y, pz - pr.b.z
          if (dax*dax + day*day + daz*daz) <= r2 then
            p.data.p_cd = now + CFG.reuse_cooldown
            p:set_pos(pr.b.x, pr.b.y, pr.b.z + 0.35); p:play_sound('teleporter'); p:screen_flash(1, 0.6, 0.1, 0.3, 0.2)
            break
          elseif (dbx*dbx + dby*dby + dbz*dbz) <= r2 then
            p.data.p_cd = now + CFG.reuse_cooldown
            p:set_pos(pr.a.x, pr.a.y, pr.a.z + 0.35); p:play_sound('teleporter'); p:screen_flash(0.2, 0.7, 1, 0.3, 0.2)
            break
          end
        end
      end
    end
  end
end)`,
      {
        category: "Movement",
        playerCount: "2–128 Players",
        presetParamSpecs: [
          { key: "portal_radius", label: "Portal Trigger Radius", type: "number", min: 1, max: 5, step: 0.25, unit: "u" },
          { key: "reuse_cooldown", label: "Re-Entry Cooldown", type: "number", min: 0.5, max: 6, step: 0.5, unit: "sec" },
          { key: "allow_enemies", label: "Enemies Can Enter Portals", type: "boolean" },
        ],
        presetParams: { portal_radius: 1.9, reuse_cooldown: 2.0, allow_enemies: true },
      }
    ),

    // 28. Rail-Jump / Recoil Flight
    makePreset(
      "recoil_flight",
      "RecoilFly",
      "slayer",
      "Low-gravity Shotgun + Sniper + Rocket arena where every shot blasts you backward through the sky — score +1 bonus point for mid-air kills!",
      ["movement", "recoil", "low_grav", "trickshot"],
      (p) => {
        p.universal.teams = false;
        p.universal.scoreToWin = 30;
        p.cheats.noFallDamage = true;
        p.cheats.bottomlessClip = true;
      },
      `-- Rail-Jump / Recoil Flight
local CFG = {
  gravity_mult = 0.52,
  kick_power = 0.36,
  airborne_bonus = true,
}
studio.on('match_start', function()
  world.set_gravity(CFG.gravity_mult)
  studio.set_cheat('no_fall_damage', true)
end)
studio.on('player_spawn', function(pl)
  pl:strip_weapons()
  pl:give_weapon('shotgun', { slot=2 })
  pl:give_weapon('sniper_rifle', { slot=0 })
  pl:hud_text('RECOIL FLIGHT: Shoot to launch through mid-air!')
end)
studio.on('weapon_fire', function(pl)
  if not pl:alive() then return end
  local dx, dy, dz = pl:aim_dir()
  if dx then pl:add_vel(-dx * CFG.kick_power, -dy * CFG.kick_power, math.max(0.12, -dz * CFG.kick_power * 0.9)) end
end)
studio.on('kill', function(k, v)
  if CFG.airborne_bonus and k and k ~= v and k:alive() then
    local _, _, vz = k:vel()
    if vz and math.abs(vz) > 0.04 then
      k:add_score(1)
      k:hud_text('AIRBORNE TRICKSHOT! (+1 Bonus)')
    end
  end
end)`,
      {
        category: "Movement",
        playerCount: "2–128 Players",
        presetParamSpecs: [
          { key: "gravity_mult", label: "World Gravity", type: "number", min: 0.2, max: 1.5, step: 0.05, unit: "x" },
          { key: "kick_power", label: "Shot Recoil Impulse", type: "number", min: 0.12, max: 0.85, step: 0.04 },
          { key: "airborne_bonus", label: "Mid-Air Trickshot Bonus (+1)", type: "boolean" },
        ],
        presetParams: { gravity_mult: 0.52, kick_power: 0.36, airborne_bonus: true },
      }
    ),

    // 29. Ground Slam / Titanfall Parkour
    makePreset(
      "titan_parkour",
      "TitanParkor",
      "slayer",
      "Full pilot mobility kit: [Jump] Double Jump, [Crouch] Mid-Air Ground Slam AoE, and [Q] Grappling Hook!",
      ["movement", "parkour", "grapple", "slam"],
      (p) => {
        p.universal.teams = false;
        p.universal.scoreToWin = 30;
        p.cheats.noFallDamage = true;
      },
      `-- Titanfall Parkour: Double Jump + Ground Slam + Grapple
local CFG = {
  grapple_range = 28,
  slam_radius = 6.0,
  slam_damage = 1.0,
  speed_mult = 1.22,
}
studio.set_cheat('no_fall_damage', true)
studio.on('player_spawn', function(pl)
  pl:set_speed(CFG.speed_mult)
  pl:hud_text('[Jump] Double Jump | [Crouch in Air] Ground Slam | [Q] Grapple')
end)
studio.on('input_edge', function(pl, key)
  if not pl:alive() then return end
  if key == 'flashlight' and pl:cooldown('tp_grap', 3.0) then
    local ex, ey, ez = pl:eye_pos(); local dx, dy, dz = pl:aim_dir()
    local hit = ex and dx and world.raycast(ex, ey, ez, dx, dy, dz, CFG.grapple_range, pl.slot)
    if hit then
      local vx, vy, vz = hit.x - ex, hit.y - ey, hit.z - ez
      local m = math.max(0.1, math.sqrt(vx*vx + vy*vy + vz*vz))
      pl:set_vel(vx/m*0.5, vy/m*0.5, vz/m*0.5 + 0.15)
      pl:play_sound('teleporter')
    end
  elseif key == 'jump' then
    local _, _, vz = pl:vel()
    if vz and math.abs(vz) > 0.025 and pl:cooldown('tp_dj', 2.0) then
      local dx, dy = pl:aim_dir()
      pl:add_vel((dx or 0)*0.18, (dy or 0)*0.18, 0.25); pl:play_sound('charge')
    end
  elseif key == 'crouch' then
    local _, _, vz = pl:vel()
    if vz and math.abs(vz) > 0.025 and pl:cooldown('tp_slam', 4.5) then
      pl.data.slamming = match.seconds() + 3.0
      pl:set_vel(0, 0, -0.85); pl:hud_text('GROUND SLAM INCOMING!')
    end
  end
end)
studio.on('tick', function()
  for _, pl in ipairs(world.players()) do
    if pl:alive() and pl.data.slamming then
      local _, _, vz = pl:vel()
      if match.seconds() > pl.data.slamming then pl.data.slamming = nil
      elseif vz and math.abs(vz) < 0.015 then
        pl.data.slamming = nil
        local x, y, z = pl:pos()
        world.aoe_damage(x, y, z, CFG.slam_radius, CFG.slam_damage, pl.slot)
        pl:play_sound('charge'); pl:screen_flash(0.2, 0.8, 1.0, 0.35, 0.25)
      end
    end
  end
end)`,
      {
        category: "Movement",
        playerCount: "2–128 Players",
        presetParamSpecs: [
          { key: "grapple_range", label: "Grapple Range", type: "number", min: 10, max: 50, step: 2, unit: "u" },
          { key: "slam_radius", label: "Ground Slam Radius", type: "number", min: 2, max: 14, step: 0.5, unit: "u" },
          { key: "slam_damage", label: "Ground Slam Damage", type: "number", min: 0.3, max: 2.5, step: 0.1 },
          { key: "speed_mult", label: "Pilot Speed", type: "number", min: 1.0, max: 1.8, step: 0.05, unit: "x" },
        ],
        presetParams: { grapple_range: 28, slam_radius: 6.0, slam_damage: 1.0, speed_mult: 1.22 },
      }
    ),

    // 30. Explosive Railgun / InstaGib
    makePreset(
      "instagib_rail",
      "InstaGib",
      "slayer",
      "Classic Quake/UT InstaGib! Infinite-clip Sniper Railguns: 1-hit lethal damage with explosive impact blasts at raycast hits.",
      ["movement", "instagib", "sniper", "explosive"],
      (p) => {
        p.universal.teams = false;
        p.universal.scoreToWin = 30;
        p.options.noMapWeapons = true;
        p.cheats.bottomlessClip = true;
      },
      `-- Explosive Railgun / InstaGib
local CFG = {
  blast_radius = 4.2,
  blast_damage = 1.4,
  player_speed = 1.32,
}
studio.on('player_spawn', function(pl)
  pl:strip_weapons()
  pl:give_grenades(0, 0)
  pl:give_weapon('sniper_rifle', { slot=2 })
  pl:set_allow_pickups(false)
  pl:set_speed(CFG.player_speed)
  pl:hud_text('INSTAGIB RAILGUN: 1-Shot Explosive Impacts!')
end)
studio.on('damage_pre', function(ev)
  if ev.attacker and ev.attacker ~= ev.victim then ev.multiplier = 8.0; ev.bypass_shields = true end
end)
studio.on('weapon_fire', function(pl)
  local ex, ey, ez = pl:eye_pos(); local dx, dy, dz = pl:aim_dir()
  local hit = ex and dx and world.raycast(ex, ey, ez, dx, dy, dz, 120.0, pl.slot)
  if hit then
    world.aoe_damage(hit.x, hit.y, hit.z, CFG.blast_radius, CFG.blast_damage, pl.slot)
    world.play_sound('charge', hit.x, hit.y, hit.z)
  end
end)`,
      {
        category: "Movement",
        playerCount: "2–128 Players",
        presetParamSpecs: [
          { key: "blast_radius", label: "Impact Blast Radius", type: "number", min: 1, max: 12, step: 0.5, unit: "u" },
          { key: "blast_damage", label: "Splash Damage", type: "number", min: 0.2, max: 3.0, step: 0.2 },
          { key: "player_speed", label: "Arena Speed", type: "number", min: 0.9, max: 1.8, step: 0.05, unit: "x" },
        ],
        presetParams: { blast_radius: 4.2, blast_damage: 1.4, player_speed: 1.32 },
      }
    ),

    // 31. Gun Roulette / Chaos Trigger
    makePreset(
      "gun_roulette",
      "GunRoulette",
      "slayer",
      "Every shot fires a completely different random weapon AND has a chance to roll Tiny Mode, Moon Jump, Overshield, or 3P Cam!",
      ["movement", "fiesta", "chaos", "roulette"],
      (p) => {
        p.universal.teams = false;
        p.universal.scoreToWin = 25;
        p.cheats.noFallDamage = true;
      },
      `-- Gun Roulette / Chaos Trigger
local CFG = {
  chaos_roll_pct = 25,
  randomize_on_fire = true,
}
local WEAPS = { 'pistol', 'assault_rifle', 'shotgun', 'sniper_rifle', 'rocket_launcher', 'plasma_pistol', 'plasma_rifle', 'needler', 'fuel_rod', 'flamethrower' }
local function roll_gun(pl)
  local w = WEAPS[math.random(1, #WEAPS)]
  pl:strip_weapons(); pl:give_weapon(w, { slot=2 })
  return w
end
studio.on('player_spawn', function(pl)
  pl:set_scale(1.0); pl:set_camera('first_person'); pl:set_speed(1.0)
  roll_gun(pl)
  pl:hud_text('GUN ROULETTE: Weapons & buffs mutate mid-fight!')
end)
studio.on('weapon_fire', function(pl)
  if not pl:alive() then return end
  if CFG.randomize_on_fire and pl:cooldown('gr_fire', 0.4) then
    local w = roll_gun(pl)
    if math.random(1, 100) <= CFG.chaos_roll_pct then
      local r = math.random(1, 5)
      if r == 1 then pl:set_scale(0.55); pl:hud_text('ROLL: Tiny Mode! (' .. w .. ')')
      elseif r == 2 then pl:set_shields(2.0); pl:hud_text('ROLL: Overshield! (' .. w .. ')')
      elseif r == 3 then pl:set_speed(1.55); pl:hud_text('ROLL: Turbo Speed! (' .. w .. ')')
      elseif r == 4 then pl:set_camera('third_person'); pl:hud_text('ROLL: 3rd Person! (' .. w .. ')')
      else pl:add_vel(0, 0, 0.35); pl:hud_text('ROLL: Moon Launch! (' .. w .. ')') end
    else
      pl:hud_text('Roulette Weapon: ' .. w)
    end
  end
end)`,
      {
        category: "Movement",
        playerCount: "2–128 Players",
        presetParamSpecs: [
          { key: "chaos_roll_pct", label: "Buff Roll Chance %", type: "number", min: 0, max: 100, step: 5, unit: "%" },
          { key: "randomize_on_fire", label: "Swap Gun on Every Trigger", type: "boolean" },
        ],
        presetParams: { chaos_roll_pct: 25, randomize_on_fire: true },
      }
    ),

    // 32. Bounty Contract / Assassin
    makePreset(
      "assassin_contract",
      "Assassin",
      "slayer",
      "Each Spartan is assigned one secret Contract Target (+3 pts & shield refill) while another Hunter stalks them! Killing civilians costs -1 pt.",
      ["tactical", "assassin", "bounty", "stealth"],
      (p) => {
        p.universal.teams = false;
        p.universal.scoreToWin = 25;
        p.universal.radar = false;
      },
      `-- Bounty Contract / Assassin
local CFG = {
  contract_points = 3,
  innocent_penalty = 1,
  mark_navpoints = true,
}
local function assign_contract(pl)
  local pool = {}
  for _, o in ipairs(world.players()) do if o ~= pl then table.insert(pool, o) end end
  if #pool == 0 then pl.data.target_slot = nil; pl:hud_text('Waiting for another player...'); return end
  local tgt = pool[math.random(1, #pool)]
  pl.data.target_slot = tgt.slot
  pl:hud_text('CONTRACT TARGET: ' .. tgt.name .. ' (+' .. CFG.contract_points .. ' pts)')
  if CFG.mark_navpoints and pl.slot < 8 then world.navpoint(pl.slot, tgt, { team='all', icon=1 }) end
end
studio.on('player_spawn', function(pl) assign_contract(pl) end)
studio.on('kill', function(k, v)
  if not k or not v or k == v then return end
  if k.data.target_slot == v.slot then
    k:add_score(CFG.contract_points - 1)
    k:set_shields(2.0); k:play_sound('charge')
    match.broadcast(k.name .. ' fulfilled a BOUNTY CONTRACT!')
    assign_contract(k)
  else
    k:add_score(-CFG.innocent_penalty)
    k:hud_text('INNOCENT TARGET! (-' .. CFG.innocent_penalty .. ' pt penalty)')
  end
end)`,
      {
        category: "Tactical",
        playerCount: "3–128 Players",
        presetParamSpecs: [
          { key: "contract_points", label: "Contract Reward Points", type: "number", min: 2, max: 10, step: 1 },
          { key: "innocent_penalty", label: "Wrong Kill Penalty", type: "number", min: 0, max: 5, step: 1 },
          { key: "mark_navpoints", label: "Navpoint Contracts", type: "boolean" },
        ],
        presetParams: { contract_points: 3, innocent_penalty: 1, mark_navpoints: true },
      }
    ),

    // 33. Squad Revive / DBNO Tactical
    makePreset(
      "squad_revive",
      "SquadRevive",
      "team_slayer",
      "Apex/BR-style Downed-But-Not-Out tactical Team Slayer! Lethal damage freezes you in 3rd-person while teammates press [E] nearby to revive.",
      ["tactical", "revive", "dbno", "squad"],
      (p) => {
        p.universal.scoreToWin = 5;
        p.universal.friendIndicators = true;
      },
      `-- Squad Revive / DBNO Tactical Rounds
local CFG = {
  bleedout_sec = 20,
  revive_radius = 3.5,
  revive_shields = 0.75,
}
local round_ending = false
local function reset_squad_round()
  round_ending = false
  for _, pl in ipairs(world.players()) do pl.data.dbno_until = nil; pl:freeze(false); pl:set_camera('first_person') end
end
studio.on('match_start', reset_squad_round)
studio.on('player_spawn', function(pl) pl.data.dbno_until = nil; pl:freeze(false); pl:set_camera('first_person') end)
studio.on('lethal_damage', function(ev)
  local v = ev.victim
  if not v or not v:alive() or round_ending or v.data.dbno_until then return end
  ev.cancel = true
  v.data.dbno_until = match.seconds() + CFG.bleedout_sec
  v:freeze(true); v:set_health(0.3); v:set_shields(0.0); v:set_camera('third_person')
  v:hud_text('DOWNED! Teammates press [E] within ' .. CFG.revive_radius .. 'u to REVIVE!')
  match.broadcast(v.name .. ' was KNOCKED DOWN! Revive with [E]!')
end)
studio.on('input_edge', function(pl, key)
  if key ~= 'action' or not pl:alive() or pl.data.dbno_until then return end
  local px, py, pz = pl:pos()
  for _, a in ipairs(world.players()) do
    if a ~= pl and a:alive() and a.data.dbno_until and a:team() == pl:team() then
      local ax, ay, az = a:pos()
      if vec_dist(px, py, pz, ax, ay, az) <= CFG.revive_radius then
        a.data.dbno_until = nil
        a:freeze(false); a:set_camera('first_person'); a:set_health(1.0); a:set_shields(CFG.revive_shields)
        a:play_sound('charge'); match.broadcast(pl.name .. ' REVIVED ' .. a.name .. '!')
        return
      end
    end
  end
end)
timer.every(1.0, function()
  if round_ending then return end
  local now = match.seconds()
  local up = { [0]=0, [1]=0 }
  local downed = { [0]=0, [1]=0 }
  for _, p in ipairs(world.players()) do
    if p:alive() then
      if p.data.dbno_until then
        if now >= p.data.dbno_until then p.data.dbno_until = nil; p:freeze(false); p:kill()
        else downed[p:team()] = (downed[p:team()] or 0) + 1; p:hud_text(string.format('DOWNED (%.0fs left)', p.data.dbno_until - now)) end
      else
        up[p:team()] = (up[p:team()] or 0) + 1
      end
    end
  end
  if up[0] == 0 and downed[0] > 0 then round_ending = true; match.end_round(1, 'Red Squad Eliminated'); timer.after(2.0, reset_squad_round)
  elseif up[1] == 0 and downed[1] > 0 then round_ending = true; match.end_round(0, 'Blue Squad Eliminated'); timer.after(2.0, reset_squad_round) end
end)`,
      {
        category: "Tactical",
        playerCount: "4–128 Players",
        presetParamSpecs: [
          { key: "bleedout_sec", label: "Bleedout Timer", type: "number", min: 8, max: 45, step: 2, unit: "sec" },
          { key: "revive_radius", label: "Revive Distance", type: "number", min: 1.5, max: 8, step: 0.5, unit: "u" },
          { key: "revive_shields", label: "Revive Shield Restore", type: "number", min: 0, max: 2.0, step: 0.25 },
        ],
        presetParams: { bleedout_sec: 20, revive_radius: 3.5, revive_shields: 0.75 },
      }
    ),

    // 34. Active Reload Arena
    makePreset(
      "active_reload",
      "ActiveRld",
      "team_slayer",
      "Gears-of-War Active Reload timing! Press [R] to start a reload pulse, then tap [R] again in the sweet spot for instant full clip & damage boost.",
      ["tactical", "reload", "skill", "competitive"],
      (p) => {
        p.universal.scoreToWin = 50;
      },
      `-- Active Reload Arena (Timing Skill Bonus)
local CFG = {
  window_min = 0.45,
  window_max = 1.05,
  boost_mult = 1.65,
  boost_sec = 6.0,
}
studio.on('player_spawn', function(pl) pl:set_damage_mult(1.0); pl:hud_text('ACTIVE RELOAD: Double-tap [R] at 0.5s–1.0s for 1.65x DMG!') end)
studio.on('input_edge', function(pl, key)
  if key ~= 'reload' or not pl:alive() then return end
  local now = match.seconds()
  if not pl.data.ar_t0 or (now - pl.data.ar_t0) > 1.8 then
    pl.data.ar_t0 = now
    pl:hud_text('RELOADING... Tap [R] at sweet spot!')
  else
    local dt = now - pl.data.ar_t0
    pl.data.ar_t0 = nil
    if dt >= CFG.window_min and dt <= CFG.window_max then
      pl:set_ammo(99, -1)
      pl:set_damage_mult(CFG.boost_mult)
      pl:play_sound('charge'); pl:screen_flash(0.2, 0.9, 1.0, 0.35, 0.25)
      pl:hud_text(string.format('PERFECT ACTIVE RELOAD! (%.2fx DMG)', CFG.boost_mult))
      timer.after(CFG.boost_sec, function() if pl:alive() then pl:set_damage_mult(1.0) end end)
    else
      pl:play_sound('beep'); pl:hud_text('MISSED ACTIVE RELOAD!')
    end
  end
end)`,
      {
        category: "Tactical",
        playerCount: "2–128 Players",
        presetParamSpecs: [
          { key: "window_min", label: "Sweet Spot Min", type: "number", min: 0.2, max: 0.8, step: 0.05, unit: "sec" },
          { key: "window_max", label: "Sweet Spot Max", type: "number", min: 0.7, max: 1.5, step: 0.05, unit: "sec" },
          { key: "boost_mult", label: "Supercharged Damage", type: "number", min: 1.2, max: 3.0, step: 0.05, unit: "x" },
          { key: "boost_sec", label: "Buff Duration", type: "number", min: 2, max: 12, step: 0.5, unit: "sec" },
        ],
        presetParams: { window_min: 0.45, window_max: 1.05, boost_mult: 1.65, boost_sec: 6.0 },
      }
    ),

    // 35. Build-a-Fort / Fortnite Halo
    makePreset(
      "build_a_fort",
      "BuildAFort",
      "team_slayer",
      "Harvest building materials passively and on kills! Press [E] to place synced Forge barricades in front of you and [Q] for high-ground cover.",
      ["tactical", "forge", "building", "forts"],
      (p) => {
        p.universal.scoreToWin = 50;
      },
      `-- Build-a-Fort / Synced Mid-Match Forge Construction
local CFG = {
  start_mats = 40,
  prop_cost = 15,
  pool_cap = 20,
}
local placed = {}
local function place_piece(pl, dz_off, sc)
  if (pl.data.mats or 0) < CFG.prop_cost then pl:chat('Need ' .. CFG.prop_cost .. ' mats!'); return end
  local cat = map.scenery_catalog()
  if #cat == 0 then return end
  local ex, ey, ez = pl:eye_pos(); local dx, dy = pl:aim_dir()
  if not ex then return end
  if #placed >= CFG.pool_cap then local old = table.remove(placed, 1); if old then world.delete_prop(old) end end
  local yaw = math.atan(dy or 0, dx or 1)
  local slot = world.spawn_prop(cat[1].tag, ex + (dx or 0)*3.8, ey + (dy or 0)*3.8, ez + dz_off, yaw, sc)
  if slot then
    table.insert(placed, slot)
    pl.data.mats = pl.data.mats - CFG.prop_cost
    pl:play_sound('reload')
    pl:hud_text('Built Fort! Mats: ' .. pl.data.mats)
  end
end
studio.on('player_join', function(pl) pl.data.mats = CFG.start_mats end)
studio.on('player_spawn', function(pl) pl.data.mats = pl.data.mats or CFG.start_mats; pl:hud_text('Mats: ' .. pl.data.mats .. ' | [E] Wall [Q] Ramp Block') end)
studio.on('kill', function(k, v) if k and k ~= v then k.data.mats = math.min(200, (k.data.mats or 0) + 30) end end)
studio.on('input_edge', function(pl, key)
  if not pl:alive() then return end
  if key == 'action' and pl:cooldown('baf_w', 0.8) then place_piece(pl, -0.5, 1.0)
  elseif key == 'flashlight' and pl:cooldown('baf_r', 0.8) then place_piece(pl, 0.3, 1.2) end
end)
timer.every(5.0, function()
  for _, pl in ipairs(world.players()) do pl.data.mats = math.min(200, (pl.data.mats or CFG.start_mats) + 5) end
end)`,
      {
        category: "Tactical",
        playerCount: "2–128 Players",
        presetParamSpecs: [
          { key: "start_mats", label: "Starting Materials", type: "number", min: 15, max: 150, step: 5 },
          { key: "prop_cost", label: "Cost Per Structure", type: "number", min: 5, max: 50, step: 5 },
          { key: "pool_cap", label: "Live Forge Cap (1..24)", type: "number", min: 4, max: 24, step: 1 },
        ],
        presetParams: { start_mats: 40, prop_cost: 15, pool_cap: 20 },
      }
    ),

    // 36. Payload / Moving Escort
    makePreset(
      "moving_payload",
      "Payload",
      "team_slayer",
      "TF2/Overwatch Moving Payload! Red Team escorts a synced navpoint Payload Core from Red Base to Blue Base while Blue contests or pushes it back.",
      ["tactical", "payload", "escort", "objective"],
      (p) => {
        p.universal.scoreToWin = 3;
        p.options.timeLimit = 15;
      },
      `-- Moving Payload Escort (Red Base -> Map Center -> Blue Base)
local CFG = {
  push_radius = 6.0,
  step_rate = 0.035,
  rollback_rate = 0.015,
}
local progress = 0.0
local prop_slot = nil
local round_ending = false
local function lerp(a, b, t) return a + (b - a) * t end

local function reset_payload()
  round_ending = false
  progress = 0.0
  world.clear_props()
  local rx, ry, rz = map.anchor('red_base')
  local cat = map.scenery_catalog()
  prop_slot = world.spawn_prop((cat[1] and cat[1].tag) or 'crate', rx, ry, rz + 0.5, 0, 1.35)
  if prop_slot then world.navpoint(0, prop_slot, { team='all', icon=0 }) end
  match.broadcast('PAYLOAD: Red escort to Blue Base | Blue stand near to contest!')
end

studio.on('match_start', reset_payload)
timer.every(0.5, function()
  if round_ending then return end
  local rx, ry, rz = map.anchor('red_base')
  local bx, by, bz = map.anchor('blue_base')
  local cx, cy, cz = lerp(rx, bx, progress), lerp(ry, by, progress), lerp(rz, bz, progress)
  local red_near, blue_near = 0, 0
  for _, pl in ipairs(world.players()) do
    if pl:alive() then
      local px, py, pz = pl:pos()
      if vec_dist(px, py, pz, cx, cy, cz) <= CFG.push_radius then
        if pl:team() == 0 then red_near = red_near + 1 else blue_near = blue_near + 1 end
      end
    end
  end
  if red_near > 0 and blue_near == 0 then
    progress = math.min(1.0, progress + CFG.step_rate)
  elseif blue_near > 0 and red_near == 0 then
    progress = math.max(0.0, progress - CFG.rollback_rate)
  end
  if prop_slot then
    world.delete_prop(prop_slot)
    local cat = map.scenery_catalog()
    prop_slot = world.spawn_prop((cat[1] and cat[1].tag) or 'crate', lerp(rx, bx, progress), lerp(ry, by, progress), lerp(rz, bz, progress) + 0.4, 0, 1.35)
    if prop_slot then world.navpoint(0, prop_slot, { team='all', icon=0 }) end
  end
  local status = (red_near > 0 and blue_near > 0) and 'CONTESTED!' or (red_near > 0 and 'PUSHING ->' or 'IDLE')
  for _, pl in ipairs(world.players()) do
    pl:hud_text(string.format('PAYLOAD: %d%% [%s]', math.floor(progress * 100), status))
  end
  if progress >= 1.0 then
    round_ending = true
    match.end_round(0, 'Payload Delivered!')
    timer.after(2.5, reset_payload)
  end
end)`,
      {
        category: "Tactical",
        playerCount: "4–128 Players",
        presetParamSpecs: [
          { key: "push_radius", label: "Escort Capture Radius", type: "number", min: 3, max: 14, step: 0.5, unit: "u" },
          { key: "step_rate", label: "Payload Push Speed", type: "number", min: 0.01, max: 0.1, step: 0.005 },
          { key: "rollback_rate", label: "Defender Rollback Speed", type: "number", min: 0, max: 0.05, step: 0.005 },
        ],
        presetParams: { push_radius: 6.0, step_rate: 0.035, rollback_rate: 0.015 },
      }
    ),

    // 37. Halo Firefight / Bot Wave Survival
    makePreset(
      "firefight_waves",
      "Firefight",
      "team_slayer",
      "Built for OpenCE Bots! Fight escalating AI waves with every 3rd wave spawning giant Boss Bots, plus !buy ammo/weapons/overshield between waves.",
      ["pve", "bots", "firefight", "waves"],
      (p) => {
        p.universal.scoreToWin = 100;
        p.options.noMapWeapons = true;
      },
      `-- Halo Firefight / OpenCE Bot Wave Survival
local CFG = {
  wave_sec = 45,
  boss_every = 3,
  start_cash = 600,
  kill_reward = 250,
}
local wave = 1
local function apply_bot_wave(pl)
  if bots.is_bot(pl.slot) then
    local is_boss = (wave % CFG.boss_every == 0)
    local vit = math.min(4.0, 0.9 + (wave - 1) * 0.22)
    pl:set_team(1)
    pl:set_max_vitality(is_boss and vit*1.6 or vit, is_boss and vit*1.8 or vit*0.6)
    pl:set_scale(is_boss and 1.55 or 1.0)
    pl:set_damage_mult(is_boss and 1.4 or 1.0)
    if is_boss then pl:strip_weapons(); pl:give_weapon('fuel_rod', { slot=2 }); pl:set_nav_target(true) end
  else
    pl:set_team(0); pl:set_scale(1.0); pl:set_nav_target(false)
    pl:hud_text(string.format('FIREFIGHT WAVE %d | Cash: $%d | !shop', wave, pl.data.cash or CFG.start_cash))
  end
end
studio.on('player_join', function(pl) pl.data.cash = CFG.start_cash end)
studio.on('player_spawn', apply_bot_wave)
studio.on('kill', function(k, v)
  if k and k ~= v and not bots.is_bot(k.slot) then
    k.data.cash = (k.data.cash or CFG.start_cash) + CFG.kill_reward
    k:hud_text(string.format('Wave %d | Cash: $%d | !buy os|rockets|sniper', wave, k.data.cash))
  end
end)
studio.on('chat', function(pl, msg)
  local lc = string.lower(msg)
  if lc == '!shop' then pl:chat('!buy os($600) ammo($300) shotgun($800) sniper($1200) rockets($1800)'); return true end
  if lc == '!buy os' and (pl.data.cash or 0) >= 600 then pl.data.cash = pl.data.cash - 600; pl:set_shields(2.0); return true end
  if lc == '!buy ammo' and (pl.data.cash or 0) >= 300 then pl.data.cash = pl.data.cash - 300; pl:set_ammo(99, 200); return true end
  if lc == '!buy shotgun' and (pl.data.cash or 0) >= 800 then pl.data.cash = pl.data.cash - 800; pl:give_weapon('shotgun', {slot=2}); return true end
  if lc == '!buy sniper' and (pl.data.cash or 0) >= 1200 then pl.data.cash = pl.data.cash - 1200; pl:give_weapon('sniper_rifle', {slot=2}); return true end
  if lc == '!buy rockets' and (pl.data.cash or 0) >= 1800 then pl.data.cash = pl.data.cash - 1800; pl:give_weapon('rocket_launcher', {slot=2}); return true end
end)
timer.every(CFG.wave_sec, function()
  wave = wave + 1
  for _, pl in ipairs(world.players()) do if pl:alive() then apply_bot_wave(pl) end end
  match.broadcast('FIREFIGHT WAVE ' .. wave .. ((wave % CFG.boss_every == 0) and ' (BOSS WAVE!)' or ' BEGINS!'))
end)`,
      {
        category: "PvE / Bots",
        playerCount: "1–4 Co-op + Bots",
        presetParamSpecs: [
          { key: "wave_sec", label: "Seconds Per Wave", type: "number", min: 20, max: 120, step: 5, unit: "sec" },
          { key: "boss_every", label: "Boss Wave Interval", type: "number", min: 2, max: 6, step: 1 },
          { key: "start_cash", label: "Starting Cash ($)", type: "number", min: 0, max: 3000, step: 100 },
          { key: "kill_reward", label: "Cash Per Bot Kill ($)", type: "number", min: 50, max: 1000, step: 50 },
        ],
        presetParams: { wave_sec: 45, boss_every: 3, start_cash: 600, kill_reward: 250 },
      }
    ),

    // 38. Giants vs Ants
    makePreset(
      "giants_vs_ants",
      "GiantsVAnts",
      "team_slayer",
      "Asymmetric Team Scaling! Towering 2.4x Red Titans with Fuel Rod Guns battle swarms of hyper-fast 0.45x Blue Ants with Double Jump.",
      ["pve", "scale", "asymmetric", "party"],
      (p) => {
        p.universal.scoreToWin = 40;
        p.cheats.noFallDamage = true;
      },
      `-- Giants vs Ants (2.4x Titans vs 0.45x Swarm)
local CFG = {
  giant_scale = 2.4,
  ant_scale = 0.45,
  ant_speed = 1.48,
}
studio.set_cheat('no_fall_damage', true)
studio.on('player_spawn', function(pl)
  pl:strip_weapons()
  if pl:team() == 0 then
    pl:set_scale(CFG.giant_scale); pl:set_speed(0.84); pl:set_max_vitality(2.5, 2.5)
    pl:give_weapon('fuel_rod', { slot=2 }); pl:give_weapon('rocket_launcher', { slot=0 })
    pl:hud_text('GIANT TITAN (' .. CFG.giant_scale .. 'x): Crush the Blue Swarm!')
  else
    pl:set_scale(CFG.ant_scale); pl:set_speed(CFG.ant_speed); pl:set_max_vitality(0.65, 0.75)
    pl:give_weapon('needler', { slot=2 }); pl:give_weapon('plasma_pistol', { slot=0 })
    pl:hud_text('SWARM ANT (' .. CFG.ant_scale .. 'x): [Jump] Double Jump & Swarm Giants!')
  end
end)
studio.on('input_edge', function(pl, key)
  if key == 'jump' and pl:team() == 1 and pl:alive() then
    local _, _, vz = pl:vel()
    if vz and math.abs(vz) > 0.025 and pl:cooldown('ant_dj', 1.5) then
      local dx, dy = pl:aim_dir(); pl:add_vel((dx or 0)*0.2, (dy or 0)*0.2, 0.25)
    end
  end
end)`,
      {
        category: "PvE / Bots",
        playerCount: "2–128 Players / Bots",
        presetParamSpecs: [
          { key: "giant_scale", label: "Giant Scale", type: "number", min: 1.5, max: 3.5, step: 0.1, unit: "x" },
          { key: "ant_scale", label: "Ant Swarm Scale", type: "number", min: 0.35, max: 0.8, step: 0.05, unit: "x" },
          { key: "ant_speed", label: "Ant Speed", type: "number", min: 1.1, max: 2.0, step: 0.05, unit: "x" },
        ],
        presetParams: { giant_scale: 2.4, ant_scale: 0.45, ant_speed: 1.48 },
      }
    ),

    // 39. Ranked Prestige RPG (Persistent Storage)
    makePreset(
      "prestige_rpg",
      "PrestigeRPG",
      "slayer",
      "Server-persisted XP & Prestige using storage.get/set! Earn XP from kills, unlock !perk abilities (Vampiric, Speedster, Tank, Grappler).",
      ["pve", "rpg", "storage", "progression"],
      (p) => {
        p.universal.teams = false;
        p.universal.scoreToWin = 35;
      },
      `-- Ranked Prestige RPG (Server-Persisted storage.get / storage.set)
local CFG = {
  xp_per_kill = 100,
  xp_per_level = 400,
}
local function xp_key(pl)
  return 'xp_' .. string.gsub(string.lower(pl.name), '[^%w_-]', '_')
end
local function apply_perk(pl)
  local xp = tonumber(storage.get(xp_key(pl)) or '0') or 0
  local lvl = math.floor(xp / CFG.xp_per_level) + 1
  local perk = pl.data.perk or 'speed'
  pl:set_speed(perk == 'speed' and math.min(1.5, 1.1 + lvl*0.03) or 1.0)
  pl:set_max_vitality(perk == 'tank' and math.min(2.2, 1.2 + lvl*0.08) or 1.0, perk == 'tank' and 1.5 or 1.0)
  pl:hud_text(string.format('LVL %d (%d XP) | Perk: %s | !perk', lvl, xp, perk))
end
studio.on('player_spawn', apply_perk)
studio.on('kill', function(k, v)
  if k and k ~= v and k:alive() then
    local key = xp_key(k)
    local xp = (tonumber(storage.get(key) or '0') or 0) + CFG.xp_per_kill
    storage.set(key, tostring(xp))
    if (k.data.perk or 'speed') == 'vamp' then k:set_shields(math.min(2.0, k:shields() + 0.6)) end
    apply_perk(k)
  end
end)
studio.on('chat', function(pl, msg)
  local lc = string.lower(msg)
  if lc == '!perk' then pl:chat('Perks: !perk speed | !perk tank | !perk vamp | !perk grapple ([Q])'); return true end
  if string.sub(lc, 1, 6) == '!perk ' then
    local p = string.sub(lc, 7)
    if p == 'speed' or p == 'tank' or p == 'vamp' or p == 'grapple' then
      pl.data.perk = p; apply_perk(pl); pl:chat('Equipped perk: ' .. p); return true
    end
  end
end)
studio.on('input_edge', function(pl, key)
  if key == 'flashlight' and pl.data.perk == 'grapple' and pl:alive() and pl:cooldown('rpg_grap', 4.0) then
    local ex, ey, ez = pl:eye_pos(); local dx, dy, dz = pl:aim_dir()
    local hit = ex and dx and world.raycast(ex, ey, ez, dx, dy, dz, 24.0, pl.slot)
    if hit then
      local vx, vy, vz = hit.x - ex, hit.y - ey, hit.z - ez
      local m = math.max(0.1, math.sqrt(vx*vx + vy*vy + vz*vz))
      pl:set_vel(vx/m*0.46, vy/m*0.46, vz/m*0.46 + 0.14); pl:play_sound('teleporter')
    end
  end
end)`,
      {
        category: "PvE / Bots",
        playerCount: "1–128 Players / Bots",
        presetParamSpecs: [
          { key: "xp_per_kill", label: "XP Per Elimination", type: "number", min: 25, max: 500, step: 25 },
          { key: "xp_per_level", label: "XP Required Per Level", type: "number", min: 100, max: 2000, step: 50 },
        ],
        presetParams: { xp_per_kill: 100, xp_per_level: 400 },
      }
    ),
  ];
}
