import * as THREE from "three";
import { mem, env } from "./state";

// The memory trace: a cluster of neurons and the synapses between them.
// `mem.strength` decides how much of it is still wired together. Every node
// and edge has a rank; when strength falls below it, that piece lets go and
// drifts off.

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DISPLACE = /* glsl */ `
  uniform float uTime;
  uniform float uStrength;

  // A neuron that has dropped out of the trace lets go and drifts outward.
  vec3 displace(vec3 p, vec3 dir, float rank, float seed) {
    float lost = 1.0 - smoothstep(rank - 0.06, rank + 0.06, uStrength);
    p += dir * lost * (0.5 + 0.22 * sin(uTime * 0.35 + seed * 6.2831));
    p += 0.018 * vec3(
      sin(uTime * 0.7 + seed * 11.0),
      cos(uTime * 0.6 + seed * 23.0),
      sin(uTime * 0.5 + seed * 37.0)
    );
    return p;
  }
`;

const NODE_VERT = /* glsl */ `
  ${DISPLACE}
  uniform float uFlash;
  uniform float uPx;
  attribute float aRank;
  attribute float aSize;
  attribute float aSeed;
  attribute vec3 aDir;
  varying float vAlive;
  varying float vHot;
  varying float vWave;
  varying float vDepth;

  void main() {
    float alive = smoothstep(aRank - 0.06, aRank + 0.06, uStrength);
    vec4 mv = modelViewMatrix * vec4(displace(position, aDir, aRank, aSeed), 1.0);
    gl_Position = projectionMatrix * mv;

    float wave = smoothstep(0.35, 0.0, abs(length(position) - (1.0 - uFlash) * 1.7)) * uFlash;
    float twinkle = 0.82 + 0.18 * sin(uTime * 1.6 + aSeed * 41.0);
    gl_PointSize = aSize * uPx * mix(0.42, 1.0, alive) * twinkle * (1.0 + wave * 1.3) * (6.0 / -mv.z);

    vAlive = alive;
    vHot = step(0.86, aSeed);
    vWave = wave;
    vDepth = smoothstep(7.4, 4.7, -mv.z);
  }
`;

const NODE_FRAG = /* glsl */ `
  uniform vec3 uViolet;
  uniform vec3 uMint;
  uniform vec3 uDead;
  uniform float uOpacity;
  varying float vAlive;
  varying float vHot;
  varying float vWave;
  varying float vDepth;

  void main() {
    float d = length(gl_PointCoord - 0.5);
    float halo = pow(smoothstep(0.5, 0.0, d), 2.6) * 0.55;
    float core = smoothstep(0.17, 0.05, d);
    vec3 live = mix(uViolet, uMint, max(vHot, vWave));
    vec3 col = mix(uDead, live, vAlive) + core * 0.35 * vAlive;
    float a = (halo + core) * mix(0.16, 1.0, vAlive) * mix(0.3, 1.0, vDepth) * uOpacity;
    gl_FragColor = vec4(col, a);
  }
`;

// Synapses are drawn as screen-space ribbons so they keep a visible width on
// every display instead of collapsing to a one-pixel GL line.
const EDGE_VERT = /* glsl */ `
  ${DISPLACE}
  uniform vec2 uRes;
  uniform float uWidth;
  attribute vec3 aOther;
  attribute vec3 aDir;
  attribute vec3 aDirO;
  attribute float aRank;
  attribute float aRankO;
  attribute float aSeed;
  attribute float aSeedO;
  attribute float aEdgeSeed;
  attribute float aT;
  attribute float aSide;
  varying float vEdgeAlive;
  varying float vT;
  varying float vSeed;
  varying float vR;
  varying float vSide;
  varying float vDepth;

  void main() {
    vec4 a = projectionMatrix * modelViewMatrix * vec4(displace(position, aDir, aRank, aSeed), 1.0);
    vec4 b = projectionMatrix * modelViewMatrix * vec4(displace(aOther, aDirO, aRankO, aSeedO), 1.0);
    vec2 sa = a.xy / a.w * uRes;
    vec2 sb = b.xy / b.w * uRes;
    vec2 along = normalize(sb - sa + vec2(1e-5));
    vec2 normal = vec2(-along.y, along.x) * aSide * (aT > 0.5 ? -1.0 : 1.0);
    gl_Position = a;
    gl_Position.xy += normal * uWidth / uRes * a.w;

    float edgeRank = min(0.95, max(aRank, aRankO) + 0.03);
    vEdgeAlive = smoothstep(edgeRank - 0.05, edgeRank + 0.05, uStrength);
    vT = aT;
    vSeed = aEdgeSeed;
    vR = length(position);
    vSide = aSide;
    vDepth = smoothstep(7.4, 4.7, a.w);
  }
`;

const EDGE_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uFlash;
  uniform float uOpacity;
  uniform vec3 uViolet;
  uniform vec3 uMint;
  varying float vEdgeAlive;
  varying float vT;
  varying float vSeed;
  varying float vR;
  varying float vSide;
  varying float vDepth;

  void main() {
    float speed = 0.16 + vSeed * 0.22;
    float phase = uTime * speed + vSeed * 9.0;
    // Only some synapses carry a signal on any given cycle.
    float firing = step(0.6, fract(sin(floor(phase) * 12.9898 + vSeed * 78.233) * 43758.5453));
    float pulse = smoothstep(0.1, 0.0, abs(fract(phase) - vT)) * firing;
    float wave = smoothstep(0.35, 0.0, abs(vR - (1.0 - uFlash) * 1.7)) * uFlash;
    float soft = 1.0 - vSide * vSide;
    vec3 col = mix(uViolet, uMint, clamp(pulse + wave, 0.0, 1.0));
    float a = vEdgeAlive * soft * (0.3 + 0.9 * pulse + 0.7 * wave) * mix(0.25, 1.0, vDepth) * uOpacity;
    gl_FragColor = vec4(col, a);
  }
`;

export function initEngram(canvas: HTMLCanvasElement) {
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
  } catch {
    canvas.remove();
    return;
  }

  const px = Math.min(window.devicePixelRatio || 1, 2);
  renderer.setPixelRatio(px);
  renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 50);
  camera.position.z = 6;

  const N = env.mobile ? 240 : 460;
  const rand = mulberry32(1885);

  const pos = new Float32Array(N * 3);
  const dir = new Float32Array(N * 3);
  const rank = new Float32Array(N);
  const size = new Float32Array(N);
  const seed = new Float32Array(N);

  for (let i = 0; i < N; i++) {
    const u = rand() * 2 - 1;
    const th = rand() * Math.PI * 2;
    const s = Math.sqrt(1 - u * u);
    const r = 0.3 + 0.7 * Math.pow(rand(), 0.42);
    let x = s * Math.cos(th) * r * 1.28;
    let y = u * r * 0.98;
    const z = s * Math.sin(th) * r * 1.05;
    x += Math.sign(x) * 0.1; // faint split between two lobes
    if (y < 0) y *= 0.78;
    pos.set([x, y, z], i * 3);

    const len = Math.hypot(x, y, z) || 1;
    dir.set(
      [x / len + (rand() - 0.5) * 0.9, y / len + (rand() - 0.5) * 0.9, z / len + (rand() - 0.5) * 0.9],
      i * 3
    );
    rank[i] = 0.02 + 0.9 * rand();
    seed[i] = rand();
    size[i] = 11 + 16 * Math.pow(rand(), 3) + (seed[i] > 0.86 ? 9 : 0);
  }

  // Wire each neuron to its nearest neighbours.
  const K = 3;
  const pairs = new Set<number>();
  for (let i = 0; i < N; i++) {
    const best: { j: number; d: number }[] = [];
    for (let j = 0; j < N; j++) {
      if (i === j) continue;
      const dx = pos[i * 3] - pos[j * 3];
      const dy = pos[i * 3 + 1] - pos[j * 3 + 1];
      const dz = pos[i * 3 + 2] - pos[j * 3 + 2];
      const d = dx * dx + dy * dy + dz * dz;
      if (best.length < K) {
        best.push({ j, d });
        best.sort((a, b) => a.d - b.d);
      } else if (d < best[K - 1].d) {
        best[K - 1] = { j, d };
        best.sort((a, b) => a.d - b.d);
      }
    }
    for (const b of best) pairs.add(Math.min(i, b.j) * N + Math.max(i, b.j));
  }

  // Four vertices per synapse: both ends, both sides of the ribbon.
  const E = pairs.size;
  const ePos = new Float32Array(E * 12);
  const eOther = new Float32Array(E * 12);
  const eDir = new Float32Array(E * 12);
  const eDirO = new Float32Array(E * 12);
  const eRank = new Float32Array(E * 4);
  const eRankO = new Float32Array(E * 4);
  const eSeed = new Float32Array(E * 4);
  const eSeedO = new Float32Array(E * 4);
  const eEdgeSeed = new Float32Array(E * 4);
  const eT = new Float32Array(E * 4);
  const eSide = new Float32Array(E * 4);
  const eIndex = new Uint32Array(E * 6);
  let e = 0;
  for (const key of pairs) {
    const ends = [Math.floor(key / N), key % N];
    const edgeSeed = rand();
    for (let k = 0; k < 4; k++) {
      const end = k >> 1;
      const n = ends[end];
      const o = ends[1 - end];
      const v = e * 4 + k;
      ePos.set([pos[n * 3], pos[n * 3 + 1], pos[n * 3 + 2]], v * 3);
      eOther.set([pos[o * 3], pos[o * 3 + 1], pos[o * 3 + 2]], v * 3);
      eDir.set([dir[n * 3], dir[n * 3 + 1], dir[n * 3 + 2]], v * 3);
      eDirO.set([dir[o * 3], dir[o * 3 + 1], dir[o * 3 + 2]], v * 3);
      eRank[v] = rank[n];
      eRankO[v] = rank[o];
      eSeed[v] = seed[n];
      eSeedO[v] = seed[o];
      eEdgeSeed[v] = edgeSeed;
      eT[v] = end;
      eSide[v] = k % 2 ? 1 : -1;
    }
    eIndex.set([e * 4, e * 4 + 1, e * 4 + 2, e * 4 + 2, e * 4 + 1, e * 4 + 3], e * 6);
    e++;
  }

  const shared = {
    uTime: { value: 0 },
    uStrength: { value: 1 },
    uFlash: { value: 0 },
    uOpacity: { value: 1 },
    uViolet: { value: new THREE.Color("#8a78ff") },
    uMint: { value: new THREE.Color("#7df3d2") },
  };

  const nodeGeo = new THREE.BufferGeometry();
  nodeGeo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  nodeGeo.setAttribute("aDir", new THREE.BufferAttribute(dir, 3));
  nodeGeo.setAttribute("aRank", new THREE.BufferAttribute(rank, 1));
  nodeGeo.setAttribute("aSize", new THREE.BufferAttribute(size, 1));
  nodeGeo.setAttribute("aSeed", new THREE.BufferAttribute(seed, 1));
  const nodeMat = new THREE.ShaderMaterial({
    vertexShader: NODE_VERT,
    fragmentShader: NODE_FRAG,
    uniforms: { ...shared, uPx: { value: px }, uDead: { value: new THREE.Color("#4b4666") } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const edgeGeo = new THREE.BufferGeometry();
  edgeGeo.setIndex(new THREE.BufferAttribute(eIndex, 1));
  edgeGeo.setAttribute("position", new THREE.BufferAttribute(ePos, 3));
  edgeGeo.setAttribute("aOther", new THREE.BufferAttribute(eOther, 3));
  edgeGeo.setAttribute("aDir", new THREE.BufferAttribute(eDir, 3));
  edgeGeo.setAttribute("aDirO", new THREE.BufferAttribute(eDirO, 3));
  edgeGeo.setAttribute("aRank", new THREE.BufferAttribute(eRank, 1));
  edgeGeo.setAttribute("aRankO", new THREE.BufferAttribute(eRankO, 1));
  edgeGeo.setAttribute("aSeed", new THREE.BufferAttribute(eSeed, 1));
  edgeGeo.setAttribute("aSeedO", new THREE.BufferAttribute(eSeedO, 1));
  edgeGeo.setAttribute("aEdgeSeed", new THREE.BufferAttribute(eEdgeSeed, 1));
  edgeGeo.setAttribute("aT", new THREE.BufferAttribute(eT, 1));
  edgeGeo.setAttribute("aSide", new THREE.BufferAttribute(eSide, 1));
  const edgeMat = new THREE.ShaderMaterial({
    vertexShader: EDGE_VERT,
    fragmentShader: EDGE_FRAG,
    uniforms: { ...shared, uRes: { value: new THREE.Vector2(1, 1) }, uWidth: { value: 1.1 * px } },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });

  const group = new THREE.Group();
  const edges = new THREE.Mesh(edgeGeo, edgeMat);
  const nodes = new THREE.Points(nodeGeo, nodeMat);
  edges.frustumCulled = false;
  nodes.frustumCulled = false;
  group.add(edges, nodes);
  scene.add(group);

  let halfW = 1;
  let fit = 1;
  function resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    renderer.setSize(w, h, false);
    edgeMat.uniforms.uRes.value.set((w * px) / 2, (h * px) / 2);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    const halfH = Math.tan((camera.fov * Math.PI) / 360) * camera.position.z;
    halfW = halfH * camera.aspect;
    fit = Math.min(1, halfW / 1.9); // shrink on narrow screens so it never clips
  }
  resize();
  window.addEventListener("resize", resize);

  const pointer = { x: 0, y: 0, tx: 0, ty: 0 };
  if (!env.reduced) {
    window.addEventListener("pointermove", (ev) => {
      pointer.tx = (ev.clientX / window.innerWidth) * 2 - 1;
      pointer.ty = (ev.clientY / window.innerHeight) * 2 - 1;
    });
  }

  const clock = new THREE.Clock();
  let spin = 0;
  function frame() {
    requestAnimationFrame(frame);
    if (document.hidden) return;
    const dt = Math.min(clock.getDelta(), 0.05);
    if (mem.opacity < 0.005) {
      if (shared.uOpacity.value !== 0) {
        shared.uOpacity.value = 0;
        renderer.clear();
      }
      return;
    }

    if (!env.reduced) {
      shared.uTime.value += dt * (0.35 + 0.65 * mem.strength);
      spin += dt * 0.07;
      pointer.x += (pointer.tx - pointer.x) * 0.04;
      pointer.y += (pointer.ty - pointer.y) * 0.04;
    }
    shared.uStrength.value = mem.strength;
    shared.uFlash.value = mem.flash;
    shared.uOpacity.value = mem.opacity;

    group.position.x = mem.x * halfW;
    group.position.y = mem.y * 1.2;
    group.scale.setScalar(mem.scale * fit);
    group.rotation.y = spin + pointer.x * 0.25;
    group.rotation.x = 0.12 + pointer.y * 0.12;

    renderer.render(scene, camera);
  }
  frame();
}
