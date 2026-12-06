import React, { useEffect, useMemo, useState } from "react";
import {
  Boxes,
  Code2,
  Download,
  FileCode2,
  FilePlus2,
  FolderInput,
  Globe,
  Info,
  Layers,
  Play,
  Share2,
  Sliders,
  Sparkles,
  Zap,
} from "lucide-react";
import { CommunityRconPanel } from "./components/CommunityRconPanel";
import { MatchRulesPanel } from "./components/MatchRulesPanel";
import { NewGametypeModal, WhatsNewModal } from "./components/Modals";
import { MutatorsPanel } from "./components/MutatorsPanel";
import { RemapsZonesPanel } from "./components/RemapsZonesPanel";
import { RightInspector } from "./components/RightInspector";
import { RolesPanel } from "./components/RolesPanel";
import { ScriptLinterPanel } from "./components/ScriptLinterPanel";
import { ScriptStudioPanel } from "./components/ScriptStudioPanel";
import { TriggersPanel } from "./components/TriggersPanel";
import {
  detectOpenCEGametypesDir,
  getDesktopPlatformLabel,
  inspectMapFile,
  isTauriDesktop,
  launchOpenCEClient,
  openGametypeBundle,
  pickGametypesFolder,
  saveGametypeBundle,
} from "./core/bridge";
import { compileToml, decodeShareHash, encodeShareHash, parseTomlToProject } from "./core/compiler";
import { lintProject } from "./core/linter";
import { cloneProject, STARTER_PRESETS } from "./core/presets";
import type { GametypeProject, InspectedMapTags } from "./core/schema";
import { APP_VERSION } from "./version";

type StudioTab =
  | "rules"
  | "mutators"
  | "roles"
  | "remaps"
  | "triggers"
  | "lua"
  | "script"
  | "community";

export function App() {
  const [project, setProject] = useState<GametypeProject>(() => {
    const shared = decodeShareHash(window.location.hash);
    return shared ?? cloneProject(STARTER_PRESETS[0]);
  });
  const [activeTab, setActiveTab] = useState<StudioTab>("roles");
  const [inspectedMap, setInspectedMap] = useState<InspectedMapTags | null>(null);
  const [openCEDir, setOpenCEDir] = useState<string | null>(null);
  const [platformLabel, setPlatformLabel] = useState<string>(() =>
    isTauriDesktop() ? "Desktop App" : "Cross-Platform Web PWA"
  );
  const [newModalOpen, setNewModalOpen] = useState(false);
  const [whatsNewOpen, setWhatsNewOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    detectOpenCEGametypesDir().then((dir) => {
      if (dir) setOpenCEDir(dir);
    });
    getDesktopPlatformLabel().then(setPlatformLabel);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 4500);
    return () => window.clearTimeout(t);
  }, [toast]);

  const showToast = (msg: string) => {
    setToast(msg);
  };

  const compiledToml = useMemo(() => compileToml(project), [project]);
  const diagnostics = useMemo(
    () => lintProject(project, compiledToml, inspectedMap),
    [project, compiledToml, inspectedMap]
  );

  const handleInspectMap = async () => {
    try {
      const tags = await inspectMapFile();
      if (!tags) return;
      setInspectedMap(tags);
      showToast(
        `Inspected ${tags.mapName} (${tags.engineLabel}): ${tags.weapons.length} weapons, ${tags.scenery.length} scenery, ${tags.spawns.length} spawns.`
      );
    } catch (err) {
      showToast(`Map parse error: ${String(err)}`);
    }
  };

  const handleSaveExport = async () => {
    try {
      const fname = `${project.meta.id || "custom_gametype"}.toml`;
      const res = await saveGametypeBundle(fname, compiledToml, openCEDir);
      showToast(`Saved ${fname} -> ${res.savedPath}`);
    } catch (err) {
      showToast(`Save failed: ${String(err)}`);
    }
  };

  const handleLaunchClient = async (dedicated: boolean) => {
    try {
      if (openCEDir) {
        const fname = `${project.meta.id || "custom_gametype"}.toml`;
        await saveGametypeBundle(fname, compiledToml, openCEDir);
      }
      const msg = await launchOpenCEClient(openCEDir, dedicated);
      showToast(msg);
    } catch (err) {
      showToast(`Launch failed: ${String(err)}`);
    }
  };

  const handleImport = async () => {
    try {
      const opened = await openGametypeBundle();
      if (!opened) return;
      const parsed = parseTomlToProject(opened.content);
      setProject(parsed);
      showToast(`Imported ${opened.filename} (${parsed.meta.name})`);
    } catch (err) {
      showToast(`Import failed: ${String(err)}`);
    }
  };

  const handleShareLink = async () => {
    const hash = encodeShareHash(project);
    const full = `${window.location.origin}${window.location.pathname}${hash}`;
    window.history.replaceState(null, "", hash);
    await navigator.clipboard.writeText(full);
    showToast("Copied shareable #gt= link to clipboard!");
  };

  const handlePickFolder = async () => {
    const dir = await pickGametypesFolder();
    if (dir) {
      setOpenCEDir(dir);
      showToast(`Target folder set: ${dir}`);
    }
  };

  const navItems: { id: StudioTab; label: string; icon: React.ReactNode }[] = [
    { id: "rules", label: "Match Rules", icon: <Sliders className="w-4 h-4" /> },
    {
      id: "mutators",
      label: `Mutators (${project.mutators.filter((m) => m.enabled).length})`,
      icon: <Boxes className="w-4 h-4" />,
    },
    { id: "roles", label: `Roles (${project.roles.length})`, icon: <Layers className="w-4 h-4" /> },
    {
      id: "remaps",
      label: `Remaps & Forge (${project.forgeProps.length})`,
      icon: <Sparkles className="w-4 h-4" />,
    },
    { id: "triggers", label: `Shop & Triggers (${project.shop.length + project.triggers.length})`, icon: <Zap className="w-4 h-4" /> },
    { id: "lua", label: "Script Studio", icon: <FileCode2 className="w-4 h-4" /> },
    { id: "script", label: "Bundle & Linter", icon: <Code2 className="w-4 h-4" /> },
    { id: "community", label: "Presets & RCON", icon: <Globe className="w-4 h-4" /> },
  ];

  return (
    <div className="min-h-screen bg-[#090e17] text-slate-100 flex flex-col">
      {/* Header */}
      <header className="border-b border-[#223452] bg-[#0c1422] px-4 py-3">
        <div className="max-w-[1520px] mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#2896FF] to-[#0b4b8a] flex items-center justify-center font-black text-white shadow">
              CE
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-sm sm:text-base font-bold text-white truncate">
                  OpenCE Gametype Creator
                </h1>
                <button
                  type="button"
                  onClick={() => setWhatsNewOpen(true)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#151f32] border border-[#223452] text-[11px] font-mono text-sky-300 hover:border-[#2896FF]"
                >
                  <Info className="w-3 h-3" />
                  v{APP_VERSION}
                </button>
                <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-sky-950/70 border border-[#2896FF]/40 text-sky-300">
                  {`Lua 5.4 Studio (${project.base}) · v44+108/109`}
                </span>
              </div>
              <p className="text-xs text-slate-400 truncate">
                {project.meta.name} ({project.meta.id}.toml) &middot; {platformLabel}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => setNewModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#151f32] border border-[#223452] text-white font-semibold hover:border-[#2896FF]"
            >
              <FilePlus2 className="w-3.5 h-3.5 text-sky-300" />
              New
            </button>
            <button
              type="button"
              onClick={handleImport}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#151f32] border border-[#223452] text-white font-semibold hover:border-[#2896FF]"
            >
              <FolderInput className="w-3.5 h-3.5 text-sky-300" />
              Import .toml
            </button>
            <button
              type="button"
              onClick={handleShareLink}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#151f32] border border-[#223452] text-white font-semibold hover:border-[#2896FF]"
            >
              <Share2 className="w-3.5 h-3.5 text-sky-300" />
              Share Link
            </button>
            <button
              type="button"
              onClick={handleSaveExport}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#2896FF] text-white font-semibold hover:bg-[#1e7ee0]"
            >
              <Download className="w-3.5 h-3.5" />
              {openCEDir ? "Save to OpenCE" : "Export .toml"}
            </button>
            {isTauriDesktop() && (
              <button
                type="button"
                onClick={() => handleLaunchClient(false)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold hover:bg-emerald-500"
              >
                <Play className="w-3.5 h-3.5" />
                Save &amp; Launch
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Toast */}
      {toast && (
        <div className="bg-[#111f35] border-b border-[#2896FF]/50 px-4 py-2 text-xs text-sky-200 flex items-center justify-between">
          <span>{toast}</span>
          <button type="button" onClick={() => setToast(null)} className="text-slate-400 hover:text-white">
            Dismiss
          </button>
        </div>
      )}

      {/* Main 3-Pane Studio */}
      <div className="flex-1 max-w-[1520px] w-full mx-auto p-3 sm:p-4 grid grid-cols-1 lg:grid-cols-12 gap-4 items-start pb-20 lg:pb-6">
        {/* Left Navigation */}
        <nav className="hidden lg:block lg:col-span-2 bg-[#0e1624] border border-[#223452] rounded-xl p-2 space-y-1 sticky top-4">
          <div className="px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Studio Modules
          </div>
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-semibold transition ${
                activeTab === item.id
                  ? "bg-[#2896FF] text-white"
                  : "text-slate-400 hover:bg-[#151f32] hover:text-white"
              }`}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
        </nav>

        {/* Center Workspace */}
        <main className="lg:col-span-6 min-w-0">
          {activeTab === "rules" && <MatchRulesPanel project={project} onChange={setProject} />}
          {activeTab === "mutators" && <MutatorsPanel project={project} onChange={setProject} />}
          {activeTab === "roles" && (
            <RolesPanel project={project} inspectedMap={inspectedMap} onChange={setProject} />
          )}
          {activeTab === "remaps" && (
            <RemapsZonesPanel
              project={project}
              inspectedMap={inspectedMap}
              onChange={setProject}
              onInspectMap={handleInspectMap}
            />
          )}
          {activeTab === "triggers" && <TriggersPanel project={project} onChange={setProject} />}
          {activeTab === "lua" && (
            <ScriptStudioPanel
              project={project}
              diagnostics={diagnostics}
              onChange={setProject}
              onToast={showToast}
            />
          )}
          {activeTab === "script" && (
            <ScriptLinterPanel
              project={project}
              compiledToml={compiledToml}
              diagnostics={diagnostics}
            />
          )}
          {activeTab === "community" && (
            <CommunityRconPanel
              project={project}
              compiledToml={compiledToml}
              inspectedMap={inspectedMap}
              onLoadProject={setProject}
              onMapInspected={setInspectedMap}
              onToast={showToast}
            />
          )}
        </main>

        {/* Right Live Output Inspector */}
        <div className="lg:col-span-4 lg:sticky lg:top-4">
          <RightInspector
            project={project}
            compiledToml={compiledToml}
            diagnostics={diagnostics}
            openCEDir={openCEDir}
            onPickFolder={handlePickFolder}
            onLaunchClient={handleLaunchClient}
            onToast={showToast}
          />
        </div>
      </div>

      {/* Mobile Bottom Nav */}
      <div className="lg:hidden fixed bottom-0 inset-x-0 bg-[#0c1422] border-t border-[#223452] grid grid-cols-4 gap-0.5 p-1 z-40">
        {navItems.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setActiveTab(item.id)}
            className={`flex flex-col items-center justify-center py-1.5 rounded text-[11px] font-semibold ${
              activeTab === item.id ? "bg-[#2896FF] text-white" : "text-slate-400"
            }`}
          >
            {item.icon}
            <span className="truncate max-w-full px-0.5">{item.label.split(" ")[0]}</span>
          </button>
        ))}
      </div>

      <NewGametypeModal open={newModalOpen} onClose={() => setNewModalOpen(false)} onSelect={setProject} />
      <WhatsNewModal open={whatsNewOpen} onClose={() => setWhatsNewOpen(false)} />
    </div>
  );
}

export default App;
