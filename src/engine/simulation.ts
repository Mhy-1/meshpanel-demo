import { Agenda } from './agenda';
import { Breaker, type BreakerRules, type BreakerState } from './breaker';
import { callsOf, frontOf, linkOf, links, serviceOf, services, type Kind, type Link, type LinkId, type ServiceId } from './graph';
import { chance } from './random';

/**
 * A discrete-event simulation of the panel. Time is whole milliseconds and moves from event to event.
 *
 * It promises:
 * - the same seed and the same actions at the same times give the same trace, however the time is cut up;
 * - every request that arrived is served, degraded, failed or still in flight, exactly once;
 * - traffic does not depend on what happens to it, so two runs with one seed can be compared request by request.
 */

export type Outcome = 'served' | 'degraded' | 'failed';

export interface Settings {
  /** Requests that arrive in a second. */
  rate: number;
  /** How long a service waits for one answer, in milliseconds. The gateway waits four times as long. */
  timeout: number;
  /** Whether a call that timed out is tried once more, where that is safe and the budget allows it. */
  retry: boolean;
  trips: number;
  cooldown: number;
}

export const usual: Settings = { rate: 20, timeout: 1000, retry: true, trips: 5, cooldown: 4000 };

export type Action =
  | { do: 'pull' | 'plug'; link: LinkId }
  | { do: 'slow'; service: ServiceId; by: number }
  | { do: 'breakers'; on: boolean }
  | { do: 'trip' | 'try'; link: LinkId }
  | { do: 'set'; settings: Settings };

export type SimEvent = { at: number } & (
  | { is: 'arrive'; request: number; kind: Kind }
  | { is: 'finish'; request: number; kind: Kind; outcome: Outcome; took: number }
  | { is: 'call'; link: LinkId; call: number; request: number | null; again: boolean; probe: boolean; reaches: boolean }
  | { is: 'answer'; link: LinkId; call: number; took: number }
  | { is: 'timeout'; link: LinkId; call: number }
  | { is: 'refuse'; link: LinkId }
  | { is: 'fallback'; link: LinkId; request: number }
  | { is: 'breaker'; link: LinkId; from: BreakerState; to: BreakerState }
  | { is: 'owe' | 'settle'; link: LinkId; left: number }
  | { is: 'action'; action: Action }
);

/** The gateway answers visitors, so it waits longer than the services behind it. */
const GATEWAY_WAITS = 4;
/** A visitor leaves after waiting this long for a free worker at the gateway. */
export const PATIENCE = 1200;
/** Retries may add a fifth to the calls on a cable, after a small reserve is used up. */
const BUDGET = { reserve: 5, share: 0.2 };
/** Calls that were written down go out a few at a time, so that a service that is back is not flooded. */
const SETTLE = { after: 90, atOnce: 3 };

/** Work that waits for a worker. The one who asked may have left before it starts. */
interface Job {
  start: () => void;
  gone: boolean;
}

interface Post {
  busy: number;
  workers: number;
  line: Job[];
  slow: number;
}

interface Line {
  link: Link;
  plugged: boolean;
  breaker: Breaker;
  /** The lever was pushed down by hand, and has not been tried since. */
  cut: boolean;
  tokens: number;
  owed: number;
  settling: number;
  /** In a run without breakers, the last result is all there is to go by before sending what is owed. */
  answered: boolean;
}

type Result = { ok: true; plain: boolean } | { ok: false };

export class Simulation {
  now = 0;
  breakers: boolean;
  settings: Settings;
  private agenda = new Agenda();
  private posts: Record<ServiceId, Post>;
  private lines: Record<LinkId, Line>;
  private requests = 0;
  private calls = 0;
  private flying = 0;
  private bag: Kind[] = [];
  private rules: BreakerRules;

  constructor(
    private seed: number,
    { settings = usual, breakers = true }: { settings?: Settings; breakers?: boolean } = {},
    private tell: (event: SimEvent) => void = () => {},
  ) {
    this.settings = settings;
    this.rules = { trips: settings.trips, cooldown: settings.cooldown };
    this.breakers = breakers;
    this.posts = Object.fromEntries(services.map(({ id, workers }) => [id, { busy: 0, workers, line: [], slow: 0 }])) as unknown as Record<ServiceId, Post>;
    this.lines = Object.fromEntries(
      links.map((link) => [link.id, { link, plugged: true, breaker: this.fresh(link.id), cut: false, tokens: BUDGET.reserve, owed: 0, settling: 0, answered: true }]),
    ) as unknown as Record<LinkId, Line>;
    this.agenda.add(this.gap(0), () => this.arrive());
  }

  /** Moves the clock to `until` and lets everything before it happen. */
  run(until: number) {
    while (this.agenda.nextAt <= until) {
      const next = this.agenda.take()!;
      this.now = next.at;
      next.run();
    }
    this.now = Math.max(this.now, until);
  }

  /** Something the visitor does, now. */
  act(action: Action) {
    this.tell({ at: this.now, is: 'action', action });
    if (action.do === 'pull') this.lines[action.link].plugged = false;
    else if (action.do === 'plug') this.lines[action.link].plugged = true;
    else if (action.do === 'slow') this.posts[action.service].slow = action.by;
    else if (action.do === 'trip') {
      const line = this.lines[action.link];
      if (this.breakers && line.breaker.state === 'closed') {
        line.breaker.trip(this.now);
        line.cut = true;
      }
    } else if (action.do === 'try') {
      if (this.breakers) this.lines[action.link].breaker.tryNow();
    } else if (action.do === 'set') {
      this.settings = action.settings;
      // Every breaker reads this one object, so a new rule holds for the breakers that are already in place.
      Object.assign(this.rules, { trips: action.settings.trips, cooldown: action.settings.cooldown });
    } else if (action.do === 'breakers' && action.on !== this.breakers) {
      this.breakers = action.on;
      // Switched off, a breaker is out of the circuit. Switched on, every cable gets a new one that is closed.
      for (const { id } of links) Object.assign(this.lines[id], { breaker: this.fresh(id), cut: false });
    }
  }

  get inFlight(): number {
    return this.flying;
  }
  busy(id: ServiceId): number {
    return this.posts[id].busy;
  }
  waiting(id: ServiceId): number {
    return this.posts[id].line.length;
  }
  slowness(id: ServiceId): number {
    return this.posts[id].slow;
  }
  plugged(id: LinkId): boolean {
    return this.lines[id].plugged;
  }
  breaker(id: LinkId): BreakerState {
    return this.lines[id].breaker.state;
  }
  cut(id: LinkId): boolean {
    return this.lines[id].cut;
  }
  owed(id: LinkId): number {
    return this.lines[id].owed;
  }

  private fresh(link: LinkId): Breaker {
    return new Breaker(this.rules, (from, to) => {
      if (from === 'open') this.lines[link].cut = false;
      this.tell({ at: this.now, is: 'breaker', link, from, to });
    });
  }

  /** Time until the next arrival: seeded, uneven, and right on average. */
  private gap(request: number): number {
    return Math.max(1, Math.round((1000 / this.settings.rate) * (0.55 + 0.9 * chance(this.seed, request, 1))));
  }

  /** Ten requests in a row are always three purchases, four product pages and three searches, in a seeded order. */
  private pick(request: number): Kind {
    if (this.bag.length === 0) {
      this.bag = ['buy', 'buy', 'buy', 'browse', 'browse', 'browse', 'browse', 'search', 'search', 'search'];
      for (let i = this.bag.length - 1; i > 0; i -= 1) {
        const j = Math.floor(chance(this.seed, request, 2, i) * (i + 1));
        [this.bag[i], this.bag[j]] = [this.bag[j]!, this.bag[i]!];
      }
    }
    return this.bag.pop()!;
  }

  private arrive() {
    const request = (this.requests += 1);
    const kind = this.pick(request);
    const began = this.now;
    this.flying += 1;
    this.tell({ at: this.now, is: 'arrive', request, kind });
    this.agenda.add(this.now + this.gap(request), () => this.arrive());

    const finish = (outcome: Outcome) => {
      this.flying -= 1;
      this.tell({ at: this.now, is: 'finish', request, kind, outcome, took: this.now - began });
    };
    const job = this.enter('gateway', () => {
      this.work('gateway', request, () =>
        this.ask(linkOf[`gateway-${frontOf[kind]}`], request, (result) => {
          this.leave('gateway');
          finish(!result.ok ? 'failed' : result.plain ? 'degraded' : 'served');
        }),
      );
    });
    if (job) {
      this.agenda.add(this.now + PATIENCE, () => {
        if (this.giveUp('gateway', job)) finish('failed');
      });
    }
  }

  /** Takes a worker, or waits in line for one. Returns the place in line. */
  private enter(id: ServiceId, start: () => void): Job | null {
    const post = this.posts[id];
    if (post.busy < post.workers) {
      post.busy += 1;
      start();
      return null;
    }
    const job = { start, gone: false };
    post.line.push(job);
    return job;
  }

  private leave(id: ServiceId) {
    const post = this.posts[id];
    const next = post.line.shift();
    if (!next) {
      post.busy -= 1;
      return;
    }
    next.gone = true;
    next.start();
  }

  /** Leaves the line. Work that already started goes on, even if nobody waits for it any more. */
  private giveUp(id: ServiceId, job: Job): boolean {
    if (job.gone) return false;
    job.gone = true;
    const { line } = this.posts[id];
    line.splice(line.indexOf(job), 1);
    return true;
  }

  private work(id: ServiceId, salt: number, then: () => void) {
    const spread = 0.7 + 0.6 * chance(this.seed, salt, 3, services.findIndex((one) => one.id === id));
    this.agenda.add(this.now + Math.max(1, Math.round(serviceOf[id].work * spread + this.posts[id].slow)), then);
  }

  /** One question from a service to another, with everything that protects it: breaker, timeout, retry, fallback. */
  private ask(link: Link, request: number, then: (result: Result) => void) {
    const line = this.lines[link.id];
    const instead = () => {
      const { fallback } = link;
      if (fallback.kind === 'none') {
        then({ ok: false });
        return;
      }
      this.tell({ at: this.now, is: 'fallback', link: link.id, request });
      if (fallback.kind === 'later') this.owe(line);
      this.agenda.add(this.now + fallback.cost, () => then({ ok: true, plain: true }));
    };
    line.tokens = Math.min(BUDGET.reserve, line.tokens + BUDGET.share);
    this.send(line, request, false, (result) => {
      if (result === 'refused') instead();
      else if (result.ok) then(result);
      else if (link.retry && this.settings.retry && line.tokens >= 1) {
        line.tokens -= 1;
        this.send(line, request, true, (second) => (second !== 'refused' && second.ok ? then(second) : instead()));
      } else instead();
    });
  }

  private send(line: Line, request: number | null, again: boolean, then: (result: Result | 'refused') => void) {
    const { link, breaker } = line;
    const guarded = this.breakers;
    const may = guarded ? breaker.ask(this.now) : 'go';
    if (may === 'no') {
      this.tell({ at: this.now, is: 'refuse', link: link.id });
      then('refused');
      return;
    }
    const call = (this.calls += 1);
    const began = this.now;
    const probe = may === 'probe';
    let open = true;
    let place: Job | null = null;
    this.tell({ at: this.now, is: 'call', link: link.id, call, request, again, probe, reaches: line.plugged });

    const close = (result: Result) => {
      open = false;
      line.answered = result.ok;
      // A breaker that was switched out meanwhile is no longer listening.
      if (guarded && line.breaker === breaker) breaker.hear(result.ok, probe, this.now);
      if (result.ok) this.pump(line);
      then(result);
    };
    const patience = this.settings.timeout * (link.from === 'gateway' ? GATEWAY_WAITS : 1);
    this.agenda.add(this.now + patience, () => {
      if (!open) return;
      if (place) this.giveUp(link.to, place);
      this.tell({ at: this.now, is: 'timeout', link: link.id, call });
      close({ ok: false });
    });

    // A question into a loose cable reaches nobody.
    if (!line.plugged) return;
    const salt = request ?? 1_000_000 + call;
    place = this.enter(link.to, () => {
      this.work(link.to, salt, () =>
        this.next(callsOf[link.to], salt, false, (plain) => {
          this.leave(link.to);
          if (!open || !line.plugged) return;
          this.tell({ at: this.now, is: 'answer', link: link.id, call, took: this.now - began });
          close({ ok: true, plain });
        }),
      );
    });
  }

  /** The calls a service makes for one request, one after the other. */
  private next(calls: readonly Link[], request: number, plain: boolean, then: (plain: boolean) => void) {
    const [first, ...rest] = calls;
    if (!first) {
      then(plain);
      return;
    }
    this.ask(first, request, (result) => this.next(rest, request, plain || !result.ok || result.plain, then));
  }

  private owe(line: Line) {
    line.owed += 1;
    this.tell({ at: this.now, is: 'owe', link: line.link.id, left: line.owed });
    this.pump(line);
  }

  /** Sends what is owed, a few calls at a time, as soon as the service answers again. */
  private pump(line: Line) {
    const ready = () => (this.breakers ? line.breaker.state === 'closed' : line.answered);
    while (ready() && line.settling < SETTLE.atOnce && line.settling < line.owed) {
      line.settling += 1;
      this.agenda.add(this.now + SETTLE.after, () => {
        if (!ready()) {
          line.settling -= 1;
          return;
        }
        this.send(line, null, false, (result) => {
          line.settling -= 1;
          if (result === 'refused' || !result.ok) return;
          line.owed -= 1;
          this.tell({ at: this.now, is: 'settle', link: line.link.id, left: line.owed });
          this.pump(line);
        });
      });
    }
  }
}

export interface Timed {
  at: number;
  action: Action;
}

/** Runs a list of timed actions from the start and returns everything that happened. */
export function replay(seed: number, actions: readonly Timed[], until: number, options?: { settings?: Settings; breakers?: boolean }): SimEvent[] {
  const trace: SimEvent[] = [];
  const sim = new Simulation(seed, options, (event) => trace.push(event));
  for (const { at, action } of actions) {
    sim.run(at);
    sim.act(action);
  }
  sim.run(until);
  return trace;
}
