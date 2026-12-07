/**
 * Three.js view: reads game state and draws it. Never writes to the physics.
 */
import * as THREE from 'three';
import type { Game } from '../game/game';
import { BALL_RADIUS, PHYSICS_HZ, SHOT_TIMEOUT } from '../physics/constants';
import { type Net, restNet } from '../physics/net';
import { ActorsView } from './actors';
import { CameraRig } from './camera';
import { buildWorld } from './world';

const MAX_TRACE_POINTS = Math.ceil(SHOT_TIMEOUT * PHYSICS_HZ) + 2;

function ballTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#f7f7f2';
  g.fillRect(0, 0, 256, 128);
  // Six curved panels suggested by dark seams and two colour patches, so spin reads clearly.
  g.strokeStyle = '#2b2f36';
  g.lineWidth = 3;
  for (let i = 0; i < 4; i++) {
    g.beginPath();
    for (let x = 0; x <= 256; x += 4) {
      const y = 64 + 34 * Math.sin((x / 256) * Math.PI * 2 + (i * Math.PI) / 2) * (i % 2 ? 1 : -0.6);
      if (x === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.stroke();
  }
  g.fillStyle = '#d6452f';
  g.beginPath();
  g.ellipse(64, 40, 22, 12, 0.4, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#2459b3';
  g.beginPath();
  g.ellipse(192, 88, 22, 12, -0.4, 0, Math.PI * 2);
  g.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeTrace(color: string): { line: THREE.Line; positions: Float32Array } {
  const positions = new Float32Array(MAX_TRACE_POINTS * 3);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setDrawRange(0, 0);
  const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color, depthTest: true }));
  line.frustumCulled = false;
  return { line, positions };
}

export class View {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly rig: CameraRig;
  private ball: THREE.Mesh;
  private shadow: THREE.Mesh;
  private trace = makeTrace('#ffd23f');
  private refTrace = makeTrace('#ff7a1a');
  private marker: THREE.Mesh;
  private refMarker: THREE.Mesh;
  private traceCount = 0;
  /** The net drawn from the physics mesh, so it bags and swings. */
  private netLines: THREE.LineSegments;
  private netPositions: Float32Array;
  private drawnNet: Net | null = null;
  private drawnNetVersion = -1;
  private actors = new ActorsView();
  private spinQ = new THREE.Quaternion();
  private tmpQ = new THREE.Quaternion();
  private tmpV = new THREE.Vector3();

  constructor(container: HTMLElement, private game: Game) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    container.appendChild(this.renderer.domElement);
    this.rig = new CameraRig();

    buildWorld(this.scene);

    const topo = restNet().topo;
    this.netPositions = new Float32Array(topo.springA.length * 6);
    const netGeo = new THREE.BufferGeometry();
    netGeo.setAttribute('position', new THREE.BufferAttribute(this.netPositions, 3));
    this.netLines = new THREE.LineSegments(
      netGeo,
      new THREE.LineBasicMaterial({ color: '#e8e8e8', transparent: true, opacity: 0.6 }),
    );
    this.netLines.frustumCulled = false;
    this.scene.add(this.netLines);

    this.ball = new THREE.Mesh(
      new THREE.SphereGeometry(BALL_RADIUS, 32, 16),
      new THREE.MeshLambertMaterial({ map: ballTexture() }),
    );
    this.scene.add(this.ball);

    this.shadow = new THREE.Mesh(
      new THREE.CircleGeometry(BALL_RADIUS * 1.1, 24),
      new THREE.MeshBasicMaterial({ color: '#000000', transparent: true, opacity: 0.35, depthWrite: false }),
    );
    this.shadow.rotation.x = -Math.PI / 2;
    this.scene.add(this.shadow);

    this.scene.add(this.actors.group);
    this.scene.add(this.trace.line, this.refTrace.line);
    this.refTrace.line.visible = false;

    const ring = (color: string) => {
      const m = new THREE.Mesh(
        new THREE.RingGeometry(BALL_RADIUS * 0.9, BALL_RADIUS * 1.25, 32),
        new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true, opacity: 0.9 }),
      );
      m.visible = false;
      this.scene.add(m);
      return m;
    };
    this.marker = ring('#ffd23f');
    this.refMarker = ring('#ff7a1a');

    game.on('reset', () => this.onReset());
    game.on('kick', () => {
      this.traceCount = 0;
      this.marker.visible = false;
    });
    game.on('end', () => {
      const c = game.flight?.crossing;
      if (c) {
        this.marker.position.set(c.position.x, c.position.y, 0.01);
        this.marker.visible = true;
      }
    });
    this.onReset();
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  private onReset(): void {
    const { spot } = this.game;
    this.ball.position.set(spot.x, BALL_RADIUS, spot.z);
    // The previous trace is cleared before the next kick: no path guides the aim.
    this.traceCount = 0;
    this.trace.line.geometry.setDrawRange(0, 0);
    this.marker.visible = false;
    this.rig.setSpot(spot);
    this.rig.snapBack();
  }

  /**
   * Graphics quality override (spec, "Graphics quality"): the render
   * resolution for now. Auto picks High until milestone 5 adds automatic
   * adjustment to hold 60 fps.
   */
  setQuality(q: 'auto' | 'low' | 'medium' | 'high'): void {
    const dpr = window.devicePixelRatio || 1;
    const ratio = q === 'low' ? 1 : q === 'medium' ? Math.min(dpr, 1.5) : Math.min(dpr, 2);
    this.renderer.setPixelRatio(ratio);
    this.resize();
  }

  resize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = `${w}px`;
    this.renderer.domElement.style.height = `${h}px`;
    this.rig.camera.aspect = w / h;
    this.rig.camera.updateProjectionMatrix();
  }

  /** Pins the current trajectory (or clears it with null) as the comparison trace. */
  setReferenceTrace(points: { x: number; y: number; z: number }[] | null, target?: { x: number; y: number }): void {
    const t = this.refTrace;
    if (!points) {
      t.line.visible = false;
      this.refMarker.visible = false;
      return;
    }
    const n = Math.min(points.length, MAX_TRACE_POINTS);
    for (let i = 0; i < n; i++) {
      t.positions[i * 3] = points[i]!.x;
      t.positions[i * 3 + 1] = points[i]!.y;
      t.positions[i * 3 + 2] = points[i]!.z;
    }
    t.line.geometry.attributes.position!.needsUpdate = true;
    t.line.geometry.setDrawRange(0, n);
    t.line.visible = true;
    if (target) {
      this.refMarker.position.set(target.x, target.y, 0.02);
      this.refMarker.visible = true;
    } else this.refMarker.visible = false;
  }

  currentTrace(): { x: number; y: number; z: number }[] {
    return this.game.flight?.samples.map((s) => s.p) ?? [];
  }

  /** Copies the net's strand end points into the line geometry when they moved. */
  private updateNet(): void {
    const net = this.game.flight?.net ?? restNet();
    if (net === this.drawnNet && net.version === this.drawnNetVersion) return;
    this.drawnNet = net;
    this.drawnNetVersion = net.version;
    const { springA, springB } = net.topo;
    const p = net.pos;
    const out = this.netPositions;
    for (let s = 0; s < springA.length; s++) {
      const a = springA[s]! * 3;
      const b = springB[s]! * 3;
      const o = s * 6;
      out[o] = p[a]!;
      out[o + 1] = p[a + 1]!;
      out[o + 2] = p[a + 2]!;
      out[o + 3] = p[b]!;
      out[o + 4] = p[b + 1]!;
      out[o + 5] = p[b + 2]!;
    }
    this.netLines.geometry.attributes.position!.needsUpdate = true;
  }

  render(alpha: number, frameDt: number): void {
    this.updateNet();
    const f = this.game.flight;
    this.actors.sync(this.game.scene);
    this.actors.update(f && this.game.phase !== 'aiming' && !f.ended ? alpha : 1);
    if (f && this.game.phase !== 'aiming') {
      const a = f.prev;
      const b = f.state;
      const k = f.ended ? 1 : alpha;
      this.ball.position.set(a[0]! + (b[0]! - a[0]!) * k, a[1]! + (b[1]! - a[1]!) * k, a[2]! + (b[2]! - a[2]!) * k);

      // Spin the ball mesh by ω·dt for this frame.
      const wx = b[6]!;
      const wy = b[7]!;
      const wz = b[8]!;
      const w = Math.hypot(wx, wy, wz);
      if (w > 1e-6 && !f.ended) {
        this.tmpV.set(wx / w, wy / w, wz / w);
        this.tmpQ.setFromAxisAngle(this.tmpV, w * frameDt * this.game.timeScale);
        this.spinQ.premultiply(this.tmpQ);
        this.ball.quaternion.copy(this.spinQ);
      }

      // Extend the trace with any new physics samples.
      const samples = f.samples;
      const t = this.trace;
      const n = Math.min(samples.length, MAX_TRACE_POINTS);
      for (let i = this.traceCount; i < n; i++) {
        t.positions[i * 3] = samples[i]!.p.x;
        t.positions[i * 3 + 1] = samples[i]!.p.y;
        t.positions[i * 3 + 2] = samples[i]!.p.z;
      }
      if (n !== this.traceCount) {
        t.line.geometry.attributes.position!.needsUpdate = true;
        t.line.geometry.setDrawRange(0, n);
        this.traceCount = n;
      }
    }
    this.shadow.position.set(this.ball.position.x, 0.008, this.ball.position.z);
    const hgt = Math.max(0, this.ball.position.y - BALL_RADIUS);
    const s = 1 + hgt * 0.15;
    this.shadow.scale.set(s, s, s);
    (this.shadow.material as THREE.MeshBasicMaterial).opacity = 0.35 / (1 + hgt * 0.6);

    this.rig.update(frameDt);
    this.renderer.render(this.scene, this.rig.camera);
  }
}
