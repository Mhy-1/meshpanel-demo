import { links, type LinkId } from '../engine/graph';
import type { Session } from '../engine/session';
import type { Action, SimEvent } from '../engine/simulation';
import { Cords } from './cords';
import type { PanelLayout } from './layout';
import type { PlateWords } from './lettering';
import type { PanelState, TagText } from './scene/scene';
import { rowsFor, Strip, type StripWords } from './strip';
import { project, reach, type Point } from './view';

/** What draws the panel: the 3D scene, or the still picture with its parts drawn on top. */
export interface PanelView {
  set(state: PanelState): void;
  pulse(id: LinkId, reaches: boolean): void;
  hang(tag: TagText | null, size: { w: number; h: number }): void;
  tear(calm: boolean): void;
  jump(): void;
  resize(size: { width: number; height: number }, stage: { left: number; top: number; width: number }, ratio: number): void;
  frame(dt: number, now: { moved: boolean; turn: number; ink: boolean; calm: boolean }): void;
  dispose(): void;
}

export interface Hosts {
  /** The whole first screen. The canvas fills it, so that a plug in the hand is never cut off. */
  room: HTMLElement;
  /** The part of it that the layout frames. */
  stage: HTMLElement;
  canvas: HTMLCanvasElement;
  drawn: HTMLElement;
}

/** More pixels than this cost frames and show nothing new. */
const MOST_PIXELS = 7_000_000;
const INVITE = { times: 3, every: 3.4 };
/** Distance from the plate at which a hand holds a plug. */
const HAND = 0.62;

/**
 * Runs the panel between React and the drawing: moves the cables, prints the paper, and keeps the buttons
 * over the plugs. It knows both views only by what they have in common.
 */
export class PanelDriver {
  readonly cords: Cords;
  private strip: Strip;
  private view: PanelView | null = null;
  /** Kept behind the 3D scene, in case that has to go. */
  private drawing: PanelView | null = null;
  private state: PanelState | null = null;
  private tag: TagText | null = null;
  private observer: ResizeObserver;
  private width = 1;
  private ratio = Math.min(devicePixelRatio, 2.5);
  private grips = new Map<LinkId, HTMLElement>();
  private slow = 0;
  private gone = false;
  private fresh = true;
  private invited = 0;
  /** Where the simulation was at the last frame. It stands still while the page is paused. */
  private clock = 0;

  constructor(
    private hosts: Hosts,
    readonly layout: PanelLayout,
    private words: PlateWords,
    marks: StripWords,
    private calm: boolean,
    unplugged: readonly LinkId[],
    private told: { shown: (view: 'live' | 'drawn') => void; seated: (link: LinkId) => void },
  ) {
    this.cords = new Cords(layout, unplugged);
    this.cords.seated = told.seated;
    const { paper, kind, mirrored } = layout;
    this.strip = new Strip({ length: paper.to - paper.from + paper.free, height: paper.h }, kind === 'wide' ? 230 : 300, marks, mirrored);
    this.observer = new ResizeObserver(() => this.measure());
    this.observer.observe(hosts.stage);
    this.observer.observe(hosts.room);
    void this.open();
  }

  /** The drawn panel is the first one to see. The 3D code follows after the page is usable, and takes its place. */
  private async open() {
    await Promise.all([loadLettering(this.layout.mirrored), this.cords.settle()]);
    const { Drawing } = await import('./drawing/drawing');
    if (this.gone) return;
    this.show(new Drawing(this.hosts.drawn, this.layout, this.cords, this.words, this.strip), 'drawn');
    if (!hasGraphics()) return;
    try {
      const { PanelScene } = await import('./scene/scene');
      if (this.gone) return;
      const { canvas } = this.hosts;
      const scene = new PanelScene(canvas, this.layout, this.cords, this.words, this.strip);
      await scene.ready();
      if (this.gone) {
        scene.dispose();
        return;
      }
      this.drawing = this.view;
      this.show(scene, 'live');
      canvas.addEventListener('webglcontextlost', this.fallBack);
    } catch {
      // The part did not load, or the graphics gave up while starting. The drawn panel stays.
      if (this.drawing) this.fallBack();
    }
  }

  private fallBack = () => {
    if (this.gone || !this.drawing) return;
    this.hosts.canvas.removeEventListener('webglcontextlost', this.fallBack);
    graphics = false;
    if (this.view !== this.drawing) this.view?.dispose();
    this.show(this.drawing, 'drawn');
    this.drawing = null;
  };

  private show(view: PanelView, how: 'live' | 'drawn') {
    this.view = view;
    this.fresh = true;
    this.measure();
    if (this.state) view.set(this.state);
    view.jump();
    view.hang(this.tag, this.tagSize());
    this.told.shown(how);
  }

  private measure() {
    const { room, stage } = this.hosts;
    const box = stage.getBoundingClientRect();
    const around = room.getBoundingClientRect();
    this.width = box.width;
    const ratio = Math.min(this.ratio, Math.sqrt(MOST_PIXELS / Math.max(1, around.width * around.height)));
    this.view?.resize({ width: around.width, height: around.height }, { left: box.left - around.left, top: box.top - around.top, width: box.width }, ratio);
    this.placeGrips();
  }

  set(state: PanelState) {
    this.state = state;
    this.view?.set(state);
  }

  setRate(rate: number) {
    this.strip.rows = rowsFor(rate);
  }

  hang(tag: TagText | null) {
    if (tag?.on === this.tag?.on) return;
    this.tag = tag;
    this.invited = 0;
    this.view?.hang(tag, this.tagSize());
  }

  private tagSize() {
    const wide = this.layout.kind === 'wide';
    if (this.tag?.on === 'switch') return wide ? { w: 1.02, h: 0.74 } : { w: 0.84, h: 0.6 };
    return wide ? { w: 0.72, h: 0.86 } : { w: 0.5, h: 0.58 };
  }

  hear(event: SimEvent) {
    if (event.is === 'action') this.follow(event.action);
    if (event.is === 'call' && !this.calm) this.view?.pulse(event.link, event.reaches);
  }

  /** Moves the cable that the visitor moved from elsewhere. A plug in the hand is already where it belongs. */
  private follow(action: Action) {
    if ((action.do !== 'pull' && action.do !== 'plug') || this.cords.all[action.link].hold === 'hand') return;
    this.cords[action.do](action.link);
  }

  /** The strip is torn off, and every cable goes back in. */
  tear() {
    this.view?.tear(this.calm);
    for (const { id } of links) this.cords.plug(id);
  }

  /** One frame. `dt` is wall time in seconds, whatever speed the simulation runs at. */
  frame(dt: number, session: Session) {
    if (session.now !== this.clock) this.invite(dt);
    this.clock = session.now;
    if (!this.view) return;
    const moved = this.cords.step(dt) || this.fresh;
    if (moved && this.calm) this.cords.rest();
    if (moved) this.placeGrips();
    const ink = this.strip.print(session.main.record, session.now) || this.fresh;
    const turn = this.strip.turn(this.calm ? Math.floor(session.now / 500) * 500 : session.now);
    this.view.frame(dt, { moved, turn, ink, calm: this.calm });
    this.fresh = false;
    this.watch(dt);
  }

  /** Fewer pixels first, then the still picture, if the frames keep coming late. */
  private watch(dt: number) {
    if (dt >= 0.25) return;
    this.slow = Math.max(0, this.slow + (dt > 0.034 ? 1 : -0.5));
    if (this.slow < 50) return;
    this.slow = 0;
    if (this.ratio > 1) {
      this.ratio = 1;
      this.measure();
    } else this.fallBack();
  }

  /** While the tag says "pull me", the plug itself gives a little, three times. After that the tag has said enough. */
  private invite(dt: number) {
    if (this.tag?.on !== 'cable' || this.calm || this.invited > INVITE.times * INVITE.every) return;
    this.invited += dt;
    const beat = this.invited % INVITE.every;
    const gives = (beat > 1.6 && beat < 1.76) || (beat > 1.9 && beat < 2.06);
    this.cords.lean('checkout-payments', gives ? 0.13 : 0);
  }

  /** The button of a plug, kept over the plug wherever it lies. */
  grip(id: LinkId, element: HTMLElement | null) {
    if (element) this.grips.set(id, element);
    else this.grips.delete(id);
  }

  private placeGrips() {
    for (const [id, element] of this.grips) {
      const { rope } = this.cords.all[id];
      const nose = rope.points[rope.nose]!;
      const back = rope.points[rope.back]!;
      const at = project(this.layout, { x: (nose.x + back.x) / 2, y: (nose.y + back.y) / 2, z: (nose.z + back.z) / 2 }, this.width);
      element.style.transform = `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px) translate(-50%, -50%)`;
    }
  }

  /** Where the pointer is, in the room, at the depth of a hand. */
  private under(event: { clientX: number; clientY: number }): Point {
    const box = this.hosts.stage.getBoundingClientRect();
    const at = reach(this.layout, event.clientX - box.left, event.clientY - box.top, this.width, HAND + 0.5);
    // The pointer holds the middle of the plug, not its nose. And the desk is solid.
    return { x: at.x, y: Math.max(0.3, at.y), z: at.z - 0.5 };
  }

  hover(id: LinkId, on: boolean) {
    if (!this.calm) this.cords.lean(id, on ? 0.07 : 0);
  }
  grab(id: LinkId) {
    this.cords.grab(id);
  }
  /** Returns whether the plug still makes contact. */
  drag(id: LinkId, event: { clientX: number; clientY: number }): boolean {
    return this.cords.drag(id, this.under(event));
  }
  release(id: LinkId): boolean {
    return this.cords.release(id);
  }

  dispose() {
    this.gone = true;
    this.observer.disconnect();
    this.hosts.canvas.removeEventListener('webglcontextlost', this.fallBack);
    this.view?.dispose();
    if (this.drawing !== this.view) this.drawing?.dispose();
    this.view = null;
  }
}

let graphics: boolean | undefined;
/** Without a graphics chip, WebGL is computed by the processor and stops the page for seconds. */
function hasGraphics(): boolean {
  if (graphics !== undefined) return graphics;
  const gl = document.createElement('canvas').getContext('webgl2', { failIfMajorPerformanceCaveat: true });
  if (!gl) return (graphics = false);
  let name = String(gl.getParameter(gl.RENDERER));
  // Chrome and Safari give the chip's name only through an extension. Firefox says it here.
  const info = name === 'WebKit WebGL' ? gl.getExtension('WEBGL_debug_renderer_info') : null;
  if (info) name = String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL));
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return (graphics = !/swiftshader|llvmpipe|softpipe|basic render|software/i.test(name));
}

/** A canvas does not wait for typefaces, so they are fetched before anything is printed. */
async function loadLettering(arabic: boolean) {
  const wanted = ['600 20px "Panel Silk"', '600 20px "Panel Hand"'].map((face) => document.fonts.load(face));
  if (arabic) wanted.push(document.fonts.load('600 20px "Panel Arabic"', 'اب'), document.fonts.load('600 20px "Panel Hand"', 'اب'));
  await Promise.allSettled(wanted);
}
