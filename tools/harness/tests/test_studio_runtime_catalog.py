"""Studio runtime catalog capacity checks (port/linux/src/studio_runtime.c):
STUDIO_GAMETYPES_MAX = 128 capacity above the old 64-bundle ceiling, vanilla TOML
exclusion, lexicographic slug sorting, and clean re-scans."""

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from harness import CHECK_FAILED, build, function, mutated, read, run  # noqa: E402

CASES = ["over-64", "cap-128"]

RT_FUNCTIONS = (
    "copy_str",
    "to_lower_str",
    "tab_str",
    "tab_bool",
    "free_all_defs",
    "parse_studio_def",
    "compare_def_slug",
    "studio_gametypes_dir",
    "studio_runtime_scan",
    "studio_runtime_count",
    "studio_runtime_get",
    "studio_runtime_find_by_slug",
)


def generated(fault=None, fault_target=None):
    rt_h = read("port/linux/src/studio_runtime.h")
    if fault and fault_target == "studio_runtime.h":
        rt_h = mutated(rt_h, *fault)

    toml_c = read("port/linux/src/server_toml.c")
    rt_c = read("port/linux/src/studio_runtime.c")

    parts = [
        "static struct studio_gametype_def g_defs[STUDIO_GAMETYPES_MAX];",
        "static int g_def_count = 0;",
        "static int g_scanned = 0;",
        function(toml_c, "server_gametype_file_name_valid"),
        function(toml_c, "server_gametype_script_path_valid"),
    ]
    for fn in RT_FUNCTIONS:
        code = function(rt_c, fn)
        if fault and fn == fault_target:
            code = mutated(code, *fault)
        parts.append(code)

    return (
        ("tomlc17.h", read("port/third_party/tomlc17/tomlc17.h")),
        ("toml.inc", read("port/third_party/tomlc17/tomlc17.c")),
        ("server_rotation.h", read("port/linux/src/server_rotation.h")),
        ("server_toml.h", read("port/linux/src/server_toml.h")),
        ("studio_runtime.h", rt_h),
        ("under_test.inc", "\n".join(parts) + "\n"),
    )


@pytest.mark.parametrize("case", CASES)
def test_case(case):
    status, output = run(build("studio_runtime_catalog", generated()), case)
    assert status == 0, output


@pytest.mark.parametrize(
    "case, fault_target, fault",
    [
        (
            "over-64",
            "studio_runtime.h",
            ("STUDIO_GAMETYPES_MAX = 128,", "STUDIO_GAMETYPES_MAX = 64,"),
        ),
        (
            "over-64",
            "parse_studio_def",
            ("if (studio_d.type != TOML_TABLE && script_d.type != TOML_TABLE)", "if (0)"),
        ),
        (
            "over-64",
            "studio_runtime_scan",
            ("if (g_def_count > 1)", "if (0)"),
        ),
    ],
)
def test_negative_control(case, fault_target, fault):
    status, output = run(build("studio_runtime_catalog", generated(fault, fault_target)), case)
    assert status == CHECK_FAILED, output
