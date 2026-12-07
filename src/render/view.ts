/**
 * Three.js view: reads game state and draws it. Never writes to the physics.
 *
 * Milestone 5: the training ground and the night stadium (environment.ts),
 * people in kit (actors.ts), the kicker's run-up, real-time shadows, replays
 * of goals from the recorded states (replayPlayer.ts), and quality levels
 * that Auto adjusts to hold 60 fps (quality.ts).
 */
import * as THREE from 'three';
import type { Game } from '../game/game';
import type { ReplayRecording } from '../game/replay';
import { BALL_RADIUS, PHYSICS_HZ, SHOT_TIMEOUT } from '../physics/constants';
import type { Flight } from '../physics/flight';
import { type Net, restNet } from '../physics/net';
import { ActorsView } from './actors';
import { CameraRig } from './camera';
import { type Environment, type EnvironmentKind, buildEnvironment, fitShadow } from './environment';
import { type KickerPlacement, launchCurl, placeKicker } from './kicker';
import { AutoQuality, QUALITY, type QualityLevel, autoStart } from './quality';
import { ReplayPlayer } from './replayPlayer';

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
  private env: Environment | null = null;
  private envs = new Map<EnvironmentKind, Environment>();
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
  /** Interpolated rig points for this frame, one array per rig. */
  private liveRigs: Float32Array[] = [];
  private kicker: KickerPlacement;
  /** Graphics level in use, and the Auto controller when the setting is Auto. */
  level: QualityLevel = 'high';
  private auto: AutoQuality | null = null;
  private replay: ReplayPlayer | null = null;
  private onReplayEnd: (() => void) | null = null;
  private excitement = 0;
  private exciteUntil = 0;
  private clockS = 0;

  constructor(container: HTMLElement, private game: Game) {
    // Multisampling only where the screen is coarse; phones render above 1×.
    const dpr = window.devicePixelRatio || 1;
    this.renderer = new THREE.WebGLRenderer({ antialias: dpr < 1.5, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(dpr, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    container.appendChild(this.renderer.domElement);
    this.rig = new CameraRig();

    const topo = restNet().topo;
    this.netPositions = new Float32Array(topo.springA.length * 6);
    const netGeo = new THREE.BufferGeometry();
    netGeo.setAttribute('position', new THREE.BufferAttribute(this.netPositions, 3));
    this.netLines = new THREE.LineSegments(
      netGeo,
      new THREE.LineBasicMaterial({ color: '#f0f0f0', transparent: true, opacity: 0.6 }),
    );
    this.netLines.frustumCulled = false;
    this.scene.add(this.netLines);

    this.ball = new THREE.Mesh(
      new THREE.SphereGeometry(BALL_RADIUS, 32, 16),
      new THREE.MeshLambertMaterial({ map: ballTexture() }),
    );
    this.ball.castShadow = true;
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

    this.kicker = placeKicker(game.spot, 0);
    this.setEnvironment('training');

    game.on('reset', () => this.onReset());
    game.on('kick', () => {
      this.traceCount = 0;
      this.marker.visible = false;
      const s = game.shot;
      this.kicker = placeKicker(game.spot, s ? launchCurl(s.launch.velocity, s.launch.spin) : 0);
      // The kick view, held through the flight and the result (camera.ts).
      this.rig.setPull(true);
      if (game.phase === 'runup') this.excite(0.25, game.kickRunUp + 0.6);
    });
    game.on('end', () => {
      const c = game.flight?.crossing;
      if (c) {
        this.marker.position.set(c.position.x, c.position.y, 0.01);
        this.marker.visible = true;
      }
      this.rig.setFollow(null);
      if (game.stats?.result === 'goal') this.excite(1, 4.5);
    });
    this.onReset();
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  private onReset(): void {
    const { spot } = this.game;
    this.ball.position.set(spot.x, BALL_RADIUS, spot.z);
    this.ball.quaternion.identity();
    this.spinQ.identity();
    // The previous trace is cleared before the next kick: no path guides the aim.
    this.traceCount = 0;
    this.trace.line.geometry.setDrawRange(0, 0);
    this.marker.visible = false;
    this.kicker = placeKicker(spot, 0);
    this.stopReplay();
    this.rig.setSpot(spot);
    this.rig.snapBack();
    if (this.env) fitShadow(this.env.sun, spot);
  }

  /** Training ground or stadium. */
  setEnvironment(kind: EnvironmentKind): void {
    if (this.env?.kind === kind) return;
    if (this.env) this.scene.remove(this.env.group);
    let env = this.envs.get(kind);
    if (!env) {
      env = buildEnvironment(kind);
      this.envs.set(kind, env);
    }
    this.env = env;
    this.scene.add(env.group);
    this.scene.background = env.background;
    this.scene.fog = env.fog;
    this.actors.setKits(env.kits);
    this.applyLevel(this.level);
    fitShadow(env.sun, this.game.spot);
  }

  get environment(): EnvironmentKind {
    return this.env?.kind ?? 'training';
  }

  /**
   * Graphics setting (spec, "Graphics quality"): Auto adjusts the level to
   * hold 60 fps; Low, Medium and High fix it.
   */
  setQuality(q: 'auto' | QualityLevel): void {
    if (q === 'auto') {
      const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
      this.auto = new AutoQuality(autoStart(touch));
      this.applyLevel(this.auto.level);
    } else {
      this.auto = null;
      this.applyLevel(q);
    }
  }

  get autoQuality(): boolean {
    return this.auto !== null;
  }

  private applyLevel(level: QualityLevel): void {
    this.level = level;
    const spec = QUALITY[level];
    const dpr = window.devicePixelRatio || 1;
    this.renderer.setPixelRatio(Math.min(dpr, spec.maxPixelRatio));
    const sun = this.env?.sun;
    if (sun) {
      sun.castShadow = spec.shadows;
      if (spec.shadows && sun.shadow.mapSize.x !== spec.shadowMapSize) {
        sun.shadow.mapSize.set(spec.shadowMapSize, spec.shadowMapSize);
        sun.shadow.map?.dispose();
        sun.shadow.map = null;
      }
    }
    this.actors.setShadows(spec.shadows);
    this.ball.castShadow = spec.shadows;
    this.env?.setQuality(level);
    this.resize();
  }

  /** Feeds a frame time to Auto quality. */
  sampleFrame(dt: number): void {
    if (!this.auto) return;
    const next = this.auto.sample(dt);
    if (next) this.applyLevel(next);
  }

  /** The crowd's excitement (stadium): `level` 0–1 for `seconds`. */
  excite(level: number, seconds: number): void {
    this.excitement = level;
    this.exciteUntil = this.clockS + seconds;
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

  // ---------------------------------------------------------------------------
  // Replays

  get replaying(): boolean {
    return this.replay !== null;
  }

  get replayAngle(): string | null {
    return this.replay?.angle ?? null;
  }

  /** The replay's time and flight this frame, for its sounds. */
  get replayFrame(): { t: number; flight: Flight } | null {
    return this.replay ? { t: this.replay.frame.t, flight: this.replay.rec.flight } : null;
  }

  /** Plays a recorded shot back; `onEnd` runs when it finishes or is skipped. */
  playReplay(rec: ReplayRecording, onEnd: () => void): void {
    this.stopReplay();
    this.replay = new ReplayPlayer(rec, this.game.spot);
    this.onReplayEnd = onEnd;
    this.trace.line.visible = false;
    this.marker.visible = false;
    this.drawnNet = null;
  }

  stopReplay(): void {
    if (!this.replay) return;
    this.replay = null;
    this.trace.line.visible = true;
    this.marker.visible = !!this.game.flight?.crossing && this.game.phase === 'done';
    this.rig.setOverride(null);
    this.drawnNet = null;
    this.drawnNetVersion = -1;
    const cb = this.onReplayEnd;
    this.onReplayEnd = null;
    cb?.();
  }

  // ---------------------------------------------------------------------------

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
  private updateNet(pos?: ArrayLike<number>): void {
    let p: ArrayLike<number>;
    let topo = restNet().topo;
    if (pos) p = pos;
    else {
      const net = this.game.flight?.net ?? restNet();
      if (net === this.drawnNet && net.version === this.drawnNetVersion) return;
      this.drawnNet = net;
      this.drawnNetVersion = net.version;
      p = net.pos;
      topo = net.topo;
    }
    const { springA, springB } = topo;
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

  /** Rig points of the game's scene at render interpolation `alpha`. */
  private interpolatedRigs(alpha: number): Float32Array[] {
    const rigs = this.game.scene?.rigs ?? [];
    while (this.liveRigs.length < rigs.length) this.liveRigs.push(new Float32Array(0));
    rigs.forEach((r, i) => {
      let out = this.liveRigs[i]!;
      if (out.length !== r.pts.length) out = this.liveRigs[i] = new Float32Array(r.pts.length);
      const p = r.pts;
      const q = r.prev;
      for (let k = 0; k < p.length; k++) out[k] = q[k]! + (p[k]! - q[k]!) * alpha;
    });
    return this.liveRigs.slice(0, rigs.length);
  }

  render(alpha: number, frameDt: number): void {
    this.clockS += frameDt;
    if (this.clockS > this.exciteUntil) this.excitement = 0;
    this.env?.update(frameDt, this.excitement);
    this.actors.sync(this.game.scene);

    const rp = this.replay;
    if (rp && !rp.update(frameDt)) this.stopReplay();
    if (this.replay) {
      const fr = this.replay.frame;
      this.updateNet(fr.net.length ? fr.net : undefined);
      this.actors.update(fr.rigs, fr.t, this.kicker);
      this.ball.position.copy(fr.ball);
      this.ball.quaternion.copy(fr.ballQuat);
      const cam = this.replay.camera(frameDt);
      this.rig.setOverride(cam.pos, cam.target, cam.fov);
    } else {
      this.renderLive(alpha, frameDt);
    }

    this.shadow.visible = !this.ball.castShadow || !QUALITY[this.level].shadows;
    this.shadow.position.set(this.ball.position.x, 0.008, this.ball.position.z);
    const hgt = Math.max(0, this.ball.position.y - BALL_RADIUS);
    const s = 1 + hgt * 0.15;
    this.shadow.scale.set(s, s, s);
    (this.shadow.material as THREE.MeshBasicMaterial).opacity = 0.35 / (1 + hgt * 0.6);

    if (!this.replay) this.rig.update(frameDt);
    this.renderer.render(this.scene, this.rig.camera);
  }

  private renderLive(alpha: number, frameDt: number): void {
    this.updateNet();
    const f = this.game.flight;
    const phase = this.game.phase;
    const live = f && phase !== 'aiming' && phase !== 'runup' && !f.ended;
    const a = live ? alpha : 1;
    this.actors.update(this.interpolatedRigs(a), this.game.clock(alpha), this.kicker);
    if (f && phase !== 'aiming' && phase !== 'runup') {
      const pa = f.prev;
      const b = f.state;
      const k = f.ended ? 1 : alpha;
      this.ball.position.set(pa[0]! + (b[0]! - pa[0]!) * k, pa[1]! + (b[1]! - pa[1]!) * k, pa[2]! + (b[2]! - pa[2]!) * k);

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
      if (phase === 'flying') this.rig.setFollow(this.ball.position);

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
  }
}
