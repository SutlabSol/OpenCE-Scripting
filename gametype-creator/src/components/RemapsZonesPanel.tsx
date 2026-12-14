import React, { useEffect, useMemo, useState } from "react";
import { Box, Compass, Copy, Eye, FlipHorizontal2, Plus, Trash2 } from "lucide-react";
import {
  STOCK_EQUIPMENT,
  STOCK_MP_MAPS,
  STOCK_VEHICLES,
  STOCK_WEAPONS,
  ZONE_ANCHOR_OPTIONS,
} from "../core/catalog";
import { propHuntEligibleScenery, STUDIO_CAPS } from "../core/linter";
import { STOCK_MAP_SCHEMATICS } from "../core/stockMaps";
import type {
  ForgePropPlacement,
  GametypeProject,
  InspectedMapTags,
  MapRemapRule,
  ZoneAnchor,
  ZoneDefinition,
  ZoneEffect,
} from "../core/schema";

interface Props {
  project: GametypeProject;
  inspectedMap: InspectedMapTags | null;
  onChange: (updater: (prev: GametypeProject) => GametypeProject) => void;
  onInspectMap?: () => void;
}

export const RemapsZonesPanel: React.FC<Props> = ({
  project,
  inspectedMap,
  onChange,
  onInspectMap,
}) => {
  const [selectedZoneId, setSelectedZoneId] = useState<string>(project.zones[0]?.id ?? "");
  const [selectedForgeId, setSelectedForgeId] = useState<string>(project.forgeProps[0]?.id ?? "");
  const [radarMode, setRadarMode] = useState<"zone" | "forge">("forge");
  const [schematicSlug, setSchematicSlug] = useState<string>("bloodgulch");
  const [snapToGrid, setSnapToGrid] = useState<boolean>(true);
  const [previewWhitelist, setPreviewWhitelist] = useState("");
  const [previewBlacklist, setPreviewBlacklist] = useState("");
  const activeZone = project.zones.find((z) => z.id === selectedZoneId) ?? project.zones[0] ?? null;
  const activeForge =
    project.forgeProps.find((f) => f.id === selectedForgeId) ?? project.forgeProps[0] ?? null;

  useEffect(() => {
    if (!project.zones.some((z) => z.id === selectedZoneId)) {
      setSelectedZoneId(project.zones[0]?.id ?? "");
    }
  }, [project.zones, selectedZoneId]);

  useEffect(() => {
    if (!project.forgeProps.some((f) => f.id === selectedForgeId)) {
      setSelectedForgeId(project.forgeProps[0]?.id ?? "");
    }
  }, [project.forgeProps, selectedForgeId]);
  const effectiveRadarMap = inspectedMap ?? STOCK_MAP_SCHEMATICS[schematicSlug] ?? null;
  const activeOutlinePath = !inspectedMap ? STOCK_MAP_SCHEMATICS[schematicSlug]?.outlineSvgPath : undefined;

  const choicesForCategory = (cat: MapRemapRule["category"]) => {
    if (cat === "vehicle") {
      return [
        ...STOCK_VEHICLES,
        ...(inspectedMap?.vehicles.map((v) => ({ id: v, label: `[MAP] ${v}` })) ?? []),
      ];
    }
    if (cat === "equipment") {
      return [
        ...STOCK_EQUIPMENT,
        ...(inspectedMap?.equipment.map((eq) => ({ id: eq, label: `[MAP] ${eq}` })) ?? []),
      ];
    }
    return [
      ...STOCK_WEAPONS,
      ...(inspectedMap?.weapons.map((w) => ({ id: w, label: `[MAP] ${w}` })) ?? []),
    ];
  };

  const addRemap = () => {
    if (project.remaps.length >= STUDIO_CAPS.remaps) return;
    const next: MapRemapRule = {
      id: `rm_${Date.now()}_${project.remaps.length + 1}`,
      category: "weapon",
      fromTag: "assault_rifle",
      toTag: "shotgun",
    };
    onChange((p) => ({ ...p, remaps: [...p.remaps, next] }));
  };

  const updateRemap = (id: string, patch: Partial<MapRemapRule>) => {
    onChange((p) => ({
      ...p,
      remaps: p.remaps.map((r) => (r.id === id ? { ...r, ...patch } : r)),
    }));
  };

  const addZone = () => {
    if (project.zones.length >= STUDIO_CAPS.zones) return;
    const existing = new Set(project.zones.map((z) => z.id));
    let idx = project.zones.length + 1;
    while (existing.has(`zone_${idx}`)) idx++;
    const next: ZoneDefinition = {
      id: `zone_${idx}`,
      name: `Zone ${idx}`,
      map: inspectedMap?.mapName ?? "*",
      anchor: "red_base",
      shape: "sphere",
      x: 0,
      y: 0,
      z: 0,
      radius: 10,
      effect: "heal",
      magnitude: 0.2,
      roleId: project.roles[0]?.id ?? "",
      targetAnchor: "",
    };
    onChange((p) => ({ ...p, zones: [...p.zones, next] }));
    setSelectedZoneId(next.id);
  };

  const updateZone = (id: string, patch: Partial<ZoneDefinition>) => {
    onChange((p) => ({
      ...p,
      zones: p.zones.map((z) => (z.id === id ? { ...z, ...patch } : z)),
    }));
  };

  const addForgeProp = () => {
    const idx = project.forgeProps.length + 1;
    const defaultTag =
      inspectedMap?.scenery[0]?.tagPath ?? "scenery\\c_storage\\c_storage";
    const next: ForgePropPlacement = {
      id: `prop_${Date.now()}_${idx}`,
      label: `Forge Prop #${idx}`,
      tag: defaultTag,
      anchor: "coords",
      x: 0,
      y: 0,
      z: 0,
      yaw: 0,
      scale: 1,
    };
    onChange((p) => ({ ...p, forgeProps: [...p.forgeProps, next] }));
    setSelectedForgeId(next.id);
    setRadarMode("forge");
  };

  const updateForgeProp = (id: string, patch: Partial<ForgePropPlacement>) => {
    onChange((p) => ({
      ...p,
      forgeProps: p.forgeProps.map((f) => (f.id === id ? { ...f, ...patch } : f)),
    }));
  };

  const duplicateForgeProp = (fp: ForgePropPlacement) => {
    if (project.forgeProps.length >= 24) return;
    const next: ForgePropPlacement = {
      ...fp,
      id: `prop_${Date.now()}_dup`,
      label: `${fp.label} Copy`,
      x: Number((fp.x + 2).toFixed(2)),
    };
    onChange((p) => ({ ...p, forgeProps: [...p.forgeProps, next] }));
    setSelectedForgeId(next.id);
  };

  const mirrorForgeSymmetry = (fp: ForgePropPlacement) => {
    if (project.forgeProps.length >= 24) return;
    let cx = 0;
    let cy = 0;
    if (effectiveRadarMap && effectiveRadarMap.spawns.length > 0) {
      for (const sp of effectiveRadarMap.spawns) {
        cx += sp.x;
        cy += sp.y;
      }
      cx /= effectiveRadarMap.spawns.length;
      cy /= effectiveRadarMap.spawns.length;
    }
    const nextAnchor: ZoneAnchor =
      fp.anchor === "red_base" ? "blue_base" : fp.anchor === "blue_base" ? "red_base" : fp.anchor;
    const next: ForgePropPlacement = {
      ...fp,
      id: `prop_${Date.now()}_sym`,
      label: `${fp.label} (Sym)`,
      anchor: nextAnchor,
      x: fp.anchor === "coords" ? Number((2 * cx - fp.x).toFixed(2)) : Number((-fp.x).toFixed(2)),
      y: fp.anchor === "coords" ? Number((2 * cy - fp.y).toFixed(2)) : Number((-fp.y).toFixed(2)),
      yaw: (fp.yaw + 180) % 360,
    };
    onChange((p) => ({ ...p, forgeProps: [...p.forgeProps, next] }));
    setSelectedForgeId(next.id);
  };

  const mapOptions = useMemo(() => {
    if (!inspectedMap?.mapName) return STOCK_MP_MAPS;
    const exists = STOCK_MP_MAPS.some((m) => m.id === inspectedMap.mapName);
    return exists
      ? STOCK_MP_MAPS
      : [{ id: inspectedMap.mapName, label: `[Loaded] ${inspectedMap.mapName}` }, ...STOCK_MP_MAPS];
  }, [inspectedMap]);

  // Compute 2D top-down bounds for SVG Radar (works from .map OR built-in stock schematic!)
  const radarBounds = useMemo(() => {
    if (!effectiveRadarMap) return null;
    const pts = [
      ...effectiveRadarMap.spawns.map((s) => ({ x: s.x, y: s.y })),
      ...effectiveRadarMap.flags.map((f) => ({ x: f.x, y: f.y })),
    ];
    if (pts.length === 0) return null;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const pt of pts) {
      if (pt.x < minX) minX = pt.x;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.y > maxY) maxY = pt.y;
    }
    const spanX = Math.max(16, maxX - minX);
    const spanY = Math.max(16, maxY - minY);
    const padX = spanX * 0.14;
    const padY = spanY * 0.14;
    return {
      minX: minX - padX,
      maxX: maxX + padX,
      minY: minY - padY,
      maxY: maxY + padY,
    };
  }, [effectiveRadarMap]);

  const svgWidth = 520;
  const svgHeight = 290;

  const worldToSvg = (wx: number, wy: number) => {
    if (!radarBounds) return { sx: svgWidth / 2, sy: svgHeight / 2 };
    const nx = (wx - radarBounds.minX) / Math.max(0.001, radarBounds.maxX - radarBounds.minX);
    const ny = (wy - radarBounds.minY) / Math.max(0.001, radarBounds.maxY - radarBounds.minY);
    return {
      sx: nx * svgWidth,
      sy: (1 - ny) * svgHeight,
    };
  };

  const handleRadarClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!effectiveRadarMap || !radarBounds) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    let wx = radarBounds.minX + nx * (radarBounds.maxX - radarBounds.minX);
    let wy = radarBounds.minY + (1 - ny) * (radarBounds.maxY - radarBounds.minY);
    if (snapToGrid) {
      wx = Math.round(wx * 2) / 2;
      wy = Math.round(wy * 2) / 2;
    }

    let bestZ = radarMode === "forge" ? (activeForge?.z ?? 0) : (activeZone?.z ?? 0);
    let bestDist = Infinity;
    for (const pt of [...effectiveRadarMap.spawns, ...effectiveRadarMap.flags]) {
      const d = (pt.x - wx) ** 2 + (pt.y - wy) ** 2;
      if (d < bestDist) {
        bestDist = d;
        bestZ = pt.z;
      }
    }

    if (radarMode === "forge") {
      if (activeForge) {
        updateForgeProp(activeForge.id, {
          anchor: "coords",
          x: Number(wx.toFixed(2)),
          y: Number(wy.toFixed(2)),
          z: Number(bestZ.toFixed(2)),
        });
      } else if (project.forgeProps.length < 24) {
        const idx = project.forgeProps.length + 1;
        const next: ForgePropPlacement = {
          id: `prop_${Date.now()}_${idx}`,
          label: `Forge Prop #${idx}`,
          tag: effectiveRadarMap.scenery[0]?.tagPath ?? "scenery\\c_storage\\c_storage",
          anchor: "coords",
          x: Number(wx.toFixed(2)),
          y: Number(wy.toFixed(2)),
          z: Number(bestZ.toFixed(2)),
          yaw: 0,
          scale: 1,
        };
        onChange((p) => ({ ...p, forgeProps: [...p.forgeProps, next] }));
        setSelectedForgeId(next.id);
      }
      return;
    }

    if (!activeZone) return;
    updateZone(activeZone.id, {
      anchor: "coords",
      map: effectiveRadarMap.mapName,
      x: Number(wx.toFixed(2)),
      y: Number(wy.toFixed(2)),
      z: Number(bestZ.toFixed(2)),
    });
  };

  return (
    <div className="space-y-5">
      {project.script.mode === "custom" && (
        <div className="bg-amber-950/40 border border-amber-500/40 rounded-xl px-4 py-2.5 text-xs text-amber-200 flex flex-wrap items-center justify-between gap-2">
          <span>
            <strong>Script Studio is in Custom Lua Mode:</strong> Switch to <strong>Hybrid Stack</strong> or <strong>Visual Only</strong> so Remaps, Forge Props &amp; Zones compile cleanly.
          </span>
          <button
            type="button"
            onClick={() => onChange((p) => ({ ...p, script: { ...p.script, mode: "hybrid" } }))}
            className="px-2.5 py-1 rounded bg-amber-600 text-white font-semibold hover:bg-amber-500 shrink-0"
          >
            Enable Hybrid Stack
          </button>
        </div>
      )}
      {/* Map Tag Remaps */}
      <div className="haloce-scanline-box rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#223452]">
          <div>
            <h2 className="text-sm font-bold text-white">Runtime Weapon, Vehicle &amp; Pickup Remaps</h2>
            <p className="text-xs text-slate-400">
              Substitutes or removes placed map items when the match initializes (no .map editing needed).
            </p>
          </div>
          <button
            type="button"
            onClick={addRemap}
            disabled={project.remaps.length >= STUDIO_CAPS.remaps}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#2896FF] text-white hover:bg-[#1e7ee0] disabled:opacity-40"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Remap ({project.remaps.length}/{STUDIO_CAPS.remaps})
          </button>
        </div>

        {project.remaps.length === 0 ? (
          <div className="text-xs text-slate-500 bg-[#090e17] border border-dashed border-[#223452] rounded-lg p-4 text-center">
            No tag remaps yet. Click <strong>Add Remap</strong> to swap Assault Rifles for Shotguns, Warthogs for Tanks, etc.
          </div>
        ) : (
          <div className="space-y-2">
            {project.remaps.map((rm) => {
              const choices = choicesForCategory(rm.category);
              return (
                <div
                  key={rm.id}
                  className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center bg-[#090e17] border border-[#223452] rounded-lg p-2.5 text-xs"
                >
                  <select
                    value={rm.category}
                    onChange={(e) => {
                      const nextCat = e.target.value as MapRemapRule["category"];
                      const opts = choicesForCategory(nextCat);
                      updateRemap(rm.id, {
                        category: nextCat,
                        fromTag: opts[0]?.id ?? "",
                        toTag: opts[1]?.id ?? opts[0]?.id ?? "",
                      });
                    }}
                    className="sm:col-span-2 bg-[#111827] border border-[#223452] rounded px-2 py-1.5 text-white"
                  >
                    <option value="weapon">Weapon</option>
                    <option value="vehicle">Vehicle</option>
                    <option value="equipment">Equipment</option>
                  </select>
                  <select
                    value={rm.fromTag}
                    onChange={(e) => updateRemap(rm.id, { fromTag: e.target.value })}
                    className="sm:col-span-4 bg-[#111827] border border-[#223452] rounded px-2 py-1.5 text-slate-200"
                  >
                    {choices.map((c) => (
                      <option key={c.id} value={c.id}>
                        From: {c.label}
                      </option>
                    ))}
                  </select>
                  <span className="sm:col-span-1 text-center font-bold text-[#2896FF]">&rarr;</span>
                  <select
                    value={rm.toTag}
                    onChange={(e) => updateRemap(rm.id, { toTag: e.target.value })}
                    className="sm:col-span-4 bg-[#111827] border border-[#223452] rounded px-2 py-1.5 text-emerald-300"
                  >
                    {choices.map((c) => (
                      <option key={c.id} value={c.id}>
                        To: {c.label}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() =>
                      onChange((p) => ({ ...p, remaps: p.remaps.filter((x) => x.id !== rm.id) }))
                    }
                    className="sm:col-span-1 inline-flex justify-center p-1.5 rounded text-rose-400 hover:bg-rose-950/60"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Smart Zones + 2D Map Radar */}
      <div className="haloce-scanline-box rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#2299ff]/40">
          <div>
            <h2 className="text-sm font-bold text-white uppercase tracking-wider">Smart Spatial Zones &amp; 2D Tactical Radar</h2>
            <p className="text-xs text-slate-300">
              Built-in schematic radar works out-of-the-box for 8 stock maps — or load any custom <code className="text-sky-300">.map</code> file.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {!inspectedMap && (
              <select
                value={schematicSlug}
                onChange={(e) => setSchematicSlug(e.target.value)}
                className="bg-[#031024] border border-[#2299ff] rounded-lg px-2.5 py-1.5 text-xs text-sky-300 font-semibold"
              >
                {Object.values(STOCK_MAP_SCHEMATICS).map((m) => (
                  <option key={m.mapName} value={m.mapName}>
                    Schematic: {m.displayName}
                  </option>
                ))}
              </select>
            )}
            {onInspectMap && (
              <button
                type="button"
                onClick={onInspectMap}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#04152e] border border-[#2299ff]/70 text-sky-300 hover:border-white"
              >
                <Compass className="w-3.5 h-3.5" />
                Load .map File
              </button>
            )}
            <button
              type="button"
              onClick={addZone}
              disabled={project.zones.length >= STUDIO_CAPS.zones}
              className="haloce-pill-focused px-3 py-1 text-xs font-extrabold inline-flex items-center gap-1 disabled:opacity-40"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Zone ({project.zones.length}/{STUDIO_CAPS.zones})
            </button>
          </div>
        </div>

        {/* 2D Top-Down Tactical Radar */}
        {effectiveRadarMap && radarBounds ? (
          <div className="bg-[#030b18] border border-[#2299ff]/60 rounded-xl p-3 space-y-2 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-white">
                2D Scenario Radar: <code className="text-sky-300">{effectiveRadarMap.mapName}</code> ({effectiveRadarMap.engineLabel})
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-1 text-[11px] text-sky-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={snapToGrid}
                    onChange={(e) => setSnapToGrid(e.target.checked)}
                    className="accent-[#2299ff]"
                  />
                  <span>Snap 0.5u</span>
                </label>
                <div className="inline-flex rounded-lg border border-[#2299ff]/60 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setRadarMode("zone")}
                    className={`px-2.5 py-1 text-[11px] font-semibold ${
                      radarMode === "zone" ? "bg-[#2299ff] text-white" : "bg-[#041229] text-slate-300"
                    }`}
                  >
                    Place Zone
                  </button>
                  <button
                    type="button"
                    onClick={() => setRadarMode("forge")}
                    className={`px-2.5 py-1 text-[11px] font-semibold ${
                      radarMode === "forge" ? "bg-emerald-600 text-white" : "bg-[#041229] text-slate-300"
                    }`}
                  >
                    Place Forge Prop
                  </button>
                </div>
                <span className="text-slate-400">
                  {radarMode === "forge"
                    ? activeForge
                      ? `Click map to move "${activeForge.label}"`
                      : "Click map to drop new Forge Prop"
                    : activeZone
                    ? `Click map to place "${activeZone.name}" (${activeZone.radius}u)`
                    : "Add a zone to place on radar"}
                </span>
              </div>
            </div>
            <svg
              viewBox={`0 0 ${svgWidth} ${svgHeight}`}
              onClick={handleRadarClick}
              className="w-full h-56 bg-[#020813] border border-[#2299ff]/50 rounded-lg cursor-crosshair select-none"
            >
              {/* Grid lines */}
              {[0.25, 0.5, 0.75].map((f) => (
                <React.Fragment key={f}>
                  <line x1={svgWidth * f} y1={0} x2={svgWidth * f} y2={svgHeight} stroke="#0f294d" strokeWidth="1" />
                  <line x1={0} y1={svgHeight * f} x2={svgWidth} y2={svgHeight * f} stroke="#0f294d" strokeWidth="1" />
                </React.Fragment>
              ))}
              {activeOutlinePath && (
                <path d={activeOutlinePath} fill="rgba(34,153,255,0.06)" stroke="#2299ff" strokeOpacity="0.45" strokeWidth="1.8" strokeDasharray="5 4" />
              )}
              {/* Spawns */}
              {effectiveRadarMap.spawns.map((s, idx) => {
                const { sx, sy } = worldToSvg(s.x, s.y);
                const color = s.teamIndex === 0 ? "#ef4444" : s.teamIndex === 1 ? "#3b82f6" : "#94a3b8";
                return <circle key={`sp_${idx}`} cx={sx} cy={sy} r={3.5} fill={color} opacity={0.85} />;
              })}
              {/* Flags & Hills */}
              {effectiveRadarMap.flags.map((fl, idx) => {
                const { sx, sy } = worldToSvg(fl.x, fl.y);
                const color =
                  fl.flagType === 8
                    ? "#f59e0b"
                    : fl.teamIndex === 0
                    ? "#f87171"
                    : fl.teamIndex === 1
                    ? "#60a5fa"
                    : "#a855f7";
                return (
                  <g key={`fl_${idx}`}>
                    <rect x={sx - 4.5} y={sy - 4.5} width={9} height={9} transform={`rotate(45 ${sx} ${sy})`} fill={color} />
                    <title>{`${fl.label} (${fl.x.toFixed(1)}, ${fl.y.toFixed(1)}, ${fl.z.toFixed(1)})`}</title>
                  </g>
                );
              })}
              {/* Placed Coord Zones */}
              {project.zones
                .filter((z) => z.anchor === "coords")
                .map((z) => {
                  const { sx, sy } = worldToSvg(z.x, z.y);
                  const worldSpan = Math.max(16, radarBounds.maxX - radarBounds.minX);
                  const pxRadius = Math.max(6, (z.radius / worldSpan) * svgWidth);
                  const selected = activeZone?.id === z.id;
                  return (
                    <g key={z.id}>
                      <circle
                        cx={sx}
                        cy={sy}
                        r={pxRadius}
                        fill={selected ? "rgba(40,150,255,0.22)" : "rgba(56,189,248,0.12)"}
                        stroke={selected ? "#38bdf8" : "#0284c7"}
                        strokeWidth={selected ? 2 : 1}
                      />
                      <circle cx={sx} cy={sy} r={3} fill="#ffffff" />
                    </g>
                  );
                })}
              {/* Placed Forge Props */}
              {project.forgeProps
                .filter((fp) => fp.anchor === "coords")
                .map((fp) => {
                  const { sx, sy } = worldToSvg(fp.x, fp.y);
                  const selected = activeForge?.id === fp.id;
                  return (
                    <g key={fp.id}>
                      <rect
                        x={sx - 5}
                        y={sy - 5}
                        width={10}
                        height={10}
                        fill={selected ? "#10b981" : "#34d399"}
                        stroke="#ffffff"
                        strokeWidth={selected ? 2 : 1}
                      />
                      <title>{`[Forge] ${fp.label}: ${fp.tag} (${fp.x.toFixed(1)}, ${fp.y.toFixed(1)}, ${fp.z.toFixed(1)})`}</title>
                    </g>
                  );
                })}
            </svg>
            <div className="flex flex-wrap gap-3 text-[11px] text-slate-400">
              <span><span className="inline-block w-2 h-2 rounded-full bg-red-500 mr-1" />Red Spawns</span>
              <span><span className="inline-block w-2 h-2 rounded-full bg-blue-500 mr-1" />Blue Spawns</span>
              <span><span className="inline-block w-2 h-2 rotate-45 bg-amber-400 mr-1" />Hill / Flag Markers</span>
              <span><span className="inline-block w-2.5 h-2.5 rounded-full border border-sky-400 mr-1" />Coord Zones</span>
              <span><span className="inline-block w-2.5 h-2.5 bg-emerald-400 mr-1" />Forge Props</span>
            </div>
          </div>
        ) : (
          <div className="bg-[#090e17] border border-[#223452] rounded-lg p-3 text-xs text-slate-400 flex flex-wrap items-center justify-between gap-2">
            <span>
              No <code className="text-sky-300">.map</code> loaded in radar yet. Smart Anchors resolve automatically on every stock map without coordinates.
            </span>
          </div>
        )}

        {project.zones.length === 0 ? (
          <div className="text-xs text-slate-500 bg-[#090e17] border border-dashed border-[#223452] rounded-lg p-4 text-center">
            No custom zones defined. Add a Buy Zone, Heal Area, Impulse Launch Pad, or Set-Role Zone.
          </div>
        ) : (
          <div className="space-y-2.5">
            {project.zones.map((z) => {
              const selected = activeZone?.id === z.id;
              return (
                <div
                  key={z.id}
                  onClick={() => setSelectedZoneId(z.id)}
                  className={`bg-[#090e17] border rounded-lg p-3 space-y-2.5 text-xs cursor-pointer ${
                    selected ? "border-[#2896FF]" : "border-[#223452]"
                  }`}
                >
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                    <input
                      type="text"
                      value={z.name}
                      onChange={(e) => updateZone(z.id, { name: e.target.value })}
                      className="sm:col-span-3 bg-[#111827] border border-[#223452] rounded px-2 py-1.5 text-white font-semibold"
                    />
                    <select
                      value={z.anchor}
                      onChange={(e) => updateZone(z.id, { anchor: e.target.value as ZoneAnchor })}
                      className="sm:col-span-4 bg-[#111827] border border-[#223452] rounded px-2 py-1.5 text-sky-300"
                    >
                      {ZONE_ANCHOR_OPTIONS.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.label}
                        </option>
                      ))}
                    </select>
                    <select
                      value={z.map}
                      onChange={(e) => updateZone(z.id, { map: e.target.value })}
                      className="sm:col-span-2 bg-[#111827] border border-[#223452] rounded px-2 py-1.5 text-slate-200"
                    >
                      {mapOptions.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.id === "*" ? "All Maps (*)" : m.id}
                        </option>
                      ))}
                    </select>
                    <select
                      value={z.effect}
                      onChange={(e) => updateZone(z.id, { effect: e.target.value as ZoneEffect })}
                      className="sm:col-span-2 bg-[#111827] border border-[#223452] rounded px-2 py-1.5 text-emerald-300"
                    >
                      <option value="buy_zone">Buy Zone (!buy)</option>
                      <option value="bomb_site">Bomb Site ([E] Plant/Defuse)</option>
                      <option value="heal">Heal Vitality/Shields</option>
                      <option value="damage">Hazard Damage</option>
                      <option value="ammo_refill">Ammo Refill</option>
                      <option value="impulse">Jump Impulse</option>
                      <option value="launch_pad">Directional Launch Pad</option>
                      <option value="teleport">Teleport Portal</option>
                      <option value="safe_zone">Safe Zone (Invincible)</option>
                      <option value="set_role">Force Role</option>
                      <option value="extract_win">VIP Extraction Win</option>
                    </select>
                    <button
                      type="button"
                      onClick={(ev) => {
                        ev.stopPropagation();
                        onChange((p) => ({ ...p, zones: p.zones.filter((item) => item.id !== z.id) }));
                      }}
                      className="sm:col-span-1 inline-flex justify-center p-1.5 rounded text-rose-400 hover:bg-rose-950/60"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 items-center">
                    <label className="space-y-0.5">
                      <span className="text-[11px] text-slate-400">Radius</span>
                      <input
                        type="number"
                        min={1}
                        max={200}
                        value={z.radius}
                        onChange={(e) => updateZone(z.id, { radius: Number(e.target.value) })}
                        className="w-full bg-[#111827] border border-[#223452] rounded px-2 py-1 font-mono text-white"
                      />
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-[11px] text-slate-400">
                        {z.effect === "set_role" || z.effect === "extract_win"
                          ? "Role Filter ID"
                          : z.effect === "teleport"
                          ? "Destination Anchor/Zone"
                          : "Magnitude / Rate"}
                      </span>
                      {z.effect === "set_role" || z.effect === "extract_win" ? (
                        <select
                          value={z.roleId}
                          onChange={(e) => updateZone(z.id, { roleId: e.target.value })}
                          className="w-full bg-[#111827] border border-[#223452] rounded px-2 py-1 text-white"
                        >
                          <option value="">Any Role</option>
                          {project.roles.map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.id}
                            </option>
                          ))}
                        </select>
                      ) : z.effect === "teleport" ? (
                        <select
                          value={z.targetAnchor}
                          onChange={(e) => updateZone(z.id, { targetAnchor: e.target.value })}
                          className="w-full bg-[#111827] border border-[#223452] rounded px-2 py-1 text-sky-300"
                        >
                          <option value="">Select destination...</option>
                          {ZONE_ANCHOR_OPTIONS.filter((a) => a.id !== "coords").map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.label}
                            </option>
                          ))}
                          {project.zones
                            .filter((other) => other.id !== z.id)
                            .map((other) => (
                              <option key={other.id} value={other.id}>
                                Zone: {other.id}
                              </option>
                            ))}
                        </select>
                      ) : (
                        <input
                          type="number"
                          step={0.1}
                          value={z.magnitude}
                          onChange={(e) => updateZone(z.id, { magnitude: Number(e.target.value) })}
                          className="w-full bg-[#111827] border border-[#223452] rounded px-2 py-1 font-mono text-white"
                        />
                      )}
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-[11px] text-slate-400">Shape</span>
                      <select
                        value={z.shape}
                        onChange={(e) => updateZone(z.id, { shape: e.target.value as ZoneDefinition["shape"] })}
                        className="w-full bg-[#111827] border border-[#223452] rounded px-2 py-1 text-white"
                      >
                        <option value="sphere">Sphere</option>
                        <option value="cylinder">Cylinder</option>
                      </select>
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-[11px] text-slate-400">X</span>
                      <input
                        type="number"
                        step={0.5}
                        disabled={z.anchor !== "coords"}
                        value={z.x}
                        onChange={(e) => updateZone(z.id, { x: Number(e.target.value) })}
                        className="w-full bg-[#111827] border border-[#223452] rounded px-2 py-1 font-mono text-white disabled:opacity-40"
                      />
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-[11px] text-slate-400">Y</span>
                      <input
                        type="number"
                        step={0.5}
                        disabled={z.anchor !== "coords"}
                        value={z.y}
                        onChange={(e) => updateZone(z.id, { y: Number(e.target.value) })}
                        className="w-full bg-[#111827] border border-[#223452] rounded px-2 py-1 font-mono text-white disabled:opacity-40"
                      />
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-[11px] text-slate-400">Z</span>
                      <input
                        type="number"
                        step={0.5}
                        disabled={z.anchor !== "coords"}
                        value={z.z}
                        onChange={(e) => updateZone(z.id, { z: Number(e.target.value) })}
                        className="w-full bg-[#111827] border border-[#223452] rounded px-2 py-1 font-mono text-white disabled:opacity-40"
                      />
                    </label>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Stock-Map Forge Props (world.spawn_prop, max 24) */}
      <div className="haloce-scanline-box rounded-xl p-4 space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#223452]">
          <div>
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <Box className="w-4 h-4 text-emerald-400" />
              Stock-Map Forge Scenery Placement (<code className="text-sky-300">world.spawn_prop</code>)
            </h2>
            <p className="text-slate-400">
              Place up to 24 runtime crates, barricades, bridges, or obstacles synced via <code className="text-sky-300">Msg 109</code> on any stock map without recompiling the <code className="text-sky-300">.map</code>.
            </p>
          </div>
          <button
            type="button"
            disabled={project.forgeProps.length >= 24}
            onClick={addForgeProp}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold bg-emerald-600 text-white hover:bg-emerald-500 disabled:opacity-40"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Forge Prop ({project.forgeProps.length}/24)
          </button>
        </div>

        {project.forgeProps.length === 0 ? (
          <div className="text-slate-500 bg-[#090e17] border border-dashed border-[#223452] rounded-lg p-4 text-center">
            No runtime Forge props placed yet. Add a prop or switch the 2D Radar above to <strong>Place Forge Prop</strong>.
          </div>
        ) : (
          <div className="space-y-2.5">
            {project.forgeProps.map((fp) => {
              const selected = activeForge?.id === fp.id;
              return (
                <div
                  key={fp.id}
                  onClick={() => {
                    setSelectedForgeId(fp.id);
                    setRadarMode("forge");
                  }}
                  className={`bg-[#090e17] border rounded-lg p-3 space-y-2 cursor-pointer ${
                    selected ? "border-emerald-500" : "border-[#223452]"
                  }`}
                >
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                    <input
                      type="text"
                      value={fp.label}
                      onChange={(e) => updateForgeProp(fp.id, { label: e.target.value })}
                      className="sm:col-span-3 bg-[#111827] border border-[#223452] rounded px-2 py-1.5 text-white font-semibold"
                    />
                    <input
                      type="text"
                      value={fp.tag}
                      onChange={(e) => updateForgeProp(fp.id, { tag: e.target.value })}
                      placeholder="scenery\\c_storage\\c_storage"
                      className="sm:col-span-5 bg-[#111827] border border-[#223452] rounded px-2 py-1.5 font-mono text-emerald-300"
                    />
                    <select
                      value={fp.anchor}
                      onChange={(e) => updateForgeProp(fp.id, { anchor: e.target.value as ZoneAnchor })}
                      className="sm:col-span-3 bg-[#111827] border border-[#223452] rounded px-2 py-1.5 text-sky-300"
                    >
                      {ZONE_ANCHOR_OPTIONS.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.label}
                        </option>
                      ))}
                    </select>
                    <div className="sm:col-span-1 flex items-center justify-end gap-1">
                      <button
                        type="button"
                        disabled={project.forgeProps.length >= 24}
                        onClick={(ev) => {
                          ev.stopPropagation();
                          mirrorForgeSymmetry(fp);
                        }}
                        title="Mirror Red <-> Blue Symmetry"
                        className="p-1.5 rounded text-sky-300 hover:bg-sky-950/60 disabled:opacity-40"
                      >
                        <FlipHorizontal2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={project.forgeProps.length >= 24}
                        onClick={(ev) => {
                          ev.stopPropagation();
                          duplicateForgeProp(fp);
                        }}
                        title="Duplicate Forge Prop"
                        className="p-1.5 rounded text-emerald-300 hover:bg-emerald-950/60 disabled:opacity-40"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={(ev) => {
                          ev.stopPropagation();
                          onChange((p) => ({
                            ...p,
                            forgeProps: p.forgeProps.filter((x) => x.id !== fp.id),
                          }));
                        }}
                        className="p-1.5 rounded text-rose-400 hover:bg-rose-950/60"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                    <label className="space-y-0.5">
                      <span className="text-[11px] text-slate-400">X</span>
                      <input
                        type="number"
                        step={0.5}
                        disabled={fp.anchor !== "coords"}
                        value={fp.x}
                        onChange={(e) => updateForgeProp(fp.id, { x: Number(e.target.value) })}
                        className="w-full bg-[#111827] border border-[#223452] rounded px-2 py-1 font-mono text-white disabled:opacity-40"
                      />
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-[11px] text-slate-400">Y</span>
                      <input
                        type="number"
                        step={0.5}
                        disabled={fp.anchor !== "coords"}
                        value={fp.y}
                        onChange={(e) => updateForgeProp(fp.id, { y: Number(e.target.value) })}
                        className="w-full bg-[#111827] border border-[#223452] rounded px-2 py-1 font-mono text-white disabled:opacity-40"
                      />
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-[11px] text-slate-400">Z</span>
                      <input
                        type="number"
                        step={0.5}
                        disabled={fp.anchor !== "coords"}
                        value={fp.z}
                        onChange={(e) => updateForgeProp(fp.id, { z: Number(e.target.value) })}
                        className="w-full bg-[#111827] border border-[#223452] rounded px-2 py-1 font-mono text-white disabled:opacity-40"
                      />
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-[11px] text-slate-400">Yaw (deg)</span>
                      <input
                        type="number"
                        step={15}
                        value={fp.yaw}
                        onChange={(e) => updateForgeProp(fp.id, { yaw: Number(e.target.value) })}
                        className="w-full bg-[#111827] border border-[#223452] rounded px-2 py-1 font-mono text-white"
                      />
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-[11px] text-slate-400">Scale</span>
                      <input
                        type="number"
                        min={0.1}
                        max={8}
                        step={0.1}
                        value={fp.scale}
                        onChange={(e) => updateForgeProp(fp.id, { scale: Number(e.target.value) })}
                        className="w-full bg-[#111827] border border-[#223452] rounded px-2 py-1 font-mono text-white"
                      />
                    </label>
                  </div>
                  {inspectedMap && inspectedMap.scenery.length > 0 && (
                    <select
                      value=""
                      onChange={(e) => {
                        if (e.target.value) updateForgeProp(fp.id, { tag: e.target.value });
                      }}
                      className="w-full bg-[#111827] border border-[#223452] rounded px-2 py-1 font-mono text-[11px] text-slate-300"
                    >
                      <option value="">Quick-pick scenery tag from {inspectedMap.mapName}...</option>
                      {inspectedMap.scenery.map((sc) => (
                        <option key={sc.tagPath} value={sc.tagPath}>
                          {sc.tagPath} ({sc.boundingRadius.toFixed(2)}u)
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Prop Hunt .map Scenery Catalog Preview */}
      {inspectedMap && (
        <div className="bg-[#0e1624] border border-[#223452] rounded-xl p-4 space-y-3 text-xs">
          {(() => {
            const eligible = propHuntEligibleScenery(inspectedMap, previewWhitelist, previewBlacklist);
            return (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#223452]">
                  <div>
                    <h3 className="text-sm font-bold text-white flex items-center gap-2">
                      <Eye className="w-4 h-4 text-sky-400" />
                      Prop Hunt .map Scenery Catalog Preview ({inspectedMap.mapName})
                    </h3>
                    <p className="text-slate-400">
                      Live simulation of <code className="text-sky-300">network_studio_fx_initialize_for_new_map()</code> (0.12u–3.50u radius + Whitelist/Blacklist).
                    </p>
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded-lg font-semibold border ${
                      eligible.length < 6
                        ? "bg-amber-950/60 border-amber-500/40 text-amber-300"
                        : "bg-emerald-950/60 border-emerald-500/40 text-emerald-300"
                    }`}
                  >
                    {eligible.length} Eligible Props {eligible.length < 6 ? "(+Fallback Items)" : ""}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={previewWhitelist}
                    onChange={(e) => setPreviewWhitelist(e.target.value)}
                    placeholder="Whitelist filter CSV (e.g. rock,crate)"
                    className="bg-[#090e17] border border-[#223452] rounded-lg px-2.5 py-1.5 font-mono text-white"
                  />
                  <input
                    type="text"
                    value={previewBlacklist}
                    onChange={(e) => setPreviewBlacklist(e.target.value)}
                    placeholder="Blacklist filter CSV (e.g. sky,fog)"
                    className="bg-[#090e17] border border-[#223452] rounded-lg px-2.5 py-1.5 font-mono text-white"
                  />
                </div>
                <div className="max-h-52 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {eligible.slice(0, 48).map((s) => (
                    <div
                      key={s.tagPath}
                      className="bg-[#090e17] border border-[#223452] rounded-lg px-2.5 py-1.5 flex items-center justify-between gap-2"
                    >
                      <span className="font-mono text-slate-200 truncate" title={s.tagPath}>
                        {s.tagPath.split("\\").pop()}
                      </span>
                      <span className="shrink-0 font-mono text-[11px] text-sky-300">
                        {s.boundingRadius.toFixed(2)}u {s.hasCollision ? "· col" : ""}
                      </span>
                    </div>
                  ))}
                  {eligible.length === 0 && (
                    <div className="col-span-2 text-slate-400 p-3 text-center">
                      No map scenery matched radius 0.12u–3.50u + active filters. Fallback equipment/weapons will populate automatically.
                    </div>
                  )}
                </div>
              </>
            );
          })()}
        </div>
      )}
    </div>
  );
};
