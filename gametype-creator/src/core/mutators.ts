import type { MutatorBrickConfig } from "./schema";

export interface MutatorParamSpec {
  key: string;
  label: string;
  type: "number" | "boolean" | "string";
  min?: number;
  max?: number;
  step?: number;
}

export interface MutatorBrickDefinition {
  id: string;
  label: string;
  category: "Movement" | "Combat" | "World" | "Camera & Scale";
  description: string;
  defaultParams: Record<string, number | boolean | string>;
  paramSpecs: MutatorParamSpec[];
  generateLua: (params: Record<string, number | boolean | string>) => string;
}

const n = (p: Record<string, number | boolean | string>, k: string, fb: number) =>
  typeof p[k] === "number" ? (p[k] as number) : fb;
const b = (p: Record<string, number | boolean | string>, k: string, fb: boolean) =>
  typeof p[k] === "boolean" ? (p[k] as boolean) : fb;
const s = (p: Record<string, number | boolean | string>, k: string, fb: string) =>
  typeof p[k] === "string" ? (p[k] as string) : fb;
const luaQuote = (v: string) =>
  `"${v.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\r?\n/g, " ")}"`;

export const MUTATOR_CATALOG: MutatorBrickDefinition[] = [
  {
    id: "grapple_hook",
    label: "Grappling Hook ([Q] Flashlight)",
    category: "Movement",
    description: "Raycast any world surface or object with [Q] and zip toward the anchor with upward lift.",
    defaultParams: { range: 24, pullSpeed: 0.45, cooldown: 3.5 },
    paramSpecs: [
      { key: "range", label: "Max Range (world units)", type: "number", min: 6, max: 60, step: 1 },
      { key: "pullSpeed", label: "Launch Impulse", type: "number", min: 0.15, max: 1.2, step: 0.05 },
      { key: "cooldown", label: "Cooldown (sec)", type: "number", min: 0.5, max: 20, step: 0.5 },
    ],
    generateLua: (p) => `-- [Brick] Grappling Hook
studio.on('input_edge', function(pl, key)
  if key ~= 'flashlight' or not pl:alive() then return end
  local ex, ey, ez = pl:eye_pos()
  local dx, dy, dz = pl:aim_dir()
  if not ex or not dx then return end
  local hit = world.raycast(ex, ey, ez, dx, dy, dz, ${n(p, "range", 24)}, pl.slot)
  if not hit then
    pl:chat('Grapple out of range!')
    return
  end
  local ok, rem = pl:cooldown('brick_grapple', ${n(p, "cooldown", 3.5)})
  if not ok then
    pl:hud_text(string.format('Grapple cooldown: %.1fs', rem))
    return
  end
  local vx, vy, vz = hit.x - ex, hit.y - ey, hit.z - ez
  local mag = math.max(0.1, math.sqrt(vx*vx + vy*vy + vz*vz))
  local spd = ${n(p, "pullSpeed", 0.45)}
  pl:set_vel(vx / mag * spd, vy / mag * spd, (vz / mag * spd) + 0.14)
  pl:play_sound('teleporter')
  pl:hud_text('GRAPPLE LAUNCH!')
end)`,
  },
  {
    id: "double_jump",
    label: "Air Dash / Double Jump ([Jump])",
    category: "Movement",
    description: "Press Jump again mid-air for a forward thruster boost with zero custom map physics edits.",
    defaultParams: { boostZ: 0.24, forwardPush: 0.16, cooldown: 2.5 },
    paramSpecs: [
      { key: "boostZ", label: "Vertical Thrust", type: "number", min: 0.08, max: 0.6, step: 0.02 },
      { key: "forwardPush", label: "Forward Boost", type: "number", min: 0, max: 0.5, step: 0.02 },
      { key: "cooldown", label: "Air Cooldown (sec)", type: "number", min: 0.5, max: 15, step: 0.5 },
    ],
    generateLua: (p) => `-- [Brick] Air Dash / Double Jump
studio.on('input_edge', function(pl, key)
  if key ~= 'jump' or not pl:alive() then return end
  local _, _, vz = pl:vel()
  if pl:is_airborne() or (vz and math.abs(vz) > 0.02) then
    local ok = pl:cooldown('brick_djump', ${n(p, "cooldown", 2.5)})
    if ok then
      local dx, dy = pl:aim_dir()
      pl:add_vel((dx or 0) * ${n(p, "forwardPush", 0.16)}, (dy or 0) * ${n(p, "forwardPush", 0.16)}, ${n(p, "boostZ", 0.24)})
      pl:play_sound('charge')
    end
  end
end)`,
  },
  {
    id: "shrinking_storm",
    label: "Battle Royale Storm Ring",
    category: "World",
    description: "Shrinking circular safe zone centered on map_center that damages players outside the ring.",
    defaultParams: { startRadius: 65, minRadius: 8, shrinkPerSec: 0.45, dps: 0.18 },
    paramSpecs: [
      { key: "startRadius", label: "Start Radius", type: "number", min: 15, max: 180, step: 5 },
      { key: "minRadius", label: "Final Circle Radius", type: "number", min: 3, max: 40, step: 1 },
      { key: "shrinkPerSec", label: "Shrink Speed (u/s)", type: "number", min: 0.05, max: 3, step: 0.05 },
      { key: "dps", label: "Storm Damage / sec", type: "number", min: 0.05, max: 1.5, step: 0.05 },
    ],
    generateLua: (p) => `-- [Brick] Shrinking Storm Ring
timer.every(1.0, function()
  local cx, cy, cz = map.anchor('map_center')
  local r = math.max(${n(p, "minRadius", 8)}, ${n(p, "startRadius", 65)} - match.seconds() * ${n(p, "shrinkPerSec", 0.45)})
  for _, pl in ipairs(world.players()) do
    if pl:alive() then
      local px, py = pl:pos()
      local d = math.sqrt((px - cx)^2 + (py - cy)^2)
      if d > r then
        local sh = pl:shields()
        local dmg = ${n(p, "dps", 0.18)}
        if sh > 0 then pl:set_shields(math.max(0, sh - dmg))
        else
          local hp = pl:health() - dmg
          if hp <= 0 then pl:kill() else pl:set_health(hp) end
        end
        pl:screen_flash(0.9, 0.2, 0.9, 0.45, 0.35)
        pl:hud_text(string.format('OUTSIDE RING! +%.1fu | Circle %.0fu', d - r, r))
      else
        pl:hud_text(string.format('Safe Zone %.0fu (Edge %.0fu)', r, r - d))
      end
    end
  end
end)`,
  },
  {
    id: "vampiric_kills",
    label: "Vampiric Lifesteal on Kill",
    category: "Combat",
    description: "Every kill restores shields & health to the killer and flashes an emerald surge.",
    defaultParams: { shieldRestore: 0.6, healthRestore: 0.4 },
    paramSpecs: [
      { key: "shieldRestore", label: "Shield Restore (0..2)", type: "number", min: 0, max: 2, step: 0.1 },
      { key: "healthRestore", label: "Health Restore (0..2)", type: "number", min: 0, max: 2, step: 0.1 },
    ],
    generateLua: (p) => `-- [Brick] Vampiric Lifesteal
studio.on('kill', function(killer, victim)
  if not killer or killer == victim or not killer:alive() then return end
  killer:set_shields(math.min(2.0, killer:shields() + ${n(p, "shieldRestore", 0.6)}))
  killer:set_health(math.min(1.5, killer:health() + ${n(p, "healthRestore", 0.4)}))
  killer:screen_flash(0.1, 0.9, 0.4, 0.35, 0.2)
end)`,
  },
  {
    id: "headshot_bonus",
    label: "SWAT Headshot Instakill",
    category: "Combat",
    description: "Any bullet headshot ignores remaining vitality for an instant elimination.",
    defaultParams: { enabledGlobal: true },
    paramSpecs: [
      { key: "enabledGlobal", label: "Global Headshot Instakill", type: "boolean" },
    ],
    generateLua: (p) => `-- [Brick] Headshot Instakill
studio.set_cheat('headshot_instakill', ${b(p, "enabledGlobal", true) ? "true" : "false"})`,
  },
  {
    id: "killstreak_drops",
    label: "Killstreak Care Packages",
    category: "Combat",
    description: "Spawns an Overshield or Rocket Launcher beside any player hitting a 3-kill streak.",
    defaultParams: { streakReq: 3, rewardTag: "overshield" },
    paramSpecs: [
      { key: "streakReq", label: "Streak Threshold", type: "number", min: 2, max: 15, step: 1 },
      { key: "rewardTag", label: "Reward Tag (overshield/rocket_launcher)", type: "string" },
    ],
    generateLua: (p) => `-- [Brick] Killstreak Care Package
studio.on('kill', function(killer, victim)
  if victim then victim.data.brick_streak = 0 end
  if not killer or killer == victim then return end
  killer.data.brick_streak = (killer.data.brick_streak or 0) + 1
  if killer.data.brick_streak % ${Math.max(1, Math.round(n(p, "streakReq", 3)))} == 0 and killer:alive() then
    local x, y, z = killer:pos()
    world.spawn(${luaQuote(s(p, "rewardTag", "overshield"))}, x, y, z + 0.6)
    match.broadcast(killer.name .. ' earned a Killstreak Supply Drop!')
  end
end)`,
  },
  {
    id: "scale_madness",
    label: "Mini Spartans / Grow on Streak",
    category: "Camera & Scale",
    description: "Start players tiny or normal, and optionally scale height + hitboxes per kill!",
    defaultParams: { baseScale: 0.65, scalePerKill: 0.12, maxScale: 1.65 },
    paramSpecs: [
      { key: "baseScale", label: "Base Spawn Scale (0.4..1.5)", type: "number", min: 0.4, max: 1.5, step: 0.05 },
      { key: "scalePerKill", label: "Scale Bonus Per Kill", type: "number", min: 0, max: 0.35, step: 0.02 },
      { key: "maxScale", label: "Max Scale Cap", type: "number", min: 0.5, max: 2.5, step: 0.05 },
    ],
    generateLua: (p) => `-- [Brick] Dynamic Player Scale
studio.on('player_spawn', function(pl)
  pl.data.scale_kills = 0
  pl:set_scale(${n(p, "baseScale", 0.65)})
end)
studio.on('kill', function(k, v)
  if not k or k == v or not k:alive() then return end
  k.data.scale_kills = (k.data.scale_kills or 0) + 1
  local sc = math.min(${n(p, "maxScale", 1.65)}, ${n(p, "baseScale", 0.65)} + k.data.scale_kills * ${n(p, "scalePerKill", 0.12)})
  k:set_scale(sc)
end)`,
  },
  {
    id: "low_gravity",
    label: "Low Gravity / Moon Physics",
    category: "World",
    description: "Adjusts Halo world gravity multiplier (0.4x Moon) and disables fall damage cleanly.",
    defaultParams: { gravityMult: 0.42, noFallDamage: true },
    paramSpecs: [
      { key: "gravityMult", label: "Gravity Multiplier", type: "number", min: 0.1, max: 2.0, step: 0.05 },
      { key: "noFallDamage", label: "Disable Fall Damage", type: "boolean" },
    ],
    generateLua: (p) => `-- [Brick] Moon Gravity
studio.on('match_start', function()
  world.set_gravity(${n(p, "gravityMult", 0.42)})
  studio.set_cheat('no_fall_damage', ${b(p, "noFallDamage", true) ? "true" : "false"})
end)`,
  },
  {
    id: "smash_knockback",
    label: "Smash Bros Knockback Impulse",
    category: "Combat",
    description: "Applies directional upward & knockback impulses on every hit based on damage.",
    defaultParams: { impulseStrength: 0.28 },
    paramSpecs: [
      { key: "impulseStrength", label: "Launch Impulse", type: "number", min: 0.05, max: 1.2, step: 0.05 },
    ],
    generateLua: (p) => `-- [Brick] Smash Knockback
studio.on('damage_pre', function(ev)
  if ev.attacker and ev.victim and ev.attacker ~= ev.victim and ev.victim:alive() then
    local ax, ay = ev.attacker:pos()
    local vx, vy = ev.victim:pos()
    if ax and vx then
      local dx, dy = vx - ax, vy - ay
      local m = math.max(0.2, math.sqrt(dx*dx + dy*dy))
      ev.victim:add_vel(dx / m * ${n(p, "impulseStrength", 0.28)}, dy / m * ${n(p, "impulseStrength", 0.28)}, 0.18)
    end
  end
end)`,
  },
  {
    id: "spawn_protection",
    label: "Spawn Protection Invulnerability",
    category: "Combat",
    description: "Grants temporary spawn invulnerability until timer expires or player fires.",
    defaultParams: { seconds: 3.0 },
    paramSpecs: [
      { key: "seconds", label: "Duration (sec)", type: "number", min: 1, max: 10, step: 0.5 },
    ],
    generateLua: (p) => `-- [Brick] Spawn Protection
studio.on('player_spawn', function(pl)
  pl.data.spawn_prot_until = match.seconds() + ${n(p, "seconds", 3.0)}
  pl:hud_text('Spawn Shield Active (${n(p, "seconds", 3.0)}s)')
end)
studio.on('weapon_fire', function(pl) pl.data.spawn_prot_until = 0 end)
studio.on('damage_pre', function(ev)
  if ev.victim and (ev.victim.data.spawn_prot_until or 0) > match.seconds() then
    ev.cancel = true
  end
end)`,
  },
  {
    id: "forge_cover_pack",
    label: "Stock-Map Midfield Forge Cover",
    category: "World",
    description: "Drops 4 synced tactical cover props around map_center automatically on match start.",
    defaultParams: { spread: 5.5, scale: 1.0 },
    paramSpecs: [
      { key: "spread", label: "Cover Offset (units)", type: "number", min: 2, max: 20, step: 0.5 },
      { key: "scale", label: "Prop Scale", type: "number", min: 0.5, max: 2.5, step: 0.1 },
    ],
    generateLua: (p) => `-- [Brick] Stock-Map Midfield Cover Pack
studio.on('match_start', function()
  local cat = map.scenery_catalog()
  if #cat == 0 then return end
  local tag = cat[1].tag
  local cx, cy, cz = map.anchor('map_center')
  local r = ${n(p, "spread", 5.5)}
  local sc = ${n(p, "scale", 1.0)}
  world.spawn_prop(tag, cx + r, cy, cz, 0.0, sc)
  world.spawn_prop(tag, cx - r, cy, cz, 3.14, sc)
  world.spawn_prop(tag, cx, cy + r, cz, 1.57, sc)
  world.spawn_prop(tag, cx, cy - r, cz, -1.57, sc)
end)`,
  },
  {
    id: "third_person_cam",
    label: "Third-Person Orbit Camera (!cam)",
    category: "Camera & Scale",
    description: "Switches spawning players to 3rd-person orbit camera with !cam chat toggle.",
    defaultParams: { defaultThirdPerson: true },
    paramSpecs: [
      { key: "defaultThirdPerson", label: "Start in 3rd Person", type: "boolean" },
    ],
    generateLua: (p) => `-- [Brick] Third-Person Camera
studio.on('player_spawn', function(pl)
  if pl.data.tp_cam == nil then pl.data.tp_cam = ${b(p, "defaultThirdPerson", true) ? "true" : "false"} end
  pl:set_camera(pl.data.tp_cam and 'third_person' or 'first_person')
end)
studio.on('chat', function(pl, msg)
  if msg == '!cam' then
    pl.data.tp_cam = not pl.data.tp_cam
    pl:set_camera(pl.data.tp_cam and 'third_person' or 'first_person')
    pl:chat('Camera: ' .. (pl.data.tp_cam and '3rd Person' or '1st Person'))
    return true
  end
end)`,
  },
  {
    id: "ground_slam",
    label: "Ground Slam Shockwave ([Crouch] in Air)",
    category: "Movement",
    description: "Press Crouch mid-air to rocket straight down and unleash an AoE shockwave on landing.",
    defaultParams: { slamSpeed: 0.85, radius: 5.5, damage: 0.85, cooldown: 5.0 },
    paramSpecs: [
      { key: "slamSpeed", label: "Downward Velocity", type: "number", min: 0.3, max: 1.5, step: 0.05 },
      { key: "radius", label: "Shockwave Radius", type: "number", min: 2, max: 14, step: 0.5 },
      { key: "damage", label: "Shockwave Damage", type: "number", min: 0.2, max: 3.0, step: 0.1 },
      { key: "cooldown", label: "Cooldown (sec)", type: "number", min: 1, max: 20, step: 0.5 },
    ],
    generateLua: (p) => `-- [Brick] Ground Slam Shockwave
studio.on('input_edge', function(pl, key)
  if key ~= 'crouch' or not pl:alive() then return end
  local _, _, vz = pl:vel()
  if vz and vz > -0.15 and math.abs(vz) > 0.025 then
    local ok = pl:cooldown('brick_slam', ${n(p, "cooldown", 5.0)})
    if ok then
      pl.data._slam_armed = match.seconds() + 3.0
      pl:set_vel(0, 0, -${n(p, "slamSpeed", 0.85)})
      pl:hud_text('GROUND SLAM!')
    end
  end
end)
studio.on('tick', function()
  for _, pl in ipairs(world.players()) do
    if pl:alive() and pl.data._slam_armed then
      if match.seconds() > pl.data._slam_armed then
        pl.data._slam_armed = nil
      else
        local _, _, vz = pl:vel()
        if vz and math.abs(vz) < 0.015 then
          pl.data._slam_armed = nil
          local px, py, pz = pl:pos()
          world.aoe_damage(px, py, pz, ${n(p, "radius", 5.5)}, ${n(p, "damage", 0.85)}, pl.slot)
          pl:play_sound('charge')
          pl:screen_flash(0.3, 0.8, 1.0, 0.3, 0.2)
        end
      end
    end
  end
end)`,
  },
  {
    id: "recoil_flight",
    label: "Weapon Recoil Flight",
    category: "Movement",
    description: "Firing weapons kicks you opposite your aim vector — rocket-jump with Shotguns & Snipers!",
    defaultParams: { kickStrength: 0.34, minAirLift: 0.12 },
    paramSpecs: [
      { key: "kickStrength", label: "Recoil Kick Power", type: "number", min: 0.08, max: 1.0, step: 0.04 },
      { key: "minAirLift", label: "Upward Lift", type: "number", min: 0, max: 0.4, step: 0.02 },
    ],
    generateLua: (p) => `-- [Brick] Weapon Recoil Flight
studio.on('weapon_fire', function(pl)
  if not pl:alive() then return end
  local dx, dy, dz = pl:aim_dir()
  if dx and dy and dz then
    local kick = ${n(p, "kickStrength", 0.34)}
    pl:add_vel(-dx * kick, -dy * kick, math.max(${n(p, "minAirLift", 0.12)}, -dz * kick * 0.85))
  end
end)`,
  },
  {
    id: "active_reload",
    label: "Gears Active Reload ([R])",
    category: "Combat",
    description: "Tap [R] again in the sweet spot (0.45s–1.0s) for instant full clip & temporary damage boost.",
    defaultParams: { dmgBoost: 1.65, buffSeconds: 5.5 },
    paramSpecs: [
      { key: "dmgBoost", label: "Active Damage Mult", type: "number", min: 1.1, max: 3.0, step: 0.05 },
      { key: "buffSeconds", label: "Buff Duration (sec)", type: "number", min: 2, max: 15, step: 0.5 },
    ],
    generateLua: (p) => `-- [Brick] Gears Active Reload
studio.on('input_edge', function(pl, key)
  if key ~= 'reload' or not pl:alive() then return end
  local now = match.seconds()
  local start = pl.data._ar_start
  if not start or (now - start) > 1.8 then
    pl.data._ar_start = now
    pl:hud_text('ACTIVE RELOAD: Tap [R] cleanly...')
  else
    local dt = now - start
    pl.data._ar_start = nil
    if dt >= 0.4 and dt <= 1.1 then
      pl:set_ammo(99, -1)
      pl:set_damage_mult(${n(p, "dmgBoost", 1.65)})
      pl:play_sound('charge')
      pl:screen_flash(0.2, 0.9, 1.0, 0.3, 0.25)
      pl:hud_text('PERFECT ACTIVE RELOAD! (${n(p, "dmgBoost", 1.65)}x DMG)')
      timer.after(${n(p, "buffSeconds", 5.5)}, function() if pl:alive() then pl:set_damage_mult(1.0) end end)
    else
      pl:play_sound('beep')
      pl:hud_text('RELOAD FUMBLED!')
    end
  end
end)`,
  },
  {
    id: "blink_teleport",
    label: "Instant Blink Teleport ([Zoom])",
    category: "Movement",
    description: "Press Zoom to blink forward through open sightlines up to your raycast range.",
    defaultParams: { range: 16, cooldown: 4.5 },
    paramSpecs: [
      { key: "range", label: "Blink Distance (units)", type: "number", min: 4, max: 35, step: 1 },
      { key: "cooldown", label: "Cooldown (sec)", type: "number", min: 1, max: 20, step: 0.5 },
    ],
    generateLua: (p) => `-- [Brick] Instant Blink Teleport
studio.on('input_edge', function(pl, key)
  if key ~= 'zoom' or not pl:alive() then return end
  local ok, rem = pl:cooldown('brick_blink', ${n(p, "cooldown", 4.5)})
  if not ok then pl:hud_text(string.format('Blink %.1fs', rem)); return end
  local ex, ey, ez = pl:eye_pos()
  local dx, dy, dz = pl:aim_dir()
  if not ex or not dx then return end
  local range = ${n(p, "range", 16)}
  local hit = world.raycast(ex, ey, ez, dx, dy, dz, range, pl.slot)
  local dist = hit and math.max(1.0, (hit.dist or range) - 1.1) or range
  pl:set_pos(ex + dx * dist, ey + dy * dist, ez + dz * dist + 0.15)
  pl:play_sound('teleporter')
  pl:screen_flash(0.3, 0.8, 1.0, 0.25, 0.18)
end)`,
  },
  {
    id: "dbno_revive",
    label: "Squad DBNO Downed & Revive ([E])",
    category: "Combat",
    description: "Fatal damage downs teammates in 3rd-person instead of killing them; allies hold/press [E] nearby to revive!",
    defaultParams: { bleedoutSec: 18, reviveRadius: 3.5 },
    paramSpecs: [
      { key: "bleedoutSec", label: "Bleedout Seconds", type: "number", min: 6, max: 45, step: 1 },
      { key: "reviveRadius", label: "Revive Radius", type: "number", min: 1.5, max: 8, step: 0.5 },
    ],
    generateLua: (p) => `-- [Brick] Squad DBNO Downed & Revive
studio.on('lethal_damage', function(ev)
  local v = ev.victim
  if not v or v.data._dbno_until or v.data._dbno_bleedout then return true end
  ev.cancel = true
  v.data._dbno_until = match.seconds() + ${n(p, "bleedoutSec", 18)}
  v:freeze(true)
  v:set_health(0.25)
  v:set_shields(0.0)
  v:set_camera('third_person')
  v:hud_text('DOWNED! Teammates press [E] nearby to REVIVE!')
  match.broadcast(v.name .. ' is DOWNED! Press [E] nearby to revive!')
end)
studio.on('player_spawn', function(pl) pl.data._dbno_until = nil; pl.data._dbno_bleedout = nil; pl:freeze(false); pl:set_camera('first_person') end)
studio.on('input_edge', function(pl, key)
  if key ~= 'action' or not pl:alive() or pl.data._dbno_until then return end
  local px, py, pz = pl:pos()
  for _, ally in ipairs(world.players()) do
    if ally ~= pl and ally:alive() and ally.data._dbno_until and ally:team() == pl:team() then
      local ax, ay, az = ally:pos()
      local d = math.sqrt((px-ax)^2 + (py-ay)^2 + (pz-az)^2)
      if d <= ${n(p, "reviveRadius", 3.5)} then
        ally.data._dbno_until = nil
        ally:freeze(false)
        ally:set_camera('first_person')
        ally:set_health(1.0)
        ally:set_shields(1.0)
        ally:play_sound('charge')
        match.broadcast(pl.name .. ' revived ' .. ally.name .. '!')
        return
      end
    end
  end
end)
timer.every(1.0, function()
  local now = match.seconds()
  for _, pl in ipairs(world.players()) do
    if pl:alive() and pl.data._dbno_until then
      local rem = math.max(0, pl.data._dbno_until - now)
      if rem <= 0 then
        pl.data._dbno_until = nil
        pl.data._dbno_bleedout = true
        pl:freeze(false)
        pl:kill()
      else
        pl:hud_text(string.format('DOWNED (%.0fs bleedout) — Call ally [E]!', rem))
      end
    end
  end
end)`,
  },
  {
    id: "build_a_crate",
    label: "Pocket Forge Barricade ([E])",
    category: "World",
    description: "Press [E] to spawn synced tactical scenery cover in front of you (recycles automatically within 24-prop cap).",
    defaultParams: { maxProps: 16, distance: 3.5, scale: 1.0, cooldown: 2.0 },
    paramSpecs: [
      { key: "maxProps", label: "Rolling Prop Pool (1..24)", type: "number", min: 2, max: 24, step: 1 },
      { key: "distance", label: "Place Distance", type: "number", min: 2, max: 10, step: 0.5 },
      { key: "scale", label: "Prop Scale", type: "number", min: 0.4, max: 2.0, step: 0.1 },
      { key: "cooldown", label: "Build Cooldown (sec)", type: "number", min: 0.5, max: 10, step: 0.5 },
    ],
    generateLua: (p) => `-- [Brick] Pocket Forge Barricade
local _fort_slots = {}
studio.on('input_edge', function(pl, key)
  if key ~= 'action' or not pl:alive() then return end
  local ok = pl:cooldown('brick_crate', ${n(p, "cooldown", 2.0)})
  if not ok then return end
  local cat = map.scenery_catalog()
  if #cat == 0 then return end
  local ex, ey, ez = pl:eye_pos()
  local dx, dy = pl:aim_dir()
  if not ex or not dx then return end
  if #_fort_slots >= ${Math.min(24, Math.max(1, Math.round(n(p, "maxProps", 16))))} then
    local old = table.remove(_fort_slots, 1)
    if old then world.delete_prop(old) end
  end
  local yaw = math.atan(dy or 0, dx or 1)
  local slot = world.spawn_prop(cat[1].tag, ex + dx * ${n(p, "distance", 3.5)}, ey + dy * ${n(p, "distance", 3.5)}, ez - 0.6, yaw, ${n(p, "scale", 1.0)})
  if slot then table.insert(_fort_slots, slot); pl:play_sound('reload') end
end)`,
  },
  {
    id: "bounty_ping_fire",
    label: "Suppressor Breach / Ping on Fire",
    category: "Combat",
    description: "Firing a weapon briefly pings your position on enemies' navpoints!",
    defaultParams: { pingSeconds: 2.5 },
    paramSpecs: [
      { key: "pingSeconds", label: "Reveal Seconds", type: "number", min: 1, max: 8, step: 0.5 },
    ],
    generateLua: (p) => `-- [Brick] Bounty Ping on Weapon Fire
local _ping_seq = 0
studio.on('weapon_fire', function(pl)
  _ping_seq = (_ping_seq % 4) + 3
  local slot = _ping_seq
  world.navpoint(slot, pl, { icon = 1 })
  timer.after(${n(p, "pingSeconds", 2.5)}, function() world.clear_navpoint(slot) end)
end)`,
  },
  {
    id: "snowball_titan",
    label: "Agar.io / Snowball Growth",
    category: "Camera & Scale",
    description: "Start small & agile; every kill scales up size, max health, and damage (up to 3.2x giant with bounty!).",
    defaultParams: { startScale: 0.6, stepScale: 0.25, maxScale: 3.0 },
    paramSpecs: [
      { key: "startScale", label: "Spawn Scale", type: "number", min: 0.4, max: 1.2, step: 0.05 },
      { key: "stepScale", label: "Growth Per Kill", type: "number", min: 0.05, max: 0.6, step: 0.05 },
      { key: "maxScale", label: "Titan Max Scale", type: "number", min: 1.4, max: 3.5, step: 0.1 },
    ],
    generateLua: (p) => `-- [Brick] Snowball Titan Scaling
studio.on('player_spawn', function(pl)
  pl.data._agar_k = 0
  pl:set_scale(${n(p, "startScale", 0.6)})
  pl:set_max_vitality(1.0, 1.0)
  pl:set_speed(1.15)
  pl:set_damage_mult(1.0)
  pl:set_nav_target(false)
end)
studio.on('kill', function(k, v)
  if not k or k == v or not k:alive() then return end
  k.data._agar_k = (k.data._agar_k or 0) + 1
  local sc = math.min(${n(p, "maxScale", 3.0)}, ${n(p, "startScale", 0.6)} + k.data._agar_k * ${n(p, "stepScale", 0.25)})
  k:set_scale(sc)
  k:set_max_vitality(sc, sc)
  k:set_damage_mult(1.0 + (sc - 1.0) * 0.4)
  k:set_speed(math.max(0.7, 1.2 - (sc - 1.0) * 0.15))
  if sc >= 2.0 then k:set_nav_target(true) end
  k:hud_text(string.format('TITAN SIZE: %.2fx', sc))
end)`,
  },
  {
    id: "floor_is_lava_brick",
    label: "Rising Floor-Is-Lava Hazard",
    category: "World",
    description: "Every second below the map's rising lava Z-plane burns shields & health fast!",
    defaultParams: { dps: 0.35, riseRate: 0.04 },
    paramSpecs: [
      { key: "dps", label: "Lava Burn / sec", type: "number", min: 0.1, max: 1.5, step: 0.05 },
      { key: "riseRate", label: "Rise Speed (u/s)", type: "number", min: 0, max: 0.25, step: 0.01 },
    ],
    generateLua: (p) => `-- [Brick] Rising Floor-Is-Lava
local _lava_z = nil
studio.on('match_start', function()
  local _, _, cz = map.anchor('map_center')
  _lava_z = (cz or 0) - 0.8
end)
timer.every(1.0, function()
  if not _lava_z then return end
  _lava_z = _lava_z + ${n(p, "riseRate", 0.04)}
  for _, pl in ipairs(world.players()) do
    if pl:alive() then
      local _, _, pz = pl:pos()
      if pz < _lava_z then
        local sh = pl:shields()
        local d = ${n(p, "dps", 0.35)}
        if sh > 0 then pl:set_shields(math.max(0, sh - d))
        else
          local hp = pl:health() - d
          if hp <= 0 then pl:kill() else pl:set_health(hp) end
        end
        pl:screen_flash(1.0, 0.3, 0.05, 0.45, 0.3)
        pl:hud_text('LAVA! Climb higher!')
      end
    end
  end
end)`,
  },
  {
    id: "body_swap_kill",
    label: "Hot-Swap Teleport on Kill",
    category: "Combat",
    description: "Killing an enemy warps you into their exact position with a teleporter flash.",
    defaultParams: { restoreShields: true },
    paramSpecs: [
      { key: "restoreShields", label: "Refill Shields on Swap", type: "boolean" },
    ],
    generateLua: (p) => `-- [Brick] Hot-Swap Teleport on Kill
studio.on('kill', function(killer, victim)
  if not killer or not victim or killer == victim or not killer:alive() then return end
  local vx, vy, vz = victim:pos()
  if vx and vy and vz then
    killer:set_pos(vx, vy, vz + 0.15)
    killer:play_sound('teleporter')
    killer:screen_flash(0.35, 0.85, 1.0, 0.35, 0.22)
    if ${b(p, "restoreShields", true) ? "true" : "false"} then killer:set_shields(math.max(killer:shields(), 1.0)) end
  end
end)`,
  },
  {
    id: "chaos_shuffle",
    label: "Musical Chairs Position Shuffle",
    category: "World",
    description: "Every N seconds, shuffles all living players' positions around the map!",
    defaultParams: { intervalSec: 25 },
    paramSpecs: [
      { key: "intervalSec", label: "Shuffle Interval (sec)", type: "number", min: 8, max: 90, step: 1 },
    ],
    generateLua: (p) => `-- [Brick] Musical Chairs Shuffle
timer.every(${n(p, "intervalSec", 25)}, function()
  local alive = {}
  local coords = {}
  for _, pl in ipairs(world.players()) do
    if pl:alive() then
      local x, y, z = pl:pos()
      if x then table.insert(alive, pl); table.insert(coords, { x=x, y=y, z=z }) end
    end
  end
  if #alive >= 2 then
    for i, pl in ipairs(alive) do
      local nxt = coords[(i % #coords) + 1]
      pl:set_pos(nxt.x, nxt.y, nxt.z + 0.15)
      pl:play_sound('teleporter')
      pl:screen_flash(0.7, 0.4, 1.0, 0.3, 0.2)
    end
    match.broadcast('MUSICAL CHAIRS SHUFFLE!')
  end
end)`,
  },
  {
    id: "bot_wave_scaler",
    label: "PvE Bot Wave Escalation",
    category: "Combat",
    description: "Periodically buffs bots.is_bot(pl.slot) health & damage as match waves climb — great with bots enabled!",
    defaultParams: { waveSec: 35, hpBonusPerWave: 0.25 },
    paramSpecs: [
      { key: "waveSec", label: "Wave Interval (sec)", type: "number", min: 15, max: 120, step: 5 },
      { key: "hpBonusPerWave", label: "Bot Vitality + / Wave", type: "number", min: 0.1, max: 1.0, step: 0.05 },
    ],
    generateLua: (p) => `-- [Brick] PvE Bot Wave Scaling
local _brick_wave = 1
timer.every(${n(p, "waveSec", 35)}, function()
  _brick_wave = _brick_wave + 1
  local vit = math.min(4.0, 1.0 + (_brick_wave - 1) * ${n(p, "hpBonusPerWave", 0.25)})
  for _, pl in ipairs(world.players()) do
    if pl:alive() and bots.is_bot(pl.slot) then
      pl:set_max_vitality(vit, vit)
      if _brick_wave % 3 == 0 then pl:set_scale(1.45); pl:set_damage_mult(1.35) end
    end
  end
  match.broadcast(string.format('BOT WAVE %d! Enemies at %.0f%% strength!', _brick_wave, vit * 100))
end)`,
  },
];

export interface MutatorComboPack {
  id: string;
  label: string;
  description: string;
  brickIds: string[];
}

export const MUTATOR_COMBO_PACKS: MutatorComboPack[] = [
  {
    id: "parkour_pack",
    label: "Parkour Pack",
    description: "Grappling Hook + Double Jump + Ground Slam + Moon Gravity",
    brickIds: ["grapple_hook", "double_jump", "ground_slam", "low_gravity"],
  },
  {
    id: "chaos_party",
    label: "Chaos Party",
    description: "Snowball Growth + Smash Knockback + Musical Chairs + Recoil Flight",
    brickIds: ["snowball_titan", "smash_knockback", "chaos_shuffle", "recoil_flight"],
  },
  {
    id: "tactical_hardcore",
    label: "Tactical Hardcore",
    description: "SWAT Headshots + Active Reload + DBNO Squad Revive + Ping on Fire",
    brickIds: ["headshot_bonus", "active_reload", "dbno_revive", "bounty_ping_fire"],
  },
  {
    id: "pve_survival",
    label: "PvE Survival",
    description: "Vampiric Kills + Pocket Forge Barricades + Bot Wave Escalation + Spawn Shield",
    brickIds: ["vampiric_kills", "build_a_crate", "bot_wave_scaler", "spawn_protection"],
  },
];

export function createDefaultMutators(): MutatorBrickConfig[] {
  return MUTATOR_CATALOG.map((def) => ({
    id: def.id,
    enabled: false,
    params: { ...def.defaultParams },
  }));
}
