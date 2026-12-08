"""Studio entity & FX distributed messages (port/linux/game/network_studio_fx.c):
message recognition, host authority & unreliable datagram rejection, entity disguise
index sanitizing, HUD/timer/flash/navpoint/Forge prop bounds, and 128-player
per-machine HUD packing without overflowing Wire v44 slots."""

import re
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from harness import CHECK_FAILED, build, function, mutated, read, run  # noqa: E402
from test_aim_assist import message_ids  # noqa: E402

CASES = ["handles", "authority", "entity-bounds", "fx-sanitize", "hud-128p"]

FUNCTIONS = (
    "studio_fx_finite_f",
    "studio_fx_point_valid",
    "studio_fx_copy_safe_hud",
    "studio_fx_send_fx_message",
    "network_studio_fx_handles_message",
    "network_studio_fx_handle_message",
)

CONTROLS = {
    "client-spoof": (("machine_index != NONE ||", "FALSE ||"), "network_studio_fx_handle_message", "authority"),
    "unreliable-accepted": (
        ("network_connection_last_read_was_unreliable() ||", "FALSE ||"),
        "network_studio_fx_handle_message",
        "authority",
    ),
    "nan-coord-accepted": (("!studio_fx_point_valid(&nv.pos)", "0"), "network_studio_fx_handle_message", "fx-sanitize"),
    "hud-ctrl-kept": (("if (c >= 0x20 && c < 0x7F)", "if (1)"), "studio_fx_copy_safe_hud", "fx-sanitize"),
    "hud-128p-leak": (
        ("&& distributed_machine_has_player(target_machine, i)", ""),
        "studio_fx_send_fx_message",
        "hud-128p",
    ),
}


def generated(fault=None, faulty_function=None):
    fx_h = read("port/linux/game/network_studio_fx.h")
    fx_c = read("port/linux/game/network_studio_fx.c")

    structs_start = fx_h.index("enum\n{\n\tSTUDIO_ENTITY_FLAG_DISGUISED")
    structs_end = fx_h.index("/* ---------- networking hooks")
    header_defs = fx_h[structs_start:structs_end]

    g_fx_match = re.search(r"static struct\s*\{.*?\}\s*g_fx;", fx_c, re.S)
    assert g_fx_match, "could not extract g_fx struct from network_studio_fx.c"
    state_def = (
        "enum { STUDIO_FX_CATALOG_MAX = 48, STUDIO_FX_TAUNTS_MAX = 8 };\n"
        "static real const STUDIO_FX_PI = 3.14159265358979323846f;\n"
        + g_fx_match.group(0)
        + "\n"
    )

    protos = (
        "static boolean studio_fx_def_valid(long def_index, boolean for_scenery, real max_radius);\n"
        "static void studio_fx_play_player_sound_local(short slot, long sound_index);\n"
        "static void studio_fx_sync_local_presentation(void);\n"
    )

    body = ""
    for fn in FUNCTIONS:
        code = function(fx_c, fn)
        if fault and fn == faulty_function:
            code = mutated(code, *fault)
        body += code + "\n"

    return (
        ("message_ids.inc", message_ids()),
        ("studio_fx_defs.inc", header_defs),
        ("under_test.inc", state_def + protos + body),
    )


@pytest.mark.parametrize("case", CASES)
def test_case(case):
    status, output = run(build("studio_fx_decode", generated()), case)
    assert status == 0, output


@pytest.mark.parametrize("control", sorted(CONTROLS))
def test_negative_control(control):
    fault, faulty_fn, case = CONTROLS[control]
    status, output = run(build("studio_fx_decode", generated(fault, faulty_fn)), case)
    assert status == CHECK_FAILED and "check failed:" in output, output
