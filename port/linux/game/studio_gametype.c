/*
STUDIO_GAMETYPE.C

Lean pure-C game-layer bridge for OpenCE Lua 5.4 Studio Gametypes.
All custom gameplay rules, mutators, Prop Hunt logic, economies, ladders,
zones, and triggers execute inside the sandboxed Lua VM (studio_lua.c) and
sync presentation/entities over Msg 108/109 (network_studio_fx.c).
*/

#include "cseries.h"
#include "cache/cache_files.h"
#include "game/game.h"
#include "game/game_engine.h"
#include "game/game_engine_playlist.h"
#include "game/game_engine_slayer.h"
#include "game/game_globals.h"
#include "game/players.h"
#include "items/equipment_definitions.h"
#include "items/weapons.h"
#include "items/weapon_definitions.h"
#include "math/real_math.h"
#include "memory/data.h"
#include "networking/network_game_globals.h"
#include "networking/network_game_manager.h"
#include "networking/network_server_manager.h"
#include "objects/damage.h"
#include "objects/objects.h"
#include "objects/object_definitions.h"
#include "physics/physics.h"
#include "scenario/scenario.h"
#include "scenario/scenario_definitions.h"
#include "sound/sound_definitions.h"
#include "tag_files/tag_files.h"
#include "tag_files/tag_groups.h"
#include "text/unicode.h"
#include "units/units.h"
#include "units/vehicle_definitions.h"
#include "game_modes.h"
#include "network_chat.h"
#include "network_distributed.h"
#include "network_studio_fx.h"
#include "server_gametypes.h"
#include "studio_gametype.h"
#include "studio_lua.h"

#include "../src/port_config.h"
#include "../src/studio_runtime.h"

#include <ctype.h>
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

void platform_log(char const *format, ...);
long list_index_to_weapon_definition_index(long weapon_list_index);
void game_engine_slayer_swap_team_scores(void);

enum
{
	STUDIO_MAX_REMAPS = 32,
	STUDIO_WEAPON_LIST_FLAMETHROWER = 1,
	STUDIO_WEAPON_LIST_GRAVITY_RIFLE = 2,
	STUDIO_WEAPON_LIST_BALL = 10,
	STUDIO_WEAPON_LIST_FLAG = 11
};

struct studio_runtime_remap
{
	char category[16];
	char from_tag[64];
	char to_tag[64];
};

struct studio_player_traits
{
	real damage_mult;
	real melee_mult;
	int headshot_instakill; /* -1 inherit, 0 off, 1 on */
	int allow_vehicles;
	int allow_pickups;
	int nav_target;
	int frozen; /* 0 = off, 1 = frozen (killable), 2 = frozen + invincible */
	real speed_mult; /* < 0.0f = inherit base engine */
	boolean joined;
	unsigned long prev_control_flags;
	short prev_zoom_level;
	long prev_weapon_index;
	short prev_rounds_loaded;
	real prev_heat;
	real prev_age;
	boolean has_prev_weapon;
	long last_melee_tick;
	long prev_team;
	boolean has_prev_team;
	boolean in_hill;
};

static struct
{
	boolean active;
	boolean global_only;
	short active_slot;
	long reentrancy;
	boolean equipping;
	boolean round_resetting;
	long match_tick;
	real default_gravity;
	struct game_engine base_engine;
	struct game_engine engine;
	char active_slug[64];

	/* Cheats & global mutators configurable from Lua */
	int starting_clip;
	int starting_reserve;
	boolean infinite_ammo;
	boolean bottomless_clip;
	boolean no_fall_damage;
	boolean reflexive_damage;
	boolean global_headshot_instakill;

	struct studio_runtime_remap remaps[STUDIO_MAX_REMAPS];
	int remap_count;
	struct studio_player_traits players[HALO_PORT_MAXIMUM_NETWORK_PLAYERS];
} studio;

static boolean studio_str_eq_ci(char const *a, char const *b)
{
	if (!a || !b)
		return FALSE;
	while (*a && *b)
	{
		if (tolower((unsigned char)*a) != tolower((unsigned char)*b))
			return FALSE;
		a++;
		b++;
	}
	return *a == '\0' && *b == '\0';
}

static boolean studio_str_contains_ci(char const *hay, char const *needle)
{
	size_t nlen;
	char const *p;

	if (!hay || !needle || !needle[0])
		return FALSE;
	nlen = strlen(needle);
	for (p = hay; *p; p++)
	{
		size_t i;
		for (i = 0; i < nlen && p[i]; i++)
		{
			if (tolower((unsigned char)p[i]) != tolower((unsigned char)needle[i]))
				break;
		}
		if (i == nlen)
			return TRUE;
	}
	return FALSE;
}

static long studio_search_loaded_tag(long group_tag, char const *query)
{
	struct tag_iterator it;
	long idx;
	long exact;

	if (!query || !query[0])
		return NONE;
	exact = tag_loaded(group_tag, query);
	if (exact != NONE)
		return exact;

	tag_iterator_new(&it, group_tag);
	while ((idx = tag_iterator_next(&it)) != NONE)
	{
		char const *name = tag_get_name(idx);
		if (name && studio_str_contains_ci(name, query))
			return idx;
	}
	return NONE;
}

static long studio_random_weapon_definition(void)
{
	static byte const candidates[] = {
		_loadout_weapon_assault_rifle,
		_loadout_weapon_pistol,
		_loadout_weapon_shotgun,
		_loadout_weapon_sniper_rifle,
		_loadout_weapon_rocket_launcher,
		_loadout_weapon_plasma_pistol,
		_loadout_weapon_plasma_rifle,
		_loadout_weapon_needler
	};
	long pool[10];
	short count = 0;
	short i;
	long extra;

	for (i = 0; i < (short)NUMBEROF(candidates); i++)
	{
		long d = game_engine_loadout_weapon_definition(candidates[i]);
		if (d != NONE)
			pool[count++] = d;
	}
	extra = list_index_to_weapon_definition_index(STUDIO_WEAPON_LIST_FLAMETHROWER);
	if (extra != NONE && count < 10)
		pool[count++] = extra;
	extra = tag_loaded(WEAPON_DEFINITION_TAG, "weapons\\plasma_cannon\\plasma_cannon");
	if (extra != NONE && count < 10)
		pool[count++] = extra;
	return count > 0 ? pool[rand() % count] : NONE;
}

long studio_host_player_by_slot(short slot)
{
	struct player_datum *p;

	if (!VALID_INDEX(slot, HALO_PORT_MAXIMUM_NETWORK_PLAYERS))
		return NONE;
	p = distributed_player(slot);
	if (!p || p->quit_out_of_game)
		return NONE;
	{
		struct data_iterator it;
		struct player_datum *cur;

		data_iterator_new(&it, player_data);
		while ((cur = (struct player_datum *)data_iterator_next(&it)) != NULL)
		{
			if ((short)DATUM_INDEX_TO_ABSOLUTE_INDEX(it.datum_index) == slot)
				return it.datum_index;
		}
	}
	return NONE;
}

short studio_host_slot_from_player(long player_index)
{
	long slot;

	if (player_index == NONE || !player_try_and_get(player_index))
		return NONE;
	slot = DATUM_INDEX_TO_ABSOLUTE_INDEX(player_index);
	return VALID_INDEX(slot, HALO_PORT_MAXIMUM_NETWORK_PLAYERS) ? (short)slot : NONE;
}

void studio_host_set_cheat(char const *name, int value)
{
	if (!name)
		return;
	if (studio_str_eq_ci(name, "starting_clip")) studio.starting_clip = value;
	else if (studio_str_eq_ci(name, "starting_reserve")) studio.starting_reserve = value;
	else if (studio_str_eq_ci(name, "infinite_ammo")) studio.infinite_ammo = value != 0;
	else if (studio_str_eq_ci(name, "bottomless_clip")) studio.bottomless_clip = value != 0;
	else if (studio_str_eq_ci(name, "no_fall_damage")) studio.no_fall_damage = value != 0;
	else if (studio_str_eq_ci(name, "reflexive_damage")) studio.reflexive_damage = value != 0;
	else if (studio_str_eq_ci(name, "headshot_instakill")) studio.global_headshot_instakill = value != 0;
}

void studio_host_add_remap(char const *category, char const *from_tag, char const *to_tag)
{
	struct studio_runtime_remap *rm;

	if (!category || !from_tag || !to_tag || studio.remap_count >= STUDIO_MAX_REMAPS)
		return;
	rm = &studio.remaps[studio.remap_count++];
	snprintf(rm->category, sizeof(rm->category), "%s", category);
	snprintf(rm->from_tag, sizeof(rm->from_tag), "%s", from_tag);
	snprintf(rm->to_tag, sizeof(rm->to_tag), "%s", to_tag);
}

void studio_host_set_player_trait(short slot, real damage_mult, real melee_mult,
	int headshot_instakill, int allow_vehicles, int allow_pickups, int nav_target, int frozen)
{
	if (!VALID_INDEX(slot, HALO_PORT_MAXIMUM_NETWORK_PLAYERS))
		return;
	studio.players[slot].damage_mult = damage_mult;
	studio.players[slot].melee_mult = melee_mult;
	studio.players[slot].headshot_instakill = headshot_instakill;
	studio.players[slot].allow_vehicles = allow_vehicles;
	studio.players[slot].allow_pickups = allow_pickups;
	studio.players[slot].nav_target = nav_target;
	studio.players[slot].frozen = frozen;
}

void studio_host_get_player_trait(short slot, real *damage_mult, real *melee_mult,
	int *headshot_instakill, int *allow_vehicles, int *allow_pickups, int *nav_target, int *frozen)
{
	if (!VALID_INDEX(slot, HALO_PORT_MAXIMUM_NETWORK_PLAYERS))
		return;
	if (damage_mult) *damage_mult = studio.players[slot].damage_mult;
	if (melee_mult) *melee_mult = studio.players[slot].melee_mult;
	if (headshot_instakill) *headshot_instakill = studio.players[slot].headshot_instakill;
	if (allow_vehicles) *allow_vehicles = studio.players[slot].allow_vehicles;
	if (allow_pickups) *allow_pickups = studio.players[slot].allow_pickups;
	if (nav_target) *nav_target = studio.players[slot].nav_target;
	if (frozen) *frozen = studio.players[slot].frozen;
}

long studio_host_resolve_tag(char const *group_name, char const *query)
{
	if (!query || !query[0] || studio_str_eq_ci(query, "none"))
		return NONE;
	if (!group_name || studio_str_eq_ci(group_name, "weapon") || studio_str_eq_ci(group_name, "weap"))
	{
		if (studio_str_eq_ci(query, "random")) return studio_random_weapon_definition();
		if (studio_str_eq_ci(query, "pistol")) return game_engine_loadout_weapon_definition(_loadout_weapon_pistol);
		if (studio_str_eq_ci(query, "assault_rifle") || studio_str_eq_ci(query, "ar"))
			return game_engine_loadout_weapon_definition(_loadout_weapon_assault_rifle);
		if (studio_str_eq_ci(query, "shotgun")) return game_engine_loadout_weapon_definition(_loadout_weapon_shotgun);
		if (studio_str_eq_ci(query, "sniper_rifle") || studio_str_eq_ci(query, "sniper"))
			return game_engine_loadout_weapon_definition(_loadout_weapon_sniper_rifle);
		if (studio_str_eq_ci(query, "rocket_launcher") || studio_str_eq_ci(query, "rockets"))
			return game_engine_loadout_weapon_definition(_loadout_weapon_rocket_launcher);
		if (studio_str_eq_ci(query, "plasma_pistol")) return game_engine_loadout_weapon_definition(_loadout_weapon_plasma_pistol);
		if (studio_str_eq_ci(query, "plasma_rifle") || studio_str_eq_ci(query, "plasma"))
			return game_engine_loadout_weapon_definition(_loadout_weapon_plasma_rifle);
		if (studio_str_eq_ci(query, "needler")) return game_engine_loadout_weapon_definition(_loadout_weapon_needler);
		if (studio_str_eq_ci(query, "flamethrower")) return list_index_to_weapon_definition_index(STUDIO_WEAPON_LIST_FLAMETHROWER);
		if (studio_str_eq_ci(query, "gravity_rifle")) return list_index_to_weapon_definition_index(STUDIO_WEAPON_LIST_GRAVITY_RIFLE);
		if (studio_str_eq_ci(query, "ball") || studio_str_eq_ci(query, "skull") || studio_str_eq_ci(query, "oddball_skull"))
			return list_index_to_weapon_definition_index(STUDIO_WEAPON_LIST_BALL);
		if (studio_str_eq_ci(query, "flag")) return list_index_to_weapon_definition_index(STUDIO_WEAPON_LIST_FLAG);
		if (studio_str_eq_ci(query, "fuel_rod") || studio_str_eq_ci(query, "plasma_cannon"))
			return tag_loaded(WEAPON_DEFINITION_TAG, "weapons\\plasma_cannon\\plasma_cannon");
		return studio_search_loaded_tag(WEAPON_DEFINITION_TAG, query);
	}
	if (studio_str_eq_ci(group_name, "vehicle") || studio_str_eq_ci(group_name, "vehi"))
	{
		if (studio_str_eq_ci(query, "warthog")) return studio_search_loaded_tag(VEHICLE_DEFINITION_TAG, "warthog\\mp_warthog");
		if (studio_str_eq_ci(query, "rocket_warthog")) return studio_search_loaded_tag(VEHICLE_DEFINITION_TAG, "rwarthog");
		if (studio_str_eq_ci(query, "ghost")) return studio_search_loaded_tag(VEHICLE_DEFINITION_TAG, "ghost\\ghost");
		if (studio_str_eq_ci(query, "scorpion")) return studio_search_loaded_tag(VEHICLE_DEFINITION_TAG, "scorpion\\scorpion");
		if (studio_str_eq_ci(query, "banshee")) return studio_search_loaded_tag(VEHICLE_DEFINITION_TAG, "banshee\\banshee");
		if (studio_str_eq_ci(query, "gun_turret")) return studio_search_loaded_tag(VEHICLE_DEFINITION_TAG, "c gun turret");
		return studio_search_loaded_tag(VEHICLE_DEFINITION_TAG, query);
	}
	if (studio_str_eq_ci(group_name, "equipment") || studio_str_eq_ci(group_name, "eqip"))
	{
		if (studio_str_eq_ci(query, "overshield")) return tag_loaded(EQUIPMENT_DEFINITION_TAG, "powerups\\over shield\\over shield");
		if (studio_str_eq_ci(query, "active_camouflage") || studio_str_eq_ci(query, "camo"))
			return tag_loaded(EQUIPMENT_DEFINITION_TAG, "powerups\\active camouflage\\active camouflage");
		if (studio_str_eq_ci(query, "health_pack") || studio_str_eq_ci(query, "health"))
			return tag_loaded(EQUIPMENT_DEFINITION_TAG, "powerups\\health pack\\health pack");
		if (studio_str_eq_ci(query, "frag_grenade"))
			return tag_loaded(EQUIPMENT_DEFINITION_TAG, "weapons\\frag grenade\\frag grenade");
		if (studio_str_eq_ci(query, "plasma_grenade"))
			return tag_loaded(EQUIPMENT_DEFINITION_TAG, "weapons\\plasma grenade\\plasma grenade");
		return studio_search_loaded_tag(EQUIPMENT_DEFINITION_TAG, query);
	}
	if (studio_str_eq_ci(group_name, "sound") || studio_str_eq_ci(group_name, "snd!"))
	{
		if (studio_str_eq_ci(query, "beep") || studio_str_eq_ci(query, "frag"))
			return tag_loaded(SOUND_DEFINITION_TAG, "sound\\sfx\\weapons\\frag_grenade\\frag_bounce");
		if (studio_str_eq_ci(query, "teleporter"))
			return tag_loaded(SOUND_DEFINITION_TAG, "sound\\sfx\\impulse\\teleporter\\teleporter_activate");
		if (studio_str_eq_ci(query, "shield"))
			return tag_loaded(SOUND_DEFINITION_TAG, "sound\\sfx\\impulse\\shield\\shield_depleted");
		if (studio_str_eq_ci(query, "charge"))
			return tag_loaded(SOUND_DEFINITION_TAG, "sound\\sfx\\weapons\\plasma_pistol\\pp_charge");
		if (studio_str_eq_ci(query, "reload"))
			return tag_loaded(SOUND_DEFINITION_TAG, "sound\\sfx\\weapons\\pistol\\pistol_reload");
		return studio_search_loaded_tag(SOUND_DEFINITION_TAG, query);
	}
	if (studio_str_eq_ci(group_name, "scenery") || studio_str_eq_ci(group_name, "scen"))
	{
		long s = studio_search_loaded_tag(OBJECT_DEFINITION_TAG, query);
		if (s != NONE)
			return s;
	}
	if (!group_name || studio_str_eq_ci(group_name, "object"))
	{
		long idx = studio_host_resolve_tag("weapon", query);
		if (idx != NONE) return idx;
		idx = studio_host_resolve_tag("vehicle", query);
		if (idx != NONE) return idx;
		idx = studio_host_resolve_tag("equipment", query);
		if (idx != NONE) return idx;
	}
	return studio_search_loaded_tag(OBJECT_DEFINITION_TAG, query);
}

void studio_host_set_player_speed(short slot, real speed_mult)
{
	struct player_datum *player;

	if (!VALID_INDEX(slot, HALO_PORT_MAXIMUM_NETWORK_PLAYERS))
		return;
	studio.players[slot].speed_mult = speed_mult;
	if (speed_mult >= 0.0f && (player = distributed_player(slot)) != NULL && !player->quit_out_of_game)
		player->speed_multiplier = speed_mult;
}

void studio_host_resolve_anchor(char const *anchor, real_point3d *out)
{
	struct scenario *scnr = global_scenario_get();
	double sx = 0.0, sy = 0.0, sz = 0.0;
	long count = 0;
	long i;

	csmemset(out, 0, sizeof(*out));
	if (!scnr || !anchor)
		return;

	if (studio_str_eq_ci(anchor, "red_base") || studio_str_eq_ci(anchor, "blue_base"))
	{
		short want_team = studio_str_eq_ci(anchor, "red_base") ? 0 : 1;

		for (i = 0; i < scnr->netgame_flags.count; i++)
		{
			struct scenario_netgame_flag *flag = TAG_BLOCK_GET_ELEMENT(
				&scnr->netgame_flags, i, struct scenario_netgame_flag);
			if (flag->type == _netgame_flag_ctf_flag && flag->team_index == want_team)
			{
				*out = flag->position;
				return;
			}
		}
		for (i = 0; i < scnr->players.count; i++)
		{
			struct player_starting_location *sp = TAG_BLOCK_GET_ELEMENT(
				&scnr->players, i, struct player_starting_location);
			if (sp->team_index == want_team)
			{
				sx += sp->position.x;
				sy += sp->position.y;
				sz += sp->position.z;
				count++;
			}
		}
	}
	else if (studio_str_eq_ci(anchor, "hill_1") || studio_str_eq_ci(anchor, "hill_2") || studio_str_eq_ci(anchor, "hill_3"))
	{
		short want_hill = (short)(anchor[5] - '1');

		for (i = 0; i < scnr->netgame_flags.count; i++)
		{
			struct scenario_netgame_flag *flag = TAG_BLOCK_GET_ELEMENT(
				&scnr->netgame_flags, i, struct scenario_netgame_flag);
			if (flag->type == _netgame_flag_hill && flag->team_index == want_hill)
			{
				sx += flag->position.x;
				sy += flag->position.y;
				sz += flag->position.z;
				count++;
			}
		}
	}
	else if (studio_str_eq_ci(anchor, "oddball_spawn"))
	{
		for (i = 0; i < scnr->netgame_flags.count; i++)
		{
			struct scenario_netgame_flag *flag = TAG_BLOCK_GET_ELEMENT(
				&scnr->netgame_flags, i, struct scenario_netgame_flag);
			if (flag->type == _netgame_flag_oddball_ball_spawn)
			{
				*out = flag->position;
				return;
			}
		}
	}
	else if (studio_str_eq_ci(anchor, "race_1") || studio_str_eq_ci(anchor, "race_2") || studio_str_eq_ci(anchor, "race_3"))
	{
		short want_race = (short)(anchor[5] - '1');
		short seen = 0;

		for (i = 0; i < scnr->netgame_flags.count; i++)
		{
			struct scenario_netgame_flag *flag = TAG_BLOCK_GET_ELEMENT(
				&scnr->netgame_flags, i, struct scenario_netgame_flag);
			if (flag->type == _netgame_flag_race_track)
			{
				if (flag->team_index == want_race || seen == want_race)
				{
					*out = flag->position;
					return;
				}
				seen++;
			}
		}
	}
	else if (studio_str_eq_ci(anchor, "teleporter_a") || studio_str_eq_ci(anchor, "teleporter_b"))
	{
		short want_type = studio_str_eq_ci(anchor, "teleporter_a")
			? _netgame_flag_teleporter_source : _netgame_flag_teleporter_target;

		for (i = 0; i < scnr->netgame_flags.count; i++)
		{
			struct scenario_netgame_flag *flag = TAG_BLOCK_GET_ELEMENT(
				&scnr->netgame_flags, i, struct scenario_netgame_flag);
			if (flag->type == want_type)
			{
				*out = flag->position;
				return;
			}
		}
	}

	if (count == 0)
	{
		for (i = 0; i < scnr->players.count; i++)
		{
			struct player_starting_location *sp = TAG_BLOCK_GET_ELEMENT(
				&scnr->players, i, struct player_starting_location);
			sx += sp->position.x;
			sy += sp->position.y;
			sz += sp->position.z;
			count++;
		}
	}
	if (count > 0)
	{
		out->x = (real)(sx / count);
		out->y = (real)(sy / count);
		out->z = (real)(sz / count);
	}
}

boolean studio_host_give_weapon(long player_index, char const *tag_name, short slot_pref, short clip, short reserve)
{
	struct player_datum *player = player_try_and_get(player_index);
	struct unit_datum *unit;
	long def_index;
	struct object_placement_data placement;
	long weapon_index;
	struct weapon_datum *weapon;

	if (!player || player->unit_index == NONE || (unit = unit_try_and_get(player->unit_index)) == NULL)
		return FALSE;
	def_index = studio_host_resolve_tag("weapon", tag_name);
	if (def_index == NONE)
		return FALSE;

	/* Free the active weapon when carrying 2 weapons and not replacing all, so additive gives succeed. */
	if (slot_pref != _unit_add_weapon_replace && unit_get_weapon_count(player->unit_index) >= 2)
	{
		long cur_w = VALID_INDEX(unit->unit.current_weapon_index, MAXIMUM_WEAPONS_PER_UNIT)
			? unit->unit.weapon_object_indices[unit->unit.current_weapon_index] : NONE;
		if (cur_w != NONE)
		{
			unit_drop_current_weapon(player->unit_index, TRUE);
			if (object_try_and_get(cur_w))
				object_delete(cur_w);
		}
	}

	object_placement_data_new(&placement, def_index, NONE);
	placement.position = unit->object.position;
	placement.position.z += 0.25f;
	weapon_index = object_new(&placement);
	if (weapon_index == NONE)
		return FALSE;

	studio.equipping = TRUE;
	if (!unit_add_weapon_to_inventory(player->unit_index, weapon_index, slot_pref))
	{
		studio.equipping = FALSE;
		object_delete(weapon_index);
		return FALSE;
	}
	studio.equipping = FALSE;
	if ((clip >= 0 || reserve >= 0) && (weapon = weapon_try_and_get(weapon_index)) != NULL)
	{
		if (clip >= 0) weapon->weapon.magazines[0].rounds_loaded = clip;
		if (reserve >= 0) weapon->weapon.magazines[0].rounds_total = reserve;
	}
	return TRUE;
}

void studio_host_set_team(long player_index, long new_team)
{
	struct player_datum *player = player_try_and_get(player_index);
	struct network_game_server *srv;
	struct network_game *game;
	long lidx;

	if (!player || (new_team != 0 && new_team != 1))
		return;
	srv = global_network_game_server_get();
	game = srv ? network_game_server_get_game(srv) : NULL;
	lidx = player->network_player_data.player_list_index;
	player->team_index = new_team;
	player->network_player_data.team_index = (char)new_team;
	if (game && VALID_INDEX(lidx, HALO_PORT_MAXIMUM_NETWORK_PLAYERS))
		game->players[lidx].team_index = (char)new_team;
}

void studio_host_end_round(long winning_team, char const *reason)
{
	struct data_iterator it;
	struct player_datum *player;
	long rep_winner = NONE;

	if (studio.round_resetting)
		return;
	studio.round_resetting = TRUE;

	data_iterator_new(&it, player_data);
	while ((player = (struct player_datum *)data_iterator_next(&it)) != NULL)
	{
		short slot = (short)DATUM_INDEX_TO_ABSOLUTE_INDEX(it.datum_index);

		if (player->quit_out_of_game || !VALID_INDEX(slot, HALO_PORT_MAXIMUM_NETWORK_PLAYERS))
			continue;
		if (winning_team >= 0 && player->team_index == winning_team && rep_winner == NONE)
			rep_winner = it.datum_index;

		studio.players[slot].frozen = 0;
		network_studio_fx_clear_player_entity(slot);
		if (player->unit_index != NONE)
		{
			struct unit_datum *unit = unit_try_and_get(player->unit_index);
			if (unit)
			{
				SET_FLAG(unit->object.damage_flags, _object_cannot_take_damage_bit, FALSE);
				unit_scripting_suspended(player->unit_index, FALSE);
			}
			unit_kill_no_statistics(player->unit_index);
		}
		player->respawn_timer = 0;
	}

	if (rep_winner != NONE && game_engine_get_variant()->game_engine_index == game_engine_slayer)
		game_engine_slayer_adjust_score(rep_winner, 1);

	if (reason && reason[0])
	{
		char msg[128];
		if (winning_team == 0 || winning_team == 1)
			snprintf(msg, sizeof(msg), "%s Wins Round (%s)!", winning_team == 0 ? "Red Team" : "Blue Team", reason);
		else
			snprintf(msg, sizeof(msg), "Round Ended: %s", reason);
		network_chat_host_notice_player(NONE, msg);
	}
	studio.round_resetting = FALSE;
}

void studio_host_swap_teams(void)
{
	struct data_iterator it;
	struct player_datum *player;

	data_iterator_new(&it, player_data);
	while ((player = (struct player_datum *)data_iterator_next(&it)) != NULL)
	{
		if (player->quit_out_of_game)
			continue;
		if (player->team_index == 0)
			studio_host_set_team(it.datum_index, 1L);
		else if (player->team_index == 1)
			studio_host_set_team(it.datum_index, 0L);
	}
	if (game_engine_get_variant()->game_engine_index == game_engine_slayer)
		game_engine_slayer_swap_team_scores();
}

/* ---------- Options slot helpers ---------- */

short studio_gametype_options_slot(struct game_variant_options const *options)
{
	short slot;

	if (!options || options->reserved[0] != STUDIO_OPTIONS_MAGIC)
		return NONE;
	slot = (short)(unsigned char)options->reserved[1];
	return VALID_INDEX(slot, studio_runtime_count()) ? slot : NONE;
}

void studio_gametype_options_set_slot(struct game_variant_options *options, short mp_slot)
{
	if (!options)
		return;
	if (VALID_INDEX(mp_slot, studio_runtime_count()))
	{
		options->reserved[0] = STUDIO_OPTIONS_MAGIC;
		options->reserved[1] = (byte)mp_slot;
	}
	else
	{
		options->reserved[0] = 0;
		options->reserved[1] = 0;
	}
}

/* ---------- Catalog queries ---------- */

short studio_gametype_mp_count(void)
{
	return (short)studio_runtime_count();
}

wchar_t const *studio_gametype_mp_display_name(short mp_slot)
{
	static wchar_t wide[12];
	struct studio_gametype_def const *d = studio_runtime_get(mp_slot);
	short i;

	if (!d)
		return L"";
	for (i = 0; i < 11 && d->name[i]; i++)
		wide[i] = (wchar_t)(unsigned char)d->name[i];
	wide[i] = 0;
	return wide;
}

void studio_gametype_mp_description(short mp_slot, wchar_t *text, short size)
{
	struct studio_gametype_def const *d = studio_runtime_get(mp_slot);
	char combined[256];
	short i;

	if (!text || size <= 0)
		return;
	if (!d)
	{
		text[0] = 0;
		return;
	}
	snprintf(combined, sizeof(combined), "LUA STUDIO (%s)\r\n%s",
		d->base, d->description[0] ? d->description : d->slug);
	for (i = 0; i < size - 1 && combined[i]; i++)
		text[i] = (wchar_t)(unsigned char)combined[i];
	text[i] = 0;
}

static void studio_build_base_fallback(char const *base, char const *shown_name,
	struct game_variant *variant, struct game_variant_options *options)
{
	static struct
	{
		char const *name;
		struct game_variant *(*build)(struct game_variant *variant);
	} const base_table[] = {
		{ "team_slayer", build_game_variant_team_slayer },
		{ "teamslayer", build_game_variant_team_slayer },
		{ "tslayer", build_game_variant_team_slayer },
		{ "slayer_pro", build_game_variant_slayer_pro },
		{ "elimination", build_game_variant_elimination },
		{ "phantoms", build_game_variant_phantoms },
		{ "endurance", build_game_variant_endurance },
		{ "rockets", build_game_variant_rockets },
		{ "snipers", build_game_variant_snipers },
		{ "stalker", build_game_variant_stalker },
		{ "ctf", build_game_variant_ctf },
		{ "ctf_pro", build_game_variant_ctf_pro },
		{ "iron_ctf", build_game_variant_iron_ctf },
		{ "ironctf", build_game_variant_iron_ctf },
		{ "invasion", build_game_variant_invasion },
		{ "oddball", build_game_variant_oddball },
		{ "team_oddball", build_game_variant_team_oddball },
		{ "teamoddball", build_game_variant_team_oddball },
		{ "reverse_tag", build_game_variant_reverse_tag },
		{ "accumulation", build_game_variant_accumulation },
		{ "juggernaut", build_game_variant_juggernaut },
		{ "king", build_game_variant_king },
		{ "koth", build_game_variant_king },
		{ "team_king", build_game_variant_team_king },
		{ "team_koth", build_game_variant_team_king },
		{ "king_pro", build_game_variant_king_pro },
		{ "crazy_king", build_game_variant_crazy_king },
		{ "race", build_game_variant_race },
		{ "team_race", build_game_variant_team_race },
		{ "teamrace", build_game_variant_team_race },
		{ "rally", build_game_variant_rally },
		{ "team_rally", build_game_variant_team_rally },
	};
	struct game_variant temporary;
	long i;

	if (!base || !game_modes_gametype_by_name(base, variant, options))
	{
		struct game_variant *(*builder)(struct game_variant *variant) = build_game_variant_slayer;
		if (base && base[0])
		{
			for (i = 0; i < (long)NUMBEROF(base_table); i++)
			{
				if (studio_str_eq_ci(base, base_table[i].name))
				{
					builder = base_table[i].build;
					break;
				}
			}
		}
		*variant = *builder(&temporary);
		game_variant_options_default(variant, options);
	}
	if (shown_name && shown_name[0])
	{
		long limit = (long)NUMBEROF(variant->human_readable_game_description) - 1;
		for (i = 0; i < limit && shown_name[i]; i++)
			variant->human_readable_game_description[i] = (wchar_t)(unsigned char)shown_name[i];
		variant->human_readable_game_description[i] = 0;
	}
}

void studio_gametype_mp_build(short mp_slot, struct game_variant *variant, struct game_variant_options *options)
{
	struct studio_gametype_def const *d = studio_runtime_get(mp_slot);
	struct game_variant temporary;
	char reason[256];

	if (!d || studio.reentrancy > 0)
	{
		*variant = *build_game_variant_slayer(&temporary);
		game_variant_options_default(variant, options);
		return;
	}
	studio.reentrancy++;
	if (!server_gametype_build(d->slug, NULL, 0, variant, options, reason, (long)sizeof(reason)))
		studio_build_base_fallback(d->base, d->name[0] ? d->name : d->slug, variant, options);
	studio_gametype_options_set_slot(options, mp_slot);
	game_modes_options_sanitize(options);
	studio.reentrancy--;
}

boolean studio_gametype_mp_by_name(char const *name, struct game_variant *variant, struct game_variant_options *options)
{
	int slot;

	if (studio.reentrancy > 0)
		return FALSE;
	slot = studio_runtime_find_by_slug(name);
	if (slot < 0)
		return FALSE;
	studio_gametype_mp_build((short)slot, variant, options);
	return TRUE;
}

static void studio_reset_player_traits(short slot)
{
	if (!VALID_INDEX(slot, HALO_PORT_MAXIMUM_NETWORK_PLAYERS))
		return;
	csmemset(&studio.players[slot], 0, sizeof(studio.players[slot]));
	studio.players[slot].damage_mult = 1.0f;
	studio.players[slot].melee_mult = 1.0f;
	studio.players[slot].headshot_instakill = -1;
	studio.players[slot].allow_vehicles = 1;
	studio.players[slot].allow_pickups = 1;
	studio.players[slot].speed_mult = -1.0f;
	studio.players[slot].prev_zoom_level = NONE;
	studio.players[slot].prev_weapon_index = NONE;
	studio.players[slot].last_melee_tick = -1000L;
	studio.players[slot].prev_team = NONE;
}

static void studio_reset_runtime_mutators(void)
{
	studio.remap_count = 0;
	studio.starting_clip = -1;
	studio.starting_reserve = -1;
	studio.infinite_ammo = FALSE;
	studio.bottomless_clip = FALSE;
	studio.no_fall_damage = FALSE;
	studio.reflexive_damage = FALSE;
	studio.global_headshot_instakill = FALSE;
	if (studio.default_gravity > 0.0f)
		global_gravity = studio.default_gravity;
}

long studio_gametype_reload(char *summary, long summary_size)
{
	int count = studio_runtime_scan();

	if (studio.active && !network_game_distributed_client())
	{
		int next_slot = studio.global_only ? NONE : studio_runtime_find_by_slug(studio.active_slug);
		struct studio_gametype_def const *d = next_slot >= 0 ? studio_runtime_get(next_slot) : NULL;
		boolean has_globals = studio_runtime_global_script_count() > 0;

		if (d || (studio.global_only && has_globals))
		{
			studio_lua_stop();
			if (d)
			{
				snprintf(studio.active_slug, sizeof(studio.active_slug), "%s", d->slug);
				studio.active_slot = (short)next_slot;
				studio.global_only = FALSE;
			}
			else
			{
				snprintf(studio.active_slug, sizeof(studio.active_slug), "_global");
				studio.active_slot = NONE;
				studio.global_only = TRUE;
			}
			studio_reset_runtime_mutators();
			network_studio_fx_set_active(TRUE);
			if (studio_lua_start(d))
				studio_lua_on_match_start();
		}
	}
	if (summary && summary_size > 0)
		snprintf(summary, (size_t)summary_size, "Reloaded %d Lua Studio gametypes", count);
	return (long)count;
}

/* ---------- Engine hooks ---------- */

static boolean studio_initialize_for_new_map(void)
{
	boolean ok = TRUE;
	struct studio_gametype_def const *d;
	boolean lua_ready = FALSE;
	int i;

	if (studio.default_gravity <= 0.0f)
		studio.default_gravity = global_gravity;

	studio_lua_stop();
	studio.active = FALSE;
	studio.equipping = FALSE;
	studio.round_resetting = FALSE;
	studio.match_tick = 0;
	studio_reset_runtime_mutators();
	studio.active_slug[0] = '\0';

	for (i = 0; i < HALO_PORT_MAXIMUM_NETWORK_PLAYERS; i++)
		studio_reset_player_traits((short)i);

	d = studio.active_slot >= 0 ? studio_runtime_get(studio.active_slot) : NULL;
	network_studio_fx_set_filters(NULL, NULL);
	network_studio_fx_initialize_for_new_map();

	/* Start Lua before base_engine map init so studio.remap() applies to initial scenario spawns. */
	if (d)
	{
		snprintf(studio.active_slug, sizeof(studio.active_slug), "%s", d->slug);
		studio.active = TRUE;
		studio.global_only = FALSE;
		if (!network_game_distributed_client())
			lua_ready = studio_lua_start(d);
	}
	else if (studio.global_only && studio_runtime_global_script_count() > 0)
	{
		snprintf(studio.active_slug, sizeof(studio.active_slug), "_global");
		studio.active = TRUE;
		if (!network_game_distributed_client())
			lua_ready = studio_lua_start(NULL);
	}

	if (studio.base_engine.initialize_for_new_map)
		ok = studio.base_engine.initialize_for_new_map();

	if (!ok || (!d && !studio.global_only))
	{
		studio_lua_stop();
		studio.active = FALSE;
		studio.global_only = FALSE;
		network_studio_fx_set_active(FALSE);
		return ok;
	}

	network_studio_fx_set_active(TRUE);
	if (lua_ready && !network_game_distributed_client())
		studio_lua_on_match_start();
	return ok;
}

static void studio_dispose_from_old_map(void)
{
	if (studio.active && !network_game_distributed_client())
		studio_lua_on_match_end();
	studio_lua_stop();
	studio.active = FALSE;
	if (studio.default_gravity > 0.0f)
		global_gravity = studio.default_gravity;
	network_studio_fx_set_active(FALSE);
	if (studio.base_engine.dispose_from_old_map)
		studio.base_engine.dispose_from_old_map();
}

static void studio_update(void)
{
	struct data_iterator it;
	struct player_datum *player;
	boolean seen_slots[HALO_PORT_MAXIMUM_NETWORK_PLAYERS];
	int i;

	if (studio.base_engine.update)
		studio.base_engine.update();
	if (!studio.active)
		return;
	if (network_game_distributed_client())
		return;

	studio.match_tick++;
	csmemset(seen_slots, 0, sizeof(seen_slots));

	data_iterator_new(&it, player_data);
	while ((player = (struct player_datum *)data_iterator_next(&it)) != NULL)
	{
		short slot = (short)DATUM_INDEX_TO_ABSOLUTE_INDEX(it.datum_index);
		struct unit_datum *unit;

		if (player->quit_out_of_game || !VALID_INDEX(slot, HALO_PORT_MAXIMUM_NETWORK_PLAYERS))
			continue;
		seen_slots[slot] = TRUE;

		if (!studio.players[slot].joined)
		{
			studio.players[slot].joined = TRUE;
			studio.players[slot].prev_team = player->team_index;
			studio.players[slot].has_prev_team = TRUE;
			studio_lua_on_player_join(it.datum_index);
		}
		else if (!studio.players[slot].has_prev_team)
		{
			studio.players[slot].prev_team = player->team_index;
			studio.players[slot].has_prev_team = TRUE;
		}
		else if (studio.players[slot].prev_team != player->team_index)
		{
			long old_team = studio.players[slot].prev_team;
			studio.players[slot].prev_team = player->team_index;
			studio_lua_on_team_change(it.datum_index, old_team, player->team_index);
		}

		if (player->unit_index == NONE || (unit = unit_try_and_get(player->unit_index)) == NULL ||
			TEST_FLAG(unit->object.damage_flags, _object_dead_bit))
		{
			studio.players[slot].prev_control_flags = 0;
			studio.players[slot].prev_zoom_level = NONE;
			studio.players[slot].has_prev_weapon = FALSE;
			continue;
		}

		/* Persist Lua speed overrides against base-engine decay/resets and keep frozen state synced */
		if (studio.players[slot].speed_mult >= 0.0f)
			player->speed_multiplier = studio.players[slot].speed_mult;
		if (studio.players[slot].frozen > 0)
		{
			SET_FLAG(unit->object.damage_flags, _object_cannot_take_damage_bit, studio.players[slot].frozen >= 2);
			unit_scripting_suspended(player->unit_index, TRUE);
		}
		if (!studio.players[slot].allow_vehicles && unit->object.parent_object_index != NONE)
			unit_exit_seat_end(player->unit_index);

		/* Rising-edge input detection -> input_edge Lua event */
		{
			unsigned long ctrl = unit->unit.control_flags;
			unsigned long rising = ctrl & ~studio.players[slot].prev_control_flags;
			studio.players[slot].prev_control_flags = ctrl;

			if (ctrl & FLAG(_unit_control_weapon_secondary_trigger_bit))
				studio.players[slot].last_melee_tick = studio.match_tick;

			if (rising & FLAG(_unit_control_action_bit))
				studio_lua_on_input_edge(it.datum_index, "action");
			if (rising & FLAG(_unit_control_integrated_light_bit))
				studio_lua_on_input_edge(it.datum_index, "flashlight");
			if (rising & FLAG(_unit_control_throw_grenade_bit))
				studio_lua_on_input_edge(it.datum_index, "grenade");
			if (rising & FLAG(_unit_control_weapon_secondary_trigger_bit))
				studio_lua_on_input_edge(it.datum_index, "melee");
			if (rising & FLAG(_unit_control_weapon_primary_trigger_bit))
				studio_lua_on_input_edge(it.datum_index, "fire");
			if (rising & FLAG(_unit_control_weapon_reload_bit))
				studio_lua_on_input_edge(it.datum_index, "reload");
			if (rising & FLAG(_unit_control_jump_bit))
				studio_lua_on_input_edge(it.datum_index, "jump");
			if (rising & FLAG(_unit_control_crouch_modifier_bit))
				studio_lua_on_input_edge(it.datum_index, "crouch");
			if (unit->unit.current_zoom_level != studio.players[slot].prev_zoom_level)
			{
				studio.players[slot].prev_zoom_level = unit->unit.current_zoom_level;
				if (unit->unit.current_zoom_level >= 0)
					studio_lua_on_input_edge(it.datum_index, "zoom");
			}
		}

		/* Detect weapon shot BEFORE bottomless_clip refills magazine */
		{
			long cur_w = VALID_INDEX(unit->unit.current_weapon_index, MAXIMUM_WEAPONS_PER_UNIT)
				? unit->unit.weapon_object_indices[unit->unit.current_weapon_index] : NONE;
			struct weapon_datum *w = cur_w != NONE ? weapon_try_and_get(cur_w) : NULL;
			if (w)
			{
				short loaded = w->weapon.magazines[0].rounds_loaded;
				real heat = w->weapon.heat;
				real age = w->weapon.age;
				boolean fired = FALSE;

				if (studio.players[slot].has_prev_weapon && studio.players[slot].prev_weapon_index == cur_w)
				{
					if (loaded < studio.players[slot].prev_rounds_loaded ||
						heat > studio.players[slot].prev_heat + 0.02f ||
						age > studio.players[slot].prev_age + 0.005f)
					{
						fired = TRUE;
					}
				}
				if (studio.infinite_ammo || studio.bottomless_clip)
				{
					struct weapon_definition const *wd = weapon_definition_get(w->definition_index);
					short max_clip = 99;
					if (wd && wd->weapon.magazines.count > 0)
					{
						struct weapon_magazine_definition const *mag = TAG_BLOCK_GET_ELEMENT(
							&wd->weapon.magazines, 0, struct weapon_magazine_definition);
						if (mag && mag->rounds_reloaded > 0)
							max_clip = mag->rounds_reloaded;
					}
					if (studio.bottomless_clip)
					{
						if (w->weapon.magazines[0].rounds_loaded < max_clip)
							w->weapon.magazines[0].rounds_loaded = max_clip;
						w->weapon.heat = 0.0f;
						loaded = w->weapon.magazines[0].rounds_loaded;
						heat = 0.0f;
					}
					if (studio.infinite_ammo && w->weapon.magazines[0].rounds_total < 400)
						w->weapon.magazines[0].rounds_total = 400;
				}
				studio.players[slot].prev_weapon_index = cur_w;
				studio.players[slot].prev_rounds_loaded = loaded;
				studio.players[slot].prev_heat = heat;
				studio.players[slot].prev_age = age;
				studio.players[slot].has_prev_weapon = TRUE;
				if (fired)
					studio_lua_on_weapon_fire(it.datum_index, w->definition_index);
			}
			else
			{
				studio.players[slot].has_prev_weapon = FALSE;
			}
		}
	}

	for (i = 0; i < HALO_PORT_MAXIMUM_NETWORK_PLAYERS; i++)
	{
		if (studio.players[i].joined && !seen_slots[i])
		{
			studio_lua_on_player_leave((short)i);
			studio_reset_player_traits((short)i);
			network_studio_fx_clear_player_entity((short)i);
			network_studio_fx_set_hud_text((short)i, "");
		}
	}

	studio_lua_on_tick(studio.match_tick);
	network_studio_fx_tick();
}

static boolean studio_allow_pick_up(long unit_index, long weapon_index)
{
	struct unit_datum *unit;

	if (studio.equipping)
		return TRUE;
	if (studio.active && !network_game_distributed_client() && unit_index != NONE &&
		(unit = unit_try_and_get(unit_index)) != NULL && unit->unit.player_index != NONE)
	{
		short slot = studio_host_slot_from_player(unit->unit.player_index);
		if (slot != NONE && !studio.players[slot].allow_pickups)
			return FALSE;
	}
	if (studio.base_engine.allow_pick_up)
		return studio.base_engine.allow_pick_up(unit_index, weapon_index);
	return TRUE;
}

struct game_engine *studio_gametype_engine_get(struct game_engine *base_engine)
{
	short slot;

	if (!base_engine)
		return NULL;
	slot = studio_gametype_options_slot(game_variant_options_get());
	if (slot == NONE)
	{
		if (!config_boolean("server.lua_scripts") || studio_runtime_global_script_count() <= 0)
		{
			studio.active_slot = NONE;
			studio.global_only = FALSE;
			studio.active = FALSE;
			return base_engine;
		}
		studio.active_slot = NONE;
		studio.global_only = TRUE;
	}
	else
	{
		studio.active_slot = slot;
		studio.global_only = FALSE;
	}
	studio.base_engine = *base_engine;
	studio.engine = *base_engine;
	studio.engine.initialize_for_new_map = studio_initialize_for_new_map;
	studio.engine.dispose_from_old_map = studio_dispose_from_old_map;
	studio.engine.update = studio_update;
	studio.engine.allow_pick_up = studio_allow_pick_up;
	return &studio.engine;
}

boolean studio_gametype_should_spawn_player(long player_index)
{
	if (!studio.active || network_game_distributed_client())
		return TRUE;
	return studio_lua_on_player_pre_spawn(player_index);
}

void studio_gametype_postspawn(long player_index)
{
	short slot = studio_host_slot_from_player(player_index);
	struct player_datum *p;
	struct unit_datum *unit;

	if (!studio.active || slot == NONE || network_game_distributed_client())
		return;
	studio.players[slot].frozen = 0;
	studio.players[slot].speed_mult = -1.0f;
	studio.players[slot].has_prev_weapon = FALSE;

	if ((studio.starting_clip >= 0 || studio.starting_reserve >= 0) &&
		(p = player_try_and_get(player_index)) != NULL && p->unit_index != NONE &&
		(unit = unit_try_and_get(p->unit_index)) != NULL)
	{
		long cur_w = VALID_INDEX(unit->unit.current_weapon_index, MAXIMUM_WEAPONS_PER_UNIT)
			? unit->unit.weapon_object_indices[unit->unit.current_weapon_index] : NONE;
		struct weapon_datum *w = cur_w != NONE ? weapon_try_and_get(cur_w) : NULL;
		if (w)
		{
			if (studio.starting_clip >= 0) w->weapon.magazines[0].rounds_loaded = (short)studio.starting_clip;
			if (studio.starting_reserve >= 0) w->weapon.magazines[0].rounds_total = (short)studio.starting_reserve;
		}
	}
	studio_lua_on_player_spawn(player_index);
}

void studio_gametype_player_killed(long killing_player_index, long dead_player_index, boolean friendly_fire)
{
	boolean melee = FALSE;
	short kslot;

	(void)friendly_fire;
	if (!studio.active || network_game_distributed_client())
		return;
	kslot = studio_host_slot_from_player(killing_player_index);
	if (kslot != NONE && (studio.match_tick - studio.players[kslot].last_melee_tick) <= 18)
		melee = TRUE;
	studio_lua_on_player_death(dead_player_index, killing_player_index, melee);
}

boolean studio_gametype_intercept_lethal_damage(long victim_unit_index, long attacker_player_index)
{
	struct unit_datum *unit;
	long victim_player;

	if (!studio.active || studio.round_resetting || network_game_distributed_client())
		return FALSE;
	unit = unit_try_and_get(victim_unit_index);
	if (!unit || unit->unit.player_index == NONE || TEST_FLAG(unit->object.damage_flags, _object_dead_bit))
		return FALSE;
	victim_player = unit->unit.player_index;
	if (!studio_lua_on_lethal_damage(attacker_player_index, victim_player))
	{
		unit->object.body_vitality = 1.0f;
		return TRUE;
	}
	return FALSE;
}

long studio_gametype_target_player(long viewer_player_index)
{
	struct data_iterator it;
	struct player_datum *player;

	(void)viewer_player_index;
	if (!studio.active)
		return NONE;
	data_iterator_new(&it, player_data);
	while ((player = (struct player_datum *)data_iterator_next(&it)) != NULL)
	{
		short slot = (short)DATUM_INDEX_TO_ABSOLUTE_INDEX(it.datum_index);
		if (!player->quit_out_of_game && VALID_INDEX(slot, HALO_PORT_MAXIMUM_NETWORK_PLAYERS) &&
			studio.players[slot].nav_target)
		{
			return it.datum_index;
		}
	}
	return NONE;
}

real studio_gametype_damage_multiplier(long damaging_player_index, long damaged_player_index)
{
	real mult = 1.0f;
	boolean bypass = FALSE;
	short dmg_slot;

	if (!studio.active)
		return 1.0f;
	dmg_slot = studio_host_slot_from_player(damaging_player_index);
	if (dmg_slot != NONE)
		mult *= studio.players[dmg_slot].damage_mult;
	if (!network_game_distributed_client())
	{
		if (!studio_lua_on_damage_pre(damaging_player_index, damaged_player_index, &mult, &bypass, FALSE))
			return 0.0f;
	}
	return mult;
}

real studio_gametype_melee_multiplier(long unit_index)
{
	struct unit_datum *unit;
	short slot;

	if (!studio.active || unit_index == NONE)
		return 1.0f;
	unit = unit_try_and_get(unit_index);
	if (!unit || unit->unit.player_index == NONE)
		return 1.0f;
	slot = studio_host_slot_from_player(unit->unit.player_index);
	return slot != NONE ? studio.players[slot].melee_mult : 1.0f;
}

boolean studio_gametype_headshot_kills(long object_index, boolean shot)
{
	struct unit_datum *unit;
	short slot;

	if (!studio.active || !shot || object_index == NONE)
		return FALSE;
	unit = unit_try_and_get(object_index);
	if (!unit || unit->unit.player_index == NONE)
		return FALSE;
	slot = studio_host_slot_from_player(unit->unit.player_index);
	if (slot != NONE && studio.players[slot].headshot_instakill >= 0)
		return studio.players[slot].headshot_instakill != 0;
	return studio.global_headshot_instakill;
}

boolean studio_gametype_no_fall_damage(void)
{
	return studio.active && studio.no_fall_damage;
}

boolean studio_gametype_reflexive_damage(void)
{
	return studio.active && studio.reflexive_damage;
}

boolean studio_gametype_chat_command(long player_index, char const *text)
{
	if (!studio.active || !text || !text[0] || network_game_distributed_client())
		return FALSE;
	return studio_lua_on_chat(player_index, text, _chat_channel_everyone);
}

/* ---------- Dynamic [[remaps]] registered via studio.remap() ---------- */

static long studio_remap_lookup(long definition_index, char const *category, char const *group_name)
{
	char const *tag_name;
	int i;

	if (!studio.active || definition_index == NONE)
		return definition_index;
	tag_name = tag_get_name(definition_index);
	for (i = 0; i < studio.remap_count; i++)
	{
		struct studio_runtime_remap const *rm = &studio.remaps[i];
		boolean match = FALSE;

		if (strcmp(rm->category, category) != 0)
			continue;
		if (tag_name && studio_str_contains_ci(tag_name, rm->from_tag))
			match = TRUE;
		else if (studio_host_resolve_tag(group_name, rm->from_tag) == definition_index)
			match = TRUE;

		if (match)
		{
			if (studio_str_eq_ci(rm->to_tag, "none"))
				return NONE;
			{
				long rep = studio_host_resolve_tag(group_name, rm->to_tag);
				if (rep != NONE)
					return rep;
			}
		}
	}
	return definition_index;
}

long studio_gametype_remap_weapon(long definition_index)
{
	return studio_remap_lookup(definition_index, "weapon", "weapon");
}

long studio_gametype_remap_vehicle(long definition_index)
{
	return studio_remap_lookup(definition_index, "vehicle", "vehicle");
}

long studio_gametype_remap_equipment(long definition_index)
{
	return studio_remap_lookup(definition_index, "equipment", "equipment");
}

/* ---------- Host gameplay event bridges ---------- */

static long studio_unit_player_index(long unit_index)
{
	struct unit_datum *unit;

	if (unit_index == NONE)
		return NONE;
	unit = unit_try_and_get(unit_index);
	if (!unit)
		return NONE;
	return unit->unit.player_index;
}

unsigned char studio_gametype_allow_vehicle_enter(long unit_index, long target_unit_index, short seat_index)
{
	long player_index;
	short slot;

	if (!studio.active || network_game_distributed_client())
		return TRUE;
	player_index = studio_unit_player_index(unit_index);
	if (player_index == NONE)
		return TRUE;
	slot = studio_host_slot_from_player(player_index);
	if (slot != NONE && !studio.players[slot].allow_vehicles)
		return FALSE;
	return studio_lua_on_vehicle_enter(player_index, target_unit_index, seat_index) ? TRUE : FALSE;
}

void studio_gametype_on_vehicle_exit(long unit_index, long target_unit_index, short seat_index)
{
	long player_index;

	if (!studio.active || network_game_distributed_client())
		return;
	player_index = studio_unit_player_index(unit_index);
	if (player_index != NONE)
		studio_lua_on_vehicle_exit(player_index, target_unit_index, seat_index);
}

void studio_gametype_on_weapon_pickup(long unit_index, long weapon_index, short slot_index)
{
	long player_index;

	if (!studio.active || studio.equipping || network_game_distributed_client())
		return;
	player_index = studio_unit_player_index(unit_index);
	if (player_index != NONE)
		studio_lua_on_weapon_pickup(player_index, weapon_index, slot_index);
}

void studio_gametype_on_weapon_drop(long unit_index, long weapon_index)
{
	long player_index;

	if (!studio.active || studio.equipping || network_game_distributed_client())
		return;
	player_index = studio_unit_player_index(unit_index);
	if (player_index != NONE)
		studio_lua_on_weapon_drop(player_index, weapon_index);
}

void studio_gametype_on_weapon_reload(long weapon_index, short magazine_index)
{
	struct weapon_datum *weapon;
	long player_index;

	if (!studio.active || network_game_distributed_client() || weapon_index == NONE)
		return;
	weapon = weapon_try_and_get(weapon_index);
	if (!weapon || weapon->object.parent_object_index == NONE)
		return;
	player_index = studio_unit_player_index(weapon->object.parent_object_index);
	if (player_index != NONE)
		studio_lua_on_weapon_reload(player_index, weapon_index, magazine_index);
}

void studio_gametype_on_grenade_throw(long unit_index, short grenade_type)
{
	long player_index;

	if (!studio.active || network_game_distributed_client())
		return;
	player_index = studio_unit_player_index(unit_index);
	if (player_index != NONE)
		studio_lua_on_grenade_throw(player_index, grenade_type);
}

void studio_gametype_on_projectile_impact(long projectile_index, union real_point3d const *impact_point, long hit_object_index)
{
	struct object_datum *proj;

	if (!studio.active || network_game_distributed_client() || projectile_index == NONE || !impact_point)
		return;
	proj = object_try_and_get(projectile_index);
	if (!proj)
		return;
	studio_lua_on_projectile_impact(proj->object.owner_player_index, proj->definition_index,
		impact_point, hit_object_index);
}

void studio_gametype_on_flag_pickup(long player_index, long team_index)
{
	if (!studio.active || network_game_distributed_client())
		return;
	studio_lua_on_flag_pickup(player_index, team_index);
}

void studio_gametype_on_flag_score(long player_index, long team_index)
{
	if (!studio.active || network_game_distributed_client())
		return;
	studio_lua_on_flag_score(player_index, team_index);
}

void studio_gametype_on_flag_return(long player_index, long team_index)
{
	if (!studio.active || network_game_distributed_client())
		return;
	studio_lua_on_flag_return(player_index, team_index);
}

void studio_gametype_on_oddball_pickup(long player_index, long ball_object_index)
{
	if (!studio.active || network_game_distributed_client())
		return;
	studio_lua_on_oddball_pickup(player_index, ball_object_index);
}

void studio_gametype_on_oddball_drop(long player_index, long ball_object_index)
{
	if (!studio.active || network_game_distributed_client())
		return;
	studio_lua_on_oddball_drop(player_index, ball_object_index);
}

void studio_gametype_on_king_player_hill(long player_index, unsigned char on_hill)
{
	short slot;
	boolean cur;

	if (!studio.active || network_game_distributed_client())
		return;
	slot = studio_host_slot_from_player(player_index);
	if (slot == NONE)
		return;
	cur = on_hill ? TRUE : FALSE;
	if (studio.players[slot].in_hill == cur)
		return;
	studio.players[slot].in_hill = cur;
	if (cur)
		studio_lua_on_hill_enter(player_index);
	else
		studio_lua_on_hill_exit(player_index);
}

void studio_gametype_on_race_lap(long player_index)
{
	struct player_datum *player;

	if (!studio.active || network_game_distributed_client())
		return;
	player = player_try_and_get(player_index);
	if (!player)
		return;
	studio_lua_on_race_lap(player_index, player->statistics.multiplayer_statistics.race_statistics.laps);
}
