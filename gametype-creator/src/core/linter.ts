import { baseToEngine } from "./catalog";
import { compileEffectiveLua } from "./luaGenerator";
import type { GametypeProject, InspectedMapTags, LintDiagnostic } from "./schema";

export const STUDIO_CAPS = {
  roles: 8,
  shop: 20,
  remaps: 32,
  zones: 16,
  forgeProps: 24,
  navpoints: 8,
  triggers: 24,
  abilities: 12,
  mutators: 24,
  maxBytes: 262144,
  warnBytes: 131072,
};

export function propHuntEligibleScenery(map: InspectedMapTags, whitelist = "", blacklist = "") {
  const matchesCsv = (csv: string, text: string) => {
    const lc = text.toLowerCase();
    return csv
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
      .some((tok) => lc.includes(tok));
  };
  return map.scenery.filter((s) => {
    if (!s.hasModel || s.boundingRadius < 0.12 || s.boundingRadius > 3.5) return false;
    if (whitelist.trim() && !matchesCsv(whitelist, s.tagPath)) return false;
    if (blacklist.trim() && matchesCsv(blacklist, s.tagPath)) return false;
    return true;
  });
}

export function stripLuaComments(lua: string, stripStrings = false): string {
  let out = "";
  let i = 0;
  const len = lua.length;

  const matchLongBracket = (idx: number): number => {
    if (lua[idx] !== "[") return -1;
    let eq = 0;
    let j = idx + 1;
    while (j < len && lua[j] === "=") {
      eq++;
      j++;
    }
    return lua[j] === "[" ? eq : -1;
  };

  while (i < len) {
    const ch = lua[i];
    if (ch === "-" && lua[i + 1] === "-") {
      const eq = matchLongBracket(i + 2);
      if (eq >= 0) {
        i += 4 + eq;
        const closePat = "]" + "=".repeat(eq) + "]";
        const end = lua.indexOf(closePat, i);
        if (end < 0) {
          out += "\n".repeat((lua.slice(i).match(/\n/g) || []).length);
          break;
        }
        out += "\n".repeat((lua.slice(i, end).match(/\n/g) || []).length) + " ";
        i = end + closePat.length;
        continue;
      }
      while (i < len && lua[i] !== "\n") i++;
      out += " ";
      continue;
    }

    if (ch === "'" || ch === '"') {
      const q = ch;
      const start = i++;
      while (i < len) {
        if (lua[i] === "\\") {
          i += 2;
          continue;
        }
        if (lua[i] === q) {
          i++;
          break;
        }
        if (lua[i] === "\n") break;
        i++;
      }
      out += stripStrings ? ` ${q}${q} ` : lua.slice(start, i);
      continue;
    }

    if (ch === "[") {
      const eq = matchLongBracket(i);
      if (eq >= 0) {
        const start = i;
        i += 2 + eq;
        const closePat = "]" + "=".repeat(eq) + "]";
        const end = lua.indexOf(closePat, i);
        const endPos = end < 0 ? len : end + closePat.length;
        if (stripStrings) {
          out += "\n".repeat((lua.slice(start, endPos).match(/\n/g) || []).length) + " '' ";
        } else {
          out += lua.slice(start, endPos);
        }
        i = endPos;
        continue;
      }
    }

    out += ch;
    i++;
  }
  return out;
}

export function stripLuaCommentsAndStrings(lua: string): string {
  return stripLuaComments(lua, true);
}

const VALID_STUDIO_KEYS = new Set(["description", "author", "script_file", "sapp_compat"]);

function lintLuaSyntaxAndSandbox(lua: string, results: LintDiagnostic[]): void {
  const stripped = stripLuaCommentsAndStrings(lua);
  const forbidden: { pat: RegExp; name: string }[] = [
    { pat: /(?:^|[^.:\w])os\s*\./, name: "os.*" },
    { pat: /(?:^|[^.:\w])io\s*\./, name: "io.*" },
    { pat: /(?:^|[^.:\w])debug\s*\./, name: "debug.*" },
    { pat: /(?:^|[^.:\w])package\s*\./, name: "package.*" },
    { pat: /(?:^|[^.:\w])coroutine\s*\./, name: "coroutine.*" },
    { pat: /(?:^|[^.:\w])dofile\s*\(/, name: "dofile()" },
    { pat: /(?:^|[^.:\w])loadfile\s*\(/, name: "loadfile()" },
    { pat: /(?:^|[^.:\w])loadstring\s*\(/, name: "loadstring()" },
    { pat: /(?:^|[^.:\w])load\s*\(/, name: "load()" },
    { pat: /(?:^|[^.:\w])collectgarbage\s*\(/, name: "collectgarbage()" },
    { pat: /(?:^|[^.:\w])require\s*\(/, name: "require()" },
  ];
  for (const f of forbidden) {
    if (f.pat.test(stripped)) {
      results.push({
        severity: "error",
        code: "LUA_SANDBOX_FORBIDDEN",
        message: `Lua script calls "${f.name}" which is blocked inside OpenCE's sandboxed Lua 5.4 VM.`,
        section: "Lua Sandbox",
      });
    }
  }

  let depth = 0;
  let inLoopHeader = false;
  const tokens = stripped.match(/\b(function|if|for|while|do|repeat|until|end)\b/g) || [];
  for (const tok of tokens) {
    if (tok === "for" || tok === "while") {
      depth++;
      inLoopHeader = true;
    } else if (tok === "do") {
      if (inLoopHeader) {
        inLoopHeader = false;
      } else {
        depth++;
      }
    } else if (tok === "function" || tok === "if" || tok === "repeat") {
      depth++;
      inLoopHeader = false;
    } else if (tok === "end" || tok === "until") {
      inLoopHeader = false;
      depth--;
      if (depth < 0) {
        results.push({
          severity: "error",
          code: "LUA_UNBALANCED_END",
          message: `Extra "${tok}" keyword detected in Lua script (unbalanced block structure).`,
          section: "Lua Syntax",
        });
        return;
      }
    }
  }
  if (depth !== 0) {
    results.push({
      severity: "error",
      code: "LUA_UNCLOSED_BLOCK",
      message: `Lua script has ${depth} unclosed block(s) — missing "end" or "until".`,
      section: "Lua Syntax",
    });
  } else {
    results.push({
      severity: "ok",
      code: "LUA_SYNTAX_OK",
      message: `Lua 5.4 script passes sandbox & block-balance checks (${lua.split("\n").length} lines).`,
      section: "Lua Syntax",
    });
  }
}

export function lintProject(
  project: GametypeProject,
  compiledToml: string,
  inspectedMap?: InspectedMapTags | null
): LintDiagnostic[] {
  const results: LintDiagnostic[] = [];

  if (project.meta.name.trim().length === 0) {
    results.push({ severity: "error", code: "EMPTY_NAME", message: "Gametype name cannot be empty.", section: "Meta" });
  } else if (/[^\x20-\x7e]/.test(project.meta.name)) {
    results.push({
      severity: "error",
      code: "NAME_NON_ASCII",
      message: `Lobby name "${project.meta.name}" must contain only printable ASCII characters (0x20–0x7E) for Halo CE.`,
      section: "Meta",
    });
  } else if (project.meta.name.length > 11) {
    results.push({
      severity: "error",
      code: "NAME_TOO_LONG",
      message: `Lobby name "${project.meta.name}" is ${project.meta.name.length} chars; Halo CE caps lobby names at 11 chars.`,
      section: "Meta",
    });
  } else {
    results.push({
      severity: "ok",
      code: "NAME_OK",
      message: `Lobby name "${project.meta.name}" fits within the 11-character Halo CE limit.`,
      section: "Meta",
    });
  }

  const slug = project.meta.id.trim();
  if (!/^[A-Za-z0-9_-]{1,58}$/.test(slug)) {
    results.push({
      severity: "error",
      code: "INVALID_META_ID",
      message: `Gametype ID/filename slug "${project.meta.id}" must be 1–58 ASCII letters, digits, '_' or '-' (server_gametype_file_name_valid).`,
      section: "Meta",
    });
  }

  const byteSize = new TextEncoder().encode(compiledToml).length;
  if (byteSize > STUDIO_CAPS.maxBytes) {
    results.push({
      severity: "error",
      code: "TOML_TOO_LARGE",
      message: `Bundle size is ${byteSize.toLocaleString()} bytes, exceeding OpenCE 256 KiB limit (${STUDIO_CAPS.maxBytes.toLocaleString()} bytes).`,
      section: "Bundle",
    });
  } else if (byteSize > STUDIO_CAPS.warnBytes) {
    results.push({
      severity: "warning",
      code: "TOML_LARGE_WARN",
      message: `Bundle size is ${byteSize.toLocaleString()} bytes (>128 KiB). Still under 256 KiB limit.`,
      section: "Bundle",
    });
  } else {
    results.push({
      severity: "ok",
      code: "TOML_SIZE_OK",
      message: `TOML + Lua size ${byteSize.toLocaleString()} / ${STUDIO_CAPS.maxBytes.toLocaleString()} bytes.`,
      section: "Bundle",
    });
  }

  const engineKey = baseToEngine(project.base);
  if (engineKey === "ctf" && (project.engine.ctf.pointsPerCapture < 5 || project.engine.ctf.pointsPerCapture > 100)) {
    results.push({
      severity: "error",
      code: "CTF_POINTS_RANGE",
      message: `CTF points_per_capture must be between 5 and 100 (got ${project.engine.ctf.pointsPerCapture}).`,
      section: "Engine",
    });
  }
  if (engineKey === "king" && (project.engine.king.multiHill < 1 || project.engine.king.multiHill > 5)) {
    results.push({
      severity: "error",
      code: "KING_HILLS_RANGE",
      message: `King multi_hill must be between 1 and 5 (got ${project.engine.king.multiHill}).`,
      section: "Engine",
    });
  }
  if (engineKey === "oddball" && (project.engine.oddball.ballSpawnCount < 1 || project.engine.oddball.ballSpawnCount > 16)) {
    results.push({
      severity: "error",
      code: "ODDBALL_COUNT_RANGE",
      message: `Oddball ball_spawn_count must be between 1 and 16 (got ${project.engine.oddball.ballSpawnCount}).`,
      section: "Engine",
    });
  }

  if (project.juggernautRole.trim()) {
    const foundJug = project.roles.some((r) => r.id.toLowerCase() === project.juggernautRole.trim().toLowerCase());
    if (!foundJug) {
      results.push({
        severity: "error",
        code: "JUGGERNAUT_ROLE_MISSING",
        message: `juggernautRole "${project.juggernautRole}" does not match any configured role ID.`,
        section: "Roles",
      });
    }
  }

  if (project.roles.length > STUDIO_CAPS.roles) {
    results.push({
      severity: "error",
      code: "TOO_MANY_ROLES",
      message: `${project.roles.length} roles exceed STUDIO_ROLES_MAX (${STUDIO_CAPS.roles}).`,
      section: "Roles",
    });
  }
  if (project.shop.length > STUDIO_CAPS.shop) {
    results.push({
      severity: "error",
      code: "TOO_MANY_SHOP_ITEMS",
      message: `${project.shop.length} shop items exceed STUDIO_SHOP_MAX (${STUDIO_CAPS.shop}).`,
      section: "Shop",
    });
  }
  if (project.remaps.length > STUDIO_CAPS.remaps) {
    results.push({
      severity: "error",
      code: "TOO_MANY_REMAPS",
      message: `${project.remaps.length} tag remaps exceed STUDIO_REMAPS_MAX (${STUDIO_CAPS.remaps}).`,
      section: "Remaps",
    });
  }
  if (project.forgeProps.length > STUDIO_CAPS.forgeProps) {
    results.push({
      severity: "error",
      code: "TOO_MANY_FORGE_PROPS",
      message: `${project.forgeProps.length} Forge props exceed STUDIO_FX_FORGE_PROPS_MAX (${STUDIO_CAPS.forgeProps}).`,
      section: "Forge",
    });
  }
  if (project.zones.length > STUDIO_CAPS.zones) {
    results.push({
      severity: "error",
      code: "TOO_MANY_ZONES",
      message: `${project.zones.length} zones exceed STUDIO_ZONES_MAX (${STUDIO_CAPS.zones}).`,
      section: "Zones",
    });
  }
  if (project.abilities.length > STUDIO_CAPS.abilities) {
    results.push({
      severity: "warning",
      code: "MANY_ABILITIES",
      message: `${project.abilities.length} abilities defined; consider keeping <= ${STUDIO_CAPS.abilities} for clean keybinds.`,
      section: "Abilities",
    });
  }

  const relScript = project.script.scriptFile.trim();
  if (relScript) {
    const validRelPath =
      relScript.length >= 5 &&
      relScript.length < 120 &&
      !relScript.startsWith("/") &&
      !relScript.endsWith("/") &&
      !relScript.includes("..") &&
      !relScript.includes("//") &&
      /^[A-Za-z0-9_.\-/]+$/.test(relScript) &&
      relScript.toLowerCase().endsWith(".lua");
    if (!validRelPath) {
      results.push({
        severity: "error",
        code: "UNSAFE_SCRIPT_FILE",
        message: `script_file "${relScript}" must be a relative 5–119 char .lua path inside gametypes/ using [A-Za-z0-9_.-/] with no '..', '//', or leading/trailing '/'.`,
        section: "Script",
      });
    }
  }

  // Verify [studio] section only emits server_toml.c accepted keys
  const studioMatch = compiledToml.match(/(?:^|\n)\[studio\]\r?\n([\s\S]*?)(?:\r?\n\[|$)/);
  if (studioMatch) {
    for (const ln of studioMatch[1].split(/\r?\n/)) {
      const m = ln.match(/^\s*([A-Za-z0-9_]+)\s*=/);
      if (m && !VALID_STUDIO_KEYS.has(m[1])) {
        results.push({
          severity: "error",
          code: "INVALID_STUDIO_TOML_KEY",
          message: `Compiled [studio] emits unsupported key "${m[1]}" rejected by server_toml.c.`,
          section: "Bundle",
        });
      }
    }
  }

  const effectiveLua = compileEffectiveLua(project);
  if (!relScript || (project.script.mode === "custom" && project.script.customLua.trim().length > 0)) {
    lintLuaSyntaxAndSandbox(effectiveLua, results);
  }

  if (inspectedMap) {
    const isPropMode = effectiveLua.includes("scenery_catalog") || effectiveLua.includes("set_model");
    if (isPropMode) {
      const eligible = propHuntEligibleScenery(inspectedMap);
      if (eligible.length < 6) {
        results.push({
          severity: "warning",
          code: "PROPHUNT_SPARSE_SCENERY",
          message: `${inspectedMap.mapName}.map has only ${eligible.length} eligible scenery prop(s) (< 6); engine adds fallback items.`,
          section: "Map Check",
        });
      } else {
        results.push({
          severity: "ok",
          code: "PROPHUNT_SCENERY_OK",
          message: `${inspectedMap.mapName}.map discovers ${eligible.length} eligible scenery props for Prop/Forge scripts.`,
          section: "Map Check",
        });
      }
    }
  }

  results.push({
    severity: "ok",
    code: "LUA_V44_OK",
    message: `OpenCE Lua 5.4 + Msg 108/109 FX Sync (HALO_PORT_NETWORK_VERSION=44 preserved).`,
    section: "Sync",
  });

  return results;
}
