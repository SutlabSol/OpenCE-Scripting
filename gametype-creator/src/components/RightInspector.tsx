import React, { useMemo } from "react";
import { AlertCircle, AlertTriangle, CheckCircle2, Copy, FolderOpen, Play, Server } from "lucide-react";
import { copyTextToClipboard, isTauriDesktop } from "../core/bridge";
import { STUDIO_CAPS } from "../core/linter";
import { compileEffectiveLua } from "../core/luaGenerator";
import type { GametypeProject, LintDiagnostic } from "../core/schema";

interface Props {
  project: GametypeProject;
  compiledToml: string;
  diagnostics: LintDiagnostic[];
  openCEDir: string | null;
  onPickFolder: () => void;
  onLaunchClient: (dedicated: boolean) => void;
  onOpenLinter: () => void;
  onToast: (msg: string) => void;
}

export const RightInspector: React.FC<Props> = ({
  project,
  compiledToml,
  diagnostics,
  openCEDir,
  onPickFolder,
  onLaunchClient,
  onOpenLinter,
  onToast,
}) => {
  const byteSize = useMemo(() => new TextEncoder().encode(compiledToml).length, [compiledToml]);
  const luaLines = useMemo(() => {
    const raw = compileEffectiveLua(project).trim();
    return raw ? raw.split(/\r?\n/).length : 0;
  }, [project]);
  const errCount = diagnostics.filter((d) => d.severity === "error").length;
  const warnCount = diagnostics.filter((d) => d.severity === "warning").length;
  const bytePct = Math.min(100, Math.round((byteSize / STUDIO_CAPS.maxBytes) * 100));

  return (
    <aside className="haloce-scanline-box rounded-xl p-4 space-y-3 min-w-0">
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#2299ff]/40">
        <span className="text-xs font-bold uppercase tracking-wider text-white">
          Live Lua Studio .toml
        </span>
        <span className="px-2 py-0.5 rounded bg-[#031226] border border-[#2299ff]/60 text-[11px] font-mono text-sky-300">
          Lua 5.4 &middot; {project.script.mode.toUpperCase()}
        </span>
      </div>

      <div className="space-y-1.5 text-xs">
        <div className="flex items-center justify-between">
          <span className={`font-mono ${byteSize > STUDIO_CAPS.maxBytes ? "text-rose-400" : byteSize > STUDIO_CAPS.warnBytes ? "text-amber-300" : "text-slate-300"}`}>
            {byteSize.toLocaleString()} / {STUDIO_CAPS.maxBytes.toLocaleString()} bytes ({bytePct}%)
          </span>
          <button
            type="button"
            onClick={async () => {
              const ok = await copyTextToClipboard(compiledToml);
              onToast(ok ? "Copied Lua Studio .toml bundle to clipboard!" : "Clipboard copy failed in this context.");
            }}
            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#04152e] border border-[#2299ff]/60 text-sky-300 hover:border-white"
          >
            <Copy className="w-3 h-3" />
            Copy
          </button>
        </div>
        <div className="h-1.5 w-full rounded-full bg-[#030b18] border border-[#2299ff]/30 overflow-hidden">
          <div
            className={`h-full transition-all ${
              byteSize > STUDIO_CAPS.maxBytes
                ? "bg-rose-500"
                : byteSize > STUDIO_CAPS.warnBytes
                ? "bg-amber-400"
                : "bg-[#2299ff]"
            }`}
            style={{ width: `${bytePct}%` }}
          />
        </div>
      </div>

      <pre className="bg-[#030b18] border border-[#2299ff]/40 rounded-lg p-3 text-xs font-mono text-sky-200 overflow-auto max-h-[360px] leading-relaxed">
        {compiledToml}
      </pre>

      <div className="bg-[#030b18] border border-[#2299ff]/40 rounded-lg p-3 space-y-2 text-xs">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-white">Vanilla Client Sync (v45)</span>
          <button
            type="button"
            onClick={onOpenLinter}
            title="Inspect full diagnostics in Bundle & Linter"
            className={`inline-flex items-center gap-1 font-semibold hover:underline ${
              errCount > 0 ? "text-rose-400" : warnCount > 0 ? "text-amber-300" : "text-emerald-400"
            }`}
          >
            {errCount > 0 ? (
              <AlertCircle className="w-3.5 h-3.5" />
            ) : warnCount > 0 ? (
              <AlertTriangle className="w-3.5 h-3.5" />
            ) : (
              <CheckCircle2 className="w-3.5 h-3.5" />
            )}
            {errCount === 0 ? "Valid" : `${errCount} Error(s)`}
            {warnCount > 0 ? ` · ${warnCount} Warn` : ""}
          </button>
        </div>
        <div className="text-slate-400 space-y-1">
          <div className="flex justify-between">
            <span>Base Engine</span>
            <span className="font-mono text-slate-200">MP ({project.base})</span>
          </div>
          <div className="flex justify-between">
            <span>Roles / Shop / Zones / Forge</span>
            <span className="font-mono text-slate-200">
              {project.roles.length} / {project.shop.length} / {project.zones.length} / {project.forgeProps.length}
            </span>
          </div>
          <div className="flex justify-between">
            <span>Bricks / Keys / Script</span>
            <span className="font-mono text-slate-200">
              {project.mutators.filter((m) => m.enabled).length} / {project.abilities.filter((a) => a.enabled).length} &middot;{" "}
              {project.script.mode === "hybrid" ? "Hybrid" : project.script.mode === "custom" ? "Custom" : "Visual"} ({luaLines}L)
            </span>
          </div>
        </div>
        {isTauriDesktop() ? (
          <div className="pt-2 border-t border-[#2299ff]/30 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-400">OpenCE gametypes/</span>
              <button
                type="button"
                onClick={onPickFolder}
                className="inline-flex items-center gap-1 text-sky-300 hover:underline"
              >
                <FolderOpen className="w-3 h-3" />
                Change
              </button>
            </div>
            <div className="font-mono text-[11px] text-slate-300 truncate" title={openCEDir ?? "Manual Save Dialog"}>
              {openCEDir ?? "Pick OpenCE gametypes/ folder or export manually"}
            </div>
            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => onLaunchClient(false)}
                className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold hover:bg-emerald-500"
              >
                <Play className="w-3.5 h-3.5" />
                Save &amp; Launch
              </button>
              <button
                type="button"
                onClick={() => onLaunchClient(true)}
                className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#04152e] border border-[#2299ff]/60 text-sky-300 font-semibold hover:border-white"
              >
                <Server className="w-3.5 h-3.5" />
                Dedicated
              </button>
            </div>
          </div>
        ) : (
          <div className="pt-2 border-t border-[#2299ff]/30 text-[11px] text-slate-400 leading-relaxed">
            Export <code className="text-sky-300">.toml</code> and drop into <code className="text-sky-300">gametypes/</code>{" "}
            (Windows / Linux / Android), or import in the OpenCE Browser launcher&apos;s <strong className="text-slate-200">Gametypes</strong> tab.
          </div>
        )}
      </div>
    </aside>
  );
};
