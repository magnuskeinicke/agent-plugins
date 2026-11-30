---
name: init-repo
description: >
  Scaffold the host-repo half of the magnus plugin contract into a repository
  that does not have it yet — docs/agents/repo-config.md (the one required
  file), plus the optional issue-tracker / triage-label prose docs, CONTEXT.md
  and docs/adr/. Discovers the repo's real values (integration branch, gate
  commands, source roots, tracker, PR title rule, layering exemplars) instead of
  asking, confirms them, and writes them. Use when I say "init this repo for the
  suite", "set up the agent contract here", "scaffold repo-config", "make the
  magnus skills work in this repo", or run `/init-repo` — and whenever a suite
  skill reports that docs/agents/repo-config.md is missing.
argument-hint: "[dry-run|apply]"
---

# Init Repo

Runtime and model selection: read [the shared runtime contract](../work-slice/references/runtime.md) before launching workers or sessions. Use the registry role for `init-repo`; supporting skills inherit the caller’s resolved role.

Every skill in this plugin reads one host file: **`docs/agents/repo-config.md`**.
This skill creates it — filled in with *this* repo's actual values, not a
template full of TODOs. Read `CONTRACT.md` at the plugin root for the full key
reference; this skill is its scaffolder.

**Mode:** `dry-run` prints the file it would write and stops. `apply` writes it.
Default is **`apply` for a repo that has no `docs/agents/repo-config.md`**
(there is nothing to lose) and **`dry-run` when the file already exists** — an
existing config is hand-curated; never overwrite it silently.

## Step 1 — Is there already a contract?

- `docs/agents/repo-config.md` exists → this is a **gap-fill** run, not a
  scaffold. Parse its `## Config` block, list which keys are missing or empty
  against `CONTRACT.md`, and offer to fill only those. Never rewrite a key that
  already has a value.
- It doesn't exist → full scaffold, below.

## Step 2 — Discover the values (never ask what you can read)

Work through the keys in `CONTRACT.md` order. Each one: find the evidence, then
record the value **plus the evidence** so Step 4 can show its work. A key you
genuinely cannot determine stays empty — an empty key degrades to a documented
generic default, which is always better than a wrong guess.

| Key | Where to look |
| --- | --- |
| `integrationBranch` | `git symbolic-ref --short refs/remotes/origin/HEAD`; cross-check what open PRs target (`gh pr list --json baseRefName`) — the common base wins over the repo default when they differ |
| `sourceDirs` | top-level dirs holding source (`src/`, `libs/`, `apps/`, `packages/`), from the tree + any workspace globs in the package manifest |
| `conventionsFile` | `CLAUDE.md`, `AGENTS.md`, `CONTRIBUTING.md`, `.cursorrules` — first one present |
| `gates.*` | the conventions file's "before you push" section first; then package-manifest scripts, the pre-push hook config, and the CI workflow. Prefer the command a human is told to run over one you infer |
| `gates.traps` | search the conventions file and any agent docs for warnings about those commands (flags that must be set, pipes that mask exit codes, caches that lie). Empty is fine |
| `tracker.*` | is there a Linear/Jira MCP connected, or does the repo use GitHub Issues? Recent PR titles and branch names reveal the `issuePrefix`. Resolve team + id from the tracker itself |
| `tracker.statuses.*` | discover the team's/project's actual names: `inProgress` means Dev in progress, `inReview` means Dev technical review for the human parent, `done` means Done for AI-generated internal tickets. `qa` means QA and `readyForRelease` means Ready to be released (the targets of `/qa-or-release`); leave either empty when the team has no such status. For GitHub document the Projects status field or existing label workflow in `tracker.docPath`; open/closed alone cannot express technical review. Do not create states or silently substitute a generic active state for review |
| `labels.*` | list the tracker's labels and match them to the roles in `CONTRACT.md` (agent-ready, needs-human, slice pointer, triage opt-out, type/risk prefixes). **Do not create labels here** — record only what exists; the owning skill creates what it needs |
| `pr.titleRule` / `pr.scopes` | the CI title-check regex, or the shape of the last ~20 merged PR titles |
| `commit.pattern` / `commit.format` | in order, first hit wins: (1) the branch rulesets' `commit_message_pattern` — `gh api repos/{owner}/{repo}/rulesets` → for each id `gh api repos/{owner}/{repo}/rulesets/<id>` → `rules[] \| select(.type == "commit_message_pattern").parameters` (`operator` `starts_with` → `^<escaped pattern>`, `regex` → the pattern verbatim; `negate: true` cannot be expressed — report it instead); (2) a commitlint config (`commitlint.config.*`, `.commitlintrc*`, `commitlint` in the package manifest) or a lefthook / husky `commit-msg` hook — read the rule it enforces; (3) the shape of the last ~20 subjects on `integrationBranch` (`git log origin/<integrationBranch> -20 --no-merges --format=%s`). `commit.format` is the human template of that shape (e.g. `<type>[(<scope>)]: SER-XX <subject>` — the `pr.titleRule` shape when they agree); `commit.pattern` is set only from (1) or (2), never guessed from history. Nothing found → leave both empty (the engine derives them from `pr.titleRule` / `pr.scopes`) |
| `commit` — why it matters | read `squash_merge_commit_title` (`gh api repos/{owner}/{repo} --jq .squash_merge_commit_title`). When it is `COMMIT_OR_PR_TITLE` and a commit pattern exists, a single-commit PR squash-merges under its **commit subject**, not its title — add one `## Keys` line saying so, so nobody "simplifies" the commit key away |
| `pr.stackTool` | `gh extension list`; a `.git/av` or similar tool dir; else empty |
| `pr.botReviewer` / `pr.commentReviewer` | which review-request bot (e.g. Copilot) has reviewed recent PRs; which comment-summoned bot (e.g. CodeRabbit — `login` `coderabbitai[bot]`, `command` `@coderabbitai review`) has posted reviews. These bots run on GitHub; the pre-PR CodeRabbit CLI pass is on by default and needs no entry (`coderabbit.enabled: false` only when the repo must not be sent to CodeRabbit) |
| `pr.mediaBranch` | an existing orphan branch holding `pr/<n>/` media (`git ls-remote --heads origin \| grep -i media`); none → keep the default `pr-media` — the suite creates it on first publish |
| `skills.*` | `ls .claude/skills/`, `.agents/skills/`, and `.codex/skills/` — map each role to a skill that actually exists; leave empty otherwise |
| `devServerCommand` / `e2eDir` / `browserGuidePath` | the dev script in the package manifest (when `.conductor/settings.toml` has `[scripts.run.*]` entries, those start the app inside Conductor and `devServerCommand` is only the outside-Conductor fallback; never an e2e target); a Playwright/Cypress project dir; any existing browser-testing guide |
| `areaPaths` | the repo's real layout — replace the generic patterns wholesale rather than appending to them |
| `reviewers` | an **additive focus overlay**, not a lane list — the plugin's vendored roster is the lane source. For each area, name the repo skills that own it (`skills.*` and anything else under `.claude/skills/`) and write a focus line in the repo's own vocabulary; the engine appends it to the prompts of the roster reviewers covering that area. Leave an area empty to keep the generic lens |
| `goldenPaths` | leave **empty** on a first run and say so — pinning an exemplar is a deliberate choice `/magnus:to-issues` makes and writes back. Guessing here is worse than leaving it blank |
| `libMap` | one line per lib/package: its import name and one-sentence purpose. On a large repo, do the top level first and note that it is partial |

Delegate the breadth (lib map, area paths, exemplars) to a read-only Explore
subagent if that is cheaper than reading the tree yourself.

## Step 3 — Confirm the load-bearing few

Do **not** quiz the user key by key. Show only the values where a wrong guess
would be actively harmful, one line each with its evidence, and ask for a single
confirmation:

- `integrationBranch` — everything diffs and stacks against it.
- `gates.all` — the definition of done every implementer must satisfy.
- `tracker.kind` + `tracker.issuePrefix` — decides which tool the suite talks to.
- `labels.agentReady` — if this is wrong, an autonomous loop drains the wrong queue.
- `commit.pattern` — if it is wrong, every suite commit is rejected at merge (or checked against the wrong rule); show its source (ruleset id, hook file, or "derived from `pr.titleRule`").

Everything else is written as discovered and is trivially editable afterwards.

## Step 4 — Write the file

Write `docs/agents/repo-config.md` with:

1. A short intro naming this repo, stating that this file is the host half of
   the plugin contract, and that every key has a generic fallback in the plugin.
2. A `## Keys` section — one line per key, what it means **in this repo**.
3. A `## Config` section with a single fenced ```json block containing the
   values. It must parse: skills read this block and pass it verbatim as
   `repoConfig`.
4. A short "Discovered by /magnus:init-repo on <date> — edit freely" line, and,
   where a key was left empty, one line saying why.

Then run the repo's own formatter over the file if it has one.

## Step 5 — Offer the optional docs

These are optional; the suite degrades gracefully without them. Offer, don't
create unasked:

- **`docs/agents/issue-tracker.md`** (`tracker.docPath`) — the prose rules: how
  to create/update/link issues, the parent↔child convention, body conventions.
- **`docs/agents/triage-labels.md`** (`labels.docPath`) — who owns which label
  and what each one triggers. Worth writing as soon as more than one skill
  writes labels.
- **`docs/agents/README.md`** — an index pointing at the above, noting the suite
  ships as the private `magnus` plugin and that this repo supplies only knowledge.
- **`CONTEXT.md`** and **`docs/adr/`** — created lazily by `/magnus:grill-with-docs`
  when a term or decision actually gets resolved. **Never scaffold them empty.**

## Step 6 — Verify and report

Prove the file works before claiming it does:

1. Parse the `## Config` block as JSON — a parse error means the contract is dead.
2. Check every key name against `CONTRACT.md`; a typo'd key is silently ignored
   at runtime, which is the worst failure mode here.
3. Confirm each referenced path exists (`conventionsFile`, `e2eDir`,
   `browserGuidePath`, every `goldenPaths` entry, every `libMap` key).
4. Run `node "<plugin-root>/engine/cli.mjs" commit-rule` in the repo root: it must
   print the intended `format` / `pattern` (and an invalid `commit.pattern` fails
   here, not mid-pipeline). Then `commit-check --range <a recent integration-branch
   commit>~5..<that commit>` shows whether the rule matches real history — a
   mismatch on history means the pattern or format is wrong, or the repo only
   recently adopted it; say which.

Report: the file written, a table of key → value → evidence, the keys left empty
and why, and what to do next (`/magnus:grill-with-docs` for `CONTEXT.md`,
`/magnus:to-issues` to start pinning `goldenPaths`).

## Boundaries

- Writes `docs/agents/**` only. Never touches source, config, CI, or hooks.
- **Never creates tracker labels, issues, branches, or PRs** — it records what
  exists; the owning skills create what they need.
- Never overwrites an existing `docs/agents/repo-config.md` — gap-fill only
  (Step 1), and never rewrites a key that already carries a value.
- A key it cannot determine stays **empty**, with the reason reported. An empty
  key is a documented generic default; a guessed key is a silent wrong answer.
- `goldenPaths` starts empty by design — exemplars are pinned deliberately by
  `/magnus:to-issues`, not guessed here.
- Doesn't commit or push; the user reviews the diff.

## Workflow Boundaries

**This skill scaffolds the host-repo half of the plugin contract — `docs/agents/**` and nothing else.**

- **DOES**: discover the repo's real values with evidence, confirm the load-bearing few, write or gap-fill `docs/agents/repo-config.md`, offer the optional prose docs, verify the `## Config` block parses and matches `CONTRACT.md`
- **DOES NOT**: create tracker labels, issues, branches, or PRs (the owning skills do), touch source/config/CI/hooks, scaffold `CONTEXT.md` or `docs/adr/` (created lazily by `/magnus:grill-with-docs`), pin `goldenPaths` (owned by `/magnus:to-issues`), or commit/push

## Red Flags — STOP

- `docs/agents/repo-config.md` already exists and you're about to write it whole — stop; this is a gap-fill run: fill only missing/empty keys, never rewrite a key that has a value.
- About to guess a key you couldn't determine — stop; leave it empty and report why. An empty key degrades to a documented default; a guess is a silent wrong answer.
- About to fill `goldenPaths` on a first run — stop; leave it empty and say so; `/magnus:to-issues` pins exemplars deliberately.
- About to create a tracker label while resolving `labels.*` — stop; record only what exists.
- About to scaffold an empty `CONTEXT.md` or `docs/adr/` — stop; never scaffold them empty.
- About to write outside `docs/agents/**`, or to commit/push — stop; the user reviews the diff.

## Verification

Before reporting done:

- [ ] `docs/agents/repo-config.md` exists and its `## Config` block parses as JSON
- [ ] Every key name checks out against `CONTRACT.md` — no typo'd keys
- [ ] Every referenced path exists (`conventionsFile`, `e2eDir`, `browserGuidePath`, each `goldenPaths` entry, each `libMap` key)
- [ ] The load-bearing values (`integrationBranch`, `gates.all`, `tracker.kind` + `tracker.issuePrefix`, `labels.agentReady`) were confirmed in one pass
- [ ] Report includes the key → value → evidence table, the keys left empty with reasons, and the next steps
- [ ] Nothing changed outside `docs/agents/**`; nothing committed or pushed
