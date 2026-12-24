import { frontOf, linkOf, links, serviceOf, services, type LinkId, type ServiceId } from './graph';
import type { Action, Outcome, SimEvent } from './simulation';

/** Requests that finished in the same half second, and what the visitor did in it. */
export interface Column {
  served: number;
  degraded: number;
  failed: number;
  marks: Action[];
}

/** `idle`: nobody asked. For a service others lean on, `degraded` means that its answers are slow. */
export type Lamp = Outcome | 'idle';

export type LogEntry = { id: number; at: number } & (
  | { is: 'action'; action: Action }
  | { is: 'open' | 'closed' | 'probe'; link: LinkId }
  /** Probes that got no answer, counted in one line. */
  | { is: 'silent'; link: LinkId; times: number }
  | { is: 'failing'; service: ServiceId }
  | { is: 'settled'; link: LinkId; count: number }
  | { is: 'steady' }
);

type NewEntry = LogEntry extends infer One ? (One extends LogEntry ? Omit<One, 'id' | 'at'> : never) : never;

export const COLUMN_MS = 500;
/** Lamps speak for the last three seconds. */
const MEMORY = 3000;
/** One bad request in five changes a lamp. It changes back below one in twelve, so that it does not flicker. */
const ENOUGH = 0.2;
const PAST = 0.08;
const KEEP_COLUMNS = 240;
const KEEP_ENTRIES = 80;

const leaves = new Set<ServiceId>(['stock', 'payments', 'cache']);
const empty = (): Column => ({ served: 0, degraded: 0, failed: 0, marks: [] });

/** Turns the trace into what the panel shows: lamps, the printed strip, the totals and the log. */
export class Recorder {
  readonly totals = { served: 0, degraded: 0, failed: 0 };
  /** Printed columns. `first` is the number of the oldest one that is kept. */
  readonly columns: Column[] = [];
  first = 0;
  readonly log: LogEntry[] = [];
  private results: { at: number; service: ServiceId; lamp: Outcome }[] = [];
  private lit: Record<ServiceId, Lamp> = Object.fromEntries(services.map(({ id }) => [id, 'idle'])) as Record<ServiceId, Lamp>;
  private written: Record<LinkId, number> = Object.fromEntries(links.map(({ id }) => [id, 0])) as Record<LinkId, number>;
  private entries = 0;
  private troubled = false;

  hear(event: SimEvent) {
    if (event.is === 'finish') {
      this.totals[event.outcome] += 1;
      this.column(event.at)[event.outcome] += 1;
      this.note(event.at, 'gateway', event.outcome);
      this.note(event.at, frontOf[event.kind], event.outcome);
    } else if (event.is === 'answer') {
      const { to } = linkOf[event.link];
      if (leaves.has(to)) this.note(event.at, to, event.took > serviceOf[to].work * 3 ? 'degraded' : 'served');
    } else if (event.is === 'timeout' || event.is === 'refuse') {
      const { to } = linkOf[event.link];
      if (leaves.has(to)) this.note(event.at, to, 'failed');
    } else if (event.is === 'action') {
      this.column(event.at).marks.push(event.action);
      this.write(event.at, { is: 'action', action: event.action });
    } else if (event.is === 'breaker') this.lever(event);
    else if (event.is === 'owe') this.written[event.link] += 1;
    else if (event.is === 'settle' && event.left === 0) {
      this.write(event.at, { is: 'settled', link: event.link, count: this.written[event.link] });
      this.written[event.link] = 0;
    }
  }

  /** Brings the lamps up to date. Called with the clock, because silence changes them too. */
  lamps(now: number): Record<ServiceId, Lamp> {
    this.forget(now);
    const count = Object.fromEntries(services.map(({ id }) => [id, { all: 0, degraded: 0, failed: 0, served: 0 }])) as Record<ServiceId, Record<Outcome | 'all', number>>;
    for (const { service, lamp } of this.results) {
      count[service].all += 1;
      count[service][lamp] += 1;
    }
    const next = { ...this.lit };
    for (const { id } of services) {
      const { all, failed, degraded } = count[id];
      const was = this.lit[id];
      const bad = failed / all >= (was === 'failed' ? PAST : ENOUGH);
      const short = (failed + degraded) / all >= (was === 'degraded' || was === 'failed' ? PAST : ENOUGH);
      next[id] = all === 0 ? 'idle' : bad ? 'failed' : short ? 'degraded' : 'served';
      if (next[id] === 'failed' && was !== 'failed' && !leaves.has(id) && id !== 'gateway') this.write(now, { is: 'failing', service: id });
    }
    this.lit = next;
    const well = services.every(({ id }) => next[id] === 'served');
    if (well && this.troubled) this.write(now, { is: 'steady' });
    this.troubled = services.some(({ id }) => next[id] === 'failed' || next[id] === 'degraded') || (this.troubled && !well);
    return next;
  }

  /** Totals of the last `seconds`, from the printed columns. */
  recent(now: number, seconds: number) {
    const from = Math.floor((now - seconds * 1000) / COLUMN_MS) + 1;
    const sum = { served: 0, degraded: 0, failed: 0 };
    for (let i = Math.max(0, from - this.first); i < this.columns.length; i += 1) {
      const column = this.columns[i]!;
      sum.served += column.served;
      sum.degraded += column.degraded;
      sum.failed += column.failed;
    }
    return sum;
  }

  /** The column for a moment. Quiet half seconds are printed too, as blank paper. */
  column(at: number): Column {
    const number = Math.floor(at / COLUMN_MS);
    while (this.first + this.columns.length <= number) this.columns.push(empty());
    while (this.columns.length > KEEP_COLUMNS) {
      this.columns.shift();
      this.first += 1;
    }
    return this.columns[number - this.first] ?? empty();
  }

  /** Forgets on the way in: the lamps of the shadow runs are never read, and their results must not pile up. */
  private note(at: number, service: ServiceId, lamp: Outcome) {
    this.forget(at);
    this.results.push({ at, service, lamp });
  }

  private forget(now: number) {
    const old = this.results.findIndex(({ at }) => at > now - MEMORY);
    this.results.splice(0, old < 0 ? this.results.length : old);
  }

  private lever({ at, link, from, to }: Extract<SimEvent, { is: 'breaker' }>) {
    const last = this.log[0];
    if (to === 'half-open') {
      if (last?.is !== 'silent' || last.link !== link) this.write(at, { is: 'probe', link });
    } else if (from === 'half-open' && to === 'open') {
      // The breaker keeps trying every few seconds. The log says so once and counts.
      if (last?.is === 'silent' && last.link === link) this.log[0] = { ...last, at, times: last.times + 1 };
      else {
        if (last?.is === 'probe' && last.link === link) this.log.shift();
        this.write(at, { is: 'silent', link, times: 1 });
      }
    } else this.write(at, { is: to, link });
  }

  /** Newest first. */
  private write(at: number, entry: NewEntry) {
    this.log.unshift({ ...entry, id: (this.entries += 1), at } as LogEntry);
    if (this.log.length > KEEP_ENTRIES) this.log.pop();
  }
}
