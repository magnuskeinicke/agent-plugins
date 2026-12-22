# Cloud dispatch

The caller's job is to hand work over, prove it started, and **end the run**.
Relay workers handle one PR each and start their own successor, so the relay
propels itself with nothing alive outside the pipeline workspace. A caller that
sits and polls a cloud worker is pure waste — and in a local worktree it defeats
the point of cloud dispatch, which is that the user's machine can be closed.
Recovery and queued tracker publication happen at the **next invocation**, not
in a watch loop.

## Start directly: there is no bootstrap session

The cloud image ships this plugin, and a new workspace's first session loads it
like any other session. So the first session **is** the work session: one
workspace creation whose first message is the workflow invocation. Nothing
replies `BOOTSTRAP OK` and nothing waits for it. What a separate bootstrap
session used to prepare, the worker does itself as its first act (the entry
check below), from one message that carries everything it needs.

## Prepare a reproducible handoff

Before creating work, read the routing labels on all selected tickets and
resolve every destination with the shared runtime contract's `model --cloud`.
Pass explicit model and effort on **every** session, including the first,
replacement workers and the final babysit session. A slice uses `implementer`;
the stack babysit session uses `babysitter`. Labels choose the runtime, the
registry chooses its model. Verify these IDs against `conductor model --json`.

For every final babysit session, including recovery, use this handoff in the
message file (substitute the actual IDs):

```text
/feature-goal <ISSUE>
You are the final stack babysitter in pipeline workspace <workspace-id>.
Resume stage detection from the checkpoint. At BABYSIT, run /babysit-stack <PRD-ISSUE> in this session, then complete QA-HANDOFF.
If the recorded Relay session is this session, its working status is your own. Continue the work; do not report yourself as an external worker and stop.
```

For a feature pipeline, first commit the planning documents, bring their branch
up to date with `<BASE>` and push it (SKILL.md, "Persist planning docs"). Record
the docs branch and its full commit OID, then pin its config. With no docs
branch (the planning branch carries nothing beyond `<BASE>`), use the OID of
`origin/<BASE>`:

```bash
node "$engine" snapshot --ref <docs-or-base-commit-oid> \
  --output .context/<ISSUE>/planning/repo-config.md
```

The snapshot pins the **resolved commit rule** as its `commit` key
(`commit.format` / `commit.pattern` — derived from `pr.titleRule` / `pr.scopes`
when the host sets neither). Every relay session and the final babysit session
read commit subjects from it (`commit-rule` / `commit-check --config <snapshot>`),
never from a moving branch; the entry check below verifies the written
snapshot still carries that key.

The snapshot also pins `integrationBranch` to the resolved `<BASE>` (config
key, else the local Conductor repo's `$CONDUCTOR_DEFAULT_BRANCH`, else
`origin/HEAD`) — a cloud sandbox has no `$CONDUCTOR_DEFAULT_BRANCH`, so its
sessions must read the base from the snapshot. The command prints it as `base`.
**Every** workspace creation passes a **start branch** as `branch` (MCP
`create_workspace`, CLI `conductor workspace create --branch`): omitted,
Conductor cuts the workspace from the remote's default branch and ignores the
project's cloud base-branch setting. The start branch is:

- the **docs branch**, for a feature pipeline that has one, so the ADRs and
  `CONTEXT.md` changes made while planning are in the workspace;
- otherwise that `base`: a feature pipeline without a docs branch, and every
  standalone ticket.

The docs branch is only where the work starts. `integrationBranch` stays the
real base, and PRs target it. A `null` base is a blocker — set
`integrationBranch` rather than let Conductor pick.

For standalone ticket dispatch, snapshot the caller's resolved config without
`--ref`. An explicit ref or config that cannot be read is a blocker, never a
reason to use defaults. Pass the snapshot with `--config` to engine initialization and model
resolution on every branch. The engine persists the
resolved config in its ledger.

Create the workspace with **one** call (MCP `create_workspace`, CLI
`conductor workspace create`):

- `branch` = the start branch, as above.
- explicit agent, `model` and `effort` from the resolved profile.
- `env` = the off switch of every known interactive gate (entry check, step 5),
  so the first session starts with it already set.
- the first message = the start message below, and a session name that says
  what the session works on (never "bootstrap").

For a session added to an **existing** pipeline workspace (a relay successor, a
replacement, the final babysit session), nothing changes: its message is the
workflow invocation, and it reads the checkpoint the first worker wrote.

### The start message

Line 1 is the workflow invocation and nothing else: `/feature-goal <ISSUE>`,
`/work-issue <ISSUE>` or `/wayfinder <map> <ticket>`. Below it comes one
`## Dispatch state` block. It is machine state, not a second implementation
brief:

- the feature/PRD or ticket IDs and URLs, the claim owner, the generated ticket
  inventory and the PR → issue mapping;
- the base branch, and for a feature pipeline the docs branch with its full
  commit OID, or `Docs branch: none`;
- the config: either the exact `snapshot --ref <oid>` command for the worker to
  run, or, when the dispatcher changed the config (the fan-out's dispatch
  config), the complete snapshot in a fenced block for the worker to write
  verbatim;
- the selected runtimes and resolved profiles;
- the dispatcher's installed plugin version, as the minimum the worker may run;
- venue limits the caller already knows (for example: the app cannot run in
  this workspace);
- for a ticket a non-engineer started through `/studio`: `Origin: studio`,
  `Requester: <name>`, `Owner messages: <target>` and, for a follow-up pass,
  `Amendment: <n>`. Such a build is never a new workspace: `/studio` clears
  its own cloud workspace, fast-forwards it to the base and adds the build as
  a session there. No `MAGNUS_PLAIN` is set, so plain mode stays on for what
  the build says in that shared workspace;
- as its last line: `If the command on line 1 was not recognised as a skill of
  this plugin, do nothing else: reply PLUGIN MISSING and stop.`

Local `.context/` does not travel to a cloud workspace; this message is the
only carrier. Transfer it with `--message-file` (MCP: its structured message
argument).

### Entry check: the worker's first act

A session whose first message carries a `## Dispatch state` block, in a
workspace that has no `.context/<ISSUE>/pipeline-state.md` yet, runs this check
before stage detection, the claim or any tracker write. It is a minute of work
inside the work session, never a session of its own. A session that finds the
checkpoint skips the check and reads the checkpoint.

1. **Start point.** `git fetch -q origin <base>`. With a docs branch in the
   dispatch state, `git rev-parse HEAD` must print the supplied docs OID.
   Without one, `git rev-list --left-right --count origin/<base>...HEAD` must
   print `0	0`. Anything else means the workspace was created from the wrong
   branch: blocked. Never repair it with a reset. A base that has moved on
   since the docs were pushed is fine: the first stack branch is rebased onto it
   when it is cut (`pr-session.md` §2).
2. **Config and checkpoint.** Write the snapshot (run the given command, or
   write the inline copy verbatim) to
   `.context/<ISSUE>/planning/repo-config.md`. It must contain a `commit` key
   and the expected base; one without the key is stale (pre-0.12), so
   re-snapshot before any work. Then write `.context/<ISSUE>/pipeline-state.md` from the dispatch state,
   adding the workspace ID and deep link, the config path and the tracker mode.
3. **Plugin version.** Read the running version from the loaded skill's own
   path. Older than the dispatcher's: run `claude plugin marketplace update
   magnus-skills` and `claude plugin update magnus@magnus-skills` (when the
   marketplace is a local directory, `git -C <that dir> pull --ff-only` first),
   start **one** fresh session in this workspace with the same start message,
   emit the `handoff` marker and end: skills load only at session start. A
   successor that is still older is blocked.
4. **Other runtimes and tools**, only those the selected work uses. Codex:
   `codex plugin marketplace add
   https://github.com/magnuskeinicke/agent-plugins.git` (already added is
   fine), `codex plugin add magnus@magnus-skills`, then check its plugin list
   shows the same version. A feature stack: install `github/gh-stack` when
   `gh extension list` lacks it. An in-app connector is not automatically
   available to a CLI child or another runtime; never launch a runtime whose
   plugin is missing.
5. **Other plugins' interactive gates.** Some plugins in the sandbox ship hooks
   that block a command until a review or a human answer happens, and an
   unattended run would turn that into questions. For each known gate whose
   plugin `claude plugin list` shows: check its off switch is set in this
   session's environment (the workspace was created with it), and merge the
   same switch into the `env` block of `.claude/settings.local.json`, so later
   sessions in this workspace start with it. Never put it in the shared
   `.claude/settings.json`, and write only when
   `git check-ignore -q .claude/settings.local.json` succeeds. A switch that is
   not set in this session: use the gate's documented per-command skip on this
   session's own commands. Known gates: `dev@melatech` → `"MT_GATES": "off"`
   (per command: `MT_REVIEW_SKIP=1`, `COMMENT_REVIEW_SKIP=1`).
6. **Tracker.** Reading the ticket is the read check; a missing read is a
   blocker. The worker's own claim is the write check. A denied write switches
   the checkpoint to `Tracker writes: planning`: queue the claim and every
   later write as below and carry on; the workspace (its name, or the dispatch
   marker) is what reserves the work until a caller flushes the queue.

GitHub, browser and gate access are not probed up front. The step that needs a
capability finds out, and a missing one ends the run `blocked` with the
concrete capability named.

### Plugin missing: the install fallback

On an image without the plugin, line 1 is not a skill, and the session replies
`PLUGIN MISSING` and goes idle. Then, once per workspace: send that idle
session the install message (for Claude `claude plugin marketplace add
magnuskeinicke/agent-plugins`, then `claude plugin install
magnus@magnus-skills`, verified with `claude plugin list`; for Codex the
commands in step 4; reply `INSTALL OK` or `INSTALL FAILED: <reason>`), and after
`INSTALL OK` start a fresh session with the same start message. A failed
install, or a second `PLUGIN MISSING`, is a blocker with the workspace deep
link. Never paste the workflow's instructions into a session as a substitute.

## Confirm the start, then stop

Confirming the start is the caller's last act: after creating the workspace (or
the work session in an existing one), check its status at 60-second intervals until it reports working, bounded at
three minutes. A session that never leaves a pre-run status inside that bound is
a blocker (deep link + last observed status), never a reason to keep polling.
A first session that goes idle inside the bound has either answered
`PLUGIN MISSING` (run the install fallback above, once) or handed off to a
successor after a plugin update (adopt the session its `handoff` marker names):
read its last message once to tell which.

Once it is working, record the state below, report the workspace and session
deep links, end with the resume line, and **stop** — do not read its transcript,
do not wait for its PR, do not schedule a local follow-up.

Persist `.context/<ISSUE>/supervisor.json` in the caller's workspace as the
**carrier between invocations**, not as a watch-loop cursor:

```json
{"state":"watching","workspaceId":"<id>","sessionId":"<id>",
 "runtime":"codex","model":"gpt-6.2-sol","effort":"high",
 "messageFile":"<absolute local file containing the resume command>",
 "restarts":0,"maxSessionMs":21600000}
```

Populate the model fields from resolution, not from this example. `watching` is
the engine's literal for "relay running, reconcile at the next invocation" — it
never means a process is watching. The message file contains the same workflow
invocation, so a replacement resumes durable stages in the existing workspace.

## Reconcile at re-entry

Every later invocation of the workflow from outside the pipeline workspace runs
**one** reconcile step against that state, acts on its outcome, and ends:

```bash
node "<plugin-root>/engine/supervise.mjs" .context/<ISSUE>/supervisor.json --once
```

The command takes exactly one step and exits — there is no watch mode to reach
for, and `--once` is only kept for compatibility. Never wrap it in a loop, a
`sleep`, or a background process. It locks the state file against a concurrent
reconcile. After an interrupted step, inspect the PID in `<state>.lock/pid`;
remove that lock only after proving the recorded process is gone. For an
MCP-only caller, take the same single step using session status, one paged
transcript read and at most one session creation; persist before mutating.

- Working → nothing to do: report the deep link and stop. A session exceeding
  six hours (configurable in the state) is a blocker; inspect it before starting
  another writer.
- Idle with a handoff marker → the relay already created its successor: adopt
  that session id (with its runtime/model/effort), reset the crash allowance,
  and stop.
- Idle without a marker → restart once in the **same** workspace, confirm the
  replacement reaches working, and stop. Persist the intended session/message
  UUIDs before creation; after an uncertain response, look up that session ID
  before retrying. Never create two replacement writers.
- A second silent death → blocked with the transcript and workspace link.
- Explicit `blocked` → report that blocker. `tracker-pending` → flush and verify
  completion below, then finish. `complete` → verify the live PR/ticket state
  before claiming DONE; a terminal marker alone is not verification evidence.

Between invocations the relay is unattended by design. A stalled worker costs
one re-invocation, which the user (or a schedule) triggers — that is the price
of running nothing locally, and it is the intended trade.

For ticket fan-out, keep one state per workspace and reconcile each once per
invocation. Existing working workspaces are adopted, never duplicated. Read
these states before selecting any new work.

## Relay result protocol

At every worker exit, put one single-line marker in the **terminal session
report**, never in a PR or tracker comment. Obtain this session's actual ID from
Conductor. A handoff is emitted only after the successor was created and its
identity recorded in the pipeline checkpoint:

```text
<!-- magnus:relay {"sessionId":"<current>","state":"handoff","nextSessionId":"<next>","runtime":"claude","model":"opus-5-6-1m","effort":"high"} -->
<!-- magnus:relay {"sessionId":"<current>","state":"complete"} -->
<!-- magnus:relay {"sessionId":"<current>","state":"blocked","reason":"<concrete blocker>"} -->
<!-- magnus:relay {"sessionId":"<current>","state":"tracker-pending","reason":"QA handoff awaits caller publication"} -->
```

Choose one, using actual resolved values. Record intended successor UUIDs before
creation and recover uncertain creation by ID. The PR worker ends after passing
the baton; no caller is listening, so the marker is the only record a later
invocation can read. An existing open PR is checked out on its owning branch
before resuming review, babysit or evidence capture.

## Tracker writes from the sandbox

Record `Tracker writes: sandbox | planning` in the shared checkpoint. In planning
mode, queue each denied operation under
`.context/<ISSUE>/tracker-writes-pending/<NN>-<kind>-<target>.json` with a stable
operation ID, kind, target, exact body/value and existing comment ID when known.
Kinds: comment upsert, label add/remove, assignee/ownership update, status update
(including GitHub project/label status and internal issue closure). Use local queued markers
for relay progress. Never discard a denied write or retry a known 403 repeatedly.

Include the exact queued payloads in each terminal session report so the caller
can retrieve them with **read-only** paged transcript queries. `conductor session
message` reads; it cannot ask a worker to print a file. If a payload is missing,
send a maintenance request with `conductor message create` to an idle worker,
then read its response; never start a competing implementation session.

Flushing is part of a reconcile step, never a reason to stay alive: an
invocation that finds queued writes applies them in order, upserting comments by
ID/heading and applying only the named field/state change, then ends. Read back
each effect before recording its operation ID as applied in local supervisor
state. Repeating a flush must not duplicate a comment or replay an older status
over a later acknowledged one. An unexpected permission change switches to
planning mode only if the caller can write; otherwise report the blocker with
the queue intact.

A worker that reports `tracker-pending` leaves the queue durable in the
workspace. Before flushing final transitions, verify current-head PR verdicts,
media and every PR's parent/generated-issue mapping. If stale, resume the owning
stage instead of applying a completion status. Flush the QA handoff, then all
owned generated descendants to Done (PRD last), then the human parent to Dev
technical review, using the resolved mapping in `issue-lifecycle.md`. Read back
the handoff and every affected status before marking supervisor state `complete`;
an old `complete` marker also requires this audit. Queued writes are never lost by stopping — they
wait in the queue for the invocation that can apply them.
