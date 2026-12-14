import { baseToEngine, OPTIONS_LOADOUT_WEAPONS, VEHICLE_SETS, WEAPON_SETS } from "./catalog";
import { compileEffectiveLua } from "./luaGenerator";
import { createDefaultMutators } from "./mutators";
import { cloneProject, createBlankProject } from "./presets";
import type { GametypeProject } from "./schema";

const clampInt = (n: number, min: number, max: number) =>
  Math.max(min, Math.min(max, Math.round(Number.isFinite(n) ? n : min)));

const WEAPON_SET_ALIASES: Record<string, string> = {
  snipers: "sniper",
  rockets: "rocket_launchers",
  generic: "classic",
};

function normalizeWeaponSet(v: string): string {
  const lc = (v || "normal").toLowerCase();
  const mapped = WEAPON_SET_ALIASES[lc] ?? lc;
  return WEAPON_SETS.includes(mapped) ? mapped : "normal";
}

const VEHICLE_SET_ALIASES: Record<string, string> = {
  warthogs: "warthog",
  ghosts: "ghost",
  scorpions: "scorpion",
  banshees: "default",
  all: "default",
  pc: "default",
};

function normalizeVehicleSet(v: string): string {
  const lc = (v || "default").toLowerCase();
  const mapped = VEHICLE_SET_ALIASES[lc] ?? lc;
  return VEHICLE_SETS.includes(mapped) ? mapped : "default";
}

function normalizeTeamVehicles(v: string): GametypeProject["options"]["teamVehicles"] {
  const lc = (v || "gametype").toLowerCase();
  if (lc === "pc" || lc === "custom") return lc;
  return "gametype";
}

function normalizeLoadoutWeapon(v: string, fb: string): string {
  const lc = (v || fb).toLowerCase();
  return OPTIONS_LOADOUT_WEAPONS.some((w) => w.id === lc) ? lc : fb;
}

function normalizeHexColor(c: string): string {
  return /^#[0-9a-fA-F]{6}$/.test(c || "") ? c : "#2896ff";
}

const ODDBALL_SPEED_TO_INT: Record<GametypeProject["engine"]["oddball"]["speedWithBall"], number> = {
  slow: 0,
  normal: 1,
  fast: 2,
};
const ODDBALL_SPEED_FROM_INT: GametypeProject["engine"]["oddball"]["speedWithBall"][] = ["slow", "normal", "fast"];

const ODDBALL_TRAIT_TO_INT: Record<GametypeProject["engine"]["oddball"]["traitWithBall"], number> = {
  none: 0,
  invisible: 1,
  extra_damage: 2,
  damage_resistant: 3,
};
const ODDBALL_TRAIT_FROM_INT: GametypeProject["engine"]["oddball"]["traitWithBall"][] = [
  "none",
  "invisible",
  "extra_damage",
  "damage_resistant",
];

const RACE_TYPE_TO_INT: Record<GametypeProject["engine"]["race"]["raceType"], number> = {
  normal: 0,
  any_order: 1,
  rally: 2,
};
const RACE_TYPE_FROM_INT: GametypeProject["engine"]["race"]["raceType"][] = ["normal", "any_order", "rally"];

const RACE_SCORING_TO_INT: Record<GametypeProject["engine"]["race"]["teamScoring"], number> = {
  minimum: 0,
  maximum: 1,
  sum: 2,
};
const RACE_SCORING_FROM_INT: GametypeProject["engine"]["race"]["teamScoring"][] = ["minimum", "maximum", "sum"];

function tomlQuote(val: string): string {
  return JSON.stringify(val);
}

function tomlMultiline(val: string): string {
  const clean = val.replace(/\r\n/g, "\n");
  if (!clean.includes("'''") && !clean.endsWith("'")) {
    return `'''\n${clean}${clean.endsWith("\n") ? "" : "\n"}'''`;
  }
  const escaped = clean
    .replace(/\\/g, "\\\\")
    .replace(/"""/g, "\"\"\\\"")
    .replace(/"$/g, "\\\"");
  return `"""\n${escaped}${escaped.endsWith("\n") ? "" : "\n"}"""`;
}

export function sanitizeGametypeSlug(id: string): string {
  const clean = id
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "_")
    .replace(/_+/g, "_")
    .replace(/^[_-]+|[_-]+$/g, "")
    .slice(0, 58);
  return clean || "custom_mode";
}

function utf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function base64ToUtf8(b64: string): string {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

/**
 * Compiles a GametypeProject into a single portable OpenCE Lua Studio .toml bundle
 * (vanilla Halo rules + [studio] metadata + [script] lua = '''...''').
 */
export function compileToml(project: GametypeProject): string {
  const engineKey = baseToEngine(project.base);
  const safeName = project.meta.name.slice(0, 11);
  const hasAnyNavpoint = project.roles.some((r) => r.targetNavpoint) || Boolean(project.juggernautRole);
  const effectiveKillInOrder = project.engine.slayer.killInOrder || hasAnyNavpoint;
  const luaCode = compileEffectiveLua(project);
  const relScript = project.script.scriptFile.trim();

  const lines: string[] = [];
  lines.push(`# OpenCE Lua 5.4 Studio Gametype Bundle (Network v45 Compatible)`);
  lines.push(`# Drop into gametypes/ or push via PUT /api/gametypes/${sanitizeGametypeSlug(project.meta.id)}`);
  lines.push(`base = ${tomlQuote(project.base)}`);
  lines.push(`name = ${tomlQuote(safeName)}`);
  lines.push(``);

  lines.push(`[universal]`);
  lines.push(`teams = ${project.universal.teams}`);
  lines.push(`score_to_win = ${clampInt(project.universal.scoreToWin, 0, 999)}`);
  lines.push(`lives = ${clampInt(project.universal.lives, 0, 99)}`);
  lines.push(`respawn_time = ${clampInt(project.universal.respawnTime, 0, 300)}`);
  lines.push(`respawn_time_growth = ${clampInt(project.universal.respawnTimeGrowth, 0, 300)}`);
  lines.push(`suicide_penalty = ${clampInt(project.universal.suicidePenalty, 0, 300)}`);
  lines.push(`health = ${clampInt(project.universal.health, 25, 400)}`);
  lines.push(`weapon_set = ${tomlQuote(normalizeWeaponSet(project.universal.weaponSet))}`);
  lines.push(`vehicle_set = ${tomlQuote(normalizeVehicleSet(project.universal.vehicleSet))}`);
  lines.push(`radar = ${project.universal.radar}`);
  lines.push(`friend_indicators = ${project.universal.friendIndicators}`);
  lines.push(`infinite_grenades = ${project.universal.infiniteGrenades}`);
  lines.push(`no_shields = ${project.universal.noShields}`);
  lines.push(`invisible = ${project.universal.alwaysInvisible}`);
  lines.push(`vehicle_riding = ${project.universal.vehicleRiding}`);
  lines.push(`odd_man_out = ${project.universal.oddManOut}`);
  lines.push(`generic_equipment = ${project.universal.genericEquipment}`);
  lines.push(``);

  lines.push(`[options]`);
  lines.push(`time_limit = ${clampInt(project.options.timeLimit, 0, 1440)}`);
  lines.push(`friendly_fire = ${tomlQuote(project.options.friendlyFire)}`);
  lines.push(`friendly_fire_penalty = ${clampInt(project.options.friendlyFirePenalty, 0, 300)}`);
  lines.push(`vehicle_respawn_time = ${clampInt(project.options.vehicleRespawnTime, 0, 300)}`);
  lines.push(`auto_team_balance = ${project.options.autoTeamBalance}`);
  lines.push(`radar_players = ${tomlQuote(project.options.radarPlayers)}`);
  lines.push(`team_vehicles = ${tomlQuote(normalizeTeamVehicles(project.options.teamVehicles))}`);
  lines.push(`loadout = ${tomlQuote(project.options.loadout)}`);
  if (project.options.loadout === "custom") {
    lines.push(`primary_weapon = ${tomlQuote(normalizeLoadoutWeapon(project.options.primaryWeapon, "assault_rifle"))}`);
    lines.push(`secondary_weapon = ${tomlQuote(normalizeLoadoutWeapon(project.options.secondaryWeapon, "pistol"))}`);
  }
  lines.push(`no_map_weapons = ${project.options.noMapWeapons}`);
  lines.push(`hardcore = ${project.options.hardcore}`);
  lines.push(`force_team_spawns = ${project.options.forceTeamSpawns}`);
  lines.push(``);

  if (engineKey === "slayer") {
    lines.push(`[slayer]`);
    lines.push(`no_death_bonus = ${project.engine.slayer.noDeathBonus}`);
    lines.push(`no_kill_penalty = ${project.engine.slayer.noKillPenalty}`);
    lines.push(`kill_in_order = ${effectiveKillInOrder}`);
    lines.push(``);
  } else if (engineKey === "ctf") {
    lines.push(`[ctf]`);
    lines.push(`assault = ${project.engine.ctf.assault}`);
    lines.push(`reset_on_capture = ${project.engine.ctf.resetOnCapture}`);
    lines.push(`flag_must_reset = ${project.engine.ctf.flagMustReset}`);
    lines.push(`flag_at_home_to_score = ${project.engine.ctf.flagAtHomeToScore}`);
    lines.push(`single_flag_time = ${clampInt(project.engine.ctf.singleFlagTime, 0, 600)}`);
    lines.push(`kills_score = ${project.engine.ctf.killsScore}`);
    lines.push(`points_per_capture = ${clampInt(project.engine.ctf.pointsPerCapture, 5, 100)}`);
    lines.push(``);
  } else if (engineKey === "king") {
    lines.push(`[king]`);
    lines.push(`moving_hill = ${project.engine.king.movingHill}`);
    lines.push(`multi_hill = ${clampInt(project.engine.king.multiHill, 1, 5)}`);
    lines.push(``);
  } else if (engineKey === "oddball") {
    lines.push(`[oddball]`);
    lines.push(`random_start = ${project.engine.oddball.randomStart}`);
    lines.push(`ball_spawn_delay = ${project.engine.oddball.ballSpawnDelay}`);
    lines.push(`speed_with_ball = ${ODDBALL_SPEED_TO_INT[project.engine.oddball.speedWithBall] ?? 1}`);
    lines.push(`trait_with_ball = ${ODDBALL_TRAIT_TO_INT[project.engine.oddball.traitWithBall] ?? 0}`);
    lines.push(`trait_without_ball = ${ODDBALL_TRAIT_TO_INT[project.engine.oddball.traitWithoutBall] ?? 0}`);
    lines.push(`ball_spawn_count = ${clampInt(project.engine.oddball.ballSpawnCount, 1, 16)}`);
    lines.push(``);
  } else if (engineKey === "race") {
    lines.push(`[race]`);
    lines.push(`race_type = ${RACE_TYPE_TO_INT[project.engine.race.raceType] ?? 0}`);
    lines.push(`team_scoring = ${RACE_SCORING_TO_INT[project.engine.race.teamScoring] ?? 0}`);
    lines.push(``);
  }

  lines.push(`[studio]`);
  lines.push(`description = ${tomlQuote(project.meta.description || `${safeName} Lua Studio bundle`)}`);
  lines.push(`author = ${tomlQuote(project.meta.author || "OpenCE Studio")}`);
  lines.push(`sapp_compat = ${project.script.sappCompat}`);
  if (relScript) {
    lines.push(`script_file = ${tomlQuote(relScript)}`);
  }
  lines.push(``);

  lines.push(`[script]`);
  if (relScript) {
    lines.push(`file = ${tomlQuote(relScript)}`);
    lines.push(`# Inline script omitted while script_file is active so OpenCE loads ${relScript}`);
  } else {
    lines.push(`lua = ${tomlMultiline(luaCode)}`);
  }
  lines.push(``);

  // Embedded lossless project snapshot for Gametype Creator re-import
  lines.push(`# @studio-state: ${utf8ToBase64(JSON.stringify(project))}`);

  return lines.join("\n");
}

function unquoteTomlScalar(raw: string): string | number | boolean {
  const s = raw.trim();
  if (s === "true") return true;
  if (s === "false") return false;
  if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    try {
      if (s.startsWith('"')) return JSON.parse(s);
      return s.slice(1, -1);
    } catch {
      return s.slice(1, -1);
    }
  }
  return s;
}

export function normalizeProject(parsed: Partial<GametypeProject>): GametypeProject {
  const fallback = createBlankProject((parsed.base || "slayer") as GametypeProject["base"]);
  const univ = { ...fallback.universal, ...(parsed.universal || {}) };
  univ.scoreToWin = clampInt(univ.scoreToWin, 0, 999);
  univ.lives = clampInt(univ.lives, 0, 99);
  univ.respawnTime = clampInt(univ.respawnTime, 0, 300);
  univ.respawnTimeGrowth = clampInt(univ.respawnTimeGrowth, 0, 300);
  univ.suicidePenalty = clampInt(univ.suicidePenalty, 0, 300);
  univ.health = clampInt(univ.health, 25, 400);
  univ.weaponSet = normalizeWeaponSet(univ.weaponSet);
  univ.vehicleSet = normalizeVehicleSet(univ.vehicleSet);

  const opts = { ...fallback.options, ...(parsed.options || {}) };
  opts.timeLimit = clampInt(opts.timeLimit, 0, 1440);
  opts.friendlyFirePenalty = clampInt(opts.friendlyFirePenalty, 0, 300);
  opts.vehicleRespawnTime = clampInt(opts.vehicleRespawnTime, 0, 300);
  opts.teamVehicles = normalizeTeamVehicles(opts.teamVehicles);
  opts.primaryWeapon = normalizeLoadoutWeapon(opts.primaryWeapon, "assault_rifle");
  opts.secondaryWeapon = normalizeLoadoutWeapon(opts.secondaryWeapon, "pistol");

  const ctfEng = { ...fallback.engine.ctf, ...(parsed.engine?.ctf || {}) };
  ctfEng.singleFlagTime = clampInt(ctfEng.singleFlagTime, 0, 600);
  ctfEng.pointsPerCapture = clampInt(ctfEng.pointsPerCapture, 5, 100);
  const kingEng = { ...fallback.engine.king, ...(parsed.engine?.king || {}) };
  kingEng.multiHill = clampInt(kingEng.multiHill, 1, 5);
  const oddEng = { ...fallback.engine.oddball, ...(parsed.engine?.oddball || {}) };
  oddEng.ballSpawnCount = clampInt(oddEng.ballSpawnCount, 1, 16);

  return cloneProject({
    ...fallback,
    ...parsed,
    meta: { ...fallback.meta, ...(parsed.meta || {}) },
    universal: univ,
    options: opts,
    cheats: { ...fallback.cheats, ...(parsed.cheats || {}) },
    engine: {
      slayer: { ...fallback.engine.slayer, ...(parsed.engine?.slayer || {}) },
      ctf: ctfEng,
      king: kingEng,
      oddball: oddEng,
      race: { ...fallback.engine.race, ...(parsed.engine?.race || {}) },
    },
    roles: (parsed.roles ?? fallback.roles).map((r) => ({ ...r, armorColor: normalizeHexColor(r.armorColor) })),
    shop: parsed.shop ?? fallback.shop,
    remaps: parsed.remaps ?? fallback.remaps,
    zones: parsed.zones ?? fallback.zones,
    forgeProps: parsed.forgeProps ?? fallback.forgeProps,
    triggers: parsed.triggers ?? fallback.triggers,
    mutators:
      parsed.mutators && parsed.mutators.length > 0
        ? createDefaultMutators().map((d) => {
            const found = parsed.mutators!.find((m) => m.id === d.id);
            return found ? { ...d, enabled: found.enabled, params: { ...d.params, ...found.params } } : d;
          })
        : fallback.mutators,
    abilities: parsed.abilities ?? fallback.abilities,
    presetParamSpecs: parsed.presetParamSpecs ?? fallback.presetParamSpecs,
    presetParams: { ...(fallback.presetParams || {}), ...(parsed.presetParams || {}) },
    script: { ...fallback.script, ...(parsed.script || {}) },
  });
}

export function parseTomlToProject(tomlText: string): GametypeProject {
  // Fast lossless restore when re-importing Creator bundles
  const stateMatch = tomlText.match(/^#\s*@studio-state:\s*([A-Za-z0-9+/=]+)\s*$/m);
  if (stateMatch) {
    try {
      const parsed = JSON.parse(base64ToUtf8(stateMatch[1])) as Partial<GametypeProject>;
      return normalizeProject(parsed);
    } catch {
      // Fall through to scalar TOML parser
    }
  }

  // Graceful parser for vanilla / hand-written [script] .toml files
  const root: Record<string, string | number | boolean> = {};
  const tables: Record<string, Record<string, string | number | boolean>> = {};
  let section = "";

  const lines = tomlText.replace(/\r\n/g, "\n").split("\n");
  let inlineLua = "";
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    if (trimmed.startsWith("[") && !trimmed.startsWith("[[")) {
      section = trimmed.replace(/^\[+|\]+$/g, "").trim();
      if (!tables[section]) tables[section] = {};
      continue;
    }

    const eq = trimmed.indexOf("=");
    if (eq < 0) continue;
    const key = trimmed.slice(0, eq).trim();
    const rhs = trimmed.slice(eq + 1).trim();

    if (section === "script" && key === "lua" && (rhs.startsWith("'''") || rhs.startsWith('"""'))) {
      const delim = rhs.startsWith("'''") ? "'''" : '"""';
      const firstBody = rhs.slice(3);
      if (firstBody.endsWith(delim)) {
        inlineLua = firstBody.slice(0, -3);
      } else {
        const chunks: string[] = [];
        if (firstBody.length > 0) chunks.push(firstBody);
        for (i = i + 1; i < lines.length; i++) {
          const ln = lines[i];
          const closeIdx = ln.indexOf(delim);
          if (closeIdx >= 0) {
            chunks.push(ln.slice(0, closeIdx));
            break;
          }
          chunks.push(ln);
        }
        inlineLua = chunks.join("\n");
      }
      if (delim === '"""') {
        inlineLua = inlineLua
          .replace(/\\"/g, '"')
          .replace(/\\n/g, "\n")
          .replace(/\\r/g, "\r")
          .replace(/\\t/g, "\t")
          .replace(/\\\\/g, "\\");
      }
      continue;
    }

    const val = unquoteTomlScalar(rhs);
    if (!section) root[key] = val;
    else tables[section][key] = val;
  }

  const base = (String(root.base || "slayer").toLowerCase()) as GametypeProject["base"];
  const project = createBlankProject(base);
  if (root.name) {
    project.meta.name = String(root.name).slice(0, 11);
    project.meta.id = sanitizeGametypeSlug(project.meta.name);
  }

  const u = tables.universal || {};
  if (u.teams !== undefined) project.universal.teams = Boolean(u.teams);
  if (u.score_to_win !== undefined) project.universal.scoreToWin = Number(u.score_to_win);
  if (u.lives !== undefined) project.universal.lives = Number(u.lives);
  if (u.respawn_time !== undefined) project.universal.respawnTime = Number(u.respawn_time);
  if (u.respawn_time_growth !== undefined) project.universal.respawnTimeGrowth = Number(u.respawn_time_growth);
  if (u.suicide_penalty !== undefined) project.universal.suicidePenalty = Number(u.suicide_penalty);
  if (u.health !== undefined) project.universal.health = Number(u.health);
  if (u.weapon_set !== undefined) project.universal.weaponSet = String(u.weapon_set);
  if (u.vehicle_set !== undefined) project.universal.vehicleSet = String(u.vehicle_set);
  if (u.radar !== undefined) project.universal.radar = Boolean(u.radar);
  if (u.friend_indicators !== undefined) project.universal.friendIndicators = Boolean(u.friend_indicators);
  if (u.infinite_grenades !== undefined) project.universal.infiniteGrenades = Boolean(u.infinite_grenades);
  if (u.no_shields !== undefined) project.universal.noShields = Boolean(u.no_shields);
  if (u.invisible !== undefined) project.universal.alwaysInvisible = Boolean(u.invisible);
  if (u.vehicle_riding !== undefined) project.universal.vehicleRiding = Boolean(u.vehicle_riding);
  if (u.odd_man_out !== undefined) project.universal.oddManOut = Boolean(u.odd_man_out);
  if (u.generic_equipment !== undefined) project.universal.genericEquipment = Boolean(u.generic_equipment);

  const o = tables.options || {};
  if (o.time_limit !== undefined) project.options.timeLimit = Number(o.time_limit);
  if (o.friendly_fire !== undefined) project.options.friendlyFire = String(o.friendly_fire) as GametypeProject["options"]["friendlyFire"];
  if (o.friendly_fire_penalty !== undefined) project.options.friendlyFirePenalty = Number(o.friendly_fire_penalty);
  if (o.vehicle_respawn_time !== undefined) project.options.vehicleRespawnTime = Number(o.vehicle_respawn_time);
  if (o.auto_team_balance !== undefined) project.options.autoTeamBalance = Boolean(o.auto_team_balance);
  if (o.radar_players !== undefined) project.options.radarPlayers = String(o.radar_players) as GametypeProject["options"]["radarPlayers"];
  if (o.team_vehicles !== undefined) project.options.teamVehicles = String(o.team_vehicles) as GametypeProject["options"]["teamVehicles"];
  if (o.loadout !== undefined) project.options.loadout = String(o.loadout) as GametypeProject["options"]["loadout"];
  if (o.primary_weapon !== undefined) project.options.primaryWeapon = String(o.primary_weapon);
  if (o.secondary_weapon !== undefined) project.options.secondaryWeapon = String(o.secondary_weapon);
  if (o.no_map_weapons !== undefined) project.options.noMapWeapons = Boolean(o.no_map_weapons);
  if (o.hardcore !== undefined) project.options.hardcore = Boolean(o.hardcore);
  if (o.force_team_spawns !== undefined) project.options.forceTeamSpawns = Boolean(o.force_team_spawns);

  const sl = tables.slayer || {};
  if (sl.no_death_bonus !== undefined) project.engine.slayer.noDeathBonus = Boolean(sl.no_death_bonus);
  if (sl.no_kill_penalty !== undefined) project.engine.slayer.noKillPenalty = Boolean(sl.no_kill_penalty);
  if (sl.kill_in_order !== undefined) project.engine.slayer.killInOrder = Boolean(sl.kill_in_order);

  const ctf = tables.ctf || {};
  if (ctf.assault !== undefined) project.engine.ctf.assault = Boolean(ctf.assault);
  if (ctf.reset_on_capture !== undefined) project.engine.ctf.resetOnCapture = Boolean(ctf.reset_on_capture);
  if (ctf.flag_must_reset !== undefined) project.engine.ctf.flagMustReset = Boolean(ctf.flag_must_reset);
  if (ctf.flag_at_home_to_score !== undefined) project.engine.ctf.flagAtHomeToScore = Boolean(ctf.flag_at_home_to_score);
  if (ctf.single_flag_time !== undefined) project.engine.ctf.singleFlagTime = Number(ctf.single_flag_time);
  if (ctf.kills_score !== undefined) project.engine.ctf.killsScore = Boolean(ctf.kills_score);
  if (ctf.points_per_capture !== undefined) project.engine.ctf.pointsPerCapture = Number(ctf.points_per_capture);

  const king = tables.king || {};
  if (king.moving_hill !== undefined) project.engine.king.movingHill = Boolean(king.moving_hill);
  if (king.multi_hill !== undefined) project.engine.king.multiHill = Number(king.multi_hill);

  const odd = tables.oddball || {};
  if (odd.random_start !== undefined) project.engine.oddball.randomStart = Boolean(odd.random_start);
  if (odd.ball_spawn_delay !== undefined) project.engine.oddball.ballSpawnDelay = Boolean(odd.ball_spawn_delay);
  if (odd.speed_with_ball !== undefined) {
    project.engine.oddball.speedWithBall =
      typeof odd.speed_with_ball === "number"
        ? (ODDBALL_SPEED_FROM_INT[odd.speed_with_ball] ?? "normal")
        : (String(odd.speed_with_ball) as GametypeProject["engine"]["oddball"]["speedWithBall"]);
  }
  if (odd.trait_with_ball !== undefined) {
    project.engine.oddball.traitWithBall =
      typeof odd.trait_with_ball === "number"
        ? (ODDBALL_TRAIT_FROM_INT[odd.trait_with_ball] ?? "none")
        : (String(odd.trait_with_ball) as GametypeProject["engine"]["oddball"]["traitWithBall"]);
  }
  if (odd.trait_without_ball !== undefined) {
    project.engine.oddball.traitWithoutBall =
      typeof odd.trait_without_ball === "number"
        ? (ODDBALL_TRAIT_FROM_INT[odd.trait_without_ball] ?? "none")
        : (String(odd.trait_without_ball) as GametypeProject["engine"]["oddball"]["traitWithoutBall"]);
  }
  if (odd.ball_spawn_count !== undefined) project.engine.oddball.ballSpawnCount = Number(odd.ball_spawn_count);

  const race = tables.race || {};
  if (race.race_type !== undefined) {
    project.engine.race.raceType =
      typeof race.race_type === "number"
        ? (RACE_TYPE_FROM_INT[race.race_type] ?? "normal")
        : (String(race.race_type) as GametypeProject["engine"]["race"]["raceType"]);
  }
  if (race.team_scoring !== undefined) {
    project.engine.race.teamScoring =
      typeof race.team_scoring === "number"
        ? (RACE_SCORING_FROM_INT[race.team_scoring] ?? "minimum")
        : (String(race.team_scoring) as GametypeProject["engine"]["race"]["teamScoring"]);
  }

  const st = tables.studio || {};
  if (st.description !== undefined) project.meta.description = String(st.description);
  if (st.author !== undefined) project.meta.author = String(st.author);
  if (st.sapp_compat !== undefined) project.script.sappCompat = Boolean(st.sapp_compat);
  if (st.script_file !== undefined) project.script.scriptFile = String(st.script_file);
  const sc = tables.script || {};
  if (sc.file !== undefined && !project.script.scriptFile) project.script.scriptFile = String(sc.file);

  if (!inlineLua && typeof sc.lua === "string") {
    inlineLua = sc.lua;
  }

  if (inlineLua.trim()) {
    const sm = typeof st.script_mode === "string" ? st.script_mode : "custom";
    project.script.mode = sm === "hybrid" ? "hybrid" : "custom";
    project.script.customLua = inlineLua;
  }

  return normalizeProject(project);
}

export function encodeShareHash(project: GametypeProject): string {
  const json = JSON.stringify(project);
  return `#gt=${utf8ToBase64(json).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}`;
}

export function decodeShareHash(hash: string): GametypeProject | null {
  if (!hash.startsWith("#gt=")) return null;
  try {
    let b64 = hash.slice(4).replace(/-/g, "+").replace(/_/g, "/");
    while (b64.length % 4 !== 0) b64 += "=";
    return normalizeProject(JSON.parse(base64ToUtf8(b64)) as Partial<GametypeProject>);
  } catch {
    return null;
  }
}

export function buildSubmissionMarkdown(project: GametypeProject, toml: string): string {
  const enabledMutators = project.mutators.filter((m) => m.enabled).length;
  return [
    `### Community Lua Gametype Submission: ${project.meta.name}`,
    ``,
    `- **ID:** \`${project.meta.id}\``,
    `- **Author:** ${project.meta.author}`,
    `- **Base Engine:** \`${project.base}\` (OpenCE Lua 5.4 Studio, v45 Compatible)`,
    `- **Script Mode:** ${project.script.mode} | **Mutators:** ${enabledMutators} | **Forge Props:** ${project.forgeProps.length}`,
    `- **Description:** ${project.meta.description}`,
    ``,
    `#### \`gametypes/${project.meta.id}.toml\``,
    `\`\`\`toml`,
    toml,
    `\`\`\``,
  ].join("\n");
}
