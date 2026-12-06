import React, { useMemo, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Code2, Copy, RefreshCw, Sparkles, Upload } from "lucide-react";
import { compileEffectiveLua, generateVisualAndMutatorLua } from "../core/luaGenerator";
import { translateSappLua } from "../core/sappTranslator";
import type { GametypeProject, LintDiagnostic } from "../core/schema";

interface Props {
  project: GametypeProject;
  diagnostics: LintDiagnostic[];
  onChange: (updater: (prev: GametypeProject) => GametypeProject) => void;
  onToast: (msg: string) => void;
}

const API_SNIPPETS: Array<{ label: string; code: string }> = [
  {
    label: "HUD Notice",
    code: `match.broadcast("Custom event triggered!")\npl:hud_text("Status update")\n`,
  },
  {
    label: "Prop Transform",
    code: `pl:set_model("scenery\\\\c_storage\\\\c_storage")\n`,
  },
  {
    label: "Spawn Forge Prop",
    code: `local ax, ay, az = map.anchor("map_center")\nworld.spawn_prop("scenery\\\\c_storage\\\\c_storage", ax, ay, az, 0, 1.0)\n`,
  },
  {
    label: "Set Player Scale",
    code: `pl:set_scale(0.55)\n`,
  },
  {
    label: "3D Sound",
    code: `pl:play_sound("teleporter")\n`,
  },
  {
    label: "SAPP Hook",
    code: `register_callback(cb["EVENT_CHAT"], "OnChat")\nfunction OnChat(p, msg)\n  if msg == "!ping" then\n    say(p, "Pong!")\n    return false\n  end\nend\n`,
  },
];

export const ScriptStudioPanel: React.FC<Props> = ({
  project,
  diagnostics,
  onChange,
  onToast,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [sappPaste, setSappPaste] = useState("");
  const [sappReport, setSappReport] = useState<{
    warnings: string[];
    replacements: number;
  } | null>(null);

  const generatedLua = useMemo(() => generateVisualAndMutatorLua(project), [project]);
  const effectiveLua = useMemo(() => compileEffectiveLua(project), [project]);
  const luaLineCount = useMemo(() => effectiveLua.split(/\r?\n/).length, [effectiveLua]);
  const luaDiagnostics = useMemo(
    () =>
      diagnostics.filter(
        (d) => d.code.startsWith("LUA_") || d.code.startsWith("SAPP_") || d.section.startsWith("Lua")
      ),
    [diagnostics]
  );

  const setScript = (patch: Partial<GametypeProject["script"]>) => {
    onChange((p) => ({
      ...p,
      script: { ...p.script, ...patch },
    }));
  };

  const handleEjectToCustom = () => {
    setScript({
      mode: "custom",
      customLua: generatedLua,
    });
    onToast("Ejected visual rules & Mutator Bricks into Custom Lua editor.");
  };

  const handleTranslateSapp = (raw: string) => {
    if (!raw.trim()) return;
    const res = translateSappLua(raw);
    setSappReport({ warnings: res.warnings, replacements: res.replacements });
    setScript({
      mode: "custom",
      sappCompat: true,
      customLua: res.translatedLua,
    });
    onToast(
      `Imported SAPP script (${res.replacements} offset/API translation(s), ${res.warnings.length} note(s)).`
    );
  };

  const handleSappFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setSappPaste(text);
    handleTranslateSapp(text);
    e.target.value = "";
  };

  const insertSnippet = (snippet: string) => {
    if (project.script.mode !== "custom") {
      setScript({
        mode: "custom",
        customLua: `${generatedLua}\n${snippet}`,
      });
    } else {
      setScript({
        customLua: `${project.script.customLua.trimEnd()}\n\n${snippet}`,
      });
    }
    onToast("Inserted OpenCE Lua snippet.");
  };

  return (
    <div className="space-y-4 text-xs">
      {/* Header & Mode Switch */}
      <div className="bg-[#0e1624] border border-[#223452] rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#223452]">
          <div>
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <Code2 className="w-4 h-4 text-sky-400" />
              Tier 3: OpenCE Lua 5.4.9 Script Studio &amp; SAPP Migrator
            </h2>
            <p className="text-slate-400">
              Executes in a sandboxed 4 MiB / 150k-instruction Lua VM (<code className="text-sky-300">studio_lua.c</code>) with native <code className="text-sky-300">player</code>, <code className="text-sky-300">world</code>, <code className="text-sky-300">map</code>, <code className="text-sky-300">match</code>, <code className="text-sky-300">timer</code>, <code className="text-sky-300">bots</code>, and SAPP hooks.
            </p>
          </div>
          <span className="px-2.5 py-1 rounded-lg bg-[#090e17] border border-[#223452] font-mono text-sky-300">
            {luaLineCount} lines · {(new TextEncoder().encode(effectiveLua).length / 1024).toFixed(1)} KiB
          </span>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setScript({ mode: "generated" })}
              className={`px-3 py-1.5 rounded-lg font-semibold border ${
                project.script.mode === "generated"
                  ? "bg-[#2896FF] border-[#2896FF] text-white"
                  : "bg-[#090e17] border-[#223452] text-slate-300 hover:border-[#2896FF]/60"
              }`}
            >
              Generated (Visual + Mutator Bricks)
            </button>
            <button
              type="button"
              onClick={() =>
                setScript({
                  mode: "custom",
                  customLua: project.script.customLua.trim() ? project.script.customLua : generatedLua,
                })
              }
              className={`px-3 py-1.5 rounded-lg font-semibold border ${
                project.script.mode === "custom"
                  ? "bg-[#2896FF] border-[#2896FF] text-white"
                  : "bg-[#090e17] border-[#223452] text-slate-300 hover:border-[#2896FF]/60"
              }`}
            >
              Custom Lua Editor
            </button>
            <button
              type="button"
              onClick={handleEjectToCustom}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-950/50 border border-emerald-500/40 text-emerald-300 hover:bg-emerald-900/50 font-medium"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Eject Visual + Bricks &rarr; Editable Lua
            </button>
          </div>

          <label className="flex items-center gap-2 bg-[#090e17] border border-[#223452] rounded-lg px-3 py-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={project.script.sappCompat}
              onChange={(e) => setScript({ sappCompat: e.target.checked })}
              className="accent-[#2896FF]"
            />
            <span className="font-medium text-sky-300">Enable SAPP Compat Shim (`cb`, `say`, `get_var`)</span>
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <span className="text-slate-400 block">
              Optional Relative Script Path (<code className="text-sky-300">script_file</code>, leave empty for inline single-file TOML)
            </span>
            <div className="flex gap-1.5">
              <input
                type="text"
                value={project.script.scriptFile}
                onChange={(e) => setScript({ scriptFile: e.target.value })}
                placeholder="e.g. scripts/custom_mode.lua (optional)"
                className="flex-1 bg-[#090e17] border border-[#223452] rounded-lg px-2.5 py-1.5 font-mono text-white"
              />
              {project.script.scriptFile.trim() && (
                <button
                  type="button"
                  onClick={() => setScript({ scriptFile: "" })}
                  className="px-2.5 py-1.5 rounded-lg bg-[#151f32] border border-[#223452] text-slate-300 hover:border-rose-500/50"
                >
                  Clear
                </button>
              )}
            </div>
            {project.script.scriptFile.trim() && (
              <div className="text-[11px] text-amber-300">
                External mode active: TOML export emits <code>file = &quot;{project.script.scriptFile.trim()}&quot;</code> instead of inline Lua.
              </div>
            )}
          </div>
          <div className="space-y-1">
            <span className="text-slate-400 block">Quick Insert OpenCE Lua Snippets</span>
            <div className="flex flex-wrap gap-1.5">
              {API_SNIPPETS.map((s) => (
                <button
                  key={s.label}
                  type="button"
                  onClick={() => insertSnippet(s.code)}
                  className="px-2 py-1 rounded bg-[#151f32] border border-[#223452] text-sky-300 hover:border-[#2896FF]"
                >
                  + {s.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Lua Code Editor / Viewer */}
      <div className="bg-[#0e1624] border border-[#223452] rounded-xl p-4 space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-white">
            {project.script.mode === "custom"
              ? "Editable Custom Lua 5.4 Script"
              : "Live Generated Lua 5.4 Preview (Read-only — click Custom or Eject to edit)"}
          </span>
          <button
            type="button"
            onClick={async () => {
              await navigator.clipboard.writeText(effectiveLua);
              onToast("Copied Lua 5.4 script to clipboard.");
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#151f32] border border-[#223452] text-sky-300 hover:border-[#2896FF]"
          >
            <Copy className="w-3.5 h-3.5" />
            Copy Lua
          </button>
        </div>

        <textarea
          value={effectiveLua}
          readOnly={project.script.mode !== "custom"}
          onChange={(e) => setScript({ customLua: e.target.value })}
          spellCheck={false}
          rows={18}
          className={`w-full bg-[#070b12] border border-[#223452] rounded-lg p-3 font-mono text-xs leading-relaxed focus:outline-none focus:border-[#2896FF] ${
            project.script.mode === "custom" ? "text-emerald-200" : "text-sky-200 opacity-90"
          }`}
        />

        {luaDiagnostics.length === 0 ? (
          <div className="flex items-center gap-2 text-emerald-300 bg-emerald-950/30 border border-emerald-500/30 rounded-lg px-3 py-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>Lua static &amp; sandbox checks passed (no forbidden OS/IO/memory calls or unbalanced blocks detected).</span>
          </div>
        ) : (
          <div className="space-y-1.5">
            {luaDiagnostics.map((d, i) => (
              <div
                key={`${d.code}-${i}`}
                className={`flex items-start gap-2 rounded-lg px-3 py-2 border ${
                  d.severity === "error"
                    ? "bg-rose-950/40 border-rose-500/40 text-rose-200"
                    : "bg-amber-950/40 border-amber-500/40 text-amber-200"
                }`}
              >
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <span className="font-mono font-bold mr-2">[{d.code}]</span>
                  <span>{d.message}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* SAPP .lua Auto-Translator */}
      <div className="bg-[#0e1624] border border-[#223452] rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#223452]">
          <div>
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-amber-400" />
              Legacy SAPP .lua Auto-Importer &amp; Offset Translator
            </h3>
            <p className="text-slate-400">
              Automatically translates Windows SAPP <code className="text-sky-300">read_dword</code> / <code className="text-sky-300">write_float</code> / <code className="text-sky-300">get_dynamic_player</code> offset hacks into safe cross-platform OpenCE <code className="text-sky-300">player.*</code> / <code className="text-sky-300">world.*</code> API calls.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept=".lua,.txt"
              onChange={handleSappFileUpload}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#151f32] border border-[#223452] text-sky-300 hover:border-[#2896FF] font-semibold"
            >
              <Upload className="w-3.5 h-3.5" />
              Import .lua File
            </button>
            <button
              type="button"
              onClick={() => handleTranslateSapp(sappPaste)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#2896FF] text-white hover:bg-[#1e7ee0] font-semibold"
            >
              Translate &amp; Load
            </button>
          </div>
        </div>

        <textarea
          value={sappPaste}
          onChange={(e) => setSappPaste(e.target.value)}
          placeholder="Paste a legacy SAPP .lua script here (e.g. using api_version, register_callback, read_float(dyn + 0xE0), say_all) and click Translate & Load..."
          spellCheck={false}
          rows={6}
          className="w-full bg-[#090e17] border border-[#223452] rounded-lg p-2.5 font-mono text-xs text-slate-200"
        />

        {sappReport && (
          <div className="bg-[#090e17] border border-[#223452] rounded-lg p-3 space-y-2">
            <div className="font-semibold text-white">
              Translation Summary ({sappReport.replacements} automatic rewrite(s), {sappReport.warnings.length} manual review note(s))
            </div>
            {sappReport.warnings.length > 0 && (
              <ul className="list-disc pl-5 text-amber-300 space-y-0.5 text-[11px]">
                {sappReport.warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
