/*
STUDIO_LUA.H

Sandboxed Lua 5.4 scripting engine & SAPP high-level compatibility bridge for
OpenCE Studio gametypes (port/linux/game).
*/

#ifndef HALO_STUDIO_LUA_H
#define HALO_STUDIO_LUA_H

struct studio_gametype_def;

/* Start or restart sandboxed Lua VM for def (returns FALSE if no Lua script). */
boolean studio_lua_start(struct studio_gametype_def const *def);
void studio_lua_stop(void);
boolean studio_lua_is_active(void);

/* Match & tick lifecycle hooks (host / local only). */
void studio_lua_on_match_start(void);
void studio_lua_on_match_end(void);
void studio_lua_on_tick(long match_tick);

/* Player & gameplay event hooks. */
void studio_lua_on_player_join(long player_index);
void studio_lua_on_player_leave(short slot);
boolean studio_lua_on_player_pre_spawn(long player_index);
void studio_lua_on_player_spawn(long player_index);
void studio_lua_on_player_death(long victim_player_index, long killer_player_index, boolean is_melee);
void studio_lua_on_input_edge(long player_index, char const *key_name);
boolean studio_lua_on_chat(long player_index, char const *text, short channel);
boolean studio_lua_on_damage_pre(long attacker_player_index, long victim_player_index,
	real *multiplier_io, boolean *bypass_shields_io, boolean is_headshot);
boolean studio_lua_on_lethal_damage(long attacker_player_index, long victim_player_index);
void studio_lua_on_weapon_fire(long player_index, long weapon_def_index);
boolean studio_lua_on_vehicle_enter(long player_index, long vehicle_object_index, short seat_index);
void studio_lua_on_vehicle_exit(long player_index, long vehicle_object_index, short seat_index);
void studio_lua_on_weapon_pickup(long player_index, long weapon_object_index, short slot_index);
void studio_lua_on_weapon_drop(long player_index, long weapon_object_index);
void studio_lua_on_weapon_reload(long player_index, long weapon_object_index, short magazine_index);
void studio_lua_on_grenade_throw(long player_index, short grenade_type);
void studio_lua_on_projectile_impact(long owner_player_index, long proj_def_index,
	real_point3d const *impact_point, long hit_object_index);
void studio_lua_on_flag_pickup(long player_index, long team_index);
void studio_lua_on_flag_score(long player_index, long team_index);
void studio_lua_on_flag_return(long player_index, long team_index);
void studio_lua_on_oddball_pickup(long player_index, long ball_object_index);
void studio_lua_on_oddball_drop(long player_index, long ball_object_index);
void studio_lua_on_hill_enter(long player_index);
void studio_lua_on_hill_exit(long player_index);
void studio_lua_on_race_lap(long player_index, short lap_count);
void studio_lua_on_team_change(long player_index, long old_team, long new_team);

/* Tag & round helpers implemented in studio_gametype.c for studio_lua.c. */
long studio_host_player_by_slot(short slot);
short studio_host_slot_from_player(long player_index);
void studio_host_set_cheat(char const *name, int value);
void studio_host_add_remap(char const *category, char const *from_tag, char const *to_tag);
void studio_host_set_player_trait(short slot, real damage_mult, real melee_mult,
	int headshot_instakill, int allow_vehicles, int allow_pickups, int nav_target, int frozen);
void studio_host_get_player_trait(short slot, real *damage_mult, real *melee_mult,
	int *headshot_instakill, int *allow_vehicles, int *allow_pickups, int *nav_target, int *frozen);
void studio_host_set_player_speed(short slot, real speed_mult);
long studio_host_resolve_tag(char const *group_name, char const *query);
void studio_host_resolve_anchor(char const *anchor_name, real_point3d *out_pos);
boolean studio_host_give_weapon(long player_index, char const *tag_name, short slot_pref, short clip, short reserve);
void studio_host_end_round(long winning_team, char const *reason);
void studio_host_swap_teams(void);
void studio_host_set_team(long player_index, long new_team);

#endif
