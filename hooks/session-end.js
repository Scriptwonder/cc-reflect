#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');

const CLAUDE_DIR = path.join(os.homedir(), '.claude');
const PROJECTS_DIR = path.join(CLAUDE_DIR, 'projects');
const LOG_DIR = path.join(os.homedir(), '.cc-reflect', 'logs');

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
