// The CodeRabbit CLI pass — the pre-PR review/fix rounds that run after the
// roster rounds converge. `coderabbit review --agent` reviews the committed
// branch; its findings go through the ordinary validator and fixer, then the
// CLI reviews again, up to `coderabbit.maxRounds` reviews. The pass is
// best-effort like the PR bots in babysit-stack: a missing, unauthenticated,
// rate-limited or failing CLI is skipped and disclosed, never a blocker.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const CODERABBIT_SOURCE = 'coderabbit';
// `info` / `none` findings are never fix candidates; they ride along as notes.
const NOTE_SEVERITIES = ['info', 'none'];
const OID_RE = /^[0-9a-f]{40}([0-9a-f]{24})?$/;

export function resolveCodeRabbit(cfg, { disabled, reviewOnly, inspect }) {
  const conf = cfg.coderabbit || {};
  const off = (reason) => ({ enabled: false, reason });
  if (disabled) return off('disabled by --no-coderabbit');
  if (conf.enabled === false) return off('coderabbit.enabled is false');
  if (reviewOnly) return off('review-only run: no fix rounds');
  if (inspect) return off('--inspect run: the CLI reviews the committed branch');
  const maxRounds = conf.maxRounds ?? 5;
  if (!Number.isInteger(maxRounds) || maxRounds < 1 || maxRounds > 5)
    throw new Error('coderabbit.maxRounds must be an integer 1..5');
  return { enabled: true, maxRounds, deep: conf.deep !== false, useCredits: conf.useCredits === true,
    rounds: [], runs: [], advisory: [], pending: null, skipped: null, reviewedTree: null, cleanTree: null,
    unreviewedFix: false, gateFixRoom: false, extraRounds: 0 };
}

// The exact review command. Output, status and stderr land in the round
// directory (under the gitignored .context), so the evidence stays with the run.
export function prepareInvocation({ dir, mergeBase, deep, useCredits, conventionsFile }) {
  if (!OID_RE.test(mergeBase || '')) throw new Error(`merge base is not a full object id: ${mergeBase}`);
  const resultFile = join(dir, 'coderabbit.ndjson');
  const statusFile = join(dir, 'coderabbit.status');
  const errorFile = join(dir, 'coderabbit.stderr');
  const q = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;
  // `-c` takes a file list, so it goes last.
  const argv = ['review', '--agent', '--committed', '--base-commit', mergeBase,
    ...(deep ? ['--deep'] : []), ...(useCredits ? ['--use-credits'] : []),
    ...(conventionsFile ? ['-c', conventionsFile] : [])];
  const command = `CR_STATUS=0; coderabbit ${argv.map(q).join(' ')} < /dev/null > ${q(resultFile)} 2> ${q(errorFile)} || CR_STATUS=$?; printf '%s\\n' "$CR_STATUS" > ${q(statusFile)}`;
  return { resultFile, statusFile, errorFile, argv, command };
}

// `--agent` writes one JSON object per line: `finding` events, a final
// `complete`, and `error` on failure. Other events (status, heartbeat,
// review_context) and non-JSON lines are ignored.
export function parseAgentOutput(text) {
  const findings = [];
  const errors = [];
  let complete = null;
  for (const line of String(text || '').split('\n')) {
    let event;
    try { event = JSON.parse(line); } catch { continue; }
    if (!event || typeof event !== 'object') continue;
    if (event.type === 'finding') findings.push(event);
    else if (event.type === 'complete') complete = event;
    else if (event.type === 'error') errors.push(event);
  }
  return { findings, errors, complete };
}

function unavailableReason(status, detail) {
  const text = detail.replace(/\s+/g, ' ').trim().slice(0, 300);
  if (status === '127') return 'CLI not installed';
  if (/rate.?limit|usage (cap|limit)|quota|awaiting_confirmation/i.test(text)) return `rate limit or usage cap: ${text}`;
  if (/\bauth(entication|orized)?\b|unauthori[sz]ed|sign.?in|log.?in|credential|api.?key/i.test(text)) return `not authenticated: ${text}`;
  return `review failed (exit ${status})${text ? `: ${text}` : ''}`;
}

// Read one finished review. `missing`: the command has not written its status
// yet. `error`: the CLI could not deliver a complete review (the reason is
// disclosed and the pass is skipped). Otherwise the findings of a completed
// review, plus any warning the CLI attached to it.
export function readRun({ resultFile, statusFile, errorFile }) {
  const read = (f) => { try { return readFileSync(f, 'utf8'); } catch { return null; } };
  const status = read(statusFile)?.trim();
  if (status === undefined) return { missing: true };
  const { findings, errors, complete } = parseAgentOutput(read(resultFile));
  const errorText = errors.map((e) => [e.errorType, e.message].filter(Boolean).join(': ') || JSON.stringify(e)).join('; ');
  if (status !== '0' || errors.length || !complete || complete.outcome === 'failed') {
    const detail = errorText || complete?.message || (read(errorFile) || '').slice(-600) || (read(resultFile) || '').slice(-600);
    return { error: unavailableReason(status, detail || (complete ? '' : 'no complete event')) };
  }
  const warning = complete.outcome === 'completed_with_warnings'
    ? `${complete.message || 'completed with warnings'}${complete.unreviewedFileCount ? ` (${complete.unreviewedFileCount} file(s) not reviewed)` : ''}`
    : '';
  return { findings, warning };
}

function slug(text) {
  return String(text).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80) || 'finding';
}

// CLI findings → the engine's findings report. Everything above `info` is a
// candidate for the validator, which decides what the fixer gets (babysit
// fixes CodeRabbit's PR threads at every severity, so this pass does too).
export function toFindingsReport(findings) {
  const blockingFindings = [];
  const notes = [];
  for (const f of findings) {
    const severity = String(f.severity || 'none');
    const comment = String(f.comment || '').trim();
    const title = String(f.title || comment.split('\n')[0] || 'CodeRabbit finding').replace(/\*\*/g, '').trim().slice(0, 200);
    const file = typeof f.fileName === 'string' ? f.fileName : '';
    const line = Number.isInteger(f.startLine) ? f.startLine : undefined;
    if (NOTE_SEVERITIES.includes(severity)) {
      notes.push(`[${severity}] ${file}${line ? `:${line}` : ''}: ${title}`);
      continue;
    }
    const suggestedFix = String(f.codegenInstructions || (Array.isArray(f.suggestions) ? f.suggestions.join('\n') : '') || '').trim();
    blockingFindings.push({
      title,
      ...(file ? { file } : {}),
      ...(line ? { line } : {}),
      detail: `[${severity}] ${comment || title}`.slice(0, 4000),
      ...(suggestedFix ? { suggestedFix: suggestedFix.slice(0, 4000) } : {}),
      rootCause: slug(title),
    });
  }
  return { reviewer: CODERABBIT_SOURCE, blockingFindings, notes };
}

// One line for the PR body's `## Verification`. null while a review is still
// owed or running.
export function coderabbitLine(cr, ledger, phase) {
  if (!cr) return 'CodeRabbit CLI: not run (the run started before the pass existed)';
  if (!cr.enabled) return `CodeRabbit CLI: not run (${cr.reason})`;
  const n = cr.rounds.length;
  if (cr.skipped && !n) return `CodeRabbit CLI: unavailable (${cr.skipped.reason})`;
  if (phase !== 'done') return null;
  if (!n) return 'CodeRabbit CLI: not run (the review loop stopped before it)';
  const mine = ledger.entries.filter((e) => e.source === CODERABBIT_SOURCE && e.severity === 'blocking' && e.status !== 'dropped');
  const fixed = mine.filter((e) => e.status === 'addressed').length;
  const open = mine.filter((e) => e.status === 'open').length;
  const end = cr.skipped
    ? `unavailable after round ${n} (${cr.skipped.reason})`
    : cr.cleanTree
      ? `clean on tree ${cr.cleanTree}`
      : n >= cr.maxRounds
        ? `round cap (${cr.maxRounds}) reached with ${open} open`
        : cr.unreviewedFix
          ? 'stopped before it re-reviewed the last fix'
          : `stopped with ${open} open`;
  return `CodeRabbit CLI: ${n} round(s); accepted findings ${mine.length} (fixed ${fixed}); ${end}`;
}
