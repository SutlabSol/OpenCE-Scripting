export interface SappTranslationResult {
  translatedLua: string;
  detectedSapp: boolean;
  warnings: string[];
  replacements: number;
}

const OFFSET_HINTS: { hex: string; desc: string; suggestion: string }[] = [
  { hex: "0x5c", desc: "Player X coord", suggestion: "use local x, y, z = pl:pos()" },
  { hex: "0x60", desc: "Player Y coord", suggestion: "use local x, y, z = pl:pos()" },
  { hex: "0x64", desc: "Player Z coord", suggestion: "use local x, y, z = pl:pos()" },
  { hex: "0x68", desc: "Velocity X", suggestion: "use pl:vel() / pl:set_vel(vx, vy, vz)" },
  { hex: "0x6c", desc: "Velocity Y", suggestion: "use pl:vel() / pl:set_vel(vx, vy, vz)" },
  { hex: "0x70", desc: "Velocity Z", suggestion: "use pl:vel() / pl:set_vel(vx, vy, vz)" },
  { hex: "0xe0", desc: "Body Health", suggestion: "use pl:health() / pl:set_health(v)" },
  { hex: "0xe4", desc: "Shields", suggestion: "use pl:shields() / pl:set_shields(v)" },
  { hex: "0x208", desc: "Control flags bitmask", suggestion: "use studio.on('input_edge', function(pl, key) ...)" },
  { hex: "0x2f8", desc: "Weapon slots array", suggestion: "use pl:give_weapon(tag) / pl:strip_weapons()" },
  { hex: "0x318", desc: "Active weapon object", suggestion: "use pl:active_weapon()" },
  { hex: "0x11c", desc: "Parent vehicle object id", suggestion: "use pl:vehicle() and pl:seat()" },
  { hex: "0x50c", desc: "Biped crouch state", suggestion: "use pl:is_crouching() / pl:is_airborne()" },
];

/**
 * Inspects a pasted SAPP Lua script, automatically rewrites high-frequency SAPP patterns
 * (e.g. timer() -> sapp_timer(), basic memory health/shield reads/writes), and flags any
 * raw haloceded.exe RAM offsets/FFI calls with clean OpenCE Studio Lua replacements.
 */
export function translateSappLua(source: string): SappTranslationResult {
  let out = source.replace(/\r\n/g, "\n");
  const warnings: string[] = [];
  let replacements = 0;

  const detectedSapp =
    /\bapi_version\b/i.test(out) ||
    /\bregister_callback\b/.test(out) ||
    /\bOnScriptLoad\b/.test(out) ||
    /\bcb\.EVENT_/.test(out);

  // Rename SAPP timer(ms, "fn", ...) to sapp_timer(ms, "fn", ...) so it never collides with OpenCE's `timer` namespace
  out = out.replace(/(?<![\w.])timer\s*\(/g, () => {
    replacements++;
    return "sapp_timer(";
  });

  // Rewrite simple read_float(dyn + 0xE0) / 0xE4 / write_float(dyn + 0xE0/E4, val)
  out = out.replace(/write_float\s*\(\s*([A-Za-z_]\w*)\s*\+\s*0x[eE]0\s*,\s*([^)]+)\)/g, (_m, _v, val) => {
    replacements++;
    return `-- [Ported from SAPP +0xE0] replace obj var with player:set_health(${val.trim()})`;
  });
  out = out.replace(/write_float\s*\(\s*([A-Za-z_]\w*)\s*\+\s*0x[eE]4\s*,\s*([^)]+)\)/g, (_m, _v, val) => {
    replacements++;
    return `-- [Ported from SAPP +0xE4] replace obj var with player:set_shields(${val.trim()})`;
  });

  // Flag remaining low-level SAPP memory primitives & FFI
  if (/\brequire\s*\(\s*['"]ffi['"]\s*\)/.test(out)) {
    warnings.push("LuaJIT FFI (`require('ffi')`) is disabled in OpenCE's sandboxed Lua 5.4 VM.");
  }
  if (/\b(sig_scan|safe_read|safe_write)\b/.test(out)) {
    warnings.push("Low-level memory scanning (`sig_scan`/`safe_read`) must be replaced with OpenCE `studio`/`player`/`world` APIs.");
  }
  if (/\b(read_dword|read_word|read_byte|read_float|read_bit|write_dword|write_float|write_byte)\b/.test(out)) {
    warnings.push("Detected direct SAPP RAM read/write calls — OpenCE compiles natively across platforms with different structs.");
  }
  if (/\bexecute_command\b/.test(out)) {
    warnings.push("`execute_command(...)` routes through OpenCE's allowlisted `server.command(...)`; disallowed admin/map/OS commands are blocked automatically.");
  }

  const lower = out.toLowerCase();
  for (const hint of OFFSET_HINTS) {
    if (lower.includes(hint.hex)) {
      warnings.push(`Detected Halo 1.10 offset ${hint.hex.toUpperCase()} (${hint.desc}): ${hint.suggestion}.`);
    }
  }

  return {
    translatedLua: out,
    detectedSapp,
    warnings,
    replacements,
  };
}
