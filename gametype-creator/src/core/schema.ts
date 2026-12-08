export type GametypeTarget = "mp";

export type BaseGametype =
  | "slayer"
  | "team_slayer"
  | "ctf"
  | "oddball"
  | "team_oddball"
  | "king"
  | "team_king"
  | "race"
  | "team_race"
  | "swat"
  | "infection"
  | "gun_game";

export type EngineKey = "slayer" | "ctf" | "oddball" | "king" | "race";

export type FriendlyFireMode = "on" | "off" | "shields_only" | "explosives_only";
export type RadarPlayersMode = "all" | "friends" | "none";
export type LoadoutMode = "category" | "custom";
export type TeamVehiclesMode = "gametype" | "pc" | "custom";

export type RoleAssignmentMode = "single" | "selectable_chat" | "script_auto";

export type PresetCategory = "Massive 128" | "Party" | "Movement" | "Tactical" | "PvE / Bots" | "Classic";

export type LobbyScale = "2-16" | "16-32" | "32-128";

export interface GametypeMeta {
  id: string;
  name: string; // max 11 characters for Halo CE lobby/server browser
  author: string;
  version: string;
  description: string;
  tags: string[];
  category?: PresetCategory;
  playerCount?: string;
  lobbyScale?: LobbyScale;
}

export interface PresetParamSpec {
  key: string;
  label: string;
  type: "number" | "boolean" | "string" | "select";
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  hint?: string;
  options?: { value: string; label: string }[];
}

export type InputEdgeKey =
  | "flashlight"
  | "action"
  | "crouch"
  | "zoom"
  | "reload"
  | "jump"
  | "melee"
  | "grenade"
  | "fire";

export type AbilityEffectType =
  | "grapple_hook"
  | "blink_teleport"
  | "nitro_dash"
  | "ground_slam_aoe"
  | "drop_forge_cover"
  | "drop_decoy_prop"
  | "heal_shield_pulse"
  | "cloak_burst"
  | "toggle_third_person"
  | "prop_copy_aim"
  | "prop_lock_toggle"
  | "swap_aim_target"
  | "portal_drop_a"
  | "portal_drop_b"
  | "active_reload_window";

export interface AbilityBinding {
  id: string;
  name: string;
  enabled: boolean;
  key: InputEdgeKey;
  effect: AbilityEffectType;
  cooldown: number;
  cashCost: number;
  power: number;
  radius: number;
  hudText: string;
}

export interface UniversalSettings {
  teams: boolean;
  scoreToWin: number;
  lives: number;
  respawnTime: number;
  respawnTimeGrowth: number;
  suicidePenalty: number;
  health: number; // 50..400 percent
  weaponSet: string;
  vehicleSet: string;
  radar: boolean;
  friendIndicators: boolean;
  infiniteGrenades: boolean;
  noShields: boolean;
  alwaysInvisible: boolean;
  vehicleRiding: boolean;
  oddManOut: boolean;
  genericEquipment: boolean;
}

export interface VariantOptionsSettings {
  timeLimit: number; // minutes, 0 = none
  friendlyFire: FriendlyFireMode;
  friendlyFirePenalty: number;
  vehicleRespawnTime: number;
  autoTeamBalance: boolean;
  radarPlayers: RadarPlayersMode;
  loadout: LoadoutMode;
  primaryWeapon: string;
  secondaryWeapon: string;
  noMapWeapons: boolean;
  hardcore: boolean;
  forceTeamSpawns: boolean;
  teamVehicles: TeamVehiclesMode;
}

export interface CheatOptionsSettings {
  startingClip: number; // -1 = weapon default
  startingReserve: number; // -1 = weapon default
  infiniteAmmo: boolean;
  bottomlessClip: boolean;
  noFallDamage: boolean;
  reflexiveDamage: boolean;
  headshotInstakill: boolean;
}

export interface EngineSpecificSettings {
  slayer: {
    noDeathBonus: boolean;
    noKillPenalty: boolean;
    killInOrder: boolean;
  };
  ctf: {
    assault: boolean;
    resetOnCapture: boolean;
    flagMustReset: boolean;
    flagAtHomeToScore: boolean;
    singleFlagTime: number;
    killsScore: boolean;
    pointsPerCapture: number;
  };
  king: {
    movingHill: boolean;
    multiHill: number; // 1..5
  };
  oddball: {
    randomStart: boolean;
    ballSpawnDelay: boolean;
    speedWithBall: "slow" | "normal" | "fast";
    traitWithBall: "none" | "invisible" | "extra_damage" | "damage_resistant";
    traitWithoutBall: "none" | "invisible" | "extra_damage" | "damage_resistant";
    ballSpawnCount: number; // 1..16
  };
  race: {
    raceType: "normal" | "any_order" | "rally";
    teamScoring: "minimum" | "maximum" | "sum";
  };
}

export interface RoleDefinition {
  id: string;
  label: string;
  chatCommand: string; // e.g., "!class heavy"
  isDefault: boolean;
  speed: number; // 0.5..2.0
  maxShields: number; // 0.0..4.0 (0 = no shields)
  health: number; // 0.25..4.0
  activeCamo: number; // 0.0..1.0
  damageMult: number; // 0.25..4.0
  meleeMult: number; // 0.5..5.0
  primaryWeapon: string;
  secondaryWeapon: string;
  fragGrenades: number; // 0..8
  plasmaGrenades: number; // 0..8
  startingClip: number; // -1 = inherit [cheats]
  startingReserve: number; // -1 = inherit [cheats]
  headshotInstakill: boolean;
  targetNavpoint: boolean;
  allowVehicles: boolean;
  allowPickups: boolean;
  armorColor: string;
}

export type ShopItemKind = "weapon" | "grenade" | "overshield" | "camo" | "health" | "ammo";

export interface ShopItemDefinition {
  id: string;
  cmd: string;
  label: string;
  cost: number;
  kind: ShopItemKind;
  item: string;
  amount: number;
  buyZoneOnly: boolean;
}

export interface MapRemapRule {
  id: string;
  category: "weapon" | "vehicle" | "equipment";
  fromTag: string;
  toTag: string; // "none" deletes/blocks placement
}

export type ZoneShape = "sphere" | "cylinder";
export type ZoneAnchor =
  | "coords"
  | "red_base"
  | "blue_base"
  | "hill_1"
  | "hill_2"
  | "hill_3"
  | "map_center"
  | "oddball_spawn"
  | "race_1"
  | "race_2"
  | "race_3"
  | "teleporter_a"
  | "teleporter_b";
export type ZoneEffect =
  | "heal"
  | "damage"
  | "impulse"
  | "buy_zone"
  | "set_role"
  | "bomb_site"
  | "teleport"
  | "launch_pad"
  | "ammo_refill"
  | "safe_zone"
  | "extract_win";

export interface ZoneDefinition {
  id: string;
  name: string;
  map: string; // "*" for all maps or specific map slug like "bloodgulch"
  anchor: ZoneAnchor;
  shape: ZoneShape;
  x: number;
  y: number;
  z: number;
  radius: number;
  effect: ZoneEffect;
  magnitude: number;
  roleId: string;
  targetAnchor: string;
}

export interface ForgePropPlacement {
  id: string;
  label: string;
  tag: string; // scenery path or friendly name (e.g. "scenery\\rocks\\rock_medium" or "crate")
  anchor: ZoneAnchor;
  x: number;
  y: number;
  z: number;
  yaw: number; // degrees
  scale: number; // 0.25..4.0
}

export type TriggerEvent =
  | "on_match_start"
  | "on_round_start"
  | "on_round_end"
  | "on_player_join"
  | "on_player_spawn"
  | "on_player_kill"
  | "on_player_death"
  | "on_kill_streak"
  | "on_weapon_fire"
  | "on_input_edge"
  | "on_damage_pre"
  | "on_lethal_damage"
  | "on_chat_command"
  | "on_zone_enter"
  | "on_zone_exit"
  | "on_tick";

export type TriggerActionType =
  | "set_role"
  | "add_ammo"
  | "add_cash"
  | "add_score"
  | "chat_notice"
  | "hud_text"
  | "screen_flash"
  | "set_timer"
  | "set_scale"
  | "set_speed"
  | "set_gravity"
  | "set_camera"
  | "set_camo"
  | "add_vel"
  | "aoe_damage"
  | "spawn_prop"
  | "set_model"
  | "clear_model"
  | "freeze"
  | "storage_add"
  | "give_weapon"
  | "give_equipment"
  | "teleport_anchor"
  | "heal_player"
  | "play_sound"
  | "end_round";

export type TriggerConditionField =
  | "streak"
  | "cash"
  | "team"
  | "health"
  | "shields"
  | "is_melee"
  | "is_headshot"
  | "is_bot"
  | "player_role"
  | "killer_role"
  | "victim_role"
  | "zone"
  | "key"
  | "weapon";

export type TriggerConditionOp = "eq" | "neq" | "gte" | "lte" | "contains";

export interface TriggerConditionChip {
  id: string;
  field: TriggerConditionField;
  op: TriggerConditionOp;
  value: string;
}

export interface TriggerRule {
  id: string;
  name: string;
  enabled: boolean;
  event: TriggerEvent;
  condition: string;
  conditions?: TriggerConditionChip[];
  action: TriggerActionType;
  arg1: string;
  arg2: string;
  intArg: number;
}

export interface MutatorBrickConfig {
  id: string;
  enabled: boolean;
  params: Record<string, number | boolean | string>;
}

export interface ScriptSettings {
  mode: "generated" | "hybrid" | "custom";
  customLua: string;
  sappCompat: boolean;
  scriptFile: string;
}

export interface GametypeProject {
  meta: GametypeMeta;
  target: GametypeTarget;
  base: BaseGametype;
  universal: UniversalSettings;
  options: VariantOptionsSettings;
  cheats: CheatOptionsSettings;
  engine: EngineSpecificSettings;
  roleAssignment: RoleAssignmentMode;
  juggernautRole: string;
  roles: RoleDefinition[];
  shop: ShopItemDefinition[];
  remaps: MapRemapRule[];
  zones: ZoneDefinition[];
  forgeProps: ForgePropPlacement[];
  triggers: TriggerRule[];
  mutators: MutatorBrickConfig[];
  abilities: AbilityBinding[];
  presetParamSpecs: PresetParamSpec[];
  presetParams: Record<string, number | boolean | string>;
  script: ScriptSettings;
}

export interface MapSpawnPoint {
  x: number;
  y: number;
  z: number;
  teamIndex: number;
}

export interface MapNetgameFlag {
  x: number;
  y: number;
  z: number;
  flagType: number;
  teamIndex: number;
  label: string;
}

export interface MapSceneryTag {
  tagPath: string;
  boundingRadius: number;
  hasModel: boolean;
  hasCollision: boolean;
}

export interface InspectedMapTags {
  mapName: string;
  version: number;
  engineLabel: string;
  weapons: string[];
  vehicles: string[];
  equipment: string[];
  bipeds: string[];
  actors: string[];
  scenery: MapSceneryTag[];
  spawns: MapSpawnPoint[];
  flags: MapNetgameFlag[];
}

export interface LintDiagnostic {
  severity: "ok" | "warning" | "error";
  code: string;
  message: string;
  section: string;
}
