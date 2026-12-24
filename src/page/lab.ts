import type { Recorder } from '../engine/recorder';
import { Session, type Picture } from '../engine/session';
import { usual, type Action, type Settings, type SimEvent } from '../engine/simulation';

/** What the page shows, taken from the session a few times a second. */
export interface Snapshot {
  picture: Picture;
  recent: Recorder['totals'];
  totals: Recorder['totals'];
  guarded: Recorder['totals'];
  bare: Recorder['totals'];
  log: Recorder['log'];
  running: boolean;
  speed: number;
  /** How far the paper tags have led this visitor: 0 to pull the cable, 1 to the master switch, 2 done. */
  guided: 0 | 1 | 2;
}

type Frame = (dt: number, session: Session) => void;

const SHOW_EVERY = 0.12;
/** The panel was already running when the visitor came in. A torn strip starts from nothing. */
const WARM_UP = 14_000;
const KEY = 'meshpanel';

interface Saved {
  settings: Settings;
  guided: Snapshot['guided'];
}

/** The choices behind each setting. What comes out of storage has to be one of them. */
export const choices = {
  rate: [10, 15, 20, 25, 30],
  timeout: [250, 500, 750, 1000, 1500],
  retry: [true, false],
  trips: [3, 5, 8],
  cooldown: [2000, 4000, 8000],
} as const;

export function readSaved(text: string | null): Saved {
  const saved: Saved = { settings: { ...usual }, guided: 0 };
  try {
    const found = JSON.parse(text ?? '') as { settings?: Record<string, unknown>; guided?: unknown };
    for (const key of Object.keys(choices) as (keyof typeof choices)[]) {
      const value = found.settings?.[key];
      if ((choices[key] as readonly unknown[]).includes(value)) Object.assign(saved.settings, { [key]: value });
    }
    if (found.guided === 1 || found.guided === 2) saved.guided = found.guided;
  } catch {
    // Nothing saved, or not by this version. The usual settings are a good start.
  }
  return saved;
}

function load(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

/** The running panel as a store: it owns the clock, and React reads snapshots of it. */
export class Lab {
  private saved = readSaved(load());
  private session = this.begin();
  private readers = new Set<() => void>();
  private frames = new Set<Frame>();
  private ears = new Set<(event: SimEvent) => void>();
  private running = true;
  private speed = 1;
  private request = 0;
  private last = 0;
  private since = 0;
  private shown: Snapshot;

  constructor() {
    this.session.warmUp(WARM_UP);
    this.shown = this.take();
  }

  private begin() {
    return new Session(this.saved.settings, (event) => this.ears.forEach((ear) => ear(event)));
  }

  private take(): Snapshot {
    const { main, guarded, bare } = this.session;
    return {
      picture: this.session.picture(),
      recent: main.record.recent(this.session.now, 10),
      totals: { ...main.record.totals },
      guarded: { ...guarded.record.totals },
      bare: { ...bare.record.totals },
      log: [...main.record.log],
      running: this.running,
      speed: this.speed,
      guided: this.saved.guided,
    };
  }

  private publish() {
    this.shown = this.take();
    this.since = 0;
    this.readers.forEach((read) => read());
  }

  subscribe = (read: () => void) => {
    this.readers.add(read);
    if (this.readers.size === 1) this.start();
    return () => {
      this.readers.delete(read);
      if (this.readers.size === 0) cancelAnimationFrame(this.request);
    };
  };
  snapshot = () => this.shown;

  private start() {
    this.last = performance.now();
    const tick = (time: number) => {
      this.request = requestAnimationFrame(tick);
      const dt = Math.max(0, Math.min(0.25, (time - this.last) / 1000));
      this.last = time;
      if (this.running) this.session.advance(dt * 1000 * this.speed);
      this.frames.forEach((frame) => frame(dt, this.session));
      this.since += dt;
      if (this.running && this.since > SHOW_EVERY) this.publish();
    };
    this.request = requestAnimationFrame(tick);
  }

  onFrame(frame: Frame) {
    this.frames.add(frame);
    return () => void this.frames.delete(frame);
  }
  onEvent(ear: (event: SimEvent) => void) {
    this.ears.add(ear);
    return () => void this.ears.delete(ear);
  }
  /** The two shadow runs, for the comparison. */
  shadows() {
    const { guarded, bare, main, now } = this.session;
    return { guarded: guarded.record, bare: bare.record, now, rate: main.sim.settings.rate };
  }

  act(action: Action) {
    this.session.act(action);
    if (action.do === 'set') this.save({ settings: action.settings });
    if (action.do === 'pull' && this.saved.guided === 0) this.save({ guided: 1 });
    if (action.do === 'breakers' && !action.on) this.save({ guided: 2 });
    // The visitor just did something, and a paused clock would look broken.
    this.running = true;
    this.publish();
  }

  private save(part: Partial<Saved>) {
    this.saved = { ...this.saved, ...part };
    try {
      localStorage.setItem(KEY, JSON.stringify(this.saved));
    } catch {
      // Storage is full or blocked. The panel works without it.
    }
  }

  /** A new strip: the same traffic from the start, every cable in, every breaker on. */
  tear() {
    this.session = this.begin();
    this.running = true;
    this.publish();
  }

  pause(on: boolean) {
    this.running = !on;
    this.publish();
  }

  setSpeed(speed: number) {
    this.speed = speed;
    this.publish();
  }
}
