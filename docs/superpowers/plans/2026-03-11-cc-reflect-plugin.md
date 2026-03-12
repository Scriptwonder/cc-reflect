# CC-Reflect Plugin Implementation Plan

> **For agentic workers:** REQUIRED: Use superpowers:subagent-driven-development (if subagents available) or superpowers:executing-plans to implement this plan. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Reshape CC-Reflect from a Python/setup.sh tool into a Node.js Claude Code plugin with npm CLI.

**Architecture:** A single npm package that doubles as a Claude Code plugin. `scripts/gather-context.js` is the core module (JSONL parsing, date ranges, markdown output). `bin/cc-reflect.js` is the CLI wrapper. Skills provide `/cc-reflect:reflect` and `/cc-reflect:summary`. A SessionEnd hook auto-logs micro-summaries.

**Tech Stack:** Node.js stdlib only (`fs`, `path`, `child_process`, `os`). No build step. No external dependencies.

**Spec:** `docs/superpowers/specs/2026-03-11-cc-reflect-plugin-design.md`

---

## Chunk 1: Project Scaffold + Core Module

### Task 1: Initialize project structure

**Files:**
- Create: `package.json`
- Create: `.claude-plugin/plugin.json`
- Create: `LICENSE`

- [ ] **Step 1: Create `package.json`**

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

- [ ] **Step 2: Create `.claude-plugin/plugin.json`**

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

- [ ] **Step 3: Create `LICENSE`**

MIT license with copyright `Scriptwonder`.

- [ ] **Step 4: Commit scaffold**

```bash
git add package.json .claude-plugin/plugin.json LICENSE
git commit -m "feat: initialize cc-reflect plugin scaffold"
```

---

### Task 2: Port date helper functions

**Files:**
- Create: `scripts/gather-context.js`
- Create: `tests/gather-context.test.js`

Port `week_range`, `month_range`, `days_range`, `parse_date` from `gather_context.py` lines 35-57.

- [ ] **Step 1: Write failing tests for date helpers**

Create `tests/gather-context.test.js`:

```js
const { test } = require('node:test');
const assert = require('node:assert');
const path = require('path');
const {
  weekRange, monthRange, daysRange,
  extractText, decodeProject, parseSession,
  collectSessions, collectMicroLogs, collectGitLogs,
  buildContext, formatStats,
} = require('../scripts/gather-context');

test('weekRange returns Monday-Sunday of current week', () => {
  const [start, end] = weekRange(0);
  assert.strictEqual(start.getUTCDay(), 1); // Monday
  assert.strictEqual(end.getUTCDay(), 0);    // Sunday
  assert.ok(end > start);
});

test('weekRange with ago=1 returns previous week', () => {
  const [current] = weekRange(0);
  const [prev] = weekRange(1);
  const diffDays = (current - prev) / (1000 * 60 * 60 * 24);
  assert.strictEqual(diffDays, 7);
});

test('monthRange returns first-to-last of current month', () => {
  const [start, end] = monthRange(0);
  assert.strictEqual(start.getUTCDate(), 1);
  assert.ok(end.getUTCDate() >= 28);
});

test('monthRange with ago=1 returns previous month', () => {
  const [start] = monthRange(1);
  const now = new Date();
  const expectedMonth = now.getUTCMonth() === 0 ? 11 : now.getUTCMonth() - 1;
  assert.strictEqual(start.getUTCMonth(), expectedMonth);
});

test('daysRange returns range of N days', () => {
  const [start, end] = daysRange(3);
  const diffMs = end - start;
  const diffDays = diffMs / (1000 * 60 * 60 * 24);
  assert.ok(diffDays >= 2.9 && diffDays <= 3.1);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test tests/gather-context.test.js`
Expected: FAIL — module not found

- [ ] **Step 3: Implement date helpers in `scripts/gather-context.js`**

Create `scripts/gather-context.js` with:

```js
'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const { execSync } = require('child_process');

// ── Constants ───────────────────────────────────────────────────
const CLAUDE_DIR = path.join(os.homedir(), '.claude');
const PROJECTS_DIR = path.join(CLAUDE_DIR, 'projects');
const CC_REFLECT_DIR = path.join(os.homedir(), '.cc-reflect');
const LEGACY_REFLECT_DIR = path.join(os.homedir(), '.claude-reflect');
const MICRO_LOG_DIR = path.join(CC_REFLECT_DIR, 'logs');
const LEGACY_LOG_DIR = path.join(LEGACY_REFLECT_DIR, 'logs');
const MAX_SESSION_CHARS = 4000;

// ── Date helpers ────────────────────────────────────────────────
function weekRange(weeksAgo = 0) {
  const now = new Date();
  const utcNow = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  // getUTCDay: 0=Sun. We want Monday=start.
  const dayOfWeek = utcNow.getUTCDay();
  const diffToMonday = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
  const monday = new Date(utcNow);
  monday.setUTCDate(monday.getUTCDate() - diffToMonday - (weeksAgo * 7));
  const sunday = new Date(monday);
  sunday.setUTCDate(sunday.getUTCDate() + 6);
  sunday.setUTCHours(23, 59, 59, 999);
  return [monday, sunday];
}

function monthRange(monthsAgo = 0) {
  const now = new Date();
  let year = now.getUTCFullYear();
  let month = now.getUTCMonth() - monthsAgo;
  while (month < 0) { month += 12; year -= 1; }
  const start = new Date(Date.UTC(year, month, 1));
  const end = new Date(Date.UTC(year, month + 1, 0, 23, 59, 59, 999));
  return [start, end];
}

function daysRange(n) {
  const end = new Date();
  const start = new Date(end.getTime() - n * 24 * 60 * 60 * 1000);
  return [start, end];
}

module.exports = { weekRange, monthRange, daysRange };
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test tests/gather-context.test.js`
Expected: All 5 tests pass

- [ ] **Step 5: Commit**

```bash
git add scripts/gather-context.js tests/gather-context.test.js
git commit -m "feat: add date helper functions (weekRange, monthRange, daysRange)"
```

---

### Task 3: Port JSONL parsing functions

**Files:**
- Modify: `scripts/gather-context.js`
- Modify: `tests/gather-context.test.js`

Port `extract_text`, `decode_project`, `parse_session` from `gather_context.py` lines 62-129.

- [ ] **Step 1: Write failing tests for extractText and decodeProject**

Append to `tests/gather-context.test.js` (the imports are already at the top from Task 2):

```js
test('extractText handles plain string', () => {
  assert.strictEqual(extractText('hello'), 'hello');
});

test('extractText handles content block array', () => {
  const content = [
    { type: 'text', text: 'first' },
    { type: 'tool_use', name: 'Read' },
    { type: 'text', text: 'second' }
  ];
  assert.strictEqual(extractText(content), 'first second');
});

test('extractText handles null/undefined', () => {
  assert.strictEqual(extractText(null), '');
  assert.strictEqual(extractText(undefined), '');
});

test('decodeProject converts leading dash to /', () => {
  assert.strictEqual(decodeProject('-Users-bob-projects-myapp'), '/Users/bob/projects/myapp');
});

test('decodeProject handles non-leading dash', () => {
  assert.strictEqual(decodeProject('Users-bob'), 'Users/bob');
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test tests/gather-context.test.js`
Expected: FAIL — `extractText` and `decodeProject` not exported

- [ ] **Step 3: Implement `extractText` and `decodeProject`**

Add to `scripts/gather-context.js` before `module.exports`:

```js
// ── JSONL parsing helpers ───────────────────────────────────────
function extractText(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .filter(b => typeof b === 'object' && b !== null && b.type === 'text')
      .map(b => b.text || '')
      .join(' ');
  }
  return '';
}

function decodeProject(encoded) {
  if (encoded.startsWith('-')) {
    return '/' + encoded.slice(1).replace(/-/g, '/');
  }
  return encoded.replace(/-/g, '/');
}
```

Update `module.exports` to include `extractText, decodeProject`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test tests/gather-context.test.js`
Expected: All tests pass

- [ ] **Step 5: Implement `parseSession`**

Add to `scripts/gather-context.js`:

```js
function parseSession(filepath) {
  const userMsgs = [];
  const tools = new Set();
  const timestamps = [];
  let gitBranch = null;

  let data;
  try { data = fs.readFileSync(filepath, 'utf-8'); }
  catch { return null; }

  for (const line of data.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    let entry;
    try { entry = JSON.parse(trimmed); }
    catch { continue; }

    const tsStr = entry.timestamp;
    if (tsStr) {
      try {
        const ts = new Date(tsStr.replace('Z', '+00:00'));
        if (!isNaN(ts)) timestamps.push(ts);
      } catch { /* skip */ }
    }

    if (!gitBranch && entry.gitBranch) gitBranch = entry.gitBranch;

    const msg = entry.message || {};
    const role = msg.role || entry.type;
    const content = msg.content || '';

    if (role === 'user') {
      const text = extractText(content);
      if (text && text.length > 5) userMsgs.push(text.slice(0, 400));
    } else if (role === 'assistant' && Array.isArray(content)) {
      for (const block of content) {
        if (typeof block === 'object' && block !== null && block.type === 'tool_use') {
          tools.add(block.name || '?');
        }
      }
    }
  }

  if (timestamps.length === 0) return null;

  return {
    sessionId: path.basename(filepath, '.jsonl'),
    project: decodeProject(path.basename(path.dirname(filepath))),
    firstTs: new Date(Math.min(...timestamps.map(t => t.getTime()))),
    lastTs: new Date(Math.max(...timestamps.map(t => t.getTime()))),
    userMessages: userMsgs,
    toolsUsed: [...tools].sort(),
    gitBranch,
    msgCount: userMsgs.length,
  };
}
```

Update `module.exports` to include `parseSession`.

- [ ] **Step 6: Write test for `parseSession` using a fixture**

Create the fixture directory and file: `mkdir -p tests/fixtures`, then create `tests/fixtures/test-session.jsonl`:

```
{"timestamp":"2026-03-10T10:00:00Z","gitBranch":"main","message":{"role":"user","content":"fix the bug"}}
{"timestamp":"2026-03-10T10:05:00Z","message":{"role":"assistant","content":[{"type":"tool_use","name":"Read"},{"type":"text","text":"reading file"}]}}
{"timestamp":"2026-03-10T10:10:00Z","message":{"role":"user","content":"thanks that works"}}
```

Add test:

```js
const testFixturePath = path.join(__dirname, 'fixtures', 'test-session.jsonl');

test('parseSession extracts data from JSONL', () => {
  const result = parseSession(testFixturePath);
  assert.ok(result);
  assert.strictEqual(result.msgCount, 2);
  assert.deepStrictEqual(result.toolsUsed, ['Read']);
  assert.strictEqual(result.gitBranch, 'main');
  assert.ok(result.userMessages[0].includes('fix the bug'));
});

test('parseSession returns null for nonexistent file', () => {
  assert.strictEqual(parseSession('/nonexistent/file.jsonl'), null);
});
```

- [ ] **Step 7: Run tests to verify they pass**

Run: `node --test tests/gather-context.test.js`
Expected: All tests pass

- [ ] **Step 8: Commit**

```bash
git add scripts/gather-context.js tests/gather-context.test.js tests/fixtures/test-session.jsonl
git commit -m "feat: add JSONL parsing (extractText, decodeProject, parseSession)"
```

---

### Task 4: Port collection and output functions

**Files:**
- Modify: `scripts/gather-context.js`
- Modify: `tests/gather-context.test.js`

Port `collect_sessions`, `collect_micro_logs`, `collect_git_logs`, `build_context`, `print_stats` from `gather_context.py` lines 134-268.

- [ ] **Step 1: Write failing tests for `collectSessions`**

Append to `tests/gather-context.test.js` (imports already at the top):

```js
test('collectSessions returns empty array if projects dir missing', () => {
  const result = collectSessions(new Date('2026-01-01'), new Date('2026-12-31'), '/nonexistent');
  assert.deepStrictEqual(result, []);
});

test('collectMicroLogs returns empty array if log dirs missing', () => {
  const result = collectMicroLogs(new Date('2099-01-01'), new Date('2099-12-31'));
  assert.deepStrictEqual(result, []);
});

test('collectGitLogs returns empty string for non-git dirs', () => {
  const result = collectGitLogs(['/nonexistent/path'], new Date('2026-01-01'), new Date('2026-12-31'));
  assert.strictEqual(result, '');
});
```

- [ ] **Step 2: Implement `collectSessions`**

Add to `scripts/gather-context.js`:

```js
function collectSessions(start, end, projectsDir = PROJECTS_DIR) {
  const sessions = [];
  if (!fs.existsSync(projectsDir)) return sessions;

  for (const entry of fs.readdirSync(projectsDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const pdir = path.join(projectsDir, entry.name);
    for (const file of fs.readdirSync(pdir)) {
      if (!file.endsWith('.jsonl')) continue;
      const s = parseSession(path.join(pdir, file));
      if (s && s.lastTs >= start && s.firstTs <= end) {
        sessions.push(s);
      }
    }
  }

  sessions.sort((a, b) => a.firstTs - b.firstTs);
  return sessions;
}
```

- [ ] **Step 3: Implement `collectMicroLogs`**

Reads ALL `*.jsonl` from both `~/.cc-reflect/logs/` and `~/.claude-reflect/logs/`, filtering by timestamp.

```js
function collectMicroLogs(start, end) {
  const entries = [];
  const dirs = [MICRO_LOG_DIR, LEGACY_LOG_DIR];

  for (const dir of dirs) {
    if (!fs.existsSync(dir)) continue;
    for (const file of fs.readdirSync(dir).sort()) {
      if (!file.endsWith('.jsonl')) continue;
      let data;
      try { data = fs.readFileSync(path.join(dir, file), 'utf-8'); }
      catch { continue; }
      for (const line of data.split('\n')) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
          const e = JSON.parse(trimmed);
          const ts = new Date(e.timestamp);
          if (!isNaN(ts) && ts >= start && ts <= end) entries.push(e);
        } catch { continue; }
      }
    }
  }
  return entries;
}
```

- [ ] **Step 4: Implement `collectGitLogs`**

```js
function collectGitLogs(sessionProjects, start, end) {
  const seen = new Set();
  const logs = [];

  for (const proj of sessionProjects) {
    const p = path.resolve(proj);
    if (seen.has(p)) continue;
    if (!fs.existsSync(path.join(p, '.git'))) continue;
    seen.add(p);
    try {
      const since = start.toISOString().split('T')[0];
      const until = end.toISOString().split('T')[0];
      const result = execSync(
        `git log --since="${since}" --until="${until}" --format="%h | %ai | %s" --all`,
        { cwd: p, timeout: 10000, encoding: 'utf-8', stdio: ['pipe', 'pipe', 'pipe'] }
      ).trim();
      if (result) logs.push(`### ${path.basename(p)}\n${result}`);
    } catch { /* skip */ }
  }
  return logs.join('\n\n');
}
```

- [ ] **Step 5: Implement `buildContext`**

```js
function buildContext(sessions, microLogs, gitLog, start, end) {
  const parts = [];
  const dr = `${fmt(start)} to ${fmt(end)}`;
  parts.push(`# Activity Log: ${dr}`);
  parts.push(`Total sessions: ${sessions.length}\n`);

  if (microLogs.length > 0) {
    parts.push('## Pre-generated Session Summaries\n');
    for (const e of microLogs) {
      const ts = (e.timestamp || '?').slice(0, 16);
      const proj = e.project || '?';
      const summary = e.summary || '';
      parts.push(`- [${ts}] **${proj}**: ${summary}`);
    }
    parts.push('');
  }

  parts.push('## Session Details\n');
  let total = 0;
  for (const s of sessions) {
    const branch = s.gitBranch ? ` (branch: ${s.gitBranch})` : '';
    const tools = s.toolsUsed.slice(0, 8).join(', ') || 'none';
    const t0 = fmtTime(s.firstTs);
    const t1 = s.lastTs.toISOString().slice(11, 16);
    parts.push(`### ${s.project}${branch}`);
    parts.push(`Time: ${t0}\u2013${t1} | Prompts: ${s.msgCount} | Tools: ${tools}\n`);

    let budget = MAX_SESSION_CHARS;
    for (const msg of s.userMessages) {
      if (budget <= 0) { parts.push('  *(truncated)*'); break; }
      const trimmed = msg.slice(0, budget);
      parts.push(`- ${trimmed}`);
      budget -= trimmed.length;
    }
    parts.push('');

    total += s.userMessages.slice(0, 10).reduce((sum, m) => sum + m.length, 0);
    if (total > 80000) {
      parts.push('*(remaining sessions truncated for context budget)*');
      break;
    }
  }

  if (gitLog) parts.push(`## Git Commits\n\n${gitLog}`);
  return parts.join('\n');
}

// Format helpers
function fmt(d) { return d.toISOString().split('T')[0]; }
function fmtTime(d) { return d.toISOString().slice(0, 16).replace('T', ' '); }
```

- [ ] **Step 6: Implement `formatStats`**

```js
function formatStats(sessions, start, end) {
  const projects = {};
  let totalPrompts = 0;
  const allTools = new Set();

  for (const s of sessions) {
    const proj = s.project.includes('/') ? s.project.split('/').pop() : s.project;
    projects[proj] = (projects[proj] || 0) + s.msgCount;
    totalPrompts += s.msgCount;
    s.toolsUsed.forEach(t => allTools.add(t));
  }

  const parts = ['\n## Quick Stats\n'];
  parts.push(`- **Period**: ${fmt(start)} \u2192 ${fmt(end)}`);
  parts.push(`- **Sessions**: ${sessions.length}`);
  parts.push(`- **Total prompts**: ${totalPrompts}`);
  parts.push(`- **Projects touched**: ${Object.keys(projects).length}`);

  const sorted = Object.entries(projects).sort((a, b) => b[1] - a[1]);
  parts.push(`- **By project**: ${sorted.slice(0, 8).map(([p, n]) => `${p} (${n})`).join(', ')}`);

  if (allTools.size > 0) {
    parts.push(`- **Tools used**: ${[...allTools].sort().slice(0, 12).join(', ')}`);
  }

  return parts.join('\n');
}
```

- [ ] **Step 7: Update `module.exports`**

```js
module.exports = {
  weekRange, monthRange, daysRange,
  extractText, decodeProject, parseSession,
  collectSessions, collectMicroLogs, collectGitLogs,
  buildContext, formatStats,
  // Expose constants for CLI override
  CLAUDE_DIR, PROJECTS_DIR, MICRO_LOG_DIR, CC_REFLECT_DIR,
};
```

- [ ] **Step 8: Write test for `buildContext` and `formatStats`**

```js
test('buildContext produces markdown with session details', () => {
  const sessions = [{
    sessionId: 'abc', project: '/Users/test/proj', firstTs: new Date('2026-03-10T10:00:00Z'),
    lastTs: new Date('2026-03-10T11:00:00Z'), userMessages: ['wrote some code'],
    toolsUsed: ['Read', 'Write'], gitBranch: 'main', msgCount: 1,
  }];
  const result = buildContext(sessions, [], '', new Date('2026-03-10'), new Date('2026-03-10'));
  assert.ok(result.includes('# Activity Log'));
  assert.ok(result.includes('Total sessions: 1'));
  assert.ok(result.includes('wrote some code'));
});

test('formatStats returns stats string', () => {
  const sessions = [{
    project: '/Users/test/proj', toolsUsed: ['Read'], msgCount: 5,
  }];
  const result = formatStats(sessions, new Date('2026-03-10'), new Date('2026-03-11'));
  assert.ok(result.includes('Quick Stats'));
  assert.ok(result.includes('Sessions: 1'));
  assert.ok(result.includes('Total prompts: 5'));
});
```

- [ ] **Step 9: Run all tests**

Run: `node --test tests/gather-context.test.js`
Expected: All tests pass

- [ ] **Step 10: Commit**

```bash
git add scripts/gather-context.js tests/gather-context.test.js
git commit -m "feat: add session collection, context building, and stats formatting"
```

---

## Chunk 2: CLI + Hook + Skills

### Task 5: Create CLI entry point

**Files:**
- Create: `bin/cc-reflect.js`

- [ ] **Step 1: Create `bin/cc-reflect.js`**

```js
#!/usr/bin/env node
'use strict';

const {
  weekRange, monthRange, daysRange,
  collectSessions, collectMicroLogs, collectGitLogs,
  buildContext, formatStats,
  PROJECTS_DIR,
} = require('../scripts/gather-context');

// ── Argument parsing ────────────────────────────────────────────
const args = process.argv.slice(2);
function flag(name) { return args.includes(name); }
function flagValue(name) {
  const idx = args.indexOf(name);
  return idx !== -1 && idx + 1 < args.length ? args[idx + 1] : null;
}

let projectsDir = flagValue('--claude-dir');
if (projectsDir) {
  const path = require('path');
  projectsDir = path.join(projectsDir, 'projects');
} else {
  projectsDir = PROJECTS_DIR;
}

let start, end;
const fromDate = flagValue('--from');
const toDate = flagValue('--to');
const ago = parseInt(flagValue('--ago') || '0', 10);

if (fromDate && toDate) {
  start = new Date(fromDate + 'T00:00:00Z');
  end = new Date(toDate + 'T23:59:59.999Z');
} else if (flag('--month')) {
  [start, end] = monthRange(ago);
} else if (flag('--days')) {
  const n = parseInt(flagValue('--days'), 10);
  if (isNaN(n) || n <= 0) {
    console.error('--days requires a positive number');
    process.exit(1);
  }
  [start, end] = daysRange(n);
} else {
  // Default: --week
  [start, end] = weekRange(ago);
}

const sessions = collectSessions(start, end, projectsDir);

if (sessions.length === 0) {
  const fmt = d => d.toISOString().split('T')[0];
  console.log(`No sessions found for ${fmt(start)} \u2192 ${fmt(end)}`);
  console.log(`Searched: ${projectsDir}`);
  process.exit(0);
}

if (flag('--stats-only')) {
  console.log(formatStats(sessions, start, end));
  process.exit(0);
}

const microLogs = collectMicroLogs(start, end);

let gitLog = '';
if (flag('--include-git')) {
  gitLog = collectGitLogs(sessions.map(s => s.project), start, end);
}

const context = buildContext(sessions, microLogs, gitLog, start, end);
const stats = formatStats(sessions, start, end);

console.log(context);
console.log(stats);
```

- [ ] **Step 2: Make it executable**

Run: `chmod +x bin/cc-reflect.js` (Unix) — on Windows the shebang handles it via `node`.

- [ ] **Step 3: Test CLI manually**

Run: `node bin/cc-reflect.js --week`
Expected: Outputs session activity for current week (or "No sessions found")

Run: `node bin/cc-reflect.js --stats-only`
Expected: Quick stats block

- [ ] **Step 4: Commit**

```bash
git add bin/cc-reflect.js
git commit -m "feat: add CLI entry point (bin/cc-reflect.js)"
```

---

### Task 6: Create SessionEnd hook

**Files:**
- Create: `hooks/session-end.js`
- Create: `hooks/hooks.json`

- [ ] **Step 1: Create `hooks/hooks.json`**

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

- [ ] **Step 2: Create `hooks/session-end.js`**

```js
#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');

const CLAUDE_DIR = path.join(os.homedir(), '.claude');
const PROJECTS_DIR = path.join(CLAUDE_DIR, 'projects');
const LOG_DIR = path.join(os.homedir(), '.cc-reflect', 'logs');

// ── Helpers (duplicated from gather-context.js to keep hook self-contained) ──

function extractText(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .filter(b => typeof b === 'object' && b !== null && b.type === 'text')
      .map(b => b.text || '')
      .join(' ');
  }
  return '';
}

function findSessionFile(sessionId) {
  if (!fs.existsSync(PROJECTS_DIR)) return null;
  for (const entry of fs.readdirSync(PROJECTS_DIR, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const candidate = path.join(PROJECTS_DIR, entry.name, `${sessionId}.jsonl`);
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

// ── Main ────────────────────────────────────────────────────────

function main() {
  try {
    fs.mkdirSync(LOG_DIR, { recursive: true });
  } catch (err) {
    process.stderr.write(`cc-reflect: failed to create log dir: ${err.message}\n`);
    process.exit(0);
  }

  const sessionId = process.env.CLAUDE_SESSION_ID || 'unknown';
  const projectDir = process.env.CLAUDE_PROJECT_DIR || process.env.CLAUDE_CWD || process.cwd();
  const projectName = path.basename(projectDir);

  const sessionFile = findSessionFile(sessionId);

  const userPrompts = [];
  const toolsUsed = new Set();
  let messageCount = 0;
  let gitBranch = null;

  if (sessionFile) {
    let data;
    try { data = fs.readFileSync(sessionFile, 'utf-8'); }
    catch { data = ''; }

    for (const line of data.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed) continue;

      let entry;
      try { entry = JSON.parse(trimmed); }
      catch { continue; }

      if (!gitBranch && entry.gitBranch) gitBranch = entry.gitBranch;

      const msg = entry.message || {};
      const role = msg.role || entry.type;
      const content = msg.content || '';

      if (role === 'user') {
        const text = extractText(content);
        if (text && text.length > 5) {
          userPrompts.push(text.slice(0, 200));
          messageCount++;
        }
      } else if (role === 'assistant') {
        messageCount++;
        if (Array.isArray(content)) {
          for (const block of content) {
            if (typeof block === 'object' && block !== null && block.type === 'tool_use') {
              toolsUsed.add(block.name || '');
            }
          }
        }
      }
    }
  }

  const summaryParts = [];
  if (userPrompts.length > 0) {
    summaryParts.push(`Started: ${userPrompts[0].slice(0, 100)}`);
    if (userPrompts.length > 1) {
      summaryParts.push(`Last: ${userPrompts[userPrompts.length - 1].slice(0, 100)}`);
    }
    summaryParts.push(`(${userPrompts.length} prompts)`);
  }

  const record = {
    timestamp: new Date().toISOString(),
    session_id: sessionId,
    project: projectName,
    project_dir: projectDir,
    git_branch: gitBranch,
    message_count: messageCount,
    tools_used: [...toolsUsed].sort(),
    prompt_count: userPrompts.length,
    summary: summaryParts.join(' | '),
    first_prompt: userPrompts.length > 0 ? userPrompts[0].slice(0, 300) : '',
    last_prompt: userPrompts.length > 1 ? userPrompts[userPrompts.length - 1].slice(0, 300) : '',
  };

  const today = new Date().toISOString().split('T')[0];
  const logFile = path.join(LOG_DIR, `${today}.jsonl`);

  try {
    fs.appendFileSync(logFile, JSON.stringify(record) + '\n');
  } catch (err) {
    process.stderr.write(`cc-reflect: failed to write log: ${err.message}\n`);
    process.exit(0);
  }

  process.stderr.write(`Session logged: ${projectName} (${userPrompts.length} prompts)\n`);
}

main();
```

- [ ] **Step 3: Commit**

```bash
git add hooks/session-end.js hooks/hooks.json
git commit -m "feat: add SessionEnd hook for auto micro-summaries"
```

---

### Task 7: Create skill files

**Files:**
- Create: `skills/reflect/SKILL.md`
- Create: `skills/summary/SKILL.md`

- [ ] **Step 1: Create `skills/reflect/SKILL.md`**

```markdown
---
name: reflect
description: Generate a structured reflection from your Claude Code session history. Supports time ranges like "last week", "month", "3 days", etc.
---

Run the context gathering script, then generate a structured reflection based on the output.

## Step 1: Gather context

Run this command to collect Claude Code session activity. Parse the arguments the user provides to determine the time range:

\`\`\`
npx cc-reflect $ARGUMENTS
\`\`\`

Interpret arguments naturally:
- No args or "week" → `--week`
- "last week" → `--week --ago 1`
- "month" → `--month`
- "last month" → `--month --ago 1`
- "3 days" or "last 3 days" → `--days 3`
- A date range like "2026-03-01 to 2026-03-11" → `--from 2026-03-01 --to 2026-03-11`
- "with git" at the end of anything → append `--include-git`
- "stats" → `--stats-only` (just show stats, skip reflection)

If `$ARGUMENTS` is empty, default to `--week`.

## Step 2: Generate reflection

Based on the gathered context, write a structured reflection covering:

1. **Summary** (3-5 sentences): Overall focus this period
2. **Key Accomplishments**: What was built, solved, or completed — be specific about projects, features, files
3. **Research & Exploration**: Topics, papers, or ideas explored
4. **Tools & Patterns**: Notable tools, libraries, workflows used
5. **Decisions Made**: Important choices and their rationale (if visible)
6. **Open Threads**: Unfinished work, questions to follow up on
7. **Time Allocation**: Which projects got the most attention? Any imbalance?
8. **One-liner**: A single sentence suitable for a weekly standup or advisor update

Be concrete. Reference actual project names, branches, and technical details from the logs. If something is unclear, say so rather than guessing.

## Step 3: Save

Create `~/.cc-reflect/outputs/` directory if it does not exist.

Save the reflection to `~/.cc-reflect/outputs/reflection_<start>_<end>.md` where start/end are the date range in YYYYMMDD format. Include a YAML frontmatter block with:

\`\`\`yaml
---
period: "<start> to <end>"
generated: "<current datetime>"
sessions: <count>
projects: [list of project names]
---
\`\`\`
```

- [ ] **Step 2: Create `skills/summary/SKILL.md`**

```markdown
---
name: summary
description: Generate a concise summary of the current Claude Code session and log it.
---

Please review the conversation so far and generate a concise session summary. Format it as:

**Session Summary**
- **Goal**: What was I trying to accomplish?
- **Accomplished**: What did we actually build/fix/explore?
- **Key Decisions**: Any important choices made and why
- **Open Items**: What's left unfinished or needs follow-up?
- **Tags**: 2-5 short tags for this session (e.g., #debugging, #unity-mcp, #paper-writing)

Keep it under 200 words. Be specific — mention file names, function names, error messages, etc.

After generating the summary, create `~/.cc-reflect/logs/` directory if it does not exist, then append the summary as a JSON line to `~/.cc-reflect/logs/manual-summaries.jsonl` with this structure:

\`\`\`json
{"timestamp": "<ISO timestamp>", "project": "<current directory name>", "summary": "<the summary text>", "tags": ["tag1", "tag2"]}
\`\`\`
```

- [ ] **Step 3: Commit**

```bash
git add skills/reflect/SKILL.md skills/summary/SKILL.md
git commit -m "feat: add /cc-reflect:reflect and /cc-reflect:summary skills"
```

---

### Task 8: Create README and finalize

**Files:**
- Create: `README.md` (new plugin-focused version)

- [ ] **Step 1: Create `README.md`**

Write a README covering:
- One-line description
- Quick install: `claude plugin add Scriptwonder/cc-reflect`
- CLI usage: `npx cc-reflect --week`
- Skill usage: `/cc-reflect:reflect`, `/cc-reflect:summary`
- What gets extracted (user prompts, tools, git branch, timestamps)
- What you get (8-section reflection)
- SessionEnd hook (auto micro-summaries)
- Log retention tip (`maxSessionDurationDays`)
- Migration from Python version
- License: MIT

- [ ] **Step 2: Run full test suite**

Run: `node --test tests/gather-context.test.js`
Expected: All tests pass

- [ ] **Step 3: Test CLI end-to-end**

Run: `node bin/cc-reflect.js --week`
Expected: Outputs session data or "No sessions found"

- [ ] **Step 4: Verify plugin structure**

Run: `ls -R .claude-plugin skills hooks bin scripts`
Expected: All files present per spec structure

- [ ] **Step 5: Commit**

```bash
git add README.md
git commit -m "docs: add plugin README with installation and usage guide"
```

- [ ] **Step 6: Remove old Python files**

Delete the files that are replaced by the plugin:
- `gather_context.py`
- `hooks/session_end_hook.py`
- `commands/reflect.md`
- `commands/summary.md`
- `setup.sh`

Keep `docs/` directory with the spec and plan.

```bash
git rm gather_context.py hooks/session_end_hook.py commands/reflect.md commands/summary.md setup.sh
git commit -m "chore: remove old Python-based setup files (replaced by Node.js plugin)"
```
