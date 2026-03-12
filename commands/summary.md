Please review our conversation so far and generate a concise session summary. Format it as:

**Session Summary**
- **Goal**: What was I trying to accomplish?
- **Accomplished**: What did we actually build/fix/explore?
- **Key Decisions**: Any important choices made and why
- **Open Items**: What's left unfinished or needs follow-up?
- **Tags**: 2-5 short tags for this session (e.g., #debugging, #unity-mcp, #paper-writing)

Keep it under 200 words. Be specific — mention file names, function names, error messages, etc.
After generating the summary, append it as a JSON line to ~/.claude-reflect/logs/manual-summaries.jsonl with this structure:
```json
{"timestamp": "<ISO timestamp>", "project": "<current directory name>", "summary": "<the summary text>", "tags": ["tag1", "tag2"]}
```