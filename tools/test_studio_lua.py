"""Checks Lua 5.4 Studio presets in deploy/studio_gametypes/ and sandbox
invariants in port/linux/game/studio_lua.c & tools/linux_build.py.

python -m pytest -q tools/test_studio_lua.py
"""

import re
import tomllib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
STUDIO_DIR = ROOT / "deploy/studio_gametypes"


def test_studio_lua_presets_valid():
    presets = sorted(STUDIO_DIR.glob("*.toml"))
    assert len(presets) >= 47, f"Expected >= 47 studio presets, found {len(presets)}"
    valid_studio_keys = {"description", "author", "script_file", "sapp_compat"}
    valid_script_keys = {"lua", "file", "sapp_compat"}
    for path in presets:
        assert re.fullmatch(r"[A-Za-z0-9_-]{1,58}", path.stem), f"Invalid slug: {path.name}"
        raw = path.read_bytes()
        assert len(raw) <= 256 * 1024, f"{path.name} exceeds 256 KiB"
        data = tomllib.loads(raw.decode("utf-8"))
        assert "base" in data and isinstance(data["base"], str), f"{path.name} missing base"
        assert "name" in data and isinstance(data["name"], str) and 1 <= len(data["name"]) <= 11, (
            f"{path.name} invalid name"
        )
        assert all(0x20 <= ord(c) <= 0x7E for c in data["name"]), f"{path.name} non-ASCII name"
        assert "studio" in data or "script" in data, f"{path.name} must include [studio] or [script]"
        if "studio" in data:
            bad_studio = set(data["studio"].keys()) - valid_studio_keys
            assert not bad_studio, f"{path.name} has invalid [studio] key(s): {bad_studio}"
        if "script" in data:
            script = data["script"]
            bad_script = set(script.keys()) - valid_script_keys
            assert not bad_script, f"{path.name} has invalid [script] key(s): {bad_script}"
            if "lua" in script:
                assert "coroutine." not in script["lua"], f"{path.name} uses removed coroutine library"


def test_studio_lua_sandbox_invariants():
    lua_c = (ROOT / "port/linux/game/studio_lua.c").read_text(encoding="utf-8")
    assert "luaopen_coroutine" not in lua_c
    assert 'lua_setglobal(L, "coroutine")' in lua_c
    assert "l_player_cooldown" in lua_c
    assert "StudioObject" in lua_c
    assert "studio_lua_command_allowed" in lua_c
    assert "studio_lua_can_dispatch" in lua_c
    assert "studio_runtime_global_script_count" in lua_c

    gt_c = (ROOT / "port/linux/game/studio_gametype.c").read_text(encoding="utf-8")
    for hook in (
        "studio_gametype_allow_vehicle_enter",
        "studio_gametype_on_weapon_pickup",
        "studio_gametype_on_projectile_impact",
        "studio_gametype_on_flag_score",
        "studio_gametype_on_king_player_hill",
        "studio_gametype_on_race_lap",
    ):
        assert hook in gt_c

    port_cfg = (ROOT / "port/linux/src/port_config.c").read_text(encoding="utf-8")
    readme = (ROOT / "port/linux/README.md").read_text(encoding="utf-8")
    assert '"server.global_scripts"' in port_cfg
    assert "`server.global_scripts`" in readme

    linux_build = (ROOT / "tools/linux_build.py").read_text(encoding="utf-8")
    assert "lcorolib.c" not in linux_build
    assert (ROOT / "port/third_party/lua54/LICENSE").is_file()
    assert not (ROOT / "port/third_party/lua54/lcorolib.c").exists()
