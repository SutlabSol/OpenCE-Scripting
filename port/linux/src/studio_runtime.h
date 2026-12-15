/*
STUDIO_RUNTIME.H

Platform catalog and Lua 5.4 script loader for OpenCE Studio gametypes
(gametypes/<slug>.toml). Shared across platform/game ABI using plain C89 structs.
*/

#ifndef __HALO_LINUX_STUDIO_RUNTIME_H
#define __HALO_LINUX_STUDIO_RUNTIME_H

#include <stddef.h>

enum
{
	/* 128 slots (~192 KiB static .bss) fit inside game_variant_options.reserved[1] (0..255) */
	STUDIO_GAMETYPES_MAX = 128,
	STUDIO_GLOBAL_SCRIPTS_MAX = 8,
	STUDIO_SCRIPT_MAX_BYTES = 256 * 1024
};

struct studio_global_script
{
	char name[128];
	char *lua_source;
	size_t lua_length;
};

struct studio_gametype_def
{
	char slug[64];
	char name[12];
	char base[64];
	char description[128];
	char author[64];
	int sapp_compat;
	char script_file[128];
	char path[1024];
	char *lua_source;
	size_t lua_length;
};

int studio_runtime_scan(void);
int studio_runtime_count(void);
const struct studio_gametype_def *studio_runtime_get(int index);
int studio_runtime_find_by_slug(const char *slug);
int studio_runtime_storage_path(const char *slug, char *out, size_t size, char *tmp_out, size_t tmp_size);
int studio_lua_command_allowed(const char *cmd);
int studio_runtime_global_scripts_parse(const char *csv, char out_paths[][128], int max_paths);
int studio_runtime_global_scripts_scan(void);
int studio_runtime_global_script_count(void);
const struct studio_global_script *studio_runtime_global_script_get(int index);

#endif
