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

module.exports = {
  weekRange, monthRange, daysRange,
  extractText, decodeProject, parseSession,
  CLAUDE_DIR, PROJECTS_DIR, MICRO_LOG_DIR, CC_REFLECT_DIR,
};
