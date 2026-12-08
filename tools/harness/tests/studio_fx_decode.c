/*
STUDIO_FX_DECODE.C (test)

Unit & adversarial message decoding tests for port/linux/game/network_studio_fx.c:
Msg 108/109 dispatch, client/server authority checks, untrusted payload clamping,
non-finite coordinate rejection, and 128-player per-machine HUD slot packing.
*/

#include "harness.h"
#include <math.h>

typedef unsigned short word;

enum
{
	MAXIMUM_TRACKED_PLAYERS = 128,
	MAXIMUM_LOCAL_PLAYERS = 4,
	MAXIMUM_NODES_PER_MODEL = 64,
	MAXIMUM_REGIONS_PER_OBJECT = 8,
	NO_PLAYER = 0xFF,
	OBJECT_DEFINITION_TAG = 0x6F626A65,
	SOUND_DEFINITION_TAG = 0x736E6421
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

#define GET_MESSAGE_TYPE(h) (((h) >> 2) & 3)
#define VALID_INDEX(index, count) ((index) >= 0 && (index) < (count))
#define PIN(v, lo, hi) ((v) < (lo) ? (lo) : ((v) > (hi) ? (hi) : (v)))
#define csmemset memset
#define csmemcpy memcpy

typedef struct
{
	real n[3];
	real v[3];
	real scale;
	real_point3d position;
} real_matrix4x3;

#include "studio_fx_defs.inc"

static int connection = _game_connection_network_client;
static boolean playing = TRUE;
static boolean menu_active = FALSE;
static boolean unreliable = FALSE;

static long fake_client_machines[8];
static short fake_client_count = 0;
static long fake_player_machine[MAXIMUM_TRACKED_PLAYERS];

static int sent_count = 0;
static long sent_machines[8];
static struct distributed_studio_fx_message sent_fx_msgs[8];

static long fake_valid_object_tag = 100;
static long fake_valid_sound_tag = 200;
static boolean fake_def_ok = TRUE;
static int play_sound_calls = 0;
static int sync_presentation_calls = 0;

static int game_connection(void) { return connection; }
static boolean game_in_progress(void) { return playing; }
static boolean main_menu_is_active(void) { return menu_active; }
static boolean network_connection_last_read_was_unreliable(void) { return unreliable; }

static short distributed_client_machines(long *machine_indices, short maximum)
{
	short n = fake_client_count < maximum ? fake_client_count : maximum;
	short i;
	for (i = 0; i < n; i++)
		machine_indices[i] = fake_client_machines[i];
	return n;
}

static boolean distributed_machine_has_player(long machine_index, short player_index)
{
	if (!VALID_INDEX(player_index, MAXIMUM_TRACKED_PLAYERS))
		return FALSE;
	return fake_player_machine[player_index] == machine_index;
}

static void distributed_send_to_machine_reliably(long machine_index, void const *data, byte type, int count,
	word size)
{
	(void)count;
	if (type == _distributed_message_studio_fx && size == sizeof(struct distributed_studio_fx_message) &&
		sent_count < 8)
	{
		sent_machines[sent_count] = machine_index;
		memcpy(&sent_fx_msgs[sent_count], data, sizeof(struct distributed_studio_fx_message));
		sent_count++;
	}
}

static boolean tag_index_is_group(long tag_index, long group_tag)
{
	if (group_tag == OBJECT_DEFINITION_TAG)
		return tag_index == fake_valid_object_tag;
	if (group_tag == SOUND_DEFINITION_TAG)
		return tag_index == fake_valid_sound_tag;
	return FALSE;
}

static boolean studio_fx_def_valid(long def_index, boolean for_scenery, real max_radius)
{
	(void)for_scenery;
	(void)max_radius;
	return fake_def_ok && def_index == fake_valid_object_tag;
}

static void studio_fx_play_player_sound_local(short slot, long sound_index)
{
	(void)slot;
	(void)sound_index;
	play_sound_calls++;
}

static void studio_fx_sync_local_presentation(void)
{
	sync_presentation_calls++;
}

#include "under_test.inc"

static word make_hdr(byte type, byte count)
{
	(void)type;
	(void)count;
	return (word)(2 << 2);
}

int main(int argc, char **argv)
{
	char const *case_name = argc > 1 ? argv[1] : "";

	memset(&g_fx, 0, sizeof(g_fx));

	CASE("handles")
	{
		struct distributed_studio_entity_message emsg;
		struct distributed_studio_fx_message fmsg;
		struct distributed_message_header other;

		memset(&emsg, 0, sizeof(emsg));
		memset(&fmsg, 0, sizeof(fmsg));
		memset(&other, 0, sizeof(other));
		emsg.header.type = _distributed_message_studio_entity;
		fmsg.header.type = _distributed_message_studio_fx;
		other.type = _distributed_message_vehicle_riding_map;

		CHECK(network_studio_fx_handles_message((word *)&emsg, sizeof(emsg)), "Msg 108 refused");
		CHECK(network_studio_fx_handles_message((word *)&fmsg, sizeof(fmsg)), "Msg 109 refused");
		CHECK(!network_studio_fx_handles_message((word *)&other, sizeof(other)), "unrelated type accepted");
		CHECK(!network_studio_fx_handles_message((word *)&fmsg, 4), "short header accepted");
		return 0;
	}

	CASE("authority")
	{
		struct distributed_studio_fx_message fmsg;

		memset(&fmsg, 0, sizeof(fmsg));
		fmsg.header.header = make_hdr(_distributed_message_studio_fx, 1);
		fmsg.header.type = _distributed_message_studio_fx;
		fmsg.header.count = 1;
		fmsg.active = 1;
		fmsg.timer_ticks = 900;

		connection = _game_connection_network_client;
		unreliable = FALSE;

		network_studio_fx_handle_message(3, (word *)&fmsg, sizeof(fmsg));
		CHECK(!g_fx.active, "spoofed client source accepted");

		unreliable = TRUE;
		network_studio_fx_handle_message(NONE, (word *)&fmsg, sizeof(fmsg));
		CHECK(!g_fx.active, "unreliable FX packet accepted");

		unreliable = FALSE;
		fmsg.header.count = 2;
		network_studio_fx_handle_message(NONE, (word *)&fmsg, sizeof(fmsg));
		CHECK(!g_fx.active, "bad count accepted");

		fmsg.header.count = 1;
		connection = _game_connection_network_server;
		network_studio_fx_handle_message(NONE, (word *)&fmsg, sizeof(fmsg));
		CHECK(!g_fx.active, "server processed client FX handler");

		connection = _game_connection_network_client;
		network_studio_fx_handle_message(NONE, (word *)&fmsg, sizeof(fmsg) - 1);
		CHECK(!g_fx.active, "truncated packet accepted");
		return 0;
	}

	CASE("entity-bounds")
	{
		struct distributed_studio_entity_message emsg;

		memset(&emsg, 0, sizeof(emsg));
		emsg.header.header = make_hdr(_distributed_message_studio_entity, 1);
		emsg.header.type = _distributed_message_studio_entity;
		emsg.header.count = 1;
		emsg.active = 1;
		emsg.players[0].definition_index = 9999; /* bad tag */
		emsg.players[0].flags = STUDIO_ENTITY_FLAG_DISGUISED | STUDIO_ENTITY_FLAG_LOCKED | STUDIO_ENTITY_FLAG_THIRD_PERSON;
		emsg.players[1].definition_index = fake_valid_object_tag;
		emsg.players[1].flags = STUDIO_ENTITY_FLAG_DISGUISED;
		emsg.sound_seq = 1;
		emsg.sound_player = 1;
		emsg.sound_tag_index = fake_valid_sound_tag;

		connection = _game_connection_network_client;
		play_sound_calls = 0;
		network_studio_fx_handle_message(NONE, (word *)&emsg, sizeof(emsg));
		CHECK(g_fx.active, "valid entity message ignored");
		CHECK(g_fx.entities[0].definition_index == NONE, "invalid entity tag kept");
		CHECK(!(g_fx.entities[0].flags & STUDIO_ENTITY_FLAG_DISGUISED), "disguise flag kept on invalid entity");
		CHECK(g_fx.entities[1].definition_index == fake_valid_object_tag, "valid entity cleared");
		CHECK(play_sound_calls == 1, "entity sound callback not fired");
		return 0;
	}

	CASE("fx-sanitize")
	{
		struct distributed_studio_fx_message fmsg;
		real zero = 0.0f;

		memset(&fmsg, 0, sizeof(fmsg));
		fmsg.header.header = make_hdr(_distributed_message_studio_fx, 1);
		fmsg.header.type = _distributed_message_studio_fx;
		fmsg.header.count = 1;
		fmsg.active = 1;
		fmsg.timer_ticks = 32700;
		fmsg.timer_warn_ticks = 9999;
		fmsg.flash_ticks = 999;
		fmsg.flash_target_slot = 250;
		fmsg.world_sound_spatial = 1;
		fmsg.world_sound_tag = fake_valid_sound_tag;
		fmsg.world_sound_pos.x = 50000.0f; /* out of bounds */

		fmsg.hud_entries[0].slot = 25;
		memset(fmsg.hud_entries[0].text, 'A', sizeof(fmsg.hud_entries[0].text));
		fmsg.hud_entries[0].text[0] = '\n';
		fmsg.hud_entries[0].text[1] = 0x1B;
		fmsg.hud_entries[0].text[2] = 'O';
		fmsg.hud_entries[0].text[3] = 'K';
		fmsg.hud_entries[0].text[4] = '\0';

		fmsg.navpoints[0].active = 1;
		fmsg.navpoints[0].nav_type = 99; /* bad nav_type */
		fmsg.navpoints[0].target_slot = NO_PLAYER;
		fmsg.navpoints[0].forge_slot = NONE;

		fmsg.navpoints[1].active = 1;
		fmsg.navpoints[1].nav_type = 1;
		fmsg.navpoints[1].target_slot = NO_PLAYER;
		fmsg.navpoints[1].forge_slot = NONE;
		fmsg.navpoints[1].pos.x = zero / zero; /* NaN */

		fmsg.forge_props[0].active = 1;
		fmsg.forge_props[0].definition_index = 777; /* invalid group */
		fmsg.forge_props[1].active = 1;
		fmsg.forge_props[1].definition_index = fake_valid_object_tag;
		fmsg.forge_props[1].pos.y = -20000.0f;

		connection = _game_connection_network_client;
		sync_presentation_calls = 0;
		network_studio_fx_handle_message(NONE, (word *)&fmsg, sizeof(fmsg));

		CHECK(sync_presentation_calls == 1, "local presentation sync not called");
		CHECK(g_fx.timer_ticks == 32400 && g_fx.timer_warn_ticks == 3600, "timers not clamped");
		CHECK(g_fx.flash_ticks == 180 && g_fx.flash_target_slot == NO_PLAYER, "flash not clamped");
		CHECK(!g_fx.world_sound_spatial, "out-of-bounds sound position accepted");
		CHECK(!strcmp(g_fx.hud_text[25], "OK"), "HUD control chars not stripped: %s", g_fx.hud_text[25]);
		CHECK(!g_fx.navpoints[0].active && !g_fx.navpoints[1].active, "bad navpoints kept active");
		CHECK(!g_fx.forge_props[0].active && !g_fx.forge_props[1].active, "bad forge props kept active");
		return 0;
	}

	CASE("hud-128p")
	{
		short i;

		for (i = 0; i < MAXIMUM_TRACKED_PLAYERS; i++)
			fake_player_machine[i] = -1;

		fake_client_count = 2;
		fake_client_machines[0] = 1;
		fake_client_machines[1] = 5;
		fake_player_machine[0] = 1;
		fake_player_machine[25] = 5;
		fake_player_machine[99] = 5;

		snprintf(g_fx.hud_text[0], sizeof(g_fx.hud_text[0]), "HOST SLOT");
		snprintf(g_fx.hud_text[25], sizeof(g_fx.hud_text[25]), "SLOT TWENTY FIVE");
		snprintf(g_fx.hud_text[99], sizeof(g_fx.hud_text[99]), "SLOT NINETY NINE");

		connection = _game_connection_network_server;
		sent_count = 0;
		studio_fx_send_fx_message(NONE);

		CHECK(sent_count == 2, "expected 2 per-machine FX sends, got %d", sent_count);
		CHECK(sent_machines[0] == 1 && sent_machines[1] == 5, "unexpected target machines");
		CHECK(sent_fx_msgs[0].hud_entries[0].slot == 0 &&
			!strcmp(sent_fx_msgs[0].hud_entries[0].text, "HOST SLOT") &&
			sent_fx_msgs[0].hud_entries[1].slot == NO_PLAYER,
			"machine 1 received wrong HUD slots");
		CHECK(sent_fx_msgs[1].hud_entries[0].slot == 25 &&
			!strcmp(sent_fx_msgs[1].hud_entries[0].text, "SLOT TWENTY FIVE") &&
			sent_fx_msgs[1].hud_entries[1].slot == 99 &&
			!strcmp(sent_fx_msgs[1].hud_entries[1].text, "SLOT NINETY NINE") &&
			sent_fx_msgs[1].hud_entries[2].slot == NO_PLAYER,
			"machine 5 missed high 128P slots or leaked slot 0");
		return 0;
	}

	fprintf(stderr, "unknown case: %s\n", case_name);
	return 2;
}
