import {
  type BufferGeometry,
  CapsuleGeometry,
  Color,
  CylinderGeometry,
  DirectionalLight,
  Float32BufferAttribute,
  Group,
  HemisphereLight,
  InstancedMesh,
  LatheGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  NoToneMapping,
  Object3D,
  PCFShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  PMREMGenerator,
  Raycaster,
  Scene,
  ShadowMaterial,
  SphereGeometry,
  Vector2,
  Vector3,
  WebGLRenderer,
} from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import type { Factory } from "../../../src/factory.ts";
import type { FaultKind } from "../../../src/sim.ts";
import { Belt } from "./items.ts";
import { BELT, box, buildMachine, DARK, GREEN, merge, PALE, type Parts, STEEL, tube, YELLOW } from "./machines.ts";
import { type Layout, layout } from "./path.ts";

/** Where the camera looks. `focus` is a machine, or null for the whole factory. */
export type Shot = { focus: number | null /** Share of the canvas that is free for the factory. */; w: number; h: number; turn: number; tilt: number; x: number; y: number };
export type State = { rates: number[]; fault: { kind: FaultKind; machine: number } | null; found: { machine: number; sensor: boolean } | null };

const RED = "#d8321c";
const LAMP_OFF = "#4a5a53";
const SMOKE = 16;
const damp = (from: number, to: number, speed: number, dt: number) => from + (to - from) * (1 - Math.exp(-speed * dt));
const easeOut = (t: number) => 1 - (1 - t) ** 4;

type Machine = { group: Group; parts: Parts; moving: Mesh | null; frame: Mesh; puck: Mesh; x: number; z: number; phase: number; lampAt: Vector3 };

export class World {
  readonly canvas: HTMLCanvasElement;
  shot: Shot = { focus: null, w: 1, h: 1, turn: 0, tilt: 0, x: 0, y: 0 };
  state: State = { rates: [], fault: null, found: null };
  /** Distance the pointer is from the middle, from -1 to 1. */
  pointer = { x: 0, y: 0 };
  running = true;
  still = false;
  private view = { x: 0, z: 0, y: 0, size: 14, turn: 0.62, tilt: 0.66, ox: 0, oy: 0 };
  private renderer: WebGLRenderer;
  private scene = new Scene();
  private camera = new PerspectiveCamera(20, 1, 1, 200);
  private sun = new DirectionalLight("#fff6e4", 2.1);
  private sky = new HemisphereLight("#f4fbf5", "#8fa396", 0.95);
  private enamel = new MeshStandardMaterial({ vertexColors: true, roughness: 0.5 });
  private metal = new MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.75 });
  private line = new Group();
  private machines: Machine[] = [];
  private lamps!: InstancedMesh;
  private bodies!: InstancedMesh;
  private caps!: InstancedMesh;
  private labels!: InstancedMesh;
  private boxes!: InstancedMesh;
  private cleats!: InstancedMesh;
  private smoke!: InstancedMesh;
  private worker = new Group();
  private workerAt = { x: 0, z: 0, step: 0 };
  private layout!: Layout;
  private belt!: Belt;
  private factory!: Factory;
  private clock = 0;
  private entered = 0;
  private last = 0;
  private slow = 0;
  private ratio: number;
  private phone: boolean;
  private night = 0;
  private dark = false;
  private dummy = new Object3D();
  private request = 0;
  private visible = 0;

  constructor(canvas: HTMLCanvasElement, options: { phone: boolean; dark: boolean }) {
    this.canvas = canvas;
    this.phone = options.phone;
    this.dark = options.dark;
    this.night = options.dark ? 1 : 0;
    this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
    this.renderer.toneMapping = NoToneMapping;
    this.ratio = Math.min(window.devicePixelRatio, options.phone ? 1.75 : 2);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    const rooms = new PMREMGenerator(this.renderer);
    this.scene.environment = rooms.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.38;
    rooms.dispose();

    this.sun.position.set(-9, 17, 9);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.setScalar(options.phone ? 1024 : 2048);
    this.sun.shadow.radius = 4;
    this.sun.shadow.normalBias = 0.03;
    Object.assign(this.sun.shadow.camera, { left: -15, right: 15, top: 12, bottom: -12, near: 1, far: 45 });
    // The floor only catches shadows. Its colour is the page itself, so the factory stands on the page.
    const floor = new Mesh(new PlaneGeometry(80, 80), new ShadowMaterial({ color: "#0b1a14", opacity: 0.26 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(this.sun, this.sky, floor, this.line, this.worker);
    this.buildWorker();
    canvas.addEventListener("webglcontextlost", (event) => event.preventDefault());
  }

  /** Builds a factory, and lowers its machines to the floor one after the other. */
  load(factory: Factory) {
    this.factory = factory;
    this.line.traverse((o) => {
      if (o instanceof Mesh) o.geometry.dispose();
    });
    this.line.clear();
    const plan = layout(factory);
    this.layout = plan;
    this.belt = new Belt(
      plan.length,
      plan.stations.map((s) => s.s),
    );
    this.state = { rates: factory.machines.map(() => 1), fault: null, found: null };
    this.buildBelt(plan);

    this.machines = factory.machines.map((machine, i) => {
      const parts = buildMachine(machine.kind);
      const at = plan.stations[i] as Layout["stations"][number];
      const group = new Group();
      const add = (geometry: BufferGeometry | null, material: MeshStandardMaterial) => {
        if (!geometry) return null;
        const mesh = new Mesh(geometry, material);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        group.add(mesh);
        return mesh;
      };
      add(parts.body, this.enamel.clone());
      add(parts.steel, this.metal);
      add(merge([tube(0.035, parts.height, 0.75, parts.height / 2 + 0.2, -1.3, STEEL)]), this.metal);
      const moving = add(parts.moving, this.enamel);
      if (moving && parts.move) moving.position.set(...parts.move.at);
      const puck = new Mesh(new CylinderGeometry(0.1, 0.12, 0.12, 20), new MeshStandardMaterial({ color: YELLOW, roughness: 0.4 }));
      puck.position.set(-0.8, 1.02, 0.52);
      group.add(puck);
      group.position.set(at.x, 0, at.z);
      const frame = new Mesh(outline(3.1, 3.3, 0.09), new MeshBasicMaterial({ color: YELLOW }));
      frame.position.set(at.x, 0.012, at.z - 0.55);
      this.line.add(group, frame);
      return { group, parts, moving, frame, puck, x: at.x, z: at.z, phase: i * 1.7, lampAt: new Vector3(0.75, parts.height + 0.22, -1.3) };
    });

    const instanced = (geometry: BufferGeometry, material: MeshStandardMaterial | MeshBasicMaterial, count: number, shadow = false) => {
      const mesh = new InstancedMesh(geometry, material, count);
      mesh.frustumCulled = false;
      mesh.castShadow = shadow;
      this.line.add(mesh);
      return mesh;
    };
    this.lamps = instanced(new CylinderGeometry(0.095, 0.095, 0.17, 18), new MeshBasicMaterial(), factory.machines.length * 3);
    const most = Math.ceil(plan.length / 0.62) + 3;
    const [body, cap, label] = product(factory.product);
    this.bodies = instanced(body, new MeshStandardMaterial({ vertexColors: true, roughness: 0.22 }), most, true);
    this.caps = instanced(cap, new MeshStandardMaterial({ color: YELLOW, roughness: 0.4 }), most);
    this.labels = instanced(label, new MeshStandardMaterial({ color: "#f7f8f3", roughness: 0.7 }), most);
    this.boxes = instanced(merge([box(0.86, 0.5, 0.62, 0, 0.25, 0, "#cda26a", 0.02), box(0.87, 0.505, 0.12, 0, 0.252, 0, "#e7c795", 0)]) as BufferGeometry, this.enamel, most + 24, true);
    this.cleats = instanced(new PlaneGeometry(0.05, 0.6).rotateX(-Math.PI / 2), new MeshBasicMaterial({ color: "#52655c" }), Math.floor(plan.length / 0.45));
    this.smoke = instanced(new SphereGeometry(0.2, 12, 8), new MeshStandardMaterial({ color: "#5c6863", transparent: true, opacity: 0.5, depthWrite: false }), SMOKE);
    const home = this.home();
    Object.assign(this.workerAt, home);
    this.entered = this.still ? 99 : 0;
    this.renderer.shadowMap.needsUpdate = true;
  }

  private buildBelt(plan: Layout) {
    const steps = Math.ceil(plan.length / 0.25);
    const strip = (inner: number, outer: number, top: number, bottom: number, color: string) => {
      const positions: number[] = [];
      const colors: number[] = [];
      const { r, g, b } = new Color(color);
      const corner = (i: number, side: number, y: number) => {
        const p = plan.at((i / steps) * plan.length);
        return [p.x - p.dz * side, y, p.z + p.dx * side];
      };
      const quad = (a: number[], b2: number[], c: number[], d: number[]) => {
        positions.push(...a, ...b2, ...c, ...a, ...c, ...d);
        for (let k = 0; k < 6; k++) colors.push(r, g, b);
      };
      for (let i = 0; i < steps; i++) {
        const [a, b2, c, d] = [corner(i, inner, top), corner(i, outer, top), corner(i + 1, outer, top), corner(i + 1, inner, top)] as [number[], number[], number[], number[]];
        const low = (p: number[]) => [p[0] as number, bottom, p[2] as number];
        quad(a, b2, c, d);
        quad(b2, low(b2), low(c), c);
        quad(d, low(d), low(a), a);
      }
      const geometry = new CylinderGeometry().toNonIndexed();
      geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
      geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
      geometry.deleteAttribute("uv");
      geometry.clearGroups();
      geometry.computeVertexNormals();
      return geometry;
    };
    const legs: BufferGeometry[] = [];
    for (let s = 0.2; s < plan.length; s += 1.3) {
      const p = plan.at(s);
      for (const side of [-0.36, 0.36]) {
        const leg = box(0.09, BELT - 0.1, 0.09, p.x - p.dz * side, (BELT - 0.1) / 2, p.z + p.dx * side, GREEN, 0);
        leg.deleteAttribute("uv");
        legs.push(leg);
      }
    }
    const belt = new Mesh(
      merge([strip(-0.34, 0.34, BELT, BELT - 0.12, "#2b3a34"), strip(-0.44, -0.34, BELT + 0.07, BELT - 0.16, PALE), strip(0.34, 0.44, BELT + 0.07, BELT - 0.16, PALE), ...legs]) as BufferGeometry,
      this.enamel,
    );
    belt.castShadow = true;
    belt.receiveShadow = true;
    this.line.add(belt);
  }

  private buildWorker() {
    const body = merge([
      box(0.17, 0.62, 0.2, -0.11, 0.31, 0, DARK, 0.05),
      box(0.17, 0.62, 0.2, 0.11, 0.31, 0, DARK, 0.05),
      box(0.46, 0.62, 0.28, 0, 0.92, 0, YELLOW, 0.1),
      box(0.47, 0.07, 0.29, 0, 0.92, 0, PALE, 0.02),
      box(0.12, 0.56, 0.16, -0.3, 0.92, 0, "#33564a", 0.05),
      box(0.12, 0.56, 0.16, 0.3, 0.92, 0, "#33564a", 0.05),
    ]);
    const head = new Mesh(new CapsuleGeometry(0.13, 0.08, 6, 16), new MeshStandardMaterial({ color: "#a86f4c", roughness: 0.8 }));
    head.position.y = 1.4;
    const hat = new Mesh(new SphereGeometry(0.18, 18, 9, 0, Math.PI * 2, 0, Math.PI / 2), new MeshStandardMaterial({ color: PALE, roughness: 0.4 }));
    hat.position.y = 1.45;
    this.worker.add(new Mesh(body as BufferGeometry, this.enamel), head, hat);
    for (const part of this.worker.children) part.castShadow = true;
  }

  private home() {
    const { stations, rows } = this.layout;
    return rows === 2 ? { x: (stations[0]?.x ?? 0) - 1, z: 0.1 } : { x: -1.6, z: 2.3 };
  }

  setDark(dark: boolean) {
    this.dark = dark;
    this.wake();
  }

  resize(width: number, height: number) {
    this.renderer.setPixelRatio(this.ratio);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.renderer.shadowMap.needsUpdate = true;
    this.wake();
  }

  /** The machine under the pointer, or -1. */
  pick(x: number, y: number) {
    const ray = new Raycaster();
    ray.setFromCamera(new Vector2(x, y), this.camera);
    const hit = ray.intersectObjects(
      this.machines.map((m) => m.group),
      true,
    )[0];
    return hit ? this.machines.findIndex((m) => m.group === hit.object.parent) : -1;
  }

  /** Where a machine's name belongs on the canvas, in pixels. */
  above(i: number, out: Vector3) {
    const m = this.machines[i];
    if (!m) return out.set(-999, -999, 0);
    out.set(m.x, m.parts.height + 0.55, m.z - 0.8).project(this.camera);
    return out.set(((out.x + 1) / 2) * this.canvas.clientWidth, ((1 - out.y) / 2) * this.canvas.clientHeight, 0);
  }

  wake() {
    if (!this.request && this.running) {
      this.last = 0;
      this.request = requestAnimationFrame(this.frame);
    }
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.request);
    this.request = 0;
  }

  go() {
    if (this.running && this.request) return;
    this.running = true;
    this.wake();
  }

  onFrame: (() => void) | null = null;

  private frame = (time: number) => {
    this.request = requestAnimationFrame(this.frame);
    // With reduced motion the picture only changes when something happens, so four a second is plenty.
    if (this.still && this.last && time - this.last < 250) return;
    const real = this.last ? (time - this.last) / 1000 : 0.016;
    this.last = time;
    // Some screens can't keep up. Fewer pixels look better than a slow picture.
    this.slow = !this.still && real > 0.028 && real < 1 ? this.slow + 1 : Math.max(0, this.slow - 1);
    if (this.slow > 24 && this.ratio > 0.8) {
      this.slow = 0;
      this.ratio = Math.max(0.8, this.ratio * 0.75);
      this.renderer.setPixelRatio(this.ratio);
    }
    this.draw(Math.min(real, 0.05));
  };

  draw(dt: number) {
    this.clock += dt;
    this.entered += dt;
    this.night = this.still ? Number(this.dark) : damp(this.night, Number(this.dark), 5, dt);
    this.sun.intensity = 2.1 - this.night * 1.75;
    this.sky.intensity = 0.95 - this.night * 0.68;
    this.scene.environmentIntensity = 0.38 - this.night * 0.24;
    this.moveMachines(dt);
    this.moveItems(dt);
    this.moveWorker(dt);
    this.moveCamera(dt);
    // Phones keep the first shadows, which costs nothing. Computers draw them again as things move.
    this.renderer.shadowMap.autoUpdate = !this.phone || this.entered < 3;
    this.renderer.render(this.scene, this.camera);
    this.onFrame?.();
  }

  private moveMachines(dt: number) {
    const { fault, found, rates } = this.state;
    const blink = this.still || Math.sin(this.clock * 7) > -0.2;
    const color = new Color();
    this.machines.forEach((m, i) => {
      const hit = fault?.machine === i ? fault.kind : null;
      const seen = found?.machine === i ? found : null;
      const rate = rates[i] ?? 1;
      const landing = easeOut(Math.min(1, Math.max(0, (this.entered - 0.15 - i * 0.13) / 0.8)));
      m.group.position.y = (1 - landing) * 7;
      m.group.scale.setScalar(0.4 + 0.6 * landing);
      const shake = hit === "bearing" && !this.still ? 0.022 : 0;
      m.group.position.x = m.x + Math.sin(this.clock * 61) * shake;
      m.group.rotation.z = Math.sin(this.clock * 47 + 1) * shake * 0.3;
      m.frame.scale.setScalar(landing);

      const body = (m.group.children[0] as Mesh).material as MeshStandardMaterial;
      const glow = hit === "overheating" ? 0.42 : 0;
      body.emissive.set(RED);
      body.emissiveIntensity = damp(body.emissiveIntensity > 0.99 ? 0 : body.emissiveIntensity, glow, 1.2, dt);

      if (m.moving && m.parts.move) {
        const { kind, axis, amount, speed, at } = m.parts.move;
        if (!this.still) m.phase += dt * speed * rate;
        if (kind === "spin") m.moving.rotation[axis] = m.phase;
        else if (kind === "swing") m.moving.rotation[axis] = Math.sin(m.phase) * amount;
        else m.moving.position[axis] = at["xyz".indexOf(axis)]! + Math.sin(m.phase) * amount;
      }
      const alarm = seen && !seen.sensor;
      (m.frame.material as MeshBasicMaterial).color.set(alarm ? RED : YELLOW);
      const puck = m.puck.material as MeshStandardMaterial;
      puck.color.set(seen?.sensor ? RED : YELLOW);
      puck.emissive.set(RED);
      puck.emissiveIntensity = seen?.sensor && blink ? 1.5 : 0;
      m.puck.scale.setScalar(seen?.sensor ? 2.1 + (this.still ? 0 : Math.sin(this.clock * 7) * 0.25) : 1);

      // The lamp shows what the checker has found, not what we broke.
      const lit = alarm ? 2 : seen ? 1 : 0;
      ["#3fc27b", YELLOW, RED].forEach((on, k) => {
        const lamp = i * 3 + k;
        this.dummy.position.copy(m.lampAt).add(m.group.position);
        this.dummy.position.y += k * 0.19;
        this.dummy.rotation.set(0, 0, 0);
        this.dummy.scale.setScalar(landing * (lit === k && k ? 1.35 : 1));
        this.dummy.updateMatrix();
        this.lamps.setMatrixAt(lamp, this.dummy.matrix);
        this.lamps.setColorAt(lamp, color.set(lit === k && (k === 0 || blink) ? on : LAMP_OFF));
      });
    });
    this.lamps.instanceMatrix.needsUpdate = true;
    if (this.lamps.instanceColor) this.lamps.instanceColor.needsUpdate = true;

    const hot = fault?.kind === "overheating" ? this.machines[fault.machine] : undefined;
    this.smoke.visible = Boolean(hot);
    if (hot) {
      for (let i = 0; i < SMOKE; i++) {
        const life = (this.clock * 0.38 + i / SMOKE) % 1;
        this.dummy.position.set(hot.x + Math.sin(i * 2.4 + life * 3) * (0.2 + life * 0.6), hot.parts.height - 0.4 + life * 2.4, hot.z - 0.9 + Math.cos(i * 1.7) * 0.3);
        this.dummy.scale.setScalar(Math.sin(life * Math.PI) * (0.6 + life * 1.5));
        this.dummy.updateMatrix();
        this.smoke.setMatrixAt(i, this.dummy.matrix);
      }
      this.smoke.instanceMatrix.needsUpdate = true;
    }
  }

  private moveItems(dt: number) {
    const { dummy } = this;
    const speed = 1.5;
    const awake = this.entered > 0.9;
    if (awake && !this.still) this.belt.move(dt * speed, this.state.rates);
    const station = (kind: string[]) => {
      const i = this.factory.machines.findIndex((m) => kind.includes(m.kind));
      return i < 0 ? Number.POSITIVE_INFINITY : (this.layout.stations[i]?.s as number);
    };
    const [capped, labelled, packed] = [station(["capper"]), station(["labeller"]), station(["packer", "robot"])];
    const stacker = station(["palletiser"]);
    const counts = { body: 0, cap: 0, label: 0, box: 0 };
    const shown = this.still ? 1 : easeOut(Math.min(1, Math.max(0, (this.entered - 0.7) / 0.9)));
    for (const item of this.belt.items) {
      if (item.s < 0 || item.s > stacker || item.s > shown * this.layout.length) continue;
      const p = this.layout.at(item.s);
      const boxed = item.s > packed;
      if (boxed && item.n % 2) continue;
      dummy.position.set(p.x, BELT + 0.005, p.z);
      dummy.rotation.set(0, Math.atan2(-p.dz, p.dx), 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      if (boxed) this.boxes.setMatrixAt(counts.box++, dummy.matrix);
      else {
        this.bodies.setMatrixAt(counts.body++, dummy.matrix);
        if (item.s > capped) this.caps.setMatrixAt(counts.cap++, dummy.matrix);
        if (item.s > labelled) this.labels.setMatrixAt(counts.label++, dummy.matrix);
      }
    }
    // The palletiser stacks what arrives, twelve boxes at a time.
    const last = this.machines[this.layout.stations.findIndex((s) => s.s === stacker)];
    if (last && awake) {
      const full = (Math.floor(this.belt.delivered / 2) + 7) % 13;
      for (let i = 0; i < full; i++) {
        dummy.position.set(last.x - 0.45 + (i % 2) * 0.9, last.group.position.y + 0.3 + Math.floor(i / 4) * 0.51, last.z - 1.6 + (Math.floor(i / 2) % 2) * 0.66);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        this.boxes.setMatrixAt(counts.box++, dummy.matrix);
      }
    }
    for (const [mesh, count] of [
      [this.bodies, counts.body],
      [this.caps, counts.cap],
      [this.labels, counts.label],
      [this.boxes, counts.box],
    ] as const) {
      mesh.count = count;
      mesh.instanceMatrix.needsUpdate = true;
    }
    // The belt keeps moving under waiting bottles, as a real one does.
    const cleats = this.cleats.count;
    for (let i = 0; i < cleats; i++) {
      const p = this.layout.at((i * 0.45 + (this.still ? 0 : this.clock * speed)) % (cleats * 0.45));
      dummy.position.set(p.x, BELT + 0.004, p.z);
      dummy.rotation.set(0, Math.atan2(-p.dz, p.dx), 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      this.cleats.setMatrixAt(i, dummy.matrix);
    }
    this.cleats.instanceMatrix.needsUpdate = true;
  }

  /** The worker goes to the machine that was found, round the open end of the line. */
  private moveWorker(dt: number) {
    const w = this.workerAt;
    const m = this.machines[this.state.found?.machine ?? -1];
    const home = this.home();
    const goal = m ? { x: m.x - 1.15, z: m.z + 1.25 } : home;
    const open = (this.layout.stations.at(-1)?.x ?? 0) - 2.6;
    let next = goal;
    // In front of the front row and between the rows are different sides of the belt.
    if (this.layout.rows === 2 && w.z > this.layout.stations.at(-1)!.z !== goal.z > this.layout.stations.at(-1)!.z) next = w.x > open + 0.05 ? { x: open, z: w.z } : { x: open, z: goal.z };
    const [dx, dz] = [next.x - w.x, next.z - w.z];
    const far = Math.hypot(dx, dz);
    if (this.still) Object.assign(w, goal);
    else if (far > 0.02) {
      const step = Math.min(far, dt * 3.4);
      w.x += (dx / far) * step;
      w.z += (dz / far) * step;
      w.step += step;
      const turn = Math.atan2(dx, dz) - this.worker.rotation.y;
      this.worker.rotation.y += Math.atan2(Math.sin(turn), Math.cos(turn)) * Math.min(1, dt * 10);
    } else {
      const turn = (m ? Math.PI * 0.85 : 0.6) - this.worker.rotation.y;
      this.worker.rotation.y += Math.atan2(Math.sin(turn), Math.cos(turn)) * Math.min(1, dt * 6);
    }
    this.worker.position.set(w.x, Math.abs(Math.sin(w.step * 4.2)) * 0.07, w.z);
    this.worker.scale.setScalar(Math.min(1, Math.max(0.001, (this.entered - 1.2) * 3)));
  }

  private moveCamera(dt: number) {
    const { view, shot, layout: plan, camera } = this;
    const at = shot.focus === null ? null : plan.stations[shot.focus];
    const wide = camera.aspect > 1;
    const middle = plan.rows === 2 ? 1.2 : 0;
    const turn = (wide ? 0.5 : 0.78) + shot.turn + (this.still ? 0 : this.pointer.x * 0.05);
    const tilt = (wide ? 0.6 : 0.72) + shot.tilt + (this.still ? 0 : this.pointer.y * 0.03);
    // How much of the floor must fit, seen from this angle.
    const across = (plan.width + 2) * Math.cos(turn) + plan.depth * Math.sin(turn);
    const down = ((plan.width + 1) * Math.sin(turn) + plan.depth * Math.cos(turn)) * Math.sin(tilt) + 3;
    const whole = Math.max((across * (wide ? 1 : 0.84)) / (camera.aspect * shot.w), down / shot.h);
    const goal = { x: at ? at.x : middle, z: at ? at.z - 0.5 : -0.3, y: at ? 1.3 : 0.7, size: at ? Math.max(8 / shot.h, 6.6 / (camera.aspect * shot.w)) : whole, turn, tilt, ox: shot.x, oy: shot.y };
    const speed = this.still || !this.visible ? 1e6 : 3.2;
    for (const key of Object.keys(goal) as (keyof typeof goal)[]) view[key] = damp(view[key], goal[key], speed, dt);
    this.visible = 1;
    const distance = view.size / 2 / Math.tan((camera.fov * Math.PI) / 360);
    camera.position.set(view.x + Math.sin(view.turn) * Math.cos(view.tilt) * distance, view.y + Math.sin(view.tilt) * distance, view.z + Math.cos(view.turn) * Math.cos(view.tilt) * distance);
    camera.near = Math.max(1, distance - 30);
    camera.far = distance + 40;
    camera.lookAt(view.x, view.y, view.z);
    const { clientWidth: w, clientHeight: h } = this.canvas;
    camera.setViewOffset(w, h, -view.ox * w, -view.oy * h, w, h);
    camera.updateMatrixWorld();
  }
}

/** A painted line on the floor, as a flat frame. */
function outline(w: number, d: number, t: number) {
  const bar = (bw: number, bd: number, x: number, z: number) => new PlaneGeometry(bw, bd).rotateX(-Math.PI / 2).translate(x, 0, z);
  return merge([bar(w, t, 0, -d / 2), bar(w, t, 0, d / 2), bar(t, d, -w / 2, 0), bar(t, d, w / 2, 0)]) as BufferGeometry;
}

/** What travels on the belt: the thing itself, the cap it gets, and the label it gets. */
function product(kind: Factory["product"]): [BufferGeometry, BufferGeometry, BufferGeometry] {
  const spun = (points: [number, number][], color: string) => {
    const g = new LatheGeometry(
      points.map(([x, y]) => new Vector2(x, y)),
      20,
    ).toNonIndexed();
    const { r, g: green, b } = new Color(color);
    g.setAttribute(
      "color",
      new Float32BufferAttribute(
        new Float32Array(g.getAttribute("position").count * 3).map((_, i) => [r, green, b][i % 3] as number),
        3,
      ),
    );
    return g;
  };
  const band = (r: number, y: number, h: number) => new CylinderGeometry(r, r, h, 20, 1, true).translate(0, y, 0);
  if (kind === "bottle") {
    const glass: [number, number][] = [
      [0, 0],
      [0.17, 0],
      [0.19, 0.03],
      [0.19, 0.4],
      [0.16, 0.5],
      [0.07, 0.6],
      [0.065, 0.74],
      [0, 0.74],
    ];
    return [spun(glass, "#1f6f57"), new CylinderGeometry(0.085, 0.085, 0.1, 16).translate(0, 0.74, 0), band(0.195, 0.23, 0.2)];
  }
  if (kind === "can")
    return [
      spun(
        [
          [0, 0],
          [0.16, 0],
          [0.19, 0.04],
          [0.19, 0.46],
          [0.16, 0.5],
          [0, 0.5],
        ],
        "#c9d1cd",
      ),
      new CylinderGeometry(0.15, 0.15, 0.03, 16).translate(0, 0.51, 0),
      band(0.195, 0.25, 0.3),
    ];
  if (kind === "disc")
    return [
      spun(
        [
          [0, 0],
          [0.24, 0],
          [0.26, 0.04],
          [0.24, 0.09],
          [0, 0.11],
        ],
        "#d39a4e",
      ),
      new CylinderGeometry(0.1, 0.1, 0.02, 16).translate(0, 0.115, 0),
      band(0.262, 0.045, 0.03),
    ];
  return [box(0.42, 0.36, 0.42, 0, 0.18, 0, "#cda26a", 0.02), box(0.43, 0.03, 0.1, 0, 0.36, 0, "#e7c795", 0), box(0.2, 0.14, 0.43, 0, 0.18, 0, "#f7f8f3", 0)];
}
