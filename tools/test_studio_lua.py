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
    assert len(presets) >= 19, f"Expected >= 19 studio presets, found {len(presets)}"
    for path in presets:
        assert re.fullmatch(r"[A-Za-z0-9_-]{1,58}", path.stem), f"Invalid slug: {path.name}"
        raw = path.read_bytes()
        assert len(raw) <= 256 * 1024, f"{path.name} exceeds 256 KiB"
        data = tomllib.loads(raw.decode("utf-8"))
        assert "base" in data and isinstance(data["base"], str), f"{path.name} missing base"
        assert "name" in data and isinstance(data["name"], str) and len(data["name"]) <= 11, (
            f"{path.name} invalid name"
        )
        assert "studio" in data or "script" in data, f"{path.name} must include [studio] or [script]"
        if "script" in data:
            script = data["script"]
            if "lua" in script:
                assert "coroutine." not in script["lua"], f"{path.name} uses removed coroutine library"


def test_studio_lua_sandbox_invariants():
    lua_c = (ROOT / "port/linux/game/studio_lua.c").read_text(encoding="utf-8")
    assert "luaopen_coroutine" not in lua_c
    assert 'lua_setglobal(L, "coroutine")' in lua_c
    assert "l_player_cooldown" in lua_c

    linux_build = (ROOT / "tools/linux_build.py").read_text(encoding="utf-8")
    assert "lcorolib.c" not in linux_build
    assert (ROOT / "port/third_party/lua54/LICENSE").is_file()
    assert not (ROOT / "port/third_party/lua54/lcorolib.c").exists()
