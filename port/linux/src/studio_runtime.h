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
	STUDIO_GAMETYPES_MAX = 64,
	STUDIO_SCRIPT_MAX_BYTES = 256 * 1024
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

#endif
