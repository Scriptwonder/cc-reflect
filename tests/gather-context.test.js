'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const path = require('path');
const {
  weekRange, monthRange, daysRange,
  extractText, decodeProject, parseSession,
  collectSessions, collectMicroLogs, collectGitLogs,
  buildContext, formatStats,
} = require('../scripts/gather-context');

// --- Task 2: Date helper tests ---

test('weekRange returns Monday-Sunday of current week', () => {
  const [start, end] = weekRange(0);
  assert.strictEqual(start.getUTCDay(), 1);
  assert.strictEqual(end.getUTCDay(), 0);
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
