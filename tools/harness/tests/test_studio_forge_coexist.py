"""Forge Phase 1 sidecars x Studio FX coexistence checks (forge_sidecar.c &
network_studio_fx.c): ClearStockObjects=1 preserves Prop Hunt's scenario palette
catalog, Studio runtime props spawn/clear without touching Forge objects, and
inactive Studio leaves vanilla/Forge matches untouched."""

import re
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from harness import CHECK_FAILED, build, enum_with, function, mutated, read, run, structure  # noqa: E402
from test_aim_assist import message_ids  # noqa: E402

CASES = [
    "clear-stock-preserves-catalog",
    "runtime-props-independent",
    "vanilla-unaffected",
]

FORGE_FUNCTIONS = (
    "forge_is_finite_float",
    "forge_valid_coord",
    "forge_valid_angle",
    "forge_clamp_int",
    "forge_sidecar_parse_default_edit_line",
    "forge_sidecar_parse_spawn_line",
    "forge_sidecar_parse_flag_line",
    "forge_sidecar_parse_prespawn_data",
    "forge_edit_is_equipment",
    "forge_edit_matches_tag",
    "forge_sidecar_should_skip_scenario_object",
    "forge_sidecar_should_skip_netgame_equipment_spawn",
)

STUDIO_FX_FUNCTIONS = (
    "studio_fx_finite_f",
    "studio_fx_point_valid",
    "studio_fx_play_world_sound_local",
    "studio_fx_pack_scale",
    "studio_fx_unpack_scale",
    "studio_fx_pack_yaw",
    "studio_fx_unpack_yaw",
    "studio_fx_csv_matches",
    "studio_fx_passes_filters",
    "studio_fx_slot_from_object",
    "studio_fx_def_valid",
    "studio_fx_catalog_add",
    "studio_fx_taunt_add",
    "studio_fx_yaw_for_slot",
    "studio_fx_build_matrices",
    "studio_fx_send_entity_message",
    "studio_fx_send_fx_message",
    "studio_fx_play_player_sound_local",
    "studio_fx_sync_local_presentation",
    "network_studio_fx_reset",
    "network_studio_fx_send",
    "network_studio_fx_initialize_for_new_map",
    "network_studio_fx_set_active",
    "network_studio_fx_set_forge_prop",
    "network_studio_fx_clear_forge_props",
    "network_studio_fx_catalog_count",
    "network_studio_fx_catalog_tag",
    "network_studio_fx_is_disguised_object",
    "network_studio_fx_render_override",
    "network_studio_fx_camera_following",
    "network_studio_fx_collision_instance",
)

CONTROLS = {
    "clear-stock-broken": (
        ("if (s_prespawn_clear_stock)\n\t\treturn 1;", "if (0)\n\t\treturn 1;"),
        "forge_sidecar_should_skip_scenario_object",
        "clear-stock-preserves-catalog",
    ),
    "catalog-dropped": (
        ("if (scnr)", "if (0)"),
        "network_studio_fx_initialize_for_new_map",
        "clear-stock-preserves-catalog",
    ),
    "studio-prop-not-deleted": (
        ("if (object_try_and_get(cur_obj))\n\t\t\t\t\tobject_delete(cur_obj);", "(void)cur_obj;"),
        "studio_fx_sync_local_presentation",
        "runtime-props-independent",
    ),
    "inactive-studio-sends": (
        ("if (game_connection() != _game_connection_network_server || !g_fx.active)", "if (0)"),
        "network_studio_fx_send",
        "vanilla-unaffected",
    ),
}


def generated(fault=None, fault_fn=None):
    fhb = read("port/linux/game/forge_cache_builder.h")
    fs_c = read("port/linux/game/forge_sidecar.c")
    forge_types = "\n".join([
        "#define FORGE_SIDECAR_PHYSICS_COUNT 3",
        "#define FORGE_TAG_PATH_MAX 256",
        "#define FORGE_MAX_DEFAULT_OBJECT_EDITS 256",
        enum_with(fhb, "FORGE_SCEN_CAT_NONE"),
        structure(fhb, "forge_default_object_edit"),
        structure(fs_c, "forge_sidecar_spawn"),
        structure(fs_c, "forge_sidecar_netgame_flag"),
    ])

    fx_h = read("port/linux/game/network_studio_fx.h")
    structs_start = fx_h.index("enum\n{\n\tSTUDIO_ENTITY_FLAG_DISGUISED")
    structs_end = fx_h.index("/* ---------- networking hooks")
    fx_defs = fx_h[structs_start:structs_end]

    fx_c = read("port/linux/game/network_studio_fx.c")
    g_fx_match = re.search(r"static struct\s*\{.*?\}\s*g_fx;", fx_c, re.S)
    assert g_fx_match, "could not extract g_fx from network_studio_fx.c"
    state_def = (
        "enum { STUDIO_FX_CATALOG_MAX = 48, STUDIO_FX_TAUNTS_MAX = 8 };\n"
        "static real const STUDIO_FX_PI = 3.14159265358979323846f;\n"
        + g_fx_match.group(0)
        + "\n"
    )

    parts = [state_def]
    for fn in FORGE_FUNCTIONS:
        code = function(fs_c, fn)
        if fault and fn == fault_fn:
            code = mutated(code, *fault)
        parts.append(code)
    for fn in STUDIO_FX_FUNCTIONS:
        code = function(fx_c, fn)
        if fault and fn == fault_fn:
            code = mutated(code, *fault)
        parts.append(code)

    return (
        ("message_ids.inc", message_ids()),
        ("studio_fx_defs.inc", fx_defs),
        ("forge_types.inc", forge_types),
        ("under_test.inc", "\n".join(parts) + "\n"),
    )


@pytest.mark.parametrize("case", CASES)
def test_case(case):
    status, output = run(build("studio_forge_coexist", generated()), case)
    assert status == 0, output


@pytest.mark.parametrize("control", sorted(CONTROLS))
def test_negative_control(control):
    fault, faulty_fn, case = CONTROLS[control]
    status, output = run(build("studio_forge_coexist", generated(fault, faulty_fn)), case)
    assert status == CHECK_FAILED, output
