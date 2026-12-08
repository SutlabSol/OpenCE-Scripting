import React from "react";
import { RotateCcw, Sliders, Users } from "lucide-react";
import { hasAnyVisualCustomizationsForHybrid } from "../core/luaGenerator";
import type { GametypeProject, LobbyScale, ScriptSettings } from "../core/schema";

interface Props {
  project: GametypeProject;
  onChange: (updater: (prev: GametypeProject) => GametypeProject) => void;
  onNavigateTab?: (tab: "mutators" | "abilities" | "presets") => void;
}

export const ModeKnobsPanel: React.FC<Props> = ({ project, onChange, onNavigateTab }) => {
  const hasKnobs = project.presetParamSpecs.length > 0;
  const visualActiveInHybrid = hasAnyVisualCustomizationsForHybrid(project);

  const setScriptMode = (mode: ScriptSettings["mode"]) => {
    onChange((p) => ({ ...p, script: { ...p.script, mode } }));
  };

  const setParam = (key: string, val: number | boolean | string) => {
    onChange((p) => ({
      ...p,
      presetParams: { ...p.presetParams, [key]: val },
    }));
  };

  const stepNumberParam = (key: string, delta: number, min = 0, max = 999) => {
    const cur = Number(project.presetParams[key] ?? min);
    const next = Math.max(min, Math.min(max, Number((cur + delta).toFixed(3))));
    setParam(key, next);
  };

  const applyLobbyScale = (scale: LobbyScale) => {
    onChange((p) => {
      const nextParams = { ...p.presetParams };
      let scoreToWin = p.universal.scoreToWin;
      let timeLimit = p.options.timeLimit;
      let respawnTime = p.universal.respawnTime;

      const isObj = p.base === "ctf" || p.base === "infection";
      const isTickets = "starting_tickets" in nextParams;

      if (scale === "2-16") {
        scoreToWin = isObj ? 3 : p.base === "king" || p.base === "team_king" || p.base === "oddball" || p.base === "team_oddball" ? 100 : 25;
        timeLimit = 12;
        respawnTime = 5;
        if ("alpha_count" in nextParams) nextParams.alpha_count = 1;
        if ("starting_tickets" in nextParams) nextParams.starting_tickets = 150;
        if ("max_titans" in nextParams) nextParams.max_titans = 1;
        if ("start_radius" in nextParams) nextParams.start_radius = 55;
      } else if (scale === "16-32") {
        scoreToWin = isObj ? 5 : p.base === "king" || p.base === "team_king" || p.base === "oddball" || p.base === "team_oddball" ? 180 : 75;
        timeLimit = 15;
        respawnTime = 6;
        if ("alpha_count" in nextParams) nextParams.alpha_count = 2;
        if ("starting_tickets" in nextParams) nextParams.starting_tickets = 250;
        if ("max_titans" in nextParams) nextParams.max_titans = 2;
        if ("start_radius" in nextParams) nextParams.start_radius = 75;
      } else {
        scoreToWin = isObj ? 5 : isTickets ? 400 : p.base === "king" || p.base === "team_king" || p.base === "oddball" || p.base === "team_oddball" ? 250 : 150;
        timeLimit = 20;
        respawnTime = 5;
        if ("alpha_count" in nextParams) nextParams.alpha_count = 4;
        if ("starting_tickets" in nextParams) nextParams.starting_tickets = 400;
        if ("max_titans" in nextParams) nextParams.max_titans = 4;
        if ("start_radius" in nextParams) nextParams.start_radius = 95;
      }

      return {
        ...p,
        meta: {
          ...p.meta,
          lobbyScale: scale,
          playerCount:
            scale === "2-16"
              ? "2–16 Players"
              : scale === "16-32"
              ? "16–32 Players"
              : "32–128 Players",
        },
        universal: {
          ...p.universal,
          scoreToWin,
          respawnTime,
        },
        options: {
          ...p.options,
          timeLimit,
        },
        presetParams: nextParams,
      };
    });
  };

  return (
    <div className="haloce-scanline-box rounded-xl overflow-hidden text-xs">
      <div className="haloce-scanline-header px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sliders className="w-4 h-4 text-[#36afff]" />
          <span className="font-bold uppercase tracking-wider text-white">
            Hybrid Compiler &amp; Mode Knobs
          </span>
          {project.meta.category && (
            <span className="px-2 py-0.5 rounded bg-[#031226] border border-[#2299ff]/50 text-[#7cc0ff] font-semibold">
              {project.meta.category}
            </span>
          )}
        </div>

        {/* Script Mode Toggle (Hybrid / Generated / Custom) */}
        <div className="flex flex-wrap items-center gap-1">
          {(["hybrid", "generated", "custom"] as ScriptSettings["mode"][]).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setScriptMode(m)}
              className={`px-2.5 py-1 rounded font-bold uppercase tracking-wide border transition ${
                project.script.mode === m
                  ? "haloce-tab-active"
                  : "haloce-tab hover:text-white"
              }`}
            >
              {m === "hybrid" ? "Hybrid Stack" : m === "generated" ? "Visual Only" : "Custom Lua"}
            </button>
          ))}
        </div>
      </div>

      {/* OpenCE Green Cross-Play Bar */}
      <div className="opence-green-strip px-4 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold tracking-wide">
        <span>
          100% OPENCE CROSS-PLAY COMPATIBLE (WIRE v44 + MSG 108/109) &middot;{" "}
          {project.script.mode === "hybrid"
            ? visualActiveInHybrid
              ? "HYBRID MERGE ACTIVE (PRESET + VISUAL STACK)"
              : "HYBRID READY (ADD MUTATORS, ABILITIES OR FORGE PROPS BELOW)"
            : project.script.mode === "generated"
            ? "VISUAL STUDIO LUA COMPILER"
            : "STANDALONE CUSTOM LUA"}
        </span>
        {onNavigateTab && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigateTab("mutators")}
              className="underline hover:text-white"
            >
              + Mutator Bricks ({project.mutators.filter((m) => m.enabled).length})
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab("abilities")}
              className="underline hover:text-white"
            >
              + Keybinds ({project.abilities.filter((a) => a.enabled).length})
            </button>
          </div>
        )}
      </div>

      {/* Armor Hall Spinner Rows for Preset Mode Knobs */}
      <div className="p-3 space-y-2">
        {/* 128-Player Lobby Scale Tuner Bar */}
        <div className="haloce-row px-3 py-2 rounded-lg border border-[#2299ff]/40 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Users className="w-4 h-4 text-[#36afff] shrink-0" />
            <div>
              <div className="font-bold uppercase tracking-wide text-white">
                Lobby Scale Preset ({project.meta.playerCount || "2–128 Players"})
              </div>
              <div className="text-[11px] text-[#7cc0ff]">
                Auto-scales Win Score, Time Limit, Respawn Timer &amp; massive script tuning (up to 128 slots)
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1">
            {(
              [
                { id: "2-16", label: "Small 2–16" },
                { id: "16-32", label: "BTB 16–32" },
                { id: "32-128", label: "Massive 32–128" },
              ] as { id: LobbyScale; label: string }[]
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => applyLobbyScale(opt.id)}
                className={`px-2.5 py-1 rounded font-bold uppercase tracking-wide border transition ${
                  project.meta.lobbyScale === opt.id
                    ? "haloce-tab-active"
                    : "haloce-tab hover:text-white"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
        {hasKnobs ? (
          <div className="divide-y divide-[#2299ff]/20 border border-[#2299ff]/40 rounded-lg overflow-hidden">
            {project.presetParamSpecs.map((spec) => {
              const val = project.presetParams[spec.key];
              return (
                <div
                  key={spec.key}
                  className="haloce-row px-3 py-2 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="font-bold uppercase tracking-wide text-white">
                      {spec.label}
                    </div>
                    {spec.hint && (
                      <div className="text-[11px] text-[#7cc0ff]">{spec.hint}</div>
                    )}
                  </div>

                  {spec.type === "boolean" ? (
                    <button
                      type="button"
                      onClick={() => setParam(spec.key, !Boolean(val))}
                      className={`px-3 py-1 rounded font-bold uppercase tracking-wider border ${
                        val
                          ? "bg-emerald-900/60 border-emerald-400 text-emerald-200"
                          : "bg-[#031024] border-[#2299ff]/50 text-slate-300"
                      }`}
                    >
                      &lt; {val ? "ENABLED" : "DISABLED"} &gt;
                    </button>
                  ) : spec.type === "select" ? (
                    <select
                      value={String(val ?? spec.options?.[0]?.value ?? "")}
                      onChange={(e) => setParam(spec.key, e.target.value)}
                      className="bg-[#031024] border border-[#2299ff] rounded px-2.5 py-1 text-white font-semibold"
                    >
                      {(spec.options ?? []).map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  ) : spec.type === "number" ? (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          stepNumberParam(spec.key, -(spec.step ?? 1), spec.min ?? 0, spec.max ?? 9999)
                        }
                        className="px-2 py-0.5 rounded bg-[#031024] border border-[#2299ff]/60 text-sky-300 hover:border-white font-mono"
                      >
                        &lt;
                      </button>
                      <input
                        type="number"
                        min={spec.min}
                        max={spec.max}
                        step={spec.step ?? 1}
                        value={Number(val ?? spec.min ?? 0)}
                        onChange={(e) => setParam(spec.key, Number(e.target.value))}
                        className="w-20 bg-[#031024] border border-[#2299ff] rounded px-2 py-0.5 text-center font-mono font-bold text-white"
                      />
                      {spec.unit && <span className="text-sky-300 font-mono">{spec.unit}</span>}
                      <button
                        type="button"
                        onClick={() =>
                          stepNumberParam(spec.key, spec.step ?? 1, spec.min ?? 0, spec.max ?? 9999)
                        }
                        className="px-2 py-0.5 rounded bg-[#031024] border border-[#2299ff]/60 text-sky-300 hover:border-white font-mono"
                      >
                        &gt;
                      </button>
                    </div>
                  ) : (
                    <input
                      type="text"
                      value={String(val ?? "")}
                      onChange={(e) => setParam(spec.key, e.target.value)}
                      className="w-44 bg-[#031024] border border-[#2299ff] rounded px-2 py-1 font-mono text-white"
                    />
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2 bg-[#031024]/80 border border-[#2299ff]/30 rounded-lg px-3 py-2 text-slate-300">
            <span>
              This gametype uses universal Halo rules, Mutator Bricks, and Abilities directly — adjust settings below or browse <strong>Hybrid Knobs</strong> presets in the Gallery.
            </span>
            {onNavigateTab && (
              <button
                type="button"
                onClick={() => onNavigateTab("presets")}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#0b3366] border border-[#2299ff] text-white font-semibold hover:bg-[#15529e]"
              >
                <RotateCcw className="w-3 h-3" />
                Browse 47 Presets
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
