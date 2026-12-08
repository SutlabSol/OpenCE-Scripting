import React from "react";
import { AlertTriangle, CheckCircle2, ShieldCheck, XCircle } from "lucide-react";
import { STUDIO_CAPS } from "../core/linter";
import type { GametypeProject, LintDiagnostic } from "../core/schema";

interface Props {
  project: GametypeProject;
  compiledToml: string;
  diagnostics: LintDiagnostic[];
}

export const ScriptLinterPanel: React.FC<Props> = ({
  project,
  compiledToml,
  diagnostics,
}) => {
  const byteSize = new TextEncoder().encode(compiledToml).length;

  const meters = [
    { label: "Mutators", cur: project.mutators.filter((m) => m.enabled).length, max: STUDIO_CAPS.mutators },
    { label: "Abilities", cur: project.abilities.filter((a) => a.enabled).length, max: STUDIO_CAPS.abilities },
    { label: "Roles", cur: project.roles.length, max: STUDIO_CAPS.roles },
    { label: "Shop Items", cur: project.shop.length, max: STUDIO_CAPS.shop },
    { label: "Tag Remaps", cur: project.remaps.length, max: STUDIO_CAPS.remaps },
    { label: "Zones", cur: project.zones.length, max: STUDIO_CAPS.zones },
    { label: "Triggers", cur: project.triggers.length, max: STUDIO_CAPS.triggers },
    { label: "Forge Props", cur: project.forgeProps.length, max: STUDIO_CAPS.forgeProps },
    { label: "TOML KiB", cur: Math.ceil(byteSize / 1024), max: 256 },
  ];

  return (
    <div className="space-y-4">
      <div className="haloce-scanline-box rounded-xl p-4 space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#223452]">
          <div>
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              Lua 5.4 Studio Runtime Capacity &amp; Wire Compliance
            </h2>
            <p className="text-slate-400">
              Compiled bundles execute in the sandboxed <code className="text-sky-300">Lua 5.4.9</code> VM inside <code className="text-sky-300">studio_lua.c</code> (8 MiB cap, 400k-instruction watchdog, 128P HUD sync) over additive <code className="text-sky-300">Msg 108/109</code>.
            </p>
          </div>
          <span className="px-2.5 py-1 rounded bg-emerald-950/60 border border-emerald-500/40 text-emerald-300 font-semibold">
            v44 Wire Safe
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
          {meters.map((m) => {
            const pct = Math.min(100, Math.round((m.cur / m.max) * 100));
            const over = m.cur > m.max;
            return (
              <div key={m.label} className="bg-[#090e17] border border-[#223452] rounded-lg p-2.5 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">{m.label}</span>
                  <span className={`font-mono font-bold ${over ? "text-rose-400" : "text-white"}`}>
                    {m.cur} / {m.max}
                  </span>
                </div>
                <div className="h-1.5 bg-[#151f32] rounded-full overflow-hidden">
                  <div
                    className={`h-full ${over ? "bg-rose-500" : "bg-[#2896FF]"}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Linter Diagnostics */}
      <div className="haloce-card rounded-xl p-4 space-y-2.5">
        <h3 className="text-sm font-bold text-white border-b border-[#223452] pb-2">
          Pre-Export Validator &amp; Diagnostics ({diagnostics.length})
        </h3>
        <div className="space-y-2 text-xs">
          {diagnostics.map((d, i) => (
            <div
              key={`${d.code}_${i}`}
              className={`flex items-start gap-2.5 rounded-lg p-2.5 border ${
                d.severity === "error"
                  ? "bg-rose-950/40 border-rose-500/40 text-rose-200"
                  : d.severity === "warning"
                  ? "bg-amber-950/40 border-amber-500/40 text-amber-200"
                  : "bg-emerald-950/30 border-emerald-500/30 text-emerald-200"
              }`}
            >
              {d.severity === "error" ? (
                <XCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
              ) : d.severity === "warning" ? (
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
              ) : (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-400" />
              )}
              <div>
                <div className="font-mono font-bold">
                  [{d.section}] {d.code}
                </div>
                <div className="text-slate-200">{d.message}</div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
