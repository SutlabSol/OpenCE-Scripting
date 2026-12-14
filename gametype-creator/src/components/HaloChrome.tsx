import React from "react";
import { Info, Redo2, Sparkles, Undo2 } from "lucide-react";
import { APP_VERSION } from "../version";

export const HaloRingBackdrop: React.FC<{ enabled: boolean }> = ({ enabled }) => {
  if (!enabled) return null;
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden z-0" aria-hidden="true">
      <svg viewBox="0 0 1200 720" preserveAspectRatio="xMidYMid slice" className="w-full h-full opacity-85">
        <defs>
          <radialGradient id="openceNebula" cx="52%" cy="10%" r="72%">
            <stop offset="0%" stopColor="#1d5f8f" stopOpacity="0.45" />
            <stop offset="45%" stopColor="#072244" stopOpacity="0.52" />
            <stop offset="100%" stopColor="#01050d" stopOpacity="0.98" />
          </radialGradient>
          <linearGradient id="openceRingFace" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#589ad1" stopOpacity="0.55" />
            <stop offset="45%" stopColor="#204a72" stopOpacity="0.65" />
            <stop offset="100%" stopColor="#0b1f38" stopOpacity="0.85" />
          </linearGradient>
        </defs>
        <rect width="1200" height="720" fill="url(#openceNebula)" />
        <g fill="#dbeafe" opacity="0.55">
          <circle cx="95" cy="82" r="1.1" />
          <circle cx="215" cy="140" r="1.4" />
          <circle cx="340" cy="48" r="1" />
          <circle cx="465" cy="110" r="1.3" />
          <circle cx="620" cy="64" r="1.5" />
          <circle cx="780" cy="130" r="1" />
          <circle cx="910" cy="52" r="1.4" />
          <circle cx="1080" cy="105" r="1.2" />
          <circle cx="1140" cy="240" r="1" />
          <circle cx="140" cy="410" r="1.1" />
          <circle cx="305" cy="590" r="1.2" />
          <circle cx="885" cy="610" r="1.3" />
          <circle cx="1040" cy="490" r="1.1" />
          <circle cx="515" cy="640" r="1.2" />
          <circle cx="680" cy="520" r="1" />
        </g>
        <path d="M 275,-40 Q 250,360 475,740 L 545,740 Q 335,360 335,-40 Z" fill="url(#openceRingFace)" />
        <path d="M 335,-40 Q 335,360 545,740 L 560,740 Q 352,360 348,-40 Z" fill="#8fd3ff" opacity="0.28" />
        <ellipse
          cx="790"
          cy="420"
          rx="520"
          ry="270"
          fill="none"
          stroke="#38bdf8"
          strokeWidth="2"
          opacity="0.16"
          transform="rotate(-14 790 420)"
        />
      </svg>
    </div>
  );
};

interface FramelessBarProps {
  isDesktop: boolean;
  isMaximized: boolean;
  ringBackdrop: boolean;
  simpleMode: boolean;
  canUndo: boolean;
  canRedo: boolean;
  onToggleRingBackdrop: () => void;
  onToggleSimpleMode: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onStartDrag: () => void;
  onMinimize: () => void;
  onToggleMaximize: () => void;
  onClose: () => void;
}

export const FramelessWindowBar: React.FC<FramelessBarProps> = ({
  isDesktop,
  isMaximized,
  ringBackdrop,
  simpleMode,
  canUndo,
  canRedo,
  onToggleRingBackdrop,
  onToggleSimpleMode,
  onUndo,
  onRedo,
  onStartDrag,
  onMinimize,
  onToggleMaximize,
  onClose,
}) => {
  return (
    <div
      onMouseDown={(e) => {
        if ((e.target as HTMLElement).closest("button")) return;
        if (e.button === 0 && isDesktop) onStartDrag();
      }}
      onDoubleClick={(e) => {
        if ((e.target as HTMLElement).closest("button")) return;
        onToggleMaximize();
      }}
      className="relative z-20 haloce-window-bar px-4 pt-2 flex items-end justify-between gap-3 select-none cursor-default"
      title={isDesktop ? "Drag or double-click to Maximize / Restore" : "OpenCE Halo CE Window Header"}
    >
      {/* Top-Left: OpenCE Community Edition Curved Badge + Drag Grip */}
      <div className="flex items-center gap-2.5 pb-2 min-w-0">
        <div className="flex items-center gap-1.5 text-sky-400/70" aria-hidden="true">
          <span className="font-mono text-xs tracking-tighter">&#8942;&#8942;</span>
        </div>
        <span className="haloce-font-title text-sm leading-none" style={{ color: "#ffffff" }}>
          OpenCE
        </span>
        <span className="hidden sm:inline-block px-2 py-0.5 rounded-full bg-[#04142b] border border-[#2299ff]/60 text-[11px] font-bold text-[#7cc0ff] truncate">
          COMMUNITY EDITION &middot; GAMETYPE CREATOR v{APP_VERSION}
        </span>
      </div>

      {/* Center Curved Halo Tab Notch (Echoing Server Browser Top Curve) */}
      <div className="hidden xl:flex haloce-curve-notch px-5 py-1 items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-white">
        <span className="w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_8px_#34d399]" />
        <span>LUA 5.4 STUDIO &middot; WIRE v45 + MSG 108/109</span>
      </div>

      {/* Right Utility Controls + Curved Corner Window Controls */}
      <div className="flex items-center gap-1.5 pb-2 shrink-0">
        {/* Undo / Redo */}
        <button
          type="button"
          onClick={onUndo}
          disabled={!canUndo}
          className="haloce-win-btn px-2 h-7 rounded-md flex items-center gap-1 text-[11px] font-bold disabled:opacity-35"
          title="Undo (Ctrl+Z)"
        >
          <Undo2 className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={onRedo}
          disabled={!canRedo}
          className="haloce-win-btn px-2 h-7 rounded-md flex items-center gap-1 text-[11px] font-bold disabled:opacity-35"
          title="Redo (Ctrl+Y)"
        >
          <Redo2 className="w-3.5 h-3.5" />
        </button>

        {/* Backdrop Switcher */}
        <button
          type="button"
          onClick={onToggleRingBackdrop}
          className="haloce-win-btn px-2.5 h-7 rounded-md flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider"
          title="Toggle Halo Ring Starfield vs Clean Navy Backdrop"
        >
          <Sparkles className="w-3 h-3" />
          <span className="hidden md:inline">{ringBackdrop ? "Ring" : "Navy"}</span>
        </button>

        {/* Simple / Full Studio Toggle */}
        <button
          type="button"
          onClick={onToggleSimpleMode}
          className={`h-7 px-2.5 rounded-md text-[11px] font-bold uppercase tracking-wider border transition ${
            simpleMode
              ? "haloce-pill-focused"
              : "haloce-win-btn"
          }`}
          title="Switch between Simple 4-Step Mode and Full 9-Module Studio"
        >
          {simpleMode ? "Simple Mode" : "Full Studio"}
        </button>

        {isDesktop && (
          <div className="flex items-center gap-1 ml-1">
            <button
              type="button"
              onClick={onMinimize}
              className="haloce-win-btn w-9 h-7 rounded-l-full rounded-r-md flex items-center justify-center"
              title="Minimize"
            >
              <svg viewBox="0 0 16 16" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2">
                <line x1="3" y1="11" x2="13" y2="11" />
              </svg>
            </button>
            <button
              type="button"
              onClick={onToggleMaximize}
              className="haloce-win-btn w-9 h-7 rounded-md flex items-center justify-center"
              title={isMaximized ? "Restore Window" : "Maximize"}
            >
              {isMaximized ? (
                <svg viewBox="0 0 16 16" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="1.8">
                  <rect x="2.5" y="4.5" width="8.5" height="8.5" rx="1.5" />
                  <path d="M5 4.5V3a1.5 1.5 0 0 1 1.5-1.5h6A1.5 1.5 0 0 1 14 3v6A1.5 1.5 0 0 1 12.5 10.5H11" />
                </svg>
              ) : (
                <svg viewBox="0 0 16 16" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="1.8">
                  <rect x="3" y="3" width="10" height="10" rx="2" />
                </svg>
              )}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="haloce-win-btn haloce-win-close w-10 h-7 rounded-l-md rounded-r-full flex items-center justify-center"
              title="Close"
            >
              <svg viewBox="0 0 16 16" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2">
                <line x1="4" y1="4" x2="12" y2="12" />
                <line x1="12" y1="4" x2="4" y2="12" />
              </svg>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

interface NameplateProps {
  filename: string;
  gametypeName: string;
  platformLabel: string;
  onOpenReleaseNotes: () => void;
}

export const OpenCENameplate: React.FC<NameplateProps> = ({
  filename,
  gametypeName,
  platformLabel,
  onOpenReleaseNotes,
}) => {
  return (
    <div className="shrink-0 space-y-1 text-right">
      <div className="haloce-nameplate rounded-lg px-3 py-1.5 inline-flex items-center gap-3 text-left">
        <img
          src="./assets/icon/opence-icon-256.png"
          alt="OpenCE Emblem"
          className="w-9 h-9 rounded-md border border-[#59b7ff]/80 shadow bg-[#031226]"
        />
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="haloce-font-title text-sm leading-none" style={{ color: "#ffffff" }}>
              OpenCE
            </span>
            <span className="text-[11px] font-bold tracking-wider text-[#8fd3ff] uppercase">
              Community Edition
            </span>
          </div>
          <div className="text-[11px] text-slate-300 font-mono truncate">
            {gametypeName} ({filename}) &middot; {platformLabel}
          </div>
        </div>
        <button
          type="button"
          onClick={onOpenReleaseNotes}
          className="ml-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#04142b] border border-[#2299ff]/60 text-[11px] font-mono text-sky-300 hover:border-white hover:text-white"
          title="View Release Notes & Compatibility"
        >
          <Info className="w-3 h-3" />
          v{APP_VERSION}
        </button>
      </div>
    </div>
  );
};
