import assert from 'node:assert/strict';
import { test } from 'node:test';

import { spoken, texts } from '../src/page/text';

test('a screen reader hears the headline without its counts, and with every other word and comma', () => {
  const say = (story: Parameters<typeof texts.en.headline>[0]) => spoken(texts.en.headline(story).join(' '));
  assert.equal(say({ is: 'slow', service: 'payments' }), 'Payments is slow, not gone. Its breaker sees nothing wrong.');
  assert.equal(say({ is: 'back', service: 'payments', owed: 1234 }), 'Payments is back. charges are going through.');
  assert.equal(say({ is: 'back', service: 'payments', owed: 7 }), say({ is: 'back', service: 'payments', owed: 1234 }));
});
