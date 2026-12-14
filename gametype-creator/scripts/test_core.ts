import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { compileToml, decodeShareHash, encodeShareHash, parseTomlToProject, sanitizeGametypeSlug } from "../src/core/compiler";
import { LUA_API_REFERENCE, runLuaDryRun } from "../src/core/dryRun";
import { lintProject, STUDIO_CAPS } from "../src/core/linter";
import { compileEffectiveLua } from "../src/core/luaGenerator";
import { parseMapBuffer } from "../src/core/mapInspector";
import { MUTATOR_CATALOG } from "../src/core/mutators";
import { cloneProject, createBlankProject, defaultRole, STARTER_PRESETS } from "../src/core/presets";
import { translateSappLua } from "../src/core/sappTranslator";
import { STOCK_MAP_SCHEMATICS } from "../src/core/stockMaps";
import type { BaseGametype } from "../src/core/schema";

const BLANK_BASES: BaseGametype[] = [
  "slayer",
  "team_slayer",
  "ctf",
  "oddball",
  "king",
  "race",
  "swat",
  "infection",
  "gun_game",
];

for (const base of BLANK_BASES) {
  const proj = createBlankProject(base);
  const toml = compileToml(proj);
  const diags = lintProject(proj, toml);
  const errs = diags.filter((d) => d.severity === "error");
  assert.equal(errs.length, 0, `Blank ${base} had lint errors: ${JSON.stringify(errs)}`);
  assert.ok(Buffer.byteLength(toml, "utf8") <= STUDIO_CAPS.maxBytes, `Blank ${base} exceeded 256 KiB`);
  assert.ok(toml.includes("[studio]"), `Blank ${base} must emit [studio]`);
  assert.ok(toml.includes("[script]"), `Blank ${base} must emit [script]`);
  assert.ok(diags.some((d) => d.code === "LUA_SYNTAX_OK"));
  assert.ok(diags.some((d) => d.code === "LUA_V44_OK"));
}

assert.equal(STARTER_PRESETS.length, 47, "Expected 47 Lua 5.4 Studio starter presets");
assert.equal(MUTATOR_CATALOG.length, 24, "Expected 24 Tier-1 Mutator Bricks");
assert.equal(Object.keys(STOCK_MAP_SCHEMATICS).length, 8, "Expected 8 built-in stock map schematics");
assert.ok(LUA_API_REFERENCE.length >= 30, "Expected searchable API cheatsheet entries");

for (const preset of STARTER_PRESETS) {
  const toml = compileToml(preset);
  const diags = lintProject(preset, toml);
  const errs = diags.filter((d) => d.severity === "error");
  assert.equal(errs.length, 0, `Preset ${preset.meta.id} had errors: ${JSON.stringify(errs)}`);
  const dry = runLuaDryRun(compileEffectiveLua(preset), preset);
  assert.equal(dry.ok, true, `Preset ${preset.meta.id} failed dry-run: ${JSON.stringify(dry.traces.filter((t) => t.status === "error"))}`);
  assert.ok(
    !dry.traces.some((t) => t.phase === "128P Scale"),
    `Preset ${preset.meta.id} triggered unbatched 128P Scale warning!`
  );
  assert.ok(
    Buffer.byteLength(toml, "utf8") <= STUDIO_CAPS.maxBytes,
    `Preset ${preset.meta.id} exceeded 256 KiB`
  );
  assert.ok(toml.includes("[studio]"), `Preset ${preset.meta.id} missing [studio]`);
  assert.ok(toml.includes("[script]"), `Preset ${preset.meta.id} missing [script]`);
  assert.ok(!/^script_mode\s*=/m.test(toml), `Preset ${preset.meta.id} emitted invalid [studio] key script_mode`);
  assert.match(preset.meta.id, /^[A-Za-z0-9_-]{1,58}$/, `Preset ${preset.meta.id} has invalid slug ID`);
  assert.ok(!/[^\x20-\x7e]/.test(preset.meta.name), `Preset ${preset.meta.id} name is not printable ASCII`);

  const roundTrip = parseTomlToProject(toml);
  assert.equal(roundTrip.meta.name, preset.meta.name, `Round-trip name mismatch for ${preset.meta.id}`);
  assert.equal(roundTrip.base, preset.base, `Round-trip base mismatch for ${preset.meta.id}`);
  assert.equal(
    roundTrip.juggernautRole,
    preset.juggernautRole,
    `Round-trip juggernautRole mismatch for ${preset.meta.id}`
  );
  assert.equal(
    roundTrip.cheats.startingClip,
    preset.cheats.startingClip,
    `Round-trip startingClip mismatch`
  );
  assert.equal(
    roundTrip.cheats.infiniteAmmo,
    preset.cheats.infiniteAmmo,
    `Round-trip infiniteAmmo mismatch`
  );
  assert.equal(
    roundTrip.cheats.headshotInstakill,
    preset.cheats.headshotInstakill,
    `Round-trip headshotInstakill mismatch`
  );
  assert.equal(roundTrip.roles.length, preset.roles.length, `Round-trip roles length mismatch`);
  assert.equal(roundTrip.shop.length, preset.shop.length, `Round-trip shop length mismatch`);
  assert.equal(roundTrip.zones.length, preset.zones.length, `Round-trip zones length mismatch`);
  assert.equal(roundTrip.forgeProps.length, preset.forgeProps.length, `Round-trip forgeProps length mismatch`);
  assert.equal(roundTrip.triggers.length, preset.triggers.length, `Round-trip triggers length mismatch`);
  assert.equal(roundTrip.mutators.length, preset.mutators.length, `Round-trip mutators length mismatch`);
  assert.equal(roundTrip.script.mode, preset.script.mode, `Round-trip script.mode mismatch`);
  assert.equal(roundTrip.script.sappCompat, preset.script.sappCompat, `Round-trip script.sappCompat mismatch`);
}

// Mutator Bricks + Forge Props generation test
{
  const mProj = createBlankProject("slayer");
  mProj.mutators = mProj.mutators.map((m) =>
    m.id === "vampiric_kills" || m.id === "low_gravity" || m.id === "double_jump"
      ? { ...m, enabled: true }
      : m
  );
  mProj.forgeProps = [
    {
      id: "fp1",
      label: "Center Cover",
      tag: "scenery\\c_storage\\c_storage",
      anchor: "map_center",
      x: 0,
      y: 0,
      z: 0,
      yaw: 45,
      scale: 1.2,
    },
  ];
  const generated = compileEffectiveLua(mProj);
  assert.ok(generated.includes("world.set_gravity("), "Expected low_gravity brick Lua output");
  assert.ok(generated.includes(":set_health("), "Expected vampirism brick Lua output");
  assert.ok(generated.includes(":add_vel("), "Expected double_jump brick Lua output");
  assert.ok(generated.includes("world.spawn_prop("), "Expected Forge prop spawn_prop call");
  assert.ok(
    !lintProject(mProj, compileToml(mProj)).some((d) => d.severity === "error"),
    "Mutator + Forge bundle should lint cleanly"
  );
}

// SAPP Lua auto-translator test
{
  const legacySapp = `
api_version = "1.12.0.0"
function OnScriptLoad()
  register_callback(cb["EVENT_TICK"], "OnTick")
  timer(1000, "DoPulse")
end
function OnTick()
  for i = 1, 16 do
    if player_present(i) and player_alive(i) then
      local dyn = get_dynamic_player(i)
      write_float(dyn + 0xE0, 1.0)
      write_float(dyn + 0xE4, 2.0)
      say_all("Tick")
    end
  end
end
`;
  const tr = translateSappLua(legacySapp);
  assert.equal(tr.detectedSapp, true, "Should detect SAPP script conventions");
  assert.ok(tr.replacements >= 3, "Should translate timer() + write_float 0xE0/0xE4");
  assert.ok(tr.translatedLua.includes("sapp_timer("), "Expected timer() -> sapp_timer() rewrite");
  assert.ok(tr.translatedLua.includes("set_health"), "Expected 0xE0 health hint translation");
  assert.ok(tr.translatedLua.includes("set_shields"), "Expected 0xE4 shields hint translation");
}

// Import vanilla OpenCE deploy/gametypes/btb_slayer.toml
const vanillaPath = path.resolve(process.cwd(), "..", "deploy", "gametypes", "btb_slayer.toml");
const vanillaToml = fs.readFileSync(vanillaPath, "utf8");
const parsedVanilla = parseTomlToProject(vanillaToml);
assert.equal(parsedVanilla.meta.name, "BTB Slayer");
assert.equal(parsedVanilla.base, "team_slayer");
assert.equal(parsedVanilla.universal.scoreToWin, 50);

// Synthetic .map binary test: verifies scnr players (0x354), netgame_flags (0x378), and scen (0x34/0x7c) extraction
{
  const buf = new ArrayBuffer(16384);
  const v = new DataView(buf);
  const baseMem = 0x40440000;
  const idxOff = 2048;
  v.setUint8(0, "d".charCodeAt(0));
  v.setUint8(1, "a".charCodeAt(0));
  v.setUint8(2, "e".charCodeAt(0));
  v.setUint8(3, "h".charCodeAt(0));
  v.setUint32(4, 609, true);
  v.setUint32(0x10, idxOff, true);
  v.setUint32(0x14, 12000, true);
  "bloodgulch".split("").forEach((ch, idx) => v.setUint8(0x20 + idx, ch.charCodeAt(0)));

  v.setUint32(idxOff + 0x00, baseMem + 40, true);
  v.setUint32(idxOff + 0x04, 1, true);
  v.setUint32(idxOff + 0x0c, 2, true);

  const ent0 = idxOff + 40;
  v.setUint8(ent0 + 0, "r".charCodeAt(0));
  v.setUint8(ent0 + 1, "n".charCodeAt(0));
  v.setUint8(ent0 + 2, "c".charCodeAt(0));
  v.setUint8(ent0 + 3, "s".charCodeAt(0));
  v.setUint32(ent0 + 0x0c, 1, true);
  v.setUint32(ent0 + 0x14, baseMem + 0x100, true);

  const ent1 = idxOff + 40 + 32;
  v.setUint8(ent1 + 0, "n".charCodeAt(0));
  v.setUint8(ent1 + 1, "e".charCodeAt(0));
  v.setUint8(ent1 + 2, "c".charCodeAt(0));
  v.setUint8(ent1 + 3, "s".charCodeAt(0));
  v.setUint32(ent1 + 0x0c, 2, true);
  v.setUint32(ent1 + 0x10, baseMem + 0x800, true);
  v.setUint32(ent1 + 0x14, baseMem + 0x900, true);
  "scenery\\rocks\\rock_medium".split("").forEach((ch, idx) => v.setUint8(idxOff + 0x800 + idx, ch.charCodeAt(0)));
  v.setFloat32(idxOff + 0x900 + 0x04, 0.85, true);
  v.setUint32(idxOff + 0x900 + 0x34, 1, true);
  v.setUint32(idxOff + 0x900 + 0x7c, 2, true);

  const scnrOff = idxOff + 0x100;
  v.setUint32(scnrOff + 0x354, 1, true);
  v.setUint32(scnrOff + 0x358, baseMem + 0x600, true);
  v.setFloat32(idxOff + 0x600 + 0x00, 12.5, true);
  v.setFloat32(idxOff + 0x600 + 0x04, -34.25, true);
  v.setFloat32(idxOff + 0x600 + 0x08, 1.5, true);
  v.setInt16(idxOff + 0x600 + 0x10, 0, true);

  v.setUint32(scnrOff + 0x378, 1, true);
  v.setUint32(scnrOff + 0x37c, baseMem + 0x700, true);
  v.setFloat32(idxOff + 0x700 + 0x00, -5.0, true);
  v.setFloat32(idxOff + 0x700 + 0x04, 8.0, true);
  v.setFloat32(idxOff + 0x700 + 0x08, 2.0, true);
  v.setInt16(idxOff + 0x700 + 0x10, 8, true);
  v.setInt16(idxOff + 0x700 + 0x12, 1, true);

  const inspected = parseMapBuffer(buf);
  assert.equal(inspected.mapName, "bloodgulch");
  assert.equal(inspected.spawns.length, 1);
  assert.equal(inspected.flags.length, 1);
  assert.equal(inspected.scenery.length, 1);
  assert.ok(Math.abs(inspected.scenery[0].boundingRadius - 0.85) < 0.001);

  const phPreset = STARTER_PRESETS.find((p) => p.meta.id === "prop_hunt")!;
  const sparseDiags = lintProject(phPreset, compileToml(phPreset), inspected);
  assert.ok(sparseDiags.some((d) => d.code === "PROPHUNT_SPARSE_SCENERY" && d.severity === "warning"));

  const denseMap = {
    ...inspected,
    scenery: Array.from({ length: 6 }, (_, i) => ({
      tagPath: `scenery\\prop_${i}`,
      boundingRadius: 0.75,
      hasModel: true,
      hasCollision: true,
    })),
  };
  const okDiags = lintProject(phPreset, compileToml(phPreset), denseMap);
  assert.ok(okDiags.some((d) => d.code === "PROPHUNT_SCENERY_OK" && d.severity === "ok"));
}

// Linter + Lua sandbox checks
{
  const badProj = cloneProject(STARTER_PRESETS[0]);
  badProj.meta.name = "ThisNameIsWayTooLong";
  badProj.juggernautRole = "nonexistent_role";
  badProj.script = {
    mode: "custom",
    customLua: `function on_tick() os.execute("calc") coroutine.create(function() end) end end`,
    sappCompat: false,
    scriptFile: "../evil.lua",
  };
  const badDiags = lintProject(badProj, compileToml(badProj));
  assert.ok(badDiags.some((d) => d.code === "NAME_TOO_LONG" && d.severity === "error"));
  assert.ok(badDiags.some((d) => d.code === "JUGGERNAUT_ROLE_MISSING" && d.severity === "error"));
  assert.ok(badDiags.some((d) => d.code === "UNSAFE_SCRIPT_FILE" && d.severity === "error"));
  assert.ok(badDiags.some((d) => d.code === "LUA_SANDBOX_FORBIDDEN" && d.severity === "error"));
  assert.ok(badDiags.some((d) => d.code === "LUA_UNBALANCED_END" && d.severity === "error"));
  assert.ok(badDiags.some((d) => d.code === "LUA_V44_OK" && d.severity === "ok"));
}

// Regression: Triggers, Juggernaut role transfer, set_role + buy_zone, scriptFile mode, and zero set_ammo(nil,...)
{
  for (const p of STARTER_PRESETS) {
    assert.ok(!p.script.customLua.includes("set_ammo(nil,"), `Preset ${p.meta.id} had buggy set_ammo(nil, ...)`);
  }
  const tProj = createBlankProject("slayer");
  tProj.roles = [
    defaultRole({ id: "runner", label: "Runner", isDefault: true }),
    defaultRole({ id: "titan", label: "Titan", isDefault: false, speed: 1.3 }),
  ];
  tProj.juggernautRole = "titan";
  tProj.shop = [
    { id: "s1", cmd: "ammo", label: "Ammo", cost: 200, kind: "ammo", item: "ammo", amount: 1, buyZoneOnly: true },
  ];
  tProj.zones = [
    {
      id: "bz", name: "Buy Zone", map: "*", anchor: "red_base", shape: "sphere",
      x: 0, y: 0, z: 0, radius: 8, effect: "buy_zone", magnitude: 1, roleId: "", targetAnchor: "",
    },
    {
      id: "zr", name: "Role Pad", map: "*", anchor: "blue_base", shape: "sphere",
      x: 0, y: 0, z: 0, radius: 5, effect: "set_role", magnitude: 1, roleId: "titan", targetAnchor: "",
    },
  ];
  tProj.triggers = [
    {
      id: "t1", name: "Kill Bonus", enabled: true, event: "on_player_kill",
      condition: "killer_not_victim", action: "add_cash", arg1: "killer", arg2: "", intArg: 250,
    },
    {
      id: "t2", name: "Zone Enter Notice", enabled: true, event: "on_zone_enter",
      condition: "zone:bz", action: "chat_notice", arg1: "player", arg2: "Entered {zone}", intArg: 0,
    },
  ];
  const lua = compileEffectiveLua(tProj);
  assert.ok(!lua.includes("set_ammo(nil,"), "Generated Lua must not contain set_ammo(nil, ...)");
  assert.ok(lua.includes("JUG_ROLE = 'titan'"), "Expected Juggernaut transfer Lua");
  assert.ok(lua.includes("studio_player_in_buy_zone"), "Expected buy_zone enforcement Lua");
  assert.ok(lua.includes("apply_role(pl, z.role, true)"), "Expected set_role zone Lua");
  assert.ok(lua.includes("studio_eval_cond"), "Expected visual Trigger evaluator Lua");
  assert.equal(lintProject(tProj, compileToml(tProj)).filter((d) => d.severity === "error").length, 0);

  // script_file TOML emission avoids inline shadowing
  const extProj = createBlankProject("slayer");
  extProj.script.scriptFile = "scripts/custom_mode.lua";
  const extToml = compileToml(extProj);
  assert.ok(extToml.includes('file = "scripts/custom_mode.lua"'));
  assert.ok(!extToml.includes("lua = '''"));

  // Legacy partial #gt= hash normalization
  const partialB64 = Buffer.from(JSON.stringify({ meta: { id: "legacy", name: "Legacy" }, base: "ctf" }), "utf8")
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
  const decodedLegacy = decodeShareHash(`#gt=${partialB64}`);
  assert.ok(decodedLegacy !== null);
  assert.equal(decodedLegacy!.meta.name, "Legacy");
  assert.equal(decodedLegacy!.mutators.length, MUTATOR_CATALOG.length);
  assert.equal(decodedLegacy!.forgeProps.length, 0);
  assert.equal(decodedLegacy!.options.teamVehicles, "gametype");
  assert.ok(decodedLegacy!.engine.ctf.pointsPerCapture >= 5);
  assert.match(decodedLegacy!.roles[0].armorColor, /^#[0-9a-fA-F]{6}$/);
  void encodeShareHash;

  // server_rotation.c TOML rule compliance across all 9 blank templates & 19 presets
  for (const item of [...BLANK_BASES.map((b) => createBlankProject(b)), ...STARTER_PRESETS]) {
    const t = compileToml(item);
    assert.ok(!t.includes('team_vehicles = "default"'), `${item.meta.id}: invalid team_vehicles="default"`);
    assert.ok(!t.includes('vehicle_set = "warthogs"'), `${item.meta.id}: invalid vehicle_set="warthogs"`);
    assert.ok(!/speed_with_ball\s*=\s*"/.test(t), `${item.meta.id}: speed_with_ball must be integer`);
    assert.ok(!/race_type\s*=\s*"/.test(t), `${item.meta.id}: race_type must be integer`);
    if (item.base === "ctf") {
      assert.ok(/points_per_capture\s*=\s*([5-9]|[1-9]\d|100)/.test(t), `${item.meta.id}: points_per_capture must be 5..100`);
    }
  }

  // Linter checks for non-ASCII lobby name & CTF points range + grenade trigger intArg
  const asciiBad = createBlankProject("ctf");
  asciiBad.meta.name = "Bad\u00e9Name";
  asciiBad.engine.ctf.pointsPerCapture = 2;
  const asciiDiags = lintProject(asciiBad, compileToml(asciiBad));
  assert.ok(asciiDiags.some((d) => d.code === "NAME_NON_ASCII" && d.severity === "error"));
  assert.ok(asciiDiags.some((d) => d.code === "CTF_POINTS_RANGE" && d.severity === "error"));

  const nadeProj = createBlankProject("slayer");
  nadeProj.triggers = [
    {
      id: "nt", name: "Nade", enabled: true, event: "on_player_spawn",
      condition: "always", action: "give_equipment", arg1: "player", arg2: "frag", intArg: 4,
    },
  ];
  assert.ok(compileEffectiveLua(nadeProj).includes("give_grenades(4, -1)"), "Expected frag intArg=4 in Lua");

  // Hybrid mode safety check: Prop Hunt + Grapple Ability + Low Gravity + Mode Knob patch must NOT emit clobbering ROLES block
  const hyb = cloneProject(STARTER_PRESETS.find((p) => p.meta.id === "prop_hunt")!);
  hyb.presetParams.hide_seconds = 45;
  hyb.mutators = hyb.mutators.map((m) => (m.id === "low_gravity" ? { ...m, enabled: true } : m));
  hyb.abilities = [
    {
      id: "ab1",
      name: "Blink",
      enabled: true,
      key: "zoom",
      effect: "blink_teleport",
      cooldown: 4.0,
      cashCost: 0,
      power: 1.0,
      radius: 15,
      hudText: "BLINK!",
    },
  ];
  const hybLua = compileEffectiveLua(hyb);
  assert.ok(hybLua.includes("hide_seconds = 45"), "Expected Mode Knob hide_seconds = 45 patched into CFG");
  assert.ok(hybLua.includes("world.set_gravity("), "Expected Hybrid mode to stack low_gravity mutator");
  assert.ok(hybLua.includes("if key == 'zoom'"), "Expected Hybrid mode to compile Ability binding");
  assert.ok(!hybLua.includes("local DEFAULT_ROLE ="), "Hybrid mode must NOT emit default Role boilerplate when roles are uncustomized");
  assert.equal(runLuaDryRun(hybLua, hyb).ok, true, "Hybrid Prop Hunt bundle should pass Dry-Run");

  // Expanded Triggers (chips + new actions)
  const chipProj = createBlankProject("team_slayer");
  chipProj.triggers = [
    {
      id: "tc1",
      name: "Headshot Flash + Scale",
      enabled: true,
      event: "on_damage_pre",
      condition: "always",
      conditions: [
        { id: "c1", field: "is_headshot", op: "eq", value: "true" },
        { id: "c2", field: "team", op: "eq", value: "red" },
      ],
      action: "set_scale",
      arg1: "killer",
      arg2: "1.4",
      intArg: 0,
    },
  ];
  const chipLua = compileEffectiveLua(chipProj);
  assert.ok(chipLua.includes("studio.on('damage_pre'"), "Expected on_damage_pre hook");
  assert.ok(chipLua.includes("ctx.headshot == true"), "Expected is_headshot chip predicate");
  assert.ok(chipLua.includes(":set_scale(1.40)"), "Expected set_scale action");

  // Dry-run negative controls: catch bots.is_bot(pl), numeric set_camera(1), and set_ammo(nil,...)
  const brokenLua = `
studio.on('player_spawn', function(pl)
  if bots.is_bot(pl) then
    pl:set_camera(1)
    pl:set_ammo(nil, 200)
  end
end)`;
  const badDry = runLuaDryRun(brokenLua, createBlankProject("slayer"));
  assert.equal(badDry.ok, false, "Dry-run must catch bots.is_bot(pl), set_camera(1), and set_ammo(nil)");
  assert.ok(badDry.errorCount >= 3, `Expected >= 3 errors in brokenLua dry-run, got ${badDry.errorCount}`);

  // 128P Scale dry-run negative control: unbatched fast O(N^2) loop must warn
  const slow128Lua = `
timer.every(0.1, function()
  for _, a in ipairs(world.players()) do
    for _, b in ipairs(world.players()) do end
  end
end)`;
  const slowDry = runLuaDryRun(slow128Lua, createBlankProject("slayer"));
  assert.ok(
    slowDry.traces.some((t) => t.phase === "128P Scale" && t.status === "warn"),
    "Dry-run must warn on unbatched fast O(N^2) world.players() loop"
  );

  // v0.9.1 Bug-sweep regressions
  assert.equal(sanitizeGametypeSlug("  My Mode! (128P)  "), "my_mode_128p");
  assert.equal(sanitizeGametypeSlug("___"), "custom_mode");

  // Scalar TOML fallback normalization & escaped """ lua block parsing
  const fallbackToml = `
base = "slayer"
name = "Escaped"
[universal]
weapon_set = "snipers"
vehicle_set = "warthogs"
health = 999
[script]
lua = """
local s = "hello \\"world\\" \\\\ path"
studio.log(s)
"""
`;
  const parsedFallback = parseTomlToProject(fallbackToml);
  assert.equal(parsedFallback.universal.weaponSet, "sniper");
  assert.equal(parsedFallback.universal.vehicleSet, "warthog");
  assert.equal(parsedFallback.universal.health, 400);
  assert.ok(parsedFallback.script.customLua.includes('\\"') === false && parsedFallback.script.customLua.includes('"world"'));

  // Linter & DryRun ignore comments, catch load()/collectgarbage()/timer.clear, and allow StudioObject v:tag()
  const safeCommentProj = createBlankProject("slayer");
  safeCommentProj.script = {
    mode: "custom",
    sappCompat: false,
    scriptFile: "",
    customLua: `-- Comment mentioning os.execute("nope") and match.bogus() and timer.clear()\nstudio.on('vehicle_enter', function(pl, v)\n  if v and v:valid() then studio.log(v:tag() or '') end\n  return true\nend)`,
  };
  const safeDiags = lintProject(safeCommentProj, compileToml(safeCommentProj));
  assert.equal(safeDiags.filter((d) => d.severity === "error").length, 0);
  const safeDry = runLuaDryRun(compileEffectiveLua(safeCommentProj), safeCommentProj);
  assert.equal(safeDry.ok, true, `Expected comment-safe + StudioObject script to pass dryRun: ${JSON.stringify(safeDry.traces)}`);

  const sneakyBadProj = createBlankProject("slayer");
  sneakyBadProj.meta.id = "bad/slug!";
  sneakyBadProj.script = {
    mode: "custom",
    sappCompat: false,
    scriptFile: "",
    customLua: `local f = load("return 1")\ncollectgarbage("collect")\ntimer.clear(1)`,
  };
  const sneakyDiags = lintProject(sneakyBadProj, compileToml(sneakyBadProj));
  assert.ok(sneakyDiags.some((d) => d.code === "INVALID_META_ID" && d.severity === "error"));
  assert.ok(sneakyDiags.some((d) => d.code === "LUA_SANDBOX_FORBIDDEN" && d.severity === "error"));
  const sneakyDry = runLuaDryRun(sneakyBadProj.script.customLua, sneakyBadProj);
  assert.equal(sneakyDry.ok, false);
  assert.ok(sneakyDry.traces.some((t) => t.phase === "API Check" && t.detail.includes("timer.clear")));
  assert.ok(sneakyDry.traces.some((t) => t.phase === "Sandbox" && t.status === "error"));

  // DBNO _dbno_bleedout guard, Juggernaut player_leave cleanup & Ability escaping
  const dbnoProj = createBlankProject("team_slayer");
  dbnoProj.roles = [
    defaultRole({ id: "normal", isDefault: true }),
    defaultRole({ id: "jug", label: "Juggernaut" }),
  ];
  dbnoProj.juggernautRole = "jug";
  dbnoProj.mutators = dbnoProj.mutators.map((m) =>
    m.id === "dbno_revive" || m.id === "double_jump" ? { ...m, enabled: true } : m
  );
  dbnoProj.abilities = [
    {
      id: "q1",
      name: "Bob's \\Dash",
      enabled: true,
      key: "flashlight",
      effect: "nitro_dash",
      cooldown: 3,
      cashCost: 0,
      power: 0.4,
      radius: 5,
      hudText: "GO!",
    },
  ];
  const regLua = compileEffectiveLua(dbnoProj);
  assert.ok(regLua.includes("_dbno_bleedout"), "DBNO mutator must set _dbno_bleedout guard before pl:kill()");
  assert.ok(regLua.includes("pl:is_airborne()"), "Double jump must check pl:is_airborne() for jump apex");
  assert.ok(regLua.includes("studio.on('player_leave'"), "Juggernaut must clear jug_slot on player_leave");
  assert.equal(runLuaDryRun(regLua, dbnoProj).ok, true, "Ability + DBNO + Juggernaut Lua must pass Dry-Run cleanly");
}

console.log(
  `ALL CORE TESTS PASSED: ${BLANK_BASES.length} blank templates, ${STARTER_PRESETS.length} Lua presets, ${MUTATOR_CATALOG.length} Mutator Bricks, 8 Stock Map Schematics, Hybrid Stack + Mode Knobs, Keybind Abilities, Condition Chips, Dry-Run checks, SAPP translator, vanilla TOML import, and synthetic .map radar checks.`
);
