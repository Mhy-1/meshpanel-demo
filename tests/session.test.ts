import assert from 'node:assert/strict';
import { test } from 'node:test';

import { COLUMN_MS } from '../src/engine/recorder';
import { Session } from '../src/engine/session';
import { usual } from '../src/engine/simulation';
import { leansOn, storyOf } from '../src/engine/story';

const wait = (session: Session, seconds: number) => {
  for (let i = 0; i < seconds * 50; i += 1) {
    session.advance(20);
    session.picture();
  }
};
const story = (session: Session) => storyOf(session.picture());

test('the headline follows a cable that is pulled with breakers on, and put back', () => {
  const session = new Session();
  wait(session, 4);
  assert.deepEqual(story(session), { is: 'start' });

  session.act({ do: 'pull', link: 'checkout-payments' });
  wait(session, 0.5);
  assert.deepEqual(story(session), { is: 'waiting', link: 'checkout-payments', breakers: true });
  wait(session, 6);
  assert.deepEqual(story(session), { is: 'covered', link: 'checkout-payments', byHand: false });

  session.act({ do: 'plug', link: 'checkout-payments' });
  wait(session, 0.1);
  assert.deepEqual(story(session), { is: 'soon', link: 'checkout-payments' });
  wait(session, 5);
  assert.equal(story(session).is, 'back');
  wait(session, 15);
  assert.deepEqual(story(session), { is: 'steady', breakers: true });
});

test('a line that was cut by hand is told apart from a breaker that opened by itself', () => {
  const session = new Session();
  session.act({ do: 'trip', link: 'gateway-search' });
  wait(session, 1);
  assert.deepEqual(story(session), { is: 'covered', link: 'gateway-search', byHand: true });
  wait(session, 8);
  assert.deepEqual(story(session), { is: 'steady', breakers: true });
});

test('with breakers off, the headline names the services that never touch the broken one', () => {
  const session = new Session();
  session.act({ do: 'breakers', on: false });
  session.act({ do: 'pull', link: 'checkout-payments' });
  wait(session, 2);
  assert.deepEqual(story(session), { is: 'waiting', link: 'checkout-payments', breakers: false });
  wait(session, 8);
  const now = story(session);
  assert.equal(now.is, 'spread');
  assert.ok(now.is === 'spread' && now.failing.every((id) => !leansOn(id, 'payments')));
});

test('switching the breakers off in the middle of an outage lets it spread within ten seconds', () => {
  const session = new Session();
  session.act({ do: 'pull', link: 'checkout-payments' });
  wait(session, 12);
  assert.equal(story(session).is, 'covered');
  session.act({ do: 'breakers', on: false });
  wait(session, 10);
  assert.equal(story(session).is, 'spread');
});

test('the two shadow runs meet the same requests, and differ only by their breakers', () => {
  const session = new Session();
  wait(session, 3);
  session.act({ do: 'pull', link: 'checkout-payments' });
  wait(session, 20);
  const all = ({ served, degraded, failed }: Session['main']['record']['totals']) => served + degraded + failed;
  const { main, guarded, bare } = session;
  assert.deepEqual(main.record.totals, guarded.record.totals);
  assert.equal(guarded.record.totals.failed, 0);
  assert.ok(bare.record.totals.failed > 50);
  assert.equal(all(guarded.record.totals) + guarded.sim.inFlight, all(bare.record.totals) + bare.sim.inFlight);
});

test('the paper prints every finished request once, in the half second it finished', () => {
  const session = new Session();
  session.act({ do: 'breakers', on: false });
  wait(session, 2);
  session.act({ do: 'pull', link: 'checkout-payments' });
  wait(session, 14);
  const { columns, totals } = session.main.record;
  for (const outcome of ['served', 'degraded', 'failed'] as const) assert.equal(columns.reduce((sum, column) => sum + column[outcome], 0), totals[outcome]);
  assert.equal(columns.length, Math.floor(session.now / COLUMN_MS) + 1);
  assert.deepEqual(columns[2000 / COLUMN_MS]?.marks, [{ do: 'pull', link: 'checkout-payments' }]);
});

test('the log counts silent probes in one line and says once that all is well', () => {
  const session = new Session();
  session.act({ do: 'pull', link: 'checkout-payments' });
  wait(session, 25);
  const { log } = session.main.record;
  const silent = log.filter((entry) => entry.is === 'silent');
  assert.equal(silent.length, 1);
  assert.ok(silent[0]!.is === 'silent' && silent[0]!.times >= 3);
  session.act({ do: 'plug', link: 'checkout-payments' });
  wait(session, 60);
  assert.equal(log.filter((entry) => entry.is === 'steady').length, 1);
  assert.equal(log.filter((entry) => entry.is === 'settled').length, 1);
});

test('a slow service just under the timeout: its own breaker stays closed while others fail', () => {
  const session = new Session();
  session.act({ do: 'slow', service: 'payments', by: 700 });
  wait(session, 2);
  assert.equal(story(session).is, 'slow');
  let spread = false;
  for (let i = 0; i < 40 && !spread; i += 1) {
    wait(session, 0.5);
    spread = story(session).is === 'spread';
  }
  assert.ok(spread);
  assert.equal(session.main.sim.breaker('checkout-payments'), 'closed');
});

test('a tab that slept goes on from where it was', () => {
  const session = new Session();
  session.advance(3_600_000);
  assert.ok(session.now <= 250);
});

test('memory stays bounded however long the panel runs, in all three runs', () => {
  const session = new Session({ ...usual, rate: 40 });
  session.act({ do: 'pull', link: 'checkout-payments' });
  const sizes = () => [session.main, session.guarded, session.bare].map(({ record }) => JSON.stringify(record).length);
  wait(session, 200);
  const before = sizes();
  wait(session, 400);
  sizes().forEach((size, i) => assert.ok(size < before[i]! * 1.2, `run ${i} grew from ${before[i]} to ${size}`));
  assert.ok(session.main.record.columns.length <= 240);
  assert.ok(session.main.record.log.length <= 80);
});

test('a slow gateway is told in its own words, because no breaker stands before it', () => {
  const session = new Session();
  session.act({ do: 'slow', service: 'gateway', by: 300 });
  wait(session, 4);
  assert.deepEqual(story(session), { is: 'front', leaving: false });
  session.act({ do: 'slow', service: 'gateway', by: 900 });
  wait(session, 15);
  assert.deepEqual(story(session), { is: 'front', leaving: true });
});
