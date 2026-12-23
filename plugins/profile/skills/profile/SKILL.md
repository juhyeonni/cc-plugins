---
name: profile
description: Choose, switch, create or edit a ccm profile, the named set of plugins, MCP servers, tools and skills a Claude Code session starts with. Use when the user asks which profile fits, wants to switch profile, or wants a plugin, MCP server or tool added to or removed from one, and when the task needs a tool that this session's profile leaves out.
---

# Profile

A profile is `~/.claude/profiles/<name>.json`. `ccm <name>` starts Claude Code with it. A session's profile is fixed at launch, so switching means restarting on the same conversation. The person can also see, edit and create profiles by hand in the pane that `/profiles` opens.

## Look first

```bash
echo "current: ${CCM_PROFILE:-none (started without ccm)}, session: $CLAUDE_CODE_SESSION_ID"
jq -c '{profile: (input_filename | split("/")[-1] | rtrimstr(".json")), description, plugins, mcp, mcpServers: ((.mcpServers // {}) | keys), tools}' ~/.claude/profiles/*.json
```

A key that a profile leaves out is not restricted.

## Choose

Take the smallest profile that has what the task needs. If the current one has it, say so and carry on. If none has it, propose an edit or a new profile.

Suggest a switch once, when something the task needs is missing. Do not raise it again after a no.

## Switch

You cannot restart the session. Finish or save the work in progress, then give the user this to run after `/exit`, in the same directory. Fill in the profile name and the session id printed above:

```
ccm <name> -r <session id>
```

Say in one line what the switch adds and what it drops.

## Create or edit

Show the change and get a yes before writing. It applies from the next start.

| Key | Value |
| --- | --- |
| `description` | One line, shown in the picker |
| `plugins` | Plugin ids to keep on, as in `enabledPlugins` of `~/.claude/settings.json`; the others are turned off |
| `mcp` | Names of configured user-level MCP servers to keep; the others are dropped. Servers that a kept plugin brings stay |
| `mcpServers` | Extra server definitions, for this profile alone. Never put a secret here |
| `tools` | Built-in tools to keep. Leave in what the kept plugins call, and `ToolSearch` when there are MCP servers |
| `settings` | Any other settings.json keys, such as `disableBundledSkills` |

claude.ai connectors (`claude.ai Gmail` and the like) cannot be listed in `mcp`. A profile that needs one leaves out both `mcp` and `mcpServers`, which loads every server and connector.

Take ids and server names from `claude plugin list` and `claude mcp list`, not from memory. Do not name a profile after a word that could start a prompt: `ccm <word>` reads it as the profile.
