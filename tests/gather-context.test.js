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

// --- Task 3: JSONL parsing tests ---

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

// --- Task 4: Collection and output tests ---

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
  assert.ok(result.includes('**Sessions**: 1'));
  assert.ok(result.includes('**Total prompts**: 5'));
});
