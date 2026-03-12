#!/usr/bin/env python3
"""
gather_context.py — Parse Claude Code session logs and output structured context.

This is the "data layer" for /reflect. It scans ~/.claude/projects/ for
session JSONL files, filters by date range, extracts key signals (user prompts,
tools, branches, timestamps), and prints a structured markdown document to stdout.

No API key needed. Claude Code consumes the output directly.

Usage:
    python3 gather_context.py --week              # Current week
    python3 gather_context.py --week --ago 1      # Last week
    python3 gather_context.py --month             # Current month
    python3 gather_context.py --from 2026-03-01 --to 2026-03-11
    python3 gather_context.py --days 3            # Last N days
"""

import argparse
import json
import os
import subprocess
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

CLAUDE_DIR = Path.home() / ".claude"
PROJECTS_DIR = CLAUDE_DIR / "projects"
MICRO_LOG_DIR = Path.home() / ".claude-reflect" / "logs"
MAX_SESSION_CHARS = 4000


# ── Date helpers ──────────────────────────────────────────────────────────

def week_range(weeks_ago=0):
    today = datetime.now(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)
    monday = today - timedelta(days=today.weekday()) - timedelta(weeks=weeks_ago)
    sunday = monday + timedelta(days=6, hours=23, minutes=59, seconds=59)
    return monday, sunday

def month_range(months_ago=0):
    today = datetime.now(timezone.utc)
    year, month = today.year, today.month - months_ago
    while month <= 0:
        month += 12; year -= 1
    start = datetime(year, month, 1, tzinfo=timezone.utc)
    end = (datetime(year, month + 1, 1, tzinfo=timezone.utc) if month < 12
           else datetime(year + 1, 1, 1, tzinfo=timezone.utc)) - timedelta(seconds=1)
    return start, end

def days_range(n):
    end = datetime.now(timezone.utc)
    start = end - timedelta(days=n)
    return start, end

def parse_date(s):
    return datetime.strptime(s, "%Y-%m-%d").replace(tzinfo=timezone.utc)


# ── JSONL parsing ─────────────────────────────────────────────────────────

def extract_text(content):
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        return " ".join(
            b.get("text", "") for b in content
            if isinstance(b, dict) and b.get("type") == "text"
        )
    return ""

def decode_project(encoded):
    if encoded.startswith("-"):
        return "/" + encoded[1:].replace("-", "/")
    return encoded.replace("-", "/")

def parse_session(filepath):
    user_msgs, tools, timestamps = [], set(), []
    git_branch = None

    try:
        with open(filepath, "r", errors="replace") as f:
            for line in f:
                line = line.strip()
                if not line:
                    continue
                try:
                    entry = json.loads(line)
                except json.JSONDecodeError:
                    continue

                ts_str = entry.get("timestamp")
                if ts_str:
                    try:
                        timestamps.append(datetime.fromisoformat(ts_str.replace("Z", "+00:00")))
                    except (ValueError, TypeError):
                        pass

                if not git_branch:
                    git_branch = entry.get("gitBranch")

                msg = entry.get("message", {})
                role = msg.get("role") or entry.get("type")
                content = msg.get("content", "")

                if role == "user":
                    text = extract_text(content)
                    if text and len(text) > 5:
                        user_msgs.append(text[:400])
                elif role == "assistant" and isinstance(content, list):
                    for block in content:
                        if isinstance(block, dict) and block.get("type") == "tool_use":
                            tools.add(block.get("name", "?"))
    except OSError:
        return None

    if not timestamps:
        return None

    return {
        "session_id": filepath.stem,
        "project": decode_project(filepath.parent.name),
        "first_ts": min(timestamps),
        "last_ts": max(timestamps),
        "user_messages": user_msgs,
        "tools_used": sorted(tools),
        "git_branch": git_branch,
        "msg_count": len(user_msgs),
    }


# ── Collect & filter ──────────────────────────────────────────────────────

def collect_sessions(start, end):
    sessions = []
    if not PROJECTS_DIR.exists():
        return sessions
    for pdir in PROJECTS_DIR.iterdir():
        if not pdir.is_dir():
            continue
        for jf in pdir.glob("*.jsonl"):
            s = parse_session(jf)
            if s and s["last_ts"] >= start and s["first_ts"] <= end:
                sessions.append(s)
    sessions.sort(key=lambda s: s["first_ts"])
    return sessions

def collect_micro_logs(start, end):
    entries = []
    if not MICRO_LOG_DIR.exists():
        return entries
    for lf in sorted(MICRO_LOG_DIR.glob("*.jsonl")):
        try:
            with open(lf) as f:
                for line in f:
                    try:
                        e = json.loads(line.strip())
                        ts = datetime.fromisoformat(e["timestamp"].replace("Z", "+00:00"))
                        if start <= ts <= end:
                            entries.append(e)
                    except (json.JSONDecodeError, KeyError, ValueError):
                        continue
        except OSError:
            continue
    return entries

def collect_git_logs(session_projects, start, end):
    """Try to get git logs from directories that sessions came from."""
    seen, logs = set(), []
    for proj in session_projects:
        # proj is like /Users/shutong/projects/myapp — try it as a real path
        p = Path(proj)
        if p in seen or not (p / ".git").exists():
            continue
        seen.add(p)
        try:
            r = subprocess.run(
                ["git", "log",
                 f"--since={start.strftime('%Y-%m-%d')}",
                 f"--until={end.strftime('%Y-%m-%d')}",
                 "--format=%h | %ai | %s", "--all"],
                cwd=p, capture_output=True, text=True, timeout=10,
            )
            if r.stdout.strip():
                logs.append(f"### {p.name}\n{r.stdout.strip()}")
        except (subprocess.TimeoutExpired, FileNotFoundError):
            continue
    return "\n\n".join(logs)


# ── Build output ──────────────────────────────────────────────────────────

def build_context(sessions, micro_logs, git_log, start, end):
    parts = []
    dr = f"{start.strftime('%Y-%m-%d')} to {end.strftime('%Y-%m-%d')}"
    parts.append(f"# Activity Log: {dr}")
    parts.append(f"Total sessions: {len(sessions)}\n")

    # Micro-logs first (highest signal)
    if micro_logs:
        parts.append("## Pre-generated Session Summaries\n")
        for e in micro_logs:
            ts = e.get("timestamp", "?")[:16]
            proj = e.get("project", "?")
            summary = e.get("summary", "")
            parts.append(f"- [{ts}] **{proj}**: {summary}")
        parts.append("")

    # Per-session details
    parts.append("## Session Details\n")
    total = 0
    for s in sessions:
        branch = f" (branch: {s['git_branch']})" if s["git_branch"] else ""
        tools = ", ".join(s["tools_used"][:8]) or "none"
        t0 = s["first_ts"].strftime("%Y-%m-%d %H:%M")
        t1 = s["last_ts"].strftime("%H:%M")

        parts.append(f"### {s['project']}{branch}")
        parts.append(f"Time: {t0}–{t1} | Prompts: {s['msg_count']} | Tools: {tools}\n")

        budget = MAX_SESSION_CHARS
        for msg in s["user_messages"]:
            if budget <= 0:
                parts.append("  *(truncated)*")
                break
            trimmed = msg[:min(len(msg), budget)]
            parts.append(f"- {trimmed}")
            budget -= len(trimmed)

        parts.append("")
        total += sum(len(m) for m in s["user_messages"][:10])
        if total > 80000:
            parts.append("*(remaining sessions truncated for context budget)*")
            break

    if git_log:
        parts.append(f"## Git Commits\n\n{git_log}")

    return "\n".join(parts)


# ── Stats summary ─────────────────────────────────────────────────────────

def print_stats(sessions, start, end):
    """Print a quick stats block."""
    projects = {}
    total_prompts = 0
    all_tools = set()
    for s in sessions:
        proj = s["project"].split("/")[-1] if "/" in s["project"] else s["project"]
        projects[proj] = projects.get(proj, 0) + s["msg_count"]
        total_prompts += s["msg_count"]
        all_tools.update(s["tools_used"])

    parts = ["\n## Quick Stats\n"]
    parts.append(f"- **Period**: {start.strftime('%Y-%m-%d')} → {end.strftime('%Y-%m-%d')}")
    parts.append(f"- **Sessions**: {len(sessions)}")
    parts.append(f"- **Total prompts**: {total_prompts}")
    parts.append(f"- **Projects touched**: {len(projects)}")

    # Sort by prompt count
    sorted_projects = sorted(projects.items(), key=lambda x: -x[1])
    parts.append(f"- **By project**: " + ", ".join(f"{p} ({n})" for p, n in sorted_projects[:8]))

    if all_tools:
        parts.append(f"- **Tools used**: {', '.join(sorted(all_tools)[:12])}")

    return "\n".join(parts)


# ── Main ──────────────────────────────────────────────────────────────────

def main():
    parser = argparse.ArgumentParser(description="Gather Claude Code activity context.")
    time_group = parser.add_mutually_exclusive_group()
    time_group.add_argument("--week", action="store_true", help="Current week")
    time_group.add_argument("--month", action="store_true", help="Current month")
    time_group.add_argument("--days", type=int, help="Last N days")
    parser.add_argument("--ago", type=int, default=0, help="Offset for --week/--month")
    parser.add_argument("--from", dest="from_date", help="Start date YYYY-MM-DD")
    parser.add_argument("--to", dest="to_date", help="End date YYYY-MM-DD")
    parser.add_argument("--include-git", action="store_true", help="Include git commit logs")
    parser.add_argument("--stats-only", action="store_true", help="Only print stats")
    parser.add_argument("--claude-dir", help="Override ~/.claude path")
    args = parser.parse_args()

    global PROJECTS_DIR
    if args.claude_dir:
        PROJECTS_DIR = Path(args.claude_dir) / "projects"

    if args.from_date and args.to_date:
        start = parse_date(args.from_date)
        end = parse_date(args.to_date).replace(hour=23, minute=59, second=59)
    elif args.month:
        start, end = month_range(args.ago)
    elif args.days:
        start, end = days_range(args.days)
    else:
        start, end = week_range(args.ago)

    sessions = collect_sessions(start, end)

    if not sessions:
        print(f"No sessions found for {start.strftime('%Y-%m-%d')} → {end.strftime('%Y-%m-%d')}")
        print(f"Searched: {PROJECTS_DIR}")
        sys.exit(0)

    if args.stats_only:
        print(print_stats(sessions, start, end))
        sys.exit(0)

    micro_logs = collect_micro_logs(start, end)

    git_log = ""
    if args.include_git:
        git_log = collect_git_logs([s["project"] for s in sessions], start, end)

    context = build_context(sessions, micro_logs, git_log, start, end)
    stats = print_stats(sessions, start, end)

    print(context)
    print(stats)


if __name__ == "__main__":
    main()
