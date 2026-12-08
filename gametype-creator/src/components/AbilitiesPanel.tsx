import React from "react";
import { Keyboard, Plus, Sparkles, Trash2 } from "lucide-react";
import type { AbilityBinding, AbilityEffectType, GametypeProject, InputEdgeKey } from "../core/schema";

interface Props {
  project: GametypeProject;
  onChange: (updater: (prev: GametypeProject) => GametypeProject) => void;
}

const KEY_CAP_OPTIONS: { key: InputEdgeKey; badge: string; label: string }[] = [
  { key: "flashlight", badge: "[Q]", label: "Flashlight [Q]" },
  { key: "action", badge: "[E]", label: "Action [E]" },
  { key: "crouch", badge: "[Ctrl]", label: "Crouch [Ctrl]" },
  { key: "zoom", badge: "[RMB]", label: "Zoom [RMB]" },
  { key: "reload", badge: "[R]", label: "Reload [R]" },
  { key: "jump", badge: "[Space]", label: "Jump [Space]" },
  { key: "melee", badge: "[F]", label: "Melee [F]" },
  { key: "grenade", badge: "[G]", label: "Grenade [G]" },
  { key: "fire", badge: "[LMB]", label: "Fire [LMB]" },
];

const ABILITY_EFFECTS: { id: AbilityEffectType; label: string; hint: string }[] = [
  { id: "grapple_hook", label: "Grapple Hook Zip", hint: "Raycasts forward and launches player toward impact point" },
  { id: "blink_teleport", label: "Blink Teleport", hint: "Instantly warps forward up to Radius units along aim sightline" },
  { id: "nitro_dash", label: "Nitro Forward Dash", hint: "Applies directional speed impulse (works on foot or in vehicles!)" },
  { id: "ground_slam_aoe", label: "Ground Slam AoE", hint: "Slams down mid-air and triggers radial blast on impact" },
  { id: "drop_forge_cover", label: "Drop Forge Barricade", hint: "Spawns synced scenery crate in front of player (rolling 20-prop pool)" },
  { id: "drop_decoy_prop", label: "Drop Scenery Decoy", hint: "Drops a scenery decoy prop behind player" },
  { id: "heal_shield_pulse", label: "Shield & Health Surge", hint: "Restores health/shields by Power amount with flash" },
  { id: "cloak_burst", label: "Active Camo Cloak Burst", hint: "Grants Active Camo for Radius seconds" },
  { id: "toggle_third_person", label: "Toggle 3rd-Person Camera", hint: "Switches smoothly between 1st-person and 3rd-person orbit camera" },
  { id: "prop_copy_aim", label: "Aim Copy Scenery Prop", hint: "Copies aimed scenery object as player model disguise" },
  { id: "prop_lock_toggle", label: "Lock/Unlock Prop Rotation", hint: "Toggles walk lock for hiding props" },
  { id: "swap_aim_target", label: "Body Swap Nearest Target", hint: "Swaps world coordinates with nearest player inside Radius" },
  { id: "portal_drop_a", label: "Place Portal A Marker", hint: "Sets personal teleporter Portal A" },
  { id: "portal_drop_b", label: "Place Portal B Marker", hint: "Sets personal teleporter Portal B" },
  { id: "active_reload_window", label: "Instant Clip + DMG Boost", hint: "Refills magazine and grants 5s damage multiplier" },
];

const STARTER_ABILITIES: Omit<AbilityBinding, "id">[] = [
  {
    name: "Grapple Hook",
    enabled: true,
    key: "flashlight",
    effect: "grapple_hook",
    cooldown: 3.5,
    cashCost: 0,
    power: 0.5,
    radius: 26,
    hudText: "GRAPPLE LAUNCH!",
  },
  {
    name: "Blink Dash",
    enabled: true,
    key: "zoom",
    effect: "blink_teleport",
    cooldown: 5.0,
    cashCost: 0,
    power: 1.0,
    radius: 14,
    hudText: "BLINK WARP!",
  },
  {
    name: "Forge Barricade",
    enabled: true,
    key: "action",
    effect: "drop_forge_cover",
    cooldown: 2.5,
    cashCost: 0,
    power: 1.0,
    radius: 4,
    hudText: "COVER DEPLOYED!",
  },
  {
    name: "Ground Slam",
    enabled: true,
    key: "crouch",
    effect: "ground_slam_aoe",
    cooldown: 6.0,
    cashCost: 0,
    power: 0.85,
    radius: 6,
    hudText: "GROUND SLAM!",
  },
];

export const AbilitiesPanel: React.FC<Props> = ({ project, onChange }) => {
  const [selectedKey, setSelectedKey] = React.useState<InputEdgeKey>("flashlight");

  const addAbility = (template?: Omit<AbilityBinding, "id">) => {
    const idx = project.abilities.length + 1;
    const base: AbilityBinding = template
      ? { ...template, id: `ab_${Date.now()}_${idx}` }
      : {
          id: `ab_${Date.now()}_${idx}`,
          name: `Ability #${idx}`,
          enabled: true,
          key: selectedKey,
          effect: "blink_teleport",
          cooldown: 4.0,
          cashCost: 0,
          power: 0.5,
          radius: 14,
          hudText: `ABILITY ACTIVATED!`,
        };
    onChange((p) => ({ ...p, abilities: [...p.abilities, base] }));
  };

  const updateAbility = (id: string, patch: Partial<AbilityBinding>) => {
    onChange((p) => ({
      ...p,
      abilities: p.abilities.map((a) => (a.id === id ? { ...a, ...patch } : a)),
    }));
  };

  return (
    <div className="space-y-4 text-xs">
      <div className="haloce-scanline-box rounded-xl overflow-hidden">
        <div className="haloce-scanline-header px-4 py-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-white flex items-center gap-2 uppercase tracking-wider">
              <Keyboard className="w-4 h-4 text-[#36afff]" />
              Visual Abilities &amp; Keybind Studio (input_edge)
            </h2>
            <p className="text-slate-300">
              Bind hero abilities, teleports, Forge drops, or camera swaps directly to Halo&apos;s 9 live key edges — stacks automatically in <strong>Hybrid</strong> or <strong>Visual</strong> mode.
            </p>
          </div>
          <button
            type="button"
            onClick={() => addAbility()}
            className="haloce-pill-focused px-3.5 py-1.5 font-extrabold inline-flex items-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" />
            Bind New Key ({project.abilities.length}/12)
          </button>
        </div>

        {/* Interactive Halo CE Keycap Selector */}
        <div className="p-4 space-y-3">
          <div className="flex flex-wrap gap-2">
            {KEY_CAP_OPTIONS.map((k) => {
              const count = project.abilities.filter((a) => a.enabled && a.key === k.key).length;
              const active = selectedKey === k.key;
              return (
                <button
                  key={k.key}
                  type="button"
                  onClick={() => setSelectedKey(k.key)}
                  className={`px-3 py-1.5 rounded-lg font-bold flex items-center gap-1.5 transition ${
                    active ? "haloce-keycap-active" : "haloce-keycap"
                  }`}
                >
                  <span className="font-mono">{k.badge}</span>
                  <span>{k.key}</span>
                  {count > 0 && (
                    <span className="px-1.5 py-0.2 rounded-full bg-emerald-500/30 border border-emerald-400 text-[10px] text-emerald-200">
                      {count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#7cc0ff] flex items-center gap-1">
              <Sparkles className="w-3.5 h-3.5" />
              Quick Add Hero Starter:
            </span>
            {STARTER_ABILITIES.map((st) => (
              <button
                key={st.name}
                type="button"
                onClick={() => addAbility(st)}
                className="px-2.5 py-1 rounded bg-[#04152e] border border-[#2299ff]/60 text-sky-200 hover:border-white font-semibold"
              >
                + {st.name} ({KEY_CAP_OPTIONS.find((k) => k.key === st.key)?.badge})
              </button>
            ))}
          </div>
        </div>
      </div>

      {project.script.mode === "custom" && (
        <div className="bg-amber-950/40 border border-amber-500/40 rounded-xl px-4 py-2.5 text-amber-200 flex items-center justify-between gap-2">
          <span>
            Script mode is <strong>Custom Lua</strong> — switch to <strong>Hybrid Stack</strong> or <strong>Visual Only</strong> so Ability Keybinds compile automatically.
          </span>
          <button
            type="button"
            onClick={() => onChange((p) => ({ ...p, script: { ...p.script, mode: "hybrid" } }))}
            className="px-2.5 py-1 rounded bg-amber-600 text-white font-semibold shrink-0"
          >
            Enable Hybrid Stack
          </button>
        </div>
      )}

      {project.abilities.length === 0 ? (
        <div className="haloce-card rounded-xl p-6 text-center text-slate-400">
          No visual keybind abilities bound yet. Click a Hero Starter above or click <strong>Bind New Key</strong> to attach superpowers to <code className="text-sky-300">[Q]</code>, <code className="text-sky-300">[E]</code>, <code className="text-sky-300">[Ctrl]</code>, or <code className="text-sky-300">[RMB]</code>.
        </div>
      ) : (
        <div className="space-y-3">
          {project.abilities.map((ab) => {
            const effMeta = ABILITY_EFFECTS.find((e) => e.id === ab.effect);
            return (
              <div
                key={ab.id}
                className={`haloce-card rounded-xl p-3.5 space-y-3 ${ab.enabled ? "border-[#36afff]" : "opacity-65"}`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#2299ff]/30">
                  <div className="flex items-center gap-2 flex-1 min-w-[200px]">
                    <input
                      type="checkbox"
                      checked={ab.enabled}
                      onChange={(e) => updateAbility(ab.id, { enabled: e.target.checked })}
                      className="accent-[#2299ff]"
                    />
                    <input
                      type="text"
                      value={ab.name}
                      onChange={(e) => updateAbility(ab.id, { name: e.target.value })}
                      className="bg-[#031024] border border-[#2299ff]/60 rounded px-2.5 py-1 text-white font-bold flex-1"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onChange((p) => ({ ...p, abilities: p.abilities.filter((x) => x.id !== ab.id) }))
                    }
                    className="p-1.5 rounded text-rose-400 hover:bg-rose-950/60"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
                  <label className="space-y-1">
                    <span className="text-[#7cc0ff] block font-semibold">Trigger Key</span>
                    <select
                      value={ab.key}
                      onChange={(e) => updateAbility(ab.id, { key: e.target.value as InputEdgeKey })}
                      className="w-full bg-[#031024] border border-[#2299ff]/60 rounded px-2 py-1.5 text-white font-mono"
                    >
                      {KEY_CAP_OPTIONS.map((k) => (
                        <option key={k.key} value={k.key}>
                          {k.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="space-y-1 lg:col-span-2">
                    <span className="text-[#7cc0ff] block font-semibold">Ability Action</span>
                    <select
                      value={ab.effect}
                      onChange={(e) => updateAbility(ab.id, { effect: e.target.value as AbilityEffectType })}
                      className="w-full bg-[#031024] border border-[#2299ff]/60 rounded px-2 py-1.5 text-emerald-300 font-semibold"
                    >
                      {ABILITY_EFFECTS.map((ef) => (
                        <option key={ef.id} value={ef.id}>
                          {ef.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="text-[#7cc0ff] block font-semibold">Cooldown (sec)</span>
                    <input
                      type="number"
                      min={0.2}
                      max={60}
                      step={0.5}
                      value={ab.cooldown}
                      onChange={(e) => updateAbility(ab.id, { cooldown: Number(e.target.value) })}
                      className="w-full bg-[#031024] border border-[#2299ff]/60 rounded px-2 py-1.5 font-mono text-white"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[#7cc0ff] block font-semibold">Shop Cash Cost ($)</span>
                    <input
                      type="number"
                      min={0}
                      max={5000}
                      step={50}
                      value={ab.cashCost}
                      onChange={(e) => updateAbility(ab.id, { cashCost: Number(e.target.value) })}
                      className="w-full bg-[#031024] border border-[#2299ff]/60 rounded px-2 py-1.5 font-mono text-amber-300"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <label className="space-y-1">
                    <span className="text-[#7cc0ff] block">Power / Impulse</span>
                    <input
                      type="number"
                      min={0.1}
                      max={5}
                      step={0.05}
                      value={ab.power}
                      onChange={(e) => updateAbility(ab.id, { power: Number(e.target.value) })}
                      className="w-full bg-[#031024] border border-[#2299ff]/60 rounded px-2 py-1 font-mono text-white"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[#7cc0ff] block">Range / Duration</span>
                    <input
                      type="number"
                      min={1}
                      max={80}
                      step={1}
                      value={ab.radius}
                      onChange={(e) => updateAbility(ab.id, { radius: Number(e.target.value) })}
                      className="w-full bg-[#031024] border border-[#2299ff]/60 rounded px-2 py-1 font-mono text-white"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[#7cc0ff] block">HUD Alert Text</span>
                    <input
                      type="text"
                      value={ab.hudText}
                      onChange={(e) => updateAbility(ab.id, { hudText: e.target.value })}
                      className="w-full bg-[#031024] border border-[#2299ff]/60 rounded px-2 py-1 text-sky-200"
                    />
                  </label>
                </div>
                {effMeta && <div className="text-[11px] text-slate-400">{effMeta.hint}</div>}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
