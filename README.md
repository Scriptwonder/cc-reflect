# claude-reflect

**`/reflect` — a Claude Code slash command that generates weekly/monthly reflections from your session history.**

No API key needed. Claude Code *is* the LLM.

## How It Works

```
  ~/.claude/projects/*.jsonl     ~/.claude-reflect/logs/     git log
  (Claude Code session logs)     (auto micro-summaries)      (optional)
           │                              │                      │
           └──────────────┬───────────────┘──────────────────────┘
                          │
               gather_context.py
               (parse, filter by date, extract signals)
                          │
                    stdout: structured context
                          │
               /reflect command in Claude Code
               (CC reads context → generates reflection)
                          │
               ~/.claude-reflect/outputs/reflection_*.md
```

## Quick Start

```bash
# 1. Clone and install
git clone <repo> ~/claude-reflect
cd ~/claude-reflect
bash setup.sh

# 2. Use it in Claude Code
/reflect                    # this week
/reflect last week          # last week
/reflect month              # this month
/reflect last month         # previous month
/reflect 3 days             # last 3 days
/reflect week with git      # include git commit history
/reflect stats              # quick stats only (no reflection)
```

That's it. No API key, no config, no dependencies beyond Python 3.

## What Gets Extracted

From each Claude Code session JSONL file:
- **Your prompts** (what you asked — the actual intent)
- **Tools used** (Read, Write, Bash, etc.)
- **Git branch** at time of session
- **Timestamps** (when, how long)
- **Project directory** (which project)

The `/reflect` command tells Claude Code to run `gather_context.py`, which
parses all this into structured markdown, then CC generates the reflection
directly — no round-trip to the API.

## What You Get

The reflection output includes:
1. **Summary** — 3-5 sentence overview of the period
2. **Key Accomplishments** — what was built/solved
3. **Research & Exploration** — topics and rabbit holes
4. **Tools & Patterns** — workflows and techniques
5. **Decisions Made** — choices and rationale
6. **Open Threads** — unfinished work, follow-ups
7. **Time Allocation** — which projects got attention
8. **One-liner** — for standups or advisor updates

## Components

### `commands/reflect.md` → `/reflect`
The slash command. Runs the gather script, interprets your arguments
(week, month, days, date range), and generates the reflection.

### `commands/summary.md` → `/summary`
In-session command. Generates a micro-summary of your *current* session
and appends it to the log. Use for particularly important sessions.

### `gather_context.py`
The data layer. Parses `~/.claude/projects/` JSONL files, filters by
date range, extracts key signals, outputs structured markdown to stdout.
Can also run standalone:
```bash
python3 ~/.claude-reflect/gather_context.py --week --stats-only
python3 ~/.claude-reflect/gather_context.py --days 5
python3 ~/.claude-reflect/gather_context.py --from 2026-03-01 --to 2026-03-11
```

### `hooks/session_end_hook.py`
Optional but recommended. A `SessionEnd` hook that auto-logs a micro-summary
after every Claude Code session. These pre-digested summaries are higher
signal than raw log parsing. Add to `~/.claude/settings.json`:

```json
{
  "hooks": {
    "SessionEnd": [{
      "matcher": "",
      "hooks": [{
        "type": "command",
        "command": "python3 ~/.claude-reflect/hooks/session_end_hook.py"
      }]
    }]
  }
}
```

## Important: Extend Log Retention

Claude Code deletes session logs after 30 days by default. Add this to
`~/.claude/settings.json` to keep them:

```json
{
  "maxSessionDurationDays": 100000
}
```

Without this, monthly reflections will have missing data.

## File Layout

```
~/.claude-reflect/
├── gather_context.py          # data parser (installed by setup.sh)
├── hooks/
│   └── session_end_hook.py    # SessionEnd auto-logger
├── logs/
│   └── 2026-03-11.jsonl       # auto-generated micro-summaries
└── outputs/
    └── reflection_20260309_20260315.md  # generated reflections

~/.claude/commands/
├── reflect.md                 # /reflect slash command
└── summary.md                 # /summary slash command
```

## License

MIT