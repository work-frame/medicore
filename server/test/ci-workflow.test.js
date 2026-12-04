// Rules for .github/workflows/ci.yml, the file that decides what may merge into main.
// It is read as text: a workflow that breaks these rules still runs, so nothing
// else would notice.   npm test

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { ROOT_DIR } from '../../database/lib/env.js';

const workflow = readFileSync(path.join(ROOT_DIR, '.github/workflows/ci.yml'), 'utf8');
const compose = readFileSync(path.join(ROOT_DIR, 'docker-compose.yml'), 'utf8');

// Only the YAML, without comments, so a rule can't be met by a comment.
const code = workflow
  .split('\n')
  .filter((line) => !line.trim().startsWith('#'))
  .join('\n');

describe('CI workflow', () => {
  test('every action is pinned to a full commit SHA, with its tag in a comment', () => {
    const uses = code.match(/^\s*-?\s*uses:.*$/gm) ?? [];
    assert.ok(uses.length >= 4, `found ${uses.length} actions, expected checkout and setup-node in both jobs`);
    for (const line of uses) {
      assert.match(
        line,
        /uses: [\w.-]+\/[\w.-]+@[0-9a-f]{40} # v\d+(\.\d+)*$/,
        `not pinned to a commit: ${line.trim()} (a tag or branch can be moved to other code)`
      );
    }
  });

  test('the token can only read the repository, and nothing uses a secret', () => {
    assert.match(code, /^permissions:\n {2}contents: read\n\n/m, 'permissions must be exactly contents: read');
    assert.doesNotMatch(code, /: write\b/, 'no permission may be write');
    assert.doesNotMatch(code, /secrets\./, 'no step may use a GitHub secret');
    assert.doesNotMatch(code, /pull_request_target/, 'pull_request_target runs fork code with secrets');
  });

  test('checkout never leaves the token on disk, and every job has a time limit', () => {
    const checkouts = (code.match(/uses: actions\/checkout@/g) ?? []).length;
    const persist = (code.match(/persist-credentials: false/g) ?? []).length;
    assert.equal(persist, checkouts, 'every checkout needs persist-credentials: false');
    const jobs = (code.match(/^ {2}[a-z-]+:\n {4}name:/gm) ?? []).length;
    const limits = (code.match(/^ {4}timeout-minutes: \d+$/gm) ?? []).length;
    assert.ok(jobs >= 2, `found ${jobs} jobs`);
    assert.equal(limits, jobs, 'every job needs timeout-minutes');
  });

  test('MySQL is the image and time zone docker-compose.yml uses', () => {
    const image = compose.match(/image: (mysql:[\w.]+)/)?.[1];
    assert.ok(image, 'docker-compose.yml names no mysql image');
    assert.match(code, new RegExp(`\\s${image.replace('.', '\\.')} --default-time-zone=\\+00:00\\n`), `CI must run ${image} at +00:00`);
    assert.match(compose, /--default-time-zone=\+00:00/, 'docker-compose.yml changed its time zone: update CI too');
  });
});
