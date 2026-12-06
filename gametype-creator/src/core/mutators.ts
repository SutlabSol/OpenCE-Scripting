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
  if vz and math.abs(vz) > 0.02 then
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
    world.spawn('${s(p, "rewardTag", "overshield").replace(/'/g, "")}', x, y, z + 0.6)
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
];

export function createDefaultMutators(): MutatorBrickConfig[] {
  return MUTATOR_CATALOG.map((def) => ({
    id: def.id,
    enabled: false,
    params: { ...def.defaultParams },
  }));
}
