# The owner message

When a studio run — or the build session it started — meets a decision that
only the repo owner can make, the owner gets a **chat message**. Not a ticket,
not a reassignment, not a label, and never a question to the non-engineer who
started the work.

## Who sends it

| Where it arises | What happens |
| --- | --- |
| The interactive `/studio` conversation | The message is **drafted** to `studio.escalation.slackTarget` with the session's chat tooling and the person presses send. No target or no draft tooling → printed in a copyable block. Studio never sends it itself: the person is there and it goes out under their name. |
| The build session (`/work-issue` with `Origin: studio` in its dispatch state) | Nobody is following that session, and a draft would sit unseen, so the session **sends** it to the `Owner messages:` target from the dispatch state. No target or no chat tooling → the message text goes into the `blocked` marker's reason and the PR body's `## Notes`; the next `/studio <ISSUE>` drafts it for the person. |

Runs without `Origin: studio` are unaffected: an owner's own `/work-issue`
keeps deciding and recording, exactly as before.

## What counts as an owner decision

- A decision under `studio.ownerDecisionPaths` that the brief does not settle:
  new or changed stored data, sign-in or permissions, a new server behaviour,
  a contract other systems consume.
- Work that turns out to be more than one pull request.
- A `needs-human` end state the run cannot get past (a judgement-call review
  thread, stuck CI, an exhausted fix cap).

Design and product questions are **not** owner decisions. Studio asks the
person directly; a build session that cannot proceed without one writes
`## Needs your answer` (below).

## Shape

Written for the owner. It may be technical. It must be decidable without
opening the code, and short enough to answer from a phone.

```text
<Person> is working on <ISSUE>: <title> — <ticket link>

Trying to: <what they want, two lines, in user terms>.

Blocked on: <what stands in the way>. <The context needed to decide: the
screens involved, what the code does today, the files or tables it touches.>

Decisions:
1. <question> — options: (a) … (b) … Recommend (a) because <one clause>.
2. …

Once you answer: <what happens next — the build is started / resumed, or
which part goes ahead without the rest>.
```

- Two to four decisions at most. More than that means the work is too big:
  say so and recommend how to cut it.
- **Every decision carries a recommendation.** "Your call" is not one.
- Name the pull request when one exists. No logs, no stack traces, no diff.
- One message per blocker. Follow-ups go in the same thread.

## After it is out

Record `Waiting on: <owner> — <what>, <thread reference>` in the brief. The
next `/studio <ISSUE>` reads the thread: answered → the decisions go into the
brief under **Decisions** and the work continues; unanswered → one sentence to
the person, and stop. Never chase the owner and never guess the answer.

## `## Needs your answer` — the build's question to the person

A studio-started build that cannot proceed without a design or product
answer uses the ticket's **one** suite comment slot
([qa-handoff.md](../../work-slice/references/qa-handoff.md)) for a note headed
`## Needs your answer`: at most three questions in plain words, each with a
suggested answer, nothing technical. It ends `blocked`. Studio's next run puts
the questions to the person, writes the answers into the brief and restarts the
build; the eventual `## QA handoff` replaces the note in the same slot.

This is for questions that stop the build. Small open points are decided and
recorded as PR-body `## Notes`, as in any `/work-issue` run.
