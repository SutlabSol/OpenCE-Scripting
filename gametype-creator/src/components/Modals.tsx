import React, { useMemo, useState } from "react";
import { X } from "lucide-react";
import { cloneProject, createBlankProject, STARTER_PRESETS } from "../core/presets";
import type { BaseGametype, GametypeProject } from "../core/schema";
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

export const NewGametypeModal: React.FC<{
  open: boolean;
  onClose: () => void;
  onSelect: (project: GametypeProject) => void;
}> = ({ open, onClose, onSelect }) => {
  const [query, setQuery] = useState("");
  const filteredPresets = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return STARTER_PRESETS;
    return STARTER_PRESETS.filter((p) =>
      `${p.meta.name} ${p.meta.id} ${p.base} ${p.meta.description} ${p.meta.tags.join(" ")}`
        .toLowerCase()
        .includes(q)
    );
  }, [query]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
      <div className="bg-[#0e1624] border border-[#223452] rounded-2xl max-w-3xl w-full max-h-[85vh] overflow-y-auto p-5 space-y-5 shadow-2xl">
        <div className="flex items-center justify-between pb-3 border-b border-[#223452]">
          <div>
            <h2 className="text-base font-bold text-white">Create New Gametype</h2>
            <p className="text-xs text-slate-400">Start completely from scratch or remix one of the starter presets.</p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-[#151f32] text-slate-400">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-2">
          <div className="text-xs font-bold uppercase tracking-wider text-slate-400">Start From Scratch (Blank Templates)</div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
            {BLANK_BASES.map((b) => (
              <button
                key={b.base}
                type="button"
                onClick={() => {
                  onSelect(createBlankProject(b.base));
                  onClose();
                }}
                className="text-left bg-[#090e17] border border-[#223452] hover:border-[#2896FF] rounded-xl p-3 space-y-1 transition"
              >
                <div className="font-bold text-white">{b.title}</div>
                <div className="text-slate-400">{b.subtitle}</div>
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Starter Presets ({filteredPresets.length} Ready to Remix)
            </div>
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search presets (e.g. prop, storm, csgo, ctf)..."
              className="bg-[#090e17] border border-[#223452] rounded-lg px-2.5 py-1 text-xs text-white w-64"
            />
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
                className="text-left bg-[#090e17] border border-[#223452] hover:border-[#2896FF] rounded-xl p-3 space-y-1 transition"
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold text-white">{p.meta.name}</span>
                  <span className="px-1.5 py-0.5 rounded bg-[#151f32] text-sky-300 font-mono">
                    {p.base}
                  </span>
                </div>
                <div className="text-slate-400">{p.meta.description}</div>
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
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
      <div className="bg-[#0e1624] border border-[#223452] rounded-2xl max-w-xl w-full max-h-[85vh] overflow-y-auto p-5 space-y-4 shadow-2xl">
        <div className="flex items-center justify-between pb-3 border-b border-[#223452]">
          <div>
            <h2 className="text-base font-bold text-white">OpenCE Gametype Creator v{APP_VERSION}</h2>
            <p className="text-xs text-slate-400">What's New &amp; Engine Compatibility Notes</p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-[#151f32] text-slate-400">
            <X className="w-4 h-4" />
          </button>
        </div>

        {RELEASE_NOTES.map((rel) => (
          <div key={rel.version} className="space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-bold text-sky-300">v{rel.version} &mdash; {rel.title}</span>
              <span className="font-mono text-slate-500">{rel.date}</span>
            </div>
            <ul className="list-disc pl-5 space-y-1.5 text-slate-300">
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
