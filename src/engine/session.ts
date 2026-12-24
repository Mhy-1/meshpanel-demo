import { links, services, type LinkId, type ServiceId } from './graph';
import type { BreakerState } from './breaker';
import { Recorder, type Lamp } from './recorder';
import { Simulation, usual, type Action, type Settings, type SimEvent } from './simulation';

/** The state of the whole panel at one moment, ready to be drawn. */
export interface Picture {
  now: number;
  breakers: boolean;
  settings: Settings;
  /** False until the visitor does the first thing. */
  touched: boolean;
  plugged: Record<LinkId, boolean>;
  levers: Record<LinkId, BreakerState>;
  /** Levers that a hand pushed down. */
  cut: Record<LinkId, boolean>;
  owed: Record<LinkId, number>;
  busy: Record<ServiceId, number>;
  waiting: Record<ServiceId, number>;
  slow: Record<ServiceId, number>;
  lamps: Record<ServiceId, Lamp>;
}

const SEED = 41;
/** After a pause, such as a tab in the background, the panel goes on from where it was instead of racing to catch up. */
const LONGEST_FRAME = 250;

const byLink = <T>(of: (id: LinkId) => T) => Object.fromEntries(links.map(({ id }) => [id, of(id)])) as Record<LinkId, T>;
const byService = <T>(of: (id: ServiceId) => T) => Object.fromEntries(services.map(({ id }) => [id, of(id)])) as Record<ServiceId, T>;

interface Run {
  sim: Simulation;
  record: Recorder;
}

/**
 * One strip of paper: the run on the panel, and two more in its shadow. The shadows get the same traffic and
 * the same cables, but one has its breakers on from start to end and the other has none. So the page can say
 * what these very requests would have met the other way.
 */
export class Session {
  main: Run;
  guarded: Run;
  bare: Run;
  touched = false;

  constructor(
    settings: Settings = usual,
    private listen: (event: SimEvent) => void = () => {},
  ) {
    const run = (breakers: boolean, also?: (event: SimEvent) => void): Run => {
      const record = new Recorder();
      const sim = new Simulation(SEED, { settings, breakers }, (event) => {
        record.hear(event);
        also?.(event);
      });
      return { sim, record };
    };
    this.main = run(true, (event) => this.listen(event));
    this.guarded = run(true);
    this.bare = run(false);
  }

  get now() {
    return this.main.sim.now;
  }

  advance(ms: number) {
    const until = this.now + Math.min(LONGEST_FRAME, ms);
    for (const { sim, record } of [this.main, this.guarded, this.bare]) {
      sim.run(until);
      record.column(until);
    }
  }

  act(action: Action) {
    if (action.do !== 'set') this.touched = true;
    this.main.sim.act(action);
    if (action.do === 'breakers') return;
    this.guarded.sim.act(action);
    this.bare.sim.act(action);
  }

  /** Runs ahead without a pause, so that the first visitor finds paper with print on it. */
  warmUp(ms: number) {
    for (let until = this.now + ms; this.now < until; ) this.advance(until - this.now);
    this.main.record.lamps(this.now);
  }

  picture(): Picture {
    const { sim, record } = this.main;
    return {
      now: sim.now,
      breakers: sim.breakers,
      settings: sim.settings,
      touched: this.touched,
      plugged: byLink((id) => sim.plugged(id)),
      levers: byLink((id) => sim.breaker(id)),
      cut: byLink((id) => sim.cut(id)),
      owed: byLink((id) => sim.owed(id)),
      busy: byService((id) => sim.busy(id)),
      waiting: byService((id) => sim.waiting(id)),
      slow: byService((id) => sim.slowness(id)),
      lamps: record.lamps(sim.now),
    };
  }
}
