import React, { useMemo } from "react";
import { Layers, RotateCcw, Sparkles, Zap } from "lucide-react";
import { MUTATOR_CATALOG, MUTATOR_COMBO_PACKS, createDefaultMutators } from "../core/mutators";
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

  const applyComboPack = (brickIds: string[]) => {
    onChange((p) => {
      const baseList = createDefaultMutators().map((d) => {
        const cur = p.mutators.find((m) => m.id === d.id);
        return cur ? { ...d, enabled: cur.enabled, params: { ...d.params, ...cur.params } } : d;
      });
      return {
        ...p,
        mutators: baseList.map((m) => (brickIds.includes(m.id) ? { ...m, enabled: true } : m)),
      };
    });
  };

  return (
    <div className="space-y-4">
      <div className="haloce-scanline-box rounded-xl p-4 space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#2299ff]/40">
          <div>
            <h2 className="text-sm font-bold text-white flex items-center gap-2 uppercase tracking-wider">
              <Layers className="w-4 h-4 text-[#36afff]" />
              Tier 1: Stackable Mutator Bricks (24 Mechanics)
            </h2>
            <p className="text-slate-300">
              Toggle and stack gameplay mechanics visually — stacks cleanly in both <strong>Visual</strong> and <strong>Hybrid</strong> preset modes.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-1 rounded-lg bg-[#031226] border border-[#2299ff]/60 text-sky-300 font-semibold">
              {activeCount} / {MUTATOR_CATALOG.length} Active
            </span>
            <button
              type="button"
              onClick={resetAllBricks}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#04152e] border border-[#2299ff]/50 text-slate-300 hover:border-rose-500/50 hover:text-rose-200"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset All
            </button>
          </div>
        </div>

        {/* One-Click Combo Packs */}
        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          <span className="text-[11px] font-bold uppercase tracking-wider text-[#7cc0ff]">
            Combo Packs:
          </span>
          {MUTATOR_COMBO_PACKS.map((pk) => (
            <button
              key={pk.id}
              type="button"
              onClick={() => applyComboPack(pk.brickIds)}
              title={pk.description}
              className="px-2.5 py-1 rounded bg-[#04152e] border border-[#2299ff]/60 text-sky-200 hover:border-white hover:bg-[#113d77] font-semibold"
            >
              + {pk.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap gap-1.5">
          {CATEGORIES.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setCategory(c.id)}
              className={`px-3 py-1 rounded-lg font-bold border transition-colors ${
                category === c.id ? "haloce-tab-active" : "haloce-tab"
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>

        {project.script.mode === "custom" && (
          <div className="bg-amber-950/40 border border-amber-500/40 rounded-lg px-3 py-2 text-amber-200 flex items-center justify-between gap-2">
            <span>
              Script Studio is in <strong>Custom Lua</strong> mode — switch to <strong>Hybrid Stack</strong> or <strong>Visual</strong> so Mutator Bricks stack automatically.
            </span>
            <button
              type="button"
              onClick={() => onChange((p) => ({ ...p, script: { ...p.script, mode: "hybrid" } }))}
              className="px-2.5 py-1 rounded bg-amber-600 text-white font-semibold shrink-0"
            >
              Enable Hybrid Stack
            </button>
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
                  ? "haloce-row-active"
                  : "haloce-card"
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
