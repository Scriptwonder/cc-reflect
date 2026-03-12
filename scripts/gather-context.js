'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const { execSync } = require('child_process');

const CLAUDE_DIR = path.join(os.homedir(), '.claude');
const PROJECTS_DIR = path.join(CLAUDE_DIR, 'projects');
const CC_REFLECT_DIR = path.join(os.homedir(), '.cc-reflect');
const LEGACY_REFLECT_DIR = path.join(os.homedir(), '.claude-reflect');
const MICRO_LOG_DIR = path.join(CC_REFLECT_DIR, 'logs');
const LEGACY_LOG_DIR = path.join(LEGACY_REFLECT_DIR, 'logs');
const MAX_SESSION_CHARS = 4000;

// --- Date helpers ---

function weekRange(weeksAgo = 0) {
  const now = new Date();
  const utcNow = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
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

// --- JSONL parsing ---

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

// --- Collection and output functions ---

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

function fmt(d) { return d.toISOString().split('T')[0]; }
function fmtTime(d) { return d.toISOString().slice(0, 16).replace('T', ' '); }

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

module.exports = {
  weekRange, monthRange, daysRange,
  extractText, decodeProject, parseSession,
  collectSessions, collectMicroLogs, collectGitLogs,
  buildContext, formatStats,
  CLAUDE_DIR, PROJECTS_DIR, MICRO_LOG_DIR, CC_REFLECT_DIR,
};
