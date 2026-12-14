# The studio brief

The brief is what a non-engineer and `/studio` agreed on, written so a cloud
`/work-issue` run can build it without the conversation, the sketch or the
design tooling the person had.

## Where it lives

In the ticket's **description**, as one `## Brief` section. Never a comment.

- The ticket is the person's own, and the brief is their content, confirmed by
  them before it is used. That makes it part of the ticket's body, not a
  suite comment, so it does not touch the one-comment budget in
  [qa-handoff.md](../../work-slice/references/qa-handoff.md).
- `/work-issue` already takes the description verbatim as its contract and its
  `- [ ]` checkboxes as acceptance criteria. The brief needs no extra plumbing.
- **Write only the section.** Keep everything the person or others wrote above
  it. Use the tracker's partial-write form when it has one and follow
  `tracker.docPath`: some trackers drop embedded designs when a description is
  rewritten whole.
- Re-runs edit the section in place. There is never a second brief.

## Shape

Written for two readers: the person (who must recognise what they asked for)
and the build (which must not need to ask). Plain language above the fold;
anything a developer needs goes in the collapsed part.

```markdown
## Brief

**What changes:** two or three sentences in user terms.

**Done when**
- [ ] a thing the user can see or do, checkable in the product's own screens
- [ ] …

**Not part of this:** what was deliberately left out.

**How it should look**
<inline screenshots of the agreed result: one per state that matters>
Design: <links>

**Decisions:** what was chosen where the ticket or design left it open, one line each.

<collapsed, when the tracker supports it> Build notes
- Start: idea | ticket | prototype | design link
- Component: new | change to <existing component>, used on <screens>
- Design capture: variant properties and values, optional parts, slots, tokens by name
- Could not be read from the design: …
- Prototype: <where it lives>, as a picture of the intent only
- The sketch is not the source: build this the way the codebase builds its siblings.
</collapsed>

Waiting on: <owner name> — <what>, <thread reference>      ← only while an owner message is out
```

Rules:

- **`Done when` lines are the acceptance criteria.** 2–6 of them, each something
  a designer or PM can check in the product. Nothing a person cannot see.
- **Pictures are inline**, uploaded to the tracker and embedded by asset URL.
  Never a tracker attachment, never a link to a file on someone's machine.
- **The build notes are complete or say what is missing.** A design capture
  that silently skips a variant produces a component that silently lacks it.
- **No implementation instructions.** Which files, which libraries and how to
  structure it are the build's decisions, made against the codebase.
- Under roughly 250 words above the collapsed part.

## Changes after the first build

Feedback on a built result, while its pull request is still open, is appended
inside the brief:

```markdown
### Changes after the first build
1. <date> — what should be different, in user terms.
   - [ ] the checkable result
```

One numbered entry per round. The matching build session is started with
`Amendment: <n>` in its dispatch state. A change wanted after the pull request
merged is a new ticket with its own brief.
