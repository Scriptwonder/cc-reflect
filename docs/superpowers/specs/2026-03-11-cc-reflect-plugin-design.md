# CC-Reflect Plugin Design

Reshape CC-Reflect from a setup.sh-installed tool into a proper Claude Code plugin with npm distribution and standalone CLI.

## Context

CC-Reflect generates weekly/monthly reflections from Claude Code session history. Currently it requires `setup.sh` to copy files into `~/.claude/commands/` and `~/.claude-reflect/`, depends on Python (which has cross-platform issues with `python`/`python3`/`py`), and has no standard installation path.

## Goals

- Plug-and-play for Claude Code users (`claude plugin add`)
- Standalone CLI (`npx cc-reflect --week`)
- Zero dependencies beyond Node.js (guaranteed by Claude Code)
- Easy to fork and customize
- Cross-platform (Windows, macOS, Linux)

## Project Structure

```
cc-reflect/
├── .claude-plugin/
│   └── plugin.json
├── skills/
│   ├── reflect/
│   │   └── SKILL.md
│   └── summary/
│       └── SKILL.md
├── hooks/
│   ├── hooks.json
│   └── session-end.js
├── scripts/
│   └── gather-context.js
├── bin/
│   └── cc-reflect.js
├── package.json
├── README.md
└── LICENSE
```

## Components

### `scripts/gather-context.js`

Direct port of `gather_context.py` to Node.js using only stdlib (`fs`, `path`, `child_process`, `os`).

Responsibilities:
- Scan `~/.claude/projects/` for session JSONL files
- Filter sessions by date range
- Extract: user prompts, tools used, git branch, timestamps, project directory
- Collect micro-log summaries from `~/.cc-reflect/logs/` (reads ALL `*.jsonl` files in the directory — both date-named auto-logs and `manual-summaries.jsonl` — filtering each entry by timestamp)
- Optionally collect git commit logs from session project directories
- Output structured markdown to stdout
- Create `~/.cc-reflect/outputs/` directory if it does not exist before saving reflections

Exported functions:
- `collectSessions(start, end)` — parse and filter JSONL sessions
- `collectMicroLogs(start, end)` — read pre-generated summaries from all `*.jsonl` in logs dir
- `collectGitLogs(projects, start, end)` — git log from project dirs
- `buildContext(sessions, microLogs, gitLog, start, end)` — format markdown output string
- `formatStats(sessions, start, end)` — returns quick stats as a string (does NOT print)
- `weekRange(weeksAgo)`, `monthRange(monthsAgo)`, `daysRange(n)` — date helpers

Internal (non-exported) functions:
- `parseSession(filepath)` — parse a single JSONL session file, extract user messages, tools, timestamps, git branch
- `extractText(content)` — extract text from message content (string or array of blocks)
- `decodeProject(encoded)` — decode project directory name from the encoded folder name

Constants:
- `CLAUDE_DIR`: `~/.claude`
- `PROJECTS_DIR`: `~/.claude/projects`
- `MICRO_LOG_DIR`: `~/.cc-reflect/logs`
- `MAX_SESSION_CHARS`: 4000

### `bin/cc-reflect.js`

CLI entry point with `#!/usr/bin/env node` shebang.

Argument parsing (same as Python version):
- `--week` (default if no args)
- `--month`
- `--days N`
- `--ago N` (offset for --week/--month)
- `--from YYYY-MM-DD --to YYYY-MM-DD`
- `--include-git`
- `--stats-only`
- `--claude-dir PATH` (override `~/.claude` path)

Imports functions from `../scripts/gather-context.js` and runs them. Prints result to stdout.

### `skills/reflect/SKILL.md`

The `/cc-reflect:reflect` skill. Instructs Claude to:

1. Run the gather script using a relative path from the skill file. The SKILL.md will contain the command as:
   ```
   node <path-relative-to-skill>/../../bin/cc-reflect.js $ARGUMENTS
   ```
   Since Claude Code resolves skill commands from the plugin directory, the skill will instruct Claude to construct the path using the plugin's installed location. If `CLAUDE_PLUGIN_ROOT` is not available as an env var, Claude should use `npx cc-reflect` as a fallback (works when installed via npm).
2. Parse the argument mapping:
   - No args or "week" -> `--week`
   - "last week" -> `--week --ago 1`
   - "month" -> `--month`
   - "last month" -> `--month --ago 1`
   - "3 days" -> `--days 3`
   - Date range -> `--from X --to Y`
   - "with git" -> append `--include-git`
   - "stats" -> `--stats-only`
3. Generate an 8-section reflection from the output:
   - Summary, Key Accomplishments, Research & Exploration, Tools & Patterns, Decisions Made, Open Threads, Time Allocation, One-liner
4. Create `~/.cc-reflect/outputs/` if needed, then save to `~/.cc-reflect/outputs/reflection_<start>_<end>.md` with YAML frontmatter

### `skills/summary/SKILL.md`

The `/cc-reflect:summary` skill. Instructs Claude to:

1. Review the current conversation
2. Generate a micro-summary (Goal, Accomplished, Key Decisions, Open Items, Tags)
3. Create `~/.cc-reflect/logs/` if needed
4. Append as JSON line to `~/.cc-reflect/logs/manual-summaries.jsonl`

### `hooks/session-end.js`

Port of `session_end_hook.py` to Node.js.

Trigger: SessionEnd (runs after every Claude Code session).

Input: Reads session context from **environment variables**:
- `CLAUDE_SESSION_ID` — current session UUID
- `CLAUDE_PROJECT_DIR` — project working directory
- `CLAUDE_CWD` — current working directory (fallback if PROJECT_DIR not set)

Behavior:
1. Create `~/.cc-reflect/logs/` directory if it does not exist (`fs.mkdirSync` with `recursive: true`)
2. Find the session's JSONL file by searching `~/.claude/projects/*/SESSION_ID.jsonl` (via internal `findSessionFile(sessionId)` function)
3. Parse the JSONL to extract: first/last user prompt, tool set, message count, git branch (reuses `extractText` logic from gather-context.js or duplicates it locally)
4. Build summary string in format: `"Started: {first_prompt} | Last: {last_prompt} | ({N} prompts)"`
5. Append structured JSON line to `~/.cc-reflect/logs/YYYY-MM-DD.jsonl`
6. Print brief confirmation to stderr: `"Session logged: {project} ({N} prompts)"`

Output JSON schema (one line per session):
```json
{
  "timestamp": "<ISO 8601>",
  "session_id": "<UUID>",
  "project": "<directory name>",
  "project_dir": "<full path>",
  "git_branch": "<branch or null>",
  "message_count": 0,
  "tools_used": ["Read", "Write"],
  "prompt_count": 0,
  "summary": "Started: ... | Last: ... | (N prompts)",
  "first_prompt": "<first 300 chars>",
  "last_prompt": "<last 300 chars>"
}
```

### `hooks/hooks.json`

```json
{
  "hooks": {
    "SessionEnd": [{
      "matcher": "",
      "hooks": [{
        "type": "command",
        "command": "node ${CLAUDE_PLUGIN_ROOT}/hooks/session-end.js"
      }]
    }]
  }
}
```

Note: `${CLAUDE_PLUGIN_ROOT}` is expanded by the Claude Code plugin system when loading hooks. If this variable is not supported in a future or current version, the hook command would need to be an absolute path or use `npx`. This should be verified during implementation and a fallback added if needed.

### `.claude-plugin/plugin.json`

```json
{
  "name": "cc-reflect",
  "description": "Weekly/monthly reflections from your Claude Code session history",
  "version": "1.0.0",
  "author": {
    "name": "Scriptwonder"
  },
  "repository": "https://github.com/Scriptwonder/cc-reflect",
  "license": "MIT",
  "keywords": ["reflection", "summary", "productivity", "session-history"]
}
```

### `package.json`

```json
{
  "name": "cc-reflect",
  "version": "1.0.0",
  "description": "Weekly/monthly reflections from your Claude Code session history",
  "bin": { "cc-reflect": "./bin/cc-reflect.js" },
  "files": [".claude-plugin", "skills", "hooks", "scripts", "bin", "README.md", "LICENSE"],
  "author": "Scriptwonder",
  "license": "MIT",
  "repository": { "type": "git", "url": "https://github.com/Scriptwonder/cc-reflect" },
  "keywords": ["claude-code", "plugin", "reflection", "productivity"]
}
```

## Data Directory

`~/.cc-reflect/` (changed from `~/.claude-reflect/`):
```
~/.cc-reflect/
├── logs/              # auto micro-summaries (YYYY-MM-DD.jsonl)
│                      # manual summaries (manual-summaries.jsonl)
└── outputs/           # generated reflection markdown files
```

Scripts no longer get copied here — they live in the plugin directory.

All components that write to this directory must create it first if it doesn't exist.

## Error Handling

All components follow a "silent skip" strategy matching the Python version's behavior:
- **Malformed JSONL lines**: skip the line, continue parsing (try/catch around `JSON.parse`)
- **Missing directories**: `~/.claude/projects/` not existing returns empty results, not an error
- **Git failures**: `child_process.execSync` for git logs wrapped in try/catch; failures silently skipped
- **File permission errors**: caught and skipped; errors written to stderr if in hook context
- **Hook write failures**: log error to stderr, exit 0 (never fail the hook — don't block Claude Code shutdown)

## Migration from Current Setup

Users of the old Python version:

**Data directory migration**: The Node.js plugin reads from BOTH `~/.claude-reflect/logs/` and `~/.cc-reflect/logs/` but writes only to `~/.cc-reflect/logs/`. This provides backward compatibility with existing micro-logs without requiring users to move files. The `collectMicroLogs` function checks both directories.

Other migration steps:
- Old `/reflect` and `/summary` commands in `~/.claude/commands/` should be removed to avoid conflicts with the new skill-based commands
- `gather_context.py` and `session_end_hook.py` in `~/.claude-reflect/` can be deleted (but the `logs/` subdirectory should be preserved until the user is ready to clean up)
- Old `SessionEnd` hook config referencing `python3` in `~/.claude/settings.json` should be removed

## Installation Paths

1. **Claude Code plugin:** `claude plugin add Scriptwonder/cc-reflect`
   - Skills: `/cc-reflect:reflect`, `/cc-reflect:summary`
   - Hook: SessionEnd auto-logger
2. **Standalone CLI:** `npx cc-reflect --week` or `npm i -g cc-reflect`
3. **Development:** Clone repo, `claude --plugin-dir ./cc-reflect`

## What's NOT Changing

- The 8-section reflection output format
- Natural language argument interpretation
- Session JSONL parsing logic (same fields extracted)
- Micro-summary format and log structure
- The `/summary` in-session workflow
