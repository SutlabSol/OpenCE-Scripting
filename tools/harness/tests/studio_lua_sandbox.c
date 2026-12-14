#include "harness.h"
#include <ctype.h>

#include "under_test.inc"

int main(int argc, char **argv)
{
	const char *case_name = argv[1];

	CASE("cmd-allowed")
	{
		CHECK(studio_lua_command_allowed("sv_say hello world") == 1, "sv_say denied");
		CHECK(studio_lua_command_allowed("  SV_KICK 2") == 1, "case-insensitive SV_KICK denied");
		CHECK(studio_lua_command_allowed("sv_ban 3") == 1, "sv_ban denied");
		CHECK(studio_lua_command_allowed("sv_map_next") == 1, "sv_map_next denied");
		CHECK(studio_lua_command_allowed("sv_end_game") == 1, "sv_end_game denied");
		CHECK(studio_lua_command_allowed("balance") == 1, "balance denied");
		CHECK(studio_lua_command_allowed("sv_timelimit 15") == 1, "sv_timelimit denied");
		CHECK(studio_lua_command_allowed("bots 8") == 1, "bots denied");
	}
	CASE("cmd-denied")
	{
		char overlong[256];
		CHECK(studio_lua_command_allowed(NULL) == 0, "NULL allowed");
		CHECK(studio_lua_command_allowed("") == 0, "empty allowed");
		CHECK(studio_lua_command_allowed("   \t ") == 0, "whitespace allowed");
		CHECK(studio_lua_command_allowed("sv_map bloodgulch ctf") == 0, "sv_map allowed");
		CHECK(studio_lua_command_allowed("quit") == 0, "quit allowed");
		CHECK(studio_lua_command_allowed("shutdown") == 0, "shutdown allowed");
		CHECK(studio_lua_command_allowed("sv_password secret") == 0, "sv_password allowed");
		CHECK(studio_lua_command_allowed("sv_say hi; quit") == 0, "semicolon allowed");
		CHECK(studio_lua_command_allowed("sv_say (quit)") == 0, "parens allowed");
		CHECK(studio_lua_command_allowed("sv_say hi\nquit") == 0, "newline allowed");
		CHECK(studio_lua_command_allowed("sv_say `id`") == 0, "backtick allowed");
		CHECK(studio_lua_command_allowed("sv_say $PATH") == 0, "dollar allowed");
		CHECK(studio_lua_command_allowed("sv_say a|b") == 0, "pipe allowed");
		memset(overlong, 'a', sizeof(overlong));
		memcpy(overlong, "sv_say ", 7);
		overlong[241] = '\0';
		CHECK(studio_lua_command_allowed(overlong) == 0, "overlong command (>240 bytes) allowed");
	}
	CASE("global-parse-valid")
	{
		char out[8][128];
		int n = studio_runtime_global_scripts_parse(
			" admin.lua , scripts/balance.lua ; 'modes/koth.lua' , \"admin.lua\" ",
			out, 8);
		CHECK(n == 3, "expected 3 unique paths, got %d", n);
		CHECK(strcmp(out[0], "admin.lua") == 0, "unexpected item 0: %s", out[0]);
		CHECK(strcmp(out[1], "scripts/balance.lua") == 0, "unexpected item 1: %s", out[1]);
		CHECK(strcmp(out[2], "modes/koth.lua") == 0, "unexpected item 2: %s", out[2]);

		n = studio_runtime_global_scripts_parse(
			"s1.lua,s2.lua,s3.lua,s4.lua,s5.lua,s6.lua,s7.lua,s8.lua,s9.lua,s10.lua",
			out, 8);
		CHECK(n == 8, "expected cap at 8 global scripts, got %d", n);
	}
	CASE("global-parse-reject")
	{
		char out[8][128];
		int n = studio_runtime_global_scripts_parse(
			"../secret.lua, sub/../../evil.lua, /etc/passwd.lua, C:\\evil.lua, readme.txt, , ok_1.lua",
			out, 8);
		CHECK(n == 1, "expected only 1 safe path (ok_1.lua), got %d", n);
		CHECK(strcmp(out[0], "ok_1.lua") == 0, "unexpected surviving path: %s", out[0]);
	}
	return 0;
}
