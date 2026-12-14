import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { plainModeActive, plainUsersFromConfig, PLAIN_INSTRUCTIONS, PLAIN_REMINDER } from '../lib/plain.mjs';
import { resolveRepoConfig, validateRepoConfig } from '../lib/config.mjs';
import { SKILL_ROLES } from '../lib/models.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const hook = join(root, 'hooks', 'plain-mode.mjs');
const configMd = (studio) => `# Repo config\n\n## Config\n\n\`\`\`json\n${JSON.stringify({ studio })}\n\`\`\`\n`;

function repo(t, text) {
  const dir = mkdtempSync(join(tmpdir(), 'plain-mode-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  if (text !== undefined) {
    mkdirSync(join(dir, 'docs', 'agents'), { recursive: true });
    writeFileSync(join(dir, 'docs', 'agents', 'repo-config.md'), text);
  }
  mkdirSync(join(dir, 'nested', 'deeper'), { recursive: true });
  return dir;
}

function runHook(event, cwd, env = {}) {
  const clean = { ...process.env, CLAUDE_PROJECT_DIR: '', GITHUB_USER: '', MAGNUS_PLAIN: '', ...env };
  return execFileSync(process.execPath, [hook, event], { cwd, env: clean, encoding: 'utf8' });
}

test('plain users are read from the config block and normalised', () => {
  assert.deepEqual(plainUsersFromConfig(configMd({ plainUsers: [' Ada ', 'b@example.com', 7, ''] })), ['ada', 'b@example.com']);
  assert.deepEqual(plainUsersFromConfig('no config here'), []);
  assert.deepEqual(plainUsersFromConfig('## Config\n\n```json\n{ broken\n```\n'), []);
  assert.deepEqual(plainUsersFromConfig(configMd({ plainUsers: 'ada' })), []);
});

test('the environment wins in both directions, identity decides otherwise', () => {
  const users = ['ada'];
  assert.equal(plainModeActive({ env: 'on', users: [], identities: [] }), true);
  assert.equal(plainModeActive({ env: 'OFF', users, identities: ['ada'] }), false);
  assert.equal(plainModeActive({ env: '', users, identities: ['Ada'] }), true);
  assert.equal(plainModeActive({ env: 'maybe', users, identities: ['grace'] }), false);
  assert.equal(plainModeActive({ env: undefined, users: [], identities: ['ada'] }), false);
  assert.equal(plainModeActive({ env: undefined, users, identities: [''] }), false);
});

test('the hook prints the instructions at session start for a listed person', (t) => {
  const dir = repo(t, configMd({ plainUsers: ['plain-person'] }));
  assert.equal(runHook('session-start', join(dir, 'nested', 'deeper'), { GITHUB_USER: 'Plain-Person' }), PLAIN_INSTRUCTIONS);
});

test('the hook adds the short reminder on every prompt', (t) => {
  const dir = repo(t, configMd({ plainUsers: ['plain-person'] }));
  runHook('session-start', dir, { GITHUB_USER: 'plain-person' });
  const out = JSON.parse(runHook('prompt', dir, { GITHUB_USER: 'plain-person' }));
  assert.deepEqual(out, { hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: PLAIN_REMINDER } });
});

test('the hook stays silent when nobody is listed, the config is missing or broken', (t) => {
  const env = { GITHUB_USER: 'plain-person' };
  assert.equal(runHook('session-start', repo(t, configMd({ plainUsers: ['someone-else-entirely'] })), env), '');
  assert.equal(runHook('session-start', repo(t, configMd({})), env), '');
  assert.equal(runHook('prompt', repo(t), env), '');
  assert.equal(runHook('prompt', repo(t, '## Config\n\n```json\n{ broken\n```\n'), env), '');
});

test('MAGNUS_PLAIN overrides the list and needs no config', (t) => {
  const listed = repo(t, configMd({ plainUsers: ['plain-person'] }));
  assert.equal(runHook('session-start', listed, { GITHUB_USER: 'plain-person', MAGNUS_PLAIN: 'off' }), '');
  assert.equal(runHook('session-start', repo(t), { MAGNUS_PLAIN: 'on' }), PLAIN_INSTRUCTIONS);
});

test('the studio config section validates and merges two levels deep', () => {
  const cfg = resolveRepoConfig({ studio: { plainUsers: ['ada'], escalation: { slackTarget: 'U1' } } });
  assert.deepEqual(cfg.studio.plainUsers, ['ada']);
  assert.deepEqual(cfg.studio.escalation, { slackTarget: 'U1', ownerName: '' });
  assert.deepEqual(cfg.studio.translations, { service: '', skill: '' });
  assert.deepEqual(resolveRepoConfig({}).studio.ownerDecisionPaths, []);
  assert.throws(() => validateRepoConfig({ studio: { plainUsers: 'ada' } }), /plainUsers must be an array/);
  assert.throws(() => validateRepoConfig({ studio: { escalation: 'U1' } }), /escalation must be an object/);
});

test('the manifest registers the hook for both events and the skill has a role', () => {
  const manifest = JSON.parse(readFileSync(join(root, '.claude-plugin', 'plugin.json'), 'utf8'));
  for (const [event, arg] of [['SessionStart', 'session-start'], ['UserPromptSubmit', 'prompt']]) {
    const command = manifest.hooks[event][0].hooks[0].command;
    assert.match(command, new RegExp(`hooks/plain-mode\\.mjs" ${arg}$`));
  }
  assert.ok(existsSync(hook));
  assert.equal(SKILL_ROLES.studio, 'inherit');
  assert.ok(existsSync(join(root, 'skills', 'studio', 'SKILL.md')));
});
