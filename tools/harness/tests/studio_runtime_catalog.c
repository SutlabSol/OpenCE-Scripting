/*
STUDIO_RUNTIME_CATALOG.C (test)

Boundary and sorting regression tests for port/linux/src/studio_runtime.c:
STUDIO_GAMETYPES_MAX = 128 capacity, non-Studio TOML filtering, sorted slugs,
and clean re-scanning above the previous 64-entry limit.
*/

#include "harness.h"
#include <assert.h>
#include <ctype.h>

#define HALO_SERVER_BUILD 0
#include "server_rotation.h"
#include "server_toml.h"
#include "studio_runtime.h"
#include "tomlc17.h"
/* (tomlc17 is C11's; its warnings are its own) */
#ifndef static_assert
#define static_assert _Static_assert
#endif
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Weverything"
#include "toml.inc"
#pragma clang diagnostic pop

enum { FAKE_FILES_MAX = 160 };

struct fake_toml_file
{
	char name[64];
	char content[256];
};

static struct fake_toml_file fake_files[FAKE_FILES_MAX];
static int fake_file_count = 0;
static int fake_dir_cursor = 0;
static int fake_dir_marker = 1;

static void reset_fake_dir(void)
{
	fake_file_count = 0;
	fake_dir_cursor = 0;
}

static void add_fake_file(const char *name, const char *content)
{
	CHECK(fake_file_count < FAKE_FILES_MAX, "fake directory full");
	snprintf(fake_files[fake_file_count].name, sizeof(fake_files[fake_file_count].name), "%s", name);
	snprintf(fake_files[fake_file_count].content, sizeof(fake_files[fake_file_count].content), "%s", content);
	fake_file_count++;
}

static void config_folder(char *out, size_t size)
{
	snprintf(out, size, "/fake/");
}

static char *config_file_read(const char *path, size_t *out_size)
{
	const char *slash = strrchr(path, '/');
	const char *leaf = slash ? slash + 1 : path;
	int i;

	for (i = 0; i < fake_file_count; i++)
	{
		if (strcmp(fake_files[i].name, leaf) == 0)
		{
			size_t len = strlen(fake_files[i].content);
			char *buf = (char *)malloc(len + 1);
			CHECK(buf != NULL, "out of memory");
			memcpy(buf, fake_files[i].content, len + 1);
			if (out_size)
				*out_size = len;
			return buf;
		}
	}
	return NULL;
}

static int config_boolean(const char *key)
{
	(void)key;
	return 0;
}

static void *posix_directory_open(const char *path)
{
	(void)path;
	fake_dir_cursor = 0;
	return &fake_dir_marker;
}

static int posix_directory_next(void *dir, char *out, size_t size)
{
	(void)dir;
	if (fake_dir_cursor >= fake_file_count)
		return 0;
	snprintf(out, size, "%s", fake_files[fake_dir_cursor++].name);
	return 1;
}

static void posix_directory_close(void *dir)
{
	(void)dir;
}

static void posix_make_directory(const char *path)
{
	(void)path;
}

static void platform_log(const char *format, ...)
{
	(void)format;
}

int studio_runtime_global_scripts_scan(void)
{
	return 0;
}

#include "under_test.inc"

static void populate_studio_and_vanilla(int studio_total, int vanilla_total)
{
	int i;

	reset_fake_dir();
	/* Add in reverse order so sorting is exercised on every scan. */
	for (i = studio_total - 1; i >= 0; i--)
	{
		char fname[64];
		char body[256];
		snprintf(fname, sizeof(fname), "mode_%03d.toml", i);
		snprintf(body, sizeof(body),
			"base = \"slayer\"\n"
			"name = \"Mode%03d\"\n"
			"[studio]\n"
			"description = \"Test %d\"\n"
			"[script]\n"
			"lua = \"studio.on('tick', function() end)\"\n",
			i, i);
		add_fake_file(fname, body);
	}
	for (i = 0; i < vanilla_total; i++)
	{
		char fname[64];
		char body[256];
		snprintf(fname, sizeof(fname), "vanilla_%02d.toml", i);
		snprintf(body, sizeof(body),
			"base = \"slayer\"\n"
			"name = \"Van%02d\"\n"
			"[universal]\n"
			"score_to_win = 25\n",
			i);
		add_fake_file(fname, body);
	}
}

int main(int argc, char **argv)
{
	const char *case_name = argv[1];

	CASE("over-64")
	{
		const struct studio_gametype_def *first;
		const struct studio_gametype_def *last;
		int count;

		populate_studio_and_vanilla(96, 4);
		count = studio_runtime_scan();
		CHECK(count == 96, "expected 96 studio bundles (>64), got %d", count);
		CHECK(studio_runtime_count() == 96, "count mismatch: %d", studio_runtime_count());

		first = studio_runtime_get(0);
		last = studio_runtime_get(95);
		CHECK(first != NULL && strcmp(first->slug, "mode_000") == 0,
			"expected sorted first slug mode_000, got %s", first ? first->slug : "(null)");
		CHECK(last != NULL && strcmp(last->slug, "mode_095") == 0,
			"expected sorted last slug mode_095, got %s", last ? last->slug : "(null)");
		CHECK(studio_runtime_find_by_slug("mode_070") == 70,
			"expected mode_070 at index 70, got %d", studio_runtime_find_by_slug("mode_070"));
		CHECK(studio_runtime_find_by_slug("vanilla_00") == -1,
			"vanilla non-Studio bundle must not be indexed");
	}
	CASE("cap-128")
	{
		int count;

		CHECK(STUDIO_GAMETYPES_MAX == 128, "expected STUDIO_GAMETYPES_MAX == 128, got %d",
			(int)STUDIO_GAMETYPES_MAX);
		populate_studio_and_vanilla(140, 2);
		count = studio_runtime_scan();
		CHECK(count == 128, "expected scan capped at 128, got %d", count);
		CHECK(studio_runtime_get(127) != NULL, "slot 127 should be populated");
		CHECK(studio_runtime_get(128) == NULL, "slot 128 must be NULL");

		/* Re-scan with a smaller set to confirm previous entries clear cleanly. */
		populate_studio_and_vanilla(12, 1);
		count = studio_runtime_scan();
		CHECK(count == 12, "expected 12 after re-scan, got %d", count);
		CHECK(studio_runtime_get(12) == NULL, "stale slot 12 remained after re-scan");
	}
	return 0;
}
