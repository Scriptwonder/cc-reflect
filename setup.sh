#!/usr/bin/env bash
#
# claude-reflect setup
# Installs the /reflect and /summary commands, gather script, and session hook.
#

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
REFLECT_HOME="$HOME/.claude-reflect"
CLAUDE_DIR="$HOME/.claude"
COMMANDS_DIR="$CLAUDE_DIR/commands"

echo "🔧 Setting up claude-reflect..."
echo ""

# 1. Create directories
mkdir -p "$REFLECT_HOME/logs"
mkdir -p "$REFLECT_HOME/outputs"
mkdir -p "$REFLECT_HOME/hooks"
mkdir -p "$COMMANDS_DIR"

# 2. Install gather script
cp "$SCRIPT_DIR/gather_context.py" "$REFLECT_HOME/gather_context.py"
chmod +x "$REFLECT_HOME/gather_context.py"
echo "  ✅ gather_context.py → $REFLECT_HOME/"

# 3. Install slash commands
cp "$SCRIPT_DIR/commands/reflect.md" "$COMMANDS_DIR/reflect.md"
echo "  ✅ /reflect command  → $COMMANDS_DIR/reflect.md"

cp "$SCRIPT_DIR/commands/summary.md" "$COMMANDS_DIR/summary.md"
echo "  ✅ /summary command  → $COMMANDS_DIR/summary.md"

# 4. Install session hook
cp "$SCRIPT_DIR/hooks/session_end_hook.py" "$REFLECT_HOME/hooks/session_end_hook.py"
chmod +x "$REFLECT_HOME/hooks/session_end_hook.py"
echo "  ✅ SessionEnd hook   → $REFLECT_HOME/hooks/"

echo ""
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "  Setup complete!"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo ""
echo "  Usage in Claude Code:"
echo "    /reflect              → this week's reflection"
echo "    /reflect last week    → last week"
echo "    /reflect month        → this month"
echo "    /reflect 3 days       → last 3 days"
echo "    /reflect stats        → quick stats only"
echo "    /reflect week with git → include git commits"
echo "    /summary              → summarize current session"
echo ""
echo "  Recommended: extend log retention in ~/.claude/settings.json:"
echo '    "maxSessionDurationDays": 100000'
echo ""
echo "  Optional: add SessionEnd hook for auto micro-summaries:"
echo "  See README.md for the hooks config."
echo ""