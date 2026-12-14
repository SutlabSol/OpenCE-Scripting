import { parseMapBuffer } from "./mapInspector";
import type { InspectedMapTags } from "./schema";

interface TauriCore {
  invoke: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
}

function getTauriInvoke(): TauriCore["invoke"] | null {
  const w = window as unknown as { __TAURI__?: { core?: TauriCore } };
  return w.__TAURI__?.core?.invoke ?? null;
}

export function isTauriDesktop(): boolean {
  return getTauriInvoke() !== null;
}

export async function windowMinimize(): Promise<void> {
  const invoke = getTauriInvoke();
  if (invoke) await invoke("window_minimize");
}

export async function windowToggleMaximize(): Promise<boolean> {
  const invoke = getTauriInvoke();
  if (!invoke) return false;
  return await invoke<boolean>("window_toggle_maximize");
}

export async function windowIsMaximized(): Promise<boolean> {
  const invoke = getTauriInvoke();
  if (!invoke) return false;
  return await invoke<boolean>("window_is_maximized");
}

export async function windowClose(): Promise<void> {
  const invoke = getTauriInvoke();
  if (invoke) await invoke("window_close");
}

export async function windowStartDragging(): Promise<void> {
  const invoke = getTauriInvoke();
  if (invoke) await invoke("window_start_dragging");
}

export async function getDesktopPlatformLabel(): Promise<string> {
  const invoke = getTauriInvoke();
  if (!invoke) return "Cross-Platform Web PWA";
  try {
    return await invoke<string>("get_platform_label");
  } catch {
    return "Desktop App";
  }
}

export async function detectOpenCEGametypesDir(): Promise<string | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  try {
    return await invoke<string | null>("detect_opence_gametypes_dir");
  } catch {
    return null;
  }
}

export async function pickGametypesFolder(): Promise<string | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  return await invoke<string | null>("pick_gametypes_folder");
}

export async function launchOpenCEClient(
  gametypesDir: string | null,
  dedicated = false
): Promise<string> {
  const invoke = getTauriInvoke();
  if (!invoke) {
    throw new Error("Launching OpenCE requires the desktop app build (Windows / Linux / macOS).");
  }
  return await invoke<string>("launch_opence_client", {
    gametypesDir,
    dedicated,
  });
}

export async function saveGametypeBundle(
  filename: string,
  content: string,
  targetFolder: string | null
): Promise<{ savedPath: string }> {
  const invoke = getTauriInvoke();
  if (invoke) {
    const savedPath = await invoke<string>("save_gametype_file", {
      filename,
      content,
      targetDir: targetFolder,
    });
    return { savedPath };
  }

  // Always mirror saved bundles to browser local library for quick PWA/Desktop switching
  saveToBrowserLibrary(filename, content);

  // Browser / Android PWA fallback download
  const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return { savedPath: `Downloads/${filename}` };
}

export async function openGametypeBundle(): Promise<{ filename: string; content: string } | null> {
  const invoke = getTauriInvoke();
  if (invoke) {
    return await invoke<{ filename: string; content: string } | null>("open_gametype_file");
  }

  return await new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".toml,.txt";
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) {
        resolve(null);
        return;
      }
      const content = await file.text();
      resolve({ filename: file.name, content });
    };
    input.click();
  });
}

export async function inspectMapFile(): Promise<InspectedMapTags | null> {
  const invoke = getTauriInvoke();
  if (invoke) {
    return await invoke<InspectedMapTags | null>("inspect_map_file");
  }

  return await new Promise((resolve, reject) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".map";
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) {
        resolve(null);
        return;
      }
      try {
        const buf = await file.arrayBuffer();
        resolve(parseMapBuffer(buf));
      } catch (err) {
        reject(err);
      }
    };
    input.click();
  });
}

export interface HttpResponsePayload {
  status: number;
  body: string;
}

export interface InstalledGametypeEntry {
  filename: string;
  path: string;
  sizeBytes: number;
  modifiedMs: number;
  name: string;
  base: string;
  hasScript: boolean;
  source?: "disk" | "browser";
}

const BROWSER_LIBRARY_KEY = "opence_studio_library_v1";

interface BrowserLibItem {
  filename: string;
  content: string;
  updatedAt: number;
}

function readBrowserLibMap(): Record<string, BrowserLibItem> {
  try {
    const raw = window.localStorage.getItem(BROWSER_LIBRARY_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, BrowserLibItem>;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function extractMetaFromToml(filename: string, content: string): { name: string; base: string; hasScript: boolean } {
  let name = "";
  let base = "slayer";
  let hasScript = false;
  let inRoot = true;
  for (const raw of content.split(/\r?\n/)) {
    const t = raw.trim();
    if (!t || t.startsWith("#")) continue;
    if (t.startsWith("[")) {
      inRoot = false;
      if (t === "[script]") hasScript = true;
      continue;
    }
    if (!inRoot) continue;
    const eq = t.indexOf("=");
    if (eq < 0) continue;
    const k = t.slice(0, eq).trim();
    const v = t.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
    if (k === "name" && !name) name = v;
    if (k === "base") base = v;
  }
  return {
    name: name || filename.replace(/\.toml$/i, ""),
    base,
    hasScript,
  };
}

export function saveToBrowserLibrary(filename: string, content: string): void {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    const map = readBrowserLibMap();
    map[filename] = { filename, content, updatedAt: Date.now() };
    window.localStorage.setItem(BROWSER_LIBRARY_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors in restricted WebViews
  }
}

export async function listInstalledGametypes(targetDir: string | null): Promise<InstalledGametypeEntry[]> {
  const invoke = getTauriInvoke();
  if (invoke) {
    try {
      const list = await invoke<InstalledGametypeEntry[]>("list_gametype_files", {
        targetDir,
      });
      return list.map((e) => ({ ...e, source: "disk" as const }));
    } catch {
      return [];
    }
  }

  const map = readBrowserLibMap();
  return Object.values(map)
    .map((item) => {
      const meta = extractMetaFromToml(item.filename, item.content);
      return {
        filename: item.filename,
        path: `browser://${item.filename}`,
        sizeBytes: new TextEncoder().encode(item.content).length,
        modifiedMs: item.updatedAt,
        name: meta.name,
        base: meta.base,
        hasScript: meta.hasScript,
        source: "browser" as const,
      };
    })
    .sort((a, b) => a.filename.localeCompare(b.filename));
}

export async function readInstalledGametype(
  entry: InstalledGametypeEntry
): Promise<{ filename: string; content: string }> {
  const invoke = getTauriInvoke();
  if (invoke && entry.source !== "browser") {
    return await invoke<{ filename: string; content: string }>("read_gametype_file_path", {
      path: entry.path,
    });
  }
  const map = readBrowserLibMap();
  const found = map[entry.filename];
  if (!found) throw new Error(`Entry ${entry.filename} not found in browser library.`);
  return { filename: found.filename, content: found.content };
}

export async function deleteInstalledGametype(
  entry: InstalledGametypeEntry,
  targetDir: string | null
): Promise<void> {
  const invoke = getTauriInvoke();
  if (invoke && entry.source !== "browser") {
    await invoke("delete_gametype_file_path", {
      path: entry.path,
      targetDir,
    });
    return;
  }
  const map = readBrowserLibMap();
  delete map[entry.filename];
  window.localStorage.setItem(BROWSER_LIBRARY_KEY, JSON.stringify(map));
}

export async function rconHttpRequest(
  method: string,
  url: string,
  token?: string,
  body?: string,
  contentType = "application/json"
): Promise<HttpResponsePayload> {
  const invoke = getTauriInvoke();
  if (invoke && url.trim().toLowerCase().startsWith("http://")) {
    return await invoke<HttpResponsePayload>("rcon_http_request", {
      method,
      url,
      token: token ?? null,
      body: body ?? null,
      contentType,
    });
  }

  const headers: Record<string, string> = {};
  if (token) headers["Authorization"] = `Bearer ${token}`;
  if (body !== undefined) headers["Content-Type"] = contentType;
  const res = await fetch(url, { method, headers, body });
  const text = await res.text();
  return { status: res.status, body: text };
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to execCommand fallback
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    ta.style.pointerEvents = "none";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}
