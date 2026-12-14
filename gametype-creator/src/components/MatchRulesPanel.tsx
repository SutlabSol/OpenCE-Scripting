import React from "react";
import { baseToEngine, OPTIONS_LOADOUT_WEAPONS, VEHICLE_SETS, WEAPON_SETS } from "../core/catalog";
import { STARTER_PRESETS } from "../core/presets";
import type { BaseGametype, GametypeProject } from "../core/schema";
import { ModeKnobsPanel } from "./ModeKnobsPanel";

interface Props {
  project: GametypeProject;
  onChange: (updater: (prev: GametypeProject) => GametypeProject) => void;
  onNavigateTab?: (tab: "mutators" | "abilities" | "presets") => void;
}

const BASE_MODES: { value: BaseGametype; label: string }[] = [
  { value: "slayer", label: "Slayer (FFA)" },
  { value: "team_slayer", label: "Team Slayer" },
  { value: "ctf", label: "Capture The Flag" },
  { value: "oddball", label: "Oddball (FFA)" },
  { value: "team_oddball", label: "Team Oddball" },
  { value: "king", label: "King of the Hill" },
  { value: "team_king", label: "Team King" },
  { value: "race", label: "Race" },
  { value: "team_race", label: "Team Race" },
  { value: "swat", label: "OpenCE SWAT" },
  { value: "infection", label: "OpenCE Infection" },
  { value: "gun_game", label: "OpenCE Gun Game" },
];

export const MatchRulesPanel: React.FC<Props> = ({ project, onChange, onNavigateTab }) => {
  const engineKey = baseToEngine(project.base);

  const setMeta = (patch: Partial<GametypeProject["meta"]>) =>
    onChange((p) => ({ ...p, meta: { ...p.meta, ...patch } }));

  const setUniversal = (patch: Partial<GametypeProject["universal"]>) =>
    onChange((p) => ({ ...p, universal: { ...p.universal, ...patch } }));

  const setOptions = (patch: Partial<GametypeProject["options"]>) =>
    onChange((p) => ({ ...p, options: { ...p.options, ...patch } }));

  const setCheats = (patch: Partial<GametypeProject["cheats"]>) =>
    onChange((p) => ({ ...p, cheats: { ...p.cheats, ...patch } }));

  return (
    <div className="space-y-5">
      {/* Hybrid Mode Knobs */}
      <ModeKnobsPanel project={project} onChange={onChange} onNavigateTab={onNavigateTab} />

      {/* Identity & Base */}
      <div className="haloce-scanline-box rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#2299ff]/40">
          <div>
            <h2 className="text-sm font-bold text-white uppercase tracking-wider">Identity &amp; Base Multiplayer Engine</h2>
            <p className="text-xs text-slate-400">
              Runs out-of-the-box on any stock Halo CE / PC / Xbox Multiplayer map (v44 Lua 5.4 Studio).
            </p>
          </div>
          <span className="px-2.5 py-1 rounded-lg bg-sky-950/60 border border-[#2896FF]/40 text-xs font-semibold text-sky-300">
            Multiplayer (v44 Lua 5.4)
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
          <label className="space-y-1">
            <span className="text-slate-400 block">
              Lobby Name ({project.meta.name.length}/11 chars)
            </span>
            <input
              type="text"
              maxLength={15}
              value={project.meta.name}
              onChange={(e) => setMeta({ name: e.target.value })}
              className={`w-full bg-[#090e17] border rounded-lg px-2.5 py-1.5 text-white ${
                project.meta.name.length > 11 ? "border-rose-500" : "border-[#223452]"
              }`}
            />
          </label>
          <label className="space-y-1">
            <span className="text-slate-400 block">File Slug ID</span>
            <input
              type="text"
              value={project.meta.id}
              onChange={(e) => setMeta({ id: e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, "_") })}
              className="w-full bg-[#090e17] border border-[#223452] rounded-lg px-2.5 py-1.5 font-mono text-sky-300"
            />
          </label>
          <label className="space-y-1">
            <span className="text-slate-400 block">Base Engine</span>
            <select
              value={project.base}
                onChange={(e) => {
                const nextBase = e.target.value as BaseGametype;
                onChange((p) => ({
                  ...p,
                  base: nextBase,
                  target: "mp",
                  universal: {
                    ...p.universal,
                    teams: nextBase.startsWith("team_") || nextBase === "ctf" || nextBase === "infection",
                  },
                }));
              }}
              className="w-full bg-[#090e17] border border-[#223452] rounded-lg px-2.5 py-1.5 text-white"
            >
              {BASE_MODES.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-slate-400 block">Author</span>
            <input
              type="text"
              value={project.meta.author}
              onChange={(e) => setMeta({ author: e.target.value })}
              className="w-full bg-[#090e17] border border-[#223452] rounded-lg px-2.5 py-1.5 text-white"
            />
          </label>
          <label className="space-y-1 sm:col-span-2">
            <span className="text-slate-400 block">Description</span>
            <input
              type="text"
              value={project.meta.description}
              onChange={(e) => setMeta({ description: e.target.value })}
              className="w-full bg-[#090e17] border border-[#223452] rounded-lg px-2.5 py-1.5 text-white"
            />
          </label>
        </div>
      </div>

      {/* Universal & PC Options */}
      <div className="haloce-scanline-box rounded-xl p-4 space-y-3">
            <h3 className="text-sm font-bold text-white border-b border-[#2299ff]/40 pb-2 uppercase tracking-wider">
              Universal Rules &amp; OpenCE Options
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <label className="space-y-1">
                <span className="text-slate-400 block">Score to Win (0 = Unlim)</span>
                <input
                  type="number"
                  min={0}
                  max={999}
                  value={project.universal.scoreToWin}
                  onChange={(e) => setUniversal({ scoreToWin: Number(e.target.value) })}
                  className="w-full bg-[#090e17] border border-[#223452] rounded-lg px-2.5 py-1.5 font-mono text-white"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-400 block">Time Limit (min)</span>
                <input
                  type="number"
                  min={0}
                  max={180}
                  value={project.options.timeLimit}
                  onChange={(e) => setOptions({ timeLimit: Number(e.target.value) })}
                  className="w-full bg-[#090e17] border border-[#223452] rounded-lg px-2.5 py-1.5 font-mono text-white"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-400 block">Lives (0 = Unlim)</span>
                <input
                  type="number"
                  min={0}
                  max={99}
                  value={project.universal.lives}
                  onChange={(e) => setUniversal({ lives: Number(e.target.value) })}
                  className="w-full bg-[#090e17] border border-[#223452] rounded-lg px-2.5 py-1.5 font-mono text-white"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-400 block">Respawn (sec)</span>
                <input
                  type="number"
                  min={0}
                  max={60}
                  value={project.universal.respawnTime}
                  onChange={(e) => setUniversal({ respawnTime: Number(e.target.value) })}
                  className="w-full bg-[#090e17] border border-[#223452] rounded-lg px-2.5 py-1.5 font-mono text-white"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-400 block">Weapon Set</span>
                <select
                  value={project.universal.weaponSet}
                  onChange={(e) => setUniversal({ weaponSet: e.target.value })}
                  className="w-full bg-[#090e17] border border-[#223452] rounded-lg px-2.5 py-1.5 text-white"
                >
                  {WEAPON_SETS.map((w) => (
                    <option key={w} value={w}>
                      {w}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-slate-400 block">Vehicle Set</span>
                <select
                  value={project.universal.vehicleSet}
                  onChange={(e) => setUniversal({ vehicleSet: e.target.value })}
                  className="w-full bg-[#090e17] border border-[#223452] rounded-lg px-2.5 py-1.5 text-white"
                >
                  {VEHICLE_SETS.map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-slate-400 block">Friendly Fire</span>
                <select
                  value={project.options.friendlyFire}
                  onChange={(e) =>
                    setOptions({ friendlyFire: e.target.value as GametypeProject["options"]["friendlyFire"] })
                  }
                  className="w-full bg-[#090e17] border border-[#223452] rounded-lg px-2.5 py-1.5 text-white"
                >
                  <option value="off">Off</option>
                  <option value="on">On</option>
                  <option value="shields_only">Shields Only</option>
                  <option value="explosives_only">Explosives Only</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-slate-400 block">Radar Players</span>
                <select
                  value={project.options.radarPlayers}
                  onChange={(e) =>
                    setOptions({ radarPlayers: e.target.value as GametypeProject["options"]["radarPlayers"] })
                  }
                  className="w-full bg-[#090e17] border border-[#223452] rounded-lg px-2.5 py-1.5 text-white"
                >
                  <option value="all">All</option>
                  <option value="friends">Friends Only</option>
                  <option value="none">None</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-slate-400 block">Player Health (%)</span>
                <input
                  type="number"
                  min={25}
                  max={400}
                  step={25}
                  value={project.universal.health}
                  onChange={(e) => setUniversal({ health: Number(e.target.value) })}
                  className="w-full bg-[#090e17] border border-[#223452] rounded-lg px-2.5 py-1.5 font-mono text-white"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-400 block">Team Vehicles</span>
                <select
                  value={project.options.teamVehicles}
                  onChange={(e) =>
                    setOptions({ teamVehicles: e.target.value as GametypeProject["options"]["teamVehicles"] })
                  }
                  className="w-full bg-[#090e17] border border-[#223452] rounded-lg px-2.5 py-1.5 text-white"
                >
                  <option value="gametype">Gametype Default</option>
                  <option value="pc">PC Map Vehicles</option>
                  <option value="custom">Custom Counts</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-slate-400 block">Starting Loadout Mode</span>
                <select
                  value={project.options.loadout}
                  onChange={(e) =>
                    setOptions({ loadout: e.target.value as GametypeProject["options"]["loadout"] })
                  }
                  className="w-full bg-[#090e17] border border-[#223452] rounded-lg px-2.5 py-1.5 text-white"
                >
                  <option value="category">Weapon Set Default</option>
                  <option value="custom">Custom Primary / Secondary</option>
                </select>
              </label>
            </div>

            {project.options.loadout === "custom" && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs pt-1">
                <label className="space-y-1">
                  <span className="text-slate-400 block">Base Primary Loadout</span>
                  <select
                    value={project.options.primaryWeapon}
                    onChange={(e) => setOptions({ primaryWeapon: e.target.value })}
                    className="w-full bg-[#090e17] border border-[#223452] rounded-lg px-2.5 py-1.5 text-white"
                  >
                    {OPTIONS_LOADOUT_WEAPONS.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-slate-400 block">Base Secondary Loadout</span>
                  <select
                    value={project.options.secondaryWeapon}
                    onChange={(e) => setOptions({ secondaryWeapon: e.target.value })}
                    className="w-full bg-[#090e17] border border-[#223452] rounded-lg px-2.5 py-1.5 text-white"
                  >
                    {OPTIONS_LOADOUT_WEAPONS.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}

            <div className="flex flex-wrap gap-2.5 pt-1 text-xs">
              {[
                { label: "Team Game", checked: project.universal.teams, on: (v: boolean) => setUniversal({ teams: v }) },
                { label: "Auto Team Balance", checked: project.options.autoTeamBalance, on: (v: boolean) => setOptions({ autoTeamBalance: v }) },
                { label: "Motion Sensor", checked: project.universal.radar, on: (v: boolean) => setUniversal({ radar: v }) },
                { label: "No Shields", checked: project.universal.noShields, on: (v: boolean) => setUniversal({ noShields: v }) },
                { label: "Infinite Grenades", checked: project.universal.infiniteGrenades, on: (v: boolean) => setUniversal({ infiniteGrenades: v }) },
                { label: "Vehicle Riding", checked: project.universal.vehicleRiding, on: (v: boolean) => setUniversal({ vehicleRiding: v }) },
                { label: "No Map Weapons", checked: project.options.noMapWeapons, on: (v: boolean) => setOptions({ noMapWeapons: v }) },
                { label: "Hardcore Rules", checked: project.options.hardcore, on: (v: boolean) => setOptions({ hardcore: v }) },
                { label: "Force Team Spawns", checked: project.options.forceTeamSpawns, on: (v: boolean) => setOptions({ forceTeamSpawns: v }) },
              ].map((t) => (
                <label
                  key={t.label}
                  className="flex items-center gap-2 bg-[#090e17] border border-[#223452] rounded-lg px-2.5 py-1.5 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={t.checked}
                    onChange={(e) => t.on(e.target.checked)}
                    className="accent-[#2896FF]"
                  />
                  <span>{t.label}</span>
                </label>
              ))}
            </div>
          </div>

          {/* Engine-Specific Settings */}
          <div className="haloce-scanline-box rounded-xl p-4 space-y-3">
            <h3 className="text-sm font-bold text-white border-b border-[#2299ff]/40 pb-2 uppercase tracking-wider">
              {engineKey.toUpperCase()} Engine Settings
            </h3>

            {engineKey === "slayer" && (
              <div className="flex flex-wrap gap-3 text-xs">
                {[
                  { label: "No Death Bonus", key: "noDeathBonus" as const },
                  { label: "No Kill Penalty", key: "noKillPenalty" as const },
                  { label: "Kill In Order (Syncs Navpoints)", key: "killInOrder" as const },
                ].map((opt) => (
                  <label key={opt.key} className="flex items-center gap-2 bg-[#090e17] border border-[#223452] rounded-lg px-3 py-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={project.engine.slayer[opt.key]}
                      onChange={(e) =>
                        onChange((p) => ({
                          ...p,
                          engine: { ...p.engine, slayer: { ...p.engine.slayer, [opt.key]: e.target.checked } },
                        }))
                      }
                      className="accent-[#2896FF]"
                    />
                    <span>{opt.label}</span>
                  </label>
                ))}
              </div>
            )}

            {engineKey === "king" && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <label className="flex items-center gap-2 bg-[#090e17] border border-[#223452] rounded-lg px-3 py-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={project.engine.king.movingHill}
                    onChange={(e) =>
                      onChange((p) => ({
                        ...p,
                        engine: { ...p.engine, king: { ...p.engine.king, movingHill: e.target.checked } },
                      }))
                    }
                    className="accent-[#2896FF]"
                  />
                  <span>Moving Hill</span>
                </label>
                <label className="bg-[#090e17] border border-[#223452] rounded-lg px-3 py-2 flex items-center justify-between">
                  <span className="text-slate-300">Multi-Hill Count (1–5)</span>
                  <input
                    type="number"
                    min={1}
                    max={5}
                    value={project.engine.king.multiHill}
                    onChange={(e) =>
                      onChange((p) => ({
                        ...p,
                        engine: { ...p.engine, king: { ...p.engine.king, multiHill: Number(e.target.value) } },
                      }))
                    }
                    className="w-16 bg-[#111827] border border-[#223452] rounded px-2 py-1 font-mono text-white"
                  />
                </label>
              </div>
            )}

            {engineKey === "oddball" && (
              <div className="space-y-3 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <label className="space-y-1">
                    <span className="text-slate-400 block">Ball Spawn Count (1–16)</span>
                    <input
                      type="number"
                      min={1}
                      max={16}
                      value={project.engine.oddball.ballSpawnCount}
                      onChange={(e) =>
                        onChange((p) => ({
                          ...p,
                          engine: { ...p.engine, oddball: { ...p.engine.oddball, ballSpawnCount: Number(e.target.value) } },
                        }))
                      }
                      className="w-full bg-[#090e17] border border-[#223452] rounded-lg px-2.5 py-1.5 font-mono text-white"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-400 block">Speed With Ball</span>
                    <select
                      value={project.engine.oddball.speedWithBall}
                      onChange={(e) =>
                        onChange((p) => ({
                          ...p,
                          engine: {
                            ...p.engine,
                            oddball: {
                              ...p.engine.oddball,
                              speedWithBall: e.target.value as GametypeProject["engine"]["oddball"]["speedWithBall"],
                            },
                          },
                        }))
                      }
                      className="w-full bg-[#090e17] border border-[#223452] rounded-lg px-2.5 py-1.5 text-white"
                    >
                      <option value="slow">Slow</option>
                      <option value="normal">Normal</option>
                      <option value="fast">Fast</option>
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-400 block">Trait With Ball</span>
                    <select
                      value={project.engine.oddball.traitWithBall}
                      onChange={(e) =>
                        onChange((p) => ({
                          ...p,
                          engine: {
                            ...p.engine,
                            oddball: {
                              ...p.engine.oddball,
                              traitWithBall: e.target.value as GametypeProject["engine"]["oddball"]["traitWithBall"],
                            },
                          },
                        }))
                      }
                      className="w-full bg-[#090e17] border border-[#223452] rounded-lg px-2.5 py-1.5 text-white"
                    >
                      <option value="none">None</option>
                      <option value="invisible">Invisible</option>
                      <option value="extra_damage">Extra Damage</option>
                      <option value="damage_resistant">Damage Resistant</option>
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-400 block">Trait Without Ball</span>
                    <select
                      value={project.engine.oddball.traitWithoutBall}
                      onChange={(e) =>
                        onChange((p) => ({
                          ...p,
                          engine: {
                            ...p.engine,
                            oddball: {
                              ...p.engine.oddball,
                              traitWithoutBall: e.target.value as GametypeProject["engine"]["oddball"]["traitWithoutBall"],
                            },
                          },
                        }))
                      }
                      className="w-full bg-[#090e17] border border-[#223452] rounded-lg px-2.5 py-1.5 text-white"
                    >
                      <option value="none">None</option>
                      <option value="invisible">Invisible</option>
                      <option value="extra_damage">Extra Damage</option>
                      <option value="damage_resistant">Damage Resistant</option>
                    </select>
                  </label>
                </div>
                <div className="flex flex-wrap gap-3">
                  {[
                    { label: "Random Ball Start", key: "randomStart" as const },
                    { label: "Ball Spawn Delay", key: "ballSpawnDelay" as const },
                  ].map((opt) => (
                    <label key={opt.key} className="flex items-center gap-2 bg-[#090e17] border border-[#223452] rounded-lg px-3 py-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={project.engine.oddball[opt.key]}
                        onChange={(e) =>
                          onChange((p) => ({
                            ...p,
                            engine: { ...p.engine, oddball: { ...p.engine.oddball, [opt.key]: e.target.checked } },
                          }))
                        }
                        className="accent-[#2896FF]"
                      />
                      <span>{opt.label}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            {engineKey === "ctf" && (
              <div className="space-y-3 text-xs">
                <div className="flex flex-wrap gap-3">
                  {[
                    { label: "Assault (1-Flag)", key: "assault" as const },
                    { label: "Reset on Capture", key: "resetOnCapture" as const },
                    { label: "Flag Must Reset", key: "flagMustReset" as const },
                    { label: "Flag At Home To Score", key: "flagAtHomeToScore" as const },
                    { label: "Kills Score (OpenCE)", key: "killsScore" as const },
                  ].map((opt) => (
                    <label key={opt.key} className="flex items-center gap-2 bg-[#090e17] border border-[#223452] rounded-lg px-3 py-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={project.engine.ctf[opt.key]}
                        onChange={(e) =>
                          onChange((p) => ({
                            ...p,
                            engine: { ...p.engine, ctf: { ...p.engine.ctf, [opt.key]: e.target.checked } },
                          }))
                        }
                        className="accent-[#2896FF]"
                      />
                      <span>{opt.label}</span>
                    </label>
                  ))}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="space-y-1">
                    <span className="text-slate-400 block">Single Flag Turn Timer (0–600s)</span>
                    <input
                      type="number"
                      min={0}
                      max={600}
                      value={project.engine.ctf.singleFlagTime}
                      onChange={(e) =>
                        onChange((p) => ({
                          ...p,
                          engine: { ...p.engine, ctf: { ...p.engine.ctf, singleFlagTime: Number(e.target.value) } },
                        }))
                      }
                      className="w-full bg-[#090e17] border border-[#223452] rounded-lg px-2.5 py-1.5 font-mono text-white"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-400 block">Points Per Capture (5–100)</span>
                    <input
                      type="number"
                      min={5}
                      max={100}
                      value={project.engine.ctf.pointsPerCapture}
                      onChange={(e) =>
                        onChange((p) => ({
                          ...p,
                          engine: { ...p.engine, ctf: { ...p.engine.ctf, pointsPerCapture: Number(e.target.value) } },
                        }))
                      }
                      className="w-full bg-[#090e17] border border-[#223452] rounded-lg px-2.5 py-1.5 font-mono text-white"
                    />
                  </label>
                </div>
              </div>
            )}

            {engineKey === "race" && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <label className="space-y-1">
                  <span className="text-slate-400 block">Race Type</span>
                  <select
                    value={project.engine.race.raceType}
                    onChange={(e) =>
                      onChange((p) => ({
                        ...p,
                        engine: {
                          ...p.engine,
                          race: { ...p.engine.race, raceType: e.target.value as GametypeProject["engine"]["race"]["raceType"] },
                        },
                      }))
                    }
                    className="w-full bg-[#090e17] border border-[#223452] rounded-lg px-2.5 py-1.5 text-white"
                  >
                    <option value="normal">Normal</option>
                    <option value="any_order">Any Order</option>
                    <option value="rally">Rally</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-slate-400 block">Team Scoring</span>
                  <select
                    value={project.engine.race.teamScoring}
                    onChange={(e) =>
                      onChange((p) => ({
                        ...p,
                        engine: {
                          ...p.engine,
                          race: {
                            ...p.engine.race,
                            teamScoring: e.target.value as GametypeProject["engine"]["race"]["teamScoring"],
                          },
                        },
                      }))
                    }
                    className="w-full bg-[#090e17] border border-[#223452] rounded-lg px-2.5 py-1.5 text-white"
                  >
                    <option value="minimum">Minimum</option>
                    <option value="maximum">Maximum</option>
                    <option value="sum">Sum</option>
                  </select>
                </label>
              </div>
            )}
          </div>

          {/* Ammo, Clip & Cheat Mutators ([cheats]) */}
          <div className="haloce-scanline-box rounded-xl p-4 space-y-3">
            <h3 className="text-sm font-bold text-white border-b border-[#2299ff]/40 pb-2 uppercase tracking-wider">
              Ammo, Clip &amp; Match Mutators ([cheats])
            </h3>
            {project.script.mode === "custom" && (
              <p className="text-[11px] text-amber-300 bg-amber-950/40 border border-amber-500/30 rounded-lg px-2.5 py-1.5">
                Note: Global cheat sliders below compile automatically in <strong>Hybrid</strong> or <strong>Visual</strong> mode (or add <code className="text-sky-300">studio.set_cheat(...)</code> in Custom Lua).
              </p>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <label className="space-y-1">
                <span className="text-slate-400 block">Starting Clip Rounds (-1 = weapon default)</span>
                <input
                  type="number"
                  min={-1}
                  max={999}
                  value={project.cheats.startingClip}
                  onChange={(e) => setCheats({ startingClip: Number(e.target.value) })}
                  className="w-full bg-[#090e17] border border-[#223452] rounded-lg px-2.5 py-1.5 font-mono text-white"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-400 block">Starting Reserve Ammo (-1 = weapon default)</span>
                <input
                  type="number"
                  min={-1}
                  max={999}
                  value={project.cheats.startingReserve}
                  onChange={(e) => setCheats({ startingReserve: Number(e.target.value) })}
                  className="w-full bg-[#090e17] border border-[#223452] rounded-lg px-2.5 py-1.5 font-mono text-white"
                />
              </label>
            </div>
            <div className="flex flex-wrap gap-2.5 text-xs">
              {[
                { label: "Infinite Reserve Ammo", key: "infiniteAmmo" as const },
                { label: "Bottomless Clip (No Reload / Heat)", key: "bottomlessClip" as const },
                { label: "No Fall Damage", key: "noFallDamage" as const },
                { label: "Reflexive Friendly Fire", key: "reflexiveDamage" as const },
                { label: "SWAT Headshot Instakill", key: "headshotInstakill" as const },
              ].map((t) => (
                <label
                  key={t.key}
                  className="flex items-center gap-2 bg-[#090e17] border border-[#223452] rounded-lg px-3 py-1.5 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={project.cheats[t.key]}
                    onChange={(e) => setCheats({ [t.key]: e.target.checked })}
                    className="accent-[#2896FF]"
                  />
                  <span>{t.label}</span>
                </label>
              ))}
            </div>
          </div>

          {/* Lua 5.4 Studio Engine Notice */}
          <div className="haloce-card rounded-xl p-4 space-y-2 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#2299ff]/40">
              <h3 className="text-sm font-bold text-white uppercase tracking-wider">
                Lua 5.4 Scripted Game Modes &amp; Hybrid Stack Architecture
              </h3>
              <span className="px-2 py-0.5 rounded bg-sky-950/60 border border-sky-500/40 text-sky-300 font-mono">
                [studio] + [script]
              </span>
            </div>
            <p className="text-slate-300 leading-relaxed">
              With <strong>Hybrid Stack</strong> enabled, Mode Knobs, Cheat Mutators, Keybind Abilities, Forge Props, and all 24 Mutator Bricks stack directly onto any preset — alongside Visual Roles, Shop, Smart Zones, Triggers, and all <strong className="text-white">{STARTER_PRESETS.length} Starter Presets</strong>.
            </p>
          </div>
    </div>
  );
};
