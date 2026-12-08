/*
NETWORK_STUDIO_FX.C

Generalized Studio entity sync (model swap, collision_model swap, yaw lock,
slope alignment, player scale, 3rd-person orbit camera) + client FX channel
(HUD text, native countdown timer, screen flash, 3D sound, navpoints, and
up to 24 runtime Stock-Map Forge scenery props) (-std=gnu89).
*/

#include "cseries.h"
#include "effects/player_effects.h"
#include "game/game.h"
#include "game/players.h"
#include "interface/hud.h"
#include "interface/hud_messaging.h"
#include "interface/ui_widget.h"
#include "main/main.h"
#include "math/real_math.h"
#include "memory/data.h"
#include "models/model_definitions.h"
#include "models/models.h"
#include "networking/network_game_globals.h"
#include "objects/object_definitions.h"
#include "objects/objects.h"
#include "physics/collision_model_definitions.h"
#include "physics/collision_models.h"
#include "physics/collisions.h"
#include "scenario/scenario.h"
#include "scenario/scenario_definitions.h"
#include "sound/game_sound.h"
#include "sound/sound_definitions.h"
#include "tag_files/tag_files.h"
#include "tag_files/tag_groups.h"
#include "units/units.h"
#include "network_distributed.h"
#include "network_studio_fx.h"

#include <ctype.h>
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

typedef char studio_entity_msg_fits_assert[
	sizeof(struct distributed_studio_entity_message) <= 4095 ? 1 : -1];
typedef char studio_fx_msg_fits_assert[
	sizeof(struct distributed_studio_fx_message) <= 4095 ? 1 : -1];

void platform_log(char const *format, ...);
boolean tag_index_is_group(long tag_index, long group_tag);

enum
{
	STUDIO_FX_CATALOG_MAX = 48,
	STUDIO_FX_TAUNTS_MAX = 8
};

static real const STUDIO_FX_PI = 3.14159265358979323846f;

static struct
{
	boolean active;
	struct distributed_studio_entity_entry entities[MAXIMUM_TRACKED_PLAYERS];
	long catalog[STUDIO_FX_CATALOG_MAX];
	int catalog_count;
	long taunts[STUDIO_FX_TAUNTS_MAX];
	int taunt_count;
	int taunt_cursor;
	real_matrix4x3 render_matrices[MAXIMUM_TRACKED_PLAYERS][MAXIMUM_NODES_PER_MODEL];
	char zero_render_perms[MAXIMUM_REGIONS_PER_OBJECT];
	byte zero_collision_perms[MAXIMUM_REGIONS_PER_OBJECT];
	char whitelist[192];
	char blacklist[192];

	/* FX channel state */
	byte timer_flags;
	short timer_ticks;
	short timer_warn_ticks;
	byte applied_timer_flags;
	short applied_timer_ticks;
	word flash_seq;
	word applied_flash_seq;
	byte flash_target_slot;
	byte flash_rgba[4];
	short flash_ticks;
	word entity_sound_seq;
	word applied_entity_sound_seq;
	word world_sound_seq;
	word applied_world_sound_seq;
	byte world_sound_target;
	byte world_sound_spatial;
	long world_sound_tag;
	real_point3d world_sound_pos;
	char hud_text[MAXIMUM_TRACKED_PLAYERS][STUDIO_FX_HUD_TEXT_LEN];
	boolean applied_hud[MAXIMUM_LOCAL_PLAYERS];
	char applied_hud_text[MAXIMUM_LOCAL_PLAYERS][STUDIO_FX_HUD_TEXT_LEN];

	struct distributed_studio_navpoint navpoints[STUDIO_FX_NAVPOINTS_MAX];
	long active_nav_objects[MAXIMUM_LOCAL_PLAYERS][STUDIO_FX_NAVPOINTS_MAX];

	struct distributed_studio_forge_prop forge_props[STUDIO_FX_FORGE_PROPS_MAX];
	struct distributed_studio_forge_prop applied_forge[STUDIO_FX_FORGE_PROPS_MAX];
	long local_forge_objects[STUDIO_FX_FORGE_PROPS_MAX];
	long forge_ops_window_tick;
	int forge_ops_count;
	boolean fx_dirty;
	boolean entity_dirty;
} g_fx;

static boolean studio_fx_finite_f(real v)
{
	return (v == v) && (v - v == 0.0f);
}

static boolean studio_fx_point_valid(real_point3d const *p)
{
	if (!p)
		return FALSE;
	if (!studio_fx_finite_f(p->x) || !studio_fx_finite_f(p->y) || !studio_fx_finite_f(p->z))
		return FALSE;
	return fabs((double)p->x) <= 10000.0 && fabs((double)p->y) <= 10000.0 && fabs((double)p->z) <= 10000.0;
}

static void studio_fx_play_world_sound_local(void)
{
	if (g_fx.world_sound_spatial)
	{
		struct sound_location loc;
		csmemset(&loc, 0, sizeof(loc));
		loc.position = g_fx.world_sound_pos;
		loc.forward.i = 1.0f;
		unattached_impulse_sound_new(g_fx.world_sound_tag, &loc, 1.0f);
	}
	else
	{
		unspatialized_impulse_sound_new(g_fx.world_sound_tag, 1.0f);
	}
}

static void studio_fx_copy_safe_hud(char *dst, char const *src, size_t max_len)
{
	size_t i = 0;
	size_t out_i = 0;

	if (!dst || max_len == 0)
		return;
	if (!src)
	{
		dst[0] = '\0';
		return;
	}
	for (i = 0; i + 1 < max_len && out_i + 1 < max_len && src[i] != '\0'; i++)
	{
		unsigned char c = (unsigned char)src[i];
		if (c >= 0x20 && c < 0x7F)
			dst[out_i++] = (char)c;
	}
	dst[out_i] = '\0';
}

static byte studio_fx_pack_scale(real scale)
{
	real clamped;
	int q;

	if (scale <= 0.0f || (scale > 0.99f && scale < 1.01f))
		return 0;
	clamped = PIN(scale, 0.25f, 4.0f);
	q = (int)((clamped - 0.25f) / 0.015f + 0.5f) + 1;
	return (byte)PIN(q, 1, 255);
}

static real studio_fx_unpack_scale(byte q)
{
	if (q == 0)
		return 1.0f;
	return 0.25f + ((real)(q - 1)) * 0.015f;
}

static short studio_fx_pack_yaw(real radians)
{
	real wrapped = radians;

	while (wrapped > STUDIO_FX_PI)
		wrapped -= 2.0f * STUDIO_FX_PI;
	while (wrapped < -STUDIO_FX_PI)
		wrapped += 2.0f * STUDIO_FX_PI;
	return (short)PIN((long)(wrapped * (32767.0f / STUDIO_FX_PI)), -32767L, 32767L);
}

static real studio_fx_unpack_yaw(short packed)
{
	return ((real)packed) * (STUDIO_FX_PI / 32767.0f);
}

static boolean studio_fx_csv_matches(char const *csv, char const *name)
{
	char buf[192];
	char *tok;
	char *next;

	if (!csv || !csv[0] || !name)
		return FALSE;
	snprintf(buf, sizeof(buf), "%s", csv);
	tok = buf;
	while (tok && *tok)
	{
		size_t tlen;
		next = strchr(tok, ',');
		if (next)
			*next++ = '\0';
		while (*tok == ' ')
			tok++;
		tlen = strlen(tok);
		while (tlen > 0 && tok[tlen - 1] == ' ')
			tok[--tlen] = '\0';
		if (tlen > 0)
		{
			char const *h;
			for (h = name; *h; h++)
			{
				size_t i;
				for (i = 0; i < tlen && h[i]; i++)
				{
					if (tolower((unsigned char)h[i]) != tolower((unsigned char)tok[i]))
						break;
				}
				if (i == tlen)
					return TRUE;
			}
		}
		tok = next;
	}
	return FALSE;
}

static boolean studio_fx_passes_filters(long def_index)
{
	char const *name = tag_get_name(def_index);

	if (!name)
		return FALSE;
	if (g_fx.whitelist[0] && !studio_fx_csv_matches(g_fx.whitelist, name))
		return FALSE;
	if (g_fx.blacklist[0] && studio_fx_csv_matches(g_fx.blacklist, name))
		return FALSE;
	return TRUE;
}

static short studio_fx_slot_from_object(long object_index)
{
	struct object_datum *obj;
	struct unit_datum *unit;
	short slot;

	if (!g_fx.active || object_index == NONE)
		return NONE;
	obj = object_try_and_get_and_verify_type(object_index, _object_mask_biped);
	if (!obj || TEST_FLAG(obj->object.damage_flags, _object_dead_bit))
		return NONE;
	unit = (struct unit_datum *)obj;
	if (unit->unit.player_index == NONE)
		return NONE;
	slot = (short)DATUM_INDEX_TO_ABSOLUTE_INDEX(unit->unit.player_index);
	if (!VALID_INDEX(slot, MAXIMUM_TRACKED_PLAYERS))
		return NONE;
	if (!(g_fx.entities[slot].flags & STUDIO_ENTITY_FLAG_DISGUISED))
		return NONE;
	if (g_fx.entities[slot].definition_index == NONE)
		return NONE;
	return slot;
}

static boolean studio_fx_def_valid(long def_index, boolean require_collision, real max_radius)
{
	struct object_definition const *def;

	if (def_index == NONE || !tag_index_is_group(def_index, OBJECT_DEFINITION_TAG))
		return FALSE;
	def = object_definition_get(def_index);
	if (!def || def->object.model.index == NONE)
		return FALSE;
	if (require_collision && def->object.collision_model.index == NONE)
		return FALSE;
	if (def->object.bounding_radius < 0.12f || def->object.bounding_radius > max_radius)
		return FALSE;
	return TRUE;
}

static void studio_fx_catalog_add(long def_index)
{
	int i;

	if (g_fx.catalog_count >= STUDIO_FX_CATALOG_MAX || def_index == NONE)
		return;
	if (!studio_fx_passes_filters(def_index))
		return;
	for (i = 0; i < g_fx.catalog_count; i++)
	{
		if (g_fx.catalog[i] == def_index)
			return;
	}
	g_fx.catalog[g_fx.catalog_count++] = def_index;
}

static void studio_fx_taunt_add(long snd_index)
{
	int i;

	if (g_fx.taunt_count >= STUDIO_FX_TAUNTS_MAX || snd_index == NONE)
		return;
	for (i = 0; i < g_fx.taunt_count; i++)
	{
		if (g_fx.taunts[i] == snd_index)
			return;
	}
	g_fx.taunts[g_fx.taunt_count++] = snd_index;
}

static real studio_fx_yaw_for_slot(struct unit_datum const *unit, short slot)
{
	struct distributed_studio_entity_entry const *e = &g_fx.entities[slot];

	if (e->flags & STUDIO_ENTITY_FLAG_LOCKED)
		return studio_fx_unpack_yaw(e->locked_yaw);
	return (real)atan2((double)unit->unit.aiming_vector.j, (double)unit->unit.aiming_vector.i);
}

static short studio_fx_build_matrices(long object_index, short slot, long def_index)
{
	struct object_datum const *obj = object_get(object_index);
	struct unit_datum const *unit = (struct unit_datum const *)obj;
	struct object_definition const *def = object_definition_get(def_index);
	struct model const *mdl;
	real yaw;
	real sc;
	real_vector3d forward, up;
	short node_count = 0;
	short n;

	if (!def || def->object.model.index == NONE)
		return 0;
	mdl = model_definition_get(def->object.model.index);
	if (!mdl)
		return 0;

	yaw = studio_fx_yaw_for_slot(unit, slot);
	sc = studio_fx_unpack_scale(g_fx.entities[slot].scale_q);
	forward.i = (real)cos((double)yaw);
	forward.j = (real)sin((double)yaw);
	forward.k = 0.0f;
	up.i = 0.0f;
	up.j = 0.0f;
	up.k = 1.0f;

	if (g_fx.entities[slot].flags & STUDIO_ENTITY_FLAG_SLOPE_ALIGN)
	{
		real_point3d ray_start;
		real_vector3d ray_vec;
		struct collision_result hit;

		ray_start = obj->object.position;
		ray_start.z += 0.35f;
		ray_vec.i = 0.0f;
		ray_vec.j = 0.0f;
		ray_vec.k = -1.25f;
		if (collision_test_vector(FLAG(_collision_test_structure_bit), &ray_start, &ray_vec, object_index, &hit) &&
			hit.type == _collision_result_structure && hit.plane.n.k > 0.35f)
		{
			real d;

			up = hit.plane.n;
			normalize3d(&up);
			d = dot_product3d(&forward, &up);
			forward.i -= d * up.i;
			forward.j -= d * up.j;
			forward.k -= d * up.k;
			if (normalize3d(&forward) <= 0.001f)
			{
				forward.i = 1.0f;
				forward.j = 0.0f;
				forward.k = 0.0f;
			}
		}
	}

	csmemset(g_fx.render_matrices[slot], 0, sizeof(g_fx.render_matrices[slot]));
	node_count = (short)MIN(mdl->nodes.count, MAXIMUM_NODES_PER_MODEL);
	if (node_count > 0)
	{
		model_get_node_matrices(mdl, g_fx.render_matrices[slot], &obj->object.position, &forward, &up);
		if (sc != 1.0f)
		{
			for (n = 0; n < node_count; n++)
			{
				real_matrix4x3 *m = &g_fx.render_matrices[slot][n];
				m->scale *= sc;
				m->position.x = obj->object.position.x + (m->position.x - obj->object.position.x) * sc;
				m->position.y = obj->object.position.y + (m->position.y - obj->object.position.y) * sc;
				m->position.z = obj->object.position.z + (m->position.z - obj->object.position.z) * sc;
			}
		}
	}
	else
	{
		real_matrix4x3 *m = &g_fx.render_matrices[slot][0];
		m->scale = sc;
		m->forward = forward;
		m->up = up;
		cross_product3d(&up, &forward, &m->left);
		m->position = obj->object.position;
		node_count = 1;
	}
	return node_count;
}

static void studio_fx_send_entity_message(long machine_index, byte sound_player, long sound_tag)
{
	struct distributed_studio_entity_message msg;
	short i;

	if (game_connection() != _game_connection_network_server)
		return;
	csmemset(&msg, 0, sizeof(msg));
	msg.active = g_fx.active ? 1 : 0;
	msg.sound_player = sound_player;
	msg.sound_seq = g_fx.entity_sound_seq;
	msg.sound_tag_index = sound_tag;
	for (i = 0; i < MAXIMUM_TRACKED_PLAYERS; i++)
		msg.players[i] = g_fx.entities[i];

	if (machine_index == NONE)
	{
		distributed_send(&msg, _distributed_message_studio_entity, 1, sizeof(msg),
			_distributed_to_clients_reliably);
	}
	else
	{
		distributed_send_to_machine_reliably(machine_index, &msg, _distributed_message_studio_entity, 1,
			sizeof(msg));
	}
}

static void studio_fx_send_fx_message(long machine_index)
{
	struct distributed_studio_fx_message msg;
	long targets[MAXIMUM_TRACKED_PLAYERS];
	short target_count = 0;
	short t;
	short i;

	if (game_connection() != _game_connection_network_server)
		return;
	csmemset(&msg, 0, sizeof(msg));
	msg.active = g_fx.active ? 1 : 0;
	msg.timer_flags = g_fx.timer_flags;
	msg.timer_ticks = g_fx.timer_ticks;
	msg.timer_warn_ticks = g_fx.timer_warn_ticks;
	msg.flash_seq = g_fx.flash_seq;
	msg.flash_target_slot = g_fx.flash_target_slot;
	for (i = 0; i < 4; i++)
		msg.flash_rgba[i] = g_fx.flash_rgba[i];
	msg.flash_ticks = g_fx.flash_ticks;
	msg.world_sound_seq = g_fx.world_sound_seq;
	msg.world_sound_target = g_fx.world_sound_target;
	msg.world_sound_spatial = g_fx.world_sound_spatial;
	msg.world_sound_tag = g_fx.world_sound_tag;
	msg.world_sound_pos = g_fx.world_sound_pos;
	csmemcpy(msg.navpoints, g_fx.navpoints, sizeof(msg.navpoints));
	csmemcpy(msg.forge_props, g_fx.forge_props, sizeof(msg.forge_props));

	if (machine_index != NONE)
	{
		targets[0] = machine_index;
		target_count = 1;
	}
	else
	{
		target_count = distributed_client_machines(targets, MAXIMUM_TRACKED_PLAYERS);
	}

	/* Pack HUD slots per target client machine so 128-player lobbies never
	   truncate slots >= STUDIO_FX_HUD_SLOTS while preserving Wire v44 layout. */
	for (t = 0; t < target_count; t++)
	{
		long target_machine = targets[t];
		int n = 0;
		for (i = 0; i < STUDIO_FX_HUD_SLOTS; i++)
		{
			msg.hud_entries[i].slot = NO_PLAYER;
			msg.hud_entries[i].text[0] = '\0';
		}
		for (i = 0; i < MAXIMUM_TRACKED_PLAYERS && n < STUDIO_FX_HUD_SLOTS; i++)
		{
			if (g_fx.hud_text[i][0] && distributed_machine_has_player(target_machine, i))
			{
				msg.hud_entries[n].slot = (byte)i;
				snprintf(msg.hud_entries[n].text, sizeof(msg.hud_entries[n].text), "%s", g_fx.hud_text[i]);
				n++;
			}
		}
		distributed_send_to_machine_reliably(target_machine, &msg, _distributed_message_studio_fx, 1,
			sizeof(msg));
	}
}

static void studio_fx_play_player_sound_local(short slot, long sound_index)
{
	struct player_datum const *p;
	struct unit_datum const *u;

	if (!VALID_INDEX(slot, MAXIMUM_TRACKED_PLAYERS) || sound_index == NONE)
		return;
	if (!tag_index_is_group(sound_index, SOUND_DEFINITION_TAG))
		return;
	p = distributed_player(slot);
	if (!p || p->quit_out_of_game || p->unit_index == NONE)
		return;
	u = unit_try_and_get(p->unit_index);
	if (!u || TEST_FLAG(u->object.damage_flags, _object_dead_bit))
		return;
	scripted_sound_new(sound_index, p->unit_index, 1.0f);
}

static void studio_fx_sync_local_presentation(void)
{
	struct data_iterator iterator;
	struct player_datum *player;
	int i;
	long resolved_world_nav_objs[STUDIO_FX_NAVPOINTS_MAX];

	if (!game_in_progress() || main_menu_is_active())
		return;

	/* 1. Sync Forge runtime scenery props on this machine. */
	for (i = 0; i < STUDIO_FX_FORGE_PROPS_MAX; i++)
	{
		struct distributed_studio_forge_prop const *want = &g_fx.forge_props[i];
		long cur_obj = g_fx.local_forge_objects[i];
		boolean need_recreate = FALSE;

		if (!g_fx.active || !want->active || want->definition_index == NONE)
		{
			if (cur_obj != NONE)
			{
				if (object_try_and_get(cur_obj))
					object_delete(cur_obj);
				g_fx.local_forge_objects[i] = NONE;
			}
			csmemset(&g_fx.applied_forge[i], 0, sizeof(g_fx.applied_forge[i]));
			continue;
		}

		if (cur_obj == NONE || !object_try_and_get(cur_obj))
			need_recreate = TRUE;
		else if (memcmp(want, &g_fx.applied_forge[i], sizeof(*want)) != 0)
			need_recreate = TRUE;

		if (need_recreate)
		{
			struct object_placement_data placement;
			real yaw;
			real sc;
			long new_obj;
			long cur_tick = game_time_get();

			if (cur_tick - g_fx.forge_ops_window_tick >= 30 || cur_tick < g_fx.forge_ops_window_tick)
			{
				g_fx.forge_ops_window_tick = cur_tick;
				g_fx.forge_ops_count = 0;
			}
			if (g_fx.forge_ops_count >= 24)
				continue;
			if (!studio_fx_point_valid(&want->pos))
				continue;

			if (cur_obj != NONE && object_try_and_get(cur_obj))
				object_delete(cur_obj);
			g_fx.local_forge_objects[i] = NONE;
			g_fx.forge_ops_count++;

			if (tag_index_is_group(want->definition_index, OBJECT_DEFINITION_TAG))
			{
				object_placement_data_new(&placement, want->definition_index, NONE);
				placement.position = want->pos;
				yaw = studio_fx_unpack_yaw(want->yaw);
				placement.forward.i = (real)cos((double)yaw);
				placement.forward.j = (real)sin((double)yaw);
				placement.forward.k = 0.0f;
				placement.up.i = 0.0f;
				placement.up.j = 0.0f;
				placement.up.k = 1.0f;
				new_obj = object_new(&placement);
				if (new_obj != NONE)
				{
					sc = studio_fx_unpack_scale(want->scale_q);
					if (sc != 1.0f)
					{
						struct object_datum *obj = object_try_and_get(new_obj);
						if (obj)
							obj->object.scale = sc;
					}
					g_fx.local_forge_objects[i] = new_obj;
					g_fx.applied_forge[i] = *want;
				}
			}
		}
	}

	/* Resolve Forge/player navpoint targets locally. */
	for (i = 0; i < STUDIO_FX_NAVPOINTS_MAX; i++)
	{
		resolved_world_nav_objs[i] = NONE;
		if (!g_fx.active || !g_fx.navpoints[i].active)
			continue;
		if (g_fx.navpoints[i].target_slot != NO_PLAYER &&
			VALID_INDEX(g_fx.navpoints[i].target_slot, MAXIMUM_TRACKED_PLAYERS))
		{
			struct player_datum const *tp = distributed_player((short)g_fx.navpoints[i].target_slot);
			if (tp && !tp->quit_out_of_game && tp->unit_index != NONE)
				resolved_world_nav_objs[i] = tp->unit_index;
		}
		else if (g_fx.navpoints[i].forge_slot >= 0 &&
			g_fx.navpoints[i].forge_slot < STUDIO_FX_FORGE_PROPS_MAX)
		{
			resolved_world_nav_objs[i] = g_fx.local_forge_objects[(int)g_fx.navpoints[i].forge_slot];
		}
	}

	/* 2. Apply timer if changed. */
	if (g_fx.active &&
		(g_fx.timer_flags != g_fx.applied_timer_flags || g_fx.timer_ticks != g_fx.applied_timer_ticks))
	{
		struct hud_timer_state st;

		hud_messaging_port_timer_get(&st);
		st.reference_time = game_time_get();
		st.ticks = g_fx.timer_ticks;
		st.flash_cutoff = g_fx.timer_warn_ticks;
		st.enabled = (g_fx.timer_flags & STUDIO_FX_TIMER_ENABLED) != 0;
		st.paused = (g_fx.timer_flags & STUDIO_FX_TIMER_PAUSED) != 0;
		st.corner = 1;
		st.x = 24;
		st.y = 84;
		hud_messaging_port_timer_set(&st);
		g_fx.applied_timer_flags = g_fx.timer_flags;
		g_fx.applied_timer_ticks = g_fx.timer_ticks;
	}
	else if (!g_fx.active && (g_fx.applied_timer_flags & STUDIO_FX_TIMER_ENABLED))
	{
		struct hud_timer_state st;

		hud_messaging_port_timer_get(&st);
		st.enabled = FALSE;
		st.ticks = 0;
		hud_messaging_port_timer_set(&st);
		g_fx.applied_timer_flags = 0;
		g_fx.applied_timer_ticks = 0;
	}

	/* 3. Apply non-disguised player scale + per-local-player HUD, flash, navpoints, sound. */
	data_iterator_new(&iterator, player_data);
	while ((player = (struct player_datum *)data_iterator_next(&iterator)) != NULL)
	{
		short slot = (short)DATUM_INDEX_TO_ABSOLUTE_INDEX(iterator.datum_index);

		if (player->quit_out_of_game || !VALID_INDEX(slot, MAXIMUM_TRACKED_PLAYERS))
			continue;

		if (g_fx.active && player->unit_index != NONE &&
			!(g_fx.entities[slot].flags & STUDIO_ENTITY_FLAG_DISGUISED))
		{
			struct object_datum *uobj = object_try_and_get(player->unit_index);
			if (uobj)
			{
				real want_scale = studio_fx_unpack_scale(g_fx.entities[slot].scale_q);
				if (fabs((double)(uobj->object.scale - want_scale)) > 0.005)
					uobj->object.scale = want_scale;
			}
		}

		if (player->local_player_index >= 0 && player->local_player_index < MAXIMUM_LOCAL_PLAYERS)
		{
			short lp = player->local_player_index;
			char const *want_hud = g_fx.active ? g_fx.hud_text[slot] : "";

			if (want_hud[0])
			{
				if (!g_fx.applied_hud[lp] || strncmp(g_fx.applied_hud_text[lp], want_hud, STUDIO_FX_HUD_TEXT_LEN) != 0)
				{
					wchar_t wide[STUDIO_FX_HUD_TEXT_LEN];
					int ci;
					for (ci = 0; ci < STUDIO_FX_HUD_TEXT_LEN - 1 && want_hud[ci]; ci++)
						wide[ci] = (wchar_t)(unsigned char)want_hud[ci];
					wide[ci] = 0;
					hud_enable_custom_state_message(lp, TRUE);
					hud_set_state_text(lp, wide);
					g_fx.applied_hud[lp] = TRUE;
					snprintf(g_fx.applied_hud_text[lp], sizeof(g_fx.applied_hud_text[lp]), "%s", want_hud);
				}
			}
			else if (g_fx.applied_hud[lp])
			{
				hud_enable_custom_state_message(lp, FALSE);
				g_fx.applied_hud[lp] = FALSE;
				g_fx.applied_hud_text[lp][0] = '\0';
			}

			/* Sync navpoints for this local player's team/unit */
			if (player->unit_index != NONE)
			{
				for (i = 0; i < STUDIO_FX_NAVPOINTS_MAX; i++)
				{
					long prev_obj = g_fx.active_nav_objects[lp][i];
					long want_obj = NONE;
					byte team_bit = (player->team_index == 0) ? 1 : 2;

					if (g_fx.active && g_fx.navpoints[i].active &&
						(g_fx.navpoints[i].team_mask & team_bit) != 0 &&
						resolved_world_nav_objs[i] != player->unit_index)
					{
						want_obj = resolved_world_nav_objs[i];
					}
					if (prev_obj != want_obj)
					{
						if (prev_obj != NONE)
							hud_unit_deactivate_nav_point_with_object(player->unit_index, prev_obj);
						if (want_obj != NONE && object_try_and_get(want_obj))
						{
							hud_unit_activate_nav_point_with_object(
								g_fx.navpoints[i].nav_type, player->unit_index, want_obj, 0.5f);
						}
						g_fx.active_nav_objects[lp][i] = want_obj;
					}
				}
			}

			/* Flash trigger (one-shot per sequence bump) */
			if (g_fx.active && g_fx.flash_seq != g_fx.applied_flash_seq &&
				(g_fx.flash_target_slot == NO_PLAYER || g_fx.flash_target_slot == (byte)slot))
			{
				player_effect_screen_fade_in(
					(real)g_fx.flash_rgba[0] / 255.0f,
					(real)g_fx.flash_rgba[1] / 255.0f,
					(real)g_fx.flash_rgba[2] / 255.0f,
					g_fx.flash_ticks > 0 ? g_fx.flash_ticks : 12);
			}

			/* Targeted sound (plays for matching local player) */
			if (g_fx.active && g_fx.world_sound_seq != g_fx.applied_world_sound_seq &&
				g_fx.world_sound_tag != NONE &&
				tag_index_is_group(g_fx.world_sound_tag, SOUND_DEFINITION_TAG) &&
				g_fx.world_sound_target == (byte)slot)
			{
				studio_fx_play_world_sound_local();
			}
		}
	}
	/* Global / untargeted world sound fires once outside local-player loop */
	if (g_fx.active && g_fx.world_sound_seq != g_fx.applied_world_sound_seq &&
		g_fx.world_sound_tag != NONE &&
		tag_index_is_group(g_fx.world_sound_tag, SOUND_DEFINITION_TAG) &&
		g_fx.world_sound_target == NO_PLAYER)
	{
		studio_fx_play_world_sound_local();
	}
	g_fx.applied_flash_seq = g_fx.flash_seq;
	g_fx.applied_world_sound_seq = g_fx.world_sound_seq;
}

/* ---------- networking hooks */

void network_studio_fx_reset(void)
{
	short i, lp;

	csmemset(&g_fx, 0, sizeof(g_fx));
	for (i = 0; i < MAXIMUM_TRACKED_PLAYERS; i++)
		g_fx.entities[i].definition_index = NONE;
	for (i = 0; i < STUDIO_FX_CATALOG_MAX; i++)
		g_fx.catalog[i] = NONE;
	for (i = 0; i < STUDIO_FX_TAUNTS_MAX; i++)
		g_fx.taunts[i] = NONE;
	for (i = 0; i < STUDIO_FX_FORGE_PROPS_MAX; i++)
		g_fx.local_forge_objects[i] = NONE;
	for (lp = 0; lp < MAXIMUM_LOCAL_PLAYERS; lp++)
	{
		for (i = 0; i < STUDIO_FX_NAVPOINTS_MAX; i++)
			g_fx.active_nav_objects[lp][i] = NONE;
	}
	g_fx.world_sound_tag = NONE;
	g_fx.flash_target_slot = NO_PLAYER;
	g_fx.world_sound_target = NO_PLAYER;
}

void network_studio_fx_send(long machine_index)
{
	if (game_connection() != _game_connection_network_server || !g_fx.active)
		return;
	studio_fx_send_entity_message(machine_index, NO_PLAYER, NONE);
	studio_fx_send_fx_message(machine_index);
}

boolean network_studio_fx_handles_message(word const *message, word size)
{
	struct distributed_message_header header;

	if (size < sizeof(header))
		return FALSE;
	memcpy(&header, message, sizeof(header));
	return header.type == _distributed_message_studio_entity ||
		header.type == _distributed_message_studio_fx;
}

void network_studio_fx_handle_message(long machine_index, word const *data, word size)
{
	struct distributed_message_header hdr;

	if (machine_index != NONE || game_connection() != _game_connection_network_client ||
		!game_in_progress() || main_menu_is_active() || network_connection_last_read_was_unreliable() ||
		size < sizeof(hdr))
	{
		return;
	}
	memcpy(&hdr, data, sizeof(hdr));
	if (GET_MESSAGE_TYPE(hdr.header) != 2 || hdr.count != 1)
		return;

	if (hdr.type == _distributed_message_studio_entity &&
		size == sizeof(struct distributed_studio_entity_message))
	{
		struct distributed_studio_entity_message msg;
		short i;

		memcpy(&msg, data, sizeof(msg));
		g_fx.active = msg.active != 0;
		for (i = 0; i < MAXIMUM_TRACKED_PLAYERS; i++)
		{
			struct distributed_studio_entity_entry e = msg.players[i];
			if (e.definition_index != NONE && !studio_fx_def_valid(e.definition_index, FALSE, 8.0f))
				e.definition_index = NONE;
			if (e.definition_index == NONE)
				e.flags &= (byte)~(STUDIO_ENTITY_FLAG_DISGUISED | STUDIO_ENTITY_FLAG_LOCKED);
			g_fx.entities[i] = e;
		}
		if (msg.sound_seq != g_fx.applied_entity_sound_seq &&
			msg.sound_player != NO_PLAYER && msg.sound_player < MAXIMUM_TRACKED_PLAYERS &&
			msg.sound_tag_index != NONE)
		{
			g_fx.applied_entity_sound_seq = msg.sound_seq;
			studio_fx_play_player_sound_local((short)msg.sound_player, msg.sound_tag_index);
		}
	}
	else if (hdr.type == _distributed_message_studio_fx &&
		size == sizeof(struct distributed_studio_fx_message))
	{
		struct distributed_studio_fx_message msg;
		short i;

		memcpy(&msg, data, sizeof(msg));
		g_fx.active = msg.active != 0;
		g_fx.timer_flags = (byte)(msg.timer_flags & (STUDIO_FX_TIMER_ENABLED | STUDIO_FX_TIMER_PAUSED));
		g_fx.timer_ticks = (short)PIN((int)msg.timer_ticks, 0, 32400);
		g_fx.timer_warn_ticks = (short)PIN((int)msg.timer_warn_ticks, 0, 3600);
		g_fx.flash_seq = msg.flash_seq;
		g_fx.flash_target_slot = (msg.flash_target_slot == NO_PLAYER || msg.flash_target_slot < MAXIMUM_TRACKED_PLAYERS)
			? msg.flash_target_slot : NO_PLAYER;
		for (i = 0; i < 4; i++)
			g_fx.flash_rgba[i] = msg.flash_rgba[i];
		g_fx.flash_ticks = (short)PIN((int)msg.flash_ticks, 0, 180);
		g_fx.world_sound_seq = msg.world_sound_seq;
		g_fx.world_sound_target = (msg.world_sound_target == NO_PLAYER || msg.world_sound_target < MAXIMUM_TRACKED_PLAYERS)
			? msg.world_sound_target : NO_PLAYER;
		g_fx.world_sound_tag = (msg.world_sound_tag != NONE &&
			tag_index_is_group(msg.world_sound_tag, SOUND_DEFINITION_TAG)) ? msg.world_sound_tag : NONE;
		g_fx.world_sound_spatial = (msg.world_sound_spatial && studio_fx_point_valid(&msg.world_sound_pos)) ? 1 : 0;
		if (g_fx.world_sound_spatial)
			g_fx.world_sound_pos = msg.world_sound_pos;
		else
			csmemset(&g_fx.world_sound_pos, 0, sizeof(g_fx.world_sound_pos));
		csmemset(g_fx.hud_text, 0, sizeof(g_fx.hud_text));
		for (i = 0; i < STUDIO_FX_HUD_SLOTS; i++)
		{
			if (msg.hud_entries[i].slot != NO_PLAYER &&
				VALID_INDEX(msg.hud_entries[i].slot, MAXIMUM_TRACKED_PLAYERS))
			{
				studio_fx_copy_safe_hud(g_fx.hud_text[msg.hud_entries[i].slot],
					msg.hud_entries[i].text, STUDIO_FX_HUD_TEXT_LEN);
			}
		}
		csmemset(g_fx.navpoints, 0, sizeof(g_fx.navpoints));
		for (i = 0; i < STUDIO_FX_NAVPOINTS_MAX; i++)
		{
			struct distributed_studio_navpoint nv = msg.navpoints[i];
			boolean target_ok = (nv.target_slot == NO_PLAYER || nv.target_slot < MAXIMUM_TRACKED_PLAYERS);
			boolean forge_ok = (nv.forge_slot == NONE ||
				(nv.forge_slot >= 0 && nv.forge_slot < STUDIO_FX_FORGE_PROPS_MAX));
			if (!nv.active || nv.nav_type < 0 || nv.nav_type > 7 || !target_ok || !forge_ok ||
				!studio_fx_point_valid(&nv.pos))
			{
				nv.active = 0;
			}
			g_fx.navpoints[i] = nv;
		}
		for (i = 0; i < STUDIO_FX_FORGE_PROPS_MAX; i++)
		{
			struct distributed_studio_forge_prop fp = msg.forge_props[i];
			if (fp.definition_index == NONE ||
				!tag_index_is_group(fp.definition_index, OBJECT_DEFINITION_TAG) ||
				!studio_fx_point_valid(&fp.pos))
			{
				fp.active = 0;
			}
			g_fx.forge_props[i] = fp;
		}
		studio_fx_sync_local_presentation();
	}
}

void network_studio_fx_tick(void)
{
	if (game_connection() == _game_connection_network_server)
	{
		if (g_fx.entity_dirty)
		{
			g_fx.entity_dirty = FALSE;
			studio_fx_send_entity_message(NONE, NO_PLAYER, NONE);
		}
		if (g_fx.fx_dirty)
		{
			g_fx.fx_dirty = FALSE;
			studio_fx_send_fx_message(NONE);
		}
	}
	studio_fx_sync_local_presentation();
}

/* ---------- map & gameplay API */

void network_studio_fx_initialize_for_new_map(void)
{
	static char const *const fallback_items[] =
	{
		"powerups\\health pack\\health pack",
		"powerups\\over shield\\over shield",
		"powerups\\active camouflage\\active camouflage",
		"weapons\\rocket launcher\\rocket launcher",
		"weapons\\sniper rifle\\sniper rifle",
		"weapons\\shotgun\\shotgun",
		"weapons\\assault rifle\\assault rifle"
	};
	static char const *const stock_taunts[] =
	{
		"sound\\sfx\\impulse\\teleporter\\teleporter_activate",
		"sound\\sfx\\weapons\\plasma_pistol\\pp_charge",
		"sound\\sfx\\weapons\\frag_grenade\\frag_bounce",
		"sound\\sfx\\impulse\\shield\\shield_depleted",
		"sound\\sfx\\weapons\\needler\\needler_reload",
		"sound\\sfx\\weapons\\pistol\\pistol_reload"
	};
	struct scenario const *scnr = global_scenario_get();
	long i;

	g_fx.catalog_count = 0;
	g_fx.taunt_count = 0;
	g_fx.taunt_cursor = 0;
	g_fx.timer_flags = 0;
	g_fx.timer_ticks = 0;
	g_fx.timer_warn_ticks = 0;
	g_fx.applied_timer_flags = 0;
	g_fx.applied_timer_ticks = 0;
	csmemset(g_fx.applied_hud, 0, sizeof(g_fx.applied_hud));
	csmemset(g_fx.applied_hud_text, 0, sizeof(g_fx.applied_hud_text));
	csmemset(g_fx.navpoints, 0, sizeof(g_fx.navpoints));
	csmemset(g_fx.forge_props, 0, sizeof(g_fx.forge_props));
	csmemset(g_fx.applied_forge, 0, sizeof(g_fx.applied_forge));
	for (i = 0; i < STUDIO_FX_FORGE_PROPS_MAX; i++)
		g_fx.local_forge_objects[i] = NONE;
	{
		short lp, nv;
		for (lp = 0; lp < MAXIMUM_LOCAL_PLAYERS; lp++)
		{
			for (nv = 0; nv < STUDIO_FX_NAVPOINTS_MAX; nv++)
				g_fx.active_nav_objects[lp][nv] = NONE;
		}
	}

	if (scnr)
	{
		for (i = 0; i < scnr->scenery_palette.count; i++)
		{
			struct scenario_object_palette_entry const *pal = TAG_BLOCK_GET_ELEMENT(
				&scnr->scenery_palette, i, struct scenario_object_palette_entry);
			if (studio_fx_def_valid(pal->reference.index, TRUE, 3.5f))
				studio_fx_catalog_add(pal->reference.index);
		}
		if (g_fx.catalog_count < 4)
		{
			for (i = 0; i < scnr->scenery_palette.count; i++)
			{
				struct scenario_object_palette_entry const *pal = TAG_BLOCK_GET_ELEMENT(
					&scnr->scenery_palette, i, struct scenario_object_palette_entry);
				if (studio_fx_def_valid(pal->reference.index, FALSE, 3.5f))
					studio_fx_catalog_add(pal->reference.index);
			}
		}
		if (g_fx.catalog_count < 6)
		{
			for (i = 0; i < scnr->equipment_palette.count; i++)
			{
				struct scenario_object_palette_entry const *pal = TAG_BLOCK_GET_ELEMENT(
					&scnr->equipment_palette, i, struct scenario_object_palette_entry);
				if (studio_fx_def_valid(pal->reference.index, FALSE, 3.5f))
					studio_fx_catalog_add(pal->reference.index);
			}
		}
		if (g_fx.catalog_count < 6)
		{
			for (i = 0; i < scnr->weapon_palette.count; i++)
			{
				struct scenario_object_palette_entry const *pal = TAG_BLOCK_GET_ELEMENT(
					&scnr->weapon_palette, i, struct scenario_object_palette_entry);
				if (studio_fx_def_valid(pal->reference.index, FALSE, 3.5f))
					studio_fx_catalog_add(pal->reference.index);
			}
		}
	}

	if (g_fx.catalog_count < 4)
	{
		for (i = 0; i < (long)(sizeof(fallback_items) / sizeof(fallback_items[0])); i++)
		{
			long idx = tag_loaded(OBJECT_DEFINITION_TAG, fallback_items[i]);
			if (studio_fx_def_valid(idx, FALSE, 3.5f))
				studio_fx_catalog_add(idx);
		}
	}

	for (i = 0; i < (long)(sizeof(stock_taunts) / sizeof(stock_taunts[0])); i++)
		studio_fx_taunt_add(tag_loaded(SOUND_DEFINITION_TAG, stock_taunts[i]));

	platform_log("studio_fx: catalog=%d props, taunts=%d", g_fx.catalog_count, g_fx.taunt_count);
}

void network_studio_fx_set_filters(char const *whitelist, char const *blacklist)
{
	snprintf(g_fx.whitelist, sizeof(g_fx.whitelist), "%s", whitelist ? whitelist : "");
	snprintf(g_fx.blacklist, sizeof(g_fx.blacklist), "%s", blacklist ? blacklist : "");
}

void network_studio_fx_set_active(boolean active)
{
	short i;

	g_fx.active = active;
	for (i = 0; i < MAXIMUM_TRACKED_PLAYERS; i++)
	{
		g_fx.entities[i].definition_index = NONE;
		g_fx.entities[i].locked_yaw = 0;
		g_fx.entities[i].flags = 0;
		g_fx.entities[i].scale_q = 0;
		g_fx.hud_text[i][0] = '\0';
	}
	csmemset(g_fx.navpoints, 0, sizeof(g_fx.navpoints));
	csmemset(g_fx.forge_props, 0, sizeof(g_fx.forge_props));
	g_fx.timer_flags = 0;
	g_fx.timer_ticks = 0;
	g_fx.entity_dirty = TRUE;
	g_fx.fx_dirty = TRUE;
	if (!active && game_in_progress() && !main_menu_is_active())
		studio_fx_sync_local_presentation();
}

void network_studio_fx_set_player_entity(short slot, long definition_index, real locked_yaw, byte flags, real scale)
{
	struct distributed_studio_entity_entry next;

	if (!VALID_INDEX(slot, MAXIMUM_TRACKED_PLAYERS))
		return;
	csmemset(&next, 0, sizeof(next));
	next.definition_index = definition_index;
	next.locked_yaw = studio_fx_pack_yaw(locked_yaw);
	next.flags = flags;
	next.scale_q = studio_fx_pack_scale(scale);
	if (next.definition_index == NONE)
		next.flags &= (byte)~(STUDIO_ENTITY_FLAG_DISGUISED | STUDIO_ENTITY_FLAG_LOCKED);

	if (memcmp(&g_fx.entities[slot], &next, sizeof(next)) != 0)
	{
		g_fx.entities[slot] = next;
		g_fx.entity_dirty = TRUE;
	}
}

void network_studio_fx_clear_player_entity(short slot)
{
	network_studio_fx_set_player_entity(slot, NONE, 0.0f, 0, 1.0f);
}

void network_studio_fx_get_player_entity(short slot, long *def_out, real *yaw_out, byte *flags_out, real *scale_out)
{
	if (!VALID_INDEX(slot, MAXIMUM_TRACKED_PLAYERS))
	{
		if (def_out) *def_out = NONE;
		if (yaw_out) *yaw_out = 0.0f;
		if (flags_out) *flags_out = 0;
		if (scale_out) *scale_out = 1.0f;
		return;
	}
	if (def_out) *def_out = g_fx.entities[slot].definition_index;
	if (yaw_out) *yaw_out = studio_fx_unpack_yaw(g_fx.entities[slot].locked_yaw);
	if (flags_out) *flags_out = g_fx.entities[slot].flags;
	if (scale_out) *scale_out = studio_fx_unpack_scale(g_fx.entities[slot].scale_q);
}

boolean network_studio_fx_emit_player_sound(short slot, long sound_tag_index)
{
	long snd = sound_tag_index;

	if (!g_fx.active || !VALID_INDEX(slot, MAXIMUM_TRACKED_PLAYERS))
		return FALSE;
	if (snd == NONE && g_fx.taunt_count > 0)
	{
		snd = g_fx.taunts[g_fx.taunt_cursor % g_fx.taunt_count];
		g_fx.taunt_cursor++;
	}
	if (snd == NONE)
		return FALSE;
	g_fx.entity_sound_seq++;
	studio_fx_play_player_sound_local(slot, snd);
	studio_fx_send_entity_message(NONE, (byte)slot, snd);
	return TRUE;
}

void network_studio_fx_set_hud_text(short slot, char const *text)
{
	char buf[STUDIO_FX_HUD_TEXT_LEN];
	short i;

	snprintf(buf, sizeof(buf), "%s", text ? text : "");
	if (slot == NONE)
	{
		for (i = 0; i < MAXIMUM_TRACKED_PLAYERS; i++)
		{
			if (strncmp(g_fx.hud_text[i], buf, STUDIO_FX_HUD_TEXT_LEN) != 0)
			{
				snprintf(g_fx.hud_text[i], sizeof(g_fx.hud_text[i]), "%s", buf);
				g_fx.fx_dirty = TRUE;
			}
		}
	}
	else if (VALID_INDEX(slot, MAXIMUM_TRACKED_PLAYERS))
	{
		if (strncmp(g_fx.hud_text[slot], buf, STUDIO_FX_HUD_TEXT_LEN) != 0)
		{
			snprintf(g_fx.hud_text[slot], sizeof(g_fx.hud_text[slot]), "%s", buf);
			g_fx.fx_dirty = TRUE;
		}
	}
}

void network_studio_fx_set_timer(boolean enabled, boolean paused, short ticks, short warn_ticks)
{
	byte flags = 0;

	if (enabled) flags |= STUDIO_FX_TIMER_ENABLED;
	if (paused) flags |= STUDIO_FX_TIMER_PAUSED;
	if (g_fx.timer_flags != flags || g_fx.timer_ticks != ticks || g_fx.timer_warn_ticks != warn_ticks)
	{
		g_fx.timer_flags = flags;
		g_fx.timer_ticks = ticks;
		g_fx.timer_warn_ticks = warn_ticks;
		g_fx.fx_dirty = TRUE;
	}
}

void network_studio_fx_flash_screen(short target_slot, real r, real g, real b, real a, short ticks)
{
	g_fx.flash_seq++;
	g_fx.flash_target_slot = (target_slot == NONE) ? NO_PLAYER : (byte)target_slot;
	g_fx.flash_rgba[0] = (byte)PIN((int)(r * 255.0f), 0, 255);
	g_fx.flash_rgba[1] = (byte)PIN((int)(g * 255.0f), 0, 255);
	g_fx.flash_rgba[2] = (byte)PIN((int)(b * 255.0f), 0, 255);
	g_fx.flash_rgba[3] = (byte)PIN((int)(a * 255.0f), 0, 255);
	g_fx.flash_ticks = ticks;
	g_fx.fx_dirty = TRUE;
}

void network_studio_fx_play_world_sound(short target_slot, boolean spatial, real_point3d const *pos, long sound_tag_index)
{
	if (sound_tag_index == NONE)
		return;
	g_fx.world_sound_seq++;
	g_fx.world_sound_target = (target_slot == NONE) ? NO_PLAYER : (byte)target_slot;
	g_fx.world_sound_spatial = spatial ? 1 : 0;
	g_fx.world_sound_tag = sound_tag_index;
	if (pos)
		g_fx.world_sound_pos = *pos;
	else
		csmemset(&g_fx.world_sound_pos, 0, sizeof(g_fx.world_sound_pos));
	g_fx.fx_dirty = TRUE;
}

void network_studio_fx_set_navpoint(short nav_slot, boolean active, byte team_mask, short nav_type,
	byte target_slot, signed char forge_slot, real_point3d const *pos)
{
	struct distributed_studio_navpoint next;

	if (!VALID_INDEX(nav_slot, STUDIO_FX_NAVPOINTS_MAX))
		return;
	csmemset(&next, 0, sizeof(next));
	next.active = active ? 1 : 0;
	next.team_mask = team_mask;
	next.nav_type = nav_type;
	next.target_slot = target_slot;
	next.forge_slot = forge_slot;
	if (pos)
		next.pos = *pos;
	if (memcmp(&g_fx.navpoints[nav_slot], &next, sizeof(next)) != 0)
	{
		g_fx.navpoints[nav_slot] = next;
		g_fx.fx_dirty = TRUE;
	}
}

int network_studio_fx_set_forge_prop(short forge_slot, long definition_index, real_point3d const *pos, real yaw, real scale)
{
	short i;
	struct distributed_studio_forge_prop next;

	if (forge_slot < 0)
	{
		for (i = 0; i < STUDIO_FX_FORGE_PROPS_MAX; i++)
		{
			if (!g_fx.forge_props[i].active)
			{
				forge_slot = i;
				break;
			}
		}
	}
	if (!VALID_INDEX(forge_slot, STUDIO_FX_FORGE_PROPS_MAX))
		return -1;

	csmemset(&next, 0, sizeof(next));
	if (definition_index != NONE && pos != NULL)
	{
		next.definition_index = definition_index;
		next.pos = *pos;
		next.yaw = studio_fx_pack_yaw(yaw);
		next.scale_q = studio_fx_pack_scale(scale);
		next.active = 1;
	}
	if (memcmp(&g_fx.forge_props[forge_slot], &next, sizeof(next)) != 0)
	{
		g_fx.forge_props[forge_slot] = next;
		g_fx.fx_dirty = TRUE;
	}
	return (int)forge_slot;
}

void network_studio_fx_clear_forge_props(void)
{
	csmemset(g_fx.forge_props, 0, sizeof(g_fx.forge_props));
	g_fx.fx_dirty = TRUE;
}

int network_studio_fx_catalog_count(void)
{
	return g_fx.catalog_count;
}

long network_studio_fx_catalog_tag(int index)
{
	if (index < 0 || index >= g_fx.catalog_count)
		return NONE;
	return g_fx.catalog[index];
}

void network_studio_fx_catalog_name(long def_index, char *out, size_t size)
{
	char const *path;
	char const *slash;

	if (!out || size == 0)
		return;
	if (def_index == NONE)
	{
		snprintf(out, size, "none");
		return;
	}
	path = tag_get_name(def_index);
	if (!path)
	{
		snprintf(out, size, "prop_%ld", def_index);
		return;
	}
	slash = strrchr(path, '\\');
	snprintf(out, size, "%s", slash ? slash + 1 : path);
}

real network_studio_fx_def_radius(long def_index)
{
	struct object_definition const *def;

	if (def_index == NONE || !tag_index_is_group(def_index, OBJECT_DEFINITION_TAG))
		return 0.75f;
	def = object_definition_get(def_index);
	return def ? def->object.bounding_radius : 0.75f;
}

/* ---------- engine source/ hooks */

boolean network_studio_fx_is_disguised_object(long object_index)
{
	return studio_fx_slot_from_object(object_index) != NONE;
}

boolean network_studio_fx_render_override(long object_index, long *model_index_out,
	real_matrix4x3 const **matrices_out, char const **perms_out)
{
	short slot = studio_fx_slot_from_object(object_index);
	long def_index;
	struct object_definition const *def;

	if (slot == NONE)
		return FALSE;
	def_index = g_fx.entities[slot].definition_index;
	def = object_definition_get(def_index);
	if (!def || def->object.model.index == NONE)
		return FALSE;
	if (studio_fx_build_matrices(object_index, slot, def_index) <= 0)
		return FALSE;

	*model_index_out = def->object.model.index;
	*matrices_out = g_fx.render_matrices[slot];
	*perms_out = g_fx.zero_render_perms;
	return TRUE;
}

boolean network_studio_fx_camera_following(long unit_index)
{
	struct unit_datum const *unit;
	short slot;

	if (!g_fx.active || unit_index == NONE)
		return FALSE;
	unit = unit_try_and_get(unit_index);
	if (!unit || TEST_FLAG(unit->object.damage_flags, _object_dead_bit) || unit->unit.player_index == NONE)
		return FALSE;
	slot = (short)DATUM_INDEX_TO_ABSOLUTE_INDEX(unit->unit.player_index);
	if (!VALID_INDEX(slot, MAXIMUM_TRACKED_PLAYERS))
		return FALSE;
	return (g_fx.entities[slot].flags & STUDIO_ENTITY_FLAG_THIRD_PERSON) != 0;
}

void network_studio_fx_override_bounds(long object_index, real_point3d *center, real *radius)
{
	short slot = studio_fx_slot_from_object(object_index);
	struct object_datum const *obj;
	struct object_definition const *def;
	real yaw, c, s, sc, r;
	real_point3d off;

	if (slot == NONE)
		return;
	def = object_definition_get(g_fx.entities[slot].definition_index);
	if (!def)
		return;
	obj = object_get(object_index);
	yaw = studio_fx_yaw_for_slot((struct unit_datum const *)obj, slot);
	sc = studio_fx_unpack_scale(g_fx.entities[slot].scale_q);
	c = (real)cos((double)yaw);
	s = (real)sin((double)yaw);
	off = def->object.bounding_offset;
	center->x = obj->object.position.x + (off.x * c - off.y * s) * sc;
	center->y = obj->object.position.y + (off.x * s + off.y * c) * sc;
	center->z = obj->object.position.z + off.z * sc;
	r = def->object.bounding_radius * sc;
	if (r > *radius)
		*radius = r;
}

boolean network_studio_fx_collision_instance(long object_index, struct collision_model_instance *instance)
{
	short slot = studio_fx_slot_from_object(object_index);
	long def_index;
	struct object_definition const *def;
	struct collision_model const *cm;
	short model_nodes;

	if (slot == NONE || !instance)
		return FALSE;
	def_index = g_fx.entities[slot].definition_index;
	def = object_definition_get(def_index);
	if (!def || def->object.collision_model.index == NONE)
		return FALSE;
	cm = collision_model_definition_get(def->object.collision_model.index);
	if (!cm || cm->nodes.count <= 0)
		return FALSE;
	model_nodes = studio_fx_build_matrices(object_index, slot, def_index);
	if (model_nodes <= 0)
		return FALSE;

	instance->object_index = object_index;
	instance->model = cm;
	instance->region_permutation_indices = g_fx.zero_collision_perms;
	instance->matrices = g_fx.render_matrices[slot];
	instance->node_count = (short)MIN(cm->nodes.count, (long)model_nodes);
	return TRUE;
}
