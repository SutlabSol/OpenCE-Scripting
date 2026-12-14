import React, { useEffect, useMemo, useState } from "react";
import { Copy, FolderOpen, Globe, HardDrive, RefreshCw, Send, Trash2, UploadCloud } from "lucide-react";
import {
  copyTextToClipboard,
  deleteInstalledGametype,
  inspectMapFile,
  listInstalledGametypes,
  readInstalledGametype,
  rconHttpRequest,
  saveGametypeBundle,
  type InstalledGametypeEntry,
} from "../core/bridge";
import {
  buildSubmissionMarkdown,
  compileToml,
  normalizeProject,
  parseTomlToProject,
  sanitizeGametypeSlug,
} from "../core/compiler";
import { propHuntEligibleScenery } from "../core/linter";
import { COMMUNITY_LIBRARY_SEED, cloneProject, type CommunityCatalogEntry } from "../core/presets";
import type { GametypeProject, InspectedMapTags, PresetCategory } from "../core/schema";

interface Props {
  project: GametypeProject;
  compiledToml: string;
  inspectedMap: InspectedMapTags | null;
  openCEDir: string | null;
  onLoadProject: (proj: GametypeProject) => void;
  onMapInspected: (tags: InspectedMapTags) => void;
  onToast: (msg: string) => void;
}

const CATEGORIES: ("all" | PresetCategory)[] = [
  "all",
  "Massive 128",
  "Party",
  "Movement",
  "Tactical",
  "PvE / Bots",
  "Classic",
];

export const CommunityRconPanel: React.FC<Props> = ({
  project,
  compiledToml,
  inspectedMap,
  openCEDir,
  onLoadProject,
  onMapInspected,
  onToast,
}) => {
  const [subTab, setSubTab] = useState<"community" | "installed" | "rcon">("community");
  const [catalogUrl, setCatalogUrl] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<"all" | PresetCategory>("all");
  const [baseFilter, setBaseFilter] = useState("all");
  const [entries, setEntries] = useState<CommunityCatalogEntry[]>(COMMUNITY_LIBRARY_SEED);

  const [installedList, setInstalledList] = useState<InstalledGametypeEntry[]>([]);
  const [loadingLibrary, setLoadingLibrary] = useState(false);
  const [confirmDeletePath, setConfirmDeletePath] = useState<string | null>(null);

  const [serverUrl, setServerUrl] = useState("http://127.0.0.1:8080");
  const [password, setPassword] = useState("");
  const [token, setToken] = useState("");
  const [rconCommand, setRconCommand] = useState("sv_gametype_reload");
  const [rconLog, setRconLog] = useState<string>(
    "[ready] Point to your OpenCE dedicated server (e.g. http://127.0.0.1:8080) to push gametypes via PUT /api/gametypes/<name>."
  );

  const appendLog = (line: string) => setRconLog((prev) => `${prev}\n${line}`);

  const refreshInstalled = async () => {
    setLoadingLibrary(true);
    try {
      const list = await listInstalledGametypes(openCEDir);
      setInstalledList(list);
    } finally {
      setLoadingLibrary(false);
    }
  };

  useEffect(() => {
    if (!confirmDeletePath) return;
    const t = window.setTimeout(() => setConfirmDeletePath(null), 4000);
    return () => window.clearTimeout(t);
  }, [confirmDeletePath]);

  useEffect(() => {
    if (subTab === "installed") {
      refreshInstalled();
    }
  }, [subTab, openCEDir]);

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

  const handleOpenInstalled = async (item: InstalledGametypeEntry) => {
    try {
      const res = await readInstalledGametype(item);
      const parsed = parseTomlToProject(res.content);
      onLoadProject(parsed);
      onToast(`Loaded ${item.filename} (${parsed.meta.name})`);
    } catch (err) {
      onToast(`Open failed: ${String(err)}`);
    }
  };

  const handleDuplicateInstalled = async (item: InstalledGametypeEntry) => {
    try {
      const res = await readInstalledGametype(item);
      const parsed = parseTomlToProject(res.content);
      parsed.meta.id = `${sanitizeGametypeSlug(parsed.meta.id).slice(0, 53)}_copy`;
      parsed.meta.name = `${parsed.meta.name.trim().slice(0, 9)} 2`;
      const copyToml = compileToml(parsed);
      await saveGametypeBundle(`${parsed.meta.id}.toml`, copyToml, openCEDir);
      onToast(`Duplicated -> ${parsed.meta.id}.toml`);
      refreshInstalled();
    } catch (err) {
      onToast(`Duplicate failed: ${String(err)}`);
    }
  };

  const handleDeleteInstalled = async (item: InstalledGametypeEntry) => {
    if (confirmDeletePath !== item.path) {
      setConfirmDeletePath(item.path);
      return;
    }
    setConfirmDeletePath(null);
    try {
      await deleteInstalledGametype(item, openCEDir);
      onToast(`Deleted ${item.filename}`);
      refreshInstalled();
    } catch (err) {
      onToast(`Delete failed: ${String(err)}`);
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
      try {
        const data = JSON.parse(res.body) as { ok?: boolean; token?: string };
        if (data.token) {
          setToken(data.token);
          onToast("Authenticated with OpenCE server!");
        }
      } catch {
        // Non-JSON error response already logged above
      }
    } catch (err) {
      appendLog(`[error] ${String(err)}`);
    }
  };

  const handlePushGametype = async () => {
    try {
      const base = serverUrl.replace(/\/+$/, "");
      const slug = sanitizeGametypeSlug(project.meta.id);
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
        `Inspected ${tags.mapName} (${tags.engineLabel}): ${tags.weapons.length} weapons, ${tags.scenery.length} scenery, ${tags.spawns.length} spawns.`
      );
    } catch (err) {
      onToast(`Map parse error: ${String(err)}`);
    }
  };

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return entries.filter((e) => {
      const cat = e.project.meta.category ?? "Classic";
      if (categoryFilter !== "all" && cat !== categoryFilter) return false;
      if (baseFilter !== "all" && e.project.base !== baseFilter) return false;
      if (!q) return true;
      return `${e.project.meta.name} ${e.project.meta.id} ${e.project.base} ${cat} ${e.project.meta.description} ${e.project.meta.tags.join(" ")}`
        .toLowerCase()
        .includes(q);
    });
  }, [entries, searchQuery, categoryFilter, baseFilter]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setSubTab("community")}
          className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-bold border ${
            subTab === "community" ? "haloce-tab-active" : "haloce-tab"
          }`}
        >
          <Globe className="w-3.5 h-3.5" />
          Preset Gallery ({entries.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab("installed")}
          className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-bold border ${
            subTab === "installed" ? "haloce-tab-active" : "haloce-tab"
          }`}
        >
          <FolderOpen className="w-3.5 h-3.5" />
          My Installed Gametypes
        </button>
        <button
          type="button"
          onClick={() => setSubTab("rcon")}
          className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-bold border ${
            subTab === "rcon" ? "haloce-tab-active" : "haloce-tab"
          }`}
        >
          <HardDrive className="w-3.5 h-3.5" />
          Live Server RCON &amp; .map Inspector
        </button>
      </div>

      {subTab === "community" ? (
        <div className="haloce-scanline-box rounded-xl p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#2299ff]/40">
            <div className="text-xs font-bold text-white uppercase tracking-wider">
              Ready-to-Play Lua 5.4 Presets ({filtered.length} / {entries.length})
            </div>
            <button
              type="button"
              onClick={async () => {
                const md = buildSubmissionMarkdown(project, compiledToml);
                const ok = await copyTextToClipboard(md);
                onToast(ok ? "Copied GitHub Community PR / Issue submission bundle to clipboard!" : "Clipboard copy failed.");
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 text-white hover:bg-emerald-500"
            >
              <UploadCloud className="w-3.5 h-3.5" />
              Copy Submission Bundle
            </button>
          </div>

          {/* Category Filter Pills */}
          <div className="flex flex-wrap gap-1.5 text-xs">
            {CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`px-3 py-1 rounded-full font-bold border ${
                  categoryFilter === cat ? "haloce-pill-focused" : "haloce-tab"
                }`}
              >
                {cat === "all" ? "All Categories" : cat}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap gap-2 text-xs">
            <input
              type="search"
              placeholder="Search presets by name, tag, or mechanic..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="flex-1 min-w-[200px] bg-[#031024] border border-[#2299ff]/50 rounded-lg px-2.5 py-1.5 text-white"
            />
            <select
              value={baseFilter}
              onChange={(e) => setBaseFilter(e.target.value)}
              className="bg-[#031024] border border-[#2299ff]/50 rounded-lg px-2.5 py-1.5 text-sky-300"
            >
              <option value="all">All Base Types</option>
              <option value="slayer">Slayer</option>
              <option value="team_slayer">Team Slayer</option>
              <option value="swat">SWAT</option>
              <option value="ctf">CTF</option>
              <option value="oddball">Oddball</option>
              <option value="king">King</option>
              <option value="race">Race</option>
              <option value="infection">Infection</option>
              <option value="gun_game">Gun Game</option>
            </select>
          </div>

          <div className="flex flex-wrap gap-2 text-xs">
            <input
              type="text"
              placeholder="Optional remote catalog.json URL (e.g. GitHub raw catalog.json)"
              value={catalogUrl}
              onChange={(e) => setCatalogUrl(e.target.value)}
              className="flex-1 min-w-[220px] bg-[#031024] border border-[#2299ff]/50 rounded-lg px-2.5 py-1.5 text-white"
            />
            <button
              type="button"
              onClick={handleLoadCatalogUrl}
              className="px-3 py-1.5 rounded-lg bg-[#04152e] border border-[#2299ff]/60 text-sky-300 font-semibold"
            >
              Fetch Remote Catalog
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {filtered.map((entry) => (
              <div key={entry.id} className="haloce-card rounded-xl p-3 flex flex-col justify-between gap-2 text-xs">
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-white text-sm">{entry.project.meta.name}</span>
                    <div className="flex items-center gap-1">
                      {entry.project.presetParamSpecs.length > 0 && (
                        <span className="px-1.5 py-0.5 rounded bg-emerald-950/70 border border-emerald-400/50 text-emerald-300 text-[10px] font-bold">
                          KNOBS
                        </span>
                      )}
                      <span className="px-2 py-0.5 rounded font-semibold bg-[#031226] text-sky-300 border border-[#2299ff]/50">
                        {entry.project.meta.category ?? "Classic"}
                      </span>
                    </div>
                  </div>
                  <p className="text-slate-300">{entry.project.meta.description}</p>
                </div>
                <div className="flex items-center justify-between pt-2 border-t border-[#2299ff]/25">
                  <span className="text-[#7cc0ff] font-mono text-[11px]">
                    {entry.project.base} &middot; {entry.project.meta.playerCount ?? "2–16"}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      onLoadProject(cloneProject(entry.project));
                      onToast(`Loaded in Hybrid Mode: ${entry.project.meta.name}`);
                    }}
                    className="haloce-pill-focused px-3 py-1 font-extrabold text-[11px]"
                  >
                    Remix This
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : subTab === "installed" ? (
        <div className="haloce-scanline-box rounded-xl overflow-hidden text-xs">
          <div className="haloce-scanline-header px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-bold uppercase tracking-wider text-white">
                Server Browser &mdash; My Installed Gametypes ({installedList.length})
              </div>
              <div className="text-[11px] text-[#7cc0ff] font-mono truncate">
                {openCEDir ? `Folder: ${openCEDir}` : "Browser Local Library (Saved .toml files appear here)"}
              </div>
            </div>
            <button
              type="button"
              onClick={refreshInstalled}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded bg-[#031226] border border-[#2299ff]/60 text-sky-300 hover:border-white font-semibold"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingLibrary ? "animate-spin" : ""}`} />
              Refresh List
            </button>
          </div>

          <div className="p-3">
            {installedList.length === 0 ? (
              <div className="text-slate-400 bg-[#030b18] border border-dashed border-[#2299ff]/40 rounded-lg p-6 text-center">
                No `.toml` gametypes found yet. Save any project or pick your <code className="text-sky-300">OpenCE/gametypes/</code> folder in the inspector.
              </div>
            ) : (
              <div className="border border-[#2299ff]/40 rounded-lg overflow-hidden">
                <div className="grid grid-cols-12 gap-2 px-3 py-2 bg-[#041836] border-b border-[#2299ff] font-bold uppercase text-[11px] text-[#7cc0ff]">
                  <div className="col-span-4">File / Lobby Name</div>
                  <div className="col-span-3">Engine</div>
                  <div className="col-span-2">Size</div>
                  <div className="col-span-3 text-right">Actions</div>
                </div>
                <div className="divide-y divide-[#2299ff]/20 max-h-96 overflow-y-auto">
                  {installedList.map((item) => (
                    <div
                      key={item.path}
                      className="haloce-row grid grid-cols-12 gap-2 px-3 py-2 items-center"
                    >
                      <div className="col-span-4 min-w-0">
                        <div className="font-bold text-white truncate">{item.name}</div>
                        <div className="text-[11px] font-mono text-sky-300 truncate">{item.filename}</div>
                      </div>
                      <div className="col-span-3 font-mono text-slate-300 truncate">
                        {item.base} {item.hasScript ? "· Lua" : "· Vanilla"}
                      </div>
                      <div className="col-span-2 font-mono text-slate-400">
                        {(item.sizeBytes / 1024).toFixed(1)} KiB
                      </div>
                      <div className="col-span-3 flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => handleOpenInstalled(item)}
                          className="px-2 py-1 rounded bg-[#2299ff] text-white font-bold text-[11px]"
                        >
                          Load
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDuplicateInstalled(item)}
                          className="p-1.5 rounded bg-[#031024] border border-[#2299ff]/50 text-sky-300 hover:border-white"
                          title="Duplicate"
                        >
                          <Copy className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteInstalled(item)}
                          className={`px-1.5 py-1 rounded border inline-flex items-center gap-1 text-[11px] font-bold ${
                            confirmDeletePath === item.path
                              ? "bg-rose-600 border-rose-300 text-white"
                              : "p-1.5 bg-[#031024] border-rose-500/40 text-rose-400 hover:bg-rose-950/60"
                          }`}
                          title={confirmDeletePath === item.path ? "Click again to confirm deletion" : "Delete .toml"}
                        >
                          <Trash2 className="w-3 h-3" />
                          {confirmDeletePath === item.path && <span>Confirm</span>}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {/* .map Binary Inspector */}
          <div className="haloce-scanline-box rounded-xl p-4 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-white">Halo .map Tag Inspector (Xbox / PC / Custom Edition)</h3>
                <p className="text-slate-300">
                  Load any <code className="text-sky-300">.map</code> file to populate custom weapons, vehicles, equipment, and AI actor tags.
                </p>
              </div>
              <button
                type="button"
                onClick={handleInspectMap}
                className="haloce-pill-focused px-3.5 py-1.5 font-extrabold"
              >
                Open .map File
              </button>
            </div>
            {inspectedMap && (
              <div className="bg-[#030b18] border border-[#2299ff]/40 rounded-lg p-3 space-y-2.5">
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
              </div>
            )}
          </div>

          {/* OpenCE HTTP / RCON Push */}
          <div className="haloce-card rounded-xl p-4 space-y-3 text-xs">
            <h3 className="text-sm font-bold text-white">OpenCE Dedicated Server Live Push (HTTP API)</h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <label className="space-y-1">
                <span className="text-slate-400 block">Server Base URL</span>
                <input
                  type="text"
                  value={serverUrl}
                  onChange={(e) => setServerUrl(e.target.value)}
                  className="w-full bg-[#031024] border border-[#2299ff]/50 rounded px-2.5 py-1.5 font-mono text-white"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-400 block">Admin / Owner Password</span>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") handleLogin();
                  }}
                  className="w-full bg-[#031024] border border-[#2299ff]/50 rounded px-2.5 py-1.5 font-mono text-white"
                />
              </label>
              <div className="flex items-end gap-2">
                <button
                  type="button"
                  onClick={handleLogin}
                  className="px-3 py-1.5 rounded-lg bg-[#04152e] border border-[#2299ff]/60 text-white font-semibold"
                >
                  Login
                </button>
                <button
                  type="button"
                  onClick={handlePushGametype}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#2299ff] text-white font-semibold"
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
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleRunCommand();
                }}
                className="flex-1 bg-[#031024] border border-[#2299ff]/50 rounded px-2.5 py-1.5 font-mono text-sky-300"
              />
              <button
                type="button"
                onClick={handleRunCommand}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Run Command
              </button>
              <button
                type="button"
                onClick={() => setRconLog("[ready] Cleared RCON log.")}
                className="px-2.5 py-1.5 rounded-lg bg-[#04152e] border border-[#2299ff]/50 text-slate-300 hover:border-white"
              >
                Clear Log
              </button>
            </div>

            <pre className="bg-[#020813] border border-[#2299ff]/40 rounded-lg p-3 font-mono text-slate-300 overflow-x-auto max-h-56 leading-relaxed">
              {rconLog}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
};
