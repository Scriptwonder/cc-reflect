#!/usr/bin/env python3
"""
Claude Code SessionEnd hook: Auto-generate micro-summaries.

This hook runs at the end of each Claude Code session and appends a
structured micro-summary to a daily log file. These logs are then consumed
by `reflect.py` for high-quality weekly/monthly reflections.

Setup (add to ~/.claude/settings.json):
{
  "hooks": {
    "SessionEnd": [
      {
        "matcher": "",
        "hooks": [
          {
            "type": "command",
            "command": "python3 ~/.claude-reflect/hooks/session_end_hook.py"
          }
        ]
      }
    ]
  }
}

Environment variables available in hooks:
  CLAUDE_SESSION_ID    - Current session UUID
  CLAUDE_PROJECT_DIR   - Project working directory
  CLAUDE_CWD           - Current working directory  
"""

import json
import os
import sys
from datetime import datetime, timezone
from pathlib import Path

LOG_DIR = Path.home() / ".claude-reflect" / "logs"


def get_session_summary() -> dict:
    """Build a micro-summary from available environment and session data."""
    session_id = os.environ.get("CLAUDE_SESSION_ID", "unknown")
    project_dir = os.environ.get("CLAUDE_PROJECT_DIR", os.environ.get("CLAUDE_CWD", os.getcwd()))
    project_name = Path(project_dir).name if project_dir else "unknown"
    
    # Try to read the session's JSONL to extract key info
    session_file = find_session_file(session_id)
    
    user_prompts = []
    tools_used = set()
    message_count = 0
    git_branch = None
    
    if session_file and session_file.exists():
        try:
            with open(session_file, "r", errors="replace") as f:
                for line in f:
                    try:
                        entry = json.loads(line.strip())
                    except json.JSONDecodeError:
                        continue
                    
                    if not git_branch and entry.get("gitBranch"):
                        git_branch = entry["gitBranch"]
                    
                    msg = entry.get("message", {})
                    role = msg.get("role") or entry.get("type")
                    content = msg.get("content", "")
                    
                    if role == "user":
                        text = extract_text(content)
                        if text and len(text) > 5:
                            user_prompts.append(text[:200])
                            message_count += 1
                    elif role == "assistant":
                        message_count += 1
                        if isinstance(content, list):
                            for block in content:
                                if isinstance(block, dict) and block.get("type") == "tool_use":
                                    tools_used.add(block.get("name", ""))
        except OSError:
            pass
    
    # Build a concise summary from the user's prompts
    # First prompt = initial task, last prompt = where we ended
    summary_parts = []
    if user_prompts:
        summary_parts.append(f"Started: {user_prompts[0][:100]}")
        if len(user_prompts) > 1:
            summary_parts.append(f"Last: {user_prompts[-1][:100]}")
        summary_parts.append(f"({len(user_prompts)} prompts)")
    
    return {
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "session_id": session_id,
        "project": project_name,
        "project_dir": project_dir,
        "git_branch": git_branch,
        "message_count": message_count,
        "tools_used": sorted(tools_used),
        "prompt_count": len(user_prompts),
        "summary": " | ".join(summary_parts),
        "first_prompt": user_prompts[0][:300] if user_prompts else "",
        "last_prompt": user_prompts[-1][:300] if len(user_prompts) > 1 else "",
    }


def find_session_file(session_id: str) -> Path | None:
    """Find the JSONL file for a session ID."""
    projects_dir = Path.home() / ".claude" / "projects"
    if not projects_dir.exists():
        return None
    
    for project_dir in projects_dir.iterdir():
        if not project_dir.is_dir():
            continue
        candidate = project_dir / f"{session_id}.jsonl"
        if candidate.exists():
            return candidate
    
    return None


def extract_text(content) -> str:
    """Extract text from message content."""
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        return " ".join(
            b.get("text", "") if isinstance(b, dict) else str(b)
            for b in content
            if isinstance(b, dict) and b.get("type") == "text" or isinstance(b, str)
        )
    return ""


def main():
    LOG_DIR.mkdir(parents=True, exist_ok=True)
    
    # Daily log file
    today = datetime.now().strftime("%Y-%m-%d")
    logfile = LOG_DIR / f"{today}.jsonl"
    
    summary = get_session_summary()
    
    with open(logfile, "a") as f:
        f.write(json.dumps(summary) + "\n")
    
    # Optional: print to stderr so it shows briefly in terminal
    project = summary["project"]
    prompts = summary["prompt_count"]
    print(f"📝 Session logged: {project} ({prompts} prompts)", file=sys.stderr)


if __name__ == "__main__":
    main()
