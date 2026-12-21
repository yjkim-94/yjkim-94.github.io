import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

// ---- Tunables ---------------------------------------------------------------
const TURNS = 2.1;                 // helix turns along the axis
const TILT_DEG = 35;               // axis tilt from vertical, lower-left -> upper-right
const RADIUS = 1.8;                // helix radius (world units)
const LENGTH = 7.5;                // helix length (world units)
const STRAND_B_PHASE = Math.PI;    // strand B exactly opposite strand A, so every crossing is visible
const RIBBON_WIDTH = 0.24;         // flat ribbon width of each strand
const STRAND_POINTS = 2600;        // dust points per strand (spread across the ribbon)
const CORE_POINTS = 1800;          // dense bright core-line points per strand
const STRAND_JITTER = 0.025;       // Gaussian sigma of strand dust off the ribbon surface
const STRAND_SIZE = 0.085;         // typical strand point size (world units)
const RUNGS_PER_TURN = 10;         // base pairs per turn
const RUNG_POINTS = 110;           // points per rung (>= 28)
const RUNG_GAP = 0.1;              // fraction of the rung left empty in the middle
const RUNG_BRIGHT = 0.9;           // base-pair brightness (~ alpha)
const RUNG_EDGE = [0.7, 1.3];      // rung brightness factor: middle .. strand end
const STRAND_BRIGHT = [0.2, 0.5];  // strand dust brightness range
const CORE_BRIGHT = [0.4, 0.7];   // core-line brightness range
const DUST_BRIGHT = [0.12, 0.42];  // ambient dust brightness range
const NODE_CORE_BRIGHT = 2.2;     // nodes must read clearly against the strands
const NODE_RING_BRIGHT = 1.4;
const NODE_CORE_SIZE = STRAND_SIZE * 2;          // core point ~2x strand point
const NODE_RING_SIZE = RIBBON_WIDTH * 2;         // ring diameter = ribbon width x 1.6 x ~1.3 (ring sits at 0.8 of sprite radius)
const RING_PX = 2.2;               // ring thickness (CSS px)
const DEPTH_RANGE = [0.5, 1.0];    // brightness factor: back .. front
const SIZE_BACK = 0.75;            // point size factor at the back (front = 1)
const FLICKER = 0.12;              // twinkle amplitude
const DUST_POINTS = 600;           // ambient particles
const DUST_RADIUS = 4.4;           // ambient dust cloud radius
const DUST_DRIFT = 0.22;           // ambient drift amplitude (world units)
const COLOR_A = '#8fd6bd';         // strand A + base pairs
const COLOR_B = '#cfe8dc';         // strand B
const COLOR_NODE = '#d9a85b';      // ring nodes (only warm color)
const BLOOM = { strength: 0.7, radius: 0.55, threshold: 0.05 };
const SPIN_SECONDS = 40;           // seconds per turn about the helix axis
const BOB = 0.08;                  // bob amplitude (world units)
const PARALLAX_DEG = 4;            // max mouse parallax
const CAMERA_Z = 13;
const CAMERA_FOV = 40;
const STILL_TIME = 3;              // time (s) used for the reduced-motion still frame
// Labels: placed on the node's side facing away from the helix axis
const LABEL_OFFSET = 70;           // px from the node along the screen-space radial direction
const LABEL_CLEAR = 10;            // min px gap between chip and the strands' screen band
const LABEL_MARGIN = 8;            // px kept free inside the card edge and between chips
const LABEL_HYSTERESIS = 0.3;      // fraction of the screen radius a node must pass before its label switches side (keeps leader lines outside the helix); does not change flip frequency, the hover/focus pause is the mitigation
const LABEL_EASE = 5;              // 1/s, side-switch smoothing
const LABEL_FADE = [0.15, 0.7];    // |side blend| range over which the chip fades in
// Node placement on the strands: t in 0..1 along the axis, and the strand.
// Order matches the a[data-node] links in index.html (their text is the label).
const NODES = [
  { t: 0.17, strand: 0 },
  { t: 0.40, strand: 1 },
  { t: 0.62, strand: 0 },
  { t: 0.84, strand: 1 },
];
const TAU = Math.PI * 2;

// ---- Setup / fallback -------------------------------------------------------
const params = new URLSearchParams(location.search);
const card = document.getElementById('helix-card');
const canvas = document.getElementById('helix-stage');
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

let renderer = null;
if (params.get('webgl') !== '0') {
  try {
    renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: false, powerPreference: 'high-performance' });
  } catch (e) {
    renderer = null;
  }
}
window.helixNodes = [];
if (!renderer) {
  card.classList.add('no-webgl');
} else {
  start(renderer);
}

function start(renderer) {
  card.classList.add('is-live');
  const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
  renderer.setPixelRatio(pixelRatio);
  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.9;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(CAMERA_FOV, 1, 0.1, 100);
  camera.position.set(0, 0, CAMERA_Z);

  // rig (parallax + bob) -> tilt (axis tilt) -> spin (rotation about the helix axis)
  const rig = new THREE.Group();
  const tilt = new THREE.Group();
  const spin = new THREE.Group();
  tilt.rotation.z = -THREE.MathUtils.degToRad(TILT_DEG);
  rig.add(tilt);
  tilt.add(spin);
  scene.add(rig);

  // ---- deterministic randomness
  let seedState = 7;
  const rand = () => {
    seedState = (seedState + 0x6d2b79f5) | 0;
    let t = Math.imul(seedState ^ (seedState >>> 15), 1 | seedState);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const gauss = () => {
    let u = 0;
    while (u === 0) u = rand();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
  };
  const smooth = (a, b, x) => {
    const k = Math.min(Math.max((x - a) / (b - a), 0), 1);
    return k * k * (3 - 2 * k);
  };

  // ---- shader material shared by every particle layer
  const uTime = { value: 0 };
  const uScale = { value: 1 };
  const makeMaterial = (drift, ring) => new THREE.ShaderMaterial({
    uniforms: {
      uTime, uScale,
      uNear: { value: CAMERA_Z - RADIUS * 1.05 },
      uFar: { value: CAMERA_Z + RADIUS * 1.05 },
      uDrift: { value: drift },
      uDepth: { value: new THREE.Vector2(...DEPTH_RANGE) },
      uSizeBack: { value: SIZE_BACK },
      uFlicker: { value: FLICKER },
      uRingPx: { value: RING_PX * pixelRatio },
    },
    defines: ring ? { RING: 1 } : {},
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */`
      uniform float uTime, uScale, uNear, uFar, uDrift, uSizeBack, uFlicker;
      uniform vec2 uDepth;
      attribute vec3 aColor;
      attribute float aSize, aSeed;
      varying vec3 vColor;
      varying float vSize;
      void main() {
        vec3 p = position + uDrift * vec3(
          sin(uTime * 0.12 + aSeed * 40.0),
          sin(uTime * 0.10 + aSeed * 71.0),
          cos(uTime * 0.09 + aSeed * 23.0));
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        float vz = -mv.z;
        float front = 1.0 - smoothstep(uNear, uFar, vz);   // 1 = nearest the camera
        float depth = mix(uDepth.x, uDepth.y, front);
        float flick = (1.0 - uFlicker) + uFlicker * sin(uTime * (1.5 + aSeed * 3.0) + aSeed * 60.0);
        vColor = aColor * depth * flick;
        gl_PointSize = max(aSize * uScale / vz * mix(uSizeBack, 1.0, front), 1.0);
        vSize = gl_PointSize;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      uniform float uRingPx;
      varying vec3 vColor;
      varying float vSize;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        if (d > 1.0) discard;
        #ifdef RING
          float a = smoothstep(uRingPx / vSize, 0.0, abs(d - 0.8));
        #else
          float s = 1.0 - smoothstep(0.0, 1.0, d);
          float a = s * s;
        #endif
        gl_FragColor = vec4(vColor, a);
      }`,
  });

  const makeBuilder = () => {
    const pos = [], col = [], size = [], seed = [];
    return {
      add(x, y, z, color, bright, s) {
        pos.push(x, y, z);
        col.push(color.r * bright, color.g * bright, color.b * bright);
        size.push(s);
        seed.push(rand());
      },
      points(material) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.setAttribute('aColor', new THREE.Float32BufferAttribute(col, 3));
        g.setAttribute('aSize', new THREE.Float32BufferAttribute(size, 1));
        g.setAttribute('aSeed', new THREE.Float32BufferAttribute(seed, 1));
        const p = new THREE.Points(g, material);
        p.frustumCulled = false;
        return p;
      },
    };
  };

  const cA = new THREE.Color(COLOR_A), cB = new THREE.Color(COLOR_B), cN = new THREE.Color(COLOR_NODE);
  const phases = [0, STRAND_B_PHASE];
  const colors = [cA, cB];
  const lerp = (r, k) => r[0] + (r[1] - r[0]) * k;
  const strandAt = (t, strand, out) => {
    const th = phases[strand] + t * TURNS * TAU;
    return out.set(RADIUS * Math.cos(th), (t - 0.5) * LENGTH, RADIUS * Math.sin(th));
  };
  // ribbon width direction = tangent x radial: the ribbon lies flat on the helix cylinder
  const tan = new THREE.Vector3(), rad = new THREE.Vector3();
  const ribbonDir = (t, strand, out) => {
    const th = phases[strand] + t * TURNS * TAU, k = TURNS * TAU;
    tan.set(-RADIUS * Math.sin(th) * k, LENGTH, RADIUS * Math.cos(th) * k);
    rad.set(Math.cos(th), 0, Math.sin(th));
    return out.crossVectors(tan, rad).normalize();
  };
  const taper = (t) => smooth(0, 0.07, t) * smooth(1, 0.93, t);

  // ---- helix: ribbon dust + core line + base pairs
  const helix = makeBuilder();
  const c = new THREE.Vector3(), c2 = new THREE.Vector3(), w = new THREE.Vector3();
  for (let s = 0; s < 2; s++) {
    for (let i = 0; i < STRAND_POINTS; i++) {
      const t = rand(), u = (rand() - 0.5) * RIBBON_WIDTH;
      strandAt(t, s, c);
      ribbonDir(t, s, w);
      helix.add(
        c.x + w.x * u + gauss() * STRAND_JITTER, c.y + w.y * u + gauss() * STRAND_JITTER, c.z + w.z * u + gauss() * STRAND_JITTER,
        colors[s], lerp(STRAND_BRIGHT, rand()) * taper(t), STRAND_SIZE * (0.6 + 0.8 * rand()));
    }
    for (let i = 0; i < CORE_POINTS; i++) {
      const t = rand();
      strandAt(t, s, c);
      helix.add(
        c.x + gauss() * 0.01, c.y + gauss() * 0.01, c.z + gauss() * 0.01,
        colors[s], lerp(CORE_BRIGHT, rand()) * taper(t), STRAND_SIZE * (0.8 + 0.3 * rand()));
    }
  }
  const rungs = Math.round(TURNS * RUNGS_PER_TURN);
  for (let i = 0; i < rungs; i++) {
    const t = (i + 0.5) / rungs;
    strandAt(t, 0, c);
    strandAt(t, 1, c2);
    for (let j = 0; j < RUNG_POINTS; j++) {
      const u = (j + 0.5) / RUNG_POINTS;
      if (Math.abs(u - 0.5) < RUNG_GAP / 2) continue;   // two half-bars
      helix.add(
        c.x + (c2.x - c.x) * u + gauss() * 0.008,
        c.y + (c2.y - c.y) * u + gauss() * 0.008,
        c.z + (c2.z - c.z) * u + gauss() * 0.008,
        cA, RUNG_BRIGHT * lerp(RUNG_EDGE, Math.abs(2 * u - 1)) * taper(t), STRAND_SIZE * (0.9 + 0.2 * rand()));
    }
  }
  spin.add(helix.points(makeMaterial(0, false)));

  // ---- ring nodes (they rotate with the helix)
  const nodeCore = makeBuilder(), nodeRing = makeBuilder();
  const nodeLocal = NODES.map((n) => {
    const p = strandAt(n.t, n.strand, new THREE.Vector3());
    nodeCore.add(p.x, p.y, p.z, cN, NODE_CORE_BRIGHT, NODE_CORE_SIZE);
    nodeRing.add(p.x, p.y, p.z, cN, NODE_RING_BRIGHT, NODE_RING_SIZE);
    return p;
  });
  spin.add(nodeCore.points(makeMaterial(0, false)));
  spin.add(nodeRing.points(makeMaterial(0, true)));

  // ---- ambient dust (drifts, does not spin)
  const dust = makeBuilder();
  for (let i = 0; i < DUST_POINTS; i++) {
    const r = DUST_RADIUS * Math.cbrt(rand());
    const th = rand() * TAU, ph = Math.acos(2 * rand() - 1);
    dust.add(
      r * Math.sin(ph) * Math.cos(th),
      r * Math.cos(ph) * 1.25,
      r * Math.sin(ph) * Math.sin(th),
      rand() < 0.5 ? cA : cB, lerp(DUST_BRIGHT, rand()), 0.02 + 0.03 * rand());
  }
  tilt.add(dust.points(makeMaterial(DUST_DRIFT, false)));

  // ---- post-processing
  const composer = new EffectComposer(renderer);
  composer.setPixelRatio(pixelRatio);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), BLOOM.strength, BLOOM.radius, BLOOM.threshold);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  // glow over a transparent canvas: premultiplied alpha must cover the colour, or dim pixels turn dark
  composer.addPass(new ShaderPass({
    uniforms: { tDiffuse: { value: null } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform sampler2D tDiffuse; varying vec2 vUv; void main() { vec3 c = texture2D(tDiffuse, vUv).rgb; gl_FragColor = vec4(c, max(c.r, max(c.g, c.b))); }',
  }));

  // ---- node labels (HTML chips + leader lines)
  const leaders = document.getElementById('helix-leaders');
  const svgNS = 'http://www.w3.org/2000/svg';
  const chipEls = card.querySelectorAll('a[data-node]');
  const chips = NODES.map((n, i) => {
    const chip = chipEls[i];
    const line = document.createElementNS(svgNS, 'line');
    leaders.appendChild(line);
    window.helixNodes.push({ id: i, x: 0, y: 0, visible: false });
    return { chip, line, w: 0, h: 0, side: 0, s: 0 };   // side: +-1 target, s: eased blend
  });
  const measure = () => {
    for (const ch of chips) { ch.w = ch.chip.offsetWidth; ch.h = ch.chip.offsetHeight; }
  };

  let W = 1, H = 1;
  const v = new THREE.Vector3(), axisLocal = new THREE.Vector3();
  const nodeS = { x: 0, y: 0, z: 0 }, axS = { x: 0, y: 0, z: 0 }, axS2 = { x: 0, y: 0, z: 0 };
  const toScreen = (local, o) => {
    v.copy(local).applyMatrix4(spin.matrixWorld);
    o.z = v.z;                                   // world z, toward the camera
    v.project(camera);
    o.x = (v.x * 0.5 + 0.5) * W;
    o.y = (-v.y * 0.5 + 0.5) * H;
    return o;
  };
  function updateNodes(dt) {
    scene.updateMatrixWorld();
    camera.updateMatrixWorld();   // the camera is not in the scene; without this the first frame projects with a stale view matrix (NaN on the axis plane)
    const radiusPx = RADIUS * (uScale.value / pixelRatio) / (CAMERA_Z - RADIUS);   // strands' screen half-width
    const placed = [];
    for (let i = 0; i < NODES.length; i++) {
      const n = NODES[i], ch = chips[i], out = window.helixNodes[i];
      toScreen(nodeLocal[i], nodeS);
      const front = smooth(CAMERA_Z + RADIUS, CAMERA_Z - RADIUS, CAMERA_Z - nodeS.z); // 1 = near camera
      out.x = nodeS.x;
      out.y = nodeS.y;
      out.visible = Number.isFinite(out.x) && Number.isFinite(out.y) && out.x > 0 && out.x < W && out.y > 0 && out.y < H;
      ch.chip.hidden = !out.visible;
      ch.line.style.display = out.visible ? '' : 'none';
      if (!out.visible) continue;
      if (!ch.w) { ch.w = ch.chip.offsetWidth; ch.h = ch.chip.offsetHeight; }   // measured while hidden = 0: retry once shown

      // screen-space axis direction u and its perpendicular p (up-left side); the node's radial offset is its p-component
      toScreen(axisLocal.set(0, (n.t - 0.5) * LENGTH, 0), axS);
      toScreen(axisLocal.set(0, (n.t - 0.45) * LENGTH, 0), axS2);
      const ul = Math.hypot(axS2.x - axS.x, axS2.y - axS.y) || 1;
      const px = (axS2.y - axS.y) / ul, py = -(axS2.x - axS.x) / ul;
      const radial = (nodeS.x - axS.x) * px + (nodeS.y - axS.y) * py;
      if (!ch.side) ch.side = radial >= 0 ? 1 : -1;
      else if (radial * ch.side < -LABEL_HYSTERESIS * radiusPx) ch.side = -ch.side;
      ch.s += (ch.side - ch.s) * (dt > 0 ? Math.min(1, dt * LABEL_EASE) : 1);

      // chip centre: LABEL_OFFSET beyond the node, away from the axis, then pushed out of the strands' band
      const sg = ch.s >= 0 ? 1 : -1;
      let cx = nodeS.x + px * ch.s * (LABEL_OFFSET + ch.w / 2);
      let cy = nodeS.y + py * ch.s * (LABEL_OFFSET + ch.h / 2);
      let nearest = Infinity;
      for (const [ox, oy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        nearest = Math.min(nearest, ((cx + ox * ch.w / 2 - axS.x) * px + (cy + oy * ch.h / 2 - axS.y) * py) * sg);
      }
      const push = Math.max(0, radiusPx + LABEL_CLEAR - nearest);
      cx += px * sg * push;
      cy += py * sg * push;
      cx = Math.min(Math.max(cx, ch.w / 2 + LABEL_MARGIN), W - ch.w / 2 - LABEL_MARGIN);
      cy = Math.min(Math.max(cy, ch.h / 2 + LABEL_MARGIN), H - ch.h / 2 - LABEL_MARGIN);

      for (const r of placed) {   // keep chips from stacking on each other
        const gy = (ch.h + r.h) / 2 + LABEL_MARGIN;
        if (Math.abs(cx - r.cx) < (ch.w + r.w) / 2 + LABEL_MARGIN && Math.abs(cy - r.cy) < gy) cy = r.cy + (cy < r.cy ? -gy : gy);
      }
      cy = Math.min(Math.max(cy, ch.h / 2 + LABEL_MARGIN), H - ch.h / 2 - LABEL_MARGIN);
      placed.push({ cx, cy, w: ch.w, h: ch.h });
      const op = (0.6 + 0.4 * front) * smooth(LABEL_FADE[0], LABEL_FADE[1], Math.abs(ch.s));
      ch.chip.style.opacity = op;
      ch.chip.style.transform = `translate(${cx - ch.w / 2}px, ${cy - ch.h / 2}px)`;
      ch.line.setAttribute('x1', nodeS.x);
      ch.line.setAttribute('y1', nodeS.y);
      ch.line.setAttribute('x2', Math.min(Math.max(nodeS.x, cx - ch.w / 2), cx + ch.w / 2));
      ch.line.setAttribute('y2', Math.min(Math.max(nodeS.y, cy - ch.h / 2), cy + ch.h / 2));
      ch.line.style.opacity = op;
    }
  }

  // ---- motion
  const mouse = { x: 0, y: 0, cx: 0, cy: 0 };
  if (!reduceMotion) {
    addEventListener('pointermove', (e) => {
      mouse.x = (e.clientX / innerWidth) * 2 - 1;
      mouse.y = (e.clientY / innerHeight) * 2 - 1;
    }, { passive: true });
  }
  const parallax = THREE.MathUtils.degToRad(PARALLAX_DEG);

  function update(t, dt) {
    uTime.value = t;
    spin.rotation.y = (t / SPIN_SECONDS) * Math.PI * 2;
    rig.position.y = Math.sin(t * 0.6) * BOB;
    // pointer over the card or focus inside it: freeze the parallax too, same condition as the time pause
    if (!card.matches(':hover, :focus-within')) {
      const k = Math.min(1, dt * 3);
      mouse.cx += (mouse.x - mouse.cx) * k;
      mouse.cy += (mouse.y - mouse.cy) * k;
    }
    rig.rotation.y = mouse.cx * parallax;
    rig.rotation.x = mouse.cy * parallax;
  }

  function renderFrame(t, dt) {
    update(t, dt);
    updateNodes(dt);
    composer.render();
  }

  function resize() {
    W = card.clientWidth;
    H = card.clientHeight;
    renderer.setSize(W, H, false);
    composer.setSize(W, H);
    camera.aspect = W / H;
    camera.updateProjectionMatrix();
    uScale.value = (H * pixelRatio) / (2 * Math.tan(THREE.MathUtils.degToRad(CAMERA_FOV) / 2));
    measure();
    if (reduceMotion) renderFrame(STILL_TIME, 0);
  }
  document.fonts?.ready.then(() => { measure(); if (reduceMotion) renderFrame(STILL_TIME, 0); });
  new ResizeObserver(resize).observe(card);
  resize();

  if (reduceMotion) return; // still frame only

  let time = 0, last = -1, raf = 0, onScreen = true;
  function frame(now) {
    raf = requestAnimationFrame(frame);
    const dt = last < 0 ? 0 : Math.min((now - last) / 1000, 0.1);
    last = now;
    if (!card.matches(':hover, :focus-within')) time += dt;   // WCAG 2.2.2: hold still while the user points at or focuses the card
    renderFrame(time, dt);
  }
  // run only while the tab is visible and the card is on screen
  function sync() {
    cancelAnimationFrame(raf);
    if (!document.hidden && onScreen) { last = -1; raf = requestAnimationFrame(frame); }
  }
  document.addEventListener('visibilitychange', sync);
  new IntersectionObserver((entries) => { onScreen = entries[entries.length - 1].isIntersecting; sync(); }).observe(card);
  sync();
}
