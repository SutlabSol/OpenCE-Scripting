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
