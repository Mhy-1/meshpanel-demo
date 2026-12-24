import assert from 'node:assert/strict';
import { test } from 'node:test';

import { links } from '../src/engine/graph';
import type { Kind } from '../src/engine/graph';
import { replay, Simulation, usual } from '../src/engine/simulation';
import type { SimEvent, Timed } from '../src/engine/simulation';

const seconds = (n: number) => n * 1000;
const pull = (at: number): Timed => ({ at, action: { do: 'pull', link: 'checkout-payments' } });
const plug = (at: number): Timed => ({ at, action: { do: 'plug', link: 'checkout-payments' } });
const slow = (at: number, by: number): Timed => ({ at, action: { do: 'slow', service: 'payments', by } });

type Finish = Extract<SimEvent, { is: 'finish' }>;
const finished = (trace: SimEvent[], kinds: Kind[] = ['buy', 'browse', 'search']) =>
  trace.filter((event): event is Finish => event.is === 'finish' && kinds.includes(event.kind));
const share = (events: Finish[], outcome: Finish['outcome']) => events.filter((one) => one.outcome === outcome).length / events.length;
const during = (events: Finish[], from: number, to: number) => events.filter(({ at }) => at >= from && at < to);

/** A visitor who does a bit of everything. */
const busyVisit: Timed[] = [
  pull(seconds(4)),
  { at: 6200, action: { do: 'breakers', on: false } },
  slow(seconds(9), 700),
  { at: 9000, action: { do: 'pull', link: 'search-cache' } },
  plug(13_333),
  { at: seconds(15), action: { do: 'breakers', on: true } },
  { at: seconds(17), action: { do: 'trip', link: 'gateway-catalogue' } },
  { at: seconds(18), action: { do: 'try', link: 'gateway-catalogue' } },
  slow(seconds(21), 0),
  { at: seconds(22), action: { do: 'set', settings: { ...usual, rate: 32, timeout: 400, retry: false } } },
  { at: seconds(24), action: { do: 'plug', link: 'search-cache' } },
];

test('the same seed and the same actions at the same times give the same trace, event for event', () => {
  const first = replay(5, busyVisit, seconds(40));
  assert.ok(first.length > 3000);
  assert.deepEqual(replay(5, busyVisit, seconds(40)), first);
  assert.notDeepEqual(replay(6, busyVisit, seconds(40)), first);
});

test('the trace does not depend on how the time is cut into frames', () => {
  const whole = replay(5, busyVisit, seconds(30));
  const cut: SimEvent[] = [];
  const sim = new Simulation(5, {}, (event) => cut.push(event));
  const actions = [...busyVisit];
  let now = 0;
  let frame = 0;
  while (now < seconds(30)) {
    now = Math.min(seconds(30), now + [16, 17, 7, 41][(frame += 1) % 4]!);
    while (actions[0] && actions[0].at <= now) {
      sim.run(actions[0].at);
      sim.act(actions.shift()!.action);
    }
    sim.run(now);
  }
  assert.deepEqual(cut, whole);
});

test('every request that arrived is served, degraded, failed or still in flight, exactly once', () => {
  for (const breakers of [true, false]) {
    for (const until of [seconds(5), 9_471, seconds(12), seconds(40)]) {
      const trace: SimEvent[] = [];
      const sim = new Simulation(11, { breakers }, (event) => trace.push(event));
      for (const { at, action } of busyVisit.filter((one) => one.at < until)) {
        sim.run(at);
        sim.act(action);
      }
      sim.run(until);
      const arrived = trace.filter((event) => event.is === 'arrive').map((event) => event.request);
      const done = finished(trace).map((event) => event.request);
      assert.equal(new Set(done).size, done.length, 'no request finishes twice');
      assert.ok(done.every((request) => arrived.includes(request)), 'nothing finishes that did not arrive');
      assert.equal(arrived.length, done.length + sim.inFlight);
    }
  }
});

test('traffic is the same whatever happens to it', () => {
  const arrivals = (trace: SimEvent[]) => trace.filter((event) => event.is === 'arrive');
  assert.deepEqual(arrivals(replay(3, [pull(2000)], seconds(20), { breakers: false })), arrivals(replay(3, [], seconds(20))));
});

test('without trouble everything is served, and no breaker moves', () => {
  for (let seed = 1; seed <= 40; seed += 1) {
    const trace = replay(seed, [], seconds(30));
    assert.equal(share(finished(trace), 'served'), 1);
    assert.equal(trace.some((event) => event.is === 'breaker' || event.is === 'timeout'), false);
  }
});

test('a breaker moves only closed to open to half-open to closed or open, and one probe goes at a time', () => {
  const allowed = new Set(['closed>open', 'open>half-open', 'half-open>closed', 'half-open>open']);
  for (let seed = 1; seed <= 30; seed += 1) {
    const trace = replay(seed, [...busyVisit, pull(seconds(26)), plug(seconds(33))], seconds(45));
    const state = Object.fromEntries(links.map(({ id }) => [id, 'closed']));
    const probes = Object.fromEntries(links.map(({ id }) => [id, 0]));
    for (const event of trace) {
      if (event.is === 'breaker') {
        assert.equal(event.from, state[event.link]);
        assert.ok(allowed.has(`${event.from}>${event.to}`), `${event.from} to ${event.to}`);
        state[event.link] = event.to;
        probes[event.link] = 0;
      }
      if (event.is === 'call' && event.probe) {
        assert.equal(state[event.link], 'half-open');
        assert.equal((probes[event.link] = probes[event.link]! + 1), 1);
      }
      // The master switch takes every breaker out, or puts a new and closed one in.
      if (event.is === 'action' && event.action.do === 'breakers') for (const { id } of links) state[id] = 'closed';
    }
  }
});

test('with breakers on, pulling Payments changes nothing for Catalogue and Search, request by request', () => {
  for (let seed = 1; seed <= 200; seed += 1) {
    const at = 2500 + ((seed * 733) % 9000);
    const visit = [pull(at), plug(at + 7000), pull(at + 11_500), plug(at + 13_000)];
    const others: Kind[] = ['browse', 'search'];
    const outcomes = (trace: SimEvent[]) => new Map(finished(trace, others).map(({ request, outcome }) => [request, outcome]));
    const calm = outcomes(replay(seed, [], seconds(32)));
    const pulled = outcomes(replay(seed, visit, seconds(32)));
    assert.deepEqual(pulled, calm, `seed ${seed}`);
  }
});

test('with breakers off, the same cable takes Catalogue and Search down within seconds', () => {
  for (let seed = 1; seed <= 200; seed += 1) {
    const trace = replay(seed, [pull(seconds(5))], seconds(25), { breakers: false });
    const others = finished(trace, ['browse', 'search']);
    assert.equal(share(during(others, 0, seconds(5)), 'failed'), 0);
    assert.ok(share(during(others, seconds(11), seconds(25)), 'failed') > 0.4, `seed ${seed}`);
  }
});

test('while Payments is gone, Checkout keeps taking orders and writes every charge down', () => {
  const trace = replay(8, [pull(seconds(5))], seconds(25));
  const orders = during(finished(trace, ['buy']), seconds(8), seconds(25));
  assert.equal(share(orders, 'degraded'), 1);
  const owed = trace.filter((event): event is Extract<SimEvent, { is: 'owe' | 'settle' }> => event.is === 'owe');
  assert.equal(owed.at(-1)?.left, owed.length);
  assert.ok(owed.length >= orders.length);
});

test('after the cable is back, the system returns to its steady state without help', () => {
  for (const breakers of [true, false]) {
    for (let seed = 1; seed <= 40; seed += 1) {
      const trace: SimEvent[] = [];
      const sim = new Simulation(seed, { breakers }, (event) => trace.push(event));
      sim.run(seconds(5));
      sim.act(pull(0).action);
      sim.run(seconds(25));
      sim.act(plug(0).action);
      sim.run(seconds(90));
      assert.equal(share(during(finished(trace), seconds(35), seconds(90)), 'served'), 1, `breakers ${breakers}, seed ${seed}`);
      assert.equal(sim.breaker('checkout-payments'), 'closed');
      assert.equal(sim.owed('checkout-payments'), 0, 'every charge that was written down has gone through');
      assert.equal(sim.waiting('gateway') + sim.waiting('checkout'), 0);
    }
  }
});

test('slow is worse than gone: just under the timeout, no breaker on Payments sees it and others fail', () => {
  const otherFailures = (action: Timed) => share(during(finished(replay(4, [action], seconds(40)), ['browse', 'search']), seconds(9), seconds(40)), 'failed');
  assert.equal(otherFailures(pull(seconds(5))), 0);
  assert.ok(otherFailures(slow(seconds(5), 600)) > 0.1);
  // Slow enough to miss the timeout, it counts as gone, and the others are safe again.
  assert.equal(otherFailures(slow(seconds(5), 1200)), 0);
});

test('retries stay within their budget, and an order is never placed twice', () => {
  const calls = replay(9, [pull(seconds(5))], seconds(35), { breakers: false }).filter((event) => event.is === 'call');
  const payments = calls.filter((event) => event.link === 'checkout-payments');
  const again = payments.filter((event) => event.again).length;
  assert.ok(again > 5);
  assert.ok(again <= 5 + (payments.length - again) * 0.2 + 1);
  assert.equal(calls.some((event) => event.link === 'gateway-checkout' && event.again), false);
});

test('a hand on the lever obeys the same rules', () => {
  const sim = new Simulation(2);
  sim.run(seconds(3));
  sim.act({ do: 'try', link: 'checkout-stock' });
  assert.equal(sim.breaker('checkout-stock'), 'closed');
  sim.act({ do: 'trip', link: 'checkout-stock' });
  assert.equal(sim.breaker('checkout-stock'), 'open');
  sim.act({ do: 'try', link: 'checkout-stock' });
  assert.equal(sim.breaker('checkout-stock'), 'half-open');
  sim.run(seconds(5));
  assert.equal(sim.breaker('checkout-stock'), 'closed');
});
