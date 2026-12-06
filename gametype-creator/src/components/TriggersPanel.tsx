import React from "react";
import { Plus, ShoppingCart, Trash2, Zap } from "lucide-react";
import { EQUIPMENT_GRANT_OPTIONS, SOUND_PRESETS, STOCK_WEAPONS, ZONE_ANCHOR_OPTIONS } from "../core/catalog";
import type {
  GametypeProject,
  ShopItemDefinition,
  ShopItemKind,
  TriggerActionType,
  TriggerEvent,
  TriggerRule,
} from "../core/schema";

interface Props {
  project: GametypeProject;
  onChange: (updater: (prev: GametypeProject) => GametypeProject) => void;
}

const EVENTS: { id: TriggerEvent; label: string }[] = [
  { id: "on_player_kill", label: "On Player Kill" },
  { id: "on_player_death", label: "On Player Death" },
  { id: "on_kill_streak", label: "On Kill Streak (>=3)" },
  { id: "on_player_spawn", label: "On Player Spawn" },
  { id: "on_zone_enter", label: "On Zone Enter" },
  { id: "on_zone_exit", label: "On Zone Exit" },
  { id: "on_chat_command", label: "On Chat Command" },
  { id: "on_round_start", label: "On Round Start" },
  { id: "on_round_end", label: "On Round End" },
  { id: "on_match_start", label: "On Match Start" },
  { id: "on_tick", label: "On Server Tick (1 Hz)" },
];

const ACTIONS: { id: TriggerActionType; label: string; argHint: string }[] = [
  { id: "add_ammo", label: "Add Loaded Rounds", argHint: "arg1: killer/victim/player, intArg: +rounds" },
  { id: "add_cash", label: "Add Cash ($)", argHint: "arg1: killer/victim/player, intArg: amount" },
  { id: "add_score", label: "Add Slayer Score", argHint: "arg1: killer/victim/player, intArg: delta" },
  { id: "set_role", label: "Assign Role", argHint: "arg1: killer/victim/player, arg2: role_id" },
  { id: "give_weapon", label: "Give Weapon", argHint: "arg1: killer/victim/player, arg2: weapon" },
  { id: "give_equipment", label: "Give Equipment / Powerup", argHint: "arg1: target, arg2: overshield/camo/health/frag/plasma" },
  { id: "teleport_anchor", label: "Teleport to Anchor / Zone", argHint: "arg1: target, arg2: anchor or zone id" },
  { id: "heal_player", label: "Restore Health & Shields", argHint: "arg1: killer/victim/player" },
  { id: "play_sound", label: "Play 3D Sound", argHint: "arg1: target, arg2: preset sound or tag" },
  { id: "end_round", label: "End Round / Match", argHint: "arg1: killer/player/red/blue, arg2: reason" },
  { id: "chat_notice", label: "Chat Notice", argHint: "arg1: all/player, arg2: {killer}, {victim}, {streak}, {zone}, {round}, {cash}" },
];

const PLACEHOLDERS = ["{player}", "{killer}", "{victim}", "{round}", "{cash}", "{streak}", "{zone}"];

export const TriggersPanel: React.FC<Props> = ({ project, onChange }) => {
  const addShopItem = () => {
    const idx = project.shop.length + 1;
    const next: ShopItemDefinition = {
      id: `sh_${Date.now()}_${idx}`,
      cmd: `item${idx}`,
      label: "M90 Shotgun",
      cost: 1500,
      kind: "weapon",
      item: "shotgun",
      amount: 1,
      buyZoneOnly: true,
    };
    onChange((p) => ({ ...p, shop: [...p.shop, next] }));
  };

  const updateShop = (id: string, patch: Partial<ShopItemDefinition>) => {
    onChange((p) => ({
      ...p,
      shop: p.shop.map((s) => (s.id === id ? { ...s, ...patch } : s)),
    }));
  };

  const addTrigger = () => {
    const idx = project.triggers.length + 1;
    const next: TriggerRule = {
      id: `tr_${Date.now()}_${idx}`,
      name: `Trigger #${idx}`,
      enabled: true,
      event: "on_player_kill",
      condition: "killer_not_victim",
      action: "add_ammo",
      arg1: "killer",
      arg2: "",
      intArg: 1,
    };
    onChange((p) => ({ ...p, triggers: [...p.triggers, next] }));
  };

  const updateTrigger = (id: string, patch: Partial<TriggerRule>) => {
    onChange((p) => ({
      ...p,
      triggers: p.triggers.map((t) => (t.id === id ? { ...t, ...patch } : t)),
    }));
  };

  const conditionPresets = [
    { value: "always", label: "always (Always True)" },
    { value: "killer_not_victim", label: "killer_not_victim" },
    { value: "is_melee", label: "is_melee (Melee Kill)" },
    { value: "streak_gte:3", label: "streak_gte:3 (Kill Streak >= 3)" },
    { value: "streak_gte:5", label: "streak_gte:5 (Kill Streak >= 5)" },
    { value: "team:red", label: "team:red" },
    { value: "team:blue", label: "team:blue" },
    { value: "cash_gte:2000", label: "cash_gte:2000" },
    ...project.roles.map((r) => ({ value: `victim_role:${r.id}`, label: `victim_role:${r.id}` })),
    ...project.roles.map((r) => ({ value: `killer_role:${r.id}`, label: `killer_role:${r.id}` })),
    ...project.roles.map((r) => ({ value: `player_role:${r.id}`, label: `player_role:${r.id}` })),
    ...project.roles.map((r) => ({ value: `role_count_eq:${r.id}:1`, label: `role_count_eq:${r.id}:1 (Last Alive)` })),
    ...project.zones.map((z) => ({ value: `zone:${z.id}`, label: `zone:${z.id}` })),
  ];

  return (
    <div className="space-y-5">
      {project.script.mode === "custom" && (
        <div className="bg-amber-950/40 border border-amber-500/40 rounded-xl px-4 py-2.5 text-xs text-amber-200 flex flex-wrap items-center justify-between gap-2">
          <span>
            <strong>Script Studio is in Custom Lua Mode:</strong> Visual Shop &amp; Trigger rules below are only compiled when in <strong>Generated</strong> mode (or after Ejecting again).
          </span>
          <button
            type="button"
            onClick={() => onChange((p) => ({ ...p, script: { ...p.script, mode: "generated" } }))}
            className="px-2.5 py-1 rounded bg-amber-600 text-white font-semibold hover:bg-amber-500 shrink-0"
          >
            Switch to Generated Mode
          </button>
        </div>
      )}
      {/* Chat Shop (Lua !buy / !shop / !cash) */}
      <div className="bg-[#0e1624] border border-[#223452] rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#223452]">
          <div>
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <ShoppingCart className="w-4 h-4 text-[#2896FF]" />
              In-Game Chat Shop (Lua !buy &lt;cmd&gt;, !shop, !cash)
            </h2>
            <p className="text-xs text-slate-400">
              Compiled into sandboxed Lua 5.4; purchases validate player cash and optional Buy Zone proximity.
            </p>
          </div>
          <button
            type="button"
            onClick={addShopItem}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#2896FF] text-white hover:bg-[#1e7ee0]"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Shop Item
          </button>
        </div>

        {project.shop.length === 0 ? (
          <div className="text-xs text-slate-500 bg-[#090e17] border border-dashed border-[#223452] rounded-lg p-4 text-center">
            No shop items configured. Add items to enable <code className="text-sky-300">!shop</code> and{" "}
            <code className="text-sky-300">!buy</code> commands in match chat.
          </div>
        ) : (
          <div className="space-y-2 text-xs">
            {project.shop.map((item) => (
              <div
                key={item.id}
                className="bg-[#090e17] border border-[#223452] rounded-lg p-2.5 grid grid-cols-1 sm:grid-cols-12 gap-2 items-center"
              >
                <input
                  type="text"
                  value={item.cmd}
                  onChange={(e) => updateShop(item.id, { cmd: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "") })}
                  placeholder="cmd"
                  className="sm:col-span-2 bg-[#111827] border border-[#223452] rounded px-2 py-1.5 font-mono text-sky-300"
                />
                <input
                  type="text"
                  value={item.label}
                  onChange={(e) => updateShop(item.id, { label: e.target.value })}
                  placeholder="Label"
                  className="sm:col-span-3 bg-[#111827] border border-[#223452] rounded px-2 py-1.5 text-white"
                />
                <input
                  type="number"
                  min={0}
                  max={50000}
                  step={50}
                  value={item.cost}
                  onChange={(e) => updateShop(item.id, { cost: Number(e.target.value) })}
                  className="sm:col-span-2 bg-[#111827] border border-[#223452] rounded px-2 py-1.5 font-mono text-amber-300"
                  title="Cost ($)"
                />
                <select
                  value={item.kind}
                  onChange={(e) => {
                    const kind = e.target.value as ShopItemKind;
                    updateShop(item.id, {
                      kind,
                      item: kind === "weapon" ? "shotgun" : kind === "grenade" ? "frag" : kind,
                    });
                  }}
                  className="sm:col-span-2 bg-[#111827] border border-[#223452] rounded px-2 py-1.5 text-white"
                >
                  <option value="weapon">Weapon</option>
                  <option value="grenade">Grenade</option>
                  <option value="overshield">Overshield</option>
                  <option value="camo">Camo</option>
                  <option value="health">Health Pack</option>
                  <option value="ammo">Full Ammo</option>
                </select>
                {item.kind === "weapon" ? (
                  <select
                    value={item.item}
                    onChange={(e) => updateShop(item.id, { item: e.target.value })}
                    className="sm:col-span-2 bg-[#111827] border border-[#223452] rounded px-2 py-1.5 text-slate-200"
                  >
                    {STOCK_WEAPONS.filter((w) => w.id !== "none" && w.id !== "random").map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.label}
                      </option>
                    ))}
                  </select>
                ) : item.kind === "grenade" ? (
                  <div className="sm:col-span-2 flex gap-1">
                    <select
                      value={item.item === "plasma" ? "plasma" : "frag"}
                      onChange={(e) => updateShop(item.id, { item: e.target.value })}
                      className="flex-1 bg-[#111827] border border-[#223452] rounded px-1.5 py-1.5 text-slate-200"
                    >
                      <option value="frag">Frag</option>
                      <option value="plasma">Plasma</option>
                    </select>
                    <input
                      type="number"
                      min={1}
                      max={8}
                      value={item.amount}
                      onChange={(e) => updateShop(item.id, { amount: Math.max(1, Math.min(8, Number(e.target.value))) })}
                      className="w-12 bg-[#111827] border border-[#223452] rounded px-1.5 py-1.5 font-mono text-white"
                      title="Grenade count (1-8)"
                    />
                  </div>
                ) : (
                  <span className="sm:col-span-2 text-[11px] text-slate-500 px-2 truncate">
                    Auto effect ({item.kind})
                  </span>
                )}
                <div className="sm:col-span-1 flex items-center justify-end gap-1.5">
                  <label className="flex items-center gap-1 text-[11px] text-slate-300 cursor-pointer" title="Require player inside a Buy Zone">
                    <input
                      type="checkbox"
                      checked={item.buyZoneOnly}
                      onChange={(e) => updateShop(item.id, { buyZoneOnly: e.target.checked })}
                      className="accent-[#2896FF]"
                    />
                    <span>BZ</span>
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      onChange((p) => ({ ...p, shop: p.shop.filter((x) => x.id !== item.id) }))
                    }
                    className="inline-flex justify-center p-1.5 rounded text-rose-400 hover:bg-rose-950/60"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Visual Event Triggers (Compiled to Lua 5.4) */}
      <div className="bg-[#0e1624] border border-[#223452] rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#223452]">
          <div>
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <Zap className="w-4 h-4 text-amber-400" />
              Lua 5.4 Visual Event Triggers (studio.on)
            </h2>
            <p className="text-xs text-slate-400">
              Context-aware visual triggers compiled into Lua 5.4 hooks synced with project Roles, Zones, Weapons, and Sounds.
            </p>
          </div>
          <button
            type="button"
            onClick={addTrigger}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#2896FF] text-white hover:bg-[#1e7ee0]"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Trigger
          </button>
        </div>

        {project.triggers.length === 0 ? (
          <div className="text-xs text-slate-500 bg-[#090e17] border border-dashed border-[#223452] rounded-lg p-4 text-center">
            No custom triggers defined. Add kill streak rewards, teleports, weapon grants, or notices.
          </div>
        ) : (
          <div className="space-y-3 text-xs">
            {project.triggers.map((tr) => {
              const actionMeta = ACTIONS.find((a) => a.id === tr.action);
              return (
                <div
                  key={tr.id}
                  className="bg-[#090e17] border border-[#223452] rounded-xl p-3 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 flex-1 min-w-[200px]">
                      <input
                        type="checkbox"
                        checked={tr.enabled}
                        onChange={(e) => updateTrigger(tr.id, { enabled: e.target.checked })}
                        className="accent-[#2896FF]"
                      />
                      <input
                        type="text"
                        value={tr.name}
                        onChange={(e) => updateTrigger(tr.id, { name: e.target.value })}
                        className="flex-1 bg-[#111827] border border-[#223452] rounded px-2.5 py-1 text-white font-semibold"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        onChange((p) => ({
                          ...p,
                          triggers: p.triggers.filter((item) => item.id !== tr.id),
                        }))
                      }
                      className="p-1.5 rounded text-rose-400 hover:bg-rose-950/60"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <label className="space-y-1">
                      <span className="text-slate-400 block">Event</span>
                      <select
                        value={tr.event}
                        onChange={(e) => updateTrigger(tr.id, { event: e.target.value as TriggerEvent })}
                        className="w-full bg-[#111827] border border-[#223452] rounded px-2 py-1.5 text-sky-300"
                      >
                        {EVENTS.map((ev) => (
                          <option key={ev.id} value={ev.id}>
                            {ev.label}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="space-y-1">
                      <span className="text-slate-400 block">Condition (Preset or Custom)</span>
                      <div className="flex gap-1">
                        <select
                          value={conditionPresets.some((c) => c.value === tr.condition) ? tr.condition : "__custom"}
                          onChange={(e) => {
                            if (e.target.value !== "__custom") {
                              updateTrigger(tr.id, { condition: e.target.value });
                            }
                          }}
                          className="w-1/2 bg-[#111827] border border-[#223452] rounded px-1.5 py-1.5 text-slate-300"
                        >
                          {conditionPresets.map((c) => (
                            <option key={c.value} value={c.value}>
                              {c.label}
                            </option>
                          ))}
                          <option value="__custom">Custom...</option>
                        </select>
                        <input
                          type="text"
                          value={tr.condition}
                          onChange={(e) => updateTrigger(tr.id, { condition: e.target.value })}
                          className="w-1/2 bg-[#111827] border border-[#223452] rounded px-2 py-1.5 font-mono text-white"
                        />
                      </div>
                    </label>

                    <label className="space-y-1">
                      <span className="text-slate-400 block">Action</span>
                      <select
                        value={tr.action}
                        onChange={(e) => {
                          const action = e.target.value as TriggerActionType;
                          let defaultArg2 = tr.arg2;
                          if (action === "give_weapon") defaultArg2 = "pistol";
                          else if (action === "give_equipment") defaultArg2 = "overshield";
                          else if (action === "teleport_anchor") defaultArg2 = "map_center";
                          else if (action === "play_sound") defaultArg2 = "teleporter";
                          else if (action === "set_role") defaultArg2 = project.roles[0]?.id ?? "";
                          updateTrigger(tr.id, { action, arg2: defaultArg2 });
                        }}
                        className="w-full bg-[#111827] border border-[#223452] rounded px-2 py-1.5 text-emerald-300"
                      >
                        {ACTIONS.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
                    <label className="sm:col-span-3 space-y-1">
                      <span className="text-slate-400 block">Target / arg1</span>
                      <select
                        value={["killer", "victim", "player", "all", "red", "blue"].includes(tr.arg1) ? tr.arg1 : "player"}
                        onChange={(e) => updateTrigger(tr.id, { arg1: e.target.value })}
                        className="w-full bg-[#111827] border border-[#223452] rounded px-2 py-1.5 text-white"
                      >
                        <option value="killer">killer</option>
                        <option value="victim">victim</option>
                        <option value="player">player</option>
                        <option value="all">all</option>
                        <option value="red">red</option>
                        <option value="blue">blue</option>
                      </select>
                    </label>

                    <label className="sm:col-span-6 space-y-1">
                      <span className="text-slate-400 block">Action Value (arg2)</span>
                      {tr.action === "set_role" ? (
                        <select
                          value={tr.arg2}
                          onChange={(e) => updateTrigger(tr.id, { arg2: e.target.value })}
                          className="w-full bg-[#111827] border border-[#223452] rounded px-2 py-1.5 text-white"
                        >
                          <option value="">Select Role...</option>
                          {project.roles.map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.label} ({r.id})
                            </option>
                          ))}
                        </select>
                      ) : tr.action === "give_weapon" ? (
                        <select
                          value={tr.arg2}
                          onChange={(e) => updateTrigger(tr.id, { arg2: e.target.value })}
                          className="w-full bg-[#111827] border border-[#223452] rounded px-2 py-1.5 text-white"
                        >
                          {STOCK_WEAPONS.filter((w) => w.id !== "none").map((w) => (
                            <option key={w.id} value={w.id}>
                              {w.label}
                            </option>
                          ))}
                        </select>
                      ) : tr.action === "give_equipment" ? (
                        <select
                          value={tr.arg2}
                          onChange={(e) => updateTrigger(tr.id, { arg2: e.target.value })}
                          className="w-full bg-[#111827] border border-[#223452] rounded px-2 py-1.5 text-white"
                        >
                          {EQUIPMENT_GRANT_OPTIONS.map((eq) => (
                            <option key={eq.id} value={eq.id}>
                              {eq.label}
                            </option>
                          ))}
                        </select>
                      ) : tr.action === "teleport_anchor" ? (
                        <select
                          value={tr.arg2}
                          onChange={(e) => updateTrigger(tr.id, { arg2: e.target.value })}
                          className="w-full bg-[#111827] border border-[#223452] rounded px-2 py-1.5 text-white"
                        >
                          <option value="map_center">map_center</option>
                          {ZONE_ANCHOR_OPTIONS.filter((a) => a.id !== "coords").map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.label}
                            </option>
                          ))}
                          {project.zones.map((z) => (
                            <option key={z.id} value={z.id}>
                              Zone: {z.id}
                            </option>
                          ))}
                        </select>
                      ) : tr.action === "play_sound" ? (
                        <select
                          value={tr.arg2}
                          onChange={(e) => updateTrigger(tr.id, { arg2: e.target.value })}
                          className="w-full bg-[#111827] border border-[#223452] rounded px-2 py-1.5 text-white"
                        >
                          {SOUND_PRESETS.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.label} ({s.id})
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          type="text"
                          value={tr.arg2}
                          onChange={(e) => updateTrigger(tr.id, { arg2: e.target.value })}
                          placeholder="Optional text / role / arg2"
                          className="w-full bg-[#111827] border border-[#223452] rounded px-2 py-1.5 font-mono text-white"
                        />
                      )}
                    </label>

                    <label className="sm:col-span-3 space-y-1">
                      <span className="text-slate-400 block">Integer Arg</span>
                      <input
                        type="number"
                        value={tr.intArg}
                        onChange={(e) => updateTrigger(tr.id, { intArg: Number(e.target.value) })}
                        className="w-full bg-[#111827] border border-[#223452] rounded px-2 py-1.5 font-mono text-white"
                      />
                    </label>
                  </div>

                  {tr.action === "chat_notice" && (
                    <div className="flex flex-wrap gap-1.5">
                      {PLACEHOLDERS.map((tok) => (
                        <button
                          key={tok}
                          type="button"
                          onClick={() => updateTrigger(tr.id, { arg2: `${tr.arg2}${tr.arg2 ? " " : ""}${tok}` })}
                          className="px-2 py-0.5 rounded bg-[#111827] border border-[#223452] text-[11px] font-mono text-sky-300 hover:border-[#2896FF]"
                        >
                          +{tok}
                        </button>
                      ))}
                    </div>
                  )}

                  {actionMeta && <div className="text-[11px] text-slate-500">{actionMeta.argHint}</div>}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
