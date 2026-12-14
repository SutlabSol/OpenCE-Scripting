import React, { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { STOCK_WEAPONS } from "../core/catalog";
import { STUDIO_CAPS } from "../core/linter";
import { defaultRole } from "../core/presets";
import type { GametypeProject, InspectedMapTags, RoleAssignmentMode, RoleDefinition } from "../core/schema";

interface Props {
  project: GametypeProject;
  inspectedMap: InspectedMapTags | null;
  onChange: (updater: (prev: GametypeProject) => GametypeProject) => void;
}

export const RolesPanel: React.FC<Props> = ({ project, inspectedMap, onChange }) => {
  const [selectedRoleId, setSelectedRoleId] = useState<string>(project.roles[0]?.id ?? "default_player");
  const activeRole = project.roles.find((r) => r.id === selectedRoleId) ?? project.roles[0];

  const updateRole = (patch: Partial<RoleDefinition>) => {
    if (!activeRole) return;
    onChange((p) => ({
      ...p,
      roles: p.roles.map((r) => (r.id === activeRole.id ? { ...r, ...patch } : r)),
    }));
  };

  const addRole = () => {
    if (project.roles.length >= STUDIO_CAPS.roles) return;
    const existing = new Set(project.roles.map((r) => r.id));
    let idx = project.roles.length + 1;
    while (existing.has(`role_${idx}`)) idx++;
    const newId = `role_${idx}`;
    const next = defaultRole({
      id: newId,
      label: `Class ${idx}`,
      chatCommand: `!class c${idx}`,
      isDefault: false,
    });
    onChange((p) => ({ ...p, roles: [...p.roles, next] }));
    setSelectedRoleId(newId);
  };

  const removeRole = (id: string) => {
    if (project.roles.length <= 1) return;
    const remaining = project.roles.filter((r) => r.id !== id);
    if (!remaining.some((r) => r.isDefault) && remaining[0]) {
      remaining[0] = { ...remaining[0], isDefault: true };
    }
    onChange((p) => ({
      ...p,
      roles: remaining,
      juggernautRole: p.juggernautRole === id ? "" : p.juggernautRole,
    }));
    if (selectedRoleId === id && remaining[0]) setSelectedRoleId(remaining[0].id);
  };

  const weaponChoices = [
    ...STOCK_WEAPONS,
    ...(inspectedMap?.weapons.map((w) => ({ id: w, label: `[MAP] ${w}` })) ?? []),
  ];

  const assignmentBadge = (role: RoleDefinition) => {
    if (project.roleAssignment === "single") return role.isDefault ? "Default (All)" : "Unused";
    if (project.roleAssignment === "selectable_chat") return role.chatCommand || "!class";
    return role.isDefault ? "Default Spawn" : "Auto-Assigned";
  };

  return (
    <div className="space-y-4">
      {project.script.mode === "custom" && (
        <div className="bg-amber-950/40 border border-amber-500/40 rounded-xl px-4 py-2.5 text-xs text-amber-200 flex flex-wrap items-center justify-between gap-2">
          <span>
            <strong>Script Studio is in Custom Lua Mode:</strong> Switch to <strong>Hybrid Stack</strong> or <strong>Visual Only</strong> so Role &amp; Loadout edits compile cleanly.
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
      {/* Assignment Mode & Strip Header */}
      <div className="haloce-scanline-box rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-white">
              Roles in This Gametype ({project.roles.length})
            </h2>
            <p className="text-xs text-slate-400">
              All roles coexist in the match. Click a role card below to edit its traits, weapons, and multipliers.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={project.roleAssignment}
              onChange={(e) =>
                onChange((p) => ({ ...p, roleAssignment: e.target.value as RoleAssignmentMode }))
              }
              className="bg-[#090e17] border border-[#223452] rounded-lg px-2.5 py-1.5 text-xs text-white"
            >
              <option value="single">Single Role (Everyone Identical)</option>
              <option value="selectable_chat">Player-Selectable (!class)</option>
              <option value="script_auto">Auto-Assigned (Juggernaut / Zone)</option>
            </select>
            <select
              value={project.juggernautRole}
              onChange={(e) => onChange((p) => ({ ...p, juggernautRole: e.target.value }))}
              className="bg-[#090e17] border border-[#223452] rounded-lg px-2.5 py-1.5 text-xs text-amber-300"
              title="Optional role transferred to whoever kills the active Juggernaut"
            >
              <option value="">No Juggernaut Transfer</option>
              {project.roles.map((r) => (
                <option key={r.id} value={r.id}>
                  Juggernaut Role: {r.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={addRole}
              disabled={project.roles.length >= STUDIO_CAPS.roles}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#2896FF] text-white hover:bg-[#1e7ee0] disabled:opacity-40"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Role ({project.roles.length}/{STUDIO_CAPS.roles})
            </button>
          </div>
        </div>

        {/* Horizontal Role Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          {project.roles.map((role) => {
            const selected = activeRole?.id === role.id;
            return (
              <div
                key={role.id}
                onClick={() => setSelectedRoleId(role.id)}
                className={`rounded-lg p-2.5 border cursor-pointer transition space-y-1 ${
                  selected
                    ? "bg-[#162742] border-[#2896FF] shadow-[0_0_0_1px_rgba(40,150,255,0.4)]"
                    : "bg-[#090e17] border-[#223452] hover:border-slate-500"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: /^#[0-9a-fA-F]{6}$/.test(role.armorColor) ? role.armorColor : "#2896ff" }}
                    />
                    <span className="text-xs font-bold text-white truncate">{role.label}</span>
                  </div>
                  <span className="px-1.5 py-0.5 rounded text-[11px] font-mono bg-[#111827] border border-[#223452] text-sky-300 shrink-0">
                    {assignmentBadge(role)}
                  </span>
                </div>
                <div className="text-[11px] text-slate-400 font-mono truncate">
                  {role.speed.toFixed(2)}x spd &middot; {Math.round(role.maxShields * 100)}% shld &middot;{" "}
                  {role.primaryWeapon.split("\\").pop()}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Active Role Editor */}
      {activeRole && (
        <div className="haloce-card rounded-xl p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#223452]">
            <div className="flex items-center gap-2">
              <span
                className="w-3 h-3 rounded-full"
                style={{ backgroundColor: /^#[0-9a-fA-F]{6}$/.test(activeRole.armorColor) ? activeRole.armorColor : "#2896ff" }}
              />
              <h3 className="text-sm font-bold text-white">Editing Role: {activeRole.label}</h3>
            </div>
            <div className="flex items-center gap-2 text-xs">
              <label className="flex items-center gap-1.5 bg-[#090e17] border border-[#223452] rounded-lg px-2.5 py-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={activeRole.isDefault}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    onChange((p) => ({
                      ...p,
                      roles: p.roles.map((r) => ({
                        ...r,
                        isDefault: r.id === activeRole.id ? checked : checked ? false : r.isDefault,
                      })),
                    }));
                  }}
                  className="accent-[#2896FF]"
                />
                <span>Default Spawn Role</span>
              </label>
              {project.roles.length > 1 && (
                <button
                  type="button"
                  onClick={() => removeRole(activeRole.id)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-950/50 border border-rose-500/40 text-rose-300 hover:bg-rose-900/60"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <label className="space-y-1">
              <span className="text-slate-400 block">Role Label</span>
              <input
                type="text"
                value={activeRole.label}
                onChange={(e) => updateRole({ label: e.target.value })}
                className="w-full bg-[#090e17] border border-[#223452] rounded-lg px-2.5 py-1.5 text-white"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400 block">Chat Select Command</span>
              <input
                type="text"
                value={activeRole.chatCommand}
                onChange={(e) => updateRole({ chatCommand: e.target.value })}
                className="w-full bg-[#090e17] border border-[#223452] rounded-lg px-2.5 py-1.5 font-mono text-sky-300"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400 block">Armor Tint Preview</span>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={/^#[0-9a-fA-F]{6}$/.test(activeRole.armorColor) ? activeRole.armorColor : "#2896ff"}
                  onChange={(e) => updateRole({ armorColor: e.target.value })}
                  className="h-8 w-12 bg-[#090e17] border border-[#223452] rounded cursor-pointer"
                />
                <span className="font-mono text-slate-300">
                  {/^#[0-9a-fA-F]{6}$/.test(activeRole.armorColor) ? activeRole.armorColor : "#2896ff"}
                </span>
              </div>
            </label>
          </div>

          {/* Sliders */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
            {[
              {
                label: "Speed Multiplier",
                val: `${activeRole.speed.toFixed(2)}x`,
                min: 0.5,
                max: 2.0,
                step: 0.05,
                cur: activeRole.speed,
                set: (v: number) => updateRole({ speed: v }),
              },
              {
                label: "Max Shields (0–400%)",
                val: `${Math.round(activeRole.maxShields * 100)}%`,
                min: 0,
                max: 4.0,
                step: 0.25,
                cur: activeRole.maxShields,
                set: (v: number) => updateRole({ maxShields: v }),
              },
              {
                label: "Body Health",
                val: `${Math.round(activeRole.health * 100)}%`,
                min: 0.25,
                max: 4.0,
                step: 0.25,
                cur: activeRole.health,
                set: (v: number) => updateRole({ health: v }),
              },
              {
                label: "Active Camo",
                val: `${Math.round(activeRole.activeCamo * 100)}%`,
                min: 0,
                max: 1.0,
                step: 0.1,
                cur: activeRole.activeCamo,
                set: (v: number) => updateRole({ activeCamo: v }),
              },
              {
                label: "Damage Multiplier",
                val: `${activeRole.damageMult.toFixed(2)}x`,
                min: 0.25,
                max: 4.0,
                step: 0.25,
                cur: activeRole.damageMult,
                set: (v: number) => updateRole({ damageMult: v }),
              },
              {
                label: "Melee Multiplier",
                val: `${activeRole.meleeMult.toFixed(2)}x`,
                min: 0.5,
                max: 5.0,
                step: 0.25,
                cur: activeRole.meleeMult,
                set: (v: number) => updateRole({ meleeMult: v }),
              },
            ].map((s) => (
              <div key={s.label} className="bg-[#090e17] border border-[#223452] rounded-lg p-3 space-y-1.5">
                <div className="flex justify-between">
                  <span className="text-slate-400">{s.label}</span>
                  <span className="font-mono font-bold text-white">{s.val}</span>
                </div>
                <input
                  type="range"
                  min={s.min}
                  max={s.max}
                  step={s.step}
                  value={s.cur}
                  onChange={(e) => s.set(Number(e.target.value))}
                  className="w-full accent-[#2896FF]"
                />
              </div>
            ))}
          </div>

          {/* Weapons & Grenades */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <label className="space-y-1">
              <span className="text-slate-400 block">Primary Weapon</span>
              <select
                value={activeRole.primaryWeapon}
                onChange={(e) => updateRole({ primaryWeapon: e.target.value })}
                className="w-full bg-[#090e17] border border-[#223452] rounded-lg px-2.5 py-1.5 text-white"
              >
                {weaponChoices.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-slate-400 block">Secondary Weapon</span>
              <select
                value={activeRole.secondaryWeapon}
                onChange={(e) => updateRole({ secondaryWeapon: e.target.value })}
                className="w-full bg-[#090e17] border border-[#223452] rounded-lg px-2.5 py-1.5 text-white"
              >
                {weaponChoices.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.label}
                  </option>
                ))}
              </select>
            </label>
            <div className="space-y-1">
              <span className="text-slate-400 block">Grenades (Frag / Plasma)</span>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={0}
                  max={8}
                  value={activeRole.fragGrenades}
                  onChange={(e) => updateRole({ fragGrenades: Number(e.target.value) })}
                  className="w-full bg-[#090e17] border border-[#223452] rounded-lg px-2.5 py-1.5 font-mono text-white"
                />
                <span className="text-slate-500">/</span>
                <input
                  type="number"
                  min={0}
                  max={8}
                  value={activeRole.plasmaGrenades}
                  onChange={(e) => updateRole({ plasmaGrenades: Number(e.target.value) })}
                  className="w-full bg-[#090e17] border border-[#223452] rounded-lg px-2.5 py-1.5 font-mono text-white"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <label className="space-y-1">
              <span className="text-slate-400 block">Role Clip Override (-1 = use [cheats])</span>
              <input
                type="number"
                min={-1}
                max={999}
                value={activeRole.startingClip}
                onChange={(e) => updateRole({ startingClip: Number(e.target.value) })}
                className="w-full bg-[#090e17] border border-[#223452] rounded-lg px-2.5 py-1.5 font-mono text-white"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400 block">Role Reserve Override (-1 = use [cheats])</span>
              <input
                type="number"
                min={-1}
                max={999}
                value={activeRole.startingReserve}
                onChange={(e) => updateRole({ startingReserve: Number(e.target.value) })}
                className="w-full bg-[#090e17] border border-[#223452] rounded-lg px-2.5 py-1.5 font-mono text-white"
              />
            </label>
          </div>

          {/* Toggles */}
          <div className="flex flex-wrap gap-2.5 text-xs">
            {[
              { label: "SWAT Headshot Instakill", key: "headshotInstakill" as const },
              { label: "Target Navpoint (Slayer)", key: "targetNavpoint" as const },
              { label: "Allow Vehicles", key: "allowVehicles" as const },
              { label: "Allow Weapon Pickups", key: "allowPickups" as const },
            ].map((t) => (
              <label
                key={t.key}
                className="flex items-center gap-2 bg-[#090e17] border border-[#223452] rounded-lg px-3 py-1.5 cursor-pointer"
              >
                <input
                  type="checkbox"
                  checked={activeRole[t.key]}
                  onChange={(e) => updateRole({ [t.key]: e.target.checked })}
                  className="accent-[#2896FF]"
                />
                <span>{t.label}</span>
              </label>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
