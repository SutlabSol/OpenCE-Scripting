/*
STUDIO_RUNTIME.C

Scans gametypes/<slug>.toml bundles and reads [studio] metadata + [script]
Lua 5.4 source (inline `lua` string or safe relative `script_file`).
*/

#include "studio_runtime.h"
#include "platform.h"
#include "port_config.h"
#include "posix.h"
#include "server_mode.h"
#include "server_toml.h"
#include "tomlc17.h"

#include <ctype.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static struct studio_gametype_def g_defs[STUDIO_GAMETYPES_MAX];
static int g_def_count = 0;
static int g_scanned = 0;
static struct studio_global_script g_globals[STUDIO_GLOBAL_SCRIPTS_MAX];
static int g_global_count = 0;
static int g_globals_scanned = 0;

static void copy_str(char *dst, size_t size, const char *src)
{
	if (!dst || size == 0)
		return;
	if (!src)
	{
		dst[0] = '\0';
		return;
	}
	snprintf(dst, size, "%s", src);
}

static void to_lower_str(char *s)
{
	for (; *s; s++)
		*s = (char)tolower((unsigned char)*s);
}

static const char *tab_str(toml_datum_t tab, const char *key, const char *fallback)
{
	toml_datum_t d;

	if (tab.type != TOML_TABLE)
		return fallback;
	d = toml_get(tab, key);
	return d.type == TOML_STRING ? d.u.s : fallback;
}

static int tab_bool(toml_datum_t tab, const char *key, int fallback)
{
	toml_datum_t d;

	if (tab.type != TOML_TABLE)
		return fallback;
	d = toml_get(tab, key);
	return d.type == TOML_BOOLEAN ? (d.u.boolean ? 1 : 0) : fallback;
}

static void free_all_global_scripts(void)
{
	int i;

	for (i = 0; i < g_global_count; i++)
	{
		free(g_globals[i].lua_source);
		g_globals[i].lua_source = NULL;
		g_globals[i].lua_length = 0;
		g_globals[i].name[0] = '\0';
	}
	g_global_count = 0;
}

static void free_all_defs(void)
{
	int i;

	for (i = 0; i < g_def_count; i++)
	{
		free(g_defs[i].lua_source);
		g_defs[i].lua_source = NULL;
		g_defs[i].lua_length = 0;
	}
	g_def_count = 0;
}

static int parse_studio_def(const char *folder, const char *slug, const char *full_path,
	const char *text, size_t size, struct studio_gametype_def *out)
{
	toml_result_t res;
	toml_datum_t base_d, name_d, studio_d, script_d;
	const char *inline_lua;
	const char *script_file;

	memset(out, 0, sizeof(*out));
	if (size > STUDIO_SCRIPT_MAX_BYTES)
		return 0;

	res = toml_parse(text, (int)size);
	if (!res.ok)
	{
		toml_free(res);
		return 0;
	}

	studio_d = toml_seek(res.toptab, "studio");
	script_d = toml_seek(res.toptab, "script");
	if (studio_d.type != TOML_TABLE && script_d.type != TOML_TABLE)
	{
		toml_free(res);
		return 0;
	}

	copy_str(out->slug, sizeof(out->slug), slug);
	copy_str(out->path, sizeof(out->path), full_path);
	base_d = toml_seek(res.toptab, "base");
	copy_str(out->base, sizeof(out->base), base_d.type == TOML_STRING ? base_d.u.s : "slayer");
	to_lower_str(out->base);

	name_d = toml_seek(res.toptab, "name");
	copy_str(out->name, sizeof(out->name), name_d.type == TOML_STRING ? name_d.u.s : slug);

	if (studio_d.type == TOML_TABLE)
	{
		copy_str(out->description, sizeof(out->description), tab_str(studio_d, "description", ""));
		copy_str(out->author, sizeof(out->author), tab_str(studio_d, "author", ""));
		out->sapp_compat = tab_bool(studio_d, "sapp_compat", 0);
		copy_str(out->script_file, sizeof(out->script_file), tab_str(studio_d, "script_file", ""));
	}

	inline_lua = NULL;
	if (script_d.type == TOML_TABLE)
	{
		inline_lua = tab_str(script_d, "lua", NULL);
		if (!out->script_file[0])
			copy_str(out->script_file, sizeof(out->script_file), tab_str(script_d, "file", ""));
		if (!out->sapp_compat)
			out->sapp_compat = tab_bool(script_d, "sapp_compat", 0);
	}

	script_file = out->script_file[0] ? out->script_file : NULL;
	if (inline_lua && inline_lua[0])
	{
		size_t len = strlen(inline_lua);
		if (len <= STUDIO_SCRIPT_MAX_BYTES)
		{
			out->lua_source = (char *)malloc(len + 1);
			if (out->lua_source)
			{
				memcpy(out->lua_source, inline_lua, len + 1);
				out->lua_length = len;
			}
		}
	}
	else if (script_file && server_gametype_script_path_valid(script_file) &&
		config_boolean("server.lua_allow_script_file"))
	{
		char spath[1200];
		size_t flen = 0;
		char *ftext;

		snprintf(spath, sizeof(spath), "%s/%s", folder, script_file);
		ftext = config_file_read(spath, &flen);
		if (ftext && flen > 0 && flen <= STUDIO_SCRIPT_MAX_BYTES)
		{
			out->lua_source = ftext;
			out->lua_length = flen;
		}
		else
		{
			free(ftext);
		}
	}

	toml_free(res);
	return 1;
}

static int compare_def_slug(const void *a, const void *b)
{
	return strcmp(((const struct studio_gametype_def *)a)->slug,
		((const struct studio_gametype_def *)b)->slug);
}

static void studio_gametypes_dir(char *out, size_t size)
{
#if HALO_SERVER_BUILD
	server_gametypes_folder(out, (int)size);
#else
	char folder[1024];

	config_folder(folder, sizeof(folder));
	snprintf(out, size, "%sgametypes", folder);
#endif
}

int studio_runtime_scan(void)
{
	char folder[1024];
	char entry[256];
	void *dir;

	free_all_defs();
	g_scanned = 1;
	studio_gametypes_dir(folder, sizeof(folder));
	dir = posix_directory_open(folder);
	if (!dir)
		return 0;

	while (posix_directory_next(dir, entry, sizeof(entry)) && g_def_count < STUDIO_GAMETYPES_MAX)
	{
		size_t len = strlen(entry);
		char slug[64];
		char full_path[1200];
		size_t file_size = 0;
		char *text;
		struct studio_gametype_def def;

		if (len < 6 || len - 5 >= sizeof(slug) || strcmp(entry + len - 5, ".toml") != 0)
			continue;
		snprintf(slug, sizeof(slug), "%.*s", (int)(len - 5), entry);
		if (!server_gametype_file_name_valid(slug))
			continue;
		snprintf(full_path, sizeof(full_path), "%s/%s", folder, entry);
		text = config_file_read(full_path, &file_size);
		if (!text)
			continue;
		if (parse_studio_def(folder, slug, full_path, text, file_size, &def))
			g_defs[g_def_count++] = def;
		free(text);
	}
	posix_directory_close(dir);

	if (g_def_count > 1)
		qsort(g_defs, (size_t)g_def_count, sizeof(g_defs[0]), compare_def_slug);

	studio_runtime_global_scripts_scan();
	platform_log("studio: scanned %s -> %d Lua Studio gametypes", folder, g_def_count);
	return g_def_count;
}

static int ascii_str_eq_ci(const char *a, const char *b);

static int global_script_path_safe(const char *p)
{
	size_t len;

	if (!p || !p[0])
		return 0;
	if (p[0] == '/' || p[0] == '\\' || strchr(p, ':') != NULL || strstr(p, "..") != NULL)
		return 0;
	len = strlen(p);
	if (len < 5 || len >= 128)
		return 0;
	if (!ascii_str_eq_ci(p + len - 4, ".lua"))
		return 0;
	return server_gametype_script_path_valid(p);
}

int studio_runtime_global_scripts_parse(const char *csv, char out_paths[][128], int max_paths)
{
	const char *p = csv;
	int count = 0;

	if (!csv || !out_paths || max_paths <= 0)
		return 0;
	while (*p && count < max_paths)
	{
		char item[128];
		size_t n = 0;
		int dup = 0;
		int i;

		while (*p && (*p == ',' || *p == ';' || *p == ' ' || *p == '\t' || *p == '\r' || *p == '\n'))
			p++;
		if (!*p)
			break;
		while (*p && *p != ',' && *p != ';' && *p != '\r' && *p != '\n')
		{
			if (n + 1 < sizeof(item))
				item[n++] = *p;
			p++;
		}
		item[n] = '\0';
		while (n > 0 && (item[n - 1] == ' ' || item[n - 1] == '\t'))
			item[--n] = '\0';
		if (n >= 2 && ((item[0] == '"' && item[n - 1] == '"') || (item[0] == '\'' && item[n - 1] == '\'')))
		{
			memmove(item, item + 1, n - 2);
			n -= 2;
			item[n] = '\0';
		}
		if (!global_script_path_safe(item))
			continue;
		for (i = 0; i < count; i++)
		{
			if (ascii_str_eq_ci(out_paths[i], item))
			{
				dup = 1;
				break;
			}
		}
		if (dup)
			continue;
		copy_str(out_paths[count], 128, item);
		count++;
	}
	return count;
}

int studio_runtime_global_scripts_scan(void)
{
	char folder[1024];
	char paths[STUDIO_GLOBAL_SCRIPTS_MAX][128];
	const char *cfg;
	int n, i;

	free_all_global_scripts();
	g_globals_scanned = 1;
	cfg = config_string("server.global_scripts");
	if (!cfg || !cfg[0])
		return 0;
	n = studio_runtime_global_scripts_parse(cfg, paths, STUDIO_GLOBAL_SCRIPTS_MAX);
	if (n <= 0)
		return 0;
	studio_gametypes_dir(folder, sizeof(folder));
	for (i = 0; i < n && g_global_count < STUDIO_GLOBAL_SCRIPTS_MAX; i++)
	{
		char spath[1200];
		size_t flen = 0;
		char *ftext;

		snprintf(spath, sizeof(spath), "%s/%s", folder, paths[i]);
		ftext = config_file_read(spath, &flen);
		if (ftext && flen > 0 && flen <= STUDIO_SCRIPT_MAX_BYTES)
		{
			copy_str(g_globals[g_global_count].name, sizeof(g_globals[g_global_count].name), paths[i]);
			g_globals[g_global_count].lua_source = ftext;
			g_globals[g_global_count].lua_length = flen;
			g_global_count++;
		}
		else
		{
			free(ftext);
			platform_log("studio: global script '%s' skipped (missing, empty, or > %d bytes)",
				paths[i], (int)STUDIO_SCRIPT_MAX_BYTES);
		}
	}
	if (g_global_count > 0)
		platform_log("studio: loaded %d global Lua script(s) from %s", g_global_count, folder);
	return g_global_count;
}

int studio_runtime_global_script_count(void)
{
	if (!g_globals_scanned)
		studio_runtime_global_scripts_scan();
	return g_global_count;
}

const struct studio_global_script *studio_runtime_global_script_get(int index)
{
	if (!g_globals_scanned)
		studio_runtime_global_scripts_scan();
	return (index >= 0 && index < g_global_count) ? &g_globals[index] : NULL;
}

int studio_runtime_count(void)
{
	if (!g_scanned)
		studio_runtime_scan();
	return g_def_count;
}

const struct studio_gametype_def *studio_runtime_get(int index)
{
	if (!g_scanned)
		studio_runtime_scan();
	return (index >= 0 && index < g_def_count) ? &g_defs[index] : NULL;
}

int studio_runtime_find_by_slug(const char *slug)
{
	int i;

	if (!slug || !slug[0])
		return -1;
	if (!g_scanned)
		studio_runtime_scan();
	for (i = 0; i < g_def_count; i++)
	{
		if (strcmp(g_defs[i].slug, slug) == 0)
			return i;
	}
	return -1;
}

int studio_runtime_storage_path(const char *slug, char *out, size_t size, char *tmp_out, size_t tmp_size)
{
	char folder[1024];
	char safe_slug[64];
	size_t i = 0;

	if (!out || size == 0)
		return 0;
	out[0] = '\0';
	if (tmp_out && tmp_size > 0)
		tmp_out[0] = '\0';

	if (slug && slug[0])
	{
		for (; slug[i] && i + 1 < sizeof(safe_slug); i++)
		{
			unsigned char c = (unsigned char)slug[i];
			safe_slug[i] = (isalnum(c) || c == '_' || c == '-') ? (char)tolower(c) : '_';
		}
	}
	if (i == 0)
		snprintf(safe_slug, sizeof(safe_slug), "default");
	else
		safe_slug[i] = '\0';

	studio_gametypes_dir(folder, sizeof(folder));
	posix_make_directory(folder);
	snprintf(out, size, "%s/_studio_storage_%s.dat", folder, safe_slug);
	if (tmp_out && tmp_size > 0)
		snprintf(tmp_out, tmp_size, "%s/_studio_storage_%s.dat.tmp", folder, safe_slug);
	return 1;
}

static int ascii_str_eq_ci(const char *a, const char *b)
{
	while (*a && *b)
	{
		if (tolower((unsigned char)*a) != tolower((unsigned char)*b))
			return 0;
		a++;
		b++;
	}
	return *a == '\0' && *b == '\0';
}

int studio_lua_command_allowed(const char *cmd)
{
	static const char *const allowed[] = {
		"sv_say", "say",
		"sv_kick", "kick",
		"sv_ban", "ban",
		"sv_map_next", "map_next",
		"sv_end_game", "end_game",
		"sv_teams_balance", "balance",
		"sv_timelimit", "timelimit",
		"sv_players", "players",
		"sv_status", "status",
		"bots"
	};
	char token[32];
	size_t len, i, ti = 0;

	if (!cmd)
		return 0;
	while (*cmd == ' ' || *cmd == '\t')
		cmd++;
	len = strlen(cmd);
	if (len == 0 || len > 240)
		return 0;
	for (i = 0; i < len; i++)
	{
		unsigned char c = (unsigned char)cmd[i];
		if (c < 0x20 || c == 0x7F || c == ';' || c == '(' || c == ')' ||
			c == '`' || c == '$' || c == '|')
			return 0;
	}
	for (i = 0; cmd[i] && cmd[i] != ' ' && cmd[i] != '\t'; i++)
	{
		if (ti + 1 >= sizeof(token))
			return 0;
		token[ti++] = cmd[i];
	}
	token[ti] = '\0';
	for (i = 0; i < sizeof(allowed) / sizeof(allowed[0]); i++)
	{
		if (ascii_str_eq_ci(token, allowed[i]))
			return 1;
	}
	return 0;
}
