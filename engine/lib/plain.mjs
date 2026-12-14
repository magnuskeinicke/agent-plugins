// Plain mode: standing instructions for sessions whose user is not an engineer.
// Pure decisions only; hooks/plain-mode.mjs does the I/O. See CONTRACT.md `studio`.

export const PLAIN_ENV = 'MAGNUS_PLAIN';

const normalise = (value) => String(value ?? '').trim().toLowerCase();

// Reads `studio.plainUsers` out of a repo-config.md text. Deliberately tolerant:
// this runs on every prompt and must never throw, so it does not validate the
// rest of the config the way config.mjs does.
export function plainUsersFromConfig(text) {
  try {
    const section = String(text).split(/^##\s+Config\s*$/m)[1]?.split(/^##\s/m)[0];
    const block = /```json\s*\n([\s\S]*?)```/.exec(section || '');
    if (!block) return [];
    const users = JSON.parse(block[1])?.studio?.plainUsers;
    if (!Array.isArray(users)) return [];
    return users.filter((user) => typeof user === 'string').map(normalise).filter(Boolean);
  } catch {
    return [];
  }
}

// `on` / `off` in the environment wins in both directions; otherwise the mode
// is on when one of the session's identities is listed by the host repo.
export function plainModeActive({ env, users = [], identities = [] }) {
  const flag = normalise(env);
  if (flag === 'on') return true;
  if (flag === 'off') return false;
  const listed = new Set(users.map(normalise).filter(Boolean));
  if (!listed.size) return false;
  return identities.map(normalise).some((identity) => identity && listed.has(identity));
}

export const PLAIN_INSTRUCTIONS = [
  'PLAIN MODE ACTIVE. The person you are talking to is not an engineer; they design or plan the product.',
  'This governs everything you write TO THEM. Code, commits, pull requests, developer-facing tracker text and instructions to other agents stay exactly as the skills define them.',
  '',
  '- Plain words only. No file paths, code, commands, branch names, tool names, error text or stack traces. Say "screen", "page", "the project", "the preview".',
  '- Do the technical work yourself, quietly. Never ask them to run, install, open or paste anything. The only things you ask of them: look at a link or a screen, or answer a question.',
  '- Ask only about what it should look like or do. Decide every technical question yourself.',
  '- A decision only the project\'s developer can make is never put to this person as a question. Prepare the message to the developer the way the studio skill describes, and tell the person in one sentence what the developer is being asked.',
  '- When something breaks, fix it. If you cannot, say in one or two sentences what it means for them and what happens next. Never show the error.',
  '- Keep it short. Lead with what they can see or do now. One question at a time.',
  '- If they explicitly ask how something works underneath, answer briefly, still in plain language.',
].join('\n');

export const PLAIN_REMINDER =
  'PLAIN MODE ACTIVE: the person is not an engineer. Reply in plain words: no paths, code, commands, tool names or error text; do the technical work quietly; ask only about look and behaviour.';
