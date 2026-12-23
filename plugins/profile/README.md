# Profile

**Start Claude Code with only what the work needs.**

A profile names the plugins, MCP servers, tools and skills that load. Fewer of them means a smaller first request.

## Use

```
ccm                  pick a profile
ccm research         start with it
ccm research -c      continue the last conversation under it
ccm -p "..."         any other arguments go to the `minimal` profile
```

In a session, `/profiles` opens a full-window view of every profile, and Esc closes it. There you can:

- turn plugins and MCP servers on and off; each press saves the file, and it applies from the next start
- create a profile as a copy of the selected one
- copy the command that continues this conversation under another profile, to run after `/exit`

`/profiles switch` skips the view: pick a profile in a dialog and the command is copied. The dialog holds four, so with more than four other profiles the view opens instead.

The view does not edit descriptions or tools, and it does not delete profiles. Do that in the file.

## Profiles

One file each, `~/.claude/profiles/<name>.json`. Create `minimal.json` first; it is the default.

```json
{
  "description": "Shown in the picker",
  "plugins": ["press@juhyeonni", "profile@juhyeonni"],
  "mcp": ["firecrawl"],
  "tools": ["Bash", "Read", "Edit", "Write", "Skill", "ToolSearch"],
  "settings": { "disableBundledSkills": true }
}
```

A key you leave out is not restricted, so `{}` is plain Claude Code. `mcpServers` adds server definitions for this profile alone. Kept MCP servers load on demand. claude.ai connectors cannot be picked by name: leave out `mcp` and `mcpServers` to have them.

- Take plugin ids from `claude plugin list` and server names from `claude mcp list`.
- In `tools`, leave in what the kept plugins call, and `ToolSearch` when there are MCP servers.
- Never put a secret in `mcpServers`.
- Do not name a profile after a word that could start a prompt: `ccm <word>` reads it as the profile.
- Keep `profile@juhyeonni` in every profile, or `/profiles` is off there.

## Install

```
/plugin marketplace add juhyeonni/cc-plugins
/plugin install profile@juhyeonni
```

A plugin cannot add a command to your shell, so clone this repository and add the function to `~/.zshrc`:

```zsh
ccm() {
  local out
  out=$(<path to the clone>/plugins/profile/scripts/ccm-args.mjs "$@") || return
  claude "${(@0)out}"
}
```

The picker needs `fzf`.
