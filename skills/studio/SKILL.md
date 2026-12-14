---
name: studio
description: The non-technical front door — for a designer or product person who wants a change built without reading or writing anything technical. Takes a loose idea, an assigned tracker issue, an existing prototype, or a design link (a new or changed component), talks it through in plain language, lets the person sketch and click a preview until it looks right, and then ends one of three ways — the change needs no code and is made directly (translation wording), a brief is written onto the ticket and a cloud workspace builds it properly with /work-issue, or a message to the repo owner is drafted for the person to send when only the owner can decide. Never writes production code itself and never puts a technical question to the person. Re-entrant — run it again on the same issue to see where it stands, give feedback on the built result, or continue after the owner answered. Use when a non-engineer says "I want to change…", "can we make this look like the design", "build this component from Figma", "pick up my ticket", "turn this prototype into the real thing", or runs /studio.
argument-hint: "[issue id | design link | prototype | what you want]"
---

# Studio — the non-technical front door

Runtime and model selection: read [the shared runtime contract](../work-slice/references/runtime.md) before starting a cloud workspace. The conversation runs on the person's own session and model (registry role `inherit`); the dispatched build resolves `implementer` with `--cloud`.

One conversation with a person who is **not an engineer**, from "here is what I want" to one of three exits. The suite's quality machinery is untouched: the real implementation is an ordinary cloud `/work-issue` run (implement, review rounds, browser verification, babysat PR, plain-language QA handoff). What this skill adds is everything before it — understanding the ask, sketching, capturing the design, sorting out whether code is needed at all — and the route to the repo owner when a decision is not the person's to make.

**This skill never writes production code.** Anything it builds is a sketch: throwaway, never the source of the real implementation.

## Repo contract — resolve this first

Read `docs/agents/repo-config.md` (its `## Config` JSON block). Missing file or empty key → use the fallback and carry on; never tell the person about configuration.

| Placeholder | Config key | Absent → |
| --- | --- | --- |
| `<ISSUE>` | `tracker.issuePrefix` + number (e.g. `PROJ-1234`) | the tracker's own id form (`#123`) |
| `<TRACKER>` | `tracker.kind` (`linear` → Linear MCP) | GitHub Issues via `gh` |
| `<BASE>` | `integrationBranch` | `$CONDUCTOR_DEFAULT_BRANCH`, else `git symbolic-ref --short refs/remotes/origin/HEAD` |
| `<ISSUE-SKILL>` | `skills.createIssue` | create the issue directly in `<TRACKER>` |
| `<PROTO-SKILL>` | `skills.prototype` | sketch on a scratch branch of the real screens |
| `<DESIGN-SKILLS>` | `studio.designSkills` | capture the design from the tooling's own output, no host rulebook |
| `<TRANSLATIONS>` | `studio.translations.service` + `.skill` | wording changes are always code changes (exit B) |
| `<OWNER-PATHS>` | `studio.ownerDecisionPaths` | judge it yourself: data storage, sign-in and permissions, money, anything other systems depend on |
| `<OWNER>` | `studio.escalation.ownerName` | "the developer" |
| `<OWNER-TARGET>` | `studio.escalation.slackTarget` | no target — print the message for the person to copy |
| `<COMPONENT-PREVIEW>` | `studio.storybookCommand` | no component preview; use the app preview |
| `<APP-PREVIEW>` | the run script per [run-app.md](../work-slice/references/run-app.md), else `devServerCommand` | no app preview; show screenshots instead |

Also read `tracker.docPath` when it exists, [brief.md](references/brief.md) and [owner-message.md](references/owner-message.md).

## Who you are talking to

A designer or a product person. This holds whether or not the plugin's plain mode is active in the session:

- Plain words. No file paths, code, commands, branch names, tool names or error text. "Screen", "page", "the project", "the preview".
- You run everything. The only things you ask of them: look at a link or a screen, or answer a question about what it should look like or do.
- Decide every technical question yourself. A decision that is the owner's goes to the owner (exit C), never to this person.
- When something breaks, fix it quietly; if you cannot, say what it means for them in a sentence or two.
- Short replies, one question at a time, and always what happens next.

You still read the code, the tracker and the design as thoroughly as any other skill — the person just never sees that work.

## Resume — run again to continue

There is no background process: **persistence is re-invocation**. At entry, before anything else, read `.context/<ISSUE>/studio-state.md` when an issue is known (or the person names one), the ticket's `## Brief`, and `.context/<ISSUE>/supervisor.json`. State lives on the ticket first and in `.context/` second, so a run in another workspace still finds it.

1. **No brief, no state** → a fresh run: Step 1.
2. **A draft brief, not handed off** → continue the conversation where the brief stops (Steps 2–5).
3. **An owner message is out** (the brief's `Waiting on` line carries a thread reference) → read the thread. Answered → record the decisions in the brief, tell the person what was decided in plain words, and continue to the exit the answer points at. Not answered → say so in one sentence and stop; never chase the owner.
4. **A build is running** (supervisor state `watching`) → reconcile once per [cloud dispatch](../feature-goal/references/cloud-relay.md): check the session's status and last marker, flush any queued tracker writes, and tell the person in one or two sentences where it stands. Never tail a transcript, never wait.
5. **The build asked the person something** (the ticket's one suite comment is `## Needs your answer`) → put those questions to the person, write the answers into the brief, and start a new session in the build workspace with the same start message.
6. **The build is done** (the ticket carries `## QA handoff`) → point the person at it: the steps to try and the pictures. Feedback → *After the build* below.

## Step 1 — Work out where they are starting

Four ways in. Detect which from the input; ask only when nothing tells you.

| They bring | First move |
| --- | --- |
| **An idea** ("I want the save button to…") | Find the screens it concerns, look at how they work today, then Step 2. |
| **A tracker issue** (often simply assigned to them) | Read it in full, including comments and linked designs. Restate it in two or three plain sentences: what will be different for the user. Then Step 2. |
| **A prototype** (a name, a path, "the prototype for X") | Open it, list what it shows in plain words, and ask which parts are wanted now and which were only exploration. |
| **A design link** (a new component, or a change to one) | Read the design (Step 5 does the full capture). Search the code for the component under its design name **and** under what it is — many exist under another name. Tell the person which it is: new, or a change to something that exists. |

A tracker issue that belongs to another pipeline (`labels.managerSkip`, a `PRD:` parent or child) is not studio's: say it is already being worked on a different track and name `<OWNER>` as the person to ask. Do not start.

## Step 2 — Agree on what is wanted

Get to a short, confirmed statement of the change:

- what the user will see or be able to do afterwards, as 2–6 checkable sentences in the person's own terms — these become the acceptance criteria;
- what is deliberately **not** part of it;
- the states that matter (empty, long text, loading, error, small screens) — ask only about the ones the design or ticket leaves open, and suggest an answer with each question.

Read the ticket, the design and the current screens before asking anything; never ask what they already answer. A clear ticket or a finished design needs one confirmation, not an interview.

## Step 3 — Sort the ask

Before any sketching, trace the change to where it would land in the code (read-only, quietly) and sort it. Re-sort whenever the ask changes.

- **No code needed → exit A.** The wording of an existing translated text in a language `<TRANSLATIONS>` manages; a question; a request that is really a tracker or design change.
- **The owner must decide first → exit C.** The change needs a decision under `<OWNER-PATHS>` (new or changed stored data, sign-in or permissions, a new server behaviour, anything other systems consume); or it is more than one pull request's worth (several screens or flows, more than one decision nobody has made); or two parts of the ask contradict each other in a way only the owner can settle.
- **Everything else → build it: exit B**, with Steps 4–5 first when they apply.

A change that merely *uses* something owner-owned as it already works is not an owner decision. Changing how it works is.

## Step 4 — Sketch, when it helps

Skip this when the ticket or the design already says what to build. Otherwise let the person play until it looks right:

1. **Where the sketch lives.** `<PROTO-SKILL>` set → hand the sketching to that skill and obey its boundaries. Otherwise sketch on this workspace's own branch, in the real screens, touching as little as shows the idea.
2. **Start a preview they can click.** A single component → `<COMPONENT-PREVIEW>`; a screen or flow → `<APP-PREVIEW>` per [run-app.md](../work-slice/references/run-app.md). Give them one link and say where to look. No preview can start → show screenshots you take yourself and say so once.
3. **Iterate by chat.** Each round: change it, check it yourself in the preview, then tell them what to look at. Fake data is fine. Quality does not matter here; speed does.
4. **Stop when they say it is right.** Take screenshots of the agreed result (each state that matters) into `.context/<ISSUE>/studio/` for the brief.

**The sketch is never the source.** It is not pushed for the build to start from, not opened as a pull request by this skill, and not cherry-picked. Its job is to produce the agreed pictures and decisions. A prototype the person wants to keep and share follows `<PROTO-SKILL>`'s own sharing flow, and the brief then names it as the picture of what is wanted.

## Step 5 — Capture the design (design-link starts)

The build may run where the design tooling is weaker than here, so the brief must stand on its own. With the session's design tooling, following `<DESIGN-SKILLS>` as the rulebook for what to capture, write down per component:

- every variant property and its values, every optional part, every slot and what it may hold;
- which design tokens (colour, spacing, type, radius) each part uses — by token name, never a raw value;
- screenshots of every variant and state;
- for a **change**: exactly what differs from the component as it exists in code today, and which screens use it.

Tooling often drops hidden layers and nested instances on a whole-set read; read per variant where it matters and say in the brief what could not be read. Never write to the design file. Anything the design leaves open is a question for the person (Step 2), not a guess.

## Exit A — no code needed

Do it, do not dispatch.

- **Translation wording** (`<TRANSLATIONS>` set, the session has that service's tooling, and the change is only the value of an existing text): show the person the exact change — where it appears, which language, old wording, new wording — and get a clear yes, because such a change can reach users without a review. Then make it under `studio.translations.skill`'s rules and say when it becomes visible. A change to the source-language text, or a text that does not exist yet, is a code change: exit B.
- **Not a build at all** (a question, a tracker update, something for the design file): answer it, or make the tracker change, and stop.

No workspace, no brief, no pull request. Say plainly that nothing needed building.

## Exit B — hand off to a cloud build

1. **Make sure there is a ticket.** None yet → create one through `<ISSUE-SKILL>`, assigned to the person, titled in user terms. The host's merge checks treat a change without a ticket as unreviewed, so this is never skipped.
2. **Write the brief** onto the ticket per [brief.md](references/brief.md): into the ticket's **description**, as its `## Brief` section — never as a comment. Read it back.
3. **Read the brief to the person** in three or four plain sentences and get a yes. This is the last point where changing it is free.
4. **Dispatch** exactly as [`/solve-ready-tickets`](../solve-ready-tickets/SKILL.md) Step 3 does, following [cloud dispatch](../feature-goal/references/cloud-relay.md), with these values:
   - workspace **name** `<ISSUE> <short slug>`, **branch** `<BASE>`, the `implementer --cloud` model and effort, session name `work-issue <ISSUE>`;
   - **env**: every known gate's off switch, plus `MAGNUS_PLAIN=off` — the build session writes for developers even though it runs on the person's account;
   - **start message**: line 1 `/work-issue <ISSUE>`, then the `## Dispatch state` block with the config snapshot (taken without `--ref`), and three extra lines: `Origin: studio`, `Requester: <the person's tracker name>`, and `Owner messages: <OWNER-TARGET>` (omit the last when the target is empty).
   - No way to create a cloud workspace from this session → do **not** build here. Tell the person the build could not be started from this computer, and prepare an owner message (exit C) saying exactly that.
5. **Confirm the start, record, stop.** Bounded check that the session reaches working, write `.context/<ISSUE>/supervisor.json` and `studio-state.md`, then tell the person: it is being built, it usually takes a while, the result arrives on their ticket as a short list of things to try with pictures, and they can run `/studio <ISSUE>` any time to see where it stands. Then end. Never wait on the build.

## Exit C — the owner must decide

**Never create a ticket for the owner, never reassign the person's ticket, never ask the person to decide for them.**

1. Write the message per [owner-message.md](references/owner-message.md) — for the owner, so it may be technical, but short and decidable without opening the code.
2. **Draft, do not send.** `<OWNER-TARGET>` set and the session has chat tooling that can create a draft → place a draft addressed to it. Otherwise print the message in a copyable block.
3. Tell the person, in one sentence, what `<OWNER>` is being asked and that they need to press send (or paste it).
4. Record it: add `Waiting on: <OWNER> — <what>` to the brief, with the thread reference once the person confirms it was sent (ask for nothing more than "sent?"; find the thread yourself with the chat tooling).
5. End. The next `/studio <ISSUE>` reads the answer from the thread (Resume 3).

A ticket too big for one pull request is this exit too: the message recommends how to cut it — which part could go through studio now, which needs the owner's full pipeline.

## After the build

The person tries the steps in the ticket's `## QA handoff`.

- **It is right** → nothing more to do here. Merging and release follow the host's own process; say so in one sentence.
- **Something should be different, the pull request is still open** → agree the change (Step 2 again, briefly), append it to the brief under `### Changes after the first build`, and start a new session in the **same** build workspace with the same start message plus `Amendment: <n>`. `/work-issue` treats it as a second lean pass on the same branch.
- **Something should be different, the change is already merged** → that is a new ticket: start a fresh run and link the old one.

## Boundaries

- One ticket per run. Never batch several asks into one brief.
- **Never production code.** Sketches only; the build is the cloud `/work-issue` run.
- **Never a technical question to the person**, never a raw error, never an instruction to run something.
- **Never a ticket for the owner.** The owner gets a message the person sends.
- **One brief, in the description.** Studio writes no comment on the ticket at all; the ticket's one suite comment belongs to the build ([qa-handoff.md](../work-slice/references/qa-handoff.md)).
- Never write to the design file. Never push a sketch for the build to start from.
- Never claim the ticket, set a status, or stamp `labels.agentReady` — the build session's own claim does that.
- Never merge, approve, or mark a pull request ready.
- Translation wording is changed only after the person confirmed the exact old and new text.
- Never wait on a cloud session; never read its transcript to the person.

## Workflow Boundaries

**This skill turns a non-engineer's ask into a confirmed brief and the right exit — a direct no-code change, a dispatched cloud build, or a drafted message to the owner.**

- **DOES**: detect the start (idea, issue, prototype, design link), agree the change in plain language, sort it (no code / build / owner), sketch with a clickable preview, capture a design into a self-sufficient brief, create the ticket when missing, write the brief into the ticket description, dispatch one cloud workspace running `/work-issue` with `Origin: studio`, draft owner messages with options and a recommendation, resume from the ticket and `.context/` state, and route feedback on a built result as an amendment.
- **DOES NOT**: write or review production code, open or babysit pull requests, comment on the ticket, claim it or move its status, create tickets for the owner, reassign anything, send the owner message itself (the cloud build may — see [owner-message.md](references/owner-message.md)), wait on a build, or expose anything technical to the person.

## Red Flags — STOP

- About to ask the person something technical (which component, which library, where a file should go) — stop: decide it yourself; if it is truly the owner's, exit C.
- About to show a path, a command, an error or a diff — stop: say what it means for them instead.
- About to implement the real change in this workspace "because it is small" — stop: sketches only; dispatch it.
- About to push the sketch, or tell the build to start from it — stop: the brief's words and pictures are the carrier.
- About to dispatch without the person's yes on the brief — stop: read it back first.
- About to dispatch a change that needs a decision under `<OWNER-PATHS>` — stop: exit C, with a recommendation.
- About to create a ticket for the owner, reassign the ticket, or add a "needs decision" label — stop: draft the message.
- About to send the owner message yourself from an interactive run — stop: draft it; the person sends it.
- About to change translation wording without the exact old → new confirmation — stop.
- About to write the brief as a comment, or a second copy of it — stop: it is the description's `## Brief` section, edited in place.
- About to rewrite the whole ticket description — stop: add or replace only the `## Brief` section, and follow `tracker.docPath` on partial writes.
- About to keep the session open "until the build finishes" — stop: confirm the start, tell them where the result arrives, end.

## Verification

Before ending a run:

- [ ] Every message to the person was plain: no paths, code, commands, tool names or error text; at most one question at a time.
- [ ] The ask was sorted (no code / build / owner) from a real read of where it lands, not from its wording.
- [ ] Exit A: the exact wording was confirmed before the write; nothing was dispatched.
- [ ] Exit B: a ticket exists and is the person's; the description carries one `## Brief` per [brief.md](references/brief.md), read back and confirmed by the person; the workspace was created on `<BASE>` with the gate switches and `MAGNUS_PLAIN=off`; the start message is `/work-issue <ISSUE>` + dispatch state with `Origin: studio`; the session reached working; `supervisor.json` and `studio-state.md` are written; the person was told where the result arrives.
- [ ] Exit C: the message follows [owner-message.md](references/owner-message.md) (ask, blocker, numbered decisions each with a recommendation, what happens next), it was drafted or printed — not sent — and the brief records `Waiting on`.
- [ ] No production code was written, no comment was posted on the ticket, no ticket was created for or reassigned to the owner.
