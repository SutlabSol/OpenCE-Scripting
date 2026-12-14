"""Studio Lua sandbox checks (`port/linux/src/studio_runtime.c` &
`server_toml.c`): allowlisted `server.command()` validation (rejecting shell/console
metacharacters, unknown commands, and overlong inputs) and safe parsing of
`server.global_scripts` CSV paths (rejecting traversal, absolute paths, and
non-`.lua` extensions)."""

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from harness import CHECK_FAILED, build, function, mutated, read, run  # noqa: E402

CASES = ["cmd-allowed", "cmd-denied", "global-parse-valid", "global-parse-reject"]


def generated(fault=None, fault_fn=None):
    rt_c = read("port/linux/src/studio_runtime.c")
    toml_c = read("port/linux/src/server_toml.c")

    parts = [function(toml_c, "server_gametype_script_path_valid")]
    for fn in (
        "copy_str",
        "ascii_str_eq_ci",
        "studio_lua_command_allowed",
        "global_script_path_safe",
        "studio_runtime_global_scripts_parse",
    ):
        code = function(rt_c, fn)
        if fault and fn == fault_fn:
            code = mutated(code, *fault)
        parts.append(code)

    return (("under_test.inc", "\n".join(parts) + "\n"),)


@pytest.mark.parametrize("case", CASES)
def test_case(case):
    status, output = run(build("studio_lua_sandbox", generated()), case)
    assert status == 0, output


@pytest.mark.parametrize(
    "case, fault_fn, fault",
    [
        (
            "cmd-denied",
            "studio_lua_command_allowed",
            ("c == ';' || c == '(' || c == ')' ||\n\t\t\t", ""),
        ),
        (
            "cmd-denied",
            "studio_lua_command_allowed",
            ("return 0;\n}", "return 1;\n}"),
        ),
        (
            "global-parse-valid",
            "studio_runtime_global_scripts_parse",
            ("dup = 1;", "dup = 0;"),
        ),
        (
            "global-parse-reject",
            "studio_runtime_global_scripts_parse",
            ("if (!global_script_path_safe(item))\n\t\t\tcontinue;", "if (0)\n\t\t\tcontinue;"),
        ),
    ],
)
def test_negative_control(case, fault_fn, fault):
    status, output = run(build("studio_lua_sandbox", generated(fault, fault_fn)), case)
    assert status == CHECK_FAILED, output
