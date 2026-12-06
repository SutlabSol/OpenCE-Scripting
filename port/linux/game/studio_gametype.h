/*
STUDIO_GAMETYPE.H

Pure-C game-layer bridge connecting Lua 5.4 Studio gametypes (studio_lua.c)
and generalized client FX/entity sync (network_studio_fx.c) to OpenCE.
*/

#ifndef HALO_STUDIO_GAMETYPE_H
#define HALO_STUDIO_GAMETYPE_H

struct game_engine;
struct game_variant;
struct game_variant_options;

enum
{
	STUDIO_OPTIONS_MAGIC = 'S'
};

/* Slot tagging inside game_variant_options.reserved[0..1] (zero wire impact). */
short studio_gametype_options_slot(struct game_variant_options const *options);
void studio_gametype_options_set_slot(struct game_variant_options *options, short mp_slot);

/* Catalog queries (MP STUDIO bank). */
short studio_gametype_mp_count(void);
wchar_t const *studio_gametype_mp_display_name(short mp_slot);
void studio_gametype_mp_description(short mp_slot, wchar_t *text, short size);
void studio_gametype_mp_build(short mp_slot, struct game_variant *variant, struct game_variant_options *options);
boolean studio_gametype_mp_by_name(char const *name, struct game_variant *variant, struct game_variant_options *options);
long studio_gametype_reload(char *summary, long summary_size);

/* Engine & MP simulation hooks. */
struct game_engine *studio_gametype_engine_get(struct game_engine *base_engine);
boolean studio_gametype_should_spawn_player(long player_index);
void studio_gametype_postspawn(long player_index);
void studio_gametype_player_killed(long killing_player_index, long dead_player_index, boolean friendly_fire);
boolean studio_gametype_intercept_lethal_damage(long victim_unit_index, long attacker_player_index);
long studio_gametype_target_player(long viewer_player_index);
real studio_gametype_damage_multiplier(long damaging_player_index, long damaged_player_index);
real studio_gametype_melee_multiplier(long unit_index);
boolean studio_gametype_headshot_kills(long object_index, boolean shot);
boolean studio_gametype_no_fall_damage(void);
boolean studio_gametype_reflexive_damage(void);
boolean studio_gametype_chat_command(long player_index, char const *text);

/* Weapon/Vehicle/Equipment remaps registered dynamically by studio.remap(). */
long studio_gametype_remap_weapon(long definition_index);
long studio_gametype_remap_vehicle(long definition_index);
long studio_gametype_remap_equipment(long definition_index);

#endif
