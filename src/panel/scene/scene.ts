import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DirectionalLight,
  Group,
  InstancedMesh,
  LinearFilter,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  NeutralToneMapping,
  Object3D,
  PCFShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  PMREMGenerator,
  Quaternion,
  Scene,
  ShaderMaterial,
  ShadowMaterial,
  SRGBColorSpace,
  Vector2,
  Vector3,
  WebGLRenderer,
  type CanvasTexture,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { links, services, type LinkId, type ServiceId } from '../../engine/graph';
import type { Picture } from '../../engine/session';
import { CABLE, PLUG, type Cords } from '../cords';
import { COLUMN, type Strip } from '../strip';
import { LAMP_STEP, type PanelLayout } from '../layout';
import { drawDial, drawLettering, KNOB, LAMPS, METER, type PlateWords } from '../lettering';
import { eye, plateToWorld, type Point } from '../view';
import { CableMesh, PULSES } from './cable';
import { makeMaterials, PLATE, type Materials } from './materials';
import { lowerFlag, makeCase, makeHead, makeJack, makeKnob, makeLamp, makeLever, makeMaster, makePlate, makePlug, makeScrew } from './parts';
import { canvas, drawGlow, toTexture } from './surfaces';
import { Tag } from './tag';

/** What the hardware shows. It is read from the engine, so a lever cannot be down while its breaker is closed. */
export interface PanelState extends Pick<Picture, 'levers' | 'lamps' | 'busy' | 'breakers'> {
  /** The service the knob is turned to, how far it is turned (0 to 1), and what the display says. */
  knob: { service: ServiceId; turn: number; name: string; value: string };
}

export interface TagText {
  lines: readonly [string, string];
  /** Tied to the blue cable, or to the master switch. */
  on: 'cable' | 'switch';
}

/** The rocker leans in at the side that is on. */
const ROCK = -0.24;
const LEVER = { closed: -0.62, 'half-open': 0, open: 0.62 };
const SHADOW = '#6e1500';

/** A value that moves to its target like something with weight. */
class Spring {
  velocity = 0;
  target: number;
  constructor(
    public value: number,
    private stiffness: number,
    private damping: number,
  ) {
    this.target = value;
  }
  step(dt: number): boolean {
    if (this.value === this.target && this.velocity === 0) return false;
    this.velocity += ((this.target - this.value) * this.stiffness - this.velocity * this.damping) * dt;
    this.value += this.velocity * dt;
    if (Math.abs(this.target - this.value) < 0.0008 && Math.abs(this.velocity) < 0.006) this.jump();
    return true;
  }
  jump() {
    this.value = this.target;
    this.velocity = 0;
  }
}

/** The studio the panel stands in: soft lamps above and to the start side, and the orange desk below. */
function studio(side: number, around: number): Scene {
  const room = new Scene();
  room.background = new Color(around, around * 0.985, around * 0.955);
  const glow = (color: Color, w: number, h: number, at: [number, number, number]) => {
    const sheet = new Mesh(new PlaneGeometry(w, h), new MeshBasicMaterial({ color, side: 2 }));
    sheet.position.set(...at);
    sheet.lookAt(0, 0, 0);
    room.add(sheet);
  };
  const white = (strength: number) => new Color(strength, strength * 0.995, strength * 0.98);
  glow(new Color(0.62, 0.2, 0.08), 30, 30, [0, -5, 0]);
  glow(white(9), 6, 4, [-5 * side, 7, 3]);
  glow(white(5), 2.5, 7, [-9 * side, 2.5, 2]);
  glow(white(3.2), 9, 1.4, [2 * side, 5, 9]);
  glow(white(4), 1.2, 6, [9 * side, 3, 0]);
  return room;
}

interface Pulse {
  cable: CableMesh;
  slot: number;
  age: number;
  lasts: number;
  reaches: boolean;
}

export class PanelScene {
  private renderer: WebGLRenderer;
  private scene = new Scene();
  private camera: PerspectiveCamera;
  private plate = new Group();
  private materials: Materials;
  private lamps = {} as Record<ServiceId, MeshStandardMaterial[]>;
  private pilots = {} as Record<ServiceId, MeshStandardMaterial>;
  private meters = {} as Record<ServiceId, InstancedMesh>;
  private levers = {} as Record<LinkId, { arm: Object3D; flag: Object3D; spring: Spring }>;
  private plugs = {} as Record<LinkId, { near: Object3D; far: Object3D }>;
  private cables = {} as Record<LinkId, CableMesh>;
  private pulses: Pulse[] = [];
  private knob!: { turning: Object3D; spring: Spring };
  private master!: { rocker: Object3D; spring: Spring };
  private dial!: { pen: CanvasRenderingContext2D; texture: CanvasTexture; shows: string };
  private paper!: { mesh: Mesh<BufferGeometry, MeshStandardMaterial>; texture: CanvasTexture; out: number };
  private torn: { mesh: Mesh<BufferGeometry, MeshStandardMaterial>; age: number }[] = [];
  private tag: { made: Tag; on: TagText['on'] } | null = null;
  private soft = toTexture(drawGlow(), { color: false });
  private shown = '';
  /** Something other than the paper and the pulses changed, so the shadows have to be drawn again. */
  private stirred = true;
  private changed = true;

  constructor(
    element: HTMLCanvasElement,
    private layout: PanelLayout,
    private cords: Cords,
    words: PlateWords,
    private strip: Strip,
    /** Leaves out every part that moves or is printed. For the still picture that lies under the drawn version. */
    private bare = false,
  ) {
    this.renderer = new WebGLRenderer({ canvas: element, antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = NeutralToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.camera = new PerspectiveCamera(layout.camera.fov, layout.aspect, 1, 80);
    this.materials = makeMaterials();

    const side = layout.mirrored ? -1 : 1;
    const pmrem = new PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(studio(side, 0.64), 0.03).texture;
    // Metal is only as good as the dark it reflects, so it gets a darker room of its own.
    const dark = pmrem.fromScene(studio(side, 0.07), 0.02).texture;
    for (const metal of [this.materials.steel, this.materials.satin, this.materials.brass]) metal.envMap = dark;
    this.scene.environmentIntensity = 0.62;
    pmrem.dispose();

    this.aim();
    this.light(side);
    this.build(words);
    this.floor();
    this.scene.add(this.plate);
    if (bare) this.undress();
  }

  /** Compiles the shaders without holding up the page. */
  async ready() {
    await this.renderer.compileAsync(this.scene, this.camera);
  }

  private undress() {
    for (const { id } of links) {
      const { arm, flag } = this.levers[id];
      const { near, far } = this.plugs[id];
      for (const part of [arm, flag, near, far, this.cables[id].mesh]) part.visible = false;
    }
    for (const part of [this.master.rocker, this.paper.mesh, this.knob.turning.children.at(-1)!]) part.visible = false;
  }

  private aim() {
    const { x, y, z } = eye(this.layout);
    this.camera.position.set(x, y, z);
    this.camera.lookAt(...this.layout.camera.look);
  }

  private light(side: number) {
    const { w, h, lift } = this.layout.plate;
    const reach = Math.max(w, h) * 0.62 + 1;
    // Four lamps close together: a shadow is sharp where a cable touches the plate and soft where it hangs free.
    const lamps = 5;
    for (let i = 0; i < lamps; i += 1) {
      const angle = (i / lamps) * Math.PI * 2 + 0.5;
      const lamp = new DirectionalLight(0xffffff, 2.35 / lamps);
      lamp.position.set((-6.6 + Math.cos(angle) * 1.5) * side, 16 + Math.sin(angle) * 1.2, 9.4);
      lamp.target.position.set(0, lift + h * 0.35, 0);
      lamp.castShadow = true;
      lamp.shadow.mapSize.set(2048, 2048);
      lamp.shadow.radius = 6;
      lamp.shadow.bias = -0.0004;
      lamp.shadow.normalBias = 0.012;
      const view = lamp.shadow.camera;
      view.left = -reach;
      view.right = reach;
      view.top = view.right * 0.72;
      view.bottom = -view.top;
      view.near = 4;
      view.far = 34;
      this.scene.add(lamp, lamp.target);
    }
  }

  private build(words: PlateWords) {
    const { layout, plate, materials } = this;
    const { w, h, lift, lean } = layout.plate;
    plate.position.y = lift;
    plate.rotation.x = -lean;
    const seat = <T extends Object3D>(part: T, x: number, y: number, z = 0): T => {
      part.position.set(x - w / 2, h - y, z);
      plate.add(part);
      return part;
    };

    materials.plate.map = this.print(words);
    materials.plate.color.set('#ffffff');
    plate.add(makePlate(layout, materials), makeCase(layout, materials));
    layout.screws.forEach(({ x, y }, i) => seat(makeScrew(materials, i * 0.7 + 0.2), x, y));

    for (const { id, workers } of services) {
      const cell = layout.cells[id];
      const ahead = layout.mirrored ? -1 : 1;
      this.lamps[id] = [0, 1, 2].map((i) => {
        const lens = new MeshStandardMaterial({ roughness: 0.22, color: LENS[i]!.off, emissive: LENS[i]!.on, emissiveIntensity: 0 });
        seat(makeLamp(materials, lens), cell.lamps.x + ahead * i * LAMP_STEP, cell.lamps.y);
        seat(this.halo(LENS[i]!.on, lens), cell.lamps.x + ahead * i * LAMP_STEP, cell.lamps.y, 0.002);
        return lens;
      });
      const pilot = new MeshStandardMaterial({ roughness: 0.22, color: '#4a2415', emissive: '#ff5a1f', emissiveIntensity: 0 });
      this.pilots[id] = pilot;
      seat(makeLamp(materials, pilot), cell.pilot.x, cell.pilot.y);
      this.meters[id] = this.meter(cell.meter.x, cell.meter.y, cell.meter.w, workers, seat);
    }

    links.forEach(({ id }, i) => {
      const { out, in: into, lever, cloth, length } = layout.cords[id];
      seat(makeJack(materials, 0.1 + i * 0.37), out.x, out.y);
      seat(makeJack(materials, 0.4 + i * 0.29), into.x, into.y);
      const { group, arm, flag } = makeLever(materials);
      seat(group, lever.x, lever.y);
      this.levers[id] = { arm, flag, spring: new Spring(LEVER.closed, 900, 26) };
      const body = materials.body(cloth);
      const near = makePlug(materials, body, PLUG.length);
      const far = makePlug(materials, body, PLUG.length);
      this.plugs[id] = { near, far };
      const cable = new CableMesh(materials.sleeve(cloth), CABLE, length);
      this.cables[id] = cable;
      this.scene.add(near, far, cable.mesh);
    });

    const knob = makeKnob(layout.knob.r, materials);
    seat(knob.group, layout.knob.x, layout.knob.y);
    this.knob = { turning: knob.turning, spring: new Spring(KNOB.from, 260, 24) };

    const master = makeMaster(layout.master.w, layout.master.h, materials);
    seat(master.group, layout.master.x + layout.master.w / 2, layout.master.y + layout.master.h / 2);
    this.master = { rocker: master.rocker, spring: new Spring(ROCK, 700, 30) };

    const { head } = layout;
    seat(makeHead(head.w, head.h, materials, layout.mirrored ? -1 : 1, this.badge(head.w - 0.16, head.h - 0.16)), head.x + head.w / 2, head.y + head.h / 2);
    this.dial = this.display(seat);
    this.paper = this.roll();
  }

  /** The plate's own picture: warm white, darker where parts stand on it, and the lettering. */
  private print(words: PlateWords) {
    const { layout } = this;
    const { w, h } = layout.plate;
    const scale = layout.kind === 'wide' ? 300 : 420;
    const [made, pen] = canvas(Math.round(w * scale), Math.round(h * scale));
    pen.fillStyle = PLATE;
    pen.fillRect(0, 0, made.width, made.height);
    const shade = (x: number, y: number, r: number, dark: number) => {
      const soft = pen.createRadialGradient(x * scale, y * scale, r * 0.55 * scale, x * scale, y * scale, r * scale);
      soft.addColorStop(0, `rgba(74, 40, 20, ${dark})`);
      soft.addColorStop(1, 'rgba(74, 40, 20, 0)');
      pen.fillStyle = soft;
      pen.fillRect((x - r) * scale, (y - r) * scale, r * 2 * scale, r * 2 * scale);
    };
    for (const cord of Object.values(layout.cords)) {
      shade(cord.out.x, cord.out.y, 0.27, 0.42);
      shade(cord.in.x, cord.in.y, 0.27, 0.42);
    }
    shade(layout.knob.x, layout.knob.y + 0.02, layout.knob.r + 0.2, 0.5);
    for (const { x, y } of layout.screws) shade(x, y, 0.14, 0.4);
    // The lamp stands above the start corner, so the far corner gets a little less of it.
    const fall = pen.createLinearGradient(layout.mirrored ? made.width : 0, 0, layout.mirrored ? 0 : made.width, made.height * 2.2);
    fall.addColorStop(0, 'rgba(255, 255, 255, 0.2)');
    fall.addColorStop(0.35, 'rgba(110, 90, 76, 0)');
    fall.addColorStop(1, 'rgba(110, 90, 76, 0.24)');
    pen.fillStyle = fall;
    pen.fillRect(0, 0, made.width, made.height);
    if (!this.bare) drawLettering(pen, layout, words, scale);
    const texture = toTexture(made);
    texture.repeat.set(1 / w, 1 / h);
    return texture;
  }

  /** What is printed on the recorder. */
  private badge(w: number, h: number) {
    const scale = 420;
    const [made, pen] = canvas(Math.round(w * scale), Math.round(h * scale));
    pen.scale(scale, scale);
    pen.fillStyle = '#f4efe5';
    pen.font = `700 ${w * 0.145}px "Panel Silk"`;
    pen.textBaseline = 'alphabetic';
    pen.textAlign = this.layout.mirrored ? 'right' : 'left';
    if (!this.bare) pen.fillText('MeshPanel', this.layout.mirrored ? w - 0.06 : 0.06, h - 0.08);
    return new MeshBasicMaterial({ map: toTexture(made), transparent: true, toneMapped: false });
  }

  private meter(x: number, y: number, w: number, workers: number, seat: (part: Object3D, x: number, y: number) => unknown) {
    const { materials } = this;
    const frame = new Mesh(new RoundedBoxGeometry(w, 0.135, 0.03, 3, 0.014), materials.black);
    frame.receiveShadow = true;
    seat(frame, x + w / 2, y);
    const gap = 0.02;
    const cell = (w - 0.05 - gap * (workers - 1)) / workers;
    const mesh = new InstancedMesh(new RoundedBoxGeometry(cell, 0.075, 0.012, 2, 0.005), new MeshBasicMaterial({ toneMapped: false }), workers);
    const at = new Matrix4();
    for (let i = 0; i < workers; i += 1) {
      const place = layoutStart(this.layout.mirrored, i, workers);
      mesh.setMatrixAt(i, at.makeTranslation(-w / 2 + 0.025 + cell / 2 + place * (cell + gap), 0, 0.02));
      mesh.setColorAt(i, CELL.idle);
    }
    seat(mesh, x + w / 2, y);
    return mesh;
  }

  /** The small window that says what the knob does. */
  private display(seat: (part: Object3D, x: number, y: number) => unknown) {
    const { dial } = this.layout;
    const frame = new Mesh(new RoundedBoxGeometry(dial.w, dial.h, 0.05, 4, 0.024), this.materials.black);
    frame.receiveShadow = true;
    seat(frame, dial.x + dial.w / 2, dial.y + dial.h / 2);
    const scale = 420;
    const [made, pen] = canvas(Math.round((dial.w - 0.08) * scale), Math.round((dial.h - 0.08) * scale));
    pen.scale(scale, scale);
    const texture = toTexture(made);
    const glass = new Mesh(new PlaneGeometry(dial.w - 0.08, dial.h - 0.08), new MeshBasicMaterial({ map: texture, transparent: true, toneMapped: false }));
    glass.position.z = 0.026;
    frame.add(glass);
    return { pen, texture, shows: '' };
  }

  private showDial(name: string, value: string) {
    const { dial } = this;
    if (dial.shows === name + value) return;
    dial.shows = name + value;
    drawDial(dial.pen, this.layout, name, value);
    dial.texture.needsUpdate = true;
  }

  /** Light that a lit lamp throws on the plate around it. */
  private halo(color: string, lens: MeshStandardMaterial) {
    const glow = new Mesh(
      new PlaneGeometry(0.42, 0.42),
      new MeshBasicMaterial({ color, alphaMap: this.soft, transparent: true, depthWrite: false, toneMapped: false }),
    );
    glow.onBeforeRender = () => {
      (glow.material as MeshBasicMaterial).opacity = lens.emissiveIntensity * 0.55;
    };
    return glow;
  }

  /** The paper: flat in its channel, then over the start edge of the plate and away behind it. */
  private roll() {
    const { layout, plate, materials, strip } = this;
    const { paper, mirrored } = layout;
    const { w, h } = layout.plate;
    const flat = paper.to - paper.from;
    const free = strip.size.length - flat;
    const loop = strip.columns * COLUMN;
    const steps = 90;
    const positions: number[] = [];
    const uvs: number[] = [];
    const index: number[] = [];
    const side = mirrored ? -1 : 1;
    const slot = mirrored ? paper.from : paper.to;
    const radius = free / 1.75;
    for (let i = 0; i <= steps; i += 1) {
      const s = (i / steps) * (flat + free);
      let x = s;
      let z = -0.07 + smooth((s - flat + 1.5) / 1.4) * 0.1;
      if (s > flat) {
        const angle = (s - flat) / radius;
        x = flat + Math.sin(angle) * radius;
        z = 0.03 - (1 - Math.cos(angle)) * radius;
      }
      for (const edge of [0, 1]) {
        positions.push(slot - x * side - w / 2, h - paper.y - paper.h * edge - (edge ? -0.015 : 0.015), z);
        uvs.push((-s * side) / loop, 1 - edge);
      }
      if (i > 0) {
        const a = (i - 1) * 2;
        index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
    geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2));
    geometry.setIndex(index);
    geometry.computeVertexNormals();
    const texture = toTexture(strip.canvas, { repeat: true });
    texture.generateMipmaps = false;
    texture.minFilter = LinearFilter;
    materials.paper.map = texture;
    materials.paper.side = 2;
    const mesh = new Mesh(geometry, materials.paper);
    // A sheet with no thickness would shade itself in stripes.
    mesh.receiveShadow = true;
    plate.add(mesh);
    return { mesh, texture, out: 1 };
  }

  /** The paper is torn at the toothed edge and falls. New paper follows from the slot. */
  tear(calm: boolean) {
    const { paper } = this;
    this.changed = true;
    if (calm) return;
    const [copy, pen] = canvas(this.strip.canvas.width, this.strip.canvas.height);
    pen.drawImage(this.strip.canvas, 0, 0);
    const map = toTexture(copy, { repeat: true });
    map.offset.copy(paper.texture.offset);
    const mesh = new Mesh(paper.mesh.geometry.clone(), new MeshStandardMaterial({ map, roughness: 0.92, side: 2 }));
    mesh.geometry.setDrawRange(0, Infinity);
    this.plate.add(mesh);
    this.torn.push({ mesh, age: 0 });
    paper.out = 0;
  }

  private floor() {
    const { w, lean, lift } = this.layout.plate;
    const shadow = new Mesh(new PlaneGeometry(60, 40), new ShadowMaterial({ color: SHADOW, opacity: 0.46 }));
    shadow.rotation.x = -Math.PI / 2;
    shadow.receiveShadow = true;
    this.scene.add(shadow);
    // The dark under the case, where no lamp reaches. Drawn by formula, with grain, so that it shows no bands.
    const contact = new Mesh(
      new PlaneGeometry(w + 5, 6),
      new ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { ink: { value: new Color(SHADOW) }, size: { value: new Vector2(w + 5, 6) }, rim: { value: new Vector2(w / 2 - 0.2, 0.42) } },
        vertexShader: 'varying vec2 at; uniform vec2 size; void main() { at = (uv - 0.5) * size; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: `varying vec2 at; uniform vec2 rim; uniform vec3 ink;
          void main() {
            vec2 out2 = max(abs(at) - rim, 0.0);
            float dark = 0.44 * exp(-dot(out2, out2) * 1.5);
            float grain = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
            gl_FragColor = vec4(ink, max(0.0, dark + grain / 160.0));
            #include <colorspace_fragment>
          }`,
      }),
    );
    contact.rotation.x = -Math.PI / 2;
    contact.position.set(0, 0.003, -0.6 - lift * Math.sin(lean));
    this.scene.add(contact);
  }

  set(state: PanelState) {
    const { knob } = state;
    const next = JSON.stringify(state);
    if (next === this.shown) return;
    this.shown = next;
    this.changed = true;
    for (const { id } of links) this.levers[id].spring.target = LEVER[state.levers[id]];
    for (const { id, workers } of services) {
      const lit = { served: 0, degraded: 1, failed: 2, idle: -1 }[state.lamps[id]];
      this.lamps[id].forEach((lens, i) => {
        lens.emissiveIntensity = i === lit ? 1 : 0;
        lens.color.set(i === lit ? '#000000' : LENS[i]!.off);
      });
      this.pilots[id].emissiveIntensity = id === knob.service ? 1 : 0;
      this.pilots[id].color.set(id === knob.service ? '#000000' : '#4a2415');
      const meter = this.meters[id];
      const full = state.busy[id] >= workers;
      for (let i = 0; i < workers; i += 1) meter.setColorAt(i, i < state.busy[id] ? (full ? CELL.full : CELL.busy) : CELL.idle);
      meter.instanceColor!.needsUpdate = true;
    }
    this.knob.spring.target = KNOB.from + (KNOB.to - KNOB.from) * knob.turn;
    this.master.spring.target = state.breakers ? ROCK : -ROCK;
    this.materials.rocker.emissiveIntensity = state.breakers ? 0.72 : 0;
    this.showDial(knob.name, knob.value);
  }

  /** Light runs down a cable. A call into a loose cable turns red and goes out at the plug. */
  pulse(id: LinkId, reaches: boolean) {
    const cable = this.cables[id];
    const slot = cable.pulses.findIndex((one) => one.y === 0);
    if (slot < 0 || this.pulses.length > PULSES * links.length) return;
    cable.pulses[slot]!.set(0, 0.001, 0, 0);
    this.pulses.push({ cable, slot, age: 0, lasts: 0.42 + this.layout.cords[id].length * 0.05, reaches });
  }

  hang(tag: TagText | null, size: { w: number; h: number }) {
    if (this.tag) {
      this.scene.remove(this.tag.made.group);
      this.tag.made.dispose();
      this.tag = null;
    }
    this.stirred = this.changed = true;
    if (!tag) return;
    const made = new Tag(tag.lines, size, this.layout.mirrored, this.tie(tag.on));
    this.tag = { made, on: tag.on };
    made.nudge(1.6);
    this.scene.add(made.group);
  }

  private tie(on: TagText['on']): Point {
    if (on === 'cable') return this.cords.knot();
    const { master } = this.layout;
    const end = this.layout.mirrored ? master.x + 0.04 : master.x + master.w - 0.04;
    return plateToWorld(this.layout, end, master.y + master.h + 0.04, 0.2);
  }

  jump() {
    for (const { id } of links) this.levers[id].spring.jump();
    this.knob.spring.jump();
    this.master.spring.jump();
    this.stirred = this.changed = true;
  }

  /** The stage is the part of the canvas that the layout frames. The canvas may be larger than it. */
  resize(size: { width: number; height: number }, stage: { left: number; top: number; width: number }, ratio: number) {
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(size.width, size.height, false);
    const height = stage.width / this.layout.aspect;
    this.camera.aspect = this.layout.aspect;
    this.camera.setViewOffset(stage.width, height, -stage.left, -stage.top, size.width, size.height);
    this.camera.updateProjectionMatrix();
    this.stirred = this.changed = true;
  }

  /**
   * Moves everything on by `dt` seconds and draws, if there is anything new to see.
   * `turn` is how far the paper has run, `ink` whether it has new print on it.
   */
  frame(dt: number, { moved, turn, ink, calm }: { moved: boolean; turn: number; ink: boolean; calm: boolean }) {
    let stirred = this.stirred || moved;
    for (const { spring } of [...Object.values(this.levers), this.knob, this.master]) {
      if (calm && spring.value !== spring.target) {
        spring.jump();
        stirred = true;
      } else if (spring.step(dt)) stirred = true;
    }
    if (this.tag?.made.step(calm ? 0 : dt, this.tie(this.tag.on))) stirred = true;
    const offset = this.layout.mirrored ? -turn : turn;
    const rolled = this.paper.texture.offset.x !== offset;
    this.paper.texture.offset.x = offset;
    if (ink) this.paper.texture.needsUpdate = true;
    const lights = this.pulses.length > 0;
    this.runPulses(dt);
    const falling = this.torn.length > 0 || this.paper.out < 1;
    this.feed(dt);
    if (!(stirred || rolled || ink || lights || falling || this.changed)) return;
    if (stirred) this.place();
    this.renderer.shadowMap.needsUpdate = stirred;
    this.renderer.render(this.scene, this.camera);
    this.stirred = this.changed = false;
  }

  private runPulses(dt: number) {
    this.pulses = this.pulses.filter((pulse) => {
      pulse.age += dt;
      const t = pulse.age / pulse.lasts;
      const light = pulse.cable.pulses[pulse.slot]!;
      if (t >= (pulse.reaches ? 1 : 1.5)) {
        light.set(0, 0, 0, 0);
        return false;
      }
      const arrived = Math.max(0, t - 1) * 2;
      light.set(Math.min(1, t), Math.min(1, t * 8) * (1 - arrived), pulse.reaches ? 0 : smooth((t - 0.55) / 0.45), 0);
      return true;
    });
  }

  private feed(dt: number) {
    const { paper } = this;
    if (paper.out < 1) {
      paper.out = Math.min(1, paper.out + dt / 0.75);
      const quads = Math.round(smooth(paper.out) * (paper.mesh.geometry.index!.count / 6));
      paper.mesh.geometry.setDrawRange(0, quads * 6);
    }
    this.torn = this.torn.filter((piece) => {
      piece.age += dt;
      const { mesh, age } = piece;
      const side = this.layout.mirrored ? 1 : -1;
      mesh.position.set(side * (age * 1.2 + age * age * 5), age * 0.5 - age * age * 9, 0.12 + age * 6);
      mesh.rotation.z = side * -age * age * 0.32;
      if (age < 1.1) return true;
      this.plate.remove(mesh);
      mesh.geometry.dispose();
      mesh.material.map?.dispose();
      mesh.material.dispose();
      return false;
    });
  }

  private place() {
    for (const { id } of links) {
      const { rope } = this.cords.all[id];
      const { near, far } = this.plugs[id];
      seatPlug(near, rope.points[0]!, rope.points[1]!);
      seatPlug(far, rope.points[rope.nose]!, rope.points[rope.back]!);
      this.cables[id].follow(rope.points);
      const { arm, flag, spring } = this.levers[id];
      arm.rotation.x = spring.value;
      lowerFlag(flag, spring.value);
    }
    this.knob.turning.rotation.z = -this.knob.spring.value;
    this.master.rocker.rotation.x = this.master.spring.value;
  }

  dispose() {
    this.hang(null, { w: 0, h: 0 });
    this.scene.traverse((part) => {
      if (!(part instanceof Mesh)) return;
      part.geometry.dispose();
      for (const material of Array.isArray(part.material) ? part.material : [part.material]) {
        (material as MeshStandardMaterial).map?.dispose();
        material.dispose();
      }
    });
    this.scene.environment?.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}

const LENS = [
  { on: LAMPS[0], off: '#1f3327'},
  { on: LAMPS[1], off: '#3d2f18'},
  { on: LAMPS[2], off: '#3b1813'},
];
const CELL = { idle: new Color('#3a322e'), busy: new Color(METER.busy), full: new Color(METER.full) };

const smooth = (t: number) => {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
};
const layoutStart = (mirrored: boolean, i: number, count: number) => (mirrored ? count - 1 - i : i);

const forward = new Vector3(0, 0, 1);
const direction = new Vector3();
const turn = new Quaternion();
function seatPlug(plug: Object3D, nose: Point, back: Point) {
  plug.position.set(nose.x, nose.y, nose.z);
  direction.set(back.x - nose.x, back.y - nose.y, back.z - nose.z).normalize();
  plug.quaternion.copy(turn.setFromUnitVectors(forward, direction));
}

