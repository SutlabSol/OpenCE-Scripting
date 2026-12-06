/*
NETWORK_STUDIO_FX.H

Generalized Studio presentation, entity model/scale/collision/camera override,
HUD text/timer/navpoint, screen flash, 3D sound, and stock-map Forge prop sync
(preserves HALO_PORT_NETWORK_VERSION = 44 via Msg 108 and Msg 109).
*/

#ifndef __NETWORK_STUDIO_FX_H
#define __NETWORK_STUDIO_FX_H
#pragma once

#include "network_distributed.h"

struct collision_model_instance;

enum
{
	STUDIO_ENTITY_FLAG_DISGUISED = 1 << 0,
	STUDIO_ENTITY_FLAG_LOCKED = 1 << 1,
	STUDIO_ENTITY_FLAG_THIRD_PERSON = 1 << 2,
	STUDIO_ENTITY_FLAG_SLOPE_ALIGN = 1 << 3,
	STUDIO_ENTITY_FLAG_HIDE_WEAPONS = 1 << 4
};

enum
{
	STUDIO_FX_TIMER_ENABLED = 1 << 0,
	STUDIO_FX_TIMER_PAUSED = 1 << 1
};

enum
{
	STUDIO_FX_NAVPOINTS_MAX = 8,
	STUDIO_FX_FORGE_PROPS_MAX = 24,
	STUDIO_FX_HUD_TEXT_LEN = 48,
	STUDIO_FX_HUD_SLOTS = 24
};

struct distributed_studio_entity_entry
{
	long definition_index;
	short locked_yaw;
	byte flags;
	byte scale_q; /* 0 = 1.0f, else 0.25f + (scale_q - 1) * 0.015f */
};

struct distributed_studio_entity_message
{
	struct distributed_message_header header;
	byte active;
	byte sound_player;
	word sound_seq;
	long sound_tag_index;
	struct distributed_studio_entity_entry players[MAXIMUM_TRACKED_PLAYERS];
};

struct distributed_studio_navpoint
{
	real_point3d pos;
	byte active;
	byte target_slot;   /* player slot 0..15 or NO_PLAYER */
	signed char forge_slot;   /* 0..23 or NONE */
	byte team_mask;     /* bit 0 = Red, bit 1 = Blue, 0xFF = all */
	short nav_type;
	short pad;
};

struct distributed_studio_forge_prop
{
	long definition_index;
	real_point3d pos;
	short yaw;
	byte scale_q;
	byte active;
};

struct distributed_studio_hud_entry
{
	byte slot; /* player slot 0..127 or NO_PLAYER (unused) */
	char text[STUDIO_FX_HUD_TEXT_LEN - 1];
};

struct distributed_studio_fx_message
{
	struct distributed_message_header header;
	byte active;
	byte timer_flags;
	short timer_ticks;
	short timer_warn_ticks;
	word flash_seq;
	byte flash_target_slot; /* player slot or NO_PLAYER for all */
	byte flash_rgba[4];
	byte pad0;
	short flash_ticks;
	word world_sound_seq;
	byte world_sound_target; /* player slot or NO_PLAYER for global/spatial */
	byte world_sound_spatial;
	long world_sound_tag;
	real_point3d world_sound_pos;
	struct distributed_studio_hud_entry hud_entries[STUDIO_FX_HUD_SLOTS];
	struct distributed_studio_navpoint navpoints[STUDIO_FX_NAVPOINTS_MAX];
	struct distributed_studio_forge_prop forge_props[STUDIO_FX_FORGE_PROPS_MAX];
};

/* ---------- networking hooks (network_distributed.c) */
void network_studio_fx_reset(void);
void network_studio_fx_send(long machine_index);
boolean network_studio_fx_handles_message(word const *message, word size);
void network_studio_fx_handle_message(long machine_index, word const *data, word size);
void network_studio_fx_tick(void);

/* ---------- map & gameplay API (studio_gametype.c / studio_lua.c) */
void network_studio_fx_initialize_for_new_map(void);
void network_studio_fx_set_filters(char const *whitelist, char const *blacklist);
void network_studio_fx_set_active(boolean active);
void network_studio_fx_set_player_entity(short slot, long definition_index, real locked_yaw, byte flags, real scale);
void network_studio_fx_clear_player_entity(short slot);
void network_studio_fx_get_player_entity(short slot, long *def_out, real *yaw_out, byte *flags_out, real *scale_out);
boolean network_studio_fx_emit_player_sound(short slot, long sound_tag_index);

void network_studio_fx_set_hud_text(short slot, char const *text);
void network_studio_fx_set_timer(boolean enabled, boolean paused, short ticks, short warn_ticks);
void network_studio_fx_flash_screen(short target_slot, real r, real g, real b, real a, short ticks);
void network_studio_fx_play_world_sound(short target_slot, boolean spatial, real_point3d const *pos, long sound_tag_index);
void network_studio_fx_set_navpoint(short nav_slot, boolean active, byte team_mask, short nav_type,
	byte target_slot, signed char forge_slot, real_point3d const *pos);
int network_studio_fx_set_forge_prop(short forge_slot, long definition_index, real_point3d const *pos, real yaw, real scale);
void network_studio_fx_clear_forge_props(void);

int network_studio_fx_catalog_count(void);
long network_studio_fx_catalog_tag(int index);
void network_studio_fx_catalog_name(long def_index, char *out, size_t size);
real network_studio_fx_def_radius(long def_index);

/* ---------- engine source/ hooks (C89 ABI) */
boolean network_studio_fx_is_disguised_object(long object_index);
boolean network_studio_fx_render_override(long object_index, long *model_index_out,
	real_matrix4x3 const **matrices_out, char const **perms_out);
boolean network_studio_fx_camera_following(long unit_index);
void network_studio_fx_override_bounds(long object_index, real_point3d *center, real *radius);
boolean network_studio_fx_collision_instance(long object_index, struct collision_model_instance *instance);

#endif
