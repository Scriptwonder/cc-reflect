#!/usr/bin/env node
'use strict';

const {
  weekRange, monthRange, daysRange,
  collectSessions, collectMicroLogs, collectGitLogs,
  buildContext, formatStats,
  PROJECTS_DIR,
} = require('../scripts/gather-context');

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
  [start, end] = weekRange(ago);
}

const sessions = collectSessions(start, end, projectsDir);

if (sessions.length === 0) {
  const fmt = d => d.toISOString().split('T')[0];
  console.log(`No sessions found for ${fmt(start)} → ${fmt(end)}`);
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
