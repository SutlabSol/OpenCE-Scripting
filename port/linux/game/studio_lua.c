/*
STUDIO_LUA.C

Sandboxed Lua 5.4 scripting VM, SAPP high-level compatibility bridge, timers,
raycasting, stock-map anchors, Forge prop spawner, and HUD/FX bindings for
OpenCE Studio gametypes (-std=gnu89).
*/

#include "cseries.h"
#include "cache/cache_files.h"
#include "game/game.h"
#include "game/game_engine.h"
#include "game/game_engine_slayer.h"
#include "game/players.h"
#include "items/weapons.h"
#include "math/real_math.h"
#include "memory/data.h"
#include "networking/network_game_globals.h"
#include "objects/damage.h"
#include "objects/objects.h"
#include "objects/object_definitions.h"
#include "physics/collisions.h"
#include "physics/physics.h"
#include "scenario/scenario.h"
#include "scenario/scenario_definitions.h"
#include "sound/sound_definitions.h"
#include "tag_files/tag_files.h"
#include "tag_files/tag_groups.h"
#include "units/bipeds.h"
#include "units/unit_definitions.h"
#include "units/units.h"
#include "bots.h"
#include "latency_meter.h"
#include "network_chat.h"
#include "network_studio_fx.h"
#include "server_director.h"
#include "studio_gametype.h"
#include "studio_lua.h"

#include "../src/port_config.h"
#include "../src/studio_runtime.h"

#include <ctype.h>
#include <limits.h>
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

/* port/linux/game/*.c compiles with -std=gnu89 -D__STRICT_ANSI__, whereas
port/third_party/lua54/*.c compiles with -std=gnu99 where <limits.h> defines
LLONG_MAX and selects 64-bit long long for lua_Integer; match that ABI. */
#ifndef LLONG_MAX
#define LLONG_MAX 9223372036854775807LL
#endif
#ifndef LLONG_MIN
#define LLONG_MIN (-LLONG_MAX - 1LL)
#endif
#ifndef ULLONG_MAX
#define ULLONG_MAX 18446744073709551615ULL
#endif

#include "lua.h"
#include "lualib.h"
#include "lauxlib.h"

void platform_log(char const *format, ...);
boolean tag_index_is_group(long tag_index, long group_tag);
extern real global_gravity;

enum
{
	STUDIO_LUA_MEM_LIMIT = 8 * 1024 * 1024,
	STUDIO_LUA_MAX_INSTRUCTIONS = 400000,
	STUDIO_LUA_MAX_CONSECUTIVE_TIMEOUTS = 3,
	STUDIO_LUA_MAX_STORAGE_KEYS = 256,
	STUDIO_LUA_MAX_SPAWNED_OBJS = 256,
	STUDIO_LUA_MAX_SPAWNS_PER_TICK = 32,
	STUDIO_LUA_MAX_COOLDOWNS = 512,
	STUDIO_LUA_STORAGE_FLUSH_TICKS = 300
};

struct studio_lua_storage_entry
{
	char key[48];
	char val[192];
};

struct studio_cooldown_entry
{
	short slot;
	char key[32];
	long last_tick;
};

static struct
{
	lua_State *L;
	boolean active;
	size_t mem_used;
	long current_tick;
	long last_error_tick;
	int call_depth;
	boolean watchdog_tripped;
	int consecutive_timeouts;
	int ref_dispatch;
	int ref_player_data[HALO_PORT_MAXIMUM_NETWORK_PLAYERS];
	char active_slug[64];
	struct studio_lua_storage_entry storage[STUDIO_LUA_MAX_STORAGE_KEYS];
	int storage_count;
	boolean storage_loaded;
	boolean storage_dirty;
	long last_storage_flush_tick;
	long spawned_objects[STUDIO_LUA_MAX_SPAWNED_OBJS];
	int spawned_count;
	int spawns_this_tick;
	struct studio_cooldown_entry cooldowns[STUDIO_LUA_MAX_COOLDOWNS];
	int cooldown_count;
} g_lua;

/* ---------- Safe sandbox allocator & infinite-loop watchdog ---------- */

static boolean studio_finite_f(real v)
{
	return (v == v) && (v - v == 0.0f);
}

static boolean studio_coord_ok(real x, real y, real z)
{
	return studio_finite_f(x) && studio_finite_f(y) && studio_finite_f(z) &&
		fabs((double)x) <= 5000.0 && fabs((double)y) <= 5000.0 && fabs((double)z) <= 5000.0;
}

static void studio_spawned_prune(void)
{
	int dst = 0;
	int i;

	for (i = 0; i < g_lua.spawned_count; i++)
	{
		long obj = g_lua.spawned_objects[i];
		if (obj != NONE && object_try_and_get(obj) != NULL)
			g_lua.spawned_objects[dst++] = obj;
	}
	g_lua.spawned_count = dst;
}

static void studio_spawned_add(long obj)
{
	if (obj == NONE)
		return;
	studio_spawned_prune();
	if (g_lua.spawned_count < STUDIO_LUA_MAX_SPAWNED_OBJS)
		g_lua.spawned_objects[g_lua.spawned_count++] = obj;
}

static boolean studio_spawned_remove_if_owned(long obj)
{
	int i;

	if (obj == NONE)
		return FALSE;
	for (i = 0; i < g_lua.spawned_count; i++)
	{
		if (g_lua.spawned_objects[i] == obj)
		{
			g_lua.spawned_objects[i] = g_lua.spawned_objects[g_lua.spawned_count - 1];
			g_lua.spawned_count--;
			return TRUE;
		}
	}
	return FALSE;
}

static void *studio_lua_alloc(void *ud, void *ptr, size_t osize, size_t nsize)
{
	size_t prev_bytes = (ptr != NULL) ? osize : 0;
	(void)ud;

	if (nsize == 0)
	{
		if (ptr)
		{
			if (g_lua.mem_used >= prev_bytes)
				g_lua.mem_used -= prev_bytes;
			else
				g_lua.mem_used = 0;
			free(ptr);
		}
		return NULL;
	}
	if (nsize > prev_bytes)
	{
		size_t delta = nsize - prev_bytes;
		if (delta > STUDIO_LUA_MEM_LIMIT || g_lua.mem_used > STUDIO_LUA_MEM_LIMIT - delta)
			return NULL;
	}

	{
		void *next = realloc(ptr, nsize);
		if (next)
		{
			if (nsize >= prev_bytes)
				g_lua.mem_used += (nsize - prev_bytes);
			else if (g_lua.mem_used >= (prev_bytes - nsize))
				g_lua.mem_used -= (prev_bytes - nsize);
			else
				g_lua.mem_used = 0;
		}
		return next;
	}
}

static void studio_lua_watchdog(lua_State *L, lua_Debug *ar)
{
	(void)ar;
	g_lua.watchdog_tripped = TRUE;
	/* Keep firing after 1 instruction if script catches error inside pcall/xpcall. */
	lua_sethook(L, studio_lua_watchdog, LUA_MASKCOUNT, 1);
	luaL_error(L, "script exceeded %d VM instructions (infinite loop protection)", STUDIO_LUA_MAX_INSTRUCTIONS);
}

static void studio_lua_report_error(char const *where, char const *err)
{
	char notice[140];

	platform_log("[studio_lua] %s: %s", where ? where : "error", err ? err : "unknown error");
	if (g_lua.current_tick == 0 || g_lua.current_tick - g_lua.last_error_tick >= 90)
	{
		g_lua.last_error_tick = g_lua.current_tick;
		snprintf(notice, sizeof(notice), "[Studio] Lua (%s): %.90s",
			where ? where : "err", err ? err : "unknown error");
		network_chat_host_notice_player(NONE, notice);
	}
}

static int studio_lua_pcall_guarded(lua_State *L, int nargs, int nresults, char const *where)
{
	int rc;
	boolean is_outer = (g_lua.call_depth == 0);

	if (is_outer)
	{
		g_lua.watchdog_tripped = FALSE;
		lua_sethook(L, studio_lua_watchdog, LUA_MASKCOUNT, STUDIO_LUA_MAX_INSTRUCTIONS);
	}
	g_lua.call_depth++;
	rc = lua_pcall(L, nargs, nresults, 0);
	g_lua.call_depth--;
	if (is_outer)
		lua_sethook(L, NULL, 0, 0);

	if (rc != LUA_OK)
	{
		studio_lua_report_error(where, lua_tostring(L, -1));
		lua_pop(L, 1);
	}
	if (is_outer)
	{
		if (g_lua.watchdog_tripped)
		{
			g_lua.consecutive_timeouts++;
			if (g_lua.consecutive_timeouts >= STUDIO_LUA_MAX_CONSECUTIVE_TIMEOUTS)
			{
				platform_log("[studio_lua] halting '%s' after %d consecutive watchdog timeouts",
					g_lua.active_slug[0] ? g_lua.active_slug : "script", g_lua.consecutive_timeouts);
				g_lua.active = FALSE;
			}
		}
		else if (rc == LUA_OK)
		{
			g_lua.consecutive_timeouts = 0;
		}
	}
	return rc;
}

/* ---------- Storage KV persistence ---------- */

static boolean studio_storage_key_valid(char const *k)
{
	int i;

	if (!k || !k[0])
		return FALSE;
	for (i = 0; k[i]; i++)
	{
		unsigned char c = (unsigned char)k[i];
		if (!(isalnum(c) || c == '_' || c == '-') || i >= 46)
			return FALSE;
	}
	return TRUE;
}

static void studio_storage_ensure_loaded(void)
{
	char path[1200];
	FILE *f;
	char line[260];

	if (g_lua.storage_loaded)
		return;
	g_lua.storage_loaded = TRUE;
	g_lua.storage_count = 0;
	g_lua.storage_dirty = FALSE;
	if (!config_boolean("server.lua_allow_storage"))
		return;
	if (!studio_runtime_storage_path(g_lua.active_slug, path, sizeof(path), NULL, 0))
		return;
	f = fopen(path, "r");
	if (!f)
		return;
	while (fgets(line, sizeof(line), f) && g_lua.storage_count < STUDIO_LUA_MAX_STORAGE_KEYS)
	{
		char *eq = strchr(line, '=');
		size_t vlen;
		if (!eq)
			continue;
		*eq = '\0';
		eq++;
		vlen = strlen(eq);
		while (vlen > 0 && (eq[vlen - 1] == '\n' || eq[vlen - 1] == '\r'))
			eq[--vlen] = '\0';
		if (studio_storage_key_valid(line))
		{
			snprintf(g_lua.storage[g_lua.storage_count].key, 48, "%s", line);
			snprintf(g_lua.storage[g_lua.storage_count].val, 192, "%s", eq);
			g_lua.storage_count++;
		}
	}
	fclose(f);
}

static void studio_storage_flush(void)
{
	char path[1200];
	char tmp_path[1200];
	FILE *f;
	int i;

	if (!g_lua.storage_dirty || !config_boolean("server.lua_allow_storage"))
	{
		g_lua.storage_dirty = FALSE;
		return;
	}
	if (!studio_runtime_storage_path(g_lua.active_slug, path, sizeof(path), tmp_path, sizeof(tmp_path)))
		return;
	f = fopen(tmp_path, "w");
	if (!f)
		return;
	for (i = 0; i < g_lua.storage_count; i++)
		fprintf(f, "%s=%s\n", g_lua.storage[i].key, g_lua.storage[i].val);
	if (fclose(f) == 0)
	{
		remove(path);
		rename(tmp_path, path);
	}
	g_lua.storage_dirty = FALSE;
	g_lua.last_storage_flush_tick = g_lua.current_tick;
}

/* ---------- Player userdata wrapper ---------- */

static short studio_check_player_slot(lua_State *L, int idx)
{
	short *pslot = (short *)luaL_checkudata(L, idx, "StudioPlayer");
	return pslot ? *pslot : NONE;
}

static void studio_push_player(lua_State *L, long player_index)
{
	short slot = studio_host_slot_from_player(player_index);
	short *ud;

	if (slot == NONE)
	{
		lua_pushnil(L);
		return;
	}
	ud = (short *)lua_newuserdata(L, sizeof(short));
	*ud = slot;
	luaL_getmetatable(L, "StudioPlayer");
	lua_setmetatable(L, -2);
}

static void studio_push_player_by_slot(lua_State *L, short slot)
{
	long p_idx = studio_host_player_by_slot(slot);
	if (p_idx == NONE)
		lua_pushnil(L);
	else
		studio_push_player(L, p_idx);
}

static void studio_push_object(lua_State *L, long object_index)
{
	long *ud;

	if (object_index == NONE || !object_try_and_get(object_index))
	{
		lua_pushnil(L);
		return;
	}
	ud = (long *)lua_newuserdata(L, sizeof(long));
	*ud = object_index;
	luaL_getmetatable(L, "StudioObject");
	lua_setmetatable(L, -2);
}

static long studio_arg_object_id(lua_State *L, int idx)
{
	long *ud;

	if (lua_isuserdata(L, idx))
	{
		ud = (long *)luaL_testudata(L, idx, "StudioObject");
		if (ud)
			return *ud;
	}
	if (lua_isinteger(L, idx) || lua_isnumber(L, idx))
		return (long)lua_tointeger(L, idx);
	luaL_argerror(L, idx, "StudioObject or integer object id expected");
	return NONE;
}

static long studio_check_object_ud(lua_State *L, int idx)
{
	long *ud = (long *)luaL_checkudata(L, idx, "StudioObject");
	return ud ? *ud : NONE;
}

static char const *studio_object_type_name(short object_type)
{
	switch (object_type)
	{
	case _object_type_biped: return "biped";
	case _object_type_vehicle: return "vehicle";
	case _object_type_weapon: return "weapon";
	case _object_type_equipment: return "equipment";
	case _object_type_garbage: return "garbage";
	case _object_type_projectile: return "projectile";
	case _object_type_scenery: return "scenery";
	case _object_type_machine:
	case _object_type_control:
	case _object_type_light_fixture: return "device";
	default: return "unknown";
	}
}

static int l_obj_tostring(lua_State *L)
{
	long id = studio_check_object_ud(L, 1);
	lua_pushfstring(L, "Object(%d)", (int)id);
	return 1;
}

static int l_obj_eq(lua_State *L)
{
	long a = studio_check_object_ud(L, 1);
	long b = studio_check_object_ud(L, 2);
	lua_pushboolean(L, a == b);
	return 1;
}

static int l_obj_index(lua_State *L)
{
	(void)studio_check_object_ud(L, 1);
	luaL_getmetatable(L, "StudioObjectMethods");
	lua_pushvalue(L, 2);
	lua_rawget(L, -2);
	return 1;
}

static int l_obj_valid(lua_State *L)
{
	long id = studio_check_object_ud(L, 1);
	lua_pushboolean(L, id != NONE && object_try_and_get(id) != NULL);
	return 1;
}

static int l_obj_id(lua_State *L)
{
	long id = studio_check_object_ud(L, 1);
	lua_pushinteger(L, (lua_Integer)id);
	return 1;
}

static int l_obj_tag(lua_State *L)
{
	long id = studio_check_object_ud(L, 1);
	struct object_datum *o = id != NONE ? object_try_and_get(id) : NULL;
	char const *tn = o ? tag_get_name(o->definition_index) : NULL;
	if (!tn)
		lua_pushnil(L);
	else
		lua_pushstring(L, tn);
	return 1;
}

static int l_obj_type(lua_State *L)
{
	long id = studio_check_object_ud(L, 1);
	struct object_datum *o = id != NONE ? object_try_and_get(id) : NULL;
	if (!o)
		lua_pushnil(L);
	else
		lua_pushstring(L, studio_object_type_name(o->object.type));
	return 1;
}

static int l_obj_pos(lua_State *L)
{
	long id = studio_check_object_ud(L, 1);
	struct object_datum *o = id != NONE ? object_try_and_get(id) : NULL;
	if (!o)
		return 0;
	lua_pushnumber(L, (lua_Number)o->object.position.x);
	lua_pushnumber(L, (lua_Number)o->object.position.y);
	lua_pushnumber(L, (lua_Number)o->object.position.z);
	return 3;
}

static int l_obj_set_pos(lua_State *L)
{
	long id = studio_check_object_ud(L, 1);
	real_point3d pos;
	struct object_datum *o = id != NONE ? object_try_and_get(id) : NULL;

	pos.x = (real)luaL_checknumber(L, 2);
	pos.y = (real)luaL_checknumber(L, 3);
	pos.z = (real)luaL_checknumber(L, 4);
	if (o && studio_coord_ok(pos.x, pos.y, pos.z))
	{
		object_set_position(id, &pos, NULL, NULL);
		o->object.translational_velocity.i = 0.0f;
		o->object.translational_velocity.j = 0.0f;
		o->object.translational_velocity.k = 0.0f;
	}
	return 0;
}

static int l_obj_vel(lua_State *L)
{
	long id = studio_check_object_ud(L, 1);
	struct object_datum *o = id != NONE ? object_try_and_get(id) : NULL;
	if (!o)
		return 0;
	lua_pushnumber(L, (lua_Number)o->object.translational_velocity.i);
	lua_pushnumber(L, (lua_Number)o->object.translational_velocity.j);
	lua_pushnumber(L, (lua_Number)o->object.translational_velocity.k);
	return 3;
}

static void studio_detach_biped_for_impulse(long unit_index, struct object_datum *target,
	real vx, real vy, real vz);

static int l_obj_set_vel(lua_State *L)
{
	long id = studio_check_object_ud(L, 1);
	real vx = (real)luaL_checknumber(L, 2);
	real vy = (real)luaL_checknumber(L, 3);
	real vz = (real)luaL_checknumber(L, 4);
	struct object_datum *o = id != NONE ? object_try_and_get(id) : NULL;

	if (!o || !studio_finite_f(vx) || !studio_finite_f(vy) || !studio_finite_f(vz))
		return 0;
	vx = PIN(vx, -200.0f, 200.0f);
	vy = PIN(vy, -200.0f, 200.0f);
	vz = PIN(vz, -200.0f, 200.0f);
	o->object.translational_velocity.i = vx;
	o->object.translational_velocity.j = vy;
	o->object.translational_velocity.k = vz;
	if (o->object.type == _object_type_biped)
		studio_detach_biped_for_impulse(id, o, vx, vy, vz);
	return 0;
}

static int l_obj_health(lua_State *L)
{
	long id = studio_check_object_ud(L, 1);
	struct object_datum *o = id != NONE ? object_try_and_get(id) : NULL;
	lua_pushnumber(L, o ? (lua_Number)o->object.body_vitality : 0.0);
	return 1;
}

static int l_obj_shields(lua_State *L)
{
	long id = studio_check_object_ud(L, 1);
	struct object_datum *o = id != NONE ? object_try_and_get(id) : NULL;
	lua_pushnumber(L, o ? (lua_Number)o->object.shield_vitality : 0.0);
	return 1;
}

static int l_obj_set_health(lua_State *L)
{
	long id = studio_check_object_ud(L, 1);
	real v = (real)luaL_checknumber(L, 2);
	struct object_datum *o = id != NONE ? object_try_and_get(id) : NULL;
	if (o && studio_finite_f(v))
		o->object.body_vitality = PIN(v, 0.0f, 10.0f);
	return 0;
}

static int l_obj_set_shields(lua_State *L)
{
	long id = studio_check_object_ud(L, 1);
	real v = (real)luaL_checknumber(L, 2);
	struct object_datum *o = id != NONE ? object_try_and_get(id) : NULL;
	if (o && studio_finite_f(v))
		o->object.shield_vitality = PIN(v, 0.0f, 10.0f);
	return 0;
}

static int l_obj_owner(lua_State *L)
{
	long id = studio_check_object_ud(L, 1);
	struct object_datum *o = id != NONE ? object_try_and_get(id) : NULL;
	if (!o || o->object.owner_player_index == NONE)
		lua_pushnil(L);
	else
		studio_push_player(L, o->object.owner_player_index);
	return 1;
}

static int l_obj_delete(lua_State *L)
{
	long id = studio_check_object_ud(L, 1);
	if (id != NONE && studio_spawned_remove_if_owned(id) && object_try_and_get(id))
		object_delete(id);
	return 0;
}

static int l_player_tostring(lua_State *L)
{
	short slot = studio_check_player_slot(L, 1);
	lua_pushfstring(L, "Player(%d)", (int)slot);
	return 1;
}

static int l_player_eq(lua_State *L)
{
	short a = studio_check_player_slot(L, 1);
	short b = studio_check_player_slot(L, 2);
	lua_pushboolean(L, a == b);
	return 1;
}

static int l_player_index(lua_State *L)
{
	short slot = studio_check_player_slot(L, 1);
	char const *key = luaL_checkstring(L, 2);

	if (strcmp(key, "slot") == 0)
	{
		lua_pushinteger(L, (lua_Integer)slot);
		return 1;
	}
	if (strcmp(key, "name") == 0)
	{
		struct player_datum const *p = distributed_player(slot);
		char asc[32];
		int i = 0;
		if (p)
		{
			for (i = 0; i < 11 && p->name[i]; i++)
				asc[i] = (p->name[i] >= 0x20 && p->name[i] < 0x7F) ? (char)p->name[i] : '?';
		}
		asc[i] = '\0';
		lua_pushstring(L, asc);
		return 1;
	}
	if (strcmp(key, "data") == 0)
	{
		if (!VALID_INDEX(slot, HALO_PORT_MAXIMUM_NETWORK_PLAYERS))
		{
			lua_pushnil(L);
			return 1;
		}
		if (g_lua.ref_player_data[slot] == LUA_NOREF)
		{
			lua_newtable(L);
			lua_pushvalue(L, -1);
			g_lua.ref_player_data[slot] = luaL_ref(L, LUA_REGISTRYINDEX);
			return 1;
		}
		lua_rawgeti(L, LUA_REGISTRYINDEX, g_lua.ref_player_data[slot]);
		return 1;
	}
	luaL_getmetatable(L, "StudioPlayerMethods");
	lua_pushvalue(L, 2);
	lua_rawget(L, -2);
	return 1;
}

static struct unit_datum *studio_unit_for_slot(short slot, struct player_datum **p_out)
{
	struct player_datum *p = VALID_INDEX(slot, HALO_PORT_MAXIMUM_NETWORK_PLAYERS) ? distributed_player(slot) : NULL;
	if (p_out) *p_out = p;
	if (!p || p->quit_out_of_game || p->unit_index == NONE)
		return NULL;
	return unit_try_and_get(p->unit_index);
}

static int l_player_alive(lua_State *L)
{
	short slot = studio_check_player_slot(L, 1);
	struct unit_datum *u = studio_unit_for_slot(slot, NULL);
	lua_pushboolean(L, u != NULL && !TEST_FLAG(u->object.damage_flags, _object_dead_bit));
	return 1;
}

static int l_player_team(lua_State *L)
{
	short slot = studio_check_player_slot(L, 1);
	struct player_datum *p = distributed_player(slot);
	lua_pushinteger(L, p ? (lua_Integer)p->team_index : -1);
	return 1;
}

static int l_player_set_team(lua_State *L)
{
	short slot = studio_check_player_slot(L, 1);
	long team = (long)luaL_checkinteger(L, 2);
	long p_idx = studio_host_player_by_slot(slot);
	if (p_idx != NONE)
		studio_host_set_team(p_idx, team);
	return 0;
}

static int l_player_score(lua_State *L)
{
	extern long game_engine_network_player_score(long player_index);
	short slot = studio_check_player_slot(L, 1);
	long p_idx = studio_host_player_by_slot(slot);
	lua_pushinteger(L, p_idx != NONE ? (lua_Integer)game_engine_network_player_score(p_idx) : 0);
	return 1;
}

static int l_player_add_score(lua_State *L)
{
	short slot = studio_check_player_slot(L, 1);
	long delta = (long)luaL_checkinteger(L, 2);
	long p_idx = studio_host_player_by_slot(slot);
	if (p_idx != NONE && game_engine_get_variant()->game_engine_index == game_engine_slayer)
		game_engine_slayer_adjust_score(p_idx, delta);
	return 0;
}

static int l_player_pos(lua_State *L)
{
	short slot = studio_check_player_slot(L, 1);
	struct unit_datum *u = studio_unit_for_slot(slot, NULL);
	if (!u)
		return 0;
	lua_pushnumber(L, (lua_Number)u->object.position.x);
	lua_pushnumber(L, (lua_Number)u->object.position.y);
	lua_pushnumber(L, (lua_Number)u->object.position.z);
	return 3;
}

static int l_player_eye_pos(lua_State *L)
{
	short slot = studio_check_player_slot(L, 1);
	struct player_datum *p = NULL;
	struct unit_datum *u = studio_unit_for_slot(slot, &p);
	real_point3d eye;

	if (!u || !p)
		return 0;
	unit_get_camera_position(p->unit_index, &eye);
	lua_pushnumber(L, (lua_Number)eye.x);
	lua_pushnumber(L, (lua_Number)eye.y);
	lua_pushnumber(L, (lua_Number)eye.z);
	return 3;
}

static int l_player_aim_dir(lua_State *L)
{
	short slot = studio_check_player_slot(L, 1);
	struct unit_datum *u = studio_unit_for_slot(slot, NULL);
	if (!u)
		return 0;
	lua_pushnumber(L, (lua_Number)u->unit.aiming_vector.i);
	lua_pushnumber(L, (lua_Number)u->unit.aiming_vector.j);
	lua_pushnumber(L, (lua_Number)u->unit.aiming_vector.k);
	return 3;
}

static int l_player_vel(lua_State *L)
{
	short slot = studio_check_player_slot(L, 1);
	struct unit_datum *u = studio_unit_for_slot(slot, NULL);
	if (!u)
		return 0;
	lua_pushnumber(L, (lua_Number)u->object.translational_velocity.i);
	lua_pushnumber(L, (lua_Number)u->object.translational_velocity.j);
	lua_pushnumber(L, (lua_Number)u->object.translational_velocity.k);
	return 3;
}

static int l_player_set_pos(lua_State *L)
{
	short slot = studio_check_player_slot(L, 1);
	real_point3d pos;
	struct player_datum *p = NULL;
	struct unit_datum *u = studio_unit_for_slot(slot, &p);

	pos.x = (real)luaL_checknumber(L, 2);
	pos.y = (real)luaL_checknumber(L, 3);
	pos.z = (real)luaL_checknumber(L, 4);
	if (!studio_coord_ok(pos.x, pos.y, pos.z))
		return 0;
	if (u && p && p->unit_index != NONE)
	{
		if (u->object.parent_object_index != NONE)
			unit_exit_seat_end(p->unit_index);
		object_set_position(p->unit_index, &pos, NULL, NULL);
		u->object.translational_velocity.i = 0.0f;
		u->object.translational_velocity.j = 0.0f;
		u->object.translational_velocity.k = 0.0f;
	}
	return 0;
}

static void studio_detach_biped_for_impulse(long unit_index, struct object_datum *target,
	real vx, real vy, real vz)
{
	struct biped_datum *biped = biped_try_and_get(unit_index);
	if (!biped || (vx * vx + vy * vy + vz * vz) <= 0.002f)
		return;
	SET_FLAG(biped->object.flags, _object_on_ground_bit, FALSE);
	SET_FLAG(biped->object.flags, _object_at_rest_bit, FALSE);
	SET_FLAG(biped->biped.flags, _biped_airborne_bit, TRUE);
	/* Grounded Halo biped walk physics overwrites horizontal velocity below threshold, so lift slightly. */
	if ((vx * vx + vy * vy) > 0.02f && target->object.translational_velocity.k < 0.08f)
		target->object.translational_velocity.k = 0.08f;
}

static int l_player_set_vel(lua_State *L)
{
	short slot = studio_check_player_slot(L, 1);
	real vx = (real)luaL_checknumber(L, 2);
	real vy = (real)luaL_checknumber(L, 3);
	real vz = (real)luaL_checknumber(L, 4);
	struct player_datum *p = NULL;
	struct unit_datum *u = studio_unit_for_slot(slot, &p);

	if (!studio_finite_f(vx) || !studio_finite_f(vy) || !studio_finite_f(vz))
		return 0;
	vx = PIN(vx, -200.0f, 200.0f);
	vy = PIN(vy, -200.0f, 200.0f);
	vz = PIN(vz, -200.0f, 200.0f);
	if (u && p && p->unit_index != NONE)
	{
		struct object_datum *target = (u->object.parent_object_index != NONE)
			? object_try_and_get(u->object.parent_object_index) : NULL;
		if (!target)
			target = (struct object_datum *)u;
		target->object.translational_velocity.i = vx;
		target->object.translational_velocity.j = vy;
		target->object.translational_velocity.k = vz;
		if (target == (struct object_datum *)u)
			studio_detach_biped_for_impulse(p->unit_index, target, vx, vy, vz);
	}
	return 0;
}

static int l_player_add_vel(lua_State *L)
{
	short slot = studio_check_player_slot(L, 1);
	real vx = (real)luaL_checknumber(L, 2);
	real vy = (real)luaL_checknumber(L, 3);
	real vz = (real)luaL_checknumber(L, 4);
	struct player_datum *p = NULL;
	struct unit_datum *u = studio_unit_for_slot(slot, &p);

	if (!studio_finite_f(vx) || !studio_finite_f(vy) || !studio_finite_f(vz))
		return 0;
	vx = PIN(vx, -100.0f, 100.0f);
	vy = PIN(vy, -100.0f, 100.0f);
	vz = PIN(vz, -100.0f, 100.0f);
	if (u && p && p->unit_index != NONE)
	{
		struct object_datum *target = (u->object.parent_object_index != NONE)
			? object_try_and_get(u->object.parent_object_index) : NULL;
		if (!target)
			target = (struct object_datum *)u;
		target->object.translational_velocity.i = PIN(target->object.translational_velocity.i + vx, -200.0f, 200.0f);
		target->object.translational_velocity.j = PIN(target->object.translational_velocity.j + vy, -200.0f, 200.0f);
		target->object.translational_velocity.k = PIN(target->object.translational_velocity.k + vz, -200.0f, 200.0f);
		if (target == (struct object_datum *)u)
			studio_detach_biped_for_impulse(p->unit_index, target, vx, vy, vz);
	}
	return 0;
}

static int l_player_health(lua_State *L)
{
	short slot = studio_check_player_slot(L, 1);
	struct unit_datum *u = studio_unit_for_slot(slot, NULL);
	lua_pushnumber(L, u ? (lua_Number)u->object.body_vitality : 0.0);
	return 1;
}

static int l_player_set_health(lua_State *L)
{
	short slot = studio_check_player_slot(L, 1);
	real v = (real)luaL_checknumber(L, 2);
	struct unit_datum *u = studio_unit_for_slot(slot, NULL);
	if (u)
	{
		u->object.body_vitality = MAX(0.01f, v);
		if (v > u->object.maximum_body_vitality)
			u->object.maximum_body_vitality = v;
	}
	return 0;
}

static int l_player_shields(lua_State *L)
{
	short slot = studio_check_player_slot(L, 1);
	struct unit_datum *u = studio_unit_for_slot(slot, NULL);
	lua_pushnumber(L, u ? (lua_Number)u->object.shield_vitality : 0.0);
	return 1;
}

static int l_player_set_shields(lua_State *L)
{
	short slot = studio_check_player_slot(L, 1);
	real v = (real)luaL_checknumber(L, 2);
	struct unit_datum *u = studio_unit_for_slot(slot, NULL);
	if (u)
	{
		u->object.shield_vitality = MAX(0.0f, v);
		if (v <= 0.0f)
			SET_FLAG(u->object.damage_flags, _object_shield_depleted_bit, TRUE);
		else
		{
			SET_FLAG(u->object.damage_flags, _object_shield_depleted_bit, FALSE);
			if (v > u->object.maximum_shield_vitality)
			{
				u->object.maximum_shield_vitality = v;
				if (v > 1.0f)
					SET_FLAG(u->object.damage_flags, _object_shield_over_charging_bit, TRUE);
			}
		}
	}
	return 0;
}

static int l_player_set_max_vitality(lua_State *L)
{
	short slot = studio_check_player_slot(L, 1);
	real body = (real)luaL_checknumber(L, 2);
	real shield = (real)luaL_checknumber(L, 3);
	struct unit_datum *u = studio_unit_for_slot(slot, NULL);
	if (u)
	{
		u->object.maximum_body_vitality = MAX(0.05f, body);
		u->object.body_vitality = u->object.maximum_body_vitality;
		u->object.maximum_shield_vitality = MAX(0.0f, shield);
		u->object.shield_vitality = u->object.maximum_shield_vitality;
		SET_FLAG(u->object.damage_flags, _object_shield_depleted_bit, shield <= 0.0f);
		if (shield > 1.0f)
			SET_FLAG(u->object.damage_flags, _object_shield_over_charging_bit, TRUE);
	}
	return 0;
}

static int l_player_speed(lua_State *L)
{
	short slot = studio_check_player_slot(L, 1);
	struct player_datum *p = distributed_player(slot);
	lua_pushnumber(L, p ? (lua_Number)p->speed_multiplier : 1.0);
	return 1;
}

static int l_player_set_speed(lua_State *L)
{
	short slot = studio_check_player_slot(L, 1);
	real m = (real)luaL_checknumber(L, 2);
	if (!studio_finite_f(m))
		return 0;
	studio_host_set_player_speed(slot, PIN(m, 0.0f, 5.0f));
	return 0;
}

static int l_player_set_camo(lua_State *L)
{
	short slot = studio_check_player_slot(L, 1);
	real v = (real)luaL_checknumber(L, 2);
	struct unit_datum *u = studio_unit_for_slot(slot, NULL);
	if (u)
	{
		SET_FLAG(u->unit.flags, _unit_active_camouflaged_bit, v > 0.01f);
		u->unit.active_camouflage = PIN(v, 0.0f, 1.0f);
	}
	return 0;
}

static int l_player_give_weapon(lua_State *L)
{
	short slot = studio_check_player_slot(L, 1);
	char const *tag = luaL_checkstring(L, 2);
	short clip = -1, reserve = -1, slot_pref = _unit_add_weapon_starting;
	long p_idx = studio_host_player_by_slot(slot);

	if (lua_istable(L, 3))
	{
		lua_getfield(L, 3, "clip");
		if (lua_isnumber(L, -1)) clip = (short)lua_tointeger(L, -1);
		lua_pop(L, 1);
		lua_getfield(L, 3, "reserve");
		if (lua_isnumber(L, -1)) reserve = (short)lua_tointeger(L, -1);
		lua_pop(L, 1);
		lua_getfield(L, 3, "slot");
		if (lua_isnumber(L, -1)) slot_pref = (short)lua_tointeger(L, -1);
		lua_pop(L, 1);
	}
	lua_pushboolean(L, p_idx != NONE && studio_host_give_weapon(p_idx, tag, slot_pref, clip, reserve));
	return 1;
}

static int l_player_strip_weapons(lua_State *L)
{
	short slot = studio_check_player_slot(L, 1);
	struct player_datum *p = NULL;
	struct unit_datum *u = studio_unit_for_slot(slot, &p);
	if (u && p && p->unit_index != NONE)
		unit_delete_all_weapons(p->unit_index);
	return 0;
}

static int l_player_ammo(lua_State *L)
{
	short slot = studio_check_player_slot(L, 1);
	struct unit_datum *u = studio_unit_for_slot(slot, NULL);
	if (u)
	{
		long cur_w = VALID_INDEX(u->unit.current_weapon_index, MAXIMUM_WEAPONS_PER_UNIT)
			? u->unit.weapon_object_indices[u->unit.current_weapon_index] : NONE;
		struct weapon_datum *w = cur_w != NONE ? weapon_try_and_get(cur_w) : NULL;
		if (w)
		{
			lua_pushinteger(L, (lua_Integer)w->weapon.magazines[0].rounds_loaded);
			lua_pushinteger(L, (lua_Integer)w->weapon.magazines[0].rounds_total);
			return 2;
		}
	}
	lua_pushinteger(L, 0);
	lua_pushinteger(L, 0);
	return 2;
}

static int l_player_set_ammo(lua_State *L)
{
	short slot = studio_check_player_slot(L, 1);
	int clip = lua_isnumber(L, 2) ? (int)lua_tointeger(L, 2) : -1;
	int res = lua_isnumber(L, 3) ? (int)lua_tointeger(L, 3) : -1;
	struct unit_datum *u = studio_unit_for_slot(slot, NULL);
	if (u)
	{
		long cur_w = VALID_INDEX(u->unit.current_weapon_index, MAXIMUM_WEAPONS_PER_UNIT)
			? u->unit.weapon_object_indices[u->unit.current_weapon_index] : NONE;
		struct weapon_datum *w = cur_w != NONE ? weapon_try_and_get(cur_w) : NULL;
		if (w)
		{
			if (clip >= 0) w->weapon.magazines[0].rounds_loaded = (short)clip;
			if (res >= 0) w->weapon.magazines[0].rounds_total = (short)res;
		}
	}
	return 0;
}

static int l_player_give_grenades(lua_State *L)
{
	short slot = studio_check_player_slot(L, 1);
	int frags = (int)luaL_optinteger(L, 2, -1);
	int plasmas = (int)luaL_optinteger(L, 3, -1);
	struct unit_datum *u = studio_unit_for_slot(slot, NULL);
	if (u)
	{
		if (frags >= 0) u->unit.grenade_counts[_unit_grenade_human_fragmentation] = (char)PIN(frags, 0, 8);
		if (plasmas >= 0) u->unit.grenade_counts[_unit_grenade_covenant_plasma] = (char)PIN(plasmas, 0, 8);
	}
	return 0;
}

static int l_player_active_weapon(lua_State *L)
{
	short slot = studio_check_player_slot(L, 1);
	struct unit_datum *u = studio_unit_for_slot(slot, NULL);
	if (u && VALID_INDEX(u->unit.current_weapon_index, MAXIMUM_WEAPONS_PER_UNIT))
	{
		long cur_w = u->unit.weapon_object_indices[u->unit.current_weapon_index];
		struct object_datum *wo = cur_w != NONE ? object_try_and_get(cur_w) : NULL;
		if (wo)
		{
			char const *tn = tag_get_name(wo->definition_index);
			lua_pushstring(L, tn ? tn : "");
			return 1;
		}
	}
	lua_pushstring(L, "");
	return 1;
}

static int l_player_kill(lua_State *L)
{
	short slot = studio_check_player_slot(L, 1);
	struct player_datum *p = NULL;
	struct unit_datum *u = studio_unit_for_slot(slot, &p);
	if (u && p && p->unit_index != NONE)
		object_deplete_body(p->unit_index);
	return 0;
}

static int l_player_freeze(lua_State *L)
{
	short slot = studio_check_player_slot(L, 1);
	boolean frz = lua_toboolean(L, 2) != 0;
	boolean invincible = lua_isnoneornil(L, 3) ? TRUE : (lua_toboolean(L, 3) != 0);
	real dm, mm;
	int hs, av, ap, nt, old_f;
	struct player_datum *p = NULL;
	struct unit_datum *u = studio_unit_for_slot(slot, &p);

	studio_host_get_player_trait(slot, &dm, &mm, &hs, &av, &ap, &nt, &old_f);
	studio_host_set_player_trait(slot, dm, mm, hs, av, ap, nt, frz ? (invincible ? 2 : 1) : 0);
	if (u && p && p->unit_index != NONE)
	{
		SET_FLAG(u->object.damage_flags, _object_cannot_take_damage_bit, frz && invincible);
		unit_scripting_suspended(p->unit_index, frz);
	}
	return 0;
}

static int l_player_exit_vehicle(lua_State *L)
{
	short slot = studio_check_player_slot(L, 1);
	struct player_datum *p = NULL;
	struct unit_datum *u = studio_unit_for_slot(slot, &p);
	if (u && p && p->unit_index != NONE && u->object.parent_object_index != NONE)
		unit_exit_seat_end(p->unit_index);
	return 0;
}

static int l_player_enter_vehicle(lua_State *L)
{
	short slot = studio_check_player_slot(L, 1);
	long veh = studio_arg_object_id(L, 2);
	short seat = (short)luaL_optinteger(L, 3, 0);
	struct player_datum *p = NULL;
	struct unit_datum *u = studio_unit_for_slot(slot, &p);
	struct unit_datum *vunit = veh != NONE ? unit_try_and_get(veh) : NULL;
	boolean ok = FALSE;

	if (u && p && p->unit_index != NONE && vunit && seat >= 0)
	{
		struct unit_definition const *vd = unit_definition_get(vunit->definition_index);
		if (vd && seat < vd->unit.seats.count)
			ok = unit_enter_seat(p->unit_index, veh, seat);
	}
	lua_pushboolean(L, ok);
	return 1;
}

static int l_player_vehicle(lua_State *L)
{
	short slot = studio_check_player_slot(L, 1);
	struct unit_datum *u = studio_unit_for_slot(slot, NULL);
	if (!u || u->object.parent_object_index == NONE || u->unit.parent_seat_index == NONE)
	{
		lua_pushnil(L);
		return 1;
	}
	studio_push_object(L, u->object.parent_object_index);
	return 1;
}

static int l_player_seat(lua_State *L)
{
	short slot = studio_check_player_slot(L, 1);
	struct unit_datum *u = studio_unit_for_slot(slot, NULL);
	if (!u || u->object.parent_object_index == NONE || u->unit.parent_seat_index == NONE)
	{
		lua_pushnil(L);
		return 1;
	}
	lua_pushinteger(L, (lua_Integer)u->unit.parent_seat_index);
	return 1;
}

static int l_player_is_crouching(lua_State *L)
{
	short slot = studio_check_player_slot(L, 1);
	struct player_datum *p = NULL;
	struct unit_datum *u = studio_unit_for_slot(slot, &p);
	struct biped_datum *b = (u && p && u->object.type == _object_type_biped) ? biped_try_and_get(p->unit_index) : NULL;
	boolean crouching = FALSE;
	if (u)
		crouching = (b && b->biped.crouch > 0.5f) || TEST_FLAG(u->unit.control_flags, _unit_control_crouch_modifier_bit);
	lua_pushboolean(L, crouching ? 1 : 0);
	return 1;
}

static int l_player_is_airborne(lua_State *L)
{
	short slot = studio_check_player_slot(L, 1);
	struct player_datum *p = NULL;
	struct unit_datum *u = studio_unit_for_slot(slot, &p);
	struct biped_datum *b = (u && p && u->object.type == _object_type_biped) ? biped_try_and_get(p->unit_index) : NULL;
	lua_pushboolean(L, (b && TEST_FLAG(b->biped.flags, _biped_airborne_bit)) ? 1 : 0);
	return 1;
}

static int l_player_ping(lua_State *L)
{
	short slot = studio_check_player_slot(L, 1);
	long ms = VALID_INDEX(slot, HALO_PORT_MAXIMUM_NETWORK_PLAYERS) ? latency_meter_player_ping(slot) : NONE;
	lua_pushinteger(L, (lua_Integer)(ms >= 0 ? ms : 0));
	return 1;
}

static int l_player_respawn(lua_State *L)
{
	short slot = studio_check_player_slot(L, 1);
	struct player_datum *p = distributed_player(slot);
	if (p && !p->quit_out_of_game)
	{
		if (p->unit_index != NONE && object_try_and_get(p->unit_index))
			object_deplete_body(p->unit_index);
		p->respawn_timer = 0;
		p->respawn_penalty = 0;
	}
	return 0;
}

static int l_player_set_respawn_time(lua_State *L)
{
	short slot = studio_check_player_slot(L, 1);
	lua_Number sec = luaL_checknumber(L, 2);
	struct player_datum *p = distributed_player(slot);
	if (p && !p->quit_out_of_game && studio_finite_f((real)sec))
	{
		long ticks = (long)(sec * (lua_Number)TICKS_PER_SECOND + 0.5);
		p->respawn_timer = PIN(ticks, 0L, 300L * TICKS_PER_SECOND);
	}
	return 0;
}

static int l_player_hud_text(lua_State *L)
{
	short slot = studio_check_player_slot(L, 1);
	char const *txt = luaL_optstring(L, 2, "");
	network_studio_fx_set_hud_text(slot, txt);
	return 0;
}

static int l_player_chat(lua_State *L)
{
	short slot = studio_check_player_slot(L, 1);
	char const *txt = luaL_checkstring(L, 2);
	long p_idx = studio_host_player_by_slot(slot);
	if (p_idx != NONE)
		network_chat_host_notice_player(p_idx, txt);
	return 0;
}

static int l_player_play_sound(lua_State *L)
{
	short slot = studio_check_player_slot(L, 1);
	char const *tag = luaL_optstring(L, 2, "");
	long snd = tag[0] ? studio_host_resolve_tag("sound", tag) : NONE;
	lua_pushboolean(L, network_studio_fx_emit_player_sound(slot, snd));
	return 1;
}

static int l_player_screen_flash(lua_State *L)
{
	short slot = studio_check_player_slot(L, 1);
	real r = (real)luaL_optnumber(L, 2, 1.0);
	real g = (real)luaL_optnumber(L, 3, 1.0);
	real b = (real)luaL_optnumber(L, 4, 1.0);
	real a = (real)luaL_optnumber(L, 5, 0.8);
	real sec = (real)luaL_optnumber(L, 6, 0.4);
	network_studio_fx_flash_screen(slot, r, g, b, a, (short)MAX(1, (int)(sec * TICKS_PER_SECOND)));
	return 0;
}

static int l_player_set_scale(lua_State *L)
{
	short slot = studio_check_player_slot(L, 1);
	real sc = (real)luaL_checknumber(L, 2);
	long cur_def = NONE;
	real cur_yaw = 0.0f;
	byte cur_flags = 0;

	network_studio_fx_get_player_entity(slot, &cur_def, &cur_yaw, &cur_flags, NULL);
	network_studio_fx_set_player_entity(slot, cur_def, cur_yaw, cur_flags, sc);
	return 0;
}

static int l_player_set_camera(lua_State *L)
{
	short slot = studio_check_player_slot(L, 1);
	char const *mode = luaL_checkstring(L, 2);
	long cur_def = NONE;
	real cur_yaw = 0.0f, cur_scale = 1.0f;
	byte cur_flags = 0;

	network_studio_fx_get_player_entity(slot, &cur_def, &cur_yaw, &cur_flags, &cur_scale);
	if (strcmp(mode, "third_person") == 0)
		cur_flags |= STUDIO_ENTITY_FLAG_THIRD_PERSON;
	else
		cur_flags &= (byte)~STUDIO_ENTITY_FLAG_THIRD_PERSON;
	network_studio_fx_set_player_entity(slot, cur_def, cur_yaw, cur_flags, cur_scale);
	return 0;
}

static int l_player_set_model(lua_State *L)
{
	short slot = studio_check_player_slot(L, 1);
	char const *tag = luaL_optstring(L, 2, "");
	long def = tag[0] ? studio_host_resolve_tag("scenery", tag) : NONE;
	long cur_def = NONE;
	real cur_yaw = 0.0f, cur_scale = 1.0f;
	byte cur_flags = 0;

	if (tag[0] && def == NONE)
	{
		lua_pushboolean(L, 0);
		return 1;
	}

	network_studio_fx_get_player_entity(slot, &cur_def, &cur_yaw, &cur_flags, &cur_scale);
	if (!tag[0])
	{
		cur_def = NONE;
		cur_flags &= (byte)~(STUDIO_ENTITY_FLAG_DISGUISED | STUDIO_ENTITY_FLAG_LOCKED | STUDIO_ENTITY_FLAG_HIDE_WEAPONS);
	}
	else
	{
		cur_flags |= (byte)(STUDIO_ENTITY_FLAG_DISGUISED | STUDIO_ENTITY_FLAG_HIDE_WEAPONS);
		cur_def = def;
	}
	if (lua_istable(L, 3))
	{
		lua_getfield(L, 3, "locked");
		if (!lua_isnil(L, -1))
		{
			if (lua_toboolean(L, -1)) cur_flags |= STUDIO_ENTITY_FLAG_LOCKED;
			else cur_flags &= (byte)~STUDIO_ENTITY_FLAG_LOCKED;
		}
		lua_pop(L, 1);
		lua_getfield(L, 3, "yaw");
		if (lua_isnumber(L, -1)) cur_yaw = (real)lua_tonumber(L, -1);
		lua_pop(L, 1);
		lua_getfield(L, 3, "slope_align");
		if (!lua_isnil(L, -1))
		{
			if (lua_toboolean(L, -1)) cur_flags |= STUDIO_ENTITY_FLAG_SLOPE_ALIGN;
			else cur_flags &= (byte)~STUDIO_ENTITY_FLAG_SLOPE_ALIGN;
		}
		lua_pop(L, 1);
		lua_getfield(L, 3, "third_person");
		if (!lua_isnil(L, -1))
		{
			if (lua_toboolean(L, -1)) cur_flags |= STUDIO_ENTITY_FLAG_THIRD_PERSON;
			else cur_flags &= (byte)~STUDIO_ENTITY_FLAG_THIRD_PERSON;
		}
		lua_pop(L, 1);
		lua_getfield(L, 3, "hide_weapons");
		if (!lua_isnil(L, -1))
		{
			if (lua_toboolean(L, -1)) cur_flags |= STUDIO_ENTITY_FLAG_HIDE_WEAPONS;
			else cur_flags &= (byte)~STUDIO_ENTITY_FLAG_HIDE_WEAPONS;
		}
		lua_pop(L, 1);
		lua_getfield(L, 3, "scale");
		if (lua_isnumber(L, -1)) cur_scale = (real)lua_tonumber(L, -1);
		lua_pop(L, 1);
	}
	network_studio_fx_set_player_entity(slot, cur_def, cur_yaw, cur_flags, cur_scale);
	lua_pushboolean(L, cur_def != NONE);
	return 1;
}

static int l_player_clear_model(lua_State *L)
{
	short slot = studio_check_player_slot(L, 1);
	network_studio_fx_clear_player_entity(slot);
	return 0;
}

static int l_player_set_damage_mult(lua_State *L)
{
	short slot = studio_check_player_slot(L, 1);
	real v = (real)luaL_checknumber(L, 2);
	real dm, mm;
	int hs, av, ap, nt, fr;
	studio_host_get_player_trait(slot, &dm, &mm, &hs, &av, &ap, &nt, &fr);
	studio_host_set_player_trait(slot, v, mm, hs, av, ap, nt, fr);
	return 0;
}

static int l_player_set_melee_mult(lua_State *L)
{
	short slot = studio_check_player_slot(L, 1);
	real v = (real)luaL_checknumber(L, 2);
	real dm, mm;
	int hs, av, ap, nt, fr;
	studio_host_get_player_trait(slot, &dm, &mm, &hs, &av, &ap, &nt, &fr);
	studio_host_set_player_trait(slot, dm, v, hs, av, ap, nt, fr);
	return 0;
}

static int l_player_set_headshot_instakill(lua_State *L)
{
	short slot = studio_check_player_slot(L, 1);
	int b = lua_toboolean(L, 2) ? 1 : 0;
	real dm, mm;
	int hs, av, ap, nt, fr;
	studio_host_get_player_trait(slot, &dm, &mm, &hs, &av, &ap, &nt, &fr);
	studio_host_set_player_trait(slot, dm, mm, b, av, ap, nt, fr);
	return 0;
}

static int l_player_set_allow_vehicles(lua_State *L)
{
	short slot = studio_check_player_slot(L, 1);
	int b = lua_toboolean(L, 2) ? 1 : 0;
	real dm, mm;
	int hs, av, ap, nt, fr;
	studio_host_get_player_trait(slot, &dm, &mm, &hs, &av, &ap, &nt, &fr);
	studio_host_set_player_trait(slot, dm, mm, hs, b, ap, nt, fr);
	return 0;
}

static int l_player_set_allow_pickups(lua_State *L)
{
	short slot = studio_check_player_slot(L, 1);
	int b = lua_toboolean(L, 2) ? 1 : 0;
	real dm, mm;
	int hs, av, ap, nt, fr;
	studio_host_get_player_trait(slot, &dm, &mm, &hs, &av, &ap, &nt, &fr);
	studio_host_set_player_trait(slot, dm, mm, hs, av, b, nt, fr);
	return 0;
}

static int l_player_set_nav_target(lua_State *L)
{
	short slot = studio_check_player_slot(L, 1);
	int b = lua_toboolean(L, 2) ? 1 : 0;
	real dm, mm;
	int hs, av, ap, nt, fr;
	studio_host_get_player_trait(slot, &dm, &mm, &hs, &av, &ap, &nt, &fr);
	studio_host_set_player_trait(slot, dm, mm, hs, av, ap, b, fr);
	return 0;
}

static int l_player_set_walk_locked(lua_State *L)
{
	short slot = studio_check_player_slot(L, 1);
	boolean locked = lua_toboolean(L, 2) != 0;
	struct unit_datum *u = studio_unit_for_slot(slot, NULL);
	if (u)
	{
		SET_FLAG(u->object.damage_flags, _object_walking_inhibited_bit, locked);
		if (locked)
		{
			u->object.translational_velocity.i = 0.0f;
			u->object.translational_velocity.j = 0.0f;
		}
	}
	return 0;
}

static int l_player_get_prop_model(lua_State *L)
{
	short slot = studio_check_player_slot(L, 1);
	long def = NONE;
	byte flags = 0;
	network_studio_fx_get_player_entity(slot, &def, NULL, &flags, NULL);
	if ((flags & STUDIO_ENTITY_FLAG_DISGUISED) && def != NONE)
	{
		char name[64];
		network_studio_fx_catalog_name(def, name, sizeof(name));
		lua_pushstring(L, tag_get_name(def) ? tag_get_name(def) : name);
		lua_pushnumber(L, (lua_Number)network_studio_fx_def_radius(def));
		return 2;
	}
	lua_pushnil(L);
	return 1;
}

/* ---------- studio / world / map / match / bots / storage C API ---------- */

static int l_studio_log(lua_State *L)
{
	char const *msg = luaL_checkstring(L, 1);
	platform_log("[studio_lua] %s", msg);
	return 0;
}

static int l_studio_remap(lua_State *L)
{
	char const *cat = luaL_checkstring(L, 1);
	char const *from = luaL_checkstring(L, 2);
	char const *to = luaL_checkstring(L, 3);
	studio_host_add_remap(cat, from, to);
	return 0;
}

static int l_studio_set_cheat(lua_State *L)
{
	char const *name = luaL_checkstring(L, 1);
	int val = lua_isboolean(L, 2) ? (lua_toboolean(L, 2) ? 1 : 0) : (int)luaL_checkinteger(L, 2);
	studio_host_set_cheat(name, val);
	return 0;
}

static int l_world_players(lua_State *L)
{
	struct data_iterator it;
	struct player_datum *player;
	int n = 1;

	lua_newtable(L);
	data_iterator_new(&it, player_data);
	while ((player = (struct player_datum *)data_iterator_next(&it)) != NULL)
	{
		if (player->quit_out_of_game)
			continue;
		studio_push_player(L, it.datum_index);
		if (!lua_isnil(L, -1))
			lua_rawseti(L, -2, n++);
		else
			lua_pop(L, 1);
	}
	return 1;
}

static int l_world_player(lua_State *L)
{
	short slot = (short)luaL_checkinteger(L, 1);
	studio_push_player_by_slot(L, slot);
	return 1;
}

static int l_world_spawn(lua_State *L)
{
	char const *tag = luaL_checkstring(L, 1);
	real x = (real)luaL_checknumber(L, 2);
	real y = (real)luaL_checknumber(L, 3);
	real z = (real)luaL_checknumber(L, 4);
	long def;
	struct object_placement_data placement;
	long obj;

	if (!studio_coord_ok(x, y, z) || g_lua.spawns_this_tick >= STUDIO_LUA_MAX_SPAWNS_PER_TICK)
	{
		lua_pushnil(L);
		return 1;
	}
	studio_spawned_prune();
	if (g_lua.spawned_count >= STUDIO_LUA_MAX_SPAWNED_OBJS)
	{
		lua_pushnil(L);
		return 1;
	}
	def = studio_host_resolve_tag("object", tag);
	if (def == NONE)
	{
		lua_pushnil(L);
		return 1;
	}
	object_placement_data_new(&placement, def, NONE);
	placement.position.x = x;
	placement.position.y = y;
	placement.position.z = z;
	obj = object_new(&placement);
	if (obj == NONE)
	{
		lua_pushnil(L);
	}
	else
	{
		g_lua.spawns_this_tick++;
		studio_spawned_add(obj);
		lua_pushinteger(L, (lua_Integer)obj);
	}
	return 1;
}

static int l_world_delete(lua_State *L)
{
	long obj = studio_arg_object_id(L, 1);

	/* Restrict deletion strictly to objects spawned by Lua world.spawn(). */
	if (obj != NONE && studio_spawned_remove_if_owned(obj) && object_try_and_get(obj))
		object_delete(obj);
	return 0;
}

static int l_world_object(lua_State *L)
{
	long id = studio_arg_object_id(L, 1);
	studio_push_object(L, id);
	return 1;
}

static int l_world_objects_in_radius(lua_State *L)
{
	real cx = (real)luaL_checknumber(L, 1);
	real cy = (real)luaL_checknumber(L, 2);
	real cz = (real)luaL_checknumber(L, 3);
	real radius = (real)luaL_checknumber(L, 4);
	char const *filter = luaL_optstring(L, 5, NULL);
	struct object_iterator it;
	struct object_datum *obj;
	real r2;
	int n = 1;

	lua_newtable(L);
	if (!studio_coord_ok(cx, cy, cz) || !studio_finite_f(radius) || radius <= 0.0f)
		return 1;
	if (radius > 500.0f)
		radius = 500.0f;
	r2 = radius * radius;
	object_iterator_new(&it, _object_mask_all, 0);
	while ((obj = (struct object_datum *)object_iterator_next(&it)) != NULL)
	{
		real dx = obj->object.position.x - cx;
		real dy = obj->object.position.y - cy;
		real dz = obj->object.position.z - cz;
		if ((dx * dx + dy * dy + dz * dz) > r2)
			continue;
		if (filter && filter[0] && strcmp(studio_object_type_name(obj->object.type), filter) != 0)
			continue;
		studio_push_object(L, it.index);
		if (!lua_isnil(L, -1))
		{
			lua_rawseti(L, -2, n++);
			if (n > 128)
				break;
		}
		else
		{
			lua_pop(L, 1);
		}
	}
	return 1;
}

static int l_world_spawn_prop(lua_State *L)
{
	char const *tag = luaL_checkstring(L, 1);
	real_point3d pos;
	real yaw, scale;
	long def;
	int slot;

	pos.x = (real)luaL_checknumber(L, 2);
	pos.y = (real)luaL_checknumber(L, 3);
	pos.z = (real)luaL_checknumber(L, 4);
	yaw = (real)luaL_optnumber(L, 5, 0.0);
	scale = (real)luaL_optnumber(L, 6, 1.0);
	if (!studio_coord_ok(pos.x, pos.y, pos.z) || !studio_finite_f(yaw) || !studio_finite_f(scale))
	{
		lua_pushnil(L);
		return 1;
	}
	def = studio_host_resolve_tag("scenery", tag);
	if (def == NONE)
	{
		lua_pushnil(L);
		return 1;
	}
	slot = network_studio_fx_set_forge_prop(-1, def, &pos, yaw, scale);
	if (slot < 0) lua_pushnil(L);
	else lua_pushinteger(L, (lua_Integer)slot);
	return 1;
}

static int l_world_delete_prop(lua_State *L)
{
	short fslot = (short)luaL_checkinteger(L, 1);
	network_studio_fx_set_forge_prop(fslot, NONE, NULL, 0.0f, 1.0f);
	return 0;
}

static int l_world_clear_props(lua_State *L)
{
	(void)L;
	network_studio_fx_clear_forge_props();
	return 0;
}

static int l_world_raycast(lua_State *L)
{
	real_point3d origin;
	real_vector3d ray;
	real dist;
	long ignore_obj = NONE;
	struct collision_result hit;
	unsigned long flags = FLAG(_collision_test_structure_bit) | FLAG(_collision_test_objects_bit) |
		FLAG(_collision_test_objects_bipeds_bit) | FLAG(_collision_test_objects_vehicles_bit) |
		FLAG(_collision_test_objects_scenery_bit) | FLAG(_collision_test_objects_equipment_bit) |
		FLAG(_collision_test_objects_weapons_bit);

	origin.x = (real)luaL_checknumber(L, 1);
	origin.y = (real)luaL_checknumber(L, 2);
	origin.z = (real)luaL_checknumber(L, 3);
	ray.i = (real)luaL_checknumber(L, 4);
	ray.j = (real)luaL_checknumber(L, 5);
	ray.k = (real)luaL_checknumber(L, 6);
	dist = (real)luaL_optnumber(L, 7, 50.0);
	if (!studio_coord_ok(origin.x, origin.y, origin.z) ||
		!studio_finite_f(ray.i) || !studio_finite_f(ray.j) || !studio_finite_f(ray.k) ||
		!studio_finite_f(dist))
	{
		lua_pushnil(L);
		return 1;
	}
	dist = PIN(dist, 0.1f, 200.0f);
	if (!lua_isnil(L, 8))
	{
		short slot = (short)lua_tointeger(L, 8);
		struct player_datum *p = distributed_player(slot);
		if (p) ignore_obj = p->unit_index;
	}
	if (normalize3d(&ray) <= 0.0001f)
	{
		lua_pushnil(L);
		return 1;
	}
	scale_vector3d(&ray, dist, &ray);
	if (!collision_test_vector(flags, &origin, &ray, ignore_obj, &hit))
	{
		lua_pushnil(L);
		return 1;
	}

	lua_newtable(L);
	lua_pushboolean(L, 1); lua_setfield(L, -2, "hit");
	lua_pushnumber(L, (lua_Number)hit.point.x); lua_setfield(L, -2, "x");
	lua_pushnumber(L, (lua_Number)hit.point.y); lua_setfield(L, -2, "y");
	lua_pushnumber(L, (lua_Number)hit.point.z); lua_setfield(L, -2, "z");
	lua_pushnumber(L, (lua_Number)hit.plane.n.i); lua_setfield(L, -2, "nx");
	lua_pushnumber(L, (lua_Number)hit.plane.n.j); lua_setfield(L, -2, "ny");
	lua_pushnumber(L, (lua_Number)hit.plane.n.k); lua_setfield(L, -2, "nz");
	lua_pushnumber(L, (lua_Number)(hit.t * dist)); lua_setfield(L, -2, "dist");
	if (hit.type == _collision_result_object && hit.object_index != NONE)
	{
		struct object_datum *ho = object_try_and_get(hit.object_index);
		lua_pushinteger(L, (lua_Integer)hit.object_index);
		lua_setfield(L, -2, "obj");
		if (ho)
		{
			char const *tn = tag_get_name(ho->definition_index);
			lua_pushstring(L, tn ? tn : "");
			lua_setfield(L, -2, "tag");
		}
	}
	return 1;
}

static int l_world_navpoint(lua_State *L)
{
	short nav_slot = (short)luaL_checkinteger(L, 1);
	byte team_mask = 0xFF;
	short nav_type = 0;
	byte target_slot = NO_PLAYER;
	signed char forge_slot = NONE;
	real_point3d pos;

	csmemset(&pos, 0, sizeof(pos));
	if (lua_isuserdata(L, 2))
		target_slot = (byte)studio_check_player_slot(L, 2);
	else if (lua_isnumber(L, 2))
		forge_slot = (signed char)lua_tointeger(L, 2);

	if (lua_istable(L, 3))
	{
		lua_getfield(L, 3, "team");
		if (lua_isstring(L, -1))
		{
			char const *ts = lua_tostring(L, -1);
			if (strcmp(ts, "red") == 0) team_mask = 1;
			else if (strcmp(ts, "blue") == 0) team_mask = 2;
		}
		else if (lua_isnumber(L, -1))
		{
			int t = (int)lua_tointeger(L, -1);
			team_mask = (t == 0) ? 1 : ((t == 1) ? 2 : 0xFF);
		}
		lua_pop(L, 1);
		lua_getfield(L, 3, "icon");
		if (lua_isnumber(L, -1)) nav_type = (short)lua_tointeger(L, -1);
		lua_pop(L, 1);
	}
	network_studio_fx_set_navpoint(nav_slot, TRUE, team_mask, nav_type, target_slot, forge_slot, &pos);
	return 0;
}

static int l_world_clear_navpoint(lua_State *L)
{
	short nav_slot = (short)luaL_checkinteger(L, 1);
	network_studio_fx_set_navpoint(nav_slot, FALSE, 0, 0, NO_PLAYER, NONE, NULL);
	return 0;
}

static int l_world_play_sound(lua_State *L)
{
	char const *tag = luaL_checkstring(L, 1);
	long snd = studio_host_resolve_tag("sound", tag);
	boolean spatial = FALSE;
	real_point3d pos;

	csmemset(&pos, 0, sizeof(pos));
	if (lua_isnumber(L, 2) && lua_isnumber(L, 3) && lua_isnumber(L, 4))
	{
		pos.x = (real)lua_tonumber(L, 2);
		pos.y = (real)lua_tonumber(L, 3);
		pos.z = (real)lua_tonumber(L, 4);
		if (!studio_coord_ok(pos.x, pos.y, pos.z))
			return 0;
		spatial = TRUE;
	}
	if (snd != NONE)
		network_studio_fx_play_world_sound(NONE, spatial, &pos, snd);
	return 0;
}

static int l_world_set_gravity(lua_State *L)
{
	real mult = (real)luaL_checknumber(L, 1);
	if (!studio_finite_f(mult))
		return 0;
	global_gravity = 0.0035651792f * PIN(mult, 0.05f, 4.0f);
	return 0;
}

static int l_world_aoe_damage(lua_State *L)
{
	real_point3d pt;
	real radius = (real)luaL_checknumber(L, 4);
	real scale = (real)luaL_checknumber(L, 5);
	short owner_slot = lua_isnumber(L, 6) ? (short)lua_tointeger(L, 6) : NONE;
	struct data_iterator it;
	struct player_datum *player;

	pt.x = (real)luaL_checknumber(L, 1);
	pt.y = (real)luaL_checknumber(L, 2);
	pt.z = (real)luaL_checknumber(L, 3);
	if (!studio_coord_ok(pt.x, pt.y, pt.z) || !studio_finite_f(radius) || !studio_finite_f(scale))
		return 0;
	radius = PIN(radius, 0.1f, 100.0f);
	scale = PIN(scale, 0.0f, 100.0f);

	data_iterator_new(&it, player_data);
	while ((player = (struct player_datum *)data_iterator_next(&it)) != NULL)
	{
		struct unit_datum *u;
		real dx, dy, dz, d2;
		if (player->quit_out_of_game || player->unit_index == NONE)
			continue;
		u = unit_try_and_get(player->unit_index);
		if (!u || TEST_FLAG(u->object.damage_flags, _object_dead_bit) ||
			TEST_FLAG(u->object.damage_flags, _object_cannot_take_damage_bit))
			continue;
		dx = u->object.position.x - pt.x;
		dy = u->object.position.y - pt.y;
		dz = u->object.position.z - pt.z;
		d2 = dx * dx + dy * dy + dz * dz;
		if (d2 <= radius * radius)
		{
			real falloff = 1.0f - (real)sqrt((double)d2) / MAX(0.5f, radius);
			real dmg = MAX(0.0f, scale * falloff);
			u->object.shield_vitality -= dmg;
			if (u->object.shield_vitality < 0.0f)
			{
				u->object.body_vitality += u->object.shield_vitality;
				u->object.shield_vitality = 0.0f;
				SET_FLAG(u->object.damage_flags, _object_shield_depleted_bit, TRUE);
			}
			if (u->object.body_vitality <= 0.0f)
				object_deplete_body(player->unit_index);
			(void)owner_slot;
		}
	}
	return 0;
}

static int l_map_name(lua_State *L)
{
	char const *m = cache_file_loaded_map_name();
	lua_pushstring(L, m ? tag_name_strip_path(m) : "unknown");
	return 1;
}

static int l_map_anchor(lua_State *L)
{
	char const *name = luaL_checkstring(L, 1);
	real_point3d pt;
	studio_host_resolve_anchor(name, &pt);
	lua_pushnumber(L, (lua_Number)pt.x);
	lua_pushnumber(L, (lua_Number)pt.y);
	lua_pushnumber(L, (lua_Number)pt.z);
	return 3;
}

static int l_map_spawns(lua_State *L)
{
	struct scenario *scnr = global_scenario_get();
	long i;

	lua_newtable(L);
	if (!scnr)
		return 1;
	for (i = 0; i < scnr->players.count; i++)
	{
		struct player_starting_location *sp = TAG_BLOCK_GET_ELEMENT(
			&scnr->players, i, struct player_starting_location);
		lua_newtable(L);
		lua_pushnumber(L, (lua_Number)sp->position.x); lua_setfield(L, -2, "x");
		lua_pushnumber(L, (lua_Number)sp->position.y); lua_setfield(L, -2, "y");
		lua_pushnumber(L, (lua_Number)sp->position.z); lua_setfield(L, -2, "z");
		lua_pushinteger(L, (lua_Integer)sp->team_index); lua_setfield(L, -2, "team");
		lua_rawseti(L, -2, (lua_Integer)(i + 1));
	}
	return 1;
}

static int l_map_scenery_catalog(lua_State *L)
{
	char const *wl = luaL_optstring(L, 1, "");
	char const *bl = luaL_optstring(L, 2, "");
	int count, i;

	if (wl[0] || bl[0])
	{
		network_studio_fx_set_filters(wl, bl);
		network_studio_fx_initialize_for_new_map();
	}
	count = network_studio_fx_catalog_count();
	lua_newtable(L);
	for (i = 0; i < count; i++)
	{
		long def = network_studio_fx_catalog_tag(i);
		char short_name[64];
		network_studio_fx_catalog_name(def, short_name, sizeof(short_name));
		lua_newtable(L);
		lua_pushstring(L, tag_get_name(def) ? tag_get_name(def) : short_name);
		lua_setfield(L, -2, "tag");
		lua_pushstring(L, short_name);
		lua_setfield(L, -2, "label");
		lua_pushnumber(L, (lua_Number)network_studio_fx_def_radius(def));
		lua_setfield(L, -2, "radius");
		lua_rawseti(L, -2, (lua_Integer)(i + 1));
	}
	return 1;
}

static int l_match_broadcast(lua_State *L)
{
	char const *msg = luaL_checkstring(L, 1);
	network_chat_host_notice_player(NONE, msg);
	return 0;
}

static int l_match_set_timer(lua_State *L)
{
	real sec = (real)luaL_checknumber(L, 1);
	boolean paused = FALSE;
	real warn = 10.0f;

	if (lua_istable(L, 2))
	{
		lua_getfield(L, 2, "paused");
		paused = lua_toboolean(L, -1) != 0;
		lua_pop(L, 1);
		lua_getfield(L, 2, "warn");
		if (lua_isnumber(L, -1)) warn = (real)lua_tonumber(L, -1);
		lua_pop(L, 1);
	}
	network_studio_fx_set_timer(TRUE, paused, (short)MAX(0, (int)(sec * TICKS_PER_SECOND)),
		(short)MAX(0, (int)(warn * TICKS_PER_SECOND)));
	return 0;
}

static int l_match_clear_timer(lua_State *L)
{
	(void)L;
	network_studio_fx_set_timer(FALSE, FALSE, 0, 0);
	return 0;
}

static int l_match_end_round(lua_State *L)
{
	long team = (long)luaL_optinteger(L, 1, -1);
	char const *reason = luaL_optstring(L, 2, "");
	studio_host_end_round(team, reason);
	return 0;
}

static int l_match_end_game(lua_State *L)
{
	(void)L;
	game_engine_end_game();
	return 0;
}

static int l_match_swap_teams(lua_State *L)
{
	(void)L;
	studio_host_swap_teams();
	return 0;
}

static int l_match_tick(lua_State *L)
{
	lua_pushinteger(L, (lua_Integer)g_lua.current_tick);
	return 1;
}

static int l_match_seconds(lua_State *L)
{
	lua_pushnumber(L, (lua_Number)g_lua.current_tick / (lua_Number)TICKS_PER_SECOND);
	return 1;
}

static int l_match_score_limit(lua_State *L)
{
	lua_pushinteger(L, (lua_Integer)game_engine_get_variant()->universal_variant.score_to_win);
	return 1;
}

static int l_match_base_engine(lua_State *L)
{
	switch (game_engine_get_variant()->game_engine_index)
	{
	case game_engine_slayer: lua_pushstring(L, "slayer"); break;
	case game_engine_ctf: lua_pushstring(L, "ctf"); break;
	case game_engine_oddball: lua_pushstring(L, "oddball"); break;
	case game_engine_king: lua_pushstring(L, "king"); break;
	case game_engine_race: lua_pushstring(L, "race"); break;
	default: lua_pushstring(L, "none"); break;
	}
	return 1;
}

static int l_match_team_score(lua_State *L)
{
	long team = (long)luaL_checkinteger(L, 1);
	if (team != 0 && team != 1)
	{
		lua_pushinteger(L, 0);
		return 1;
	}
	lua_pushinteger(L, (lua_Integer)game_engine_get_team_score(team));
	return 1;
}

static int l_bots_wanted_count(lua_State *L)
{
	lua_pushinteger(L, (lua_Integer)bots_wanted_count());
	return 1;
}

static int l_bots_skill(lua_State *L)
{
	lua_pushinteger(L, (lua_Integer)bots_skill());
	return 1;
}

static int l_bots_teams(lua_State *L)
{
	lua_pushinteger(L, (lua_Integer)bots_teams());
	return 1;
}

static int l_bots_count(lua_State *L)
{
	struct data_iterator it;
	struct player_datum *player;
	long count = 0;

	data_iterator_new(&it, player_data);
	while ((player = (struct player_datum *)data_iterator_next(&it)) != NULL)
	{
		if (!player->quit_out_of_game && bots_machine_is_bot(player->network_player_data.machine_index))
			count++;
	}
	lua_pushinteger(L, (lua_Integer)count);
	return 1;
}

static int l_bots_is_bot(lua_State *L)
{
	short slot = (short)luaL_checkinteger(L, 1);
	struct player_datum *p = distributed_player(slot);
	lua_pushboolean(L, p && bots_machine_is_bot(p->network_player_data.machine_index));
	return 1;
}

static int l_server_command(lua_State *L)
{
	char const *cmd = luaL_checkstring(L, 1);
	boolean result = FALSE;

	if (!studio_lua_command_allowed(cmd))
	{
		studio_lua_report_error("server.command", "disallowed or invalid command");
		lua_pushboolean(L, 0);
		return 1;
	}
	if (!server_command_try(cmd, &result))
	{
		lua_pushboolean(L, 0);
		return 1;
	}
	lua_pushboolean(L, result ? 1 : 0);
	return 1;
}

static int l_storage_get(lua_State *L)
{
	char const *key = luaL_checkstring(L, 1);
	int i;

	if (!config_boolean("server.lua_allow_storage"))
	{
		lua_pushnil(L);
		return 1;
	}
	studio_storage_ensure_loaded();
	for (i = 0; i < g_lua.storage_count; i++)
	{
		if (strcmp(g_lua.storage[i].key, key) == 0)
		{
			lua_pushstring(L, g_lua.storage[i].val);
			return 1;
		}
	}
	lua_pushnil(L);
	return 1;
}

static int l_storage_set(lua_State *L)
{
	char const *key = luaL_checkstring(L, 1);
	char const *val = luaL_optstring(L, 2, "");
	char clean[192];
	int i;

	if (!config_boolean("server.lua_allow_storage") || !studio_storage_key_valid(key))
	{
		lua_pushboolean(L, 0);
		return 1;
	}
	snprintf(clean, sizeof(clean), "%s", val);
	for (i = 0; clean[i]; i++)
	{
		if (clean[i] == '\r' || clean[i] == '\n')
			clean[i] = ' ';
	}
	studio_storage_ensure_loaded();
	for (i = 0; i < g_lua.storage_count; i++)
	{
		if (strcmp(g_lua.storage[i].key, key) == 0)
		{
			snprintf(g_lua.storage[i].val, 192, "%s", clean);
			g_lua.storage_dirty = TRUE;
			lua_pushboolean(L, 1);
			return 1;
		}
	}
	if (g_lua.storage_count < STUDIO_LUA_MAX_STORAGE_KEYS)
	{
		snprintf(g_lua.storage[g_lua.storage_count].key, 48, "%s", key);
		snprintf(g_lua.storage[g_lua.storage_count].val, 192, "%s", clean);
		g_lua.storage_count++;
		g_lua.storage_dirty = TRUE;
		lua_pushboolean(L, 1);
		return 1;
	}
	lua_pushboolean(L, 0);
	return 1;
}

/* ---------- Bundled Pure-Lua stdlib & SAPP high-level compatibility ---------- */

static char const STUDIO_LUA_PRELUDE_EVENTS[] =
"studio = studio or {}\n"
"local _listeners = {}\n"
"local _next_id = 1\n"
"local _timers = {}\n"
"function studio.on(ev, fn)\n"
"  if type(ev) ~= 'string' or type(fn) ~= 'function' then return 0 end\n"
"  _listeners[ev] = _listeners[ev] or {}\n"
"  local id = _next_id\n"
"  _next_id = _next_id + 1\n"
"  _listeners[ev][id] = fn\n"
"  return id\n"
"end\n"
"function studio.off(id)\n"
"  for _, map in pairs(_listeners) do map[id] = nil end\n"
"end\n"
"timer = {}\n"
"function timer.after(sec, fn)\n"
"  local id = _next_id; _next_id = _next_id + 1\n"
"  _timers[id] = { due = match.seconds() + (sec or 0), interval = 0, fn = fn }\n"
"  return id\n"
"end\n"
"function timer.every(sec, fn)\n"
"  local id = _next_id; _next_id = _next_id + 1\n"
"  local iv = math.max(0.05, sec or 1)\n"
"  _timers[id] = { due = match.seconds() + iv, interval = iv, fn = fn }\n"
"  return id\n"
"end\n"
"function timer.cancel(id) _timers[id] = nil end\n"
"function studio._dispatch(ev, a, b, c, d)\n"
"  if ev == 'tick' then\n"
"    local now = match.seconds()\n"
"    local due = {}\n"
"    for id, t in pairs(_timers) do\n"
"      if now >= t.due then table.insert(due, id) end\n"
"    end\n"
"    for _, id in ipairs(due) do\n"
"      local t = _timers[id]\n"
"      if t then\n"
"        if t.interval > 0 then t.due = now + t.interval else _timers[id] = nil end\n"
"        t.fn()\n"
"      end\n"
"    end\n"
"  end\n"
"  local list = _listeners[ev]\n"
"  if not list then return nil end\n"
"  local fns = {}\n"
"  for _, fn in pairs(list) do table.insert(fns, fn) end\n"
"  local res = nil\n"
"  for _, fn in ipairs(fns) do\n"
"    local r = fn(a, b, c, d)\n"
"    if r ~= nil then res = r end\n"
"  end\n"
"  return res\n"
"end\n"
"function vec_dist(x1,y1,z1, x2,y2,z2)\n"
"  local dx,dy,dz = x1-x2, y1-y2, z1-z2\n"
"  return math.sqrt(dx*dx + dy*dy + dz*dz)\n"
"end\n"
"do\n"
"  local _MAX_S = 4096\n"
"  local _find, _match, _gmatch, _gsub, _rep = string.find, string.match, string.gmatch, string.gsub, string.rep\n"
"  function string.find(s, pat, init, plain)\n"
"    if type(s) == 'string' and #s > _MAX_S then error('string op limit exceeded', 2) end\n"
"    if type(pat) == 'string' and #pat > 256 then error('pattern limit exceeded', 2) end\n"
"    return _find(s, pat, init, plain)\n"
"  end\n"
"  function string.match(s, pat, init)\n"
"    if type(s) == 'string' and #s > _MAX_S then error('string op limit exceeded', 2) end\n"
"    if type(pat) == 'string' and #pat > 256 then error('pattern limit exceeded', 2) end\n"
"    return _match(s, pat, init)\n"
"  end\n"
"  function string.gmatch(s, pat, init)\n"
"    if type(s) == 'string' and #s > _MAX_S then error('string op limit exceeded', 2) end\n"
"    if type(pat) == 'string' and #pat > 256 then error('pattern limit exceeded', 2) end\n"
"    return _gmatch(s, pat, init)\n"
"  end\n"
"  function string.gsub(s, pat, repl, n)\n"
"    if type(s) == 'string' and #s > _MAX_S then error('string op limit exceeded', 2) end\n"
"    if type(pat) == 'string' and #pat > 256 then error('pattern limit exceeded', 2) end\n"
"    return _gsub(s, pat, repl, n)\n"
"  end\n"
"  function string.rep(s, n, sep)\n"
"    local sl = type(s) == 'string' and #s or 0\n"
"    local sepl = type(sep) == 'string' and #sep or 0\n"
"    local nn = tonumber(n) or 0\n"
"    if nn > 0 and (sl * nn + sepl * math.max(0, nn - 1)) > _MAX_S then error('string.rep limit exceeded', 2) end\n"
"    return _rep(s, n, sep)\n"
"  end\n"
"end\n";

static char const STUDIO_LUA_PRELUDE_SAPP[] =
"cb = {\n"
"  EVENT_JOIN = 'player_join', EVENT_LEAVE = 'player_leave',\n"
"  EVENT_SPAWN = 'player_spawn', EVENT_PRE_SPAWN = 'player_pre_spawn',\n"
"  EVENT_DIE = 'kill', EVENT_CHAT = 'chat',\n"
"  EVENT_COMMAND = 'chat', EVENT_TICK = 'tick',\n"
"  EVENT_GAME_START = 'match_start', EVENT_GAME_END = 'match_end',\n"
"  EVENT_DAMAGE_APPLICATION = 'damage_pre',\n"
"  EVENT_VEHICLE_ENTER = 'vehicle_enter', EVENT_VEHICLE_EXIT = 'vehicle_exit',\n"
"  EVENT_WEAPON_PICKUP = 'weapon_pickup', EVENT_WEAPON_DROP = 'weapon_drop',\n"
"  EVENT_WEAPON_RELOAD = 'weapon_reload', EVENT_GRENADE_THROW = 'grenade_throw',\n"
"  EVENT_PROJECTILE_IMPACT = 'projectile_impact',\n"
"  EVENT_FLAG_PICKUP = 'flag_pickup', EVENT_FLAG_SCORE = 'flag_score',\n"
"  EVENT_FLAG_RETURN = 'flag_return',\n"
"  EVENT_ODDBALL_PICKUP = 'oddball_pickup', EVENT_ODDBALL_DROP = 'oddball_drop',\n"
"  EVENT_HILL_ENTER = 'hill_enter', EVENT_HILL_EXIT = 'hill_exit',\n"
"  EVENT_RACE_LAP = 'race_lap', EVENT_TEAM_CHANGE = 'player_team_change',\n"
"  EVENT_WEAPON_FIRE = 'weapon_fire', EVENT_INPUT_EDGE = 'input_edge',\n"
"  EVENT_LETHAL_DAMAGE = 'lethal_damage'\n"
"}\n"
"function register_callback(ev, fn_name)\n"
"  studio.on(ev, function(a, b, c, d)\n"
"    local fn = _G[fn_name]\n"
"    if type(fn) ~= 'function' then return nil end\n"
"    if ev == 'kill' then\n"
"      return fn((b and b.slot + 1 or 0), (a and a.slot + 1 or 0))\n"
"    elseif ev == 'chat' then\n"
"      local r = fn((type(a) == 'userdata' and a.slot + 1 or 0), b, c, d)\n"
"      if r == false then return true end\n"
"      return false\n"
"    elseif ev == 'damage_pre' and type(a) == 'table' then\n"
"      local r = fn(a.victim and (a.victim.slot + 1) or 0, a.attacker and (a.attacker.slot + 1) or 0, 0, a.multiplier or 1)\n"
"      if r == false then a.cancel = true end\n"
"      return r\n"
"    elseif type(a) == 'userdata' and a.slot ~= nil then\n"
"      return fn(a.slot + 1, b, c, d)\n"
"    else\n"
"      return fn(a, b, c, d)\n"
"    end\n"
"  end)\n"
"end\n"
"function say(idx, msg)\n"
"  local p = world.player((idx or 1) - 1)\n"
"  if p then p:chat(tostring(msg)) end\n"
"end\n"
"rprint = say\n"
"function say_all(msg) match.broadcast(tostring(msg)) end\n"
"function cprint(msg) studio.log(tostring(msg)) end\n"
"function player_present(idx) return world.player((idx or 1) - 1) ~= nil end\n"
"function player_alive(idx)\n"
"  local p = world.player((idx or 1) - 1)\n"
"  return p ~= nil and p:alive()\n"
"end\n"
"function get_var(idx, key)\n"
"  local p = world.player((idx or 1) - 1)\n"
"  if not p then return '' end\n"
"  if key == '$name' then return p.name\n"
"  elseif key == '$team' then return p:team() == 0 and 'red' or 'blue'\n"
"  elseif key == '$score' then return tostring(p:score())\n"
"  elseif key == '$map' then return map.name()\n"
"  end\n"
"  return ''\n"
"end\n"
"function execute_command(cmd)\n"
"  if server and server.command then return server.command(tostring(cmd)) end\n"
"  return false\n"
"end\n"
"function sapp_timer(ms, fn_name, ...)\n"
"  local args = {...}\n"
"  local tid\n"
"  tid = timer.every((ms or 1000) / 1000.0, function()\n"
"    local fn = _G[fn_name]\n"
"    if type(fn) == 'function' then\n"
"      if fn(table.unpack(args)) == false then timer.cancel(tid) end\n"
"    end\n"
"  end)\n"
"  return tid\n"
"end\n"
"function spawn_object(kind, path, x, y, z, rot)\n"
"  if kind == 'scen' then return world.spawn_prop(path, x, y, z, rot or 0, 1.0) end\n"
"  return world.spawn(path, x, y, z)\n"
"end\n"
"function destroy_object(id) world.delete(id) end\n";

static int l_player_cooldown(lua_State *L)
{
	short slot = studio_check_player_slot(L, 1);
	char const *key = luaL_checkstring(L, 2);
	lua_Number sec = luaL_optnumber(L, 3, 1.0);
	long cd_ticks = (long)(sec * (lua_Number)TICKS_PER_SECOND + 0.5);
	long now = g_lua.current_tick;
	int i;

	if (cd_ticks < 0)
		cd_ticks = 0;
	for (i = 0; i < g_lua.cooldown_count; i++)
	{
		struct studio_cooldown_entry *e = &g_lua.cooldowns[i];
		if (e->slot == slot && strcmp(e->key, key) == 0)
		{
			long elapsed = now - e->last_tick;
			if (elapsed < cd_ticks)
			{
				lua_pushboolean(L, 0);
				lua_pushnumber(L, (lua_Number)(cd_ticks - elapsed) / (lua_Number)TICKS_PER_SECOND);
				return 2;
			}
			e->last_tick = now;
			lua_pushboolean(L, 1);
			lua_pushnumber(L, 0.0);
			return 2;
		}
	}
	if (g_lua.cooldown_count >= STUDIO_LUA_MAX_COOLDOWNS)
	{
		memmove(&g_lua.cooldowns[0], &g_lua.cooldowns[1],
			sizeof(g_lua.cooldowns[0]) * (STUDIO_LUA_MAX_COOLDOWNS - 1));
		g_lua.cooldown_count = STUDIO_LUA_MAX_COOLDOWNS - 1;
	}
	g_lua.cooldowns[g_lua.cooldown_count].slot = slot;
	snprintf(g_lua.cooldowns[g_lua.cooldown_count].key,
		sizeof(g_lua.cooldowns[g_lua.cooldown_count].key), "%s", key);
	g_lua.cooldowns[g_lua.cooldown_count].last_tick = now;
	g_lua.cooldown_count++;
	lua_pushboolean(L, 1);
	lua_pushnumber(L, 0.0);
	return 2;
}

static void studio_lua_register_api(lua_State *L)
{
	static luaL_Reg const player_methods[] = {
		{ "alive", l_player_alive },
		{ "team", l_player_team },
		{ "set_team", l_player_set_team },
		{ "score", l_player_score },
		{ "add_score", l_player_add_score },
		{ "pos", l_player_pos },
		{ "eye_pos", l_player_eye_pos },
		{ "aim_dir", l_player_aim_dir },
		{ "vel", l_player_vel },
		{ "set_pos", l_player_set_pos },
		{ "set_vel", l_player_set_vel },
		{ "add_vel", l_player_add_vel },
		{ "health", l_player_health },
		{ "set_health", l_player_set_health },
		{ "shields", l_player_shields },
		{ "set_shields", l_player_set_shields },
		{ "set_max_vitality", l_player_set_max_vitality },
		{ "speed", l_player_speed },
		{ "set_speed", l_player_set_speed },
		{ "set_camo", l_player_set_camo },
		{ "give_weapon", l_player_give_weapon },
		{ "strip_weapons", l_player_strip_weapons },
		{ "ammo", l_player_ammo },
		{ "set_ammo", l_player_set_ammo },
		{ "give_grenades", l_player_give_grenades },
		{ "active_weapon", l_player_active_weapon },
		{ "kill", l_player_kill },
		{ "freeze", l_player_freeze },
		{ "enter_vehicle", l_player_enter_vehicle },
		{ "exit_vehicle", l_player_exit_vehicle },
		{ "vehicle", l_player_vehicle },
		{ "seat", l_player_seat },
		{ "is_crouching", l_player_is_crouching },
		{ "is_airborne", l_player_is_airborne },
		{ "ping", l_player_ping },
		{ "respawn", l_player_respawn },
		{ "set_respawn_time", l_player_set_respawn_time },
		{ "hud_text", l_player_hud_text },
		{ "chat", l_player_chat },
		{ "play_sound", l_player_play_sound },
		{ "screen_flash", l_player_screen_flash },
		{ "set_scale", l_player_set_scale },
		{ "set_camera", l_player_set_camera },
		{ "set_model", l_player_set_model },
		{ "clear_model", l_player_clear_model },
		{ "set_damage_mult", l_player_set_damage_mult },
		{ "set_melee_mult", l_player_set_melee_mult },
		{ "set_headshot_instakill", l_player_set_headshot_instakill },
		{ "set_allow_vehicles", l_player_set_allow_vehicles },
		{ "set_allow_pickups", l_player_set_allow_pickups },
		{ "set_nav_target", l_player_set_nav_target },
		{ "set_walk_locked", l_player_set_walk_locked },
		{ "get_prop_model", l_player_get_prop_model },
		{ "cooldown", l_player_cooldown },
		{ NULL, NULL }
	};
	static luaL_Reg const studio_lib[] = {
		{ "log", l_studio_log },
		{ "remap", l_studio_remap },
		{ "set_cheat", l_studio_set_cheat },
		{ NULL, NULL }
	};
	static luaL_Reg const world_lib[] = {
		{ "players", l_world_players },
		{ "player", l_world_player },
		{ "object", l_world_object },
		{ "objects_in_radius", l_world_objects_in_radius },
		{ "spawn", l_world_spawn },
		{ "delete", l_world_delete },
		{ "spawn_prop", l_world_spawn_prop },
		{ "delete_prop", l_world_delete_prop },
		{ "clear_props", l_world_clear_props },
		{ "raycast", l_world_raycast },
		{ "navpoint", l_world_navpoint },
		{ "clear_navpoint", l_world_clear_navpoint },
		{ "play_sound", l_world_play_sound },
		{ "set_gravity", l_world_set_gravity },
		{ "aoe_damage", l_world_aoe_damage },
		{ NULL, NULL }
	};
	static luaL_Reg const map_lib[] = {
		{ "name", l_map_name },
		{ "anchor", l_map_anchor },
		{ "spawns", l_map_spawns },
		{ "scenery_catalog", l_map_scenery_catalog },
		{ NULL, NULL }
	};
	static luaL_Reg const match_lib[] = {
		{ "broadcast", l_match_broadcast },
		{ "set_timer", l_match_set_timer },
		{ "clear_timer", l_match_clear_timer },
		{ "end_round", l_match_end_round },
		{ "end_game", l_match_end_game },
		{ "swap_teams", l_match_swap_teams },
		{ "tick", l_match_tick },
		{ "seconds", l_match_seconds },
		{ "score_limit", l_match_score_limit },
		{ "base_engine", l_match_base_engine },
		{ "team_score", l_match_team_score },
		{ NULL, NULL }
	};
	static luaL_Reg const bots_lib[] = {
		{ "wanted_count", l_bots_wanted_count },
		{ "skill", l_bots_skill },
		{ "teams", l_bots_teams },
		{ "count", l_bots_count },
		{ "is_bot", l_bots_is_bot },
		{ NULL, NULL }
	};
	static luaL_Reg const server_lib[] = {
		{ "command", l_server_command },
		{ NULL, NULL }
	};
	static luaL_Reg const object_methods[] = {
		{ "valid", l_obj_valid },
		{ "id", l_obj_id },
		{ "tag", l_obj_tag },
		{ "type", l_obj_type },
		{ "pos", l_obj_pos },
		{ "set_pos", l_obj_set_pos },
		{ "vel", l_obj_vel },
		{ "set_vel", l_obj_set_vel },
		{ "health", l_obj_health },
		{ "shields", l_obj_shields },
		{ "set_health", l_obj_set_health },
		{ "set_shields", l_obj_set_shields },
		{ "owner", l_obj_owner },
		{ "delete", l_obj_delete },
		{ NULL, NULL }
	};
	static luaL_Reg const storage_lib[] = {
		{ "get", l_storage_get },
		{ "set", l_storage_set },
		{ NULL, NULL }
	};

	luaL_newmetatable(L, "StudioPlayerMethods");
	luaL_setfuncs(L, player_methods, 0);
	lua_pop(L, 1);

	luaL_newmetatable(L, "StudioPlayer");
	lua_pushcfunction(L, l_player_index); lua_setfield(L, -2, "__index");
	lua_pushcfunction(L, l_player_tostring); lua_setfield(L, -2, "__tostring");
	lua_pushcfunction(L, l_player_eq); lua_setfield(L, -2, "__eq");
	lua_pop(L, 1);

	luaL_newmetatable(L, "StudioObjectMethods");
	luaL_setfuncs(L, object_methods, 0);
	lua_pop(L, 1);

	luaL_newmetatable(L, "StudioObject");
	lua_pushcfunction(L, l_obj_index); lua_setfield(L, -2, "__index");
	lua_pushcfunction(L, l_obj_tostring); lua_setfield(L, -2, "__tostring");
	lua_pushcfunction(L, l_obj_eq); lua_setfield(L, -2, "__eq");
	lua_pop(L, 1);

	luaL_newlib(L, studio_lib); lua_setglobal(L, "studio");
	luaL_newlib(L, world_lib); lua_setglobal(L, "world");
	luaL_newlib(L, map_lib); lua_setglobal(L, "map");
	luaL_newlib(L, match_lib); lua_setglobal(L, "match");
	luaL_newlib(L, bots_lib); lua_setglobal(L, "bots");
	luaL_newlib(L, server_lib); lua_setglobal(L, "server");
	luaL_newlib(L, storage_lib); lua_setglobal(L, "storage");

	lua_getglobal(L, "match");
	lua_newtable(L);
	lua_setfield(L, -2, "data");
	lua_pop(L, 1);
}

/* ---------- Lifecycle & Event Dispatch ---------- */

void studio_lua_stop(void)
{
	int i;

	if (g_lua.storage_dirty)
		studio_storage_flush();
	if (g_lua.L)
	{
		lua_close(g_lua.L);
		g_lua.L = NULL;
	}
	g_lua.active = FALSE;
	g_lua.mem_used = 0;
	g_lua.current_tick = 0;
	g_lua.call_depth = 0;
	g_lua.watchdog_tripped = FALSE;
	g_lua.consecutive_timeouts = 0;
	g_lua.ref_dispatch = LUA_NOREF;
	g_lua.active_slug[0] = '\0';
	g_lua.storage_count = 0;
	g_lua.storage_loaded = FALSE;
	g_lua.storage_dirty = FALSE;
	g_lua.last_storage_flush_tick = 0;
	g_lua.spawned_count = 0;
	g_lua.spawns_this_tick = 0;
	g_lua.cooldown_count = 0;
	for (i = 0; i < HALO_PORT_MAXIMUM_NETWORK_PLAYERS; i++)
		g_lua.ref_player_data[i] = LUA_NOREF;
}

static boolean studio_lua_run_chunk(lua_State *L, char const *src, size_t len, char const *name)
{
	if (!src || !src[0] || len == 0)
		return TRUE;
	if (luaL_loadbuffer(L, src, len, name) != LUA_OK)
	{
		studio_lua_report_error("syntax", lua_tostring(L, -1));
		lua_pop(L, 1);
		return FALSE;
	}
	if (studio_lua_pcall_guarded(L, 0, 0, name) != LUA_OK)
		return FALSE;
	/* Invoke per-script SAPP OnScriptLoad() cleanly without leaking into subsequent global scripts. */
	lua_getglobal(L, "OnScriptLoad");
	if (lua_isfunction(L, -1))
		studio_lua_pcall_guarded(L, 0, 0, "OnScriptLoad");
	else
		lua_pop(L, 1);
	lua_pushnil(L);
	lua_setglobal(L, "OnScriptLoad");
	return TRUE;
}

boolean studio_lua_start(struct studio_gametype_def const *def)
{
	lua_State *L;
	int i;
	int global_count = studio_runtime_global_script_count();
	boolean has_primary = (def && def->lua_source && def->lua_source[0]);
	boolean need_sapp = (def && def->sapp_compat) ||
		(has_primary && strstr(def->lua_source, "register_callback") != NULL);
	char const *primary_slug = has_primary ? def->slug : "_global";
	size_t total_bytes = has_primary ? def->lua_length : 0;

	studio_lua_stop();
	if (!has_primary && global_count <= 0)
		return FALSE;
	if (!config_boolean("server.lua_scripts"))
	{
		platform_log("studio_lua: '%s' skipped (disabled by server.lua_scripts = false)", primary_slug);
		return FALSE;
	}

	for (i = 0; i < global_count; i++)
	{
		struct studio_global_script const *gs = studio_runtime_global_script_get(i);
		if (gs && gs->lua_source)
		{
			total_bytes += gs->lua_length;
			if (!need_sapp && strstr(gs->lua_source, "register_callback") != NULL)
				need_sapp = TRUE;
		}
	}

	L = lua_newstate(studio_lua_alloc, NULL);
	if (!L)
	{
		studio_lua_report_error("init", "out of memory creating Lua state");
		return FALSE;
	}
	g_lua.L = L;
	snprintf(g_lua.active_slug, sizeof(g_lua.active_slug), "%s", primary_slug);
	for (i = 0; i < HALO_PORT_MAXIMUM_NETWORK_PLAYERS; i++)
		g_lua.ref_player_data[i] = LUA_NOREF;

	/* Open ONLY sandboxed stdlib modules (zero OS/IO/filesystem/debug/coroutine). */
	luaL_requiref(L, "_G", luaopen_base, 1); lua_pop(L, 1);
	luaL_requiref(L, LUA_TABLIBNAME, luaopen_table, 1); lua_pop(L, 1);
	luaL_requiref(L, LUA_STRLIBNAME, luaopen_string, 1); lua_pop(L, 1);
	luaL_requiref(L, LUA_MATHLIBNAME, luaopen_math, 1); lua_pop(L, 1);
	luaL_requiref(L, LUA_UTF8LIBNAME, luaopen_utf8, 1); lua_pop(L, 1);

	/* Strip unsafe base functions */
	lua_pushnil(L); lua_setglobal(L, "dofile");
	lua_pushnil(L); lua_setglobal(L, "loadfile");
	lua_pushnil(L); lua_setglobal(L, "load");
	lua_pushnil(L); lua_setglobal(L, "collectgarbage");
	lua_pushnil(L); lua_setglobal(L, "coroutine");

	studio_lua_register_api(L);

	if (luaL_loadbuffer(L, STUDIO_LUA_PRELUDE_EVENTS, strlen(STUDIO_LUA_PRELUDE_EVENTS), "=studio_events") != LUA_OK ||
		studio_lua_pcall_guarded(L, 0, 0, "prelude_events") != LUA_OK)
	{
		studio_lua_stop();
		return FALSE;
	}

	if (need_sapp)
	{
		if (luaL_loadbuffer(L, STUDIO_LUA_PRELUDE_SAPP, strlen(STUDIO_LUA_PRELUDE_SAPP), "=sapp_compat") != LUA_OK ||
			studio_lua_pcall_guarded(L, 0, 0, "prelude_sapp") != LUA_OK)
		{
			studio_lua_stop();
			return FALSE;
		}
	}

	/* Cache studio._dispatch for zero-lookup calls */
	lua_getglobal(L, "studio");
	lua_getfield(L, -1, "_dispatch");
	g_lua.ref_dispatch = luaL_ref(L, LUA_REGISTRYINDEX);
	lua_pop(L, 1);

	if (has_primary && !studio_lua_run_chunk(L, def->lua_source, def->lua_length, def->slug))
	{
		studio_lua_stop();
		return FALSE;
	}
	for (i = 0; i < global_count; i++)
	{
		struct studio_global_script const *gs = studio_runtime_global_script_get(i);
		if (gs && gs->lua_source && !studio_lua_run_chunk(L, gs->lua_source, gs->lua_length, gs->name))
		{
			studio_lua_stop();
			return FALSE;
		}
	}

	g_lua.active = TRUE;
	platform_log("studio_lua: loaded '%s' (+%d global, %u bytes, mem=%u bytes)",
		primary_slug, global_count, (unsigned)total_bytes, (unsigned)g_lua.mem_used);
	return TRUE;
}

boolean studio_lua_is_active(void)
{
	return g_lua.active && g_lua.L != NULL;
}

static void studio_lua_push_dispatch(char const *ev)
{
	lua_rawgeti(g_lua.L, LUA_REGISTRYINDEX, g_lua.ref_dispatch);
	lua_pushstring(g_lua.L, ev);
}

void studio_lua_on_match_start(void)
{
	if (!studio_lua_is_active())
		return;
	studio_lua_push_dispatch("match_start");
	studio_lua_pcall_guarded(g_lua.L, 1, 0, "match_start");
}

void studio_lua_on_match_end(void)
{
	if (!studio_lua_is_active())
		return;
	studio_lua_push_dispatch("match_end");
	studio_lua_pcall_guarded(g_lua.L, 1, 0, "match_end");

	lua_getglobal(g_lua.L, "OnScriptUnload");
	if (lua_isfunction(g_lua.L, -1))
		studio_lua_pcall_guarded(g_lua.L, 0, 0, "OnScriptUnload");
	else
		lua_pop(g_lua.L, 1);
	if (g_lua.storage_dirty)
		studio_storage_flush();
}

void studio_lua_on_tick(long match_tick)
{
	if (!studio_lua_is_active())
		return;
	g_lua.current_tick = match_tick;
	g_lua.spawns_this_tick = 0;
	studio_lua_push_dispatch("tick");
	lua_pushinteger(g_lua.L, (lua_Integer)match_tick);
	studio_lua_pcall_guarded(g_lua.L, 2, 0, "tick");
	if (g_lua.storage_dirty &&
		(match_tick - g_lua.last_storage_flush_tick >= STUDIO_LUA_STORAGE_FLUSH_TICKS ||
		match_tick < g_lua.last_storage_flush_tick))
	{
		studio_storage_flush();
	}
}

void studio_lua_on_player_join(long player_index)
{
	if (!studio_lua_is_active())
		return;
	studio_lua_push_dispatch("player_join");
	studio_push_player(g_lua.L, player_index);
	studio_lua_pcall_guarded(g_lua.L, 2, 0, "player_join");
}

void studio_lua_on_player_leave(short slot)
{
	short *ud;

	if (!studio_lua_is_active() || !VALID_INDEX(slot, HALO_PORT_MAXIMUM_NETWORK_PLAYERS))
		return;
	studio_lua_push_dispatch("player_leave");
	ud = (short *)lua_newuserdata(g_lua.L, sizeof(short));
	*ud = slot;
	luaL_getmetatable(g_lua.L, "StudioPlayer");
	lua_setmetatable(g_lua.L, -2);
	studio_lua_pcall_guarded(g_lua.L, 2, 0, "player_leave");
	if (g_lua.ref_player_data[slot] != LUA_NOREF)
	{
		luaL_unref(g_lua.L, LUA_REGISTRYINDEX, g_lua.ref_player_data[slot]);
		g_lua.ref_player_data[slot] = LUA_NOREF;
	}
}

boolean studio_lua_on_player_pre_spawn(long player_index)
{
	boolean allow = TRUE;

	if (!studio_lua_is_active())
		return TRUE;
	studio_lua_push_dispatch("player_pre_spawn");
	studio_push_player(g_lua.L, player_index);
	if (studio_lua_pcall_guarded(g_lua.L, 2, 1, "player_pre_spawn") == LUA_OK)
	{
		if (lua_isboolean(g_lua.L, -1))
			allow = lua_toboolean(g_lua.L, -1) != 0;
		lua_pop(g_lua.L, 1);
	}
	return allow;
}

void studio_lua_on_player_spawn(long player_index)
{
	if (!studio_lua_is_active())
		return;
	studio_lua_push_dispatch("player_spawn");
	studio_push_player(g_lua.L, player_index);
	studio_lua_pcall_guarded(g_lua.L, 2, 0, "player_spawn");
}

void studio_lua_on_player_death(long victim_player_index, long killer_player_index, boolean is_melee)
{
	if (!studio_lua_is_active())
		return;
	studio_lua_push_dispatch("kill");
	studio_push_player(g_lua.L, killer_player_index);
	studio_push_player(g_lua.L, victim_player_index);
	lua_pushboolean(g_lua.L, is_melee ? 1 : 0);
	studio_lua_pcall_guarded(g_lua.L, 4, 0, "kill");
}

void studio_lua_on_input_edge(long player_index, char const *key_name)
{
	if (!studio_lua_is_active() || !key_name)
		return;
	studio_lua_push_dispatch("input_edge");
	studio_push_player(g_lua.L, player_index);
	lua_pushstring(g_lua.L, key_name);
	studio_lua_pcall_guarded(g_lua.L, 3, 0, "input_edge");
}

boolean studio_lua_on_chat(long player_index, char const *text, short channel)
{
	boolean consume = FALSE;

	if (!studio_lua_is_active() || !text)
		return FALSE;
	studio_lua_push_dispatch("chat");
	studio_push_player(g_lua.L, player_index);
	lua_pushstring(g_lua.L, text);
	lua_pushinteger(g_lua.L, (lua_Integer)channel);
	if (studio_lua_pcall_guarded(g_lua.L, 4, 1, "chat") == LUA_OK)
	{
		if (lua_isboolean(g_lua.L, -1))
			consume = lua_toboolean(g_lua.L, -1) != 0;
		lua_pop(g_lua.L, 1);
	}
	return consume;
}

boolean studio_lua_on_damage_pre(long attacker_player_index, long victim_player_index,
	real *multiplier_io, boolean *bypass_shields_io, boolean is_headshot)
{
	boolean allow = TRUE;

	if (!studio_lua_is_active())
		return TRUE;
	studio_lua_push_dispatch("damage_pre");
	lua_newtable(g_lua.L);
	if (attacker_player_index != NONE) studio_push_player(g_lua.L, attacker_player_index);
	else lua_pushnil(g_lua.L);
	lua_setfield(g_lua.L, -2, "attacker");

	studio_push_player(g_lua.L, victim_player_index);
	lua_setfield(g_lua.L, -2, "victim");

	lua_pushnumber(g_lua.L, (lua_Number)(*multiplier_io));
	lua_setfield(g_lua.L, -2, "multiplier");

	lua_pushboolean(g_lua.L, *bypass_shields_io ? 1 : 0);
	lua_setfield(g_lua.L, -2, "bypass_shields");

	lua_pushboolean(g_lua.L, is_headshot ? 1 : 0);
	lua_setfield(g_lua.L, -2, "is_headshot");

	lua_pushboolean(g_lua.L, 0);
	lua_setfield(g_lua.L, -2, "cancel");

	/* Keep reference to ev table on stack during call */
	lua_pushvalue(g_lua.L, -1);
	lua_insert(g_lua.L, -4);
	if (studio_lua_pcall_guarded(g_lua.L, 2, 1, "damage_pre") == LUA_OK)
	{
		if (lua_isboolean(g_lua.L, -1) && lua_toboolean(g_lua.L, -1) == 0)
			allow = FALSE;
		lua_pop(g_lua.L, 1);

		lua_getfield(g_lua.L, -1, "cancel");
		if (lua_toboolean(g_lua.L, -1))
			allow = FALSE;
		lua_pop(g_lua.L, 1);

		lua_getfield(g_lua.L, -1, "multiplier");
		if (lua_isnumber(g_lua.L, -1))
			*multiplier_io = (real)lua_tonumber(g_lua.L, -1);
		lua_pop(g_lua.L, 1);

		lua_getfield(g_lua.L, -1, "bypass_shields");
		if (lua_isboolean(g_lua.L, -1))
			*bypass_shields_io = lua_toboolean(g_lua.L, -1) != 0;
		lua_pop(g_lua.L, 1);
	}
	lua_pop(g_lua.L, 1);
	return allow;
}

boolean studio_lua_on_lethal_damage(long attacker_player_index, long victim_player_index)
{
	boolean allow = TRUE;

	if (!studio_lua_is_active())
		return TRUE;
	studio_lua_push_dispatch("lethal_damage");
	lua_newtable(g_lua.L);
	if (attacker_player_index != NONE) studio_push_player(g_lua.L, attacker_player_index);
	else lua_pushnil(g_lua.L);
	lua_setfield(g_lua.L, -2, "attacker");

	studio_push_player(g_lua.L, victim_player_index);
	lua_setfield(g_lua.L, -2, "victim");

	lua_pushboolean(g_lua.L, 0);
	lua_setfield(g_lua.L, -2, "cancel");

	lua_pushvalue(g_lua.L, -1);
	lua_insert(g_lua.L, -4);
	if (studio_lua_pcall_guarded(g_lua.L, 2, 1, "lethal_damage") == LUA_OK)
	{
		if (lua_isboolean(g_lua.L, -1) && lua_toboolean(g_lua.L, -1) == 0)
			allow = FALSE;
		lua_pop(g_lua.L, 1);

		lua_getfield(g_lua.L, -1, "cancel");
		if (lua_toboolean(g_lua.L, -1))
			allow = FALSE;
		lua_pop(g_lua.L, 1);
	}
	lua_pop(g_lua.L, 1);
	return allow;
}

static boolean studio_lua_can_dispatch(void)
{
	return studio_lua_is_active() && g_lua.call_depth < 4;
}

void studio_lua_on_weapon_fire(long player_index, long weapon_def_index)
{
	char const *tn;

	if (!studio_lua_is_active())
		return;
	tn = weapon_def_index != NONE ? tag_get_name(weapon_def_index) : "";
	studio_lua_push_dispatch("weapon_fire");
	studio_push_player(g_lua.L, player_index);
	lua_pushstring(g_lua.L, tn ? tn : "");
	studio_lua_pcall_guarded(g_lua.L, 3, 0, "weapon_fire");
}

boolean studio_lua_on_vehicle_enter(long player_index, long vehicle_object_index, short seat_index)
{
	boolean allow = TRUE;

	if (!studio_lua_can_dispatch())
		return TRUE;
	studio_lua_push_dispatch("vehicle_enter");
	studio_push_player(g_lua.L, player_index);
	studio_push_object(g_lua.L, vehicle_object_index);
	lua_pushinteger(g_lua.L, (lua_Integer)seat_index);
	if (studio_lua_pcall_guarded(g_lua.L, 4, 1, "vehicle_enter") == LUA_OK)
	{
		if (lua_isboolean(g_lua.L, -1))
			allow = lua_toboolean(g_lua.L, -1) != 0;
		lua_pop(g_lua.L, 1);
	}
	return allow;
}

void studio_lua_on_vehicle_exit(long player_index, long vehicle_object_index, short seat_index)
{
	if (!studio_lua_can_dispatch())
		return;
	studio_lua_push_dispatch("vehicle_exit");
	studio_push_player(g_lua.L, player_index);
	studio_push_object(g_lua.L, vehicle_object_index);
	lua_pushinteger(g_lua.L, (lua_Integer)seat_index);
	studio_lua_pcall_guarded(g_lua.L, 4, 0, "vehicle_exit");
}

void studio_lua_on_weapon_pickup(long player_index, long weapon_object_index, short slot_index)
{
	if (!studio_lua_can_dispatch())
		return;
	studio_lua_push_dispatch("weapon_pickup");
	studio_push_player(g_lua.L, player_index);
	studio_push_object(g_lua.L, weapon_object_index);
	lua_pushinteger(g_lua.L, (lua_Integer)slot_index);
	studio_lua_pcall_guarded(g_lua.L, 4, 0, "weapon_pickup");
}

void studio_lua_on_weapon_drop(long player_index, long weapon_object_index)
{
	if (!studio_lua_can_dispatch())
		return;
	studio_lua_push_dispatch("weapon_drop");
	studio_push_player(g_lua.L, player_index);
	studio_push_object(g_lua.L, weapon_object_index);
	studio_lua_pcall_guarded(g_lua.L, 3, 0, "weapon_drop");
}

void studio_lua_on_weapon_reload(long player_index, long weapon_object_index, short magazine_index)
{
	if (!studio_lua_can_dispatch())
		return;
	studio_lua_push_dispatch("weapon_reload");
	studio_push_player(g_lua.L, player_index);
	studio_push_object(g_lua.L, weapon_object_index);
	lua_pushinteger(g_lua.L, (lua_Integer)magazine_index);
	studio_lua_pcall_guarded(g_lua.L, 4, 0, "weapon_reload");
}

void studio_lua_on_grenade_throw(long player_index, short grenade_type)
{
	if (!studio_lua_can_dispatch())
		return;
	studio_lua_push_dispatch("grenade_throw");
	studio_push_player(g_lua.L, player_index);
	lua_pushinteger(g_lua.L, (lua_Integer)grenade_type);
	studio_lua_pcall_guarded(g_lua.L, 3, 0, "grenade_throw");
}

void studio_lua_on_projectile_impact(long owner_player_index, long proj_def_index,
	real_point3d const *impact_point, long hit_object_index)
{
	char const *tn;

	if (!studio_lua_can_dispatch() || !impact_point)
		return;
	tn = proj_def_index != NONE ? tag_get_name(proj_def_index) : "";
	studio_lua_push_dispatch("projectile_impact");
	if (owner_player_index != NONE) studio_push_player(g_lua.L, owner_player_index);
	else lua_pushnil(g_lua.L);
	lua_pushstring(g_lua.L, tn ? tn : "");
	lua_pushnumber(g_lua.L, (lua_Number)impact_point->x);
	lua_pushnumber(g_lua.L, (lua_Number)impact_point->y);
	lua_pushnumber(g_lua.L, (lua_Number)impact_point->z);
	studio_push_object(g_lua.L, hit_object_index);
	studio_lua_pcall_guarded(g_lua.L, 7, 0, "projectile_impact");
}

void studio_lua_on_flag_pickup(long player_index, long team_index)
{
	if (!studio_lua_can_dispatch())
		return;
	studio_lua_push_dispatch("flag_pickup");
	studio_push_player(g_lua.L, player_index);
	lua_pushinteger(g_lua.L, (lua_Integer)team_index);
	studio_lua_pcall_guarded(g_lua.L, 3, 0, "flag_pickup");
}

void studio_lua_on_flag_score(long player_index, long team_index)
{
	if (!studio_lua_can_dispatch())
		return;
	studio_lua_push_dispatch("flag_score");
	studio_push_player(g_lua.L, player_index);
	lua_pushinteger(g_lua.L, (lua_Integer)team_index);
	studio_lua_pcall_guarded(g_lua.L, 3, 0, "flag_score");
}

void studio_lua_on_flag_return(long player_index, long team_index)
{
	if (!studio_lua_can_dispatch())
		return;
	studio_lua_push_dispatch("flag_return");
	if (player_index != NONE) studio_push_player(g_lua.L, player_index);
	else lua_pushnil(g_lua.L);
	lua_pushinteger(g_lua.L, (lua_Integer)team_index);
	studio_lua_pcall_guarded(g_lua.L, 3, 0, "flag_return");
}

void studio_lua_on_oddball_pickup(long player_index, long ball_object_index)
{
	if (!studio_lua_can_dispatch())
		return;
	studio_lua_push_dispatch("oddball_pickup");
	studio_push_player(g_lua.L, player_index);
	studio_push_object(g_lua.L, ball_object_index);
	studio_lua_pcall_guarded(g_lua.L, 3, 0, "oddball_pickup");
}

void studio_lua_on_oddball_drop(long player_index, long ball_object_index)
{
	if (!studio_lua_can_dispatch())
		return;
	studio_lua_push_dispatch("oddball_drop");
	studio_push_player(g_lua.L, player_index);
	studio_push_object(g_lua.L, ball_object_index);
	studio_lua_pcall_guarded(g_lua.L, 3, 0, "oddball_drop");
}

void studio_lua_on_hill_enter(long player_index)
{
	if (!studio_lua_can_dispatch())
		return;
	studio_lua_push_dispatch("hill_enter");
	studio_push_player(g_lua.L, player_index);
	studio_lua_pcall_guarded(g_lua.L, 2, 0, "hill_enter");
}

void studio_lua_on_hill_exit(long player_index)
{
	if (!studio_lua_can_dispatch())
		return;
	studio_lua_push_dispatch("hill_exit");
	studio_push_player(g_lua.L, player_index);
	studio_lua_pcall_guarded(g_lua.L, 2, 0, "hill_exit");
}

void studio_lua_on_race_lap(long player_index, short lap_count)
{
	if (!studio_lua_can_dispatch())
		return;
	studio_lua_push_dispatch("race_lap");
	studio_push_player(g_lua.L, player_index);
	lua_pushinteger(g_lua.L, (lua_Integer)lap_count);
	studio_lua_pcall_guarded(g_lua.L, 3, 0, "race_lap");
}

void studio_lua_on_team_change(long player_index, long old_team, long new_team)
{
	if (!studio_lua_can_dispatch())
		return;
	studio_lua_push_dispatch("player_team_change");
	studio_push_player(g_lua.L, player_index);
	lua_pushinteger(g_lua.L, (lua_Integer)old_team);
	lua_pushinteger(g_lua.L, (lua_Integer)new_team);
	studio_lua_pcall_guarded(g_lua.L, 4, 0, "player_team_change");
}
