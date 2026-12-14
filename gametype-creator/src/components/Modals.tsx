import React, { useEffect, useMemo, useState } from "react";
import { X } from "lucide-react";
import { cloneProject, createBlankProject, STARTER_PRESETS } from "../core/presets";
import type { BaseGametype, GametypeProject, PresetCategory } from "../core/schema";
import { APP_VERSION, RELEASE_NOTES } from "../version";

const BLANK_BASES: { base: BaseGametype; title: string; subtitle: string }[] = [
  { base: "slayer", title: "Blank Slayer", subtitle: "FFA kills, Juggernaut & target navpoints" },
  { base: "team_slayer", title: "Blank Team Slayer", subtitle: "Team fights, tactical rounds & Freeze Tag" },
  { base: "swat", title: "Blank SWAT", subtitle: "No shields, tactical precision weapons" },
  { base: "infection", title: "Blank Infection", subtitle: "Team-based zombie conversion setup" },
  { base: "gun_game", title: "Blank Gun Game", subtitle: "Slayer ladder progression baseline" },
  { base: "ctf", title: "Blank CTF", subtitle: "1-flag, 2-flag, Assault & Kills Score" },
  { base: "oddball", title: "Blank Oddball", subtitle: "Up to 16 balls, carrier speed & traits" },
  { base: "king", title: "Blank King", subtitle: "1–5 simultaneous hills & moving hill" },
  { base: "race", title: "Blank Race", subtitle: "Normal, Any Order, Rally checkpoints" },
];

const CATEGORIES: ("all" | PresetCategory)[] = [
  "all",
  "Massive 128",
  "Party",
  "Movement",
  "Tactical",
  "PvE / Bots",
  "Classic",
];

export const NewGametypeModal: React.FC<{
  open: boolean;
  onClose: () => void;
  onSelect: (project: GametypeProject) => void;
}> = ({ open, onClose, onSelect }) => {
  const [query, setQuery] = useState("");
  const [cat, setCat] = useState<"all" | PresetCategory>("all");

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const filteredPresets = useMemo(() => {
    const q = query.trim().toLowerCase();
    return STARTER_PRESETS.filter((p) => {
      if (cat !== "all" && (p.meta.category ?? "Classic") !== cat) return false;
      if (!q) return true;
      return `${p.meta.name} ${p.meta.id} ${p.base} ${p.meta.description} ${p.meta.tags.join(" ")}`
        .toLowerCase()
        .includes(q);
    });
  }, [query, cat]);

  if (!open) return null;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="haloce-scanline-box rounded-2xl max-w-4xl w-full max-h-[85vh] overflow-y-auto p-5 space-y-5 shadow-2xl"
      >
        <div className="flex items-center justify-between pb-3 border-b border-[#2299ff]/50">
          <div>
            <h2 className="haloce-font-title text-2xl leading-none">Create New Gametype</h2>
            <p className="text-xs text-[#7cc0ff] mt-1">
              Start completely from scratch or remix one of {STARTER_PRESETS.length} Hybrid Starter Presets.
            </p>
          </div>
          <button type="button" onClick={onClose} className="haloce-win-btn p-1.5 rounded-lg">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-2">
          <div className="text-xs font-bold uppercase tracking-wider text-[#7cc0ff]">
            Start From Scratch (Blank Templates)
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
            {BLANK_BASES.map((b) => (
              <button
                key={b.base}
                type="button"
                onClick={() => {
                  onSelect(createBlankProject(b.base));
                  onClose();
                }}
                className="text-left haloce-row rounded-xl p-3 space-y-1"
              >
                <div className="font-bold text-white">{b.title}</div>
                <div className="text-slate-300">{b.subtitle}</div>
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-bold uppercase tracking-wider text-[#7cc0ff]">
              Starter Presets ({filteredPresets.length} Ready to Remix in Hybrid Mode)
            </div>
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search presets (e.g. lava, portal, firefight, prop)..."
              className="bg-[#031024] border border-[#2299ff]/60 rounded-lg px-2.5 py-1 text-xs text-white w-72"
            />
          </div>

          <div className="flex flex-wrap gap-1.5 text-xs">
            {CATEGORIES.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setCat(c)}
                className={`px-3 py-1 rounded-full font-bold border ${
                  cat === c ? "haloce-pill-focused" : "haloce-tab"
                }`}
              >
                {c === "all" ? "All" : c}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
            {filteredPresets.map((p) => (
              <button
                key={p.meta.id}
                type="button"
                onClick={() => {
                  onSelect(cloneProject(p));
                  onClose();
                }}
                className="text-left haloce-row rounded-xl p-3 space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-white">{p.meta.name}</span>
                  <div className="flex items-center gap-1">
                    {p.presetParamSpecs.length > 0 && (
                      <span className="px-1.5 py-0.5 rounded bg-emerald-950/70 border border-emerald-400/50 text-emerald-300 text-[10px] font-bold">
                        KNOBS
                      </span>
                    )}
                    <span className="px-1.5 py-0.5 rounded bg-[#031226] border border-[#2299ff]/40 text-sky-300 font-mono">
                      {p.base}
                    </span>
                  </div>
                </div>
                <div className="text-slate-300">{p.meta.description}</div>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

export const WhatsNewModal: React.FC<{
  open: boolean;
  onClose: () => void;
}> = ({ open, onClose }) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="haloce-scanline-box rounded-2xl max-w-2xl w-full max-h-[85vh] overflow-y-auto p-5 space-y-4 shadow-2xl"
      >
        <div className="flex items-center justify-between pb-3 border-b border-[#2299ff]/50">
          <div className="flex items-center gap-3">
            <img
              src="./assets/icon/opence-icon-256.png"
              alt="OpenCE Emblem"
              className="w-10 h-10 rounded-lg border border-[#36afff]"
            />
            <div>
              <h2 className="haloce-font-title text-xl leading-none">
                OpenCE Gametype Creator v{APP_VERSION}
              </h2>
              <p className="text-xs text-[#7cc0ff] mt-0.5">
                Community Edition &mdash; Release History &amp; Engine Sync Notes
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="haloce-win-btn p-1.5 rounded-lg">
            <X className="w-4 h-4" />
          </button>
        </div>

        {RELEASE_NOTES.map((rel) => (
          <div key={rel.version} className="space-y-2 text-xs pb-3 border-b border-[#2299ff]/20 last:border-b-0">
            <div className="flex items-center justify-between">
              <span className="font-bold text-sky-300">
                v{rel.version} &mdash; {rel.title}
              </span>
              <span className="font-mono text-slate-400">{rel.date}</span>
            </div>
            <ul className="list-disc pl-5 space-y-1.5 text-slate-200">
              {rel.highlights.map((h) => (
                <li key={h}>{h}</li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </div>
  );
};
