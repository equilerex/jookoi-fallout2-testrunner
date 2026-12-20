import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const scanner = require('../.agents/skills/jookoi-fallout2-modder/assets/dependency-graph/scanner.js');

test('resolves literal message_str calls to dialogue text in procedure expressions', () => {
  const procedures = {
    CLICK_PREV: {
      calls: [{ to: 'ChooseFromList', args: ['script_variable[22]', 'message_str(353, 150)'] }],
      when: ['message_str(353,150) != ""', 'message_str(353, 151) != ""'],
    },
  };
  const result = scanner.resolveMessageString(procedures, 353, 150, 'Choose the previous item');
  assert.equal(result.CLICK_PREV.calls[0].args[1], '"Choose the previous item"');
  assert.deepEqual(result.CLICK_PREV.when, ['"Choose the previous item" != ""', 'message_str(353, 151) != ""']);
});

