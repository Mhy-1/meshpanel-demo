export type BreakerState = 'closed' | 'open' | 'half-open';

export interface BreakerRules {
  /** Failures among the last `WINDOW` calls that open the breaker. */
  trips: number;
  /** How long it stays open before one call may try again, in milliseconds. */
  cooldown: number;
}

/**
 * The window counts calls, not seconds. A window of ten seconds would hold some sixty good calls when a
 * service disappears, and the breaker would need as many bad ones before it noticed.
 */
export const WINDOW = 10;

/**
 * One breaker guards one cable. It moves closed to open, open to half-open, and half-open to closed or open,
 * and in no other way, also when a hand is on the lever.
 */
export class Breaker {
  state: BreakerState = 'closed';
  private recent: boolean[] = [];
  private reopensAt = 0;
  private probing = false;

  constructor(
    private rules: BreakerRules,
    private moved: (from: BreakerState, to: BreakerState) => void,
  ) {}

  /** Whether a call may leave now, and whether it is the single probe. */
  ask(now: number): 'go' | 'probe' | 'no' {
    if (this.state === 'closed') return 'go';
    if (this.state === 'open' && now >= this.reopensAt) this.move('half-open');
    if (this.state === 'half-open' && !this.probing) {
      this.probing = true;
      return 'probe';
    }
    return 'no';
  }

  /** The result of a call it let through. */
  hear(ok: boolean, probe: boolean, now: number) {
    if (probe) {
      this.probing = false;
      if (this.state !== 'half-open') return;
      if (ok) this.move('closed');
      else this.open(now);
      return;
    }
    // Calls that left before the breaker opened come back late. They say nothing new.
    if (this.state !== 'closed') return;
    this.recent.push(ok);
    if (this.recent.length > WINDOW) this.recent.shift();
    if (this.recent.filter((one) => !one).length >= this.rules.trips) this.open(now);
  }

  /** The lever pushed down by hand. */
  trip(now: number) {
    if (this.state === 'closed') this.open(now);
  }

  /** The lever pushed up by hand: an open breaker lets one call try at once. */
  tryNow() {
    if (this.state === 'open') this.move('half-open');
  }

  private open(now: number) {
    this.reopensAt = now + this.rules.cooldown;
    this.move('open');
  }

  private move(to: BreakerState) {
    const from = this.state;
    this.state = to;
    this.recent = [];
    this.moved(from, to);
  }
}
