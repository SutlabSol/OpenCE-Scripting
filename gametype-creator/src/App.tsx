import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Boxes,
  Code2,
  Download,
  FileCode2,
  FilePlus2,
  FolderInput,
  Globe,
  Keyboard,
  Layers,
  PanelRightClose,
  PanelRightOpen,
  Play,
  Share2,
  Sliders,
  Sparkles,
  Zap,
} from "lucide-react";
import { AbilitiesPanel } from "./components/AbilitiesPanel";
import { CommunityRconPanel } from "./components/CommunityRconPanel";
import { FramelessWindowBar, HaloRingBackdrop, OpenCENameplate } from "./components/HaloChrome";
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
  copyTextToClipboard,
  detectOpenCEGametypesDir,
  getDesktopPlatformLabel,
  inspectMapFile,
  isTauriDesktop,
  launchOpenCEClient,
  openGametypeBundle,
  pickGametypesFolder,
  saveGametypeBundle,
  windowClose,
  windowIsMaximized,
  windowMinimize,
  windowStartDragging,
  windowToggleMaximize,
} from "./core/bridge";
import {
  compileToml,
  decodeShareHash,
  encodeShareHash,
  normalizeProject,
  parseTomlToProject,
  sanitizeGametypeSlug,
} from "./core/compiler";
import { runLuaDryRun } from "./core/dryRun";
import { lintProject } from "./core/linter";
import { compileEffectiveLua } from "./core/luaGenerator";
import { parseMapBuffer } from "./core/mapInspector";
import { cloneProject, STARTER_PRESETS } from "./core/presets";
import type { GametypeProject, InspectedMapTags } from "./core/schema";

type StudioTab =
  | "rules"
  | "mutators"
  | "abilities"
  | "roles"
  | "remaps"
  | "triggers"
  | "lua"
  | "script"
  | "community";

const DRAFT_STORAGE_KEY = "opence_studio_draft_v070";
const RING_PREF_KEY = "opence_studio_ring_bg";
const STUDIO_SIMPLE_KEY = "opence_studio_simple_mode";
const MAX_HISTORY = 40;

function loadInitialProject(): GametypeProject {
  const shared = decodeShareHash(window.location.hash);
  if (shared) return shared;
  try {
    const raw = window.localStorage.getItem(DRAFT_STORAGE_KEY);
    if (raw) {
      return normalizeProject(JSON.parse(raw) as Partial<GametypeProject>);
    }
  } catch {
    // Ignore storage read issues
  }
  return cloneProject(STARTER_PRESETS[0]);
}

export function App() {
  const [history, setHistory] = useState<{
    past: GametypeProject[];
    present: GametypeProject;
    future: GametypeProject[];
  }>(() => ({
    past: [],
    present: loadInitialProject(),
    future: [],
  }));
  const project = history.present;
  const past = history.past;
  const future = history.future;
  const [dragHover, setDragHover] = useState(false);
  const [activeTab, setActiveTab] = useState<StudioTab>("rules");
  const [inspectedMap, setInspectedMap] = useState<InspectedMapTags | null>(null);
  const [openCEDir, setOpenCEDir] = useState<string | null>(null);
  const [platformLabel, setPlatformLabel] = useState<string>(() =>
    isTauriDesktop() ? "Desktop App" : "Cross-Platform Web PWA"
  );
  const [isMaximized, setIsMaximized] = useState(false);
  const [ringBackdrop, setRingBackdrop] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem(RING_PREF_KEY);
      return saved === null ? true : saved === "1";
    } catch {
      return true;
    }
  });
  const [simpleMode, setSimpleMode] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(STUDIO_SIMPLE_KEY) === "1";
    } catch {
      return false;
    }
  });
  const [showInspector, setShowInspector] = useState(true);
  const [newModalOpen, setNewModalOpen] = useState(false);
  const [whatsNewOpen, setWhatsNewOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const commitProject = useCallback(
    (updater: GametypeProject | ((prev: GametypeProject) => GametypeProject)) => {
      setHistory((h) => {
        const next = typeof updater === "function" ? updater(h.present) : updater;
        if (next === h.present) return h;
        return {
          past: [...h.past.slice(-(MAX_HISTORY - 1)), h.present],
          present: next,
          future: [],
        };
      });
    },
    []
  );

  const handleUndo = useCallback(() => {
    setHistory((h) => {
      if (h.past.length === 0) return h;
      const previous = h.past[h.past.length - 1];
      setToast("Undid last change.");
      return {
        past: h.past.slice(0, -1),
        present: previous,
        future: [h.present, ...h.future.slice(0, MAX_HISTORY - 1)],
      };
    });
  }, []);

  const handleRedo = useCallback(() => {
    setHistory((h) => {
      if (h.future.length === 0) return h;
      const [nxt, ...rest] = h.future;
      setToast("Redid change.");
      return {
        past: [...h.past.slice(-(MAX_HISTORY - 1)), h.present],
        present: nxt,
        future: rest,
      };
    });
  }, []);

  // Draft autosave
  useEffect(() => {
    const id = window.setTimeout(() => {
      try {
        window.localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(project));
      } catch {
        // Ignore quota errors
      }
    }, 350);
    return () => window.clearTimeout(id);
  }, [project]);

  useEffect(() => {
    detectOpenCEGametypesDir().then((dir) => {
      if (dir) setOpenCEDir(dir);
    });
    getDesktopPlatformLabel().then(setPlatformLabel);
    if (isTauriDesktop()) {
      windowIsMaximized().then(setIsMaximized).catch(() => {});
      const onResize = () => {
        windowIsMaximized().then(setIsMaximized).catch(() => {});
      };
      window.addEventListener("resize", onResize);
      return () => window.removeEventListener("resize", onResize);
    }
  }, []);

  // Global Ctrl+S save + Ctrl+Z / Ctrl+Y Undo-Redo shortcuts
  const saveActionRef = useRef<() => void>(() => {});
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        saveActionRef.current();
        return;
      }
      const target = e.target as HTMLElement | null;
      const isTextInput =
        target?.tagName === "TEXTAREA" ||
        (target?.tagName === "INPUT" &&
          !["checkbox", "radio", "range", "color"].includes((target as HTMLInputElement).type));
      if (isTextInput) return;

      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "z") {
        e.preventDefault();
        handleUndo();
      } else if (
        (e.ctrlKey || e.metaKey) &&
        (e.key.toLowerCase() === "y" || (e.shiftKey && e.key.toLowerCase() === "z"))
      ) {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleUndo, handleRedo]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 4500);
    return () => window.clearTimeout(t);
  }, [toast]);

  const showToast = (msg: string) => setToast(msg);

  const compiledToml = useMemo(() => compileToml(project), [project]);
  const diagnostics = useMemo(
    () => lintProject(project, compiledToml, inspectedMap),
    [project, compiledToml, inspectedMap]
  );

  const handleToggleRingBackdrop = () => {
    setRingBackdrop((prev) => {
      const nxt = !prev;
      try {
        window.localStorage.setItem(RING_PREF_KEY, nxt ? "1" : "0");
      } catch {
        // Ignore
      }
      return nxt;
    });
  };

  const handleToggleSimpleMode = () => {
    setSimpleMode((prev) => {
      const nxt = !prev;
      try {
        window.localStorage.setItem(STUDIO_SIMPLE_KEY, nxt ? "1" : "0");
      } catch {
        // Ignore
      }
      if (nxt && !["rules", "mutators", "abilities", "community"].includes(activeTab)) {
        setActiveTab("rules");
      }
      return nxt;
    });
  };

  const handleToggleMaximize = async () => {
    if (isTauriDesktop()) {
      const next = await windowToggleMaximize();
      setIsMaximized(next);
    } else {
      setIsMaximized((m) => !m);
    }
  };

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
      const fname = `${sanitizeGametypeSlug(project.meta.id)}.toml`;
      const res = await saveGametypeBundle(fname, compiledToml, openCEDir);
      const errCount = diagnostics.filter((d) => d.severity === "error").length;
      if (errCount > 0) {
        showToast(`Saved ${fname} -> ${res.savedPath} (Warning: ${errCount} lint error(s) — see Bundle & Linter)`);
      } else {
        showToast(`Saved ${fname} -> ${res.savedPath}`);
      }
    } catch (err) {
      showToast(`Save failed: ${String(err)}`);
    }
  };
  saveActionRef.current = () => {
    void handleSaveExport();
  };

  const handleLaunchClient = async (dedicated: boolean) => {
    try {
      if (openCEDir) {
        const fname = `${sanitizeGametypeSlug(project.meta.id)}.toml`;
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
      commitProject(parsed);
      showToast(`Imported ${opened.filename} (${parsed.meta.name})`);
    } catch (err) {
      showToast(`Import failed: ${String(err)}`);
    }
  };

  const handleShareLink = async () => {
    const hash = encodeShareHash(project);
    const full = `${window.location.origin}${window.location.pathname}${hash}`;
    window.history.replaceState(null, "", hash);
    const copied = await copyTextToClipboard(full);
    showToast(copied ? "Copied shareable #gt= link to clipboard!" : "Updated URL with shareable #gt= link.");
  };

  const handleDropImport = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragHover(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    const lower = file.name.toLowerCase();
    try {
      if (lower.endsWith(".toml") || lower.endsWith(".txt")) {
        const text = await file.text();
        const parsed = parseTomlToProject(text);
        commitProject(parsed);
        showToast(`Imported ${file.name} (${parsed.meta.name})`);
      } else if (lower.endsWith(".map")) {
        const buf = await file.arrayBuffer();
        const tags = parseMapBuffer(buf);
        setInspectedMap(tags);
        showToast(
          `Inspected ${tags.mapName} (${tags.engineLabel}): ${tags.weapons.length} weapons, ${tags.scenery.length} scenery, ${tags.spawns.length} spawns.`
        );
      } else {
        showToast("Drop a .toml gametype bundle or .map scenario file.");
      }
    } catch (err) {
      showToast(`Drop import failed: ${String(err)}`);
    }
  };

  const handleQuickDryRun = () => {
    const report = runLuaDryRun(compileEffectiveLua(project), project);
    if (report.ok) {
      showToast(
        `Dry-Run OK: ${report.hooksDetected.length} hooks verified (${project.meta.name}).`
      );
    } else {
      setActiveTab("lua");
      showToast(`Dry-Run flagged ${report.errorCount} issue(s) — opened Script Studio.`);
    }
  };

  const handlePickFolder = async () => {
    const dir = await pickGametypesFolder();
    if (dir) {
      setOpenCEDir(dir);
      showToast(`Target folder set: ${dir}`);
    }
  };

  const allNavItems: { id: StudioTab; label: string; simpleLabel?: string; icon: React.ReactNode }[] = [
    { id: "rules", label: "Mode Knobs & Rules", simpleLabel: "1. Mode & Knobs", icon: <Sliders className="w-4 h-4" /> },
    {
      id: "mutators",
      label: `Mutators (${project.mutators.filter((m) => m.enabled).length}/24)`,
      simpleLabel: `2. Mutators (${project.mutators.filter((m) => m.enabled).length})`,
      icon: <Boxes className="w-4 h-4" />,
    },
    {
      id: "abilities",
      label: `Abilities (${project.abilities.filter((a) => a.enabled).length})`,
      simpleLabel: `3. Abilities (${project.abilities.filter((a) => a.enabled).length})`,
      icon: <Keyboard className="w-4 h-4" />,
    },
    { id: "roles", label: `Roles (${project.roles.length})`, icon: <Layers className="w-4 h-4" /> },
    {
      id: "remaps",
      label: `Radar & Forge (${project.forgeProps.length})`,
      icon: <Sparkles className="w-4 h-4" />,
    },
    {
      id: "triggers",
      label: `Shop & Triggers (${project.shop.length + project.triggers.length})`,
      icon: <Zap className="w-4 h-4" />,
    },
    { id: "lua", label: "Script Studio", icon: <FileCode2 className="w-4 h-4" /> },
    { id: "script", label: "Bundle & Linter", icon: <Code2 className="w-4 h-4" /> },
    {
      id: "community",
      label: "Presets, Library & RCON",
      simpleLabel: "4. Presets & Library",
      icon: <Globe className="w-4 h-4" />,
    },
  ];

  const visibleNavItems = simpleMode
    ? allNavItems.filter((n) => n.simpleLabel)
    : allNavItems;

  const isDesktop = isTauriDesktop();
  const activeNavTitle =
    visibleNavItems.find((n) => n.id === activeTab)?.label ?? "GAMETYPE CREATOR";

  return (
    <div
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) {
          e.preventDefault();
          if (!dragHover) setDragHover(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target || !e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setDragHover(false);
        }
      }}
      onDrop={handleDropImport}
      className={`haloce-stage ${isMaximized ? "haloce-maximized" : ""} flex flex-col ${
        isDesktop ? "h-screen w-screen" : "min-h-screen"
      }`}
    >
      {dragHover && (
        <div className="pointer-events-none fixed inset-0 z-50 bg-[#020b1a]/80 border-2 border-dashed border-[#36afff] flex items-center justify-center">
          <div className="haloce-scanline-box rounded-2xl px-8 py-6 text-center space-y-1 shadow-2xl">
            <div className="haloce-font-title text-xl text-white">Drop File to Import</div>
            <p className="text-xs text-[#7cc0ff]">
              Supports <code className="text-white">.toml</code> gametype bundles &amp; Halo <code className="text-white">.map</code> files
            </p>
          </div>
        </div>
      )}
      {/* Halo Ring Starfield Backdrop */}
      <HaloRingBackdrop enabled={ringBackdrop} />

      {/* Integrated Frameless Curved Top Window Bar */}
      <FramelessWindowBar
        isDesktop={isDesktop}
        isMaximized={isMaximized}
        ringBackdrop={ringBackdrop}
        simpleMode={simpleMode}
        canUndo={past.length > 0}
        canRedo={future.length > 0}
        onToggleRingBackdrop={handleToggleRingBackdrop}
        onToggleSimpleMode={handleToggleSimpleMode}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onStartDrag={() => windowStartDragging()}
        onMinimize={() => windowMinimize()}
        onToggleMaximize={handleToggleMaximize}
        onClose={() => windowClose()}
      />

      {/* Top Header Band: OpenCE Halo Font Title + Community Edition Nameplate */}
      <header className="relative z-10 px-4 sm:px-6 pt-3 pb-2.5 flex flex-col md:flex-row md:items-end justify-between gap-3">
        <div className="space-y-0.5 min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="haloce-font-title text-2xl sm:text-4xl leading-none">
              GAMETYPE CREATOR
            </h1>
            <span className="px-2.5 py-0.5 rounded-full bg-emerald-950/80 border border-emerald-400/50 text-emerald-300 text-[11px] font-bold tracking-wide uppercase">
              {project.script.mode === "hybrid"
                ? "HYBRID STACK"
                : project.script.mode === "generated"
                ? "VISUAL LUA"
                : "CUSTOM LUA"}
            </span>
          </div>
          <div className="text-xs font-bold uppercase tracking-wider text-[#7cc0ff] truncate">
            {activeNavTitle} &middot; {project.base.toUpperCase()} &middot; {STARTER_PRESETS.length} PRESETS
          </div>
        </div>

        <OpenCENameplate
          filename={`${sanitizeGametypeSlug(project.meta.id)}.toml`}
          gametypeName={project.meta.name}
          platformLabel={platformLabel}
          onOpenReleaseNotes={() => setWhatsNewOpen(true)}
        />
      </header>

      {/* Toast Notification Strip */}
      {toast && (
        <div className="relative z-20 bg-[#052147]/95 border-y border-[#36afff] px-4 py-1.5 text-xs text-white flex items-center justify-between">
          <span className="font-semibold">{toast}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="text-sky-300 hover:text-white font-bold uppercase text-[11px]"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main Halo CE Translucent Horizontal Band */}
      <div className="relative z-10 flex-1 min-h-0 haloce-band flex flex-col overflow-hidden">
        <div className="flex-1 min-h-0 max-w-[1600px] w-full mx-auto p-3 sm:p-4 grid grid-cols-1 lg:grid-cols-12 gap-4 items-start overflow-y-auto pb-24 lg:pb-6">
          {/* Left Navigation (Halo CE Chevron Rows) */}
          <nav className="hidden lg:block lg:col-span-2 haloce-scanline-box rounded-xl p-2 space-y-1 sticky top-0">
            <div className="px-2.5 py-1.5 text-[11px] font-bold uppercase tracking-wider text-[#7cc0ff] border-b border-[#2299ff]/30 mb-1 flex items-center justify-between">
              <span>{simpleMode ? "Quick Steps" : "Studio Modules"}</span>
              <button
                type="button"
                onClick={() => setShowInspector((s) => !s)}
                className="text-sky-300 hover:text-white"
                title={showInspector ? "Hide Live Inspector" : "Show Live Inspector"}
              >
                {showInspector ? <PanelRightClose className="w-3.5 h-3.5" /> : <PanelRightOpen className="w-3.5 h-3.5" />}
              </button>
            </div>
            {visibleNavItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-bold uppercase tracking-wide transition ${
                    active ? "haloce-row-active" : "haloce-row"
                  }`}
                >
                  {item.icon}
                  <span className="truncate">{simpleMode ? item.simpleLabel : item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Center Workspace */}
          <main className={`${showInspector ? "lg:col-span-6" : "lg:col-span-10"} min-w-0`}>
            {activeTab === "rules" && (
              <MatchRulesPanel
                project={project}
                onChange={commitProject}
                onNavigateTab={(t) =>
                  setActiveTab(t === "presets" ? "community" : t)
                }
              />
            )}
            {activeTab === "mutators" && (
              <MutatorsPanel project={project} onChange={commitProject} />
            )}
            {activeTab === "abilities" && (
              <AbilitiesPanel project={project} onChange={commitProject} />
            )}
            {activeTab === "roles" && (
              <RolesPanel project={project} inspectedMap={inspectedMap} onChange={commitProject} />
            )}
            {activeTab === "remaps" && (
              <RemapsZonesPanel
                project={project}
                inspectedMap={inspectedMap}
                onChange={commitProject}
                onInspectMap={handleInspectMap}
              />
            )}
            {activeTab === "triggers" && (
              <TriggersPanel project={project} onChange={commitProject} />
            )}
            {activeTab === "lua" && (
              <ScriptStudioPanel
                project={project}
                diagnostics={diagnostics}
                onChange={commitProject}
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
                openCEDir={openCEDir}
                onLoadProject={(p) => {
                  commitProject(p);
                  setActiveTab("rules");
                }}
                onMapInspected={setInspectedMap}
                onToast={showToast}
              />
            )}
          </main>

          {/* Right Live Output Inspector */}
          {showInspector && (
            <div className="lg:col-span-4 lg:sticky lg:top-0">
              <RightInspector
                project={project}
                compiledToml={compiledToml}
                diagnostics={diagnostics}
                openCEDir={openCEDir}
                onPickFolder={handlePickFolder}
                onLaunchClient={handleLaunchClient}
                onOpenLinter={() => setActiveTab("script")}
                onToast={showToast}
              />
            </div>
          )}
        </div>
      </div>

      {/* Bottom Halo CE Capsule Action Bar (Desktop + Wide) */}
      <footer className="relative z-20 hidden lg:flex items-center justify-between gap-2 px-5 py-2.5 bg-[#020b1a]/95 border-t border-[#2299ff]">
        <div className="flex items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => setNewModalOpen(true)}
            className="haloce-pill px-4 py-1.5 font-extrabold inline-flex items-center gap-1.5"
          >
            <FilePlus2 className="w-3.5 h-3.5 text-sky-300" />
            New / Presets
          </button>
          <button
            type="button"
            onClick={handleImport}
            className="haloce-pill px-4 py-1.5 font-extrabold inline-flex items-center gap-1.5"
          >
            <FolderInput className="w-3.5 h-3.5 text-sky-300" />
            Import .toml
          </button>
          <button
            type="button"
            onClick={handleShareLink}
            className="haloce-pill px-4 py-1.5 font-extrabold inline-flex items-center gap-1.5"
          >
            <Share2 className="w-3.5 h-3.5 text-sky-300" />
            Share Link
          </button>
          <button
            type="button"
            onClick={handleQuickDryRun}
            className="haloce-pill px-4 py-1.5 font-extrabold inline-flex items-center gap-1.5"
          >
            <Zap className="w-3.5 h-3.5 text-amber-300" />
            Dry-Run Test
          </button>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <button
            type="button"
            onClick={handleSaveExport}
            className="haloce-pill-focused px-5 py-1.5 font-extrabold inline-flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" />
            {openCEDir ? "Save to OpenCE" : "Export .toml"}
          </button>
          {isDesktop && (
            <button
              type="button"
              onClick={() => handleLaunchClient(false)}
              className="haloce-pill px-5 py-1.5 font-extrabold inline-flex items-center gap-1.5 border-emerald-400 text-emerald-200"
            >
              <Play className="w-3.5 h-3.5 text-emerald-300" />
              Save &amp; Launch
            </button>
          )}
        </div>
      </footer>

      {/* Mobile Bottom Nav */}
      <div className="lg:hidden fixed bottom-0 inset-x-0 bg-[#031024]/95 border-t border-[#2299ff] flex overflow-x-auto gap-1 p-1.5 z-40">
        {visibleNavItems.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setActiveTab(item.id)}
            className={`shrink-0 flex flex-col items-center justify-center px-2.5 py-1.5 rounded text-[11px] font-bold ${
              activeTab === item.id ? "haloce-tab-active" : "text-slate-300"
            }`}
          >
            {item.icon}
            <span className="truncate max-w-[78px]">{item.label.split(" ")[0]}</span>
          </button>
        ))}
        <button
          type="button"
          onClick={() => setNewModalOpen(true)}
          className="shrink-0 flex flex-col items-center justify-center px-2.5 py-1.5 rounded text-[11px] font-bold text-sky-300"
        >
          <FilePlus2 className="w-4 h-4" />
          <span>New</span>
        </button>
        <button
          type="button"
          onClick={handleSaveExport}
          className="shrink-0 flex flex-col items-center justify-center px-2.5 py-1.5 rounded text-[11px] font-bold bg-[#2299ff] text-white"
        >
          <Download className="w-4 h-4" />
          <span>Save</span>
        </button>
      </div>

      <NewGametypeModal
        open={newModalOpen}
        onClose={() => setNewModalOpen(false)}
        onSelect={(p) => {
          commitProject(p);
          setActiveTab("rules");
        }}
      />
      <WhatsNewModal open={whatsNewOpen} onClose={() => setWhatsNewOpen(false)} />
    </div>
  );
}

export default App;
