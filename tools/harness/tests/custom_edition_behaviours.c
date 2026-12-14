#include "harness.h"
#include <stdarg.h>
#include <stdint.h>

typedef unsigned long DWORD;
typedef int BOOL;
enum
{
	D3DRS_PSDOTMAPPING = 0,
	D3DRS_PSINPUTTEXTURE = 1,
	D3DRS_PSCOMPAREMODE = 2,
	D3DRS_PS_MAX = 20
};
#define SAMPLE_BIAS ""

struct xgpu_text;
void xgpu_text_append(struct xgpu_text *text, const char *format, ...);

#include "under_test.inc"

void xgpu_text_append(struct xgpu_text *text, const char *format, ...)
{
	va_list args;
	int needed;

	if (!text->buffer)
	{
		text->capacity = 4096;
		text->buffer = (char *)calloc(1, text->capacity);
		text->length = 0;
	}
	va_start(args, format);
	needed = vsnprintf(text->buffer + text->length, text->capacity - text->length, format, args);
	va_end(args);
	if (needed > 0 && text->length + (unsigned long)needed < text->capacity)
		text->length += (unsigned long)needed;
}

static char *emit_stage(int stage, unsigned long mode, unsigned char sampler, unsigned char ce_multipurpose)
{
	struct xgpu_text text;
	struct nv2a_pixel_shader_key key;

	memset(&text, 0, sizeof(text));
	memset(&key, 0, sizeof(key));
	key.texture_modes = mode << (5 * stage);
	key.sampler_type[stage] = sampler;
	key.ce_multipurpose_channels = ce_multipurpose;
	texture_stage(&text, &key, stage);
	return text.buffer ? text.buffer : (char *)calloc(1, 1);
}

int main(int argc, char **argv)
{
	const char *case_name = argv[1];

	CASE("mp-swizzle-on")
	{
		char *glsl = emit_stage(2, _mode_project2d, _xgpu_sampler_2d, 1);
		CHECK(strstr(glsl, "t2 = t2.bgar;") != NULL, "missing stage 2 CE multipurpose swizzle: %s", glsl);
		free(glsl);
	}
	CASE("mp-swizzle-off")
	{
		char *glsl = emit_stage(2, _mode_project2d, _xgpu_sampler_2d, 0);
		CHECK(strstr(glsl, "bgar") == NULL, "unexpected CE multipurpose swizzle when disabled: %s", glsl);
		free(glsl);
	}
	CASE("mp-stage-scope")
	{
		char *glsl = emit_stage(0, _mode_project2d, _xgpu_sampler_2d, 1);
		CHECK(strstr(glsl, "bgar") == NULL, "CE multipurpose swizzle leaked onto stage 0: %s", glsl);
		free(glsl);
	}
	CASE("followed-behaviours")
	{
		uint32_t mask = FOLLOWED_BEHAVIOURS;
		CHECK((mask & (1U << _custom_edition_behaviour_gearbox_chicago_multiply)) != 0,
			"FOLLOWED_BEHAVIOURS missing gearbox_chicago_multiply");
		CHECK((mask & (1U << _custom_edition_behaviour_alternate_bump_attenuation)) != 0,
			"FOLLOWED_BEHAVIOURS missing alternate_bump_attenuation");
		CHECK((mask & (1U << _custom_edition_behaviour_gearbox_bump_attenuation)) != 0,
			"FOLLOWED_BEHAVIOURS missing gearbox_bump_attenuation");
		CHECK((mask & (1U << _custom_edition_behaviour_gearbox_shader_environment_types)) != 0,
			"FOLLOWED_BEHAVIOURS missing gearbox_shader_environment_types");
		CHECK((mask & (1U << _custom_edition_behaviour_gearbox_meters)) == 0,
			"FOLLOWED_BEHAVIOURS unexpectedly claims full gearbox_meters");
		CHECK((mask & (1U << _custom_edition_behaviour_old_widescreen_fix)) == 0,
			"FOLLOWED_BEHAVIOURS unexpectedly claims full old_widescreen_fix");
		CHECK((mask & (1U << _custom_edition_behaviour_embedded_lua)) == 0,
			"FOLLOWED_BEHAVIOURS unexpectedly claims embedded_lua");
	}
	return 0;
}
