import React, { useMemo } from "react";
import { Layers, RotateCcw, Sparkles, Zap } from "lucide-react";
import { MUTATOR_CATALOG, createDefaultMutators } from "../core/mutators";
import type { GametypeProject, MutatorBrickConfig } from "../core/schema";

interface Props {
  project: GametypeProject;
  onChange: (updater: (prev: GametypeProject) => GametypeProject) => void;
}

const CATEGORIES: Array<{ id: string; label: string }> = [
  { id: "all", label: "All Bricks" },
  { id: "Movement", label: "Movement" },
  { id: "Combat", label: "Combat" },
  { id: "World", label: "World" },
  { id: "Camera & Scale", label: "Camera & Scale" },
];

export const MutatorsPanel: React.FC<Props> = ({ project, onChange }) => {
  const [category, setCategory] = React.useState<string>("all");

  const brickMap = useMemo(() => {
    const map = new Map<string, MutatorBrickConfig>();
    for (const m of project.mutators) map.set(m.id, m);
    return map;
  }, [project.mutators]);

  const activeCount = useMemo(
    () => project.mutators.filter((m) => m.enabled).length,
    [project.mutators]
  );

  const visibleDefs = useMemo(
    () =>
      category === "all"
        ? MUTATOR_CATALOG
        : MUTATOR_CATALOG.filter((d) => d.category === category),
    [category]
  );

  const ensureBrick = (id: string, current: MutatorBrickConfig[]): MutatorBrickConfig[] => {
    if (current.some((m) => m.id === id)) return current;
    const def = MUTATOR_CATALOG.find((d) => d.id === id);
    return [
      ...current,
      {
        id,
        enabled: false,
        params: { ...(def?.defaultParams ?? {}) },
      },
    ];
  };

  const toggleBrick = (id: string, enabled: boolean) => {
    onChange((p) => {
      const list = ensureBrick(id, p.mutators);
      return {
        ...p,
        mutators: list.map((m) => (m.id === id ? { ...m, enabled } : m)),
      };
    });
  };

  const updateParam = (id: string, key: string, value: number | string | boolean) => {
    onChange((p) => {
      const list = ensureBrick(id, p.mutators);
      return {
        ...p,
        mutators: list.map((m) =>
          m.id === id ? { ...m, params: { ...m.params, [key]: value } } : m
        ),
      };
    });
  };

  const resetAllBricks = () => {
    onChange((p) => ({
      ...p,
      mutators: createDefaultMutators(),
    }));
  };

  return (
    <div className="space-y-4">
      <div className="bg-[#0e1624] border border-[#223452] rounded-xl p-4 space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#223452]">
          <div>
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <Layers className="w-4 h-4 text-sky-400" />
              Tier 1: Stackable Zero-Code Mutator Bricks
            </h2>
            <p className="text-slate-400">
              Toggle and stack gameplay mechanics visually — automatically compiled into sandboxed <code className="text-sky-300">Lua 5.4</code> alongside your Roles, Shop, Zones, Forge Props, and Triggers.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-1 rounded-lg bg-sky-950/60 border border-sky-500/40 text-sky-300 font-semibold">
              {activeCount} / {MUTATOR_CATALOG.length} Active
            </span>
            <button
              type="button"
              onClick={resetAllBricks}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#151f32] border border-[#223452] text-slate-300 hover:border-rose-500/50 hover:text-rose-200"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset All
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {CATEGORIES.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setCategory(c.id)}
              className={`px-3 py-1 rounded-lg font-medium border transition-colors ${
                category === c.id
                  ? "bg-[#2896FF] border-[#2896FF] text-white"
                  : "bg-[#090e17] border-[#223452] text-slate-300 hover:border-[#2896FF]/60"
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>

        {project.script.mode === "custom" && (
          <div className="bg-amber-950/40 border border-amber-500/40 rounded-lg px-3 py-2 text-amber-200 flex items-center justify-between gap-2">
            <span>
              Script Studio is currently in <strong>Custom Lua</strong> mode — changes to Mutator Bricks will appear when you regenerate or switch back to <strong>Generated</strong> mode.
            </span>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
        {visibleDefs.map((def) => {
          const state = brickMap.get(def.id) ?? {
            id: def.id,
            enabled: false,
            params: { ...def.defaultParams },
          };
          return (
            <div
              key={def.id}
              className={`rounded-xl border p-4 space-y-3 transition-colors ${
                state.enabled
                  ? "bg-[#0f1d32] border-[#2896FF]"
                  : "bg-[#0e1624] border-[#223452]"
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <Zap className={`w-3.5 h-3.5 ${state.enabled ? "text-sky-400" : "text-slate-500"}`} />
                    <span className="font-bold text-white text-sm">{def.label}</span>
                    <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-[#090e17] border border-[#223452] text-slate-400">
                      {def.category}
                    </span>
                  </div>
                  <p className="text-slate-400 leading-relaxed">{def.description}</p>
                </div>
                <label className="shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#090e17] border border-[#223452] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={state.enabled}
                    onChange={(e) => toggleBrick(def.id, e.target.checked)}
                    className="accent-[#2896FF]"
                  />
                  <span className={state.enabled ? "text-sky-300 font-semibold" : "text-slate-400"}>
                    {state.enabled ? "ON" : "OFF"}
                  </span>
                </label>
              </div>

              {state.enabled && def.paramSpecs.length > 0 && (
                <div className="pt-2 border-t border-[#223452]/70 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {def.paramSpecs.map((spec) => {
                    const val = state.params[spec.key] ?? def.defaultParams[spec.key];
                    if (spec.type === "boolean") {
                      return (
                        <label
                          key={spec.key}
                          className="flex items-center gap-2 bg-[#090e17] border border-[#223452] rounded-lg px-2.5 py-1.5 cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={Boolean(val)}
                            onChange={(e) => updateParam(def.id, spec.key, e.target.checked)}
                            className="accent-[#2896FF]"
                          />
                          <span className="text-slate-200">{spec.label}</span>
                        </label>
                      );
                    }
                    if (spec.type === "number") {
                      return (
                        <label key={spec.key} className="space-y-1">
                          <span className="text-slate-400 block">{spec.label}</span>
                          <input
                            type="number"
                            min={spec.min}
                            max={spec.max}
                            step={spec.step ?? 1}
                            value={Number(val)}
                            onChange={(e) => updateParam(def.id, spec.key, Number(e.target.value))}
                            className="w-full bg-[#090e17] border border-[#223452] rounded-lg px-2.5 py-1 font-mono text-white"
                          />
                        </label>
                      );
                    }
                    return (
                      <label key={spec.key} className="space-y-1 sm:col-span-2">
                        <span className="text-slate-400 block">{spec.label}</span>
                        <input
                          type="text"
                          value={String(val ?? "")}
                          onChange={(e) => updateParam(def.id, spec.key, e.target.value)}
                          className="w-full bg-[#090e17] border border-[#223452] rounded-lg px-2.5 py-1 font-mono text-white"
                        />
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="bg-[#0e1624] border border-[#223452] rounded-xl p-3 text-xs text-slate-400 flex items-center gap-2">
        <Sparkles className="w-4 h-4 text-sky-400 shrink-0" />
        <span>
          Tip: Need to customize one of these bricks further? Open <strong className="text-white">Script Studio</strong> and click <strong className="text-sky-300">Eject Visual + Bricks &rarr; Editable Lua</strong>.
        </span>
      </div>
    </div>
  );
};
