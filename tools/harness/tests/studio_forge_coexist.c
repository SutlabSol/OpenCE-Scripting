/*
STUDIO_FORGE_COEXIST.C (test)

Coexistence checks between Forge Phase 1 sidecars (port/linux/game/forge_sidecar.c)
and Studio runtime props / Prop Hunt catalogs (port/linux/game/network_studio_fx.c):
1. ClearStockObjects=1 skips stock placements while keeping Prop Hunt's scenario catalog intact.
2. Studio runtime Forge props spawn/delete independently of pre-existing Forge sidecar objects.
3. Inactive Studio has zero wire, render, collision, or camera effect on vanilla/Forge matches.
*/

#include "harness.h"
#include <ctype.h>
#include <math.h>
#include <stdint.h>

#ifndef _WIN32
#include <strings.h>
#define _stricmp strcasecmp
#endif

typedef unsigned short word;

enum
{
	MAXIMUM_TRACKED_PLAYERS = 128,
	MAXIMUM_LOCAL_PLAYERS = 4,
	MAXIMUM_NODES_PER_MODEL = 64,
	MAXIMUM_REGIONS_PER_OBJECT = 8,
	NO_PLAYER = 0xFF,
	OBJECT_DEFINITION_TAG = 0x6F626A65,
	SOUND_DEFINITION_TAG = 0x736E6421,
	_object_dead_bit = 4,
	_object_mask_biped = 1 << 0,
	_object_type_scenery = 6,
	_object_type_machine = 7,
	_object_type_control = 8,
	_object_type_light_fixture = 9,
	_object_type_vehicle = 1,
	_collision_test_structure_bit = 0,
	_collision_result_structure = 1
};

enum
{
	_game_connection_local,
	_game_connection_network_client,
	_game_connection_network_server
};

#include "message_ids.inc"

struct distributed_message_header
{
	word header;
	byte type, count;
	long game_time;
};

#define VALID_INDEX(index, count) ((unsigned)(index) < (unsigned)(count))
#define PIN(v, lo, hi) ((v) < (lo) ? (lo) : ((v) > (hi) ? (hi) : (v)))
#define MIN(a, b) ((a) < (b) ? (a) : (b))
#define NUMBEROF(a) (sizeof(a) / sizeof((a)[0]))
#define csmemset memset
#define csmemcpy memcpy

typedef struct
{
	real scale;
	real_vector3d forward;
	real_vector3d left;
	real_vector3d up;
	real_point3d position;
} real_matrix4x3;

struct tag_block
{
	long count;
	void *address;
};

#define TAG_BLOCK_GET_ELEMENT(b, i, t) (&((t *)(b)->address)[i])

struct tag_reference
{
	long group_tag;
	char const *name;
	long name_length;
	long index;
};

struct scenario_object_palette_entry
{
	struct tag_reference reference;
};

struct scenario_object_datum
{
	short type;
	short name_index;
	unsigned long placement_flags;
	short desired_permutation;
	real_point3d position;
	real_vector3d rotation;
	short palette_entry_index;
};

struct scenario
{
	struct tag_block scenery_palette;
	struct tag_block scenery;
	struct tag_block equipment_palette;
	struct tag_block weapon_palette;
	struct tag_block netgame_equipment;
};

struct object_definition
{
	struct
	{
		struct tag_reference model;
		struct tag_reference collision_model;
		real bounding_radius;
		real_point3d bounding_offset;
	} object;
};

struct model
{
	struct tag_block nodes;
};

struct collision_model
{
	struct tag_block nodes;
};

struct collision_model_instance
{
	long object_index;
	struct collision_model const *model;
	byte const *region_permutation_indices;
	real_matrix4x3 const *matrices;
	short node_count;
};

struct collision_result
{
	short type;
	struct { real_vector3d n; } plane;
};

struct object_datum
{
	boolean alive;
	long definition_index;
	struct
	{
		unsigned long damage_flags;
		real_point3d position;
		real scale;
	} object;
};

struct unit_datum
{
	boolean alive;
	long definition_index;
	struct
	{
		unsigned long damage_flags;
		real_point3d position;
		real scale;
	} object;
	struct
	{
		long player_index;
		real_vector3d aiming_vector;
	} unit;
};

struct object_placement_data
{
	long definition_index;
	long owner_object_index;
	real_point3d position;
	real_vector3d forward;
	real_vector3d up;
};

struct player_datum
{
	boolean quit_out_of_game;
	long unit_index;
	short local_player_index;
	short team_index;
};

struct hud_timer_state
{
	long reference_time;
	short ticks;
	short flash_cutoff;
	boolean enabled;
	boolean paused;
	short corner;
	short x;
	short y;
};

struct sound_location
{
	real_point3d position;
	real_vector3d forward;
};

struct data_iterator
{
	struct data_array *array;
	long index;
	long datum_index;
};

static void data_iterator_new(struct data_iterator *it, struct data_array *array)
{
	it->array = array;
	it->index = 0;
	it->datum_index = NONE;
}

static void *data_iterator_next(struct data_iterator *it)
{
	if (!it->array || it->index >= it->array->count)
		return NULL;
	it->datum_index = it->index;
	return it->array->data + (size_t)it->index++ * (size_t)it->array->size;
}

#include "studio_fx_defs.inc"
#include "forge_types.inc"

/* ---------- Fake world state */
static int connection = _game_connection_network_server;
static boolean playing = TRUE;
static boolean menu_active = FALSE;
static long fake_tick = 100;
static int sent_messages = 0;

static struct scenario fake_scenario;
static struct scenario_object_palette_entry fake_scenery_pal[4];
static struct scenario_object_datum fake_scenery_datums[2];
static struct object_definition fake_obj_defs[8];
static char const *fake_tag_names[8] = {
	"scenery\\crate\\crate",
	"scenery\\rock\\rock",
	"scenery\\barrel\\barrel",
	"scenery\\tree\\tree",
	"weapons\\pistol\\pistol",
	NULL, NULL, NULL
};
static struct model fake_model;
static struct collision_model fake_cm;

enum { FAKE_OBJECTS_MAX = 64 };
static struct object_datum fake_objects[FAKE_OBJECTS_MAX];
static struct player_datum fake_players[MAXIMUM_TRACKED_PLAYERS];
static struct data_array *player_data = NULL;
static struct hud_timer_state fake_timer;

#define FORGE_SIDECAR_MAX_SPAWNS 256
#define FORGE_SIDECAR_MAX_FLAGS 128
static struct forge_sidecar_spawn s_spawns[FORGE_SIDECAR_MAX_SPAWNS];
static int s_spawn_count = 0;
static struct forge_sidecar_netgame_flag s_flags[FORGE_SIDECAR_MAX_FLAGS];
static int s_flag_count = 0;
static int s_prespawn_active = 0;
static int s_prespawn_clear_stock = 0;
static struct forge_default_object_edit s_parsed_defs[FORGE_MAX_DEFAULT_OBJECT_EDITS];
static int s_parsed_def_count = 0;

static void platform_log(char const *format, ...) { (void)format; }
static int game_connection(void) { return connection; }
static boolean game_in_progress(void) { return playing; }
static boolean main_menu_is_active(void) { return menu_active; }
static long game_time_get(void) { return fake_tick; }
static struct scenario *global_scenario_get(void) { return &fake_scenario; }
static struct scenario *global_scenario_try_and_get(void) { return &fake_scenario; }

static struct tag_block *scenario_get_object_type_scenario_datums(
	struct scenario *scen, short object_type, long *out_elem_size)
{
	if (object_type == _object_type_scenery)
	{
		if (out_elem_size)
			*out_elem_size = (long)sizeof(struct scenario_object_datum);
		return &scen->scenery;
	}
	return NULL;
}

static struct tag_block *scenario_get_object_type_scenario_palette(
	struct scenario *scen, short object_type)
{
	return (object_type == _object_type_scenery) ? &scen->scenery_palette : NULL;
}

static boolean tag_index_is_group(long tag_index, long group_tag)
{
	return tag_index >= 0 && tag_index < 5 && group_tag == OBJECT_DEFINITION_TAG;
}

static unsigned long tag_get_group_tag(long index)
{
	return (index >= 0 && index < 5) ? 0x7363656Eu : 0u;
}

static char const *tag_get_name(long index)
{
	return (index >= 0 && index < 5) ? fake_tag_names[index] : NULL;
}

static long tag_loaded(long group_tag, char const *name)
{
	(void)group_tag;
	(void)name;
	return NONE;
}

static struct object_definition const *object_definition_get(long def_index)
{
	return (def_index >= 0 && def_index < 5) ? &fake_obj_defs[def_index] : NULL;
}

static struct model const *model_definition_get(long index)
{
	(void)index;
	return &fake_model;
}

static struct collision_model const *collision_model_definition_get(long index)
{
	(void)index;
	return &fake_cm;
}

static void model_get_node_matrices(struct model const *mdl, real_matrix4x3 *out,
	real_point3d const *pos, real_vector3d const *fwd, real_vector3d const *up)
{
	(void)mdl;
	(void)out;
	(void)pos;
	(void)fwd;
	(void)up;
}

static real dot_product3d(real_vector3d const *a, real_vector3d const *b)
{
	return a->i * b->i + a->j * b->j + a->k * b->k;
}

static void cross_product3d(real_vector3d const *a, real_vector3d const *b, real_vector3d *out)
{
	out->i = a->j * b->k - a->k * b->j;
	out->j = a->k * b->i - a->i * b->k;
	out->k = a->i * b->j - a->j * b->i;
}

static real normalize3d(real_vector3d *v)
{
	real len = (real)sqrt((double)(v->i * v->i + v->j * v->j + v->k * v->k));
	if (len > 0.0f)
	{
		v->i /= len;
		v->j /= len;
		v->k /= len;
	}
	return len;
}

static boolean collision_test_vector(unsigned long flags, real_point3d const *start,
	real_vector3d const *vec, long ignore, struct collision_result *out)
{
	(void)flags;
	(void)start;
	(void)vec;
	(void)ignore;
	(void)out;
	return FALSE;
}

static struct object_datum *object_try_and_get(long object_index)
{
	if (object_index < 0 || object_index >= FAKE_OBJECTS_MAX || !fake_objects[object_index].alive)
		return NULL;
	return &fake_objects[object_index];
}

static struct object_datum *object_get(long object_index)
{
	return &fake_objects[object_index];
}

static struct object_datum *object_try_and_get_and_verify_type(long object_index, unsigned long mask)
{
	(void)mask;
	return object_try_and_get(object_index);
}

static struct unit_datum *unit_try_and_get(long unit_index)
{
	return (struct unit_datum *)object_try_and_get(unit_index);
}

static void object_placement_data_new(struct object_placement_data *data, long def, long owner)
{
	memset(data, 0, sizeof(*data));
	data->definition_index = def;
	data->owner_object_index = owner;
	data->forward.i = 1.0f;
	data->up.k = 1.0f;
}

static long object_new(struct object_placement_data const *data)
{
	long i;
	for (i = 1; i < FAKE_OBJECTS_MAX; i++)
	{
		if (!fake_objects[i].alive)
		{
			memset(&fake_objects[i], 0, sizeof(fake_objects[i]));
			fake_objects[i].alive = TRUE;
			fake_objects[i].definition_index = data->definition_index;
			fake_objects[i].object.position = data->position;
			fake_objects[i].object.scale = 1.0f;
			return i;
		}
	}
	return NONE;
}

static void object_delete(long object_index)
{
	if (object_index >= 0 && object_index < FAKE_OBJECTS_MAX)
		fake_objects[object_index].alive = FALSE;
}

static struct player_datum const *distributed_player(short slot)
{
	return (slot >= 0 && slot < MAXIMUM_TRACKED_PLAYERS) ? &fake_players[slot] : NULL;
}

static short distributed_client_machines(long *out, short max)
{
	(void)out;
	(void)max;
	return 0;
}

static boolean distributed_machine_has_player(long machine_index, short slot)
{
	(void)machine_index;
	(void)slot;
	return FALSE;
}

static void distributed_send(void const *data, byte type, byte count, word size, int dest)
{
	(void)data;
	(void)type;
	(void)count;
	(void)size;
	(void)dest;
	sent_messages++;
}

static void distributed_send_to_machine_reliably(long m, void const *data, byte type, byte count, word size)
{
	(void)m;
	(void)data;
	(void)type;
	(void)count;
	(void)size;
	sent_messages++;
}

static void scripted_sound_new(long s, long u, real g) { (void)s; (void)u; (void)g; }
static void unattached_impulse_sound_new(long s, struct sound_location const *l, real g) { (void)s; (void)l; (void)g; }
static void unspatialized_impulse_sound_new(long s, real g) { (void)s; (void)g; }
static void hud_messaging_port_timer_get(struct hud_timer_state *out) { *out = fake_timer; }
static void hud_messaging_port_timer_set(struct hud_timer_state const *st) { fake_timer = *st; }
static void hud_enable_custom_state_message(short lp, boolean on) { (void)lp; (void)on; }
static void hud_set_state_text(short lp, wchar_t const *text) { (void)lp; (void)text; }
static void hud_unit_activate_nav_point_with_object(short t, long u, long o, real z) { (void)t; (void)u; (void)o; (void)z; }
static void hud_unit_deactivate_nav_point_with_object(long u, long o) { (void)u; (void)o; }
static void player_effect_screen_fade_in(real r, real g, real b, short t) { (void)r; (void)g; (void)b; (void)t; }

#define _distributed_to_clients_reliably 1

#include "under_test.inc"

static void reset_world(void)
{
	int i;

	connection = _game_connection_network_server;
	playing = TRUE;
	menu_active = FALSE;
	fake_tick = 100;
	sent_messages = 0;
	s_prespawn_active = 0;
	s_prespawn_clear_stock = 0;
	s_parsed_def_count = 0;
	memset(s_parsed_defs, 0, sizeof(s_parsed_defs));
	memset(fake_objects, 0, sizeof(fake_objects));
	memset(&fake_timer, 0, sizeof(fake_timer));
	for (i = 0; i < MAXIMUM_TRACKED_PLAYERS; i++)
	{
		fake_players[i].quit_out_of_game = TRUE;
		fake_players[i].unit_index = NONE;
		fake_players[i].local_player_index = NONE;
		fake_players[i].team_index = 0;
	}
	if (!player_data)
		player_data = game_state_data_new("players", 16, sizeof(struct player_datum));
	player_data->count = 0;

	for (i = 0; i < 4; i++)
	{
		fake_obj_defs[i].object.model.index = 10 + i;
		fake_obj_defs[i].object.collision_model.index = 20 + i;
		fake_obj_defs[i].object.bounding_radius = 0.8f;
		fake_scenery_pal[i].reference.group_tag = OBJECT_DEFINITION_TAG;
		fake_scenery_pal[i].reference.index = i;
		fake_scenery_pal[i].reference.name = fake_tag_names[i];
	}
	fake_model.nodes.count = 1;
	fake_cm.nodes.count = 1;

	fake_scenery_datums[0].palette_entry_index = 0;
	fake_scenery_datums[1].palette_entry_index = 1;
	fake_scenario.scenery_palette.count = 4;
	fake_scenario.scenery_palette.address = fake_scenery_pal;
	fake_scenario.scenery.count = 2;
	fake_scenario.scenery.address = fake_scenery_datums;
	fake_scenario.equipment_palette.count = 0;
	fake_scenario.equipment_palette.address = NULL;
	fake_scenario.weapon_palette.count = 0;
	fake_scenario.weapon_palette.address = NULL;
	fake_scenario.netgame_equipment.count = 2;
	fake_scenario.netgame_equipment.address = NULL;

	network_studio_fx_reset();
}

int main(int argc, char **argv)
{
	const char *case_name = argv[1];

	CASE("clear-stock-preserves-catalog")
	{
		char const *sidecar =
			"[ForgeState]\n"
			"ClearStockObjects=1\n";

		reset_world();
		CHECK(forge_sidecar_parse_prespawn_data(sidecar, &s_prespawn_clear_stock, s_parsed_defs,
			FORGE_MAX_DEFAULT_OBJECT_EDITS, &s_parsed_def_count) == 1, "sidecar parse failed");
		s_prespawn_active = 1;

		CHECK(forge_sidecar_should_skip_scenario_object(&fake_scenery_datums[0], &fake_scenario.scenery_palette) == 1,
			"ClearStockObjects=1 must skip stock scenario scenery");
		CHECK(forge_sidecar_should_skip_netgame_equipment_spawn(0) == 1,
			"ClearStockObjects=1 must skip stock netgame equipment");

		network_studio_fx_initialize_for_new_map();
		CHECK(network_studio_fx_catalog_count() == 4,
			"Prop Hunt scenery catalog must still read scenario palette (got %d)",
			network_studio_fx_catalog_count());
		CHECK(network_studio_fx_catalog_tag(0) == 0 && network_studio_fx_catalog_tag(3) == 3,
			"Prop Hunt catalog tags mismatch");
	}
	CASE("runtime-props-independent")
	{
		struct object_placement_data forge_place;
		long forge_obj;
		int slot;
		real_point3d pos = { 10.0f, 20.0f, 1.0f };
		long studio_obj;

		reset_world();
		s_prespawn_active = 1;
		s_prespawn_clear_stock = 1;

		/* Pre-existing Forge Phase 1 placed object on the map. */
		object_placement_data_new(&forge_place, 0, NONE);
		forge_obj = object_new(&forge_place);
		CHECK(forge_obj != NONE && fake_objects[forge_obj].alive, "Forge object failed to spawn");

		network_studio_fx_initialize_for_new_map();
		network_studio_fx_set_active(TRUE);
		slot = network_studio_fx_set_forge_prop(-1, 2, &pos, 1.57f, 1.25f);
		CHECK(slot == 0, "expected Studio prop slot 0, got %d", slot);
		studio_fx_sync_local_presentation();

		studio_obj = g_fx.local_forge_objects[0];
		CHECK(studio_obj != NONE && studio_obj != forge_obj && fake_objects[studio_obj].alive,
			"Studio runtime prop failed to spawn independently");

		network_studio_fx_clear_forge_props();
		studio_fx_sync_local_presentation();
		CHECK(!fake_objects[studio_obj].alive && g_fx.local_forge_objects[0] == NONE,
			"clearing Studio props must delete Studio object");
		CHECK(fake_objects[forge_obj].alive,
			"clearing Studio props must leave Forge sidecar object untouched");
	}
	CASE("vanilla-unaffected")
	{
		char const *sidecar =
			"[ForgeState]\n"
			"DEFAULT_EDIT|2003132784|1|0|0|0|0|0|0|0|0|0|pickup\n"
			"DEFAULT_INDEX|0|2|1\n";
		struct collision_model_instance inst;
		long model_out = NONE;
		real_matrix4x3 const *mats = NULL;
		char const *perms = NULL;

		reset_world();
		CHECK(forge_sidecar_parse_prespawn_data(sidecar, &s_prespawn_clear_stock, s_parsed_defs,
			FORGE_MAX_DEFAULT_OBJECT_EDITS, &s_parsed_def_count) == 1, "sidecar parse failed");
		s_prespawn_active = 1;

		CHECK(forge_sidecar_should_skip_netgame_equipment_spawn(0) == 0,
			"untargeted netgame equipment 0 must spawn");
		CHECK(forge_sidecar_should_skip_netgame_equipment_spawn(1) == 1,
			"deleted netgame equipment 1 must skip");

		/* Studio inactive: zero Msg 108/109 sends and zero render/collision/camera overrides. */
		network_studio_fx_set_active(FALSE);
		network_studio_fx_send(NONE);
		CHECK(sent_messages == 0, "inactive Studio transmitted %d messages", sent_messages);
		CHECK(!network_studio_fx_is_disguised_object(1), "inactive Studio reported disguised");
		CHECK(!network_studio_fx_render_override(1, &model_out, &mats, &perms), "inactive Studio overrode render");
		CHECK(!network_studio_fx_camera_following(1), "inactive Studio overrode camera");
		CHECK(!network_studio_fx_collision_instance(1, &inst), "inactive Studio overrode collision");
	}
	return 0;
}
