import React, { useMemo, useState } from "react";
import { Globe, HardDrive, RefreshCw, Send, UploadCloud } from "lucide-react";
import { inspectMapFile, rconHttpRequest } from "../core/bridge";
import { buildSubmissionMarkdown, normalizeProject } from "../core/compiler";
import { propHuntEligibleScenery } from "../core/linter";
import { COMMUNITY_LIBRARY_SEED, cloneProject, type CommunityCatalogEntry } from "../core/presets";
import type { GametypeProject, InspectedMapTags } from "../core/schema";

interface Props {
  project: GametypeProject;
  compiledToml: string;
  inspectedMap: InspectedMapTags | null;
  onLoadProject: (proj: GametypeProject) => void;
  onMapInspected: (tags: InspectedMapTags) => void;
  onToast: (msg: string) => void;
}

export const CommunityRconPanel: React.FC<Props> = ({
  project,
  compiledToml,
  inspectedMap,
  onLoadProject,
  onMapInspected,
  onToast,
}) => {
  const [subTab, setSubTab] = useState<"community" | "rcon">("community");
  const [catalogUrl, setCatalogUrl] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [baseFilter, setBaseFilter] = useState("all");
  const [entries, setEntries] = useState<CommunityCatalogEntry[]>(COMMUNITY_LIBRARY_SEED);

  const [serverUrl, setServerUrl] = useState("http://127.0.0.1:8080");
  const [password, setPassword] = useState("");
  const [token, setToken] = useState("");
  const [rconCommand, setRconCommand] = useState("sv_gametype_reload");
  const [rconLog, setRconLog] = useState<string>(
    "[ready] Point to your OpenCE dedicated server (e.g. http://127.0.0.1:8080) to push gametypes via PUT /api/gametypes/<name>."
  );

  const appendLog = (line: string) => setRconLog((prev) => `${prev}\n${line}`);

  const handleLoadCatalogUrl = async () => {
    if (!catalogUrl.trim()) return;
    try {
      const res = await rconHttpRequest("GET", catalogUrl.trim());
      if (res.status < 200 || res.status >= 300) {
        onToast(`Catalog fetch failed (HTTP ${res.status})`);
        return;
      }
      const parsed = JSON.parse(res.body) as CommunityCatalogEntry[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        setEntries(parsed.map((e) => ({ ...e, project: normalizeProject(e.project) })));
        onToast(`Loaded ${parsed.length} community gametypes from remote catalog!`);
      }
    } catch (err) {
      onToast(`Catalog error: ${String(err)}`);
    }
  };

  const handleLogin = async () => {
    try {
      const base = serverUrl.replace(/\/+$/, "");
      const res = await rconHttpRequest(
        "POST",
        `${base}/api/login`,
        undefined,
        JSON.stringify({ password })
      );
      appendLog(`[POST /api/login] HTTP ${res.status}: ${res.body}`);
      const data = JSON.parse(res.body) as { ok?: boolean; token?: string };
      if (data.token) {
        setToken(data.token);
        onToast("Authenticated with OpenCE server!");
      }
    } catch (err) {
      appendLog(`[error] ${String(err)}`);
    }
  };

  const handlePushGametype = async () => {
    try {
      const base = serverUrl.replace(/\/+$/, "");
      const slug = project.meta.id || "custom_mode";
      const res = await rconHttpRequest(
        "PUT",
        `${base}/api/gametypes/${encodeURIComponent(slug)}`,
        token || undefined,
        compiledToml,
        "text/plain"
      );
      appendLog(`[PUT /api/gametypes/${slug}] HTTP ${res.status}: ${res.body}`);
      if (res.status >= 200 && res.status < 300) {
        onToast(`Pushed ${slug}.toml to OpenCE server!`);
      }
    } catch (err) {
      appendLog(`[error] ${String(err)}`);
    }
  };

  const handleRunCommand = async () => {
    try {
      const base = serverUrl.replace(/\/+$/, "");
      const res = await rconHttpRequest(
        "POST",
        `${base}/api/command`,
        token || undefined,
        JSON.stringify({ line: rconCommand })
      );
      appendLog(`[POST /api/command "${rconCommand}"] HTTP ${res.status}: ${res.body}`);
    } catch (err) {
      appendLog(`[error] ${String(err)}`);
    }
  };

  const handleInspectMap = async () => {
    try {
      const tags = await inspectMapFile();
      if (!tags) return;
      onMapInspected(tags);
      onToast(
        `Inspected ${tags.mapName} (${tags.engineLabel}): ${tags.weapons.length} weapons, ${tags.scenery.length} scenery, ${tags.spawns.length} spawns, ${tags.flags.length} flags.`
      );
    } catch (err) {
      onToast(`Map parse error: ${String(err)}`);
    }
  };

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return entries.filter((e) => {
      if (baseFilter !== "all" && e.project.base !== baseFilter) return false;
      if (!q) return true;
      return `${e.project.meta.name} ${e.project.meta.id} ${e.project.base} ${e.project.meta.description} ${e.project.meta.tags.join(" ")}`
        .toLowerCase()
        .includes(q);
    });
  }, [entries, searchQuery, baseFilter]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setSubTab("community")}
          className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold border ${
            subTab === "community"
              ? "bg-[#2896FF] border-[#2896FF] text-white"
              : "bg-[#0e1624] border-[#223452] text-slate-400"
          }`}
        >
          <Globe className="w-3.5 h-3.5" />
          Community Library &amp; Submissions
        </button>
        <button
          type="button"
          onClick={() => setSubTab("rcon")}
          className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold border ${
            subTab === "rcon"
              ? "bg-[#2896FF] border-[#2896FF] text-white"
              : "bg-[#0e1624] border-[#223452] text-slate-400"
          }`}
        >
          <HardDrive className="w-3.5 h-3.5" />
          Live Server RCON &amp; .map Tag Inspector
        </button>
      </div>

      {subTab === "community" ? (
        <div className="bg-[#0e1624] border border-[#223452] rounded-xl p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#223452]">
            <div className="text-xs font-bold text-white">
              Ready-to-Play Lua 5.4 Presets ({filtered.length} / {entries.length})
            </div>
            <button
              type="button"
              onClick={async () => {
                const md = buildSubmissionMarkdown(project, compiledToml);
                await navigator.clipboard.writeText(md);
                onToast("Copied GitHub Community PR / Issue submission bundle to clipboard!");
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 text-white hover:bg-emerald-500"
            >
              <UploadCloud className="w-3.5 h-3.5" />
              Copy Submission Bundle (Submit Preset)
            </button>
          </div>

          <div className="flex flex-wrap gap-2 text-xs">
            <input
              type="search"
              placeholder="Search presets by name, tag, or mechanic..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="flex-1 min-w-[200px] bg-[#090e17] border border-[#223452] rounded-lg px-2.5 py-1.5 text-white"
            />
            <select
              value={baseFilter}
              onChange={(e) => setBaseFilter(e.target.value)}
              className="bg-[#090e17] border border-[#223452] rounded-lg px-2.5 py-1.5 text-sky-300"
            >
              <option value="all">All Base Types</option>
              <option value="slayer">Slayer</option>
              <option value="team_slayer">Team Slayer</option>
              <option value="ctf">CTF</option>
              <option value="oddball">Oddball</option>
              <option value="king">King</option>
              <option value="race">Race</option>
              <option value="infection">Infection</option>
              <option value="gun_game">Gun Game</option>
            </select>
          </div>

          {/* Optional Remote Catalog URL */}
          <div className="flex flex-wrap gap-2 text-xs">
            <input
              type="text"
              placeholder="Optional remote catalog.json URL (e.g. GitHub raw catalog.json)"
              value={catalogUrl}
              onChange={(e) => setCatalogUrl(e.target.value)}
              className="flex-1 min-w-[220px] bg-[#090e17] border border-[#223452] rounded-lg px-2.5 py-1.5 text-white"
            />
            <button
              type="button"
              onClick={handleLoadCatalogUrl}
              className="px-3 py-1.5 rounded-lg bg-[#151f32] border border-[#223452] text-sky-300 font-semibold"
            >
              Fetch Remote Catalog
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {filtered.map((entry) => (
              <div
                key={entry.id}
                className="bg-[#090e17] border border-[#223452] rounded-xl p-3 flex flex-col justify-between gap-2 text-xs"
              >
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-white">{entry.project.meta.name}</span>
                    <span className="px-2 py-0.5 rounded font-semibold bg-sky-950/60 text-sky-300 border border-[#2896FF]/40">
                      {entry.project.base}
                    </span>
                  </div>
                  <p className="text-slate-400">{entry.project.meta.description}</p>
                </div>
                <div className="flex items-center justify-between pt-2 border-t border-[#223452]/60">
                  <span className="text-slate-500">
                    by {entry.project.meta.author} &middot; {entry.project.roles.length} role(s)
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      onLoadProject(cloneProject(entry.project));
                      onToast(`Loaded & ready to remix: ${entry.project.meta.name}`);
                    }}
                    className="px-2.5 py-1 rounded bg-[#2896FF] text-white font-semibold hover:bg-[#1e7ee0]"
                  >
                    Load &amp; Remix
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {/* .map Binary Inspector */}
          <div className="bg-[#0e1624] border border-[#223452] rounded-xl p-4 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-white">Halo .map Tag Inspector (Xbox / PC / Custom Edition)</h3>
                <p className="text-slate-400">
                  Load any <code className="text-sky-300">.map</code> file to populate custom weapons, vehicles, equipment, and AI actor tags into Role &amp; Remap dropdowns.
                </p>
              </div>
              <button
                type="button"
                onClick={handleInspectMap}
                className="px-3 py-1.5 rounded-lg bg-[#2896FF] text-white font-semibold"
              >
                Open .map File
              </button>
            </div>
            {inspectedMap && (
              <div className="bg-[#090e17] border border-[#223452] rounded-lg p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-semibold text-white">
                    {inspectedMap.mapName} &mdash; <span className="text-sky-300">{inspectedMap.engineLabel}</span>
                  </div>
                  <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-emerald-950/60 border border-emerald-500/40 text-emerald-300">
                    Eligible Props: {propHuntEligibleScenery(inspectedMap).length} / {inspectedMap.scenery.length}
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 text-slate-300 font-mono">
                  <div>Weapons: {inspectedMap.weapons.length}</div>
                  <div>Vehicles: {inspectedMap.vehicles.length}</div>
                  <div>Equip: {inspectedMap.equipment.length}</div>
                  <div>Bipeds: {inspectedMap.bipeds.length}</div>
                  <div>Actors: {inspectedMap.actors.length}</div>
                  <div>Scenery: {inspectedMap.scenery.length}</div>
                </div>
                {inspectedMap.scenery.length > 0 && (
                  <div className="border-t border-[#223452] pt-2 space-y-1.5">
                    <div className="text-[11px] font-semibold text-slate-300">
                      Prop Hunt Scenery Catalog Preview ({Math.min(40, inspectedMap.scenery.length)} of {inspectedMap.scenery.length})
                    </div>
                    <div className="max-h-44 overflow-y-auto space-y-1 pr-1 font-mono text-[11px]">
                      {(() => {
                        const eligibleSet = new Set(
                          propHuntEligibleScenery(inspectedMap).map((s) => s.tagPath)
                        );
                        return inspectedMap.scenery.slice(0, 40).map((s) => {
                          const ok = eligibleSet.has(s.tagPath);
                          return (
                            <div
                              key={s.tagPath}
                              className={`flex flex-wrap items-center justify-between gap-2 px-2 py-1 rounded border ${
                                ok
                                  ? "bg-emerald-950/25 border-emerald-500/30 text-emerald-200"
                                  : "bg-[#0e1624] border-[#223452] text-slate-400"
                              }`}
                            >
                              <span className="truncate">{s.tagPath}</span>
                              <span className="shrink-0 flex items-center gap-1.5 text-[10px]">
                                <span>{s.boundingRadius.toFixed(2)}u</span>
                                <span className={s.hasModel ? "text-sky-300" : "text-rose-400"}>
                                  {s.hasModel ? "mod2" : "no-mod"}
                                </span>
                                <span className={s.hasCollision ? "text-emerald-300" : "text-slate-500"}>
                                  {s.hasCollision ? "coll" : "box"}
                                </span>
                                <span className={ok ? "text-emerald-300 font-bold" : "text-slate-500"}>
                                  {ok ? "ELIGIBLE" : "SKIP"}
                                </span>
                              </span>
                            </div>
                          );
                        });
                      })()}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* OpenCE HTTP / RCON Push */}
          <div className="bg-[#0e1624] border border-[#223452] rounded-xl p-4 space-y-3 text-xs">
            <h3 className="text-sm font-bold text-white">OpenCE Dedicated Server Live Push (HTTP API)</h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <label className="space-y-1">
                <span className="text-slate-400 block">Server Base URL</span>
                <input
                  type="text"
                  value={serverUrl}
                  onChange={(e) => setServerUrl(e.target.value)}
                  className="w-full bg-[#090e17] border border-[#223452] rounded px-2.5 py-1.5 font-mono text-white"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-400 block">Admin / Owner Password</span>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full bg-[#090e17] border border-[#223452] rounded px-2.5 py-1.5 font-mono text-white"
                />
              </label>
              <div className="flex items-end gap-2">
                <button
                  type="button"
                  onClick={handleLogin}
                  className="px-3 py-1.5 rounded-lg bg-[#151f32] border border-[#223452] text-white font-semibold"
                >
                  Login
                </button>
                <button
                  type="button"
                  onClick={handlePushGametype}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#2896FF] text-white font-semibold"
                >
                  <Send className="w-3.5 h-3.5" />
                  Push .toml
                </button>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                value={rconCommand}
                onChange={(e) => setRconCommand(e.target.value)}
                className="flex-1 bg-[#090e17] border border-[#223452] rounded px-2.5 py-1.5 font-mono text-sky-300"
              />
              <button
                type="button"
                onClick={handleRunCommand}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Run Command
              </button>
            </div>

            <pre className="bg-[#090e17] border border-[#223452] rounded-lg p-3 font-mono text-slate-300 overflow-x-auto max-h-56 leading-relaxed">
              {rconLog}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
};
