import type { BaseGametype, EngineKey, ZoneAnchor } from "./schema";

export interface TagOption {
  id: string;
  label: string;
}

export const STOCK_WEAPONS: TagOption[] = [
  { id: "none", label: "None" },
  { id: "random", label: "Random Weapon (Fiesta)" },
  { id: "pistol", label: "M6D Pistol" },
  { id: "assault_rifle", label: "MA5B Assault Rifle" },
  { id: "shotgun", label: "M90 Shotgun" },
  { id: "sniper_rifle", label: "S2 AM Sniper Rifle" },
  { id: "rocket_launcher", label: "M19 Rocket Launcher" },
  { id: "plasma_pistol", label: "Plasma Pistol" },
  { id: "plasma_rifle", label: "Plasma Rifle" },
  { id: "needler", label: "Needler" },
  { id: "flamethrower", label: "Flamethrower (PC/CE)" },
  { id: "fuel_rod", label: "Fuel Rod Gun (PC/CE)" },
  { id: "oddball_skull", label: "Oddball Skull" },
];

export const STOCK_VEHICLES: TagOption[] = [
  { id: "warthog", label: "M12 Warthog" },
  { id: "rocket_warthog", label: "Rocket Warthog (PC/CE)" },
  { id: "ghost", label: "Ghost" },
  { id: "scorpion", label: "Scorpion Tank" },
  { id: "banshee", label: "Banshee" },
  { id: "gun_turret", label: "Shade Turret" },
  { id: "none", label: "Remove / Disable" },
];

export const STOCK_EQUIPMENT: TagOption[] = [
  { id: "overshield", label: "Overshield" },
  { id: "active_camouflage", label: "Active Camouflage" },
  { id: "health_pack", label: "Health Pack" },
  { id: "frag_grenade", label: "Frag Grenade" },
  { id: "plasma_grenade", label: "Plasma Grenade" },
  { id: "none", label: "Remove / Disable" },
];

export const OPTIONS_LOADOUT_WEAPONS: TagOption[] = [
  { id: "none", label: "None" },
  { id: "random", label: "Random Weapon" },
  { id: "assault_rifle", label: "MA5B Assault Rifle" },
  { id: "pistol", label: "M6D Pistol" },
  { id: "shotgun", label: "M90 Shotgun" },
  { id: "sniper_rifle", label: "S2 AM Sniper Rifle" },
  { id: "rocket_launcher", label: "M19 Rocket Launcher" },
  { id: "plasma_pistol", label: "Plasma Pistol" },
  { id: "plasma_rifle", label: "Plasma Rifle" },
  { id: "needler", label: "Needler" },
];

export const WEAPON_SETS: string[] = [
  "normal",
  "pistols",
  "rifles",
  "plasma",
  "sniper",
  "no_sniping",
  "rocket_launchers",
  "shotguns",
  "short_range",
  "human",
  "no_grenades",
  "covenant",
  "classic",
  "heavy",
];

export const VEHICLE_SETS: string[] = [
  "default",
  "none",
  "warthog",
  "ghost",
  "scorpion",
];

export const STOCK_MP_MAPS: { id: string; label: string }[] = [
  { id: "*", label: "All Maps (*)" },
  { id: "bloodgulch", label: "Blood Gulch" },
  { id: "sidewinder", label: "Sidewinder" },
  { id: "hangemhigh", label: "Hang 'Em High" },
  { id: "battlecreek", label: "Battle Creek" },
  { id: "chillout", label: "Chill Out" },
  { id: "damnation", label: "Damnation" },
  { id: "derelict", label: "Derelict" },
  { id: "prisoner", label: "Prisoner" },
  { id: "ratrace", label: "Rat Race" },
  { id: "wizard", label: "Wizard" },
  { id: "boardingaction", label: "Boarding Action" },
  { id: "longest", label: "Longest" },
  { id: "carousel", label: "Derelict (Carousel)" },
  { id: "timberland", label: "Timberland (PC/CE)" },
  { id: "icefields", label: "Ice Fields (PC/CE)" },
  { id: "infinity", label: "Infinity (PC/CE)" },
  { id: "deathisland", label: "Death Island (PC/CE)" },
  { id: "danger_canyon", label: "Danger Canyon (PC/CE)" },
  { id: "gephyrophobia", label: "Gephyrophobia (PC/CE)" },
];

export const ZONE_ANCHOR_OPTIONS: { id: ZoneAnchor; label: string; hint: string }[] = [
  { id: "red_base", label: "Smart Anchor: Red Base / Spawn", hint: "Resolves to Red CTF flag or Red team spawns at runtime on any MP map" },
  { id: "blue_base", label: "Smart Anchor: Blue Base / Spawn", hint: "Resolves to Blue CTF flag or Blue team spawns at runtime on any MP map" },
  { id: "hill_1", label: "Smart Anchor: Hill #1", hint: "Resolves to first KOTH hill marker on any MP map" },
  { id: "hill_2", label: "Smart Anchor: Hill #2", hint: "Resolves to second KOTH hill marker" },
  { id: "hill_3", label: "Smart Anchor: Hill #3", hint: "Resolves to third KOTH hill marker" },
  { id: "map_center", label: "Smart Anchor: Map Center", hint: "Centroid of all scenario player spawns" },
  { id: "oddball_spawn", label: "Smart Anchor: Oddball Spawn", hint: "First Oddball spawn marker on map" },
  { id: "race_1", label: "Smart Anchor: Race CP #1", hint: "First Race checkpoint marker" },
  { id: "race_2", label: "Smart Anchor: Race CP #2", hint: "Second Race checkpoint marker" },
  { id: "race_3", label: "Smart Anchor: Race CP #3", hint: "Third Race checkpoint marker" },
  { id: "teleporter_a", label: "Smart Anchor: Teleporter Source", hint: "Scenario teleporter source marker" },
  { id: "teleporter_b", label: "Smart Anchor: Teleporter Target", hint: "Scenario teleporter destination marker" },
  { id: "coords", label: "Exact Map Coordinates (X, Y, Z)", hint: "Fixed world-space X/Y/Z — click on the 2D .map Radar below to place" },
];

export const SOUND_PRESETS: TagOption[] = [
  { id: "teleporter", label: "Teleporter Activate" },
  { id: "charge", label: "Plasma Charge" },
  { id: "beep", label: "Frag / Bomb Beep" },
  { id: "shield", label: "Shield Depleted" },
  { id: "reload", label: "Pistol Reload" },
];

export const EQUIPMENT_GRANT_OPTIONS: TagOption[] = [
  { id: "overshield", label: "Overshield Boost" },
  { id: "camo", label: "Active Camouflage" },
  { id: "health", label: "Full Health Restore" },
  { id: "frag", label: "Frag Grenade (+intArg)" },
  { id: "plasma", label: "Plasma Grenade (+intArg)" },
];

export function baseToEngine(base: BaseGametype): EngineKey {
  switch (base) {
    case "ctf":
      return "ctf";
    case "oddball":
    case "team_oddball":
      return "oddball";
    case "king":
    case "team_king":
      return "king";
    case "race":
    case "team_race":
      return "race";
    default:
      return "slayer";
  }
}
