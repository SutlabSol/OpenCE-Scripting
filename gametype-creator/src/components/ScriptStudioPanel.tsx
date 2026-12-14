import React, { useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Code2,
  Copy,
  Play,
  RefreshCw,
  Search,
  Sparkles,
  Upload,
} from "lucide-react";
import { copyTextToClipboard } from "../core/bridge";
import { LUA_API_REFERENCE, runLuaDryRun, type DryRunReport } from "../core/dryRun";
import { compileEffectiveLua, generateVisualAndMutatorLua } from "../core/luaGenerator";
import { translateSappLua } from "../core/sappTranslator";
import type { GametypeProject, LintDiagnostic } from "../core/schema";

interface Props {
  project: GametypeProject;
  diagnostics: LintDiagnostic[];
  onChange: (updater: (prev: GametypeProject) => GametypeProject) => void;
  onToast: (msg: string) => void;
}

export const ScriptStudioPanel: React.FC<Props> = ({
  project,
  diagnostics,
  onChange,
  onToast,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [sappPaste, setSappPaste] = useState("");
  const [sappReport, setSappReport] = useState<{
    warnings: string[];
    replacements: number;
  } | null>(null);
  const [showApiDrawer, setShowApiDrawer] = useState(true);
  const [apiSearch, setApiSearch] = useState("");
  const [apiNs, setApiNs] = useState<string>("all");
  const [dryRunResult, setDryRunResult] = useState<DryRunReport | null>(null);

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

  const filteredApi = useMemo(() => {
    const q = apiSearch.trim().toLowerCase();
    return LUA_API_REFERENCE.filter((e) => {
      if (apiNs !== "all" && e.ns !== apiNs) return false;
      if (!q) return true;
      return `${e.ns} ${e.signature} ${e.description}`.toLowerCase().includes(q);
    });
  }, [apiSearch, apiNs]);

  const setScript = (patch: Partial<GametypeProject["script"]>) => {
    onChange((p) => ({
      ...p,
      script: { ...p.script, ...patch },
    }));
  };

  const handleEjectToCustom = () => {
    setScript({
      mode: "custom",
      customLua: effectiveLua,
    });
    onToast("Ejected effective Hybrid / Visual Lua into standalone Custom Lua editor.");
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
    const canEditCustom = project.script.mode === "custom" || project.script.mode === "hybrid";
    if (!canEditCustom) {
      setScript({
        mode: "hybrid",
        customLua: `${generatedLua}\n${snippet}`,
      });
      onToast("Switched to Hybrid Stack and inserted OpenCE Lua snippet.");
      return;
    }

    const baseText = project.script.customLua;
    const ta = textareaRef.current;
    if (ta && typeof ta.selectionStart === "number") {
      const start = ta.selectionStart;
      const end = ta.selectionEnd ?? start;
      const next = `${baseText.slice(0, start)}${snippet}${baseText.slice(end)}`;
      setScript({ customLua: next });
      const cursor = start + snippet.length;
      window.requestAnimationFrame(() => {
        textareaRef.current?.focus();
        textareaRef.current?.setSelectionRange(cursor, cursor);
      });
    } else {
      const prefix = baseText.trimEnd();
      const inserted = prefix ? `${prefix}\n\n${snippet}` : snippet;
      setScript({ customLua: inserted });
      window.requestAnimationFrame(() => {
        const el = textareaRef.current;
        if (el) {
          el.focus();
          el.setSelectionRange(inserted.length, inserted.length);
        }
      });
    }
    onToast("Inserted OpenCE Lua snippet.");
  };

  const handleTextareaKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== "Tab" || project.script.mode === "generated") return;
    e.preventDefault();
    const ta = e.currentTarget;
    const val = ta.value;
    const start = ta.selectionStart;
    const end = ta.selectionEnd;

    if (e.shiftKey) {
      const lineStart = val.lastIndexOf("\n", Math.max(0, start - 1)) + 1;
      const lineText = val.slice(lineStart, end);
      if (lineText.startsWith("  ")) {
        const next = `${val.slice(0, lineStart)}${val.slice(lineStart + 2)}`;
        setScript({ customLua: next });
        const ns = Math.max(lineStart, start - 2);
        const ne = Math.max(lineStart, end - 2);
        window.requestAnimationFrame(() => {
          textareaRef.current?.setSelectionRange(ns, ne);
        });
      }
      return;
    }

    const next = `${val.slice(0, start)}  ${val.slice(end)}`;
    setScript({ customLua: next });
    window.requestAnimationFrame(() => {
      textareaRef.current?.setSelectionRange(start + 2, start + 2);
    });
  };

  const handleRunDryRun = () => {
    const report = runLuaDryRun(effectiveLua, project);
    setDryRunResult(report);
    onToast(
      report.ok
        ? `Dry-Run passed! Verified ${report.hooksDetected.length} hooks across 7 match lifecycle stages.`
        : `Dry-Run found ${report.errorCount} error(s) — check Script Studio trace.`
    );
  };

  const editableSource = project.script.mode === "generated" ? effectiveLua : project.script.customLua;

  return (
    <div className="space-y-4 text-xs">
      {/* Header & Mode Switch */}
      <div className="haloce-scanline-box rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#2299ff]/40">
          <div>
            <h2 className="text-sm font-bold text-white flex items-center gap-2 uppercase tracking-wider">
              <Code2 className="w-4 h-4 text-[#36afff]" />
              Tier 3: OpenCE Lua 5.4.9 Script Studio, API Reference &amp; Dry-Run
            </h2>
            <p className="text-slate-300">
              Executes inside <code className="text-sky-300">studio_lua.c</code> (8 MiB heap, 400k-instruction watchdog, 128P HUD sync, 54 Player methods, 14 Object methods, 29 events).
            </p>
          </div>
          <span className="px-2.5 py-1 rounded-lg bg-[#031024] border border-[#2299ff]/60 font-mono text-sky-300">
            {luaLineCount} lines &middot; {(new TextEncoder().encode(effectiveLua).length / 1024).toFixed(1)} KiB
          </span>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() =>
                setScript({
                  mode: "hybrid",
                  customLua: project.script.customLua.trim() ? project.script.customLua : generatedLua,
                })
              }
              className={`px-3 py-1.5 rounded-lg font-bold border ${
                project.script.mode === "hybrid" ? "haloce-tab-active" : "haloce-tab"
              }`}
            >
              Hybrid Stack (Preset + Visual)
            </button>
            <button
              type="button"
              onClick={() => setScript({ mode: "generated" })}
              className={`px-3 py-1.5 rounded-lg font-bold border ${
                project.script.mode === "generated" ? "haloce-tab-active" : "haloce-tab"
              }`}
            >
              Visual Only
            </button>
            <button
              type="button"
              onClick={() =>
                setScript({
                  mode: "custom",
                  customLua: project.script.customLua.trim() ? project.script.customLua : generatedLua,
                })
              }
              className={`px-3 py-1.5 rounded-lg font-bold border ${
                project.script.mode === "custom" ? "haloce-tab-active" : "haloce-tab"
              }`}
            >
              Custom Lua
            </button>
            <button
              type="button"
              onClick={handleEjectToCustom}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-950/60 border border-emerald-500/50 text-emerald-300 hover:bg-emerald-900/60 font-semibold"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Flatten All &rarr; Custom Lua
            </button>
          </div>

          <label className="flex items-center gap-2 bg-[#031024] border border-[#2299ff]/50 rounded-lg px-3 py-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={project.script.sappCompat}
              onChange={(e) => setScript({ sappCompat: e.target.checked })}
              className="accent-[#2299ff]"
            />
            <span className="font-medium text-sky-300">SAPP Compat Shim (`cb`, `say`, `get_var`)</span>
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
          <div className="space-y-1">
            <span className="text-[#7cc0ff] block">
              Optional Relative Script Path (<code className="text-white">script_file</code>)
            </span>
            <div className="flex gap-1.5">
              <input
                type="text"
                value={project.script.scriptFile}
                onChange={(e) => setScript({ scriptFile: e.target.value })}
                placeholder="e.g. scripts/custom_mode.lua (optional)"
                className="flex-1 bg-[#031024] border border-[#2299ff]/50 rounded-lg px-2.5 py-1.5 font-mono text-white"
              />
              {project.script.scriptFile.trim() && (
                <button
                  type="button"
                  onClick={() => setScript({ scriptFile: "" })}
                  className="px-2.5 py-1.5 rounded-lg bg-[#04152e] border border-[#2299ff]/50 text-slate-300"
                >
                  Clear
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowApiDrawer((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#04152e] border border-[#2299ff]/60 text-sky-300 hover:border-white font-semibold"
            >
              <BookOpen className="w-3.5 h-3.5" />
              {showApiDrawer ? "Hide" : "Show"} API Cheatsheet
            </button>
            <button
              type="button"
              onClick={handleRunDryRun}
              className="haloce-pill-focused px-4 py-1.5 font-extrabold inline-flex items-center gap-1.5"
            >
              <Play className="w-3.5 h-3.5" />
              Test Events Dry-Run
            </button>
          </div>
        </div>
      </div>

      {/* Collapsible Searchable 47-Method API Cheatsheet */}
      {showApiDrawer && (
        <div className="haloce-card rounded-xl p-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold uppercase tracking-wider text-white flex items-center gap-1.5">
              <BookOpen className="w-4 h-4 text-[#36afff]" />
              OpenCE Lua 5.4 Verified API Cheatsheet (Click any card to insert)
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-sky-400 absolute left-2 top-2" />
                <input
                  type="search"
                  value={apiSearch}
                  onChange={(e) => setApiSearch(e.target.value)}
                  placeholder="Filter API (e.g. raycast, navpoint, ammo)..."
                  className="pl-7 pr-2 py-1 bg-[#031024] border border-[#2299ff]/50 rounded text-white w-56"
                />
              </div>
              <select
                value={apiNs}
                onChange={(e) => setApiNs(e.target.value)}
                className="bg-[#031024] border border-[#2299ff]/50 rounded px-2 py-1 text-sky-300"
              >
                <option value="all">All Namespaces</option>
                <option value="player">pl:* (Player)</option>
                <option value="object">obj:* (Object)</option>
                <option value="studio">studio.*</option>
                <option value="world">world.*</option>
                <option value="map">map.*</option>
                <option value="match">match.*</option>
                <option value="bots">bots.*</option>
                <option value="server">server.*</option>
                <option value="storage">storage.*</option>
                <option value="timer">timer.*</option>
                <option value="events">Events &amp; Keys</option>
              </select>
            </div>
          </div>

          <div className="max-h-48 overflow-y-auto grid grid-cols-1 md:grid-cols-2 gap-1.5 pr-1">
            {filteredApi.map((item) => (
              <button
                key={item.signature}
                type="button"
                onClick={() => insertSnippet(item.snippet)}
                className="text-left haloce-row rounded-lg px-2.5 py-1.5 space-y-0.5"
              >
                <div className="font-mono font-bold text-white text-[11px] truncate">
                  {item.signature}
                </div>
                <div className="text-[11px] text-slate-400 line-clamp-1">{item.description}</div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Dry-Run Trace Output */}
      {dryRunResult && (
        <div
          className={`rounded-xl border p-3.5 space-y-2 ${
            dryRunResult.ok
              ? "bg-emerald-950/30 border-emerald-500/50"
              : "bg-rose-950/35 border-rose-500/50"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold text-white flex items-center gap-2">
              {dryRunResult.ok ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-rose-400" />
              )}
              Simulated Match Lifecycle Trace ({dryRunResult.errorCount} Errors &middot; {dryRunResult.warningCount} Warnings)
            </span>
            <span className="font-mono text-[11px] text-sky-300">
              Hooks: {dryRunResult.hooksDetected.join(", ") || "none"}
            </span>
          </div>
          <div className="space-y-1 font-mono text-[11px] max-h-44 overflow-y-auto">
            {dryRunResult.traces.map((t, i) => (
              <div
                key={`${t.phase}_${i}`}
                className={`px-2 py-1 rounded ${
                  t.status === "error"
                    ? "bg-rose-950/60 text-rose-200"
                    : t.status === "warn"
                    ? "bg-amber-950/50 text-amber-200"
                    : "bg-[#030b18]/80 text-slate-300"
                }`}
              >
                <span className="text-sky-300 font-bold">[{t.phase}]</span> {t.detail}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Lua Code Editor / Viewer */}
      <div className="haloce-scanline-box rounded-xl p-4 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-semibold text-white">
            {project.script.mode === "hybrid"
              ? "Preset Base Lua (Combined automatically with your Visual Stack on Export)"
              : project.script.mode === "custom"
              ? "Editable Standalone Custom Lua 5.4 Script"
              : "Live Generated Visual Stack Preview (Switch to Hybrid or Custom to edit)"}
          </span>
          <button
            type="button"
            onClick={async () => {
              const ok = await copyTextToClipboard(effectiveLua);
              onToast(ok ? "Copied effective Lua 5.4 script to clipboard." : "Clipboard copy failed.");
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#04152e] border border-[#2299ff]/60 text-sky-300 hover:border-white"
          >
            <Copy className="w-3.5 h-3.5" />
            Copy Full Lua
          </button>
        </div>

        <textarea
          ref={textareaRef}
          value={editableSource}
          readOnly={project.script.mode === "generated"}
          onChange={(e) => setScript({ customLua: e.target.value })}
          onKeyDown={handleTextareaKeyDown}
          spellCheck={false}
          rows={17}
          className={`w-full bg-[#020813] border border-[#2299ff]/50 rounded-lg p-3 font-mono text-xs leading-relaxed focus:outline-none focus:border-white ${
            project.script.mode === "generated" ? "text-sky-200 opacity-90" : "text-emerald-200"
          }`}
        />

        {project.script.mode === "hybrid" && (
          <details className="bg-[#030b18] border border-[#2299ff]/40 rounded-lg p-2.5">
            <summary className="cursor-pointer font-semibold text-sky-300">
              View Full Merged Hybrid Lua Output ({luaLineCount} lines)
            </summary>
            <pre className="mt-2 text-[11px] font-mono text-slate-300 overflow-x-auto max-h-56">
              {effectiveLua}
            </pre>
          </details>
        )}

        {luaDiagnostics.length === 0 ? (
          <div className="flex items-center gap-2 text-emerald-300 bg-emerald-950/30 border border-emerald-500/30 rounded-lg px-3 py-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>Lua static &amp; sandbox checks passed.</span>
          </div>
        ) : (
          <div className="space-y-1.5">
            {luaDiagnostics.map((d, i) => (
              <div
                key={`${d.code}-${i}`}
                className={`flex items-start gap-2 rounded-lg px-3 py-2 border ${
                  d.severity === "error"
                    ? "bg-rose-950/40 border-rose-500/40 text-rose-200"
                    : d.severity === "warning"
                    ? "bg-amber-950/40 border-amber-500/40 text-amber-200"
                    : "bg-emerald-950/30 border-emerald-500/30 text-emerald-200"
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
      <div className="haloce-card rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#2299ff]/40">
          <div>
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-amber-400" />
              Legacy SAPP .lua Auto-Importer &amp; Offset Translator
            </h3>
            <p className="text-slate-300">
              Translates Windows SAPP memory hacks into cross-platform OpenCE <code className="text-sky-300">player.*</code> / <code className="text-sky-300">world.*</code> calls.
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
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#04152e] border border-[#2299ff]/60 text-sky-300 hover:border-white font-semibold"
            >
              <Upload className="w-3.5 h-3.5" />
              Import .lua File
            </button>
            <button
              type="button"
              onClick={() => handleTranslateSapp(sappPaste)}
              className="haloce-pill-focused px-3.5 py-1.5 font-extrabold"
            >
              Translate &amp; Load
            </button>
          </div>
        </div>

        <textarea
          value={sappPaste}
          onChange={(e) => setSappPaste(e.target.value)}
          placeholder="Paste a legacy SAPP .lua script here..."
          spellCheck={false}
          rows={5}
          className="w-full bg-[#020813] border border-[#2299ff]/50 rounded-lg p-2.5 font-mono text-xs text-slate-200"
        />

        {sappReport && (
          <div className="bg-[#030b18] border border-[#2299ff]/40 rounded-lg p-3 space-y-2">
            <div className="font-semibold text-white">
              Translation Summary ({sappReport.replacements} automatic rewrite(s), {sappReport.warnings.length} note(s))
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
