#!/usr/bin/env node
// Claude Code hook (SessionStart + UserPromptSubmit) that switches plain mode on
// for the people a host repo lists under `studio.plainUsers`. It must never fail
// or delay a prompt: every error, and every repo without the key, means "off".
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

const CONFIG_PATH = join('docs', 'agents', 'repo-config.md');
const CACHE_MS = 12 * 60 * 60 * 1000;

function findConfig(start) {
  let dir = start;
  for (let depth = 0; depth < 16; depth += 1) {
    const candidate = join(dir, CONFIG_PATH);
    if (existsSync(candidate)) return candidate;
    const parent = dirname(dir);
    if (parent === dir) return '';
    dir = parent;
  }
  return '';
}

function run(command, args, cwd, timeout) {
  try {
    return execFileSync(command, args, {
      cwd, timeout, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return '';
  }
}

// Local lookups only, so a prompt never waits on the network. The one network
// call (`gh api user`) runs at session start, when no local login is recorded.
function identities(cwd, allowNetwork) {
  const found = [
    run('gh', ['config', 'get', 'user', '-h', 'github.com'], cwd, 1500),
    run('git', ['config', 'github.user'], cwd, 1500),
    run('git', ['config', 'user.email'], cwd, 1500),
    process.env.GITHUB_USER || '',
  ];
  if (allowNetwork && !found[0]) found.push(run('gh', ['api', 'user', '--jq', '.login'], cwd, 4000));
  return found.filter(Boolean);
}

function cachedIdentities(configPath, cwd, sessionStart) {
  const key = createHash('sha1').update(configPath).digest('hex').slice(0, 16);
  const file = join(tmpdir(), `magnus-plain-${key}.json`);
  if (!sessionStart) {
    try {
      const cached = JSON.parse(readFileSync(file, 'utf8'));
      if (Date.now() - cached.at < CACHE_MS && Array.isArray(cached.identities)) return cached.identities;
    } catch { /* no usable cache */ }
  }
  const fresh = identities(cwd, sessionStart);
  try { writeFileSync(file, JSON.stringify({ at: Date.now(), identities: fresh })); } catch { /* cache is optional */ }
  return fresh;
}

async function main() {
  const sessionStart = process.argv[2] === 'session-start';
  const { PLAIN_ENV, plainModeActive, plainUsersFromConfig, PLAIN_INSTRUCTIONS, PLAIN_REMINDER } =
    await import('../engine/lib/plain.mjs');
  const env = process.env[PLAIN_ENV];
  const cwd = process.env.CLAUDE_PROJECT_DIR || process.cwd();

  let users = [];
  let who = [];
  if (!['on', 'off'].includes(String(env ?? '').trim().toLowerCase())) {
    const configPath = findConfig(cwd);
    if (!configPath) return;
    users = plainUsersFromConfig(readFileSync(configPath, 'utf8'));
    if (!users.length) return;
    who = cachedIdentities(configPath, cwd, sessionStart);
  }
  if (!plainModeActive({ env, users, identities: who })) return;

  if (sessionStart) {
    process.stdout.write(PLAIN_INSTRUCTIONS);
    return;
  }
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: PLAIN_REMINDER },
  }));
}

main().catch(() => {}).finally(() => { process.exitCode = 0; });
