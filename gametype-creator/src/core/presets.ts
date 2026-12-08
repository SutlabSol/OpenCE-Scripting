import { createDefaultMutators } from "./mutators";
import { buildExpandedPresets } from "./presetsExpanded";
import { buildMassive128Presets } from "./presetsMassive";
import type {
  BaseGametype,
  CheatOptionsSettings,
  GametypeProject,
  LobbyScale,
  PresetCategory,
  PresetParamSpec,
  RoleDefinition,
} from "./schema";

export interface CommunityCatalogEntry {
  id: string;
  project: GametypeProject;
}

export function cloneProject(p: GametypeProject): GametypeProject {
  return JSON.parse(JSON.stringify(p)) as GametypeProject;
}

export function defaultCheats(): CheatOptionsSettings {
  return {
    startingClip: -1,
    startingReserve: -1,
    infiniteAmmo: false,
    bottomlessClip: false,
    noFallDamage: false,
    reflexiveDamage: false,
    headshotInstakill: false,
  };
}

export function defaultRole(overrides?: Partial<RoleDefinition>): RoleDefinition {
  return {
    id: "standard",
    label: "Spartan",
    chatCommand: "!class standard",
    isDefault: true,
    speed: 1.0,
    maxShields: 1.0,
    health: 1.0,
    activeCamo: 0,
    damageMult: 1.0,
    meleeMult: 1.0,
    primaryWeapon: "assault_rifle",
    secondaryWeapon: "pistol",
    fragGrenades: 2,
    plasmaGrenades: 0,
    startingClip: -1,
    startingReserve: -1,
    headshotInstakill: false,
    targetNavpoint: false,
    allowVehicles: true,
    allowPickups: true,
    armorColor: "#2896ff",
    ...overrides,
  };
}

export function createBlankProject(base: BaseGametype = "slayer"): GametypeProject {
  const isTeam =
    base === "team_slayer" ||
    base === "ctf" ||
    base === "team_oddball" ||
    base === "team_king" ||
    base === "team_race" ||
    base === "infection";
  return {
    meta: {
      id: `custom_${base}`,
      name: "New Studio",
      author: "OpenCE Studio",
      version: "1.0.0",
      description: "Custom OpenCE Lua 5.4 Studio gametype.",
      tags: ["studio", "lua", base],
    },
    target: "mp",
    base,
    universal: {
      teams: isTeam,
      scoreToWin: base === "ctf" ? 3 : isTeam ? 50 : 25,
      lives: 0,
      respawnTime: 5,
      respawnTimeGrowth: 0,
      suicidePenalty: 0,
      health: 100,
      weaponSet: "normal",
      vehicleSet: "default",
      radar: true,
      friendIndicators: isTeam,
      infiniteGrenades: false,
      noShields: base === "swat",
      alwaysInvisible: false,
      vehicleRiding: true,
      oddManOut: true,
      genericEquipment: false,
    },
    options: {
      timeLimit: 15,
      friendlyFire: "off",
      friendlyFirePenalty: 0,
      vehicleRespawnTime: 30,
      autoTeamBalance: true,
      radarPlayers: "all",
      loadout: "custom",
      primaryWeapon: "assault_rifle",
      secondaryWeapon: "pistol",
      noMapWeapons: false,
      hardcore: false,
      forceTeamSpawns: false,
      teamVehicles: "gametype",
    },
    cheats: defaultCheats(),
    engine: {
      slayer: { noDeathBonus: false, noKillPenalty: false, killInOrder: false },
      ctf: {
        assault: false,
        resetOnCapture: false,
        flagMustReset: false,
        flagAtHomeToScore: true,
        singleFlagTime: 180,
        killsScore: false,
        pointsPerCapture: 5,
      },
      king: { movingHill: base === "king" || base === "team_king", multiHill: 1 },
      oddball: {
        randomStart: true,
        ballSpawnDelay: true,
        speedWithBall: "normal",
        traitWithBall: "none",
        traitWithoutBall: "none",
        ballSpawnCount: 1,
      },
      race: { raceType: "normal", teamScoring: "minimum" },
    },
    roleAssignment: "single",
    juggernautRole: "",
    roles: [defaultRole()],
    shop: [],
    remaps: [],
    zones: [],
    forgeProps: [],
    triggers: [],
    mutators: createDefaultMutators(),
    abilities: [],
    presetParamSpecs: [],
    presetParams: {},
    script: {
      mode: "generated",
      customLua: "",
      sappCompat: false,
      scriptFile: "",
    },
  };
}

function makePreset(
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
): GametypeProject {
  const p = createBlankProject(base);
  p.meta = {
    id,
    name: name.slice(0, 11),
    author: "OpenCE Studio",
    version: "1.0.0",
    description,
    tags,
    category: extras?.category ?? "Classic",
    playerCount: extras?.playerCount ?? "2–128 Players",
    lobbyScale: extras?.lobbyScale,
  };
  customize(p);
  p.presetParamSpecs = extras?.presetParamSpecs ?? [];
  p.presetParams = extras?.presetParams ?? {};
  p.script = { mode: "hybrid", customLua: lua.trim() + "\n", sappCompat: false, scriptFile: "" };
  return p;
}

const PROP_HUNT_LUA = `-- Prop Hunt 2.0 (100% Pure Lua on Msg 108/109)
local CFG = {
  hide_seconds = 30,
  seek_seconds = 180,
  prop_team = 1, -- starting prop team (swaps every round)
  hunter_miss_penalty = 0.08,
  auto_taunt_sec = 20,
  escape_cooldown = 20,
  convert_caught_props = %CONVERT%,
  mimic_ffa = %MIMIC%,
}
local catalog = {}
local round_num = 0
local phase = 'idle'
local phase_end = 0
local round_ending = false
local score_to_win = 3

local function prop_team_now()
  return ((round_num % 2 == 1) and CFG.prop_team) or (1 - CFG.prop_team)
end

local function apply_prop_disguise(pl, tag, label, rad, keep_lock)
  if not pl:set_model(tag, {
    locked = keep_lock and pl.data.locked or false,
    yaw = pl.data.locked_yaw or (function() local px, py = pl:aim_dir(); return math.atan(py or 0, px or 1) end)(),
    slope_align = (pl.data.slope == nil) and true or pl.data.slope,
    third_person = true,
  }) then
    return false
  end
  pl.data.prop_tag = tag
  pl.data.prop_label = label or tag
  pl.data.prop_radius = rad or 0.7
  if pl.data.slope == nil then pl.data.slope = true end
  local spd = math.max(0.75, math.min(1.25, 1.15 - (pl.data.prop_radius or 0.7) * 0.14))
  if (match.seconds() < (pl.data.escape_until or 0)) then spd = spd * 1.45 end
  pl:set_speed(spd)
  pl:hud_text(string.format('Prop: %s | [E] Copy [Q] Lock [G] Escape !slope', pl.data.prop_label))
  return true
end

local function toggle_lock(pl)
  if not pl:alive() or not pl.data.prop_tag then return end
  pl.data.locked = not pl.data.locked
  local dx, dy = pl:aim_dir()
  pl.data.locked_yaw = math.atan(dy or 0, dx or 1)
  pl:set_walk_locked(pl.data.locked)
  apply_prop_disguise(pl, pl.data.prop_tag, pl.data.prop_label, pl.data.prop_radius, true)
  pl:chat(pl.data.locked and 'Prop LOCKED' or 'Prop UNLOCKED')
end

local function trigger_escape(pl)
  if CFG.mimic_ffa or not pl:alive() then return end
  local ok, rem = pl:cooldown('ph_escape', CFG.escape_cooldown)
  if not ok then pl:chat(string.format('Escape Burst cooldown %.1fs', rem)); return end
  pl.data.escape_until = match.seconds() + 3.0
  pl:set_speed(1.55)
  pl:play_sound('teleporter')
  pl:hud_text('ESCAPE BURST! (3s)')
  timer.after(3.0, function() if pl:alive() and pl.data.prop_tag then apply_prop_disguise(pl, pl.data.prop_tag, pl.data.prop_label, pl.data.prop_radius, true) end end)
end

local function random_prop(pl)
  if #catalog == 0 then return end
  local pick = catalog[math.random(1, #catalog)]
  apply_prop_disguise(pl, pick.tag, pick.label, pick.radius, false)
end

local function start_round()
  round_num = round_num + 1
  round_ending = false
  catalog = map.scenery_catalog()
  local plist = world.players()
  for idx, pl in ipairs(plist) do
    pl:clear_model()
    pl:freeze(false)
    pl.data.elim = false
    pl.data.converted = false
    pl.data.locked = false
    if CFG.convert_caught_props and not CFG.mimic_ffa then
      pl:set_team((idx % 2 == 1) and CFG.prop_team or (1 - CFG.prop_team))
    end
  end
  if CFG.mimic_ffa then
    phase = 'live'
    phase_end = match.seconds() + 300
    match.set_timer(300, { warn = 15 })
    match.broadcast('MIMIC SLAYER FFA! [E] Disguise as Scenery, [Q] Lock, Fire to ambush!')
    return
  end
  phase = 'hide'
  phase_end = match.seconds() + CFG.hide_seconds
  match.set_timer(CFG.hide_seconds, { warn = 5 })
  local pteam = prop_team_now()
  for _, pl in ipairs(world.players()) do
    if pl:team() ~= pteam and pl:alive() then
      pl:freeze(true)
      pl:set_speed(0.0)
      pl:hud_text('HIDING PHASE: Wait for Props to hide!')
    end
  end
  match.broadcast(string.format('Round %d: %s Props HIDE (%ds)! [E] Copy [Q] Lock [G] Escape !props',
    round_num, pteam == 0 and 'Red' or 'Blue', CFG.hide_seconds))
end

studio.on('match_start', function()
  start_round()
end)

studio.on('player_pre_spawn', function(pl)
  if CFG.mimic_ffa or phase ~= 'live' or CFG.convert_caught_props then return true end
  return not pl.data.elim
end)

studio.on('player_spawn', function(pl)
  pl.data.elim = false
  local is_prop = CFG.mimic_ffa or (pl:team() == prop_team_now() and not pl.data.converted)
  if CFG.mimic_ffa then
    pl:set_max_vitality(1.0, 1.0)
    pl:set_camera('third_person')
    random_prop(pl)
  elseif is_prop then
    pl:strip_weapons()
    pl:give_grenades(0, 0)
    pl:set_allow_pickups(false)
    pl:set_allow_vehicles(false)
    pl:set_max_vitality(1.0, 0.0)
    pl:set_camera('third_person')
    random_prop(pl)
  else
    pl:clear_model()
    pl:set_camera('first_person')
    pl:set_max_vitality(1.0, 1.0)
    pl:set_speed(1.08)
    pl:strip_weapons()
    pl:give_weapon('assault_rifle', { slot=2 })
    pl:give_weapon('shotgun', { slot=0 })
    if phase == 'hide' then pl:freeze(true) end
  end
end)

studio.on('input_edge', function(pl, key)
  if not pl:alive() then return end
  local is_prop = CFG.mimic_ffa or (pl:team() == prop_team_now() and not pl.data.converted)
  if not is_prop then return end
  if key == 'action' then
    local ex, ey, ez = pl:eye_pos()
    local dx, dy, dz = pl:aim_dir()
    local hit = world.raycast(ex, ey, ez, dx, dy, dz, 9.0, pl.slot)
    local copied = false
    if hit and hit.tag and hit.tag ~= '' then
      local short = string.match(hit.tag, '([^\\\\]+)$') or hit.tag
      copied = apply_prop_disguise(pl, hit.tag, short, 0.7, false)
      if copied then pl:chat('Copied prop: ' .. short) end
    end
    if not copied and #catalog > 0 then
      local cur = (pl.data.cat_idx or 0) % #catalog + 1
      pl.data.cat_idx = cur
      local pick = catalog[cur]
      apply_prop_disguise(pl, pick.tag, pick.label, pick.radius, false)
    end
  elseif key == 'flashlight' and pl.data.prop_tag then
    toggle_lock(pl)
  elseif key == 'grenade' and not CFG.mimic_ffa then
    trigger_escape(pl)
  elseif key == 'fire' then
    if CFG.mimic_ffa and pl.data.prop_tag then
      pl:clear_model(); pl:set_walk_locked(false)
    elseif not CFG.mimic_ffa and pl:cooldown('ph_taunt', 4.0) then
      pl:play_sound('')
    end
  end
end)

studio.on('chat', function(pl, msg)
  local lc = string.lower(msg)
  local is_prop = CFG.mimic_ffa or (pl:team() == prop_team_now() and not pl.data.converted)
  if lc == '!props' then
    local names = {}
    for i = 1, math.min(10, #catalog) do table.insert(names, i .. ':' .. catalog[i].label) end
    pl:chat('Props: ' .. table.concat(names, ', '))
    return true
  elseif lc == '!lock' and is_prop then
    toggle_lock(pl)
    return true
  elseif lc == '!slope' and is_prop then
    pl.data.slope = not pl.data.slope
    if pl.data.prop_tag then apply_prop_disguise(pl, pl.data.prop_tag, pl.data.prop_label, pl.data.prop_radius, true) end
    pl:chat('Ground slope align: ' .. (pl.data.slope and 'ON' or 'OFF'))
    return true
  elseif lc == '!escape' and is_prop and not CFG.mimic_ffa then
    trigger_escape(pl)
    return true
  elseif string.sub(lc, 1, 6) == '!prop ' and is_prop and #catalog > 0 then
    local n = tonumber(string.sub(lc, 7))
    if n and catalog[n] then
      apply_prop_disguise(pl, catalog[n].tag, catalog[n].label, catalog[n].radius, false)
    end
    return true
  end
end)

studio.on('weapon_fire', function(pl)
  if CFG.mimic_ffa or phase ~= 'live' or pl:team() == prop_team_now() then return end
  if CFG.hunter_miss_penalty > 0 and (match.tick() - (pl.data.last_hit_tick or -99)) > 4 then
    local hp = pl:health() - CFG.hunter_miss_penalty
    if hp <= 0 then pl:kill() else pl:set_health(hp) end
  end
end)

studio.on('damage_pre', function(ev)
  if ev.attacker then ev.attacker.data.last_hit_tick = match.tick() end
  if CFG.mimic_ffa and ev.victim then ev.victim:clear_model(); ev.victim:set_walk_locked(false) end
end)

studio.on('kill', function(k, v)
  if not v or CFG.mimic_ffa then return end
  v:clear_model(); v:set_walk_locked(false)
  if phase == 'live' and v:team() == prop_team_now() then
    if CFG.convert_caught_props then
      v.data.converted = true
      v:set_team(1 - prop_team_now())
      match.broadcast(v.name .. ' was caught and became a HUNTER!')
    else
      v.data.elim = true
    end
  end
end)

timer.every(1.0, function()
  if CFG.mimic_ffa or round_ending then return end
  local now = match.seconds()
  local pteam = prop_team_now()
  if phase == 'hide' and now >= phase_end then
    phase = 'live'
    phase_end = now + CFG.seek_seconds
    match.set_timer(CFG.seek_seconds, { warn = 15 })
    for _, pl in ipairs(world.players()) do
      pl:freeze(false)
      if pl:team() ~= pteam then pl:set_speed(1.08); pl:hud_text('SEEK PHASE: Hunt the Props!') end
    end
    match.broadcast('GO! Hunters released — find the Props!')
  elseif phase == 'live' then
    if now >= phase_end then
      round_ending = true
      match.end_round(pteam, 'Props Survived')
      timer.after(1.5, start_round)
      return
    end
    local alive_props, alive_hunters = 0, 0
    for _, pl in ipairs(world.players()) do
      if pl:alive() and not pl.data.elim then
        if pl:team() == pteam then alive_props = alive_props + 1 else alive_hunters = alive_hunters + 1 end
      end
    end
    if alive_props == 0 and #world.players() >= 2 then
      round_ending = true
      match.end_round(1 - pteam, 'All Props Found')
      timer.after(1.5, start_round)
    end
  end
end)

if CFG.auto_taunt_sec > 0 and not CFG.mimic_ffa then
  timer.every(CFG.auto_taunt_sec, function()
    if phase ~= 'live' then return end
    local pteam = prop_team_now()
    for _, pl in ipairs(world.players()) do
      if pl:alive() and pl:team() == pteam then pl:play_sound('') end
    end
  end)
end`;

export const STARTER_PRESETS: GametypeProject[] = [
  // 1. Prop Hunt 2.0 (100% Lua)
  makePreset(
    "prop_hunt",
    "Prop Hunt",
    "team_slayer",
    "Classic Hide & Seek on stock maps powered 100% by Lua 5.4 + Msg 108/109 dynamic collision_model disguises.",
    ["prop_hunt", "lua", "party"],
    (p) => {
      p.universal.scoreToWin = 4;
      p.universal.radar = false;
      p.options.noMapWeapons = true;
      p.options.timeLimit = 20;
    },
    PROP_HUNT_LUA.replace("%CONVERT%", "false").replace("%MIMIC%", "false"),
    {
      category: "Party",
      playerCount: "2–128 Players",
      presetParamSpecs: [
        { key: "hide_seconds", label: "Hide Countdown", type: "number", min: 10, max: 90, step: 5, unit: "sec" },
        { key: "seek_seconds", label: "Seek Time Limit", type: "number", min: 60, max: 360, step: 15, unit: "sec" },
        { key: "hunter_miss_penalty", label: "Hunter Miss Penalty", type: "number", min: 0, max: 0.3, step: 0.02 },
        { key: "auto_taunt_sec", label: "Auto Taunt Interval", type: "number", min: 0, max: 60, step: 5, unit: "sec" },
        { key: "convert_caught_props", label: "Convert Caught Props (Tag)", type: "boolean" },
      ],
      presetParams: {
        hide_seconds: 30,
        seek_seconds: 180,
        hunter_miss_penalty: 0.08,
        auto_taunt_sec: 20,
        convert_caught_props: false,
      },
    }
  ),

  // 2. Prop Tag
  makePreset(
    "prop_tag",
    "Prop Tag",
    "team_slayer",
    "Prop Hunt variant: caught Props immediately convert into Hunters until the final Prop is tagged!",
    ["prop_hunt", "prop_tag", "lua"],
    (p) => {
      p.universal.scoreToWin = 4;
      p.universal.radar = false;
      p.options.noMapWeapons = true;
    },
    PROP_HUNT_LUA.replace("%CONVERT%", "true").replace("%MIMIC%", "false"),
    {
      category: "Party",
      playerCount: "4–128 Players",
      presetParamSpecs: [
        { key: "hide_seconds", label: "Hide Countdown", type: "number", min: 10, max: 90, step: 5, unit: "sec" },
        { key: "seek_seconds", label: "Seek Time Limit", type: "number", min: 60, max: 360, step: 15, unit: "sec" },
        { key: "hunter_miss_penalty", label: "Hunter Miss Penalty", type: "number", min: 0, max: 0.3, step: 0.02 },
      ],
      presetParams: { hide_seconds: 30, seek_seconds: 180, hunter_miss_penalty: 0.08 },
    }
  ),

  // 3. Mimic Slayer FFA
  makePreset(
    "mimic_slayer",
    "Mimic FFA",
    "slayer",
    "Free-for-All Mimic Slayer: copy scenery with [E], freeze with [Q], then unmask with shotguns and rockets!",
    ["prop_hunt", "mimic", "ffa"],
    (p) => {
      p.universal.teams = false;
      p.universal.scoreToWin = 25;
      p.universal.radar = false;
    },
    PROP_HUNT_LUA.replace("%CONVERT%", "false").replace("%MIMIC%", "true"),
    { category: "Party", playerCount: "2–128 Players" }
  ),

  // 4. Battle Royale Shrinking Storm
  makePreset(
    "battle_royale",
    "Storm BR",
    "slayer",
    "Shrinking Battle Royale circle centered on map_center with supply drops, 3D navpoints, and HUD storm radar.",
    ["battle_royale", "storm", "survival"],
    (p) => {
      p.universal.teams = false;
      p.universal.lives = 1;
      p.universal.scoreToWin = 10;
      p.options.loadout = "custom";
      p.options.primaryWeapon = "pistol";
      p.options.secondaryWeapon = "none";
    },
    `-- Battle Royale: Shrinking Storm + Supply Drops
local start_r, min_r = 75, 7
studio.on('match_start', function()
  match.data.start_time = match.seconds()
  match.broadcast('STORM BR: Survive inside the shrinking ring!')
end)
timer.every(1.0, function()
  local cx, cy, cz = map.anchor('map_center')
  local elapsed = match.seconds() - (match.data.start_time or 0)
  local r = math.max(min_r, start_r - elapsed * 0.45)
  for _, pl in ipairs(world.players()) do
    if pl:alive() then
      local px, py = pl:pos()
      local d = math.sqrt((px - cx)^2 + (py - cy)^2)
      if d > r then
        local sh = pl:shields()
        if sh > 0 then pl:set_shields(math.max(0, sh - 0.16))
        else
          local hp = pl:health() - 0.16
          if hp <= 0 then pl:kill() else pl:set_health(hp) end
        end
        pl:screen_flash(0.85, 0.1, 0.9, 0.4, 0.3)
        pl:hud_text(string.format('IN STORM! Run %.1fu toward center (Ring %.0fu)', d - r, r))
      else
        pl:hud_text(string.format('Safe Zone %.0fu | Edge in %.0fu', r, r - d))
      end
    end
  end
end)
timer.every(30.0, function()
  local cx, cy, cz = map.anchor('map_center')
  local ox, oy = cx + math.random(-12, 12), cy + math.random(-12, 12)
  local cat = map.scenery_catalog()
  local fslot = world.spawn_prop((cat[1] and cat[1].tag) or 'crate', ox, oy, cz + 0.5, 0, 1.0)
  world.spawn('overshield', ox, oy, cz + 1.0)
  world.spawn('rocket_launcher', ox + 1.2, oy, cz + 0.8)
  if fslot then world.navpoint(0, fslot, { team = 'all', icon = 0 }) end
  match.broadcast('SUPPLY DROP inbound near Map Center!')
end)`,
    { category: "Tactical", playerCount: "4–128 Players" }
  ),

  // 5. Grapple & Rocket Jump Arena
  makePreset(
    "grapple_arena",
    "Grapple FFA",
    "slayer",
    "High-mobility Grappling Hook ([Q] raycast zip) + Air Dash + no fall damage on any stock map.",
    ["movement", "grapple", "arena"],
    (p) => {
      p.universal.teams = false;
      p.universal.scoreToWin = 30;
      p.cheats.noFallDamage = true;
    },
    `-- Grapple Hook + Air Dash Arena
studio.set_cheat('no_fall_damage', true)
studio.on('player_spawn', function(pl)
  pl:strip_weapons()
  pl:give_weapon('rocket_launcher', { slot=2 })
  pl:give_weapon('sniper_rifle', { slot=0 })
  pl:hud_text('[Q] Grapple Hook | [Jump mid-air] Thruster Dash')
end)
studio.on('input_edge', function(pl, key)
  if not pl:alive() then return end
  if key == 'flashlight' then
    local ex, ey, ez = pl:eye_pos()
    local dx, dy, dz = pl:aim_dir()
    local hit = world.raycast(ex, ey, ez, dx, dy, dz, 30.0, pl.slot)
    if not hit then pl:chat('Too far to grapple!'); return end
    if not pl:cooldown('grapple', 2.5) then return end
    local vx, vy, vz = hit.x - ex, hit.y - ey, hit.z - ez
    local m = math.max(0.1, math.sqrt(vx*vx + vy*vy + vz*vz))
    pl:set_vel(vx/m * 0.52, vy/m * 0.52, vz/m * 0.52 + 0.16)
    pl:play_sound('teleporter')
  elseif key == 'jump' then
    local _, _, vz = pl:vel()
    if vz and math.abs(vz) > 0.03 and pl:cooldown('airdash', 2.0) then
      local dx, dy = pl:aim_dir()
      pl:add_vel((dx or 0) * 0.18, (dy or 0) * 0.18, 0.24)
      pl:play_sound('charge')
    end
  end
end)`,
    { category: "Movement", playerCount: "2–128 Players" }
  ),

  // 6. Super Smash Halo
  makePreset(
    "super_smash_halo",
    "Smash Halo",
    "slayer",
    "Taking hits builds your Knockback % meter instead of standard death — high % launches fighters off the map!",
    ["smash", "knockback", "party"],
    (p) => {
      p.universal.teams = false;
      p.universal.scoreToWin = 20;
    },
    `-- Super Smash Halo: Knockback Percentage Meter
studio.on('player_spawn', function(pl)
  pl.data.pct = 0
  pl:set_max_vitality(4.0, 0.0)
  pl:hud_text('Damage: 0% | Hit enemies to launch them!')
end)
studio.on('damage_pre', function(ev)
  local v, a = ev.victim, ev.attacker
  if not v or not a or v == a then return end
  v.data.pct = (v.data.pct or 0) + math.floor(ev.multiplier * 18)
  local force = 0.14 + (v.data.pct / 100.0) * 0.55
  local ax, ay = a:pos()
  local vx, vy = v:pos()
  if ax and vx then
    local dx, dy = vx - ax, vy - ay
    local m = math.max(0.2, math.sqrt(dx*dx + dy*dy))
    v:add_vel(dx/m * force, dy/m * force, 0.18 + (v.data.pct / 280.0))
  end
  v:hud_text(string.format('SMASH DAMAGE: %d%%!', v.data.pct))
  ev.multiplier = 0.05
end)`,
    { category: "Party", playerCount: "2–128 Players" }
  ),

  // 7. One in the Chamber Deluxe
  makePreset(
    "one_in_chamber",
    "1 in Chambr",
    "slayer",
    "1-bullet lethal M6D Pistol + fatal melee. Every kill grants +1 round directly into the magazine!",
    ["chamber", "pistol", "classic"],
    (p) => {
      p.universal.teams = false;
      p.universal.scoreToWin = 20;
      p.universal.noShields = true;
      p.options.noMapWeapons = true;
    },
    `-- One in the Chamber Deluxe
studio.on('player_spawn', function(pl)
  pl.data.streak = 0
  pl:strip_weapons()
  pl:give_grenades(0, 0)
  pl:give_weapon('pistol', { slot=2, clip=1, reserve=0 })
  pl:set_allow_pickups(false)
  pl:set_max_vitality(1.0, 0.0)
  pl:hud_text('1 Bullet | Instakill Pistol & Melee')
end)
studio.on('damage_pre', function(ev)
  if ev.attacker and ev.attacker ~= ev.victim then ev.multiplier = 5.0 end
end)
studio.on('kill', function(k, v)
  if not k or k == v or not k:alive() then return end
  k.data.streak = (k.data.streak or 0) + 1
  local clip = k:ammo()
  k:set_ammo((clip or 0) + 1, 0)
  k:hud_text(string.format('+1 Round! Streak: %d', k.data.streak))
end)`,
    { category: "Classic", playerCount: "2–128 Players" }
  ),

  // 8. Custom 16-Rung Gun Game Ladder
  makePreset(
    "gun_game_ladder",
    "Gun Game",
    "gun_game",
    "16-rung reverse progression Gun Game powered by Lua: melee kills demote victims; Oddball Skull kill wins!",
    ["gun_game", "ladder", "ffa"],
    (p) => {
      p.universal.teams = false;
      p.universal.scoreToWin = 16;
      p.options.noMapWeapons = true;
    },
    `-- Custom 16-Rung Gun Game Ladder
local LADDER = {
  'rocket_launcher','sniper_rifle','shotgun','assault_rifle',
  'plasma_rifle','needler','plasma_pistol','pistol',
  'shotgun','sniper_rifle','needler','plasma_rifle',
  'assault_rifle','plasma_pistol','pistol','oddball_skull'
}
local function equip_tier(pl)
  local t = math.max(1, math.min(#LADDER, pl.data.tier or 1))
  pl.data.tier = t
  pl:strip_weapons()
  pl:give_weapon(LADDER[t], { slot=2 })
  pl:set_allow_pickups(false)
  pl:hud_text(string.format('Tier %d/%d: %s', t, #LADDER, LADDER[t]))
end
studio.on('player_spawn', function(pl)
  pl.data.tier = pl.data.tier or 1
  equip_tier(pl)
end)
studio.on('kill', function(k, v, melee)
  if v and melee and k and k ~= v and (v.data.tier or 1) > 1 then
    v.data.tier = v.data.tier - 1
    match.broadcast(k.name .. ' HUMILIATED ' .. v.name .. '! (-1 Tier)')
  end
  if not k or k == v then return end
  k.data.tier = (k.data.tier or 1) + 1
  if k.data.tier > #LADDER then
    match.broadcast(k.name .. ' COMPLETED THE LADDER!')
    match.end_game()
  else
    equip_tier(k)
  end
end)`,
    { category: "Classic", playerCount: "2–128 Players" }
  ),

  // 9. CS:GO Search & Destroy + Economy
  makePreset(
    "csgo_economy",
    "CS:GO S&D",
    "team_slayer",
    "1-life tactical rounds, !buy cash economy, A/B Bomb Sites with hold-[E] plant/defuse, native countdown, halftime swap.",
    ["tactical", "bomb_defusal", "economy"],
    (p) => {
      p.universal.scoreToWin = 10;
      p.options.noMapWeapons = true;
      p.universal.radar = false;
    },
    `-- CS:GO Search & Destroy + Cash Economy (Pure Lua)
local SHOP = {
  pistol={cost=300,weap='pistol'}, ar={cost=900,weap='assault_rifle'},
  shotgun={cost=1200,weap='shotgun'}, sniper={cost=1800,weap='sniper_rifle'},
  rockets={cost=2800,weap='rocket_launcher'}, os={cost=1000,os=true}
}
local round_num, phase, phase_end, halftime_done, round_ending = 0, 'idle', 0, false, false
local planted, plant_end, site_pos, defuse_prog = false, 0, nil, 0
local atk_team = 0

local function reset_round()
  round_num = round_num + 1
  round_ending = false
  planted, defuse_prog = false, 0
  if round_num == 8 and not halftime_done then
    halftime_done = true
    atk_team = 1 - atk_team
    match.swap_teams()
    match.broadcast('HALFTIME! Teams swapped sides!')
  end
  phase = 'buy'
  phase_end = match.seconds() + 10
  match.set_timer(10, { warn=3 })
  local ax, ay, az = map.anchor('hill_1')
  site_pos = { x=ax, y=ay, z=az }
  world.clear_props()
  local cat = map.scenery_catalog()
  local f = world.spawn_prop((cat[1] and cat[1].tag) or 'crate', ax, ay, az, 0, 1.0)
  if f then world.navpoint(0, f, { team='all', icon=0 }) end
  for _, pl in ipairs(world.players()) do
    pl.data.elim = false
    pl.data.cash = math.min(6000, pl.data.cash or 800)
    if pl:alive() then pl:freeze(true) end
  end
  match.broadcast(string.format('Round %d Buy Phase (10s) | Type !shop or !buy <item>', round_num))
end

studio.on('match_start', reset_round)
studio.on('player_join', function(pl) pl.data.cash = 800 end)
studio.on('player_pre_spawn', function(pl) return phase ~= 'live' or not pl.data.elim end)
studio.on('player_spawn', function(pl)
  pl.data.elim = false
  pl:hud_text(string.format('$%d | %s | Hold [E] at Bomb Site', pl.data.cash or 800,
    pl:team() == atk_team and 'ATTACKERS' or 'DEFENDERS'))
end)
studio.on('kill', function(k, v)
  if v and phase == 'live' then v.data.elim = true end
  if k and k ~= v then k.data.cash = math.min(6000, (k.data.cash or 800) + 300) end
end)
studio.on('input_edge', function(pl, key)
  if key ~= 'action' or phase ~= 'live' or not site_pos or not pl:alive() then return end
  local px, py, pz = pl:pos()
  if vec_dist(px, py, pz, site_pos.x, site_pos.y, site_pos.z) > 4.5 then return end
  if not planted and pl:team() == atk_team then
    planted = true
    plant_end = match.seconds() + 35
    match.set_timer(35, { warn=10 })
    match.broadcast('BOMB HAS BEEN PLANTED! (35s fuse)')
  elseif planted and pl:team() ~= atk_team and not round_ending then
    defuse_prog = defuse_prog + 1
    pl:hud_text(string.format('Defusing... (%d/3 taps)', defuse_prog))
    if defuse_prog >= 3 then
      round_ending = true
      match.end_round(1 - atk_team, 'Bomb Defused')
      timer.after(1.5, reset_round)
    end
  end
end)
studio.on('chat', function(pl, msg)
  local lc = string.lower(msg)
  if lc == '!cash' then pl:chat('$' .. (pl.data.cash or 0)); return true end
  if lc == '!shop' then pl:chat('!buy pistol($300) ar($900) shotgun($1200) sniper($1800) os($1000)'); return true end
  if string.sub(lc, 1, 5) == '!buy ' then
    local it = SHOP[string.sub(lc, 6)]
    if not it then pl:chat('Unknown item'); return true end
    if (pl.data.cash or 0) < it.cost then pl:chat('Insufficient cash'); return true end
    pl.data.cash = pl.data.cash - it.cost
    if it.weap then pl:give_weapon(it.weap, { slot=2 }) elseif it.os then pl:set_shields(2.0) end
    pl:chat('Purchased! $' .. pl.data.cash .. ' left')
    return true
  end
end)
timer.every(1.0, function()
  if round_ending then return end
  local now = match.seconds()
  if phase == 'buy' and now >= phase_end then
    phase = 'live'; phase_end = now + 115; match.set_timer(115, { warn=15 })
    for _, pl in ipairs(world.players()) do pl:freeze(false) end
    match.broadcast('LIVE! Plant or eliminate the enemy!')
  elseif phase == 'live' then
    if planted and now >= plant_end then
      round_ending = true
      if site_pos then world.aoe_damage(site_pos.x, site_pos.y, site_pos.z, 18, 2.5) end
      match.end_round(atk_team, 'Bomb Detonated'); timer.after(1.5, reset_round)
    elseif now >= phase_end and not planted then
      round_ending = true
      match.end_round(1 - atk_team, 'Time Expired'); timer.after(1.5, reset_round)
    end
  end
end)`,
    { category: "Tactical", playerCount: "4–128 Players" }
  ),

  // 10. Freeze Tag Tactical
  makePreset(
    "freeze_tag",
    "Freeze Tag",
    "team_slayer",
    "Lethal hits freeze players into ice statues instead of dying! Teammates stand near a frozen ally to thaw them.",
    ["freeze_tag", "tactical", "coop"],
    (p) => {
      p.universal.scoreToWin = 5;
      p.options.timeLimit = 15;
    },
    `-- Freeze Tag Tactical (Pure Lua on lethal_damage, 128P batch-optimized)
local round_ending = false
local ft_stride = 0
studio.on('match_start', function() round_ending = false; ft_stride = 0 end)
studio.on('player_spawn', function(pl) pl.data.frozen = false; pl.data.thaw = 0; pl:freeze(false) end)
studio.on('lethal_damage', function(ev)
  local v = ev.victim
  if not v or not v:alive() or round_ending then return end
  ev.cancel = true
  if v.data.frozen then return end
  v.data.frozen = true; v.data.thaw = 0
  v:freeze(true)
  v:set_health(1.0)
  v:hud_text('FROZEN! Wait for a teammate to thaw you!')
  match.broadcast((ev.attacker and ev.attacker.name or 'Someone') .. ' FROZE ' .. v.name .. '!')
end)
timer.every(0.25, function()
  if round_ending then return end
  ft_stride = (ft_stride + 1) % 2
  local list = world.players()
  local alive_u = { [0]=0, [1]=0 }
  local frozen_u = { [0]=0, [1]=0 }
  local frozen_list, free_list = {}, {}
  for _, p in ipairs(list) do
    if p:alive() and (p:team() == 0 or p:team() == 1) then
      if p.data.frozen then
        frozen_u[p:team()] = frozen_u[p:team()] + 1
        frozen_list[#frozen_list + 1] = p
      else
        alive_u[p:team()] = alive_u[p:team()] + 1
        free_list[#free_list + 1] = p
      end
    end
  end
  local batch_all = #frozen_list <= 16
  for _, f in ipairs(frozen_list) do
    if batch_all or (f.slot % 2) == ft_stride then
      local fx, fy, fz = f:pos()
      local near = false
      local fteam = f:team()
      for _, ally in ipairs(free_list) do
        if ally:team() == fteam then
          local ax, ay, az = ally:pos()
          local dx, dy, dz = fx - ax, fy - ay, fz - az
          if (dx*dx + dy*dy + dz*dz) <= 12.25 then near = true; break end
        end
      end
      local dt = batch_all and 0.25 or 0.5
      if near then
        f.data.thaw = (f.data.thaw or 0) + dt
        f:hud_text(string.format('Thawing... %d%%', math.min(100, math.floor(f.data.thaw / 2.5 * 100))))
        if f.data.thaw >= 2.5 then
          f.data.frozen = false; f:freeze(false); f:set_shields(1.0)
          f:hud_text('THAWED! Back in the fight!')
          match.broadcast(f.name .. ' was THAWED!')
        end
      else
        f.data.thaw = 0
      end
    end
  end
  if (alive_u[0] + frozen_u[0]) > 0 and alive_u[0] == 0 and frozen_u[0] > 0 then
    round_ending = true
    match.end_round(1, 'Red Team Frozen')
    timer.after(1.5, function() round_ending = false end)
  elseif (alive_u[1] + frozen_u[1]) > 0 and alive_u[1] == 0 and frozen_u[1] > 0 then
    round_ending = true
    match.end_round(0, 'Blue Team Frozen')
    timer.after(1.5, function() round_ending = false end)
  end
end)`,
    { category: "Tactical", playerCount: "4–128 Players" }
  ),

  // 11. VIP Escort & Extraction
  makePreset(
    "vip_escort",
    "VIP Escort",
    "team_slayer",
    "Protect the golden VIP! Reaching the enemy extraction zone wins for Red; eliminating the VIP wins for Blue.",
    ["vip", "escort", "tactical"],
    (p) => {
      p.universal.scoreToWin = 5;
      p.universal.friendIndicators = true;
    },
    `-- VIP Escort & Extraction
local vip_slot = nil
local round_ending = false
local function pick_vip()
  round_ending = false
  vip_slot = nil
  for _, pl in ipairs(world.players()) do
    if pl:team() == 0 then vip_slot = pl.slot; break end
  end
  for _, pl in ipairs(world.players()) do
    pl:set_nav_target(pl.slot == vip_slot)
    if pl.slot == vip_slot then
      pl:set_max_vitality(1.5, 2.0); pl:set_scale(1.12)
      pl:hud_text('YOU ARE THE VIP! Reach the Extraction Zone!')
      world.navpoint(0, pl, { team='all', icon=0 })
    end
  end
end
studio.on('match_start', pick_vip)
studio.on('player_spawn', function(pl)
  if not vip_slot and pl:team() == 0 then pick_vip() end
  if pl.slot == vip_slot then pl:set_max_vitality(1.5, 2.0); pl:set_scale(1.12) end
end)
studio.on('kill', function(k, v)
  if v and v.slot == vip_slot and not round_ending then
    round_ending = true
    match.end_round(1, 'VIP Assassinated!')
    timer.after(1.5, pick_vip)
  end
end)
timer.every(0.5, function()
  if not vip_slot or round_ending then return end
  local vip = world.player(vip_slot)
  if not vip or not vip:alive() then return end
  local vx, vy, vz = vip:pos()
  local ex, ey, ez = map.anchor('blue_base')
  if vec_dist(vx, vy, vz, ex, ey, ez) <= 4.0 then
    round_ending = true
    match.end_round(0, 'VIP Extracted Safely!')
    timer.after(1.5, pick_vip)
  end
end)`,
    { category: "Tactical", playerCount: "4–128 Players" }
  ),

  // 12. Squad Classes RPG
  makePreset(
    "squad_classes",
    "Squad RPG",
    "team_slayer",
    "5 selectable RPG classes (!class scout|heavy|sniper|medic|ghost) each with a unique [Q] active ability!",
    ["classes", "rpg", "abilities"],
    (p) => {
      p.universal.scoreToWin = 50;
      p.options.noMapWeapons = true;
    },
    `-- Squad Classes RPG + Active [Q] Abilities
local CLASSES = {
  scout  = { spd=1.32, hp=0.9, sh=0.8, pri='shotgun', sec='pistol', desc='[Q] Speed Dash' },
  heavy  = { spd=0.86, hp=1.5, sh=2.0, pri='rocket_launcher', sec='assault_rifle', desc='[Q] Overshield Pulse' },
  sniper = { spd=1.0,  hp=0.9, sh=1.0, pri='sniper_rifle', sec='pistol', desc='[Q] Brief Camo' },
  medic  = { spd=1.08, hp=1.1, sh=1.2, pri='plasma_rifle', sec='pistol', desc='[Q] AoE Team Heal' },
  ghost  = { spd=1.18, hp=0.8, sh=0.6, pri='needler', sec='plasma_pistol', desc='[Q] Blink Forward' },
}
local function apply_cls(pl, cid)
  local c = CLASSES[cid] or CLASSES.scout
  pl.data.cls = cid
  pl:set_speed(c.spd); pl:set_max_vitality(c.hp, c.sh)
  pl:strip_weapons(); pl:give_weapon(c.pri, {slot=2}); pl:give_weapon(c.sec, {slot=0})
  pl:hud_text('Class: ' .. string.upper(cid) .. ' | ' .. c.desc .. ' | !classes')
end
studio.on('player_spawn', function(pl) apply_cls(pl, pl.data.cls or 'scout') end)
studio.on('chat', function(pl, msg)
  local lc = string.lower(msg)
  if lc == '!classes' or lc == '!class' then
    pl:chat('Classes: !class scout | heavy | sniper | medic | ghost'); return true
  end
  if string.sub(lc, 1, 7) == '!class ' then
    local cid = string.sub(lc, 8)
    if CLASSES[cid] then apply_cls(pl, cid); return true end
  end
end)
studio.on('input_edge', function(pl, key)
  if key ~= 'flashlight' or not pl:alive() then return end
  local cid = pl.data.cls or 'scout'
  local ok, rem = pl:cooldown('cls_q', 10.0)
  if not ok then pl:chat(string.format('Ability cooldown %.1fs', rem)); return end
  if cid == 'scout' then
    local dx, dy = pl:aim_dir(); pl:add_vel((dx or 0)*0.4, (dy or 0)*0.4, 0.14)
  elseif cid == 'heavy' then
    pl:set_shields(2.5)
  elseif cid == 'sniper' then
    pl:set_camo(1.0); timer.after(4.0, function() if pl:alive() then pl:set_camo(0) end end)
  elseif cid == 'medic' then
    local mx, my, mz = pl:pos()
    for _, a in ipairs(world.players()) do
      if a:alive() and a:team() == pl:team() then
        local ax, ay, az = a:pos()
        if vec_dist(mx, my, mz, ax, ay, az) <= 6.0 then a:set_health(1.5); a:set_shields(1.5) end
      end
    end
  elseif cid == 'ghost' then
    local x, y, z = pl:pos(); local dx, dy = pl:aim_dir()
    pl:set_pos(x + (dx or 0)*5.0, y + (dy or 0)*5.0, z + 0.4)
  end
  pl:play_sound('charge')
end)`,
    { category: "Tactical", playerCount: "2–128 Players" }
  ),

  // 13. Alpha Infection & Last Man Standing
  makePreset(
    "alpha_infection",
    "Alpha Inf",
    "infection",
    "Strong Alpha Zombies ([Q] leap impulse), automatic infection conversions, and buffed Last Man Standing survivor.",
    ["infection", "zombies", "survival"],
    (p) => {
      p.universal.scoreToWin = 50;
      p.universal.radar = true;
    },
    `-- Alpha Infection + Last Man Standing
local seeded = false
local round_ending = false
local function apply_loadout(pl)
  pl.data.role = pl.data.role or 'survivor'
  local role = pl.data.role
  pl:strip_weapons()
  if role == 'alpha' then
    pl:set_team(1); pl:set_scale(1.18); pl:set_speed(1.38); pl:set_max_vitality(1.8, 0.5)
    pl:give_weapon('oddball_skull', { slot=2 }); pl:hud_text('ALPHA ZOMBIE | [Q] Leap')
  elseif role == 'infected' then
    pl:set_team(1); pl:set_scale(1.0); pl:set_speed(1.25); pl:set_max_vitality(1.0, 0.0)
    pl:give_weapon('oddball_skull', { slot=2 }); pl:hud_text('INFECTED | Hunt Survivors!')
  elseif role == 'lms' then
    pl:set_team(0); pl:set_scale(1.05); pl:set_speed(1.15); pl:set_max_vitality(1.5, 2.0)
    pl:give_weapon('shotgun', { slot=2 }); pl:give_weapon('rocket_launcher', { slot=0 })
    pl:set_nav_target(true); pl:hud_text('LAST MAN STANDING!')
  else
    pl:set_team(0); pl:set_scale(1.0); pl:set_speed(1.0); pl:set_max_vitality(1.0, 1.0)
    pl:give_weapon('shotgun', { slot=2 }); pl:give_weapon('pistol', { slot=0 })
  end
end
local function seed_infection()
  seeded = false; round_ending = false
  for _, p in ipairs(world.players()) do p.data.role = 'survivor'; apply_loadout(p) end
  timer.after(8.0, function()
    local list = world.players()
    if #list >= 2 and not seeded then
      seeded = true
      local alpha = list[math.random(1, #list)]
      alpha.data.role = 'alpha'; apply_loadout(alpha)
      match.broadcast(alpha.name .. ' is the ALPHA ZOMBIE!')
    end
  end)
end
studio.on('match_start', seed_infection)
studio.on('player_join', function(pl) pl.data.role = pl.data.role or 'survivor' end)
studio.on('player_spawn', apply_loadout)
studio.on('input_edge', function(pl, key)
  if key == 'flashlight' and pl.data.role == 'alpha' and pl:alive() and pl:cooldown('leap', 5.0) then
    local dx, dy = pl:aim_dir(); pl:add_vel((dx or 0)*0.36, (dy or 0)*0.36, 0.25)
  end
end)
studio.on('kill', function(k, v)
  if not seeded or round_ending or not v then return end
  if (v.data.role or 'survivor') == 'survivor' or v.data.role == 'lms' then
    v.data.role = 'infected'; v:set_team(1); match.broadcast(v.name .. ' was INFECTED!')
    local surv = {}
    for _, p in ipairs(world.players()) do
      local r = p.data.role or 'survivor'
      if r == 'survivor' or r == 'lms' then table.insert(surv, p) end
    end
    if #surv == 1 and surv[1].data.role ~= 'lms' then
      surv[1].data.role = 'lms'; apply_loadout(surv[1])
      match.broadcast(surv[1].name .. ' is the LAST MAN STANDING!')
    elseif #surv == 0 then
      round_ending = true
      match.end_round(1, 'All Survivors Infected')
      timer.after(1.5, seed_infection)
    end
  end
end)`,
    { category: "Party", playerCount: "3–128 Players" }
  ),

  // 14. Juggernaut Titan Boss
  makePreset(
    "juggernaut_titan",
    "Titan Boss",
    "slayer",
    "The Juggernaut grows to 1.4x scale with Overshield + Fuel Rod Gun + Target Navpoint! Killing the Titan claims the crown.",
    ["juggernaut", "boss", "scale"],
    (p) => {
      p.universal.teams = false;
      p.universal.scoreToWin = 25;
      p.engine.slayer.killInOrder = true;
    },
    `-- Juggernaut Titan Boss (1.4x Scaled Boss)
local jug_slot = nil
local function make_jug(pl)
  jug_slot = pl.slot
  for _, o in ipairs(world.players()) do
    local is_j = (o.slot == jug_slot)
    o:set_nav_target(is_j)
    if not is_j and o:alive() then o:set_scale(1.0); o:set_speed(1.0) end
  end
  if pl:alive() then
    pl:set_scale(1.42); pl:set_speed(0.92); pl:set_max_vitality(1.8, 2.5)
    pl:strip_weapons(); pl:give_weapon('fuel_rod', { slot=2 }); pl:give_weapon('shotgun', { slot=0 })
    pl:hud_text('YOU ARE THE JUGGERNAUT TITAN!')
  end
  match.broadcast(pl.name .. ' is the new JUGGERNAUT TITAN!')
end
studio.on('player_spawn', function(pl)
  if not jug_slot then make_jug(pl)
  elseif pl.slot == jug_slot then make_jug(pl)
  else pl:set_scale(1.0); pl:hud_text('Hunt the 1.4x Juggernaut Titan!') end
end)
studio.on('kill', function(k, v)
  if v and v.slot == jug_slot and k and k ~= v then
    k:add_score(2); make_jug(k)
  end
end)`,
    { category: "Classic", playerCount: "3–128 Players" }
  ),

  // 15. Horde Zombies & Mystery Box
  makePreset(
    "horde_mystery_box",
    "Horde Box",
    "team_slayer",
    "Works with OpenCE Bots or PvP teams! Earn cash per kill and press [E] near Map Center Mystery Box for random weapons.",
    ["horde", "mystery_box", "bots"],
    (p) => {
      p.universal.scoreToWin = 75;
      p.options.noMapWeapons = true;
    },
    `-- Horde Cash + Mystery Box at Map Center
local wave = 1
studio.on('match_start', function()
  local cx, cy, cz = map.anchor('map_center')
  local cat = map.scenery_catalog()
  local b = world.spawn_prop((cat[1] and cat[1].tag) or 'crate', cx, cy, cz, 0, 1.1)
  if b then world.navpoint(0, b, { team='all', icon=0 }) end
  match.broadcast('MYSTERY BOX READY at Map Center! Cost: $500 ([E])')
end)
studio.on('player_join', function(pl) pl.data.cash = 500 end)
studio.on('player_spawn', function(pl) pl:hud_text(string.format('Wave %d | Cash: $%d | [E] Mystery Box ($500)', wave, pl.data.cash or 500)) end)
studio.on('kill', function(k, v)
  if k and k ~= v then
    k.data.cash = (k.data.cash or 500) + 250
    if k:score() > 0 and k:score() % 10 == 0 then wave = wave + 1; match.broadcast('WAVE ' .. wave .. ' BEGINS!') end
    k:hud_text(string.format('Wave %d | Cash: $%d | [E] Mystery Box ($500)', wave, k.data.cash))
  end
end)
studio.on('input_edge', function(pl, key)
  if key ~= 'action' or not pl:alive() then return end
  local cx, cy, cz = map.anchor('map_center')
  local px, py, pz = pl:pos()
  if vec_dist(px, py, pz, cx, cy, cz) <= 4.0 then
    if (pl.data.cash or 0) < 500 then pl:chat('Mystery Box costs $500!'); return end
    pl.data.cash = pl.data.cash - 500
    pl:give_weapon('random', { slot=2 })
    pl:play_sound('teleporter')
    pl:hud_text('Mystery Box rolled! Cash: $' .. pl.data.cash)
  end
end)`,
    { category: "PvE / Bots", playerCount: "1–8 Co-op / Bots" }
  ),

  // 16. Crazy King Chaos Hills
  makePreset(
    "crazy_king_chaos",
    "Chaos King",
    "king",
    "Moving King of the Hill where a global Chaos Mutator shuffles every 30s (Mini Spartans, Moon Gravity, Vampirism, Titans)!",
    ["koth", "chaos", "mutators"],
    (p) => {
      p.universal.teams = false;
      p.universal.scoreToWin = 120;
      p.engine.king.movingHill = true;
      p.engine.king.multiHill = 3;
    },
    `-- Crazy King Chaos Hills (Shuffles every 30s)
local MODES = { 'MINI SPARTANS (0.55x)', 'MOON GRAVITY (0.35x)', 'VAMPIRIC FRENZY', 'TURBO SPEED (1.5x)', 'GIANT TITANS (1.4x)' }
local cur = 1
local function apply_chaos_player(pl)
  pl:set_scale(cur == 1 and 0.55 or (cur == 5 and 1.4 or 1.0))
  pl:set_speed(cur == 4 and 1.5 or 1.0)
  pl:hud_text('CHAOS HILL: ' .. MODES[cur])
end
local function apply_chaos()
  world.set_gravity(cur == 2 and 0.35 or 1.0)
  for _, pl in ipairs(world.players()) do
    apply_chaos_player(pl)
  end
end
studio.on('match_start', function() match.set_timer(30, { warn=5 }); apply_chaos() end)
studio.on('player_spawn', apply_chaos_player)
studio.on('kill', function(k, v)
  if cur == 3 and k and k ~= v and k:alive() then k:set_shields(math.min(2.0, k:shields() + 0.8)) end
end)
timer.every(30.0, function()
  cur = (cur % #MODES) + 1
  match.set_timer(30, { warn=5 })
  match.broadcast('CHAOS SHIFT: ' .. MODES[cur] .. '!')
  apply_chaos()
end)`,
    { category: "Party", playerCount: "2–128 Players" }
  ),

  // 17. Oddball Hot Potato
  makePreset(
    "oddball_hot_potato",
    "Hot Potato",
    "oddball",
    "Hold the Oddball Skull for points — but every 15s the Hot Potato ticks down to an AoE explosion unless dropped!",
    ["oddball", "hot_potato", "party"],
    (p) => {
      p.universal.teams = false;
      p.universal.scoreToWin = 60;
      p.engine.oddball.speedWithBall = "fast";
    },
    `-- Oddball Hot Potato
timer.every(1.0, function()
  for _, pl in ipairs(world.players()) do
    if pl:alive() then
      local w = pl:active_weapon()
      if string.find(string.lower(w), 'ball', 1, true) then
        pl.data.fuse = (pl.data.fuse or 15) - 1
        pl:hud_text(string.format('HOT POTATO FUSE: %ds!!', pl.data.fuse))
        if pl.data.fuse <= 3 then pl:play_sound('beep'); pl:screen_flash(1, 0.2, 0.1, 0.4, 0.2) end
        if pl.data.fuse <= 0 then
          local x, y, z = pl:pos()
          world.aoe_damage(x, y, z, 6.0, 2.0, pl.slot)
          pl:kill()
          pl.data.fuse = 15
        end
      else
        pl.data.fuse = 15
      end
    end
  end
end)`,
    { category: "Party", playerCount: "2–128 Players" }
  ),

  // 18. Turbo Kart Race
  makePreset(
    "turbo_kart_race",
    "Turbo Race",
    "race",
    "Vehicle Race with [Q] Nitro Boost and Mystery Item Box powerups at checkpoints (Overshield / Speed / EMP)!",
    ["race", "vehicles", "kart"],
    (p) => {
      p.universal.teams = false;
      p.universal.scoreToWin = 3;
      p.universal.vehicleSet = "warthog";
      p.engine.race.raceType = "any_order";
    },
    `-- Turbo Kart Race ([Q] Nitro Boost)
studio.on('player_spawn', function(pl)
  pl:hud_text('[Q] Nitro Boost | Checkpoints roll Mystery Items!')
end)
studio.on('input_edge', function(pl, key)
  if key == 'flashlight' and pl:alive() and pl:cooldown('nitro', 8.0) then
    local dx, dy = pl:aim_dir()
    pl:add_vel((dx or 0)*0.45, (dy or 0)*0.45, 0.05)
    pl:set_speed(1.55)
    pl:play_sound('charge')
    pl:hud_text('NITRO BOOST!')
    timer.after(3.0, function() if pl:alive() then pl:set_speed(1.0) end end)
  end
end)`,
    { category: "Movement", playerCount: "2–128 Players" }
  ),

  // 19. Tactical CTF Fortifications
  makePreset(
    "tactical_ctf_forts",
    "Fort CTF",
    "ctf",
    "Stock CTF upgraded with synced Forge cover crates around Red & Blue bases plus [Q] tactical sprint burst.",
    ["ctf", "forge", "fortifications"],
    (p) => {
      p.universal.scoreToWin = 3;
      p.engine.ctf.flagAtHomeToScore = true;
    },
    `-- Tactical CTF with Stock-Map Forge Base Cover
studio.on('match_start', function()
  local cat = map.scenery_catalog()
  if #cat == 0 then return end
  local tag = cat[1].tag
  for _, anchorName in ipairs({'red_base', 'blue_base'}) do
    local bx, by, bz = map.anchor(anchorName)
    world.spawn_prop(tag, bx + 4.0, by, bz, 0, 1.0)
    world.spawn_prop(tag, bx - 4.0, by, bz, 3.14, 1.0)
  end
  match.broadcast('FORT CTF: Tactical Forge cover deployed at both bases!')
end)
studio.on('input_edge', function(pl, key)
  if key == 'flashlight' and pl:alive() and pl:cooldown('sprint', 9.0) then
    pl:set_speed(1.38); pl:hud_text('SPRINT BURST!')
    timer.after(3.0, function() if pl:alive() then pl:set_speed(1.0) end end)
  end
end)`,
    { category: "Tactical", playerCount: "4–128 Players" }
  ),
  ...buildExpandedPresets(makePreset),
  ...buildMassive128Presets(makePreset),
];

export const COMMUNITY_LIBRARY_SEED: CommunityCatalogEntry[] = STARTER_PRESETS.map((p) => ({
  id: p.meta.id,
  project: p,
}));
