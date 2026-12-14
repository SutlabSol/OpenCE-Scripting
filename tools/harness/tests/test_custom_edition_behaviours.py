"""Custom Edition per-draw stage-2 multipurpose swizzle (`nv2a_psh.c` /
`rasterizer_xbox_models.c`) and Gearbox/Chimera shader behaviour flags
(`custom_edition_cache.c` / `rasterizer_xbox_environment.c` /
`rasterizer_xbox_transparent_geometry.c`)."""

import re
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from harness import CHECK_FAILED, build, enum_with, function, mutated, read, run, structure  # noqa: E402

CASES = ["mp-swizzle-on", "mp-swizzle-off", "mp-stage-scope", "followed-behaviours"]


def extract_followed_define(cache_c: str) -> str:
    m = re.search(r"#define\s+FOLLOWED_BEHAVIOURS\s*\(.*?\)", cache_c, re.S)
    assert m, "could not find FOLLOWED_BEHAVIOURS in custom_edition_cache.c"
    return m.group(0)


def generated(fault=None, fault_target="texture_stage"):
    xgpu_h = read("port/linux/src/xgpu.h")
    psh_c = read("port/linux/src/nv2a_psh.c")
    formats_h = read("port/linux/game/cache_file_formats.h")
    cache_c = read("port/linux/game/custom_edition_cache.c")

    parts = [
        structure(xgpu_h, "xgpu_text"),
        enum_with(xgpu_h, "_xgpu_sampler_none"),
        structure(xgpu_h, "nv2a_pixel_shader_key"),
        "static BOOL black_zsprite_adds_nothing(const struct nv2a_pixel_shader_key *key) { (void)key; return 0; }",
        enum_with(psh_c, "_mode_none"),
        enum_with(formats_h, "_custom_edition_behaviour_gearbox_chicago_multiply"),
    ]

    followed = extract_followed_define(cache_c)
    if fault and fault_target == "followed":
        followed = mutated(followed, *fault)
    parts.append(followed)

    for fn in ("stage_mode", "stage_input", "dot_input", "sample", "texture_stage"):
        code = function(psh_c, fn)
        if fault and fault_target == "texture_stage" and fn == "texture_stage":
            code = mutated(code, *fault)
        parts.append(code)

    return (("under_test.inc", "\n".join(parts) + "\n"),)


@pytest.mark.parametrize("case", CASES)
def test_case(case):
    status, output = run(build("custom_edition_behaviours", generated()), case)
    assert status == 0, output


@pytest.mark.parametrize(
    "case, fault_target, fault",
    [
        ("mp-swizzle-on", "texture_stage", ("if (stage == 2 && key->ce_multipurpose_channels)", "if (0)")),
        ("mp-swizzle-on", "texture_stage", ("\\tt2 = t2.bgar;\\n", "\\tt2 = t2.rgba;\\n")),
        ("mp-swizzle-off", "texture_stage", ("if (stage == 2 && key->ce_multipurpose_channels)", "if (stage == 2)")),
        ("mp-stage-scope", "texture_stage", ("if (stage == 2 && key->ce_multipurpose_channels)", "if (key->ce_multipurpose_channels)")),
        ("followed-behaviours", "followed", ("1U << _custom_edition_behaviour_gearbox_chicago_multiply", "0U")),
        ("followed-behaviours", "followed", ("1U << _custom_edition_behaviour_gearbox_shader_environment_types", "0U")),
    ],
)
def test_negative_control(case, fault_target, fault):
    status, output = run(build("custom_edition_behaviours", generated(fault, fault_target)), case)
    assert status == CHECK_FAILED, output


def test_source_guards():
    models = read("source/rasterizer/xbox/rasterizer_xbox_models.c")
    env = read("source/rasterizer/xbox/rasterizer_xbox_environment.c")
    trans = read("source/rasterizer/xbox/rasterizer_xbox_transparent_geometry.c")
    assert "halo_custom_edition_multipurpose(custom_edition_cache_tags_loaded()" in models
    assert "halo_custom_edition_multipurpose(FALSE)" in models
    assert "_custom_edition_behaviour_gearbox_bump_attenuation" in env
    assert "_custom_edition_behaviour_alternate_bump_attenuation" in env
    assert "_custom_edition_behaviour_gearbox_shader_environment_types" in env
    assert "_custom_edition_behaviour_gearbox_chicago_multiply" in trans
