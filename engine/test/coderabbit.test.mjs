// The CodeRabbit CLI pass, driven through the real engine CLI against a temp
// git repo. The CodeRabbit CLI itself is never executed: the test plays the
// orchestrator by writing the output/status files the emitted command would
// write, so every path runs offline.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseAgentOutput, toFindingsReport } from '../lib/coderabbit.mjs';

const CLI = join(dirname(fileURLToPath(import.meta.url)), '..', 'cli.mjs');

function makeRepo({ config } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'engine-coderabbit-'));
  const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8' }).trim();
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'test@example.com');
  git('config', 'user.name', 'Test');
  writeFileSync(join(dir, '.gitignore'), '.context/\n');
  writeFileSync(join(dir, 'app.js'), 'export const a = 1;\n');
  if (config) {
    mkdirSync(join(dir, 'docs', 'agents'), { recursive: true });
    writeFileSync(join(dir, 'docs', 'agents', 'repo-config.md'), `## Config\n\n\`\`\`json\n${JSON.stringify(config)}\n\`\`\`\n`);
  }
  git('add', '-A');
  git('commit', '-q', '-m', 'chore: base');
  git('checkout', '-q', '-b', 'feature');
  writeFileSync(join(dir, 'app.js'), 'export const a = 2;\n');
  git('commit', '-qam', 'feat: widget');
  const run = (...args) =>
    JSON.parse(execFileSync(process.execPath, [CLI, ...args, '--slice', 'PROJ-1'], { cwd: dir, encoding: 'utf8' }));
  const fail = (...args) => {
    try {
      execFileSync(process.execPath, [CLI, ...args, '--slice', 'PROJ-1'], { cwd: dir, encoding: 'utf8', stdio: 'pipe' });
    } catch (e) {
      return e.stderr;
    }
    throw new Error('expected the command to fail');
  };
  const commit = (content, msg) => {
    writeFileSync(join(dir, 'app.js'), content);
    git('commit', '-qam', msg);
    return git('rev-parse', 'HEAD');
  };
  return { dir, git, run, fail, commit };
}

const cleanRound = (run) => {
  const plan = run('plan', '--changed-files', 'app.js');
  for (const t of [plan.prePass, ...plan.reviewers].filter(Boolean)) {
    const body = t.id === 'gut-check'
      ? { observations: [], scopeNote: 'read app.js' }
      : { reviewer: t.id, persona: `magnus:${t.id}`, blockingFindings: [], notes: [] };
    writeFileSync(t.outputFile, JSON.stringify(body));
  }
  assert.equal(run('collect').findingCount, 0);
  return run('decide');
};

const major = {
  type: 'finding', severity: 'major', fileName: 'app.js', startLine: 1, endLine: 1,
  title: 'a is off by one', comment: '**a is off by one**\n\nThe contract says 1.', codegenInstructions: 'Restore `a` to 1.',
};
const complete = { type: 'complete', status: 'review_completed' };

// What the emitted command leaves behind: NDJSON on stdout and an exit status.
const writeReview = (review, events, status = 0) => {
  writeFileSync(review.resultFile, events.map((e) => JSON.stringify(e)).join('\n') + '\n');
  writeFileSync(review.statusFile, `${status}\n`);
};

// Validate every candidate of the current round as real, then decide.
const acceptAll = (run, round, count = 1) => {
  const collect = run('collect');
  assert.equal(collect.findingCount, count);
  const verdicts = Array.from({ length: count }, (_, i) => ({ id: `R${round}-0${i + 1}`, diffCaused: true, confidence: 90 }));
  writeFileSync(collect.validator.outputFile, JSON.stringify({ persona: 'magnus:pr-relevance-validator', verdicts }));
  return run('decide', '--verdicts', collect.validator.outputFile);
};

const applyFix = (run, fix, head, extra = {}) => {
  writeFileSync(fix.fix.outputFile, JSON.stringify({ summary: 'fixed', committed: true, head, testsGreen: true, ...extra }));
  return run('apply-fix', '--result', fix.fix.outputFile);
};

test('the CLI reviews after convergence, its finding is fixed, and the CLI itself re-reviews the fix', () => {
  const { run, git, commit } = makeRepo();
  assert.deepEqual(run('init', '--base', 'main').coderabbit, { enabled: true, maxRounds: 5 });

  const r1 = cleanRound(run);
  assert.equal(r1.action, 'coderabbit-review', 'a converged roster pass owes the CodeRabbit CLI pass');
  assert.equal(r1.coderabbitRound, '1/5');
  const mergeBase = git('merge-base', 'main', 'HEAD');
  assert.ok(r1.command.includes(`coderabbit 'review' '--agent' '--committed' '--base-commit' '${mergeBase}' '--deep' <`), r1.command);
  assert.equal(run('status').phase, 'coderabbit');

  writeReview(r1, [
    { type: 'status', phase: 'analyzing' },
    major,
    { type: 'finding', severity: 'info', fileName: 'app.js', title: 'Consider a clearer name' },
    complete,
  ]);
  const ingest = run('coderabbit');
  assert.equal(ingest.action, 'collect');
  assert.equal(ingest.round, 2);
  assert.deepEqual(ingest.reported, { candidates: 1, notes: 1 });

  const fix = acceptAll(run, 2);
  assert.equal(fix.action, 'fix');
  assert.equal(fix.coderabbitRound, '1/5');
  assert.equal(fix.targets[0].source, 'coderabbit');
  assert.equal(fix.targets[0].suggestedFix, 'Restore `a` to 1.');

  const head = commit('export const a = 1; // restored\n', 'fix: restore a');
  const r2 = applyFix(run, fix, head);
  assert.equal(r2.action, 'coderabbit-review', 'the fix goes straight back to the CLI, not to the roster');
  assert.equal(r2.coderabbitRound, '2/5');
  assert.equal(r2.reviewedHead, head);

  writeReview(r2, [complete]);
  assert.equal(run('coderabbit').round, 3);
  assert.equal(run('collect').findingCount, 0);
  const final = run('decide');
  assert.equal(final.action, 'converged');
  assert.equal(final.verdict, 'converged');

  const report = run('report');
  const tree = git('rev-parse', 'HEAD^{tree}');
  assert.deepEqual(report.coderabbit.rounds, [2, 3]);
  assert.deepEqual(report.coderabbit.advisory, ['[info] app.js: Consider a clearer name']);
  assert.equal(report.coderabbitReview, `CodeRabbit CLI: 2 round(s); accepted findings 1 (fixed 1); clean on tree ${tree}`);
  assert.ok(existsSync(r1.resultFile), 'the raw CLI output stays in the run directory');
});

test('a CLI that is not installed is skipped and disclosed, never a blocker', () => {
  const { run } = makeRepo();
  run('init', '--base', 'main');
  const review = cleanRound(run);
  writeFileSync(review.resultFile, '');
  writeFileSync(review.statusFile, '127\n');
  const done = run('coderabbit');
  assert.equal(done.action, 'converged');
  assert.equal(done.verdict, 'converged');
  assert.equal(done.coderabbit.skipped, 'CLI not installed');
  const report = run('report');
  assert.equal(report.phase, 'done');
  assert.equal(report.coderabbitReview, 'CodeRabbit CLI: unavailable (CLI not installed)');
});

test('a rate limit after a fix hands that fix to the roster closing pass', () => {
  const { run, commit } = makeRepo();
  run('init', '--base', 'main');
  const r1 = cleanRound(run);
  writeReview(r1, [major, complete]);
  run('coderabbit');
  const fix = acceptAll(run, 2);
  const r2 = applyFix(run, fix, commit('export const a = 1;\n', 'fix: restore a'));

  writeReview(r2, [{ type: 'error', errorType: 'rate_limit', message: 'Rate limit exceeded, retry in 42 minutes' }], 1);
  const skipped = run('coderabbit');
  assert.equal(skipped.action, 'review', 'an unreviewed fix still gets reviewed — by the roster');
  assert.equal(skipped.round, 3);
  assert.match(skipped.coderabbit.skipped, /^rate limit or usage cap: rate_limit: Rate limit exceeded/);

  const final = cleanRound(run);
  assert.equal(final.action, 'converged', 'a skipped pass is not owed again');
  assert.match(run('report').coderabbitReview, /^CodeRabbit CLI: 1 round\(s\); accepted findings 1 \(fixed 1\); unavailable after round 1 \(rate limit/);
});

test('the round cap ends the pass with the open findings in the verdict', () => {
  const { run, commit } = makeRepo({ config: { coderabbit: { maxRounds: 2 } } });
  assert.equal(run('init', '--base', 'main').coderabbit.maxRounds, 2);
  const r1 = cleanRound(run);
  writeReview(r1, [major, complete]);
  run('coderabbit');
  const r2 = applyFix(run, acceptAll(run, 2), commit('export const a = 3;\n', 'fix: change a'));
  assert.equal(r2.coderabbitRound, '2/2');

  writeReview(r2, [{ ...major, title: 'a is still wrong' }, complete]);
  run('coderabbit');
  const stalled = acceptAll(run, 3);
  assert.equal(stalled.action, 'stalled');
  assert.match(stalled.verdict, /^stalled — shipped with 1 open finding\(s\) \(CR-002\) — CodeRabbit CLI round cap \(2\) reached$/);
  assert.match(run('report').coderabbitReview, /2 round\(s\); accepted findings 2 \(fixed 1\); round cap \(2\) reached with 1 open$/);
});

test('findings the validator rejects do not cost a fix round', () => {
  const { run, git } = makeRepo();
  run('init', '--base', 'main');
  const review = cleanRound(run);
  writeReview(review, [major, complete]);
  run('coderabbit');
  const collect = run('collect');
  writeFileSync(collect.validator.outputFile, JSON.stringify({ persona: 'magnus:pr-relevance-validator', verdicts: [{ id: 'R2-01', diffCaused: false, confidence: 30 }] }));
  const final = run('decide', '--verdicts', collect.validator.outputFile);
  assert.equal(final.action, 'converged');
  assert.equal(run('report').coderabbitReview, `CodeRabbit CLI: 1 round(s); accepted findings 0 (fixed 0); clean on tree ${git('rev-parse', 'HEAD^{tree}')}`);
});

test('a red gate after a CLI fix takes a gate-fix round, then the CLI reviews — even with the roster cap spent', () => {
  const { run, commit } = makeRepo();
  run('init', '--base', 'main', '--max-rounds', '1');
  const r1 = cleanRound(run);
  writeReview(r1, [major, complete]);
  run('coderabbit');
  const fix = acceptAll(run, 2);
  const red = applyFix(run, fix, commit('export const a = 1;\n', 'fix: restore a'), { testsGreen: false });
  assert.equal(red.action, 'review');
  const gateFix = run('plan', '--changed-files', 'app.js');
  assert.equal(gateFix.action, 'gate-fix');
  const head = commit('export const a = 1; // green\n', 'fix: make tests pass');
  writeFileSync(gateFix.fix.outputFile, JSON.stringify({ summary: 'green', committed: true, head, testsGreen: true }));
  const r2 = run('apply-fix', '--result', gateFix.fix.outputFile);
  assert.equal(r2.action, 'coderabbit-review');
  assert.equal(r2.reviewedHead, head);
});

test('a gate that stays red after its gate-fix stops the loop instead of looping', () => {
  const { run, commit } = makeRepo();
  run('init', '--base', 'main', '--max-rounds', '1');
  const r1 = cleanRound(run);
  writeReview(r1, [major, complete]);
  run('coderabbit');
  applyFix(run, acceptAll(run, 2), commit('export const a = 1;\n', 'fix: restore a'), { testsGreen: false });
  const gateFix = run('plan', '--changed-files', 'app.js');
  const head = commit('export const a = 1; // still red\n', 'fix: try to make tests pass');
  writeFileSync(gateFix.fix.outputFile, JSON.stringify({ summary: 'still red', committed: true, head, testsGreen: false }));
  run('apply-fix', '--result', gateFix.fix.outputFile);
  const stalled = run('plan', '--changed-files', 'app.js');
  assert.equal(stalled.action, 'stalled');
  assert.equal(stalled.reason, 'round cap hit with a red gate');
  assert.match(run('report').coderabbitReview, /stopped before it re-reviewed the last fix$/);
});

test('a stall on a red gate stays stalled through adjudication and gets no CLI review', () => {
  const { run, commit } = makeRepo();
  run('init', '--base', 'main', '--max-rounds', '2');
  const plan = run('plan', '--changed-files', 'app.js');
  for (const t of [plan.prePass, ...plan.reviewers]) {
    const body = t.id === 'gut-check'
      ? { observations: [], scopeNote: 'read app.js' }
      : { reviewer: t.id, persona: `magnus:${t.id}`, notes: [],
        blockingFindings: t.id === 'code-reviewer' ? [{ title: 'a is off by one', detail: 'x', file: 'app.js', rootCause: 'off-by-one' }] : [] };
    writeFileSync(t.outputFile, JSON.stringify(body));
  }
  const fix = acceptAll(run, 1);
  applyFix(run, fix, commit('export const a = 2; // kept\n', 'fix: keep a'), { disputed: [{ id: 'CR-001', title: 'a is off by one', evidence: 'the contract says 2' }] });
  const plan2 = run('plan', '--changed-files', 'app.js');
  for (const t of plan2.reviewers)
    writeFileSync(t.outputFile, JSON.stringify({ reviewer: t.id, persona: `magnus:${t.id}`, blockingFindings: [], notes: [] }));
  run('collect');
  assert.equal(run('decide', '--tests-green', 'false').pendingVerdict, 'stalled');
  const adj = run('adjudicate');
  writeFileSync(adj.adjudicator.outputFile, JSON.stringify({ rulings: [{ id: 'CR-001', ruling: 'dismissed', reason: 'the dispute holds' }] }));
  const done = run('apply-adjudication', '--rulings', adj.adjudicator.outputFile);
  assert.equal(done.action, 'done');
  assert.match(done.verdict, /^stalled/);
});

test('a CLI that rejects the flags is not reported as a rate limit', () => {
  const { run } = makeRepo();
  run('init', '--base', 'main');
  const review = cleanRound(run);
  writeFileSync(review.resultFile, '');
  writeFileSync(review.resultFile.replace(/ndjson$/, 'stderr'), "error: unknown option '--deep'\nUsage: coderabbit review [options]\n");
  writeFileSync(review.statusFile, '2\n');
  assert.match(run('coderabbit').coderabbit.skipped, /^review failed \(exit 2\): error: unknown option '--deep'/);
});

test('a clean review counts for the tree it read: a commit made before decide is reviewed again', () => {
  const { run, commit } = makeRepo();
  run('init', '--base', 'main');
  const r1 = cleanRound(run);
  writeReview(r1, [complete]);
  run('coderabbit');
  const head = commit('export const a = 5;\n', 'feat: late change');
  assert.equal(run('collect').findingCount, 0);
  const r2 = run('decide');
  assert.equal(r2.action, 'coderabbit-review', 'the tree the CLI cleared is not the current one');
  assert.equal(r2.reviewedHead, head);
});

test('the pass is off for review-only and --inspect runs, by flag, and by config', () => {
  const off = (init) => init.coderabbit;
  assert.deepEqual(off(makeRepo().run('init', '--base', 'main', '--no-coderabbit')), { enabled: false, reason: 'disabled by --no-coderabbit' });
  assert.deepEqual(off(makeRepo().run('init', '--base', 'main', '--review-only')), { enabled: false, reason: 'review-only run: no fix rounds' });
  assert.match(off(makeRepo().run('init', '--base', 'main', '--inspect', 'git diff HEAD')).reason, /--inspect run/);
  const { run } = makeRepo({ config: { coderabbit: { enabled: false } } });
  assert.deepEqual(off(run('init', '--base', 'main')), { enabled: false, reason: 'coderabbit.enabled is false' });
  assert.equal(cleanRound(run).action, 'converged');
  assert.equal(run('report').coderabbitReview, 'CodeRabbit CLI: not run (coderabbit.enabled is false)');
  assert.match(makeRepo({ config: { coderabbit: { maxRounds: 9 } } }).fail('init', '--base', 'main'), /coderabbit\.maxRounds must be an integer 1\.\.5/);
});

test('config picks the review flags', () => {
  const { run } = makeRepo({ config: { coderabbit: { deep: false, useCredits: true }, conventionsFile: 'app.js' } });
  run('init', '--base', 'main');
  assert.match(cleanRound(run).command, /'--base-commit' '[0-9a-f]{40}' '--use-credits' '-c' 'app\.js' </);
});

test('an unfinished review is not ingested; a killed one is skipped; a moved HEAD is reviewed again', () => {
  const { run, fail, commit } = makeRepo();
  run('init', '--base', 'main');
  const review = cleanRound(run);
  assert.match(fail('coderabbit'), /coderabbit\.status is missing — the review command has not finished/);

  writeReview(review, [complete]);
  const head = commit('export const a = 4;\n', 'feat: another change');
  assert.match(fail('coderabbit'), /HEAD changed while the CodeRabbit CLI ran/);
  const again = run('coderabbit', '--retry');
  assert.equal(again.action, 'coderabbit-review');
  assert.equal(again.reviewedHead, head);
  assert.equal(again.resultFile, review.resultFile, 'the retry keeps the round');
  assert.ok(!existsSync(review.statusFile), 'the stale output is gone');

  const done = run('coderabbit', '--timed-out');
  assert.equal(done.action, 'converged');
  assert.equal(done.coderabbit.skipped, 'review command timed out');
});

test('outside a git work tree there is nothing to review, so the pass is skipped', () => {
  const dir = mkdtempSync(join(tmpdir(), 'engine-coderabbit-nogit-'));
  const run = (...args) =>
    JSON.parse(execFileSync(process.execPath, [CLI, ...args, '--slice', 'PROJ-1'],
      { cwd: dir, encoding: 'utf8', env: { ...process.env, GIT_CEILING_DIRECTORIES: dirname(dir) } }));
  run('init', '--base', 'main');
  const done = cleanRound(run);
  assert.equal(done.action, 'converged');
  assert.match(done.coderabbit.skipped, /no committed branch diff/);
});

test('a run stopped inside the removed Gate 5 resumes as done', () => {
  const { dir, run } = makeRepo();
  run('init', '--base', 'main', '--no-coderabbit');
  const ledger = join(dir, '.context', 'PROJ-1', 'ledger.json');
  const state = JSON.parse(readFileSync(ledger, 'utf8'));
  writeFileSync(ledger, JSON.stringify({ ...state, phase: 'adversarial-blocked', verdict: 'blocked — adversarial review (Gate 5): x' }));
  const status = run('status');
  assert.equal(status.phase, 'done');
  assert.equal(status.verdict, 'converged');
});

test('agent output: only finding, complete and error events count; anything else is ignored', () => {
  const parsed = parseAgentOutput([
    'Connecting…',
    JSON.stringify({ type: 'review_context', expectedDuration: 300 }),
    JSON.stringify({ type: 'heartbeat' }),
    JSON.stringify(major),
    JSON.stringify(complete),
    '',
  ].join('\n'));
  assert.equal(parsed.findings.length, 1);
  assert.equal(parsed.complete.status, 'review_completed');
  assert.deepEqual(parsed.errors, []);
});

test('findings report: every severity above info is a candidate; a missing title falls back to the comment', () => {
  const report = toFindingsReport([
    { type: 'finding', severity: 'trivial', fileName: 'a.js', comment: '**Drop the unused import.**\n\nIt is dead.' },
    { type: 'finding', severity: 'none', fileName: 'b.js', title: 'FYI' },
  ]);
  assert.deepEqual(report.blockingFindings, [{
    title: 'Drop the unused import.', file: 'a.js', detail: '[trivial] **Drop the unused import.**\n\nIt is dead.', rootCause: 'drop-the-unused-import',
  }]);
  assert.deepEqual(report.notes, ['[none] b.js: FYI']);
});

test('a review that ends without a complete event, or with outcome failed, is unavailable', () => {
  const { run } = makeRepo();
  run('init', '--base', 'main');
  const review = cleanRound(run);
  writeReview(review, [major, { type: 'complete', status: 'review_completed', outcome: 'failed', message: 'backend error' }]);
  assert.equal(run('coderabbit').coderabbit.skipped, 'review failed (exit 0): backend error');
});
