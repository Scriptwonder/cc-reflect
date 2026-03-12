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

module.exports = {
  weekRange, monthRange, daysRange,
  CLAUDE_DIR, PROJECTS_DIR, MICRO_LOG_DIR, CC_REFLECT_DIR,
};
