import * as THREE from 'three';
import { MapControls } from 'three/examples/jsm/controls/MapControls.js';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { CSS2DRenderer, CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';


const DATA = window.__DATA;
const GLB = window.__GLB;
const ST = { live: ['شغال', '#3ddc97'], building: ['بنبني', '#ffb84d'], waiting: ['مستنيك', '#ff5f7a'], idea: ['فكرة', '#7fa8ff'] };
const MOBILE = Math.min(innerWidth, innerHeight) < 700;
const Q = new URLSearchParams(location.search);
let lowMode = Q.get('low') === '1';

// ---------- renderer ----------
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, MOBILE ? 1.5 : 2));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.getElementById('stage').appendChild(renderer.domElement);
const labels = new CSS2DRenderer();
labels.setSize(innerWidth, innerHeight);
labels.domElement.className = 'labels';
document.getElementById('stage').appendChild(labels.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(Math.min(innerWidth, innerHeight) < 700 && innerHeight > innerWidth ? 54 : 42, innerWidth / innerHeight, 2, 3600);

// ---------- sky + light (Kuwait evening) ----------
const sky = new Sky(); sky.scale.setScalar(3000);
const su = sky.material.uniforms;
su.turbidity.value = 7; su.rayleigh.value = 2.4; su.mieCoefficient.value = 0.006; su.mieDirectionalG.value = 0.86;
const sun = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(81), THREE.MathUtils.degToRad(-125));
su.sunPosition.value.copy(sun);
const pm = new THREE.PMREMGenerator(renderer);
const envScene = new THREE.Scene(); const sky2 = new Sky(); sky2.scale.setScalar(1000); sky2.material.uniforms.sunPosition.value.copy(sun);
['turbidity', 'rayleigh', 'mieCoefficient', 'mieDirectionalG'].forEach(k => sky2.material.uniforms[k].value = su[k].value);
envScene.add(sky2);

const SKYCOL = { top: new THREE.Color(0x0e1636), mid: new THREE.Color(0x4f4475), hor: new THREE.Color(0xd98a5e), sun: new THREE.Color(0xffc27a) };
{
  const g = new THREE.SphereGeometry(1900, 48, 24);
  const m = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: SKYCOL.top }, mid: { value: SKYCOL.mid }, hor: { value: SKYCOL.hor }, sunC: { value: SKYCOL.sun }, sunDir: { value: sun.clone().normalize() } },
    vertexShader: 'varying vec3 vW; void main(){ vW = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); gl_Position.z = gl_Position.w*0.99999; }',
    fragmentShader: `uniform vec3 top,mid,hor,sunC,sunDir; varying vec3 vW;
      void main(){ float h = vW.y; vec3 c = mix(hor, mid, smoothstep(0.0,0.18,h)); c = mix(c, top, smoothstep(0.15,0.6,h));
        c = mix(c, hor*0.55, smoothstep(0.0,-0.25,h));
        float s = max(dot(normalize(vW), normalize(sunDir)), 0.0); c += sunC*pow(s,180.)*2.5 + sunC*pow(s,8.)*0.35;
        // a few stars high up
        float st = fract(sin(dot(floor(vW.xz*420.), vec2(12.9898,78.233)))*43758.5453); c += step(0.9985, st)*smoothstep(0.35,0.7,h)*0.8;
        gl_FragColor = vec4(c,1.); }` });
  const skyMesh = new THREE.Mesh(g, m); skyMesh.renderOrder = -1; scene.add(skyMesh);
  const envS = new THREE.Scene(); const em2 = m.clone(); em2.uniforms = THREE.UniformsUtils.clone(m.uniforms); envS.add(new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), em2));
  // soft warm city glow below the horizon instead of black
  const ground = new THREE.Mesh(new THREE.CircleGeometry(100, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x4a3a3a })); ground.position.y = -20; envS.add(ground);
  scene.environment = pm.fromScene(envS, 0.02).texture;
}
scene.environmentIntensity = 0.9;
scene.fog = new THREE.FogExp2(0x8c6a66, 0.00085);

const hemi = new THREE.HemisphereLight(0x9db4e0, 0x5a4330, 0.9); scene.add(hemi);
const sunL = new THREE.DirectionalLight(0xffb87f, 3.0);
sunL.position.copy(sun).multiplyScalar(500); sunL.position.y = Math.max(sunL.position.y, 140);
sunL.castShadow = true;
sunL.shadow.mapSize.set(MOBILE ? 1024 : 2048, MOBILE ? 1024 : 2048);
const sc = sunL.shadow.camera; sc.left = -230; sc.right = 230; sc.top = 230; sc.bottom = -230; sc.near = 50; sc.far = 1200;
sunL.shadow.bias = -0.0004; sunL.shadow.normalBias = 0.35; sunL.shadow.radius = 3;
scene.add(sunL); scene.add(sunL.target);

// ---------- textures ----------
function canvasTex(w, h, draw, srgb = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}
const rnd = (() => { let s = 7; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();
// window facade: cols x rows of windows, color map + emissive map
function facade(type) {
  const cols = 6, rows = 8, W = 384, H = 512, cw = W / cols, ch = H / rows;
  const lit = [];
  for (let i = 0; i < cols * rows; i++) lit.push(rnd() < (type === 'glass' ? 0.55 : 0.45));
  const base = { glass: ['#1d2a3c', '#2b3f57'], stone: ['#c9b08a', '#2a2620'], concrete: ['#b8aa94', '#25211c'], dark: ['#3a3f47', '#1b1e22'] }[type];
  const map = canvasTex(W, H, (g) => {
    g.fillStyle = base[0]; g.fillRect(0, 0, W, H);
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      const px = x * cw, py = y * ch;
      if (type === 'glass') { g.fillStyle = '#152131'; g.fillRect(px + 2, py + 3, cw - 4, ch - 8); g.fillStyle = '#5d6f86'; g.fillRect(px, py + ch - 6, cw, 3); }
      else { g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(px + cw * .14, py + ch * .14, cw * .72, ch * .64); g.fillStyle = base[1]; g.fillRect(px + cw * .18, py + ch * .18, cw * .64, ch * .56); g.fillStyle = 'rgba(255,255,255,.15)'; g.fillRect(px + cw * .1, py + ch * .8, cw * .8, 3); }
    }
    // grime
    for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(0,0,0,${rnd() * .05})`; g.fillRect(rnd() * W, rnd() * H, 2 + rnd() * 6, 2 + rnd() * 10); }
  });
  const em = canvasTex(W, H, (g) => {
    g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      if (!lit[y * cols + x]) continue;
      const px = x * cw, py = y * ch, warm = rnd();
      const col = warm < .7 ? `hsl(${32 + rnd() * 12},90%,${48 + rnd() * 14}%)` : `hsl(${200 + rnd() * 20},40%,${60 + rnd() * 10}%)`;
      const gr = g.createLinearGradient(0, py, 0, py + ch); gr.addColorStop(0, col); gr.addColorStop(1, 'rgba(0,0,0,0.6)');
      g.fillStyle = gr;
      if (type === 'glass') g.fillRect(px + 2, py + 3, cw - 4, ch - 8); else g.fillRect(px + cw * .18, py + ch * .18, cw * .64, ch * .56);
    }
  });
  return { map, em, cols, rows };
}
const FAC = { glass: facade('glass'), stone: facade('stone'), concrete: facade('concrete'), dark: facade('dark') };
const MATS = {};
function facadeMat(type, w, h, floorH = 3.6, colW = 3.2) {
  const f = FAC[type];
  const key = type + w.toFixed(1) + h.toFixed(1);
  if (MATS[key]) return MATS[key];
  const map = f.map.clone(), em = f.em.clone();
  const rx = w / (f.cols * colW), ry = h / (f.rows * floorH);
  [map, em].forEach(t => { t.repeat.set(rx, ry); t.needsUpdate = true; });
  const m = new THREE.MeshStandardMaterial({
    map, emissiveMap: em, emissive: 0xffffff, emissiveIntensity: type === 'glass' ? 1.5 : 1.25,
    roughness: type === 'glass' ? 0.12 : 0.85, metalness: type === 'glass' ? 0.85 : 0.0, envMapIntensity: type === 'glass' ? 1.4 : 0.5
  });
  return (MATS[key] = m);
}
const sandTex = canvasTex(512, 512, (g, W, H) => {
  g.fillStyle = '#8c7556'; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 9000; i++) { const v = 100 + rnd() * 70; g.fillStyle = `rgba(${v + 40},${v + 20},${v - 10},${.08 + rnd() * .12})`; g.fillRect(rnd() * W, rnd() * H, 1 + rnd() * 3, 1 + rnd() * 3); }
});
sandTex.repeat.set(60, 60);
const asphaltTex = canvasTex(256, 256, (g, W, H) => {
  g.fillStyle = '#26272b'; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 6000; i++) { const v = 30 + rnd() * 40; g.fillStyle = `rgba(${v},${v},${v + 4},.5)`; g.fillRect(rnd() * W, rnd() * H, 1, 1); }
});
const concreteTex = canvasTex(256, 256, (g, W, H) => {
  g.fillStyle = '#9b958c'; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 5000; i++) { const v = 120 + rnd() * 60; g.fillStyle = `rgba(${v},${v - 4},${v - 10},.25)`; g.fillRect(rnd() * W, rnd() * H, 1 + rnd() * 2, 1 + rnd() * 2); }
  g.strokeStyle = 'rgba(0,0,0,.12)'; for (let i = 0; i < W; i += 64) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, H); g.stroke(); g.beginPath(); g.moveTo(0, i); g.lineTo(W, i); g.stroke(); }
});
const stoneTex = canvasTex(256, 256, (g, W, H) => {
  g.fillStyle = '#b79c74'; g.fillRect(0, 0, W, H);
  for (let y = 0; y < H; y += 32) for (let x = (y / 32) % 2 ? -32 : 0; x < W; x += 64) { g.fillStyle = `hsl(36,${28 + rnd() * 10}%,${52 + rnd() * 10}%)`; g.fillRect(x + 1, y + 1, 62, 30); }
});

const M = {
  sand: new THREE.MeshStandardMaterial({ map: sandTex, roughness: 1 }),
  asphalt: new THREE.MeshStandardMaterial({ map: asphaltTex, roughness: 0.92 }),
  walk: new THREE.MeshStandardMaterial({ map: concreteTex, roughness: 0.9, color: 0xa79d90 }),
  concrete: new THREE.MeshStandardMaterial({ map: concreteTex, roughness: 0.95, color: 0xb7aea2 }),
  plot: new THREE.MeshStandardMaterial({ map: concreteTex, roughness: 0.95, color: 0x6f6a63, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
  slab: new THREE.MeshStandardMaterial({ color: 0xa39d93, map: concreteTex, roughness: 0.95 }),
  stone: new THREE.MeshStandardMaterial({ map: stoneTex, roughness: 0.9 }),
  steel: new THREE.MeshStandardMaterial({ color: 0x8a8f96, roughness: 0.45, metalness: 0.8 }),
  rebar: new THREE.MeshStandardMaterial({ color: 0x6b4630, roughness: 0.7, metalness: 0.6 }),
  crane: new THREE.MeshStandardMaterial({ color: 0xf2b21b, roughness: 0.5, metalness: 0.35 }),
  scaff: new THREE.MeshStandardMaterial({ color: 0xb9bfc6, roughness: 0.5, metalness: 0.7 }),
  plank: new THREE.MeshStandardMaterial({ color: 0x8a6b44, roughness: 0.9 }),
  net: new THREE.MeshStandardMaterial({ color: 0x2f7d4a, roughness: 0.9, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false }),
  glassClear: new THREE.MeshPhysicalMaterial({ color: 0x9fc4dd, roughness: 0.05, metalness: 0.1, transmission: 0, transparent: true, opacity: 0.35, envMapIntensity: 1.6 }),
  roof: new THREE.MeshStandardMaterial({ color: 0x5b5752, roughness: 0.9 }),
  white: new THREE.MeshStandardMaterial({ color: 0xf1ede6, roughness: 0.6 }),
  green: new THREE.MeshStandardMaterial({ color: 0x2f8a46, roughness: 0.6 }),
  red: new THREE.MeshStandardMaterial({ color: 0xc23a2b, roughness: 0.6 }),
  dark: new THREE.MeshStandardMaterial({ color: 0x1d2026, roughness: 0.7, metalness: 0.3 }),
  fence: new THREE.MeshStandardMaterial({ color: 0x4a5a50, roughness: 0.85 }),
  holo: new THREE.MeshBasicMaterial({ color: 0x5fb4ff, transparent: true, opacity: 0.05, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }),
  holoLine: new THREE.LineBasicMaterial({ color: 0x3f8cff, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending }),
  lamp: new THREE.MeshStandardMaterial({ color: 0xffd9a0, emissive: 0xffc36b, emissiveIntensity: 3 }),
  redLight: new THREE.MeshStandardMaterial({ color: 0xff2b2b, emissive: 0xff2020, emissiveIntensity: 4 }),
  trunk: new THREE.MeshStandardMaterial({ color: 0x6e5236, roughness: 1 }),
  frond: new THREE.MeshStandardMaterial({ color: 0x3e6b2c, roughness: 0.85, side: THREE.DoubleSide }),
};
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
function mesh(geo, mat, x = 0, y = 0, z = 0, parent, shadow = true) {
  const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = shadow; m.receiveShadow = true; if (parent) parent.add(m); return m;
}
function planeUV(geo, sx, sz) { const uv = geo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * sx, uv.getY(i) * sz); return geo; }

// ---------- city layout ----------
const CELL = 64, PLOT = 46, ROAD = CELL - PLOT;
const COLS = 7, ROWS = 6;
const city = new THREE.Group(); scene.add(city);
const cx0 = -COLS * CELL / 2, cz0 = -ROWS * CELL / 2;
const cellPos = (i, j) => new THREE.Vector3(cx0 + i * CELL + CELL / 2, 0, cz0 + j * CELL + CELL / 2);
// ground
{
  const g = new THREE.PlaneGeometry(3000, 3000); g.rotateX(-Math.PI / 2);
  mesh(g, M.sand, 0, -0.4, 0, scene, false).receiveShadow = true;
  // asphalt base under the whole grid; plots are raised sidewalks on top
  const a = new THREE.PlaneGeometry(COLS * CELL + ROAD, ROWS * CELL + ROAD); a.rotateX(-Math.PI / 2); planeUV(a, 40, 34);
  mesh(a, M.asphalt, 0, 0, 0, city, false);
  // lane markings (instanced)
  const dashG = new THREE.PlaneGeometry(4, 0.35); dashG.rotateX(-Math.PI / 2);
  const dashM = new THREE.MeshStandardMaterial({ color: 0xe9e2c8, roughness: 0.6, emissive: 0x332a10, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const dashes = [];
  for (let j = 0; j <= ROWS; j++) for (let x = cx0; x < cx0 + COLS * CELL; x += 9) dashes.push([x, cz0 + j * CELL, 0]);
  for (let i = 0; i <= COLS; i++) for (let z = cz0; z < cz0 + ROWS * CELL; z += 9) dashes.push([cx0 + i * CELL, z, 1]);
  const dI = new THREE.InstancedMesh(dashG, dashM, dashes.length); const o = new THREE.Object3D();
  dashes.forEach((d, k) => { o.position.set(d[0], 0.06, d[1]); o.rotation.set(0, d[2] ? Math.PI / 2 : 0, 0); o.updateMatrix(); dI.setMatrixAt(k, o.matrix); });
  dI.receiveShadow = true; city.add(dI);
}
const plotsUsed = [];
function sidewalk(p, w = PLOT, d = PLOT) {
  const s = mesh(box(w + 4, 0.35, d + 4), M.walk, p.x, 0.17, p.z, city, false); s.receiveShadow = true;
  const inner = new THREE.PlaneGeometry(w - 2, d - 2); inner.rotateX(-Math.PI / 2); planeUV(inner, 6, 6);
  mesh(inner, M.plot, p.x, 0.39, p.z, city, false);
}

// ---------- generic pieces ----------
function scaffold(group, w, d, y0, y1) {
  const poles = [], ledg = [];
  const step = 2.4, off = 1.2;
  for (const side of [0, 1, 2, 3]) {
    const len = side % 2 ? d : w;
    for (let t = -len / 2; t <= len / 2 + 0.01; t += step) {
      const x = side === 0 ? t : side === 2 ? t : (side === 1 ? w / 2 + off : -w / 2 - off);
      const z = side === 1 || side === 3 ? t : (side === 0 ? d / 2 + off : -d / 2 - off);
      poles.push([x, z]);
    }
  }
  const h = y1 - y0;
  const pg = new THREE.CylinderGeometry(0.07, 0.07, h, 5);
  const pI = new THREE.InstancedMesh(pg, M.scaff, poles.length); const o = new THREE.Object3D();
  poles.forEach((p, k) => { o.position.set(p[0], y0 + h / 2, p[1]); o.updateMatrix(); pI.setMatrixAt(k, o.matrix); });
  pI.castShadow = true; group.add(pI);
  const lv = [];
  for (let y = y0 + 2; y < y1; y += 2.4) lv.push(y);
  const geos = [];
  lv.forEach(y => {
    geos.push(new THREE.BoxGeometry(w + 2 * off + 1, 0.08, 0.08).translate(0, y, d / 2 + off));
    geos.push(new THREE.BoxGeometry(w + 2 * off + 1, 0.08, 0.08).translate(0, y, -d / 2 - off));
    geos.push(new THREE.BoxGeometry(0.08, 0.08, d + 2 * off + 1).translate(w / 2 + off, y, 0));
    geos.push(new THREE.BoxGeometry(0.08, 0.08, d + 2 * off + 1).translate(-w / 2 - off, y, 0));
  });
  const ledger = new THREE.Mesh(mergeGeometries(geos), M.scaff); ledger.castShadow = true; group.add(ledger);
  // planks + safety net on two faces
  const pl = [];
  lv.forEach((y, i) => { if (i % 2) return; pl.push(new THREE.BoxGeometry(w + 2, 0.06, 0.9).translate(0, y - 0.04, d / 2 + off)); pl.push(new THREE.BoxGeometry(0.9, 0.06, d + 2).translate(w / 2 + off, y - 0.04, 0)); });
  if (pl.length) { const pm = new THREE.Mesh(mergeGeometries(pl), M.plank); pm.castShadow = true; group.add(pm); }
  const net = new THREE.PlaneGeometry(w + 2 * off, h * 0.6); mesh(net, M.net, 0, y1 - h * 0.3, d / 2 + off + 0.15, group, false);
}
function rebars(group, w, d, y) {
  const pts = [];
  for (let x = -w / 2 + 1; x <= w / 2 - 1; x += w / 4) for (let z = -d / 2 + 1; z <= d / 2 - 1; z += d / 4) pts.push([x, z]);
  const g = new THREE.CylinderGeometry(0.05, 0.05, 2.2, 4);
  const I = new THREE.InstancedMesh(g, M.rebar, pts.length * 4); const o = new THREE.Object3D(); let k = 0;
  pts.forEach(p => { for (let a = 0; a < 4; a++) { o.position.set(p[0] + (a % 2) * .3, y + 1.1, p[1] + (a > 1) * .3); o.rotation.set((rnd() - .5) * .12, 0, (rnd() - .5) * .12); o.updateMatrix(); I.setMatrixAt(k++, o.matrix); } });
  group.add(I);
  // column stubs
  pts.forEach(p => mesh(box(0.7, 1.2, 0.7), M.concrete, p[0], y + 0.6, p[1], group));
}
const CRANES = [];
function crane(group, x, z, h, jibLen = 34) {
  const c = new THREE.Group(); c.position.set(x, 0, z); group.add(c);
  // lattice mast: 4 chords + diagonal bracing merged
  const geos = [], s = 1.0;
  for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) geos.push(new THREE.BoxGeometry(0.16, h, 0.16).translate(a * s, h / 2, b * s));
  for (let y = 0; y < h; y += 2) {
    geos.push(new THREE.BoxGeometry(2 * s, 0.1, 0.1).translate(0, y, s)); geos.push(new THREE.BoxGeometry(2 * s, 0.1, 0.1).translate(0, y, -s));
    geos.push(new THREE.BoxGeometry(0.1, 0.1, 2 * s).translate(s, y, 0)); geos.push(new THREE.BoxGeometry(0.1, 0.1, 2 * s).translate(-s, y, 0));
    const dg = new THREE.BoxGeometry(0.08, 2.8, 0.08); dg.rotateZ(Math.PI / 4); geos.push(dg.clone().translate(0, y + 1, s)); geos.push(dg.clone().translate(0, y + 1, -s));
  }
  mesh(mergeGeometries(geos), M.crane, 0, 0, 0, c);
  mesh(box(4, 1, 4), M.concrete, 0, 0.5, 0, c);
  const top = new THREE.Group(); top.position.y = h; c.add(top);
  mesh(box(2.4, 2, 2.4), M.crane, 0, 1, 0, top); // slewing unit
  mesh(box(1.6, 1.4, 1.8), M.dark, 0.6, 1.2, 1.6, top); // cab
  const jib = []; for (let t = 0; t < jibLen; t += 2) { jib.push(new THREE.BoxGeometry(2, 0.12, 0.12).translate(t + 1, 2.2, 0.6)); jib.push(new THREE.BoxGeometry(2, 0.12, 0.12).translate(t + 1, 2.2, -0.6)); const d = new THREE.BoxGeometry(2.3, 0.08, 0.08); d.rotateZ(.7); jib.push(d.translate(t + 1, 2.9, 0)); }
  jib.push(new THREE.BoxGeometry(jibLen, 0.12, 0.12).translate(jibLen / 2, 3.6, 0));
  for (let t = 0; t < 12; t += 2) jib.push(new THREE.BoxGeometry(2, 0.14, 1.4).translate(-t - 1, 2.2, 0));
  mesh(mergeGeometries(jib), M.crane, 0, 0, 0, top);
  mesh(box(3, 2.4, 2), M.concrete, -11, 1.6, 0, top); // counterweight
  mesh(new THREE.CylinderGeometry(0.1, 0.25, 6, 6), M.crane, 0, 5, 0, top); // tower head
  const blink = mesh(new THREE.SphereGeometry(0.3, 8, 6), M.redLight, 0, 8.2, 0, top, false);
  const trolleyX = jibLen * 0.6;
  const cable = mesh(new THREE.CylinderGeometry(0.03, 0.03, 1, 4), M.dark, trolleyX, 0, 0, top, false);
  const load = new THREE.Group(); top.add(load);
  mesh(box(3, 0.5, 1.2), M.plank, 0, 0, 0, load); mesh(box(2.6, 0.6, 0.9), M.rebar, 0, 0.5, 0, load);
  CRANES.push({ top, cable, load, trolleyX, h, phase: rnd() * 6, speed: 0.08 + rnd() * 0.06, blink });
  return c;
}
function hologram(group, w, d, h, roundTop) {
  const g = roundTop ? new THREE.CylinderGeometry(w / 2, w / 2, h, 16, 6) : new THREE.BoxGeometry(w, h, d, 3, Math.max(2, Math.round(h / 3.6)), 3);
  g.translate(0, h / 2 + 0.6, 0);
  const faces = new THREE.Mesh(g, M.holo); group.add(faces);
  const lines = new THREE.LineSegments(new THREE.EdgesGeometry(g, 1), M.holoLine); group.add(lines);
  const wire = new THREE.LineSegments(new THREE.WireframeGeometry(g), new THREE.LineBasicMaterial({ color: 0x4d9dff, transparent: true, opacity: 0.07, blending: THREE.AdditiveBlending })); group.add(wire);
  HOLOS.push({ faces, lines, wire, phase: rnd() * 6 });
}
const HOLOS = [];
function siteCabin(group, x, z) {
  mesh(box(6, 2.6, 2.6), M.white, x, 1.65, z, group);
  mesh(box(6.2, 0.2, 2.8), M.roof, x, 3.0, z, group);
  for (let i = 0; i < 2; i++) mesh(box(1.1, 0.8, 0.05), new THREE.MeshStandardMaterial({ color: 0x223, emissive: 0xffc070, emissiveIntensity: 1.2 }), x - 1.4 + i * 2.8, 1.9, z + 1.32, group, false);
}
function fence(group, w, d) {
  const g = [];
  for (const [ax, az, len, rot] of [[0, d / 2, w, 0], [0, -d / 2, w, 0], [w / 2, 0, d, 1], [-w / 2, 0, d, 1]]) {
    const b = new THREE.BoxGeometry(len, 2, 0.08); if (rot) b.rotateY(Math.PI / 2); g.push(b.translate(ax, 1.36, az));
  }
  mesh(mergeGeometries(g), M.fence, 0, 0, 0, group);
}
// full building block with facade
function block(group, w, d, h, type, y0 = 0.36) {
  const fm = facadeMat(type, w, h); const fz = facadeMat(type, d, h);
  const mats = [fz, fz, M.roof, M.roof, fm, fm];
  const m = mesh(box(w, h, d), mats, 0, y0 + h / 2, 0, group);
  // roof parapet + rooftop units
  mesh(box(w + 0.4, 0.8, 0.4), M.concrete, 0, y0 + h + 0.4, d / 2, group); mesh(box(w + 0.4, 0.8, 0.4), M.concrete, 0, y0 + h + 0.4, -d / 2, group);
  mesh(box(0.4, 0.8, d), M.concrete, w / 2, y0 + h + 0.4, 0, group); mesh(box(0.4, 0.8, d), M.concrete, -w / 2, y0 + h + 0.4, 0, group);
  for (let i = 0; i < 3; i++) mesh(box(2.2, 1.4, 1.6), M.steel, -w / 4 + i * (w / 4), y0 + h + 0.7, -d / 4 + (i % 2) * d / 3, group);
  return m;
}
// under-construction tower: built floors (with facade), skeleton floors, scaffold, crane, rebar
function construction(group, w, d, floors, prog, type, floorH = 3.6, craneSide = 1) {
  const total = floors;
  const built = Math.max(1, Math.round(total * prog / 100));
  const clad = Math.max(0, Math.floor(built * 0.62));
  const y0 = 0.36;
  if (clad > 0) block(group, w, d, clad * floorH, type, y0);
  // skeleton floors
  const colG = new THREE.BoxGeometry(0.8, floorH, 0.8);
  const cols = []; for (let x = -w / 2 + 0.4; x <= w / 2 - 0.4 + 0.01; x += (w - 0.8) / 4) for (let z = -d / 2 + 0.4; z <= d / 2 - 0.4 + 0.01; z += (d - 0.8) / 3) cols.push([x, z]);
  const n = (built - clad) * cols.length;
  if (n > 0) {
    const I = new THREE.InstancedMesh(colG, M.concrete, n); const o = new THREE.Object3D(); let k = 0;
    for (let f = clad; f < built; f++) cols.forEach(c => { o.position.set(c[0], y0 + f * floorH + floorH / 2, c[1]); o.updateMatrix(); I.setMatrixAt(k++, o.matrix); });
    I.castShadow = true; I.receiveShadow = true; group.add(I);
    for (let f = clad; f <= built; f++) mesh(box(w + 0.6, 0.35, d + 0.6), M.slab, 0, y0 + f * floorH, 0, group);
    // some glazing panels being installed on the first skeleton floor
    if (built - clad > 1) mesh(box(w * 0.5, floorH - 0.4, 0.08), M.glassClear, -w / 4, y0 + clad * floorH + floorH / 2, d / 2 + 0.2, group, false);
  }
  const topY = y0 + built * floorH;
  rebars(group, w, d, topY);
  scaffold(group, w, d, Math.max(y0, y0 + (clad - 1) * floorH), topY + 1.5);
  // planned remainder as faint hologram
  if (built < total) {
    const hg = new THREE.Group(); hg.position.y = topY - 0.6; group.add(hg); hologram(hg, w, d, (total - built) * floorH);
  }
  crane(group, craneSide * Math.min(w / 2 + 5, PLOT / 2 - 3), -Math.min(d / 2 + 2, PLOT / 2 - 4), Math.max(total * floorH + 12, 30));
  return topY;
}
function idea(group, w, d, h, round) {
  mesh(box(w, 0.8, d), M.concrete, 0, 0.75, 0, group);
  const pit = new THREE.PlaneGeometry(w - 1, d - 1); pit.rotateX(-Math.PI / 2); mesh(pit, M.sand, 0, 1.24, 0, group, false);
  fence(group, w + 6, d + 6);
  siteCabin(group, w / 2 - 1, d / 2 + 6);
  hologram(group, w, d, h, round);
  // survey stakes
  for (let i = 0; i < 6; i++) mesh(box(0.12, 1.2, 0.12), M.red, (rnd() - .5) * w, 1.6, (rnd() - .5) * d, group, false);
}

// ---------- sign texture (latin only on 3D; Arabic via DOM labels) ----------
function signTex(text, bg, fg, w = 1024, h = 192) {
  return canvasTex(w, h, (g) => { g.fillStyle = bg; g.fillRect(0, 0, w, h); g.fillStyle = fg; g.font = `800 ${h * .52}px system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, w / 2, h / 2 + 4); });
}

// ---------- special archetypes ----------
const BLINKS = [], SCREENS = [], STEAM = [], BEAMS = [];
function shopVacuum(g) {
  const w = 30, d = 22, h = 9.5, y0 = 0.36;
  // ground floor storefront glass + upper floor stone
  mesh(box(w, 4.6, d), M.glassClear, 0, y0 + 2.3, 0, g, false);
  const inner = mesh(box(w - 1, 4.4, d - 1), new THREE.MeshStandardMaterial({ color: 0x3a2a1c, emissive: 0xffb36b, emissiveIntensity: 0.55, roughness: 0.8 }), 0, y0 + 2.2, 0, g);
  for (let x = -w / 2; x <= w / 2; x += w / 6) mesh(box(0.35, 4.6, 0.35), M.dark, x, y0 + 2.3, d / 2, g);
  const up = mesh(box(w, h - 4.6, d), [M.stone, M.stone, M.roof, M.roof, M.stone, M.stone], 0, y0 + 4.6 + (h - 4.6) / 2, 0, g);
  for (let x = -w / 2 + 3; x < w / 2; x += 4.2) mesh(box(2.2, 2.4, 0.2), new THREE.MeshStandardMaterial({ color: 0x1b2430, emissive: 0xffc27a, emissiveIntensity: 1.3 }), x, y0 + 7, d / 2 + 0.05, g, false);
  // awning
  const aw = new THREE.BoxGeometry(w + 1, 0.25, 3.2); aw.rotateX(-0.25); mesh(aw, M.green, 0, y0 + 4.9, d / 2 + 1.4, g);
  // sign
  const st = signTex('LoCarb  ·  Products & Vacuum', '#0f1a12', '#9cf2a8');
  mesh(box(w * 0.8, 1.6, 0.25), new THREE.MeshStandardMaterial({ map: st, emissiveMap: st, emissive: 0xffffff, emissiveIntensity: 2.2 }), 0, y0 + 5.9, d / 2 + 0.3, g, false);
  // outdoor seating + umbrellas
  for (let i = 0; i < 4; i++) {
    const x = -w / 2 + 4 + i * 7.5; mesh(new THREE.CylinderGeometry(0.6, 0.6, 0.08, 12), M.white, x, y0 + 0.9, d / 2 + 6, g);
    mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.6, 5), M.steel, x, y0 + 1.3, d / 2 + 6, g);
    mesh(new THREE.ConeGeometry(2, 0.7, 10), i % 2 ? M.white : M.green, x, y0 + 2.6, d / 2 + 6, g);
  }
  // delivery van
  van(g, -w / 2 - 6, d / 2 + 2);
  return y0 + h;
}
function van(g, x, z) {
  const v = new THREE.Group(); v.position.set(x, 0.36, z); v.rotation.y = Math.PI / 2; g.add(v);
  mesh(box(5, 2.4, 2.2), M.white, 0, 1.6, 0, v); mesh(box(1.6, 1.8, 2.15), M.white, 3.2, 1.3, 0, v);
  mesh(box(1, 0.9, 2.18), new THREE.MeshStandardMaterial({ color: 0x223040, roughness: .1, metalness: .6 }), 3.5, 1.8, 0, v, false);
  const st = signTex('LoCarb', '#ffffff', '#2f8a46', 512, 128);
  mesh(new THREE.PlaneGeometry(3.6, 0.9), new THREE.MeshStandardMaterial({ map: st }), 0, 1.8, 1.11, v, false);
  for (const [a, b] of [[-1.6, 1], [-1.6, -1], [2.8, 1], [2.8, -1]]) { const t = new THREE.CylinderGeometry(0.45, 0.45, 0.3, 12); t.rotateX(Math.PI / 2); mesh(t, M.dark, a, 0.45, b * 1.05, v); }
}
function office(g, w, d, h) { // glass tower w/ podium + crown
  mesh(box(w + 6, 5, d + 6), [M.stone, M.stone, M.roof, M.roof, facadeMat('dark', w + 6, 5), facadeMat('dark', w + 6, 5)], 0, 2.86, 0, g);
  const tower = new THREE.Group(); tower.position.y = 5; g.add(tower);
  block(tower, w, d, h, 'glass');
  // vertical fins
  for (let x = -w / 2; x <= w / 2; x += w / 5) mesh(box(0.25, h, 0.6), M.steel, x, 0.36 + h / 2, d / 2 + 0.3, tower);
  mesh(box(w * 0.6, 3, d * 0.6), M.steel, 0, h + 2, 0, tower);
  const b = mesh(new THREE.SphereGeometry(0.35, 8, 6), M.redLight, 0, h + 4.2, 0, tower, false); BLINKS.push(b);
  return 5 + h + 4;
}
function castle(g, prog) { // HQ: stone keep with 4 towers, partially built
  const s = 34, y0 = 0.36, keepH = 22, built = prog / 100;
  const wallH = 9;
  for (const [x, z, w, d] of [[0, s / 2, s, 2], [0, -s / 2, s, 2], [s / 2, 0, 2, s], [-s / 2, 0, 2, s]]) {
    mesh(box(w, wallH, d), M.stone, x, y0 + wallH / 2, z, g);
    const n = Math.round(Math.max(w, d) / 2.4);
    for (let i = 0; i < n; i++) { const t = -Math.max(w, d) / 2 + 1.2 + i * 2.4; if (i % 2) continue; mesh(box(w > d ? 1.2 : 2.2, 1.2, w > d ? 2.2 : 1.2), M.stone, x + (w > d ? t : 0), y0 + wallH + 0.6, z + (w > d ? 0 : t), g); }
  }
  const towers = [[1, 1], [-1, 1], [1, -1], [-1, -1]];
  towers.forEach(([a, b], i) => {
    const th = i < 3 ? 16 : 16 * 0.45; // one tower unfinished
    mesh(new THREE.CylinderGeometry(3.2, 3.6, th, 16), M.stone, a * s / 2, y0 + th / 2, b * s / 2, g);
    if (i < 3) { mesh(new THREE.ConeGeometry(3.9, 5, 16), new THREE.MeshStandardMaterial({ color: 0x2f4d6b, roughness: .5, metalness: .4 }), a * s / 2, y0 + th + 2.5, b * s / 2, g); }
    else { const sg = new THREE.Group(); sg.position.set(a * s / 2, 0, b * s / 2); g.add(sg); scaffold(sg, 6.6, 6.6, y0, y0 + th + 2); rebars(sg, 5, 5, y0 + th); }
  });
  // keep (glass + stone modern HQ inside)
  const keep = new THREE.Group(); g.add(keep);
  const kh = keepH * built;
  block(keep, 16, 14, kh, 'stone');
  const hg = new THREE.Group(); hg.position.y = kh; keep.add(hg); hologram(hg, 16, 14, keepH - kh);
  // gate
  mesh(box(6, 7, 2.6), M.dark, 0, y0 + 3.5, s / 2 + 0.4, g);
  const gs = signTex('LoCarb  /my', '#141a2c', '#ffd27a', 512, 128); mesh(new THREE.PlaneGeometry(6, 1.4), new THREE.MeshStandardMaterial({ map: gs, emissiveMap: gs, emissive: 0xffffff, emissiveIntensity: 1.6 }), 0, y0 + 7.9, s / 2 + 1.75, g, false);
  crane(g, -s / 2 + 8, -s / 2 + 8, 40, 26);
  return y0 + keepH;
}
function comms(g, prog) { // lattice telecom tower + equipment building
  const H = 62, h = H * Math.max(prog, 30) / 100, y0 = 0.36;
  const geos = [];
  const base = 4.5;
  for (let y = 0; y < h; y += 3) {
    const r0 = base * (1 - y / (H * 1.25)), r1 = base * (1 - (y + 3) / (H * 1.25));
    for (let k = 0; k < 3; k++) {
      const a0 = k * Math.PI * 2 / 3, a1 = (k + 1) * Math.PI * 2 / 3;
      const p0 = new THREE.Vector3(Math.cos(a0) * r0, y, Math.sin(a0) * r0), p1 = new THREE.Vector3(Math.cos(a0) * r1, y + 3, Math.sin(a0) * r1);
      const q1 = new THREE.Vector3(Math.cos(a1) * r1, y + 3, Math.sin(a1) * r1), q0 = new THREE.Vector3(Math.cos(a1) * r0, y, Math.sin(a1) * r0);
      for (const [A, B, t] of [[p0, p1, 0.22], [p0, q1, 0.08], [q0, p1, 0.08], [p1, q1, 0.1]]) {
        const len = A.distanceTo(B); const c = new THREE.CylinderGeometry(t, t, len, 4);
        c.translate(0, len / 2, 0); const m4 = new THREE.Matrix4().lookAt(A, B, new THREE.Vector3(0, 0, 1)).multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2)); c.applyMatrix4(m4); c.translate(A.x, A.y, A.z); geos.push(c);
      }
    }
  }
  const tw = mesh(mergeGeometries(geos), new THREE.MeshStandardMaterial({ color: 0xd9d4cc, roughness: .5, metalness: .7 }), 10, y0, -6, g);
  // red/white bands & dishes & lights
  for (let y = 10; y < h; y += 14) { const l = mesh(new THREE.SphereGeometry(0.5, 8, 6), M.redLight, 10, y0 + y, -6, g, false); BLINKS.push(l); }
  if (prog >= 50) for (let i = 0; i < 3; i++) { const dsh = new THREE.Mesh(new THREE.SphereGeometry(1.6, 16, 8, 0, Math.PI * 2, 0, Math.PI / 3), M.white); dsh.position.set(10 + Math.cos(i * 2) * 2.4, y0 + h * 0.62 + i * 3, -6 + Math.sin(i * 2) * 2.4); dsh.lookAt(dsh.position.x + Math.cos(i * 2) * 5, dsh.position.y, dsh.position.z + Math.sin(i * 2) * 5); dsh.rotateX(-Math.PI / 2); dsh.castShadow = true; g.add(dsh); }
  const top = mesh(new THREE.SphereGeometry(0.7, 8, 6), M.redLight, 10, y0 + h + 0.8, -6, g, false); BLINKS.push(top);
  const eq = new THREE.Group(); eq.position.set(-8, 0, 6); g.add(eq);
  block(eq, 18, 14, 7.2, 'concrete');
  if (h < H) { const hg = new THREE.Group(); hg.position.set(10, y0 + h, -6); g.add(hg); hologram(hg, 3.6, 3.6, H - h, true); crane(g, -18, -18, 46, 28); }
  return y0 + h;
}
function ledScreens(g, prog) { // midrise with 3 LED screens
  const top = construction(g, 26, 18, 7, prog, 'dark', 3.6, -1);
  const pal = ['#3ddc97', '#ffb84d', '#7fa8ff'];
  for (let i = 0; i < 3; i++) {
    const c = document.createElement('canvas'); c.width = 256; c.height = 144; const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    const m = mesh(new THREE.PlaneGeometry(7, 4), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }), -8 + i * 8, 6.5, 9.25, g, false);
    mesh(box(7.4, 4.4, 0.3), M.dark, -8 + i * 8, 6.5, 9.05, g);
    SCREENS.push({ c, tex, i, col: pal[i] });
  }
  return top;
}
function kitchen(g, prog) {
  const top = construction(g, 28, 20, 5, prog, 'concrete', 3.8, 1);
  // chimney stack + steam
  mesh(new THREE.CylinderGeometry(0.9, 1.1, 10, 12), M.steel, -10, top + 5, -6, g);
  const steamM = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.25, depthWrite: false });
  for (let i = 0; i < 6; i++) { const s = mesh(new THREE.SphereGeometry(1, 10, 8), steamM.clone(), -10, top + 10, -6, g, false); STEAM.push({ s, base: new THREE.Vector3(-10, top + 10, -6), t: i / 6 }); }
  return top;
}
function warehouse(g, prog) {
  const w = 34, d = 24, h = 10, y0 = 0.36;
  const corr = canvasTex(256, 64, (c, W, H) => { for (let x = 0; x < W; x += 8) { c.fillStyle = x % 16 ? '#6f7f88' : '#5d6c74'; c.fillRect(x, 0, 8, H); } });
  corr.repeat.set(4, 1);
  const wm = new THREE.MeshStandardMaterial({ map: corr, roughness: .55, metalness: .6 });
  mesh(box(w, h, d), [wm, wm, M.roof, M.roof, wm, wm], 0, y0 + h / 2, 0, g);
  const r = new THREE.CylinderGeometry(d / 2 + .4, d / 2 + .4, w + .4, 24, 1, false, 0, Math.PI); r.rotateZ(Math.PI / 2); r.scale(1, 0.35, 1);
  mesh(r, new THREE.MeshStandardMaterial({ color: 0x8b989f, roughness: .4, metalness: .7 }), 0, y0 + h, 0, g);
  for (let i = 0; i < 4; i++) { mesh(box(5, 6, 0.2), new THREE.MeshStandardMaterial({ color: 0x9aa6ad, roughness: .5, metalness: .5 }), -12 + i * 8, y0 + 3, d / 2 + 0.1, g); mesh(box(5.6, 0.4, 2), M.dark, -12 + i * 8, y0 + 6.3, d / 2 + 1, g); }
  for (let i = 0; i < 6; i++) mesh(box(1.4, 0.9, 1.4), M.plank, -14 + i * 2.2, y0 + 0.45, d / 2 + 4, g);
  if (prog < 100) { const sg = new THREE.Group(); sg.position.set(w / 4, 0, 0); g.add(sg); scaffold(sg, w / 2, d, y0, y0 + h + 2); }
  return y0 + h + 4;
}
function controlTower(g, prog) { // KAC airport control tower
  const H = 48, y0 = 0.36, built = H * prog / 100;
  const shaft = new THREE.CylinderGeometry(2.6, 3.4, built, 20);
  mesh(shaft, new THREE.MeshStandardMaterial({ map: concreteTex, color: 0xe8e3da, roughness: .8 }), 0, y0 + built / 2, 0, g);
  if (prog >= 100) {
    mesh(new THREE.CylinderGeometry(6.5, 5, 6, 8), facadeMat('glass', 30, 6), 0, y0 + H + 3, 0, g);
  } else {
    const hg = new THREE.Group(); hg.position.y = y0 + built; g.add(hg); hologram(hg, 5.2, 5.2, H - built, true);
    const cab = new THREE.Group(); cab.position.y = y0 + H; g.add(cab); hologram(cab, 12, 12, 6, true);
    const sg = new THREE.Group(); g.add(sg); scaffold(sg, 7, 7, y0 + built - 8, y0 + built + 1.5);
    crane(g, 9, -6, H + 14, 26);
  }
  // terminal low building
  const t = new THREE.Group(); t.position.set(0, 0, 14); g.add(t); block(t, 34, 10, 6, 'glass');
  return y0 + H + 6;
}
function printer(g, prog) { return construction(g, 22, 16, 4, prog, 'glass', 3.6, 1); }

// ---------- trees, lamps, cars ----------
// realistic date palms: textured trunk (leaf-base pattern), alpha-cut pinnate fronds, dry hanging fronds, gentle wind
const PALM_U = { time: { value: 0 } };
const trunkTex = canvasTex(128, 512, (g, W, H) => {
  g.fillStyle = '#6b5236'; g.fillRect(0, 0, W, H);
  for (let y = 0; y < H; y += 14) for (let x = (y / 14) % 2 ? -12 : 0; x < W; x += 24) {
    const v = 70 + rnd() * 40; g.fillStyle = `rgb(${v + 40},${v + 22},${v})`;
    g.beginPath(); g.moveTo(x, y + 14); g.lineTo(x + 12, y); g.lineTo(x + 24, y + 14); g.lineTo(x + 12, y + 20); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(30,20,10,.55)'; g.lineWidth = 2; g.stroke();
  }
  for (let i = 0; i < 1500; i++) { g.fillStyle = `rgba(0,0,0,${rnd() * .12})`; g.fillRect(rnd() * W, rnd() * H, 1 + rnd() * 3, 1 + rnd() * 2); }
});
function frondTex(dry) {
  return canvasTex(128, 512, (g, W, H) => {
    g.clearRect(0, 0, W, H);
    const base = dry ? [150, 115, 70] : [78, 104, 58];
    for (let y = 20; y < H - 6; y += 5) {
      const k = y / H, len = (W / 2 - 4) * Math.sin(Math.PI * Math.min(1, k * 1.1)) * (0.75 + rnd() * 0.3);
      for (const s of [-1, 1]) {
        const v = (rnd() - .5) * 26; g.strokeStyle = `rgb(${base[0] + v},${base[1] + v},${base[2] + v * .6})`;
        g.lineWidth = 2.6 * (1 - k * .5); g.beginPath(); g.moveTo(W / 2, y); g.quadraticCurveTo(W / 2 + s * len * .5, y - 10, W / 2 + s * len, y - 22 - rnd() * 6); g.stroke();
      }
    }
    g.strokeStyle = dry ? '#8a6a3e' : '#9a9a5a'; g.lineWidth = 4; g.beginPath(); g.moveTo(W / 2, H); g.lineTo(W / 2, 8); g.stroke();
  });
}
function palms(points) {
  const segs = MOBILE ? 6 : 8;
  const tg = new THREE.CylinderGeometry(0.3, 0.42, 9, 9, segs); tg.translate(0, 4.5, 0);
  const pos = tg.attributes.position; for (let i = 0; i < pos.count; i++) { const y = pos.getY(i); pos.setX(i, pos.getX(i) + Math.sin(y * 0.15) * 0.45); }
  planeUV(tg, 3, 4); tg.computeVertexNormals();
  const boot = new THREE.SphereGeometry(0.75, 9, 6); boot.scale(1, 1.2, 1); boot.translate(0.55, 9, 0);
  const trunk = mergeGeometries([tg, boot]);
  const mkFronds = (n, tilt, len, droop, y) => { const fr = [];
    for (let k = 0; k < n; k++) {
      const f = new THREE.PlaneGeometry(1.7, len, 1, 8); f.translate(0, len / 2, 0);
      const p = f.attributes.position; for (let i = 0; i < p.count; i++) { const yy = p.getY(i); p.setZ(i, -droop * yy * yy / len); }
      f.rotateX(-tilt - (rnd() - .5) * .25); f.rotateY(k * Math.PI * 2 / n + rnd() * .3); f.translate(0.55, y, 0); fr.push(f);
    } const g = mergeGeometries(fr); g.computeVertexNormals(); return g; };
  const green = mergeGeometries([mkFronds(8, 0.55, 4.6, 1.3, 9.4), mkFronds(9, 1.05, 4.9, 2.0, 9.1), mkFronds(5, 0.25, 3.6, 0.6, 9.7)]);
  const dry = mkFronds(6, 2.5, 3.6, 0.5, 8.4);
  const sway = sh => { sh.uniforms.uTime = PALM_U.time; sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      float hh = max(position.y - 8.6, 0.0); float ph = instanceMatrix[3].x * 0.13 + instanceMatrix[3].z * 0.07;
      transformed.x += sin(uTime * 1.3 + ph) * 0.06 * hh * hh; transformed.z += cos(uTime * 1.1 + ph) * 0.04 * hh * hh;`); };
  const fm = new THREE.MeshStandardMaterial({ map: frondTex(false), alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.75, color: 0xd7e0c0 }); fm.onBeforeCompile = sway;
  const dm = new THREE.MeshStandardMaterial({ map: frondTex(true), alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.95 });
  const tm = new THREE.MeshStandardMaterial({ map: trunkTex, roughness: 0.95, color: 0xbfae98 });
  const T = new THREE.InstancedMesh(trunk, tm, points.length), F = new THREE.InstancedMesh(green, fm, points.length), D = new THREE.InstancedMesh(dry, dm, points.length);
  const o = new THREE.Object3D(), c = new THREE.Color();
  points.forEach((p, i) => { o.position.copy(p); o.rotation.set(0, rnd() * 6, 0); const s = 0.8 + rnd() * 0.45; o.scale.set(s, s * (0.9 + rnd() * 0.3), s); o.updateMatrix(); T.setMatrixAt(i, o.matrix); F.setMatrixAt(i, o.matrix); D.setMatrixAt(i, o.matrix);
    c.setHSL(0.22 + rnd() * 0.06, 0.25 + rnd() * 0.2, 0.75 + rnd() * 0.2); F.setColorAt(i, c); });
  T.castShadow = F.castShadow = true; F.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: fm.map, alphaTest: 0.45 });
  scene.add(T, F, D);
}
function lamps(points) {
  const pg = new THREE.CylinderGeometry(0.1, 0.14, 7, 6); pg.translate(0, 3.5, 0);
  const arm = new THREE.BoxGeometry(1.6, 0.12, 0.12); arm.translate(0.8, 7, 0);
  const pole = mergeGeometries([pg, arm]);
  const head = new THREE.BoxGeometry(0.8, 0.22, 0.4); head.translate(1.5, 6.85, 0);
  const P = new THREE.InstancedMesh(pole, M.dark, points.length), H = new THREE.InstancedMesh(head, M.lamp, points.length);
  const o = new THREE.Object3D();
  points.forEach((p, i) => { o.position.copy(p); o.rotation.set(0, p.rot || 0, 0); o.updateMatrix(); P.setMatrixAt(i, o.matrix); H.setMatrixAt(i, o.matrix); });
  P.castShadow = true; scene.add(P, H);
  // glow pools on the road (cheap fake light)
  const glow = canvasTex(64, 64, (g) => { const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(255,190,110,.55)'); r.addColorStop(1, 'rgba(255,190,110,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); });
  const gg = new THREE.PlaneGeometry(9, 9); gg.rotateX(-Math.PI / 2);
  const G = new THREE.InstancedMesh(gg, new THREE.MeshBasicMaterial({ map: glow, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }), points.length);
  points.forEach((p, i) => { o.position.set(p.x + Math.cos(-(p.rot || 0)) * 1.5, 0.12, p.z + Math.sin(-(p.rot || 0)) * 1.5); o.rotation.set(0, 0, 0); o.updateMatrix(); G.setMatrixAt(i, o.matrix); });
  scene.add(G);
}
const CARS = [];
function cars() {
  const bodyG = mergeGeometries([new THREE.BoxGeometry(4.4, 0.9, 1.9).translate(0, 0.75, 0), new THREE.BoxGeometry(2.4, 0.75, 1.75).translate(-0.2, 1.55, 0)]);
  const glassG = new THREE.BoxGeometry(2.42, 0.6, 1.77).translate(-0.2, 1.55, 0);
  const lightG = mergeGeometries([new THREE.BoxGeometry(0.1, 0.18, 0.4).translate(2.21, 0.85, 0.6), new THREE.BoxGeometry(0.1, 0.18, 0.4).translate(2.21, 0.85, -0.6)]);
  const tailG = mergeGeometries([new THREE.BoxGeometry(0.1, 0.18, 0.4).translate(-2.21, 0.85, 0.6), new THREE.BoxGeometry(0.1, 0.18, 0.4).translate(-2.21, 0.85, -0.6)]);
  const cols = [0xf4f4f4, 0x1a1a1a, 0x8a8f99, 0x9b1c1c, 0x274b7a, 0xe8dcc0, 0x2c2c2c, 0xffffff];
  const N = MOBILE ? 22 : 34;
  const body = new THREE.InstancedMesh(bodyG, new THREE.MeshStandardMaterial({ roughness: .25, metalness: .7 }), N);
  const gl = new THREE.InstancedMesh(glassG, new THREE.MeshStandardMaterial({ color: 0x0c1218, roughness: .05, metalness: .9 }), N);
  const hl = new THREE.InstancedMesh(lightG, new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff2d0, emissiveIntensity: 5 }), N);
  const tl = new THREE.InstancedMesh(tailG, new THREE.MeshStandardMaterial({ color: 0xff2020, emissive: 0xff1010, emissiveIntensity: 3 }), N);
  for (let i = 0; i < N; i++) body.setColorAt(i, new THREE.Color(cols[i % cols.length]));
  body.castShadow = true;
  scene.add(body, gl, hl, tl);
  const Lx = COLS * CELL, Lz = ROWS * CELL;
  for (let i = 0; i < N; i++) {
    const horiz = i % 2 === 0, line = Math.floor(rnd() * ((horiz ? ROWS : COLS) + 1)), dir = rnd() < .5 ? 1 : -1;
    CARS.push({ horiz, line, dir, t: rnd(), speed: (0.010 + rnd() * 0.012) * (horiz ? CELL * 6 / Lx : CELL * 5 / Lz), lane: dir * 2.6 });
  }
  return { body, gl, hl, tl, Lx, Lz };
}

// ---------- people (rigged) ----------
const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
const b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0)).buffer;
const parse = s => (/^(\/|https?:)/.test(s) ? fetch(s).then(r => { if (!r.ok) throw new Error('http ' + r.status); return r.arrayBuffer(); }) : Promise.resolve(b64(s))).then(buf => new Promise((res, rej) => loader.parse(buf, '', res, rej)));
const PEOPLE = [];
function findBone(root, name) { let b; root.traverse(o => { if (o.isBone && o.name.endsWith(name)) b = b || o; }); return b; }
function makeHuman(src, opts) {
  const o = SkeletonUtils.clone(src.scene);
  o.scale.setScalar(opts.scale || 2.0);
  o.traverse(m => {
    if (m.isMesh) {
      m.castShadow = true; m.receiveShadow = false; m.frustumCulled = false;
      if (/visor/i.test(m.name) && opts.noVisor) m.visible = false;
      if (opts.color != null) { m.material = m.material.clone(); m.material.color = new THREE.Color(/Joints/i.test(m.name) ? (opts.joint ?? 0x2a2a30) : opts.color); if (opts.noMap) m.material.map = null; m.material.roughness = opts.rough ?? 0.7; m.material.metalness = opts.metal ?? 0; if (opts.emissive) { m.material.emissive = new THREE.Color(opts.emissive); m.material.emissiveIntensity = opts.ei || 0.4; } m.material.needsUpdate = true; }
    }
  });
  const mixer = new THREE.AnimationMixer(o);
  const clips = {}; src.animations.forEach(c => clips[c.name.toLowerCase()] = c);
  const act = mixer.clipAction(clips[opts.anim] || clips.idle); act.play(); act.time = rnd() * 2;
  const head = findBone(o, 'Head');
  if (opts.hat && head) { const hat = opts.hat(); head.add(hat); }
  const rArm = findBone(o, 'RightArm'), rFore = findBone(o, 'RightForeArm');
  const P = { o, mixer, rArm, rFore, ...opts };
  PEOPLE.push(P); scene.add(o);
  return P;
}
function hardHat() { const g = new THREE.Group(); const h = new THREE.Mesh(new THREE.SphereGeometry(13, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xffc400, roughness: .4 })); h.position.y = 14; const b = new THREE.Mesh(new THREE.CylinderGeometry(15.5, 15.5, 1.2, 16), h.material); b.position.y = 14; g.add(h, b); return g; }
function cap() { const g = new THREE.Group(); const c = new THREE.Mesh(new THREE.CylinderGeometry(11.5, 12, 7, 16), new THREE.MeshStandardMaterial({ color: 0x141a26, roughness: .6 })); c.position.y = 17; const v = new THREE.Mesh(new THREE.BoxGeometry(14, 1, 9), c.material); v.position.set(0, 14, 9); g.add(c, v); return g; }
function ghutra() { const g = new THREE.Group(); const w = new THREE.MeshStandardMaterial({ color: 0xf7f5f0, roughness: .8, side: THREE.DoubleSide });
  const c = new THREE.Mesh(new THREE.CylinderGeometry(11.8, 21, 30, 20, 3, true, 0.75, Math.PI * 2 - 1.5), w); c.position.set(0, 2, -1);
  const top = new THREE.Mesh(new THREE.SphereGeometry(12, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), w); top.scale.y = 0.75; top.position.y = 16.5;
  const agal = new THREE.Mesh(new THREE.TorusGeometry(11.4, 1.4, 6, 24), new THREE.MeshStandardMaterial({ color: 0x111111, roughness: .5 })); agal.rotation.x = Math.PI / 2; agal.position.y = 19.5;
  const agal2 = agal.clone(); agal2.position.y = 22;
  g.add(c, top, agal, agal2); return g; }

// ---------- themed section models (procedural, light, animated) ----------
// every section = a little scene that says what is inside it + an Arabic sign. Motion goes through ANIMS.
const ANIMS = [];
let ROOF = null, NO_SIGN = false; // ROOF: scene is being built on a building roof (signs go to the ground group)
const _MT = {};
function mt(c, o = {}) { const k = c + '|' + JSON.stringify(o); return _MT[k] || (_MT[k] = new THREE.MeshStandardMaterial(Object.assign({ color: c, roughness: .5 }, o))); }
function gl(c, i = 2) { return mt(c, { emissive: c, emissiveIntensity: i }); }
const AR_FONT = '"SF Arabic","Geeza Pro","Segoe UI",Tahoma,"Noto Sans Arabic","DejaVu Sans",system-ui,sans-serif';
function rr(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
function fitText(c, text, maxW, size, weight = 800) { let s = size; do { c.font = `${weight} ${s}px ${AR_FONT}`; s -= 4; } while (c.measureText(text).width > maxW && s > 20); }
// Arabic sign board on two posts, facing +z
function arSign(g, text, o = {}) {
  if (NO_SIGN) return new THREE.Group(); if (ROOF) g = ROOF.ground;
  const { w = 18, y = 1.4, z = PLOT / 2 - 2.5, x = 0, accent = '#3ddc97', sub = '', ry = 0, posts = true } = o;
  const W = 1024, H = sub ? 300 : 230;
  const tex = canvasTex(W, H, (c) => {
    c.clearRect(0, 0, W, H); rr(c, 6, 6, W - 12, H - 12, 46); c.fillStyle = '#121826'; c.fill();
    c.lineWidth = 10; c.strokeStyle = accent; c.stroke();
    c.fillStyle = '#ffffff'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.direction = 'rtl';
    fitText(c, text, W - 120, 150); c.fillText(text, W / 2, sub ? 118 : H / 2 + 6);
    if (sub) { c.fillStyle = accent; fitText(c, sub, W - 140, 70, 700); c.fillText(sub, W / 2, 232); }
  });
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  const h = w * H / W;
  const s = new THREE.Group(); s.position.set(x, y, z); s.rotation.y = ry; g.add(s);
  mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: .75, roughness: .6, transparent: true, alphaTest: .3 }), 0, h / 2, 0.02, s, false);
  mesh(box(w * 0.96, h * 0.9, 0.25), M.dark, 0, h / 2, -0.14, s);
  if (posts) for (const sx of [-1, 1]) mesh(box(.3, y + h * .3, .3), M.steel, sx * w * .38, (h * .3 - y) / 2 + 0, -0.3, s);
  return s;
}
// little round stage every scene stands on
function stage(g, r = 19, col = 0x2b3140) {
  if (ROOF || NO_SIGN) return 0;
  mesh(new THREE.CylinderGeometry(r, r + .6, .7, 48), mt(col, { roughness: .7 }), 0, .7, 0, g);
  mesh(new THREE.TorusGeometry(r + .1, .12, 6, 64).rotateX(Math.PI / 2), M.lamp, 0, 1.06, 0, g, false);
  return 1.05;
}
// billboard sprite (always faces camera), e.g. speech bubbles / price tags
function bubbleTex(text, { bg = '#ffffff', fg = '#16181f', tail = true, w = 512, h = 256, border = '' } = {}) {
  const t = canvasTex(w, h, (c) => {
    c.clearRect(0, 0, w, h); const bh = tail ? h * .78 : h - 8;
    rr(c, 6, 6, w - 12, bh - 6, 60); c.fillStyle = bg; c.fill();
    if (border) { c.lineWidth = 10; c.strokeStyle = border; c.stroke(); }
    if (tail) { c.beginPath(); c.moveTo(w * .42, bh - 4); c.lineTo(w * .5, h - 4); c.lineTo(w * .58, bh - 4); c.fillStyle = bg; c.fill(); }
    c.fillStyle = fg; c.textAlign = 'center'; c.textBaseline = 'middle'; c.direction = 'rtl'; fitText(c, text, w - 70, 104); c.fillText(text, w / 2, bh / 2 + 4);
  });
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t;
}
function sprite(tex, sx, sy) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false })); s.scale.set(sx, sy, 1); return s; }
const _stripe = canvasTex(128, 32, (c, W, H) => { c.fillStyle = '#ffc400'; c.fillRect(0, 0, W, H); c.fillStyle = '#1a1a1a'; for (let x = -H; x < W; x += 32) { c.beginPath(); c.moveTo(x, H); c.lineTo(x + 16, H); c.lineTo(x + 16 + H, 0); c.lineTo(x + H, 0); c.fill(); } });
function addCrane(g, p, top) { // not finished yet → work cones + striped barrier (no big crane hiding the scene)
  const prog = p.progress ?? 0; if (p.status === 'live' || prog >= 100) return;
  const bz = PLOT / 2 - 1.2, bx = 13.5; mesh(box(7, 1, .3), mt(0xffffff, { map: _stripe, roughness: .6 }), bx, 2.1, bz, g); for (const s of [-1, 1]) mesh(box(.3, 2, .3), M.dark, bx + s * 3.2, 1.3, bz, g);
  const cm = mt(0xff6a00, { roughness: .5 }); for (let i = 0; i < 3; i++) { mesh(new THREE.ConeGeometry(.55, 1.5, 12), cm, bx - 2 + i * 2, 1.15, bz + 1.6, g); mesh(new THREE.CylinderGeometry(.42, .5, .25, 12), M.white, bx - 2 + i * 2, 1.3, bz + 1.6, g, false); }
  const b = mesh(new THREE.SphereGeometry(.25, 8, 6), M.redLight, bx, 2.9, bz, g, false); BLINKS.push(b);
}
const ease = k => k < .5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;


// ---------- billboard lamp bar (spot lamps leaning over a sign face) ----------
const _lampHeadG = new THREE.CylinderGeometry(.35, .6, .9, 10); _lampHeadG.rotateX(-1.1);
function bbLamps(g, w, y, z, n = 3) {
  mesh(box(w, .25, .25), M.steel, 0, y, z + .6, g, false);
  for (let i = 0; i < n; i++) { const x = -w / 2 + w * (i + .5) / n; mesh(box(.15, .15, 1.4), M.steel, x, y, z + 1.2, g, false); mesh(_lampHeadG, M.lamp, x, y - .1, z + 1.9, g, false); }
}
// ---------- section buildings: real-looking blocks (facade texture), the themed scene sits on the roof ----------
// shared materials + cached geometries; each building = lobby (1 call) + body (2 calls) + parapet (1) + canopy (1)
const FLOOR_H = 3.6, COL_W = 3.2;
const BMAT = {};
function bmat(type) {
  if (BMAT[type]) return BMAT[type]; const f = FAC[type];
  return (BMAT[type] = new THREE.MeshStandardMaterial({ map: f.map, emissiveMap: f.em, emissive: 0xffffff, emissiveIntensity: type === 'glass' ? 1.5 : 1.25, roughness: type === 'glass' ? 0.12 : 0.85, metalness: type === 'glass' ? 0.85 : 0.0, envMapIntensity: type === 'glass' ? 1.4 : 0.5 }));
}
const lobbyTex = canvasTex(256, 64, (c, W, H) => { c.fillStyle = '#2a2016'; c.fillRect(0, 0, W, H); const gr = c.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, '#ffd59a'); gr.addColorStop(1, '#a8743c'); c.fillStyle = gr; for (let x = 0; x < W; x += 64) c.fillRect(x + 5, 8, 54, H - 12); c.fillStyle = '#15171c'; c.fillRect(0, 0, W, 6); });
const M_LOBBY = new THREE.MeshStandardMaterial({ map: lobbyTex, emissiveMap: lobbyTex, emissive: 0xffffff, emissiveIntensity: .55, roughness: .25, metalness: .4 });
// box whose side UVs repeat per metre (so one shared texture fits any size) and with only 2 groups: sides, caps
function box2(w, h, d, tw, th) {
  const g = new THREE.BoxGeometry(w, h, d); const uv = g.attributes.uv;
  const fw = [d, d, w, w, w, w], fh = [h, h, d, d, h, h];
  for (let f = 0; f < 6; f++) for (let k = 0; k < 4; k++) { const i = f * 4 + k; uv.setXY(i, uv.getX(i) * fw[f] / tw, uv.getY(i) * fh[f] / th); }
  const ix = g.index.array, n = []; for (const f of [0, 1, 4, 5, 2, 3]) for (let k = 0; k < 6; k++) n.push(ix[f * 6 + k]);
  g.setIndex(n); g.clearGroups(); g.addGroup(0, 24, 0); g.addGroup(24, 12, 1); return g;
}
const _GC = {}; const gc = (k, f) => _GC[k] || (_GC[k] = f());
function bldg(g, C) {
  const { w, d, h, type = 'concrete', acc = 0x3ddc97, z = -3 } = C; const y0 = .36, lob = 3.6, body = h - lob;
  const b = new THREE.Group(); b.position.z = z; g.add(b);
  mesh(gc(`l${w}|${d}`, () => box2(w - .8, lob, d - .8, 6, lob)), [M_LOBBY, M.dark], 0, y0 + lob / 2, 0, b, false);
  mesh(gc(`b${w}|${d}|${body}`, () => box2(w, body, d, 6 * COL_W, 8 * FLOOR_H)), [bmat(type), M.roof], 0, y0 + lob + body / 2, 0, b);
  // parapet ring with a glowing accent cap (merged → one draw call)
  mesh(gc(`p${w}|${d}`, () => { const t = .5, ph = 1; return mergeGeometries([box(w + .6, ph, t).translate(0, 0, d / 2), box(w + .6, ph, t).translate(0, 0, -d / 2), box(t, ph, d).translate(w / 2, 0, 0), box(t, ph, d).translate(-w / 2, 0, 0)]); }), mt(acc, { emissive: acc, emissiveIntensity: .9, roughness: .4 }), 0, y0 + h + .5, 0, b, false);
  // slab line between lobby and upper floors + entrance canopy
  mesh(gc(`s${w}|${d}`, () => box(w + .5, .45, d + .5)), M.concrete, 0, y0 + lob, 0, b, false);
  mesh(gc(`c${w}`, () => box(Math.min(12, w * .4), .35, 3.2)), M.dark, 0, y0 + lob - .4, d / 2 + 1.6, b, false);
  return { y: y0 + h, z };
}
// per-section building + where the rooftop scene sits (s = scene scale)
const BCFG = {
  vacuum: { w: 34, d: 26, h: 14.6, type: 'glass', acc: 0x2fae5b, s: .95 },
  costing: { w: 34, d: 24, h: 13.6, type: 'stone', acc: 0xffd84d, s: .9 },
  bots: { w: 32, d: 24, h: 12.6, type: 'dark', acc: 0x7fa8ff, s: 1 },
  hero: { w: 32, d: 30, h: 16.6, type: 'concrete', acc: 0x5fb4ff, s: .78 },
  people: { w: 34, d: 26, h: 16.2, type: 'glass', acc: 0xb57bff, s: .9 },
  devices: { w: 30, d: 22, h: 13.6, type: 'stone', acc: 0x3ddc97, s: .95 },
  stock: { w: 36, d: 26, h: 12.6, type: 'concrete', acc: 0xff8a2a, s: .88 },
  fleet: { w: 36, d: 26, h: 11.6, type: 'concrete', acc: 0xff3d5e, s: .85 },
  tvwall: { w: 32, d: 22, h: 14.6, type: 'dark', acc: 0xffb84d, s: .95 },
  ads: { w: 32, d: 22, h: 16.2, type: 'glass', acc: 0xff5f7a, s: .95 },
  stars: { w: 32, d: 22, h: 13.6, type: 'concrete', acc: 0xffc93c, s: 1 },
  qr: { w: 28, d: 22, h: 13.6, type: 'dark', acc: 0x3ddc97, s: 1.05 },
  links: { w: 28, d: 22, h: 13.6, type: 'stone', acc: 0x2fae5b, s: 1 },
  web: { w: 30, d: 24, h: 17.8, type: 'glass', acc: 0x7fa8ff, s: .95 },
};

// ===== طلبات الفاكيوم: a cute canister vacuum cleaner slurping up vacuum-sealed meal packs =====
function mealPack() {
  const p = new THREE.Group();
  mesh(box(3.2, .55, 2.2), M.white, 0, 0, 0, p);
  const film = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 8), mt(0xdff3ff, { roughness: .08, metalness: .1, transparent: true, opacity: .45 })); film.scale.set(1.75, .48, 1.25); film.position.y = .18; p.add(film);
  mesh(new THREE.SphereGeometry(.55, 10, 6).scale(1.2, .5, 1), mt(0xf1d27a, { roughness: .9 }), -.7, .3, 0, p, false);
  mesh(box(1, .4, .8), mt(0x9a5a2c, { roughness: .8 }), .55, .3, -.2, p, false);
  mesh(new THREE.SphereGeometry(.3, 8, 6), mt(0x3f8f3a, { roughness: .9 }), .7, .38, .5, p, false);
  mesh(new THREE.PlaneGeometry(1.1, .5).rotateX(-Math.PI / 2), gl(0x2f8a46, .6), -.9, .59, .55, p, false);
  return p;
}
function vacuumScene(g, p) {
  const y0 = stage(g, 20, 0x1f3a2c);
  // canister body (rounded, green LoCarb) on wheels
  const V = new THREE.Group(); V.position.set(-1, y0, -4); V.rotation.y = -1.25; V.scale.setScalar(1.25); g.add(V);
  const bodyM = mt(0x2fae5b, { roughness: .3, metalness: .15 }), darkM = mt(0x1b2026, { roughness: .4 });
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(5, 7, 8, 20).rotateZ(Math.PI / 2), bodyM); body.position.y = 5.6; body.castShadow = true; V.add(body);
  mesh(new THREE.CylinderGeometry(4.4, 4.4, 1.2, 24).rotateZ(Math.PI / 2), darkM, -8.2, 5.6, 0, V); // rear cap
  // clear dust bin on top: you can see the packs inside
  const bin = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.6, 3.2, 24), mt(0xcfefff, { transparent: true, opacity: .35, roughness: .05 })); bin.position.set(-1, 11.6, 0); V.add(bin);
  mesh(new THREE.CylinderGeometry(2.8, 2.8, .5, 24), darkM, -1, 13.4, 0, V);
  for (let i = 0; i < 4; i++) { const mp = mealPack(); mp.scale.setScalar(.5); mp.position.set(-1 + (i % 2 - .5) * 1.6, 10.4 + (i >> 1) * .6, (i % 2 ? .6 : -.6)); mp.rotation.y = i; V.add(mp); }
  // handle
  const hd = new THREE.TorusGeometry(2.2, .35, 8, 20, Math.PI); mesh(hd, darkM, 3, 11, 0, V);
  // big cute eyes + cheeks on the front
  const eyeW = mt(0xffffff, { roughness: .2 }), eyeB = mt(0x111318, { roughness: .2 });
  const eyes = [];
  for (const s of [-1, 1]) { const e = new THREE.Group(); e.position.set(8.1, 7.3, s * 1.9); V.add(e); mesh(new THREE.SphereGeometry(1.25, 16, 12), eyeW, 0, 0, 0, e); const pu = mesh(new THREE.SphereGeometry(.6, 12, 8), eyeB, .85, 0, 0, e, false); mesh(new THREE.SphereGeometry(.2, 8, 6), gl(0xffffff, 2), 1.35, .3, .25, e, false); eyes.push(e); }
  for (const s of [-1, 1]) mesh(new THREE.SphereGeometry(.6, 10, 6).scale(.3, .6, 1), mt(0xff8a8a, { roughness: .8 }), 9.1, 5.3, s * 3, V, false);
  // wheels
  for (const [a, b] of [[-5, 4], [-5, -4], [4.5, 4], [4.5, -4]]) mesh(new THREE.CylinderGeometry(1.3, 1.3, .8, 16).rotateX(Math.PI / 2), darkM, a, 1.3, b, V);
  // hose: tube from the front, arcing out to a nozzle that points to the incoming packs
  const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(6.5, 3.2, 3.6), new THREE.Vector3(9, 3.6, 7.5), new THREE.Vector3(11.5, 7.5, 10.5), new THREE.Vector3(11, 5, 14.5)]);
  const hose = new THREE.Mesh(new THREE.TubeGeometry(curve, 40, .9, 10), mt(0x6b7480, { roughness: .55 })); hose.castShadow = true; V.add(hose);
  const rings = []; for (let i = 1; i < 10; i++) { const p2 = curve.getPointAt(i / 10), tg = curve.getTangentAt(i / 10); const r = new THREE.Mesh(new THREE.TorusGeometry(.95, .14, 6, 16), darkM); r.position.copy(p2); r.lookAt(p2.clone().add(tg)); V.add(r); rings.push(r); }
  const mouth = curve.getPointAt(1).clone(), dirM = curve.getTangentAt(1).clone();
  const noz = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 1, 3, 20, 1, true), mt(0x2a3038, { roughness: .4, side: THREE.DoubleSide })); noz.geometry.rotateX(Math.PI / 2); noz.geometry.translate(0, 0, 1.3); noz.position.copy(mouth); noz.lookAt(mouth.clone().add(dirM)); V.add(noz);
  const inner = new THREE.Mesh(new THREE.CircleGeometry(2.3, 20), mt(0x05070a, { roughness: 1 })); inner.position.copy(mouth).addScaledVector(dirM, .4); inner.lookAt(mouth.clone().sub(dirM)); V.add(inner);
  const mouthW = mouth.clone().addScaledVector(dirM, 2.6).multiplyScalar(1.25).applyEuler(V.rotation).add(V.position); const dirG = dirM.clone().applyEuler(V.rotation); dirG.y = 0; dirG.normalize(); const sideG = new THREE.Vector3(-dirG.z, 0, dirG.x);
  // packs flying toward the nozzle, wobbling, getting slurped
  const packs = [];
  for (let i = 0; i < 5; i++) { const mp = mealPack(); g.add(mp); packs.push({ o: mp, ph: i / 5, start: mouthW.clone().setY(y0 + .9).addScaledVector(dirG, 3.5 + (i % 3) * 1.2).addScaledVector(sideG, (i % 2 ? 1 : -1) * (1 + i * .6)) }); }
  const puff = []; const puffM = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false });
  for (let i = 0; i < 6; i++) { const s = new THREE.Mesh(new THREE.SphereGeometry(.7, 8, 6), puffM.clone()); g.add(s); puff.push(s); }
  // little stack of waiting packs on a pallet + three sub-signs (orders / products / sales)
  { const pile = mouthW.clone().setY(y0 + .5).addScaledVector(dirG, 6.5); for (let i = 0; i < 6; i++) { const mp = mealPack(); mp.position.copy(pile).addScaledVector(sideG, (i % 3 - 1) * 3.4); mp.position.y += (i / 3 | 0) * .7; mp.rotation.y = Math.atan2(sideG.x, sideG.z); g.add(mp); } }
  const subs = [['الطلبات', '#7fa8ff'], ['المنتجات', '#3ddc97'], ['المبيعات', '#ffb84d']];
  subs.forEach(([t, c], i) => { const s = sprite(bubbleTex(t, { bg: '#121826', fg: '#fff', border: c, tail: false, h: 180 }), 6.6, 2.3); s.position.set(-9 + i * 7.2, y0 + 19, -8); g.add(s); });
  ANIMS.push((t) => {
    const suck = .5 + .5 * Math.sin(t * 6);
    body.scale.set(1 + suck * .025, 1 - suck * .02, 1 + suck * .025); V.position.y = y0 + Math.abs(Math.sin(t * 3)) * .15;
    eyes.forEach((e, k) => { e.scale.y = (Math.sin(t * .9 + k) > .97) ? .15 : 1; });
    rings.forEach((r, k) => r.scale.setScalar(1 + .12 * Math.max(0, Math.sin(t * 8 - k * .7))));
    let puffT = -1;
    packs.forEach((pk, k) => {
      const u = (t * .22 + pk.ph) % 1; const o = pk.o;
      if (u < .25) { o.visible = true; o.position.copy(pk.start); o.position.y += Math.abs(Math.sin(u * 40)) * .4; o.rotation.set(0, k, Math.sin(t * 9 + k) * .1); o.scale.setScalar(1); }
      else { const k2 = ease(Math.min(1, (u - .25) / .75)); o.position.lerpVectors(pk.start, mouthW, k2); o.position.y += Math.sin(k2 * Math.PI) * 5; o.position.x += Math.sin(k2 * 14 + k) * (1 - k2) * 1.2; o.rotation.set(Math.sin(t * 7 + k) * .6 * k2, k + k2 * 6, Math.cos(t * 6 + k) * .5); o.scale.setScalar(1 - k2 * .85); o.visible = k2 < .985; if (k2 > .9) puffT = Math.max(puffT, (k2 - .9) / .1); }
    });
    puff.forEach((s, k) => { if (puffT >= 0) { const a = k / puff.length * Math.PI * 2; s.position.copy(mouthW).addScaledVector(sideG, Math.cos(a) * (1 + puffT * 2.6)); s.position.y += Math.sin(a) * (1 + puffT * 2.6); s.scale.setScalar(.6 + puffT * 1.2); s.material.opacity = .75 * (1 - puffT); } else s.material.opacity = Math.max(0, s.material.opacity - .04); });
  });
  arSign(g, 'طلبات الفاكيوم', { accent: '#3ddc97', sub: 'الطلبات · المنتجات · المبيعات', w: 19, x: -7 });
  return y0 + 15;
}

// ===== كوست الوجبات: a kitchen counter where a dish is weighed against coins, price tags float =====
function costingScene(g, p) {
  const y0 = stage(g, 20, 0x3a2f24);
  // counter
  mesh(box(30, 4.6, 8), mt(0xd9dde2, { metalness: .6, roughness: .3 }), 0, y0 + 2.3, -6, g);
  mesh(box(30.6, .4, 8.6), mt(0x2a2f36, { roughness: .35 }), 0, y0 + 4.8, -6, g);
  // back splash tiles + hood
  const tile = canvasTex(256, 128, (c, W, H) => { c.fillStyle = '#e9e4da'; c.fillRect(0, 0, W, H); c.strokeStyle = '#bdb6a8'; c.lineWidth = 3; for (let x = 0; x <= W; x += 32) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, H); c.stroke(); } for (let y = 0; y <= H; y += 32) { c.beginPath(); c.moveTo(0, y); c.lineTo(W, y); c.stroke(); } });
  tile.repeat.set(4, 1);
  mesh(box(30, 9, .6), mt(0xffffff, { map: tile, roughness: .4 }), 0, y0 + 9.5, -10, g);
  mesh(box(10, 2.4, 5), mt(0x9aa3ad, { metalness: .8, roughness: .3 }), 9, y0 + 14.6, -8, g);
  // the balance scale
  const S = new THREE.Group(); S.position.set(-3, y0 + 5, -5.5); g.add(S);
  const brass = mt(0xd6a64a, { metalness: .85, roughness: .28 });
  mesh(new THREE.CylinderGeometry(2.2, 2.8, .8, 24), brass, 0, .4, 0, S);
  mesh(new THREE.CylinderGeometry(.35, .45, 9, 12), brass, 0, 4.9, 0, S);
  mesh(new THREE.SphereGeometry(.7, 12, 8), brass, 0, 9.6, 0, S);
  const beam = new THREE.Group(); beam.position.y = 9.4; S.add(beam);
  mesh(box(16, .5, .5), brass, 0, 0, 0, beam);
  const pans = [];
  for (const s of [-1, 1]) {
    const hang = new THREE.Group(); hang.position.x = s * 7.6; beam.add(hang);
    for (let k = 0; k < 3; k++) { const a = k / 3 * Math.PI * 2; const ch = new THREE.CylinderGeometry(.05, .05, 5.2, 4); ch.rotateZ(Math.cos(a) * .3); ch.rotateX(Math.sin(a) * .3); mesh(ch, M.steel, Math.cos(a) * .8, -2.6, Math.sin(a) * .8, hang, false); }
    const pan = new THREE.Group(); pan.position.y = -5.3; hang.add(pan);
    mesh(new THREE.CylinderGeometry(3, 2.2, .6, 24), brass, 0, 0, 0, pan);
    pans.push({ hang, pan });
  }
  // dish on the left pan: plate + chicken + rice + greens
  const D = pans[0].pan;
  mesh(new THREE.CylinderGeometry(2.6, 2, .3, 24), M.white, 0, .45, 0, D);
  mesh(new THREE.SphereGeometry(1.1, 12, 8).scale(1.1, .55, .8), mt(0xa8642e, { roughness: .7 }), .6, .9, 0, D);
  mesh(new THREE.SphereGeometry(1, 12, 8).scale(1, .45, 1), mt(0xf0dc9c, { roughness: .9 }), -.8, .8, .3, D);
  for (let k = 0; k < 4; k++) mesh(new THREE.SphereGeometry(.35, 8, 6), mt(0x3f8f3a, { roughness: .9 }), -.5 + k * .4, 1.1, -.9, D, false);
  // coins on the right pan
  const coinM = mt(0xf3c33c, { metalness: .9, roughness: .25, emissive: 0x3a2800 });
  for (let k = 0; k < 3; k++) for (let h = 0; h < 3 + k; h++) mesh(new THREE.CylinderGeometry(.75, .75, .22, 16), coinM, -1.2 + k * 1.2, .45 + h * .24, (k % 2) * .5, pans[1].pan, false);
  // calculator on the counter
  const calcT = canvasTex(256, 384, (c, W, H) => { c.fillStyle = '#20252e'; c.fillRect(0, 0, W, H); c.fillStyle = '#b8f5c7'; rr(c, 20, 20, W - 40, 90, 12); c.fill(); c.fillStyle = '#123'; c.font = '700 54px monospace'; c.textAlign = 'right'; c.fillText('1.250', W - 36, 84); const k = ['7', '8', '9', '÷', '4', '5', '6', '×', '1', '2', '3', '−', '0', '.', '=', '+']; k.forEach((s, i) => { const x = 22 + (i % 4) * 54, y = 132 + (i / 4 | 0) * 60; c.fillStyle = i % 4 === 3 ? '#ff9a3c' : '#454c58'; rr(c, x, y, 46, 50, 10); c.fill(); c.fillStyle = '#fff'; c.font = '700 30px system-ui'; c.textAlign = 'center'; c.fillText(s, x + 23, y + 36); }); });
  calcT.wrapS = calcT.wrapT = THREE.ClampToEdgeWrapping;
  const calc = mesh(box(4, .5, 6), [M.dark, M.dark, mt(0xffffff, { map: calcT, emissiveMap: calcT, emissive: 0xffffff, emissiveIntensity: .35 }), M.dark, M.dark, M.dark], 10, y0 + 5.3, -4.5, g);
  calc.rotation.x = -.15; calc.rotation.y = -.3;
  // floating price tags
  const tags = ['1.250 د.ك', '420 سعرة', 'هامش 38%', 'تكلفة 0.780'].map((s, i) => { const sp = sprite(bubbleTex(s, { bg: ['#ffd84d', '#9cf2a8', '#ffb3c1', '#bcd4ff'][i], tail: false, h: 200 }), 6.4, 2.5); g.add(sp); return { sp, ph: i * 1.57 }; });
  ANIMS.push((t) => {
    const a = Math.sin(t * .9) * .12; beam.rotation.z = a; pans.forEach(pp => pp.hang.rotation.z = -a);
    tags.forEach(({ sp, ph }, i) => { const r = 11, an = t * .25 + ph; sp.position.set(-3 + Math.cos(an) * r, y0 + 17 + Math.sin(t * 1.4 + ph) * 1.2, -2 + Math.sin(an) * 5); });
  });
  arSign(g, 'كوست الوجبات', { accent: '#ffd84d', sub: 'التكلفة · الشيف · التذوق', w: 19 });
  return y0 + 20;
}

// ===== البوتات: two little robots bickering, chat bubbles popping =====
function robot(col) {
  const r = new THREE.Group(); const body = mt(col, { metalness: .45, roughness: .3 }), dk = mt(0x22262e, { metalness: .5, roughness: .4 });
  for (const s of [-1, 1]) { mesh(box(1.1, 2.6, 1.2), dk, s * 1.1, 1.3, 0, r); mesh(box(1.5, .6, 2), dk, s * 1.1, .3, .3, r); }
  mesh(new THREE.CapsuleGeometry(2, 1.4, 6, 16).scale(1, 1, .75), body, 0, 4.9, 0, r);
  const chest = mesh(new THREE.CircleGeometry(.9, 20), gl(0x7fe7ff, 1.6), 0, 5.1, 1.52, r, false);
  const arms = [];
  for (const s of [-1, 1]) { const a = new THREE.Group(); a.position.set(s * 2.3, 6, 0); r.add(a); mesh(new THREE.CapsuleGeometry(.42, 2, 4, 8), dk, 0, -1.3, 0, a); mesh(new THREE.SphereGeometry(.6, 10, 8), body, 0, -2.7, 0, a); arms.push(a); }
  const head = new THREE.Group(); head.position.y = 8.1; r.add(head);
  mesh(new THREE.CylinderGeometry(.45, .55, .9, 10), dk, 0, -.6, 0, head);
  mesh(box(3.6, 2.6, 2.8), body, 0, .8, 0, head);
  mesh(box(3, 1.7, .1), mt(0x0b1018, { roughness: .2 }), 0, .85, 1.42, head, false);
  const eyes = []; for (const s of [-1, 1]) eyes.push(mesh(new THREE.SphereGeometry(.34, 10, 8), gl(0x7fe7ff, 3), s * .75, 1.05, 1.5, head, false));
  const mouth = mesh(box(1.1, .16, .05), gl(0x7fe7ff, 2.5), 0, .45, 1.5, head, false);
  mesh(new THREE.CylinderGeometry(.08, .08, 1.4, 6), dk, 0, 2.8, 0, head);
  const ant = mesh(new THREE.SphereGeometry(.32, 10, 8), gl(0xff5f7a, 3), 0, 3.6, 0, head, false);
  for (const s of [-1, 1]) mesh(new THREE.CylinderGeometry(.5, .5, .4, 12).rotateZ(Math.PI / 2), dk, s * 1.95, .8, 0, head);
  return { r, head, arms, eyes, mouth, ant, chest };
}
function botsScene(g, p) {
  const y0 = stage(g, 19, 0x1d2740);
  // workshop backdrop: server rack + screens with chat logs
  mesh(box(26, 10, 1), mt(0x1a2030, { roughness: .6 }), 0, y0 + 5, -11, g);
  for (let i = 0; i < 3; i++) { const sc = canvasTex(256, 160, (c, W, H) => { c.fillStyle = '#0a1220'; c.fillRect(0, 0, W, H); for (let k = 0; k < 5; k++) { const me = k % 2; c.fillStyle = me ? '#3a6df0' : '#2b3446'; rr(c, me ? 90 : 14, 12 + k * 29, 150, 22, 10); c.fill(); } }); mesh(new THREE.PlaneGeometry(7, 4.4), new THREE.MeshBasicMaterial({ map: sc, toneMapped: false }), -8.5 + i * 8.5, y0 + 6, -10.45, g, false); }
  const A = robot(0x4f8dff), B = robot(0xff9a3c);
  A.r.position.set(-8.5, y0, 2); A.r.rotation.y = Math.PI / 2 - 1; A.r.scale.setScalar(2.4); g.add(A.r);
  B.r.position.set(8.5, y0, 2); B.r.rotation.y = -Math.PI / 2 + 1; B.r.scale.setScalar(2.4); g.add(B.r);
  const lines = [['الرد ده غلط!', 'لأ، صح!'], ['أنا الأسرع!', 'وأنا الأذكى!'], ['الزبون ردّ؟', 'ردّيت عليه!'], ['تيكت جديد!', 'خده إنت!']];
  const bA = lines.map(l => bubbleTex(l[0], { border: '#4f8dff' })), bB = lines.map(l => bubbleTex(l[1], { border: '#ff9a3c' }));
  const sA = sprite(bA[0], 13, 6.5), sB = sprite(bB[0], 13, 6.5); g.add(sA, sB);
  sA.position.set(-10, y0 + 30, 2); sB.position.set(10, y0 + 30, 2);
  let last = -1;
  ANIMS.push((t) => {
    const beat = Math.floor(t / 1.7), who = beat % 2, k = (t / 1.7) % 1, line = (beat >> 1) % lines.length;
    if (beat !== last) { last = beat; sA.material.map = bA[line]; sB.material.map = bB[line]; }
    [[A, sA, 0], [B, sB, 1]].forEach(([R, S, i]) => {
      const talking = who === i, pop = talking ? Math.min(1, k * 6) * (k > .9 ? (1 - k) * 10 : 1) : 0;
      S.scale.set(13 * (.2 + .8 * pop), 6.5 * (.2 + .8 * pop), 1); S.material.opacity = pop;
      R.head.position.y = 8.1 + Math.abs(Math.sin(t * (talking ? 9 : 3) + i)) * (talking ? .35 : .12);
      R.head.rotation.z = Math.sin(t * (talking ? 7 : 1.5) + i) * (talking ? .14 : .05);
      R.head.rotation.y = (i ? -1 : 1) * (talking ? .55 : .25) + Math.sin(t * .8 + i * 2) * .2;
      R.mouth.scale.y = talking ? 1 + Math.abs(Math.sin(t * 18)) * 4 : 1;
      R.arms[0].rotation.x = talking ? -1.2 + Math.sin(t * 10) * .5 : Math.sin(t * 1.3 + i) * .1;
      R.arms[1].rotation.z = (i ? 1 : -1) * (talking ? .4 + Math.sin(t * 8) * .3 : .1);
      R.r.position.y = y0 + (talking ? Math.abs(Math.sin(t * 9)) * .4 : 0);
      R.ant.material.emissiveIntensity = talking ? 2 + Math.sin(t * 20) * 1.5 : 1.2;
    });
  });
  arSign(g, 'البوتات', { accent: '#7fa8ff', sub: 'واتساب · إنستجرام · الرد الآلي', w: 17 });
  return y0 + 31;
}

// ===== سند: guardian tower, shield dome, scanning beam, caped hero with «س» =====
function heroFigure() {
  const H = new THREE.Group();
  const suit = mt(0x2456c9, { roughness: .45, metalness: .1 }), red = mt(0xd8263a, { roughness: .5 }), skin = mt(0xe2b48c, { roughness: .7 }), gold = mt(0xffc93c, { metalness: .6, roughness: .3 });
  for (const s of [-1, 1]) { mesh(new THREE.CapsuleGeometry(.55, 2.8, 4, 10), suit, s * .75, 2.2, 0, H); mesh(new THREE.CapsuleGeometry(.6, .9, 4, 10), red, s * .75, .7, .15, H); }
  mesh(box(2.2, .5, 1.3), gold, 0, 4.1, 0, H);
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(1.25, 2, 6, 14), suit); torso.scale.set(1.15, 1, .75); torso.position.y = 5.7; torso.castShadow = true; H.add(torso);
  const emb = canvasTex(256, 256, (c, W) => { c.beginPath(); c.moveTo(W / 2, W - 10); c.lineTo(10, 70); c.lineTo(54, 10); c.lineTo(W - 54, 10); c.lineTo(W - 10, 70); c.closePath(); c.fillStyle = '#ffc93c'; c.fill(); c.lineWidth = 12; c.strokeStyle = '#d8263a'; c.stroke(); c.fillStyle = '#d8263a'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.direction = 'rtl'; c.font = `900 150px ${AR_FONT}`; c.fillText('س', W / 2, 108); });
  emb.wrapS = emb.wrapT = THREE.ClampToEdgeWrapping;
  mesh(new THREE.PlaneGeometry(1.9, 1.9), new THREE.MeshStandardMaterial({ map: emb, transparent: true, alphaTest: .4, emissiveMap: emb, emissive: 0xffffff, emissiveIntensity: .35 }), 0, 6.1, 1.02, H, false);
  // arms: fists on hips (hero pose)
  for (const s of [-1, 1]) { const up = new THREE.Mesh(new THREE.CapsuleGeometry(.42, 1.5, 4, 8), suit); up.position.set(s * 1.85, 6, 0); up.rotation.z = s * .6; up.castShadow = true; H.add(up); const fo = new THREE.Mesh(new THREE.CapsuleGeometry(.4, 1.4, 4, 8), red); fo.position.set(s * 2.05, 4.6, .2); fo.rotation.z = -s * .75; H.add(fo); mesh(new THREE.SphereGeometry(.5, 10, 8), red, s * 1.35, 4.15, .3, H, false); }
  mesh(new THREE.CylinderGeometry(.4, .45, .5, 10), skin, 0, 7.8, 0, H);
  mesh(new THREE.SphereGeometry(1.05, 18, 14), skin, 0, 8.9, 0, H);
  mesh(new THREE.SphereGeometry(1.1, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2.1), mt(0x15171c, { roughness: .6 }), 0, 9.05, -.08, H, false);
  mesh(new THREE.SphereGeometry(.4, 10, 8), mt(0x15171c), .2, 9.9, .8, H, false); // hair curl
  for (const s of [-1, 1]) mesh(new THREE.SphereGeometry(.13, 8, 6), mt(0x15171c), s * .36, 9, .98, H, false);
  // cape: animated plane hanging from the shoulders
  const capeG = new THREE.PlaneGeometry(3.6, 6.4, 6, 12); capeG.translate(0, -3.2, 0);
  const cape = new THREE.Mesh(capeG, mt(0xd8263a, { roughness: .55, side: THREE.DoubleSide })); cape.position.set(0, 7.4, -1); cape.castShadow = true; H.add(cape);
  const base = capeG.attributes.position.array.slice();
  return { H, cape, base };
}
function sanadScene(g, p) {
  const y0 = stage(g, 20, 0x1c2433);
  // tower
  const tw = mt(0xdfe4ea, { roughness: .45, metalness: .3 });
  mesh(new THREE.CylinderGeometry(4.4, 6, 16, 6), tw, 0, y0 + 8, -2, g);
  for (let i = 0; i < 4; i++) mesh(new THREE.CylinderGeometry(4.5 + .2 * (4 - i), 4.5 + .2 * (4 - i), .3, 6), gl(0x5fb4ff, 1.4), 0, y0 + 3 + i * 3.4, -2, g, false);
  mesh(new THREE.CylinderGeometry(6.2, 5, 1.2, 6), mt(0x2a3242, { metalness: .5, roughness: .4 }), 0, y0 + 16.6, -2, g);
  // hero standing on the tower
  const hero = heroFigure(); hero.H.position.set(0, y0 + 17.2, -2); hero.H.scale.setScalar(1.9); hero.H.rotation.y = -.35; g.add(hero.H);
  // shield dome around everything
  const dome = new THREE.Mesh(new THREE.SphereGeometry(19, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x5fb4ff, transparent: true, opacity: .07, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
  dome.position.y = y0; g.add(dome);
  const hex = new THREE.LineSegments(new THREE.WireframeGeometry(new THREE.IcosahedronGeometry(19, 2)), new THREE.LineBasicMaterial({ color: 0x7fc4ff, transparent: true, opacity: .18, blending: THREE.AdditiveBlending, depthWrite: false }));
  hex.position.y = y0; g.add(hex);
  const clip = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0); // hide lower half of icosahedron by scaling instead
  hex.scale.y = 1; hex.geometry.translate(0, 0, 0);
  { const pos = hex.geometry.attributes.position; for (let i = 0; i < pos.count; i++) if (pos.getY(i) < 0) pos.setY(i, 0); }
  // scanning beam from the tower top
  const piv = new THREE.Group(); piv.position.set(0, y0 + 15, -2); g.add(piv);
  const beam = new THREE.Mesh(new THREE.ConeGeometry(3.5, 18, 20, 1, true), new THREE.MeshBasicMaterial({ color: 0x9fe3ff, transparent: true, opacity: .16, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
  beam.rotation.z = Math.PI / 2 + .35; beam.position.set(9, -3, 0); piv.add(beam);
  // padlock + backup disks around the base (security / backup)
  const lock = new THREE.Group(); lock.position.set(10, y0, 6); g.add(lock);
  mesh(box(3.2, 2.8, 1.4), mt(0xffc93c, { metalness: .7, roughness: .3 }), 0, 1.6, 0, lock);
  mesh(new THREE.TorusGeometry(1.1, .3, 8, 16, Math.PI), M.steel, 0, 3, 0, lock);
  for (let i = 0; i < 3; i++) mesh(new THREE.CylinderGeometry(1.5, 1.5, .5, 20), mt(0x3a6df0, { metalness: .5, roughness: .3 }), -10, y0 + .3 + i * .55, 6, g);
  const ping = new THREE.Mesh(new THREE.RingGeometry(1, 1.4, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x7fc4ff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); ping.position.y = y0 + .2; g.add(ping);
  const cp = hero.cape.geometry.attributes.position;
  ANIMS.push((t) => {
    piv.rotation.y = t * .9; hex.rotation.y = t * .05;
    hero.H.position.y = y0 + 17.2 + Math.sin(t * 1.6) * .25;
    for (let i = 0; i < cp.count; i++) { const x = hero.base[i * 3], y = hero.base[i * 3 + 1]; const d = -y / 6.4; cp.setZ(i, -d * 1.6 - Math.sin(t * 3.2 + x * .9 + d * 4) * .55 * d); cp.setX(i, x * (1 + d * .35)); }
    cp.needsUpdate = true;
    const k = (t * .35) % 1; ping.scale.setScalar(1 + k * 13); ping.material.opacity = .5 * (1 - k);
    dome.material.opacity = .06 + Math.sin(t * 1.3) * .02;
  });
  arSign(g, 'سند', { accent: '#5fb4ff', sub: 'المراقبة · الحماية · النسخ الاحتياطي', w: 17, x: 0, z: PLOT / 2 - 1.5 });
  return y0 + 37;
}

// ===== الموارد البشرية: people queueing at a giant fingerprint pad, office behind =====
function pawn(col) { const g = new THREE.Group(); const m = mt(col, { roughness: .5 }); mesh(new THREE.CapsuleGeometry(1.1, 1.8, 6, 14), m, 0, 2, 0, g); mesh(new THREE.SphereGeometry(.95, 16, 12), mt(0xe2b48c, { roughness: .7 }), 0, 4.4, 0, g); mesh(new THREE.SphereGeometry(1, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2.4), mt(0x1e1b18), 0, 4.55, -.05, g, false); return g; }
function peopleScene(g, p) {
  const y0 = stage(g, 20, 0x2c2a3a);
  if (!ROOF && !NO_SIGN) { const off = new THREE.Group(); off.position.set(0, y0 - .36, -10); g.add(off); block(off, 30, 9, 11, 'glass'); }
  // giant fingerprint pad
  const fp = canvasTex(256, 256, (c, W) => { c.fillStyle = '#0a1a14'; c.fillRect(0, 0, W, W); c.strokeStyle = '#3ddc97'; c.lineWidth = 7; for (let r = 18; r < 112; r += 15) { c.beginPath(); c.ellipse(W / 2, W / 2 + 10, r * .8, r, 0, Math.PI * 1.08, Math.PI * 1.92 + (r % 30 ? .5 : 0)); c.stroke(); c.beginPath(); c.ellipse(W / 2, W / 2 + 10, r * .8, r, 0, .2, Math.PI - .2); c.stroke(); } });
  fp.wrapS = fp.wrapT = THREE.ClampToEdgeWrapping;
  const padM = new THREE.MeshStandardMaterial({ map: fp, emissiveMap: fp, emissive: 0xffffff, emissiveIntensity: 1 });
  mesh(box(1.2, 6, 1.2), M.steel, 0, y0 + 3, 2, g);
  const pad = mesh(box(4.6, 4.6, .6), [M.dark, M.dark, M.dark, M.dark, padM, M.dark], 0, y0 + 8, 2, g); pad.rotation.x = -.25;
  // ID badge
  const badge = canvasTex(256, 360, (c, W, H) => { c.fillStyle = '#fff'; rr(c, 0, 0, W, H, 26); c.fill(); c.fillStyle = '#3a6df0'; c.fillRect(0, 0, W, 70); c.fillStyle = '#d6dbe4'; c.beginPath(); c.arc(W / 2, 150, 56, 0, 7); c.fill(); c.fillStyle = '#8a93a6'; c.beginPath(); c.arc(W / 2, 135, 24, 0, 7); c.fill(); c.beginPath(); c.ellipse(W / 2, 192, 40, 26, 0, Math.PI, 0); c.fill(); c.fillStyle = '#2b3446'; c.fillRect(48, 240, 160, 18); c.fillRect(70, 276, 116, 14); c.fillStyle = '#3ddc97'; c.fillRect(48, 316, 160, 16); });
  badge.wrapS = badge.wrapT = THREE.ClampToEdgeWrapping;
  const bd = mesh(new THREE.PlaneGeometry(4.6, 6.5), new THREE.MeshStandardMaterial({ map: badge, transparent: true, side: THREE.DoubleSide }), 10, y0 + 9, 0, g, false);
  // people walking a loop through the scanner
  const ppl = [0x3a6df0, 0xff7a59, 0x3ddc97, 0xffc93c, 0xb57bff, 0xf1ede6].map(c => { const o = pawn(c); g.add(o); return o; });
  ANIMS.push((t) => {
    ppl.forEach((o, i) => { const a = t * .35 + i / ppl.length * Math.PI * 2; o.position.set(Math.cos(a) * 9, y0 + Math.abs(Math.sin(t * 5 + i)) * .3, 4 + Math.sin(a) * 6); o.rotation.y = -a; });
    padM.emissiveIntensity = .6 + Math.max(0, Math.sin(t * 2.2)) * 1.6;
    bd.rotation.y = Math.sin(t * .8) * .5; bd.position.y = y0 + 9 + Math.sin(t * 1.3) * .4;
  });
  arSign(g, 'الموارد البشرية', { accent: '#b57bff', sub: 'البصمة · المستندات · الرواتب', w: 19 });
  return y0 + 14;
}

// ===== الأجهزة والأبواب: a door that swings open when the fingerprint scanner flashes =====
function devicesScene(g, p) {
  const y0 = stage(g, 18, 0x262c35);
  const wall = mt(0xcfc6b8, { map: stoneTex, roughness: .8 });
  mesh(box(9, 16, 2), wall, -8.5, y0 + 8, -2, g); mesh(box(9, 16, 2), wall, 8.5, y0 + 8, -2, g); mesh(box(26, 3, 2), wall, 0, y0 + 14.5, -2, g);
  const hinge = new THREE.Group(); hinge.position.set(-4, y0, -1.5); g.add(hinge);
  const door = mesh(box(8, 13, .6), mt(0x7a4a2a, { roughness: .6 }), 4, 6.5, 0, hinge);
  mesh(new THREE.SphereGeometry(.4, 10, 8), mt(0xffc93c, { metalness: .9, roughness: .2 }), 7, 6.5, .5, hinge, false);
  mesh(new THREE.PlaneGeometry(7.8, 12.8), new THREE.MeshBasicMaterial({ color: 0xffd9a0 }), 0, y0 + 6.5, -2.4, g, false); // warm light behind the door
  const scan = new THREE.Group(); scan.position.set(7, y0, 4); g.add(scan);
  mesh(box(.8, 6, .8), M.steel, 0, 3, 0, scan);
  mesh(box(2.6, 3.4, 1), M.dark, 0, 7.2, 0, scan);
  const led = mesh(new THREE.PlaneGeometry(1.8, 1.8), gl(0x3ddc97, 2), 0, 7.4, .52, scan, false);
  // CCTV camera on the wall
  const cam = new THREE.Group(); cam.position.set(-10, y0 + 13, 0); g.add(cam);
  mesh(box(1, .6, 2.6), M.white, 0, 0, 1.2, cam); mesh(new THREE.SphereGeometry(.3, 8, 6), M.redLight, 0, 0, 2.6, cam, false);
  ANIMS.push((t) => {
    const c = (t * .25) % 1; const open = c < .15 ? 0 : c < .3 ? ease((c - .15) / .15) : c < .7 ? 1 : c < .85 ? 1 - ease((c - .7) / .15) : 0;
    hinge.rotation.y = -open * 1.4;
    led.material = (c > .08 && c < .7) ? gl(0x3ddc97, 3) : gl(0xff5f7a, 1.5);
    cam.rotation.y = Math.sin(t * .7) * .8;
  });
  arSign(g, 'الأجهزة والأبواب', { accent: '#3ddc97', sub: 'أجهزة البصمة · الأقفال', w: 18 });
  return y0 + 17;
}

// ===== المخزون: shelves, a forklift shuttling boxes, a camera snapping the count =====
function crate(c) { const g = new THREE.Group(); mesh(box(2.2, 1.8, 2.2), mt(c, { roughness: .8 }), 0, .9, 0, g); mesh(box(2.25, .3, .3), mt(0x8a6b44), 0, 1.4, 1.02, g, false); return g; }
function stockScene(g, p) {
  const y0 = stage(g, 20, 0x2e2a24);
  const sm = mt(0x3a6df0, { metalness: .5, roughness: .4 }), shelfM = mt(0xff8a2a, { metalness: .4, roughness: .5 });
  for (const sx of [-9, 9]) {
    for (const x of [-6, 6]) for (const z of [-1.8, 1.8]) mesh(box(.4, 12, .4), sm, sx + x, y0 + 6, -8 + z, g);
    for (let l = 0; l < 3; l++) { mesh(box(12.6, .3, 4), shelfM, sx, y0 + 1 + l * 4, -8, g); for (let k = 0; k < 4; k++) if ((k + l + sx) % 5) { const c = crate([0xc89b62, 0xb58650, 0xd8b07a][(k + l) % 3]); c.position.set(sx - 4.5 + k * 3, y0 + 1.2 + l * 4, -8); g.add(c); } }
  }
  // forklift
  const F = new THREE.Group(); g.add(F);
  mesh(box(4, 2, 2.6), mt(0xffc400, { roughness: .4 }), 0, 1.6, 0, F); mesh(box(3, .3, 2.6), mt(0xffc400), -.3, 4.4, 0, F);
  for (const z of [-1.2, 1.2]) mesh(box(.2, 3, .2), M.dark, .4, 3, z, F);
  mesh(box(.3, 4.5, 2.2), M.dark, 2.2, 2.6, 0, F);
  for (const z of [-.6, .6]) mesh(box(2.4, .2, .4), M.steel, 3.4, .7, z, F);
  const load = crate(0xc89b62); load.position.set(3.4, .8, 0); F.add(load);
  for (const [a, b] of [[-1.2, 1.4], [-1.2, -1.4], [1.2, 1.4], [1.2, -1.4]]) mesh(new THREE.CylinderGeometry(.6, .6, .5, 12).rotateX(Math.PI / 2), M.dark, a, .6, b, F);
  // photo-count camera on a tripod with flash
  const cam = new THREE.Group(); cam.position.set(12, y0, 8); cam.rotation.y = -2.4; g.add(cam);
  for (let k = 0; k < 3; k++) { const l = new THREE.CylinderGeometry(.1, .1, 5, 5); l.rotateZ(.25); l.rotateY(k * 2.1); mesh(l, M.dark, 0, 2.4, 0, cam, false); }
  mesh(box(2.4, 1.6, 1.4), M.dark, 0, 5.4, 0, cam); mesh(new THREE.CylinderGeometry(.6, .6, 1, 16).rotateX(Math.PI / 2), M.steel, 0, 5.4, .9, cam);
  const flash = mesh(new THREE.SphereGeometry(.6, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0 }), .9, 6.4, .5, cam, false);
  ANIMS.push((t) => {
    const k = (Math.sin(t * .45) + 1) / 2; F.position.set(-8 + k * 14, y0, 4.5); F.rotation.y = Math.cos(t * .45) > 0 ? 0 : Math.PI;
    const f = (t * .5) % 1; flash.material.opacity = f < .06 ? 1 : 0; flash.scale.setScalar(f < .06 ? 3 : 1);
  });
  arSign(g, 'المخزون والموردين', { accent: '#ff8a2a', sub: 'المخزون · الموردين · الجرد بالصورة', w: 19 });
  return y0 + 14;
}

// ===== GPS وداش كام السيارات: vans parked under a bobbing GPS pin with radar rings =====
function fleetScene(g, p) {
  const y0 = stage(g, 20, 0x23272e);
  const lines = []; for (let i = -1; i <= 2; i++) lines.push(new THREE.PlaneGeometry(.3, 9).rotateX(-Math.PI / 2).translate(-12 + i * 8 + 4, y0 + .03, -2));
  mesh(mergeGeometries(lines), M.white, 0, 0, 0, g, false);
  for (let i = 0; i < 3; i++) { const v = new THREE.Group(); v.position.set(-8 + i * 8, y0 - .36, 2); v.rotation.y = -Math.PI / 2; g.add(v); van(v, 0, 0); }
  const pin = new THREE.Group(); g.add(pin);
  const pm = mt(0xff3d5e, { roughness: .3, emissive: 0x551020 });
  const pinG = new THREE.SphereGeometry(3, 24, 16); mesh(pinG, pm, 0, 4, 0, pin);
  const cone = new THREE.ConeGeometry(2.6, 5, 24); cone.rotateX(Math.PI); mesh(cone, pm, 0, 1.2, 0, pin);
  mesh(new THREE.SphereGeometry(1.2, 16, 12), M.white, 0, 4, 1.9, pin, false);
  const rings = [0, 1, 2].map(() => { const r = new THREE.Mesh(new THREE.RingGeometry(1, 1.3, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xff3d5e, transparent: true, depthWrite: false })); r.position.y = y0 + .15; g.add(r); return r; });
  // dashcam "eye" on the middle van
  const eye = mesh(new THREE.SphereGeometry(.45, 10, 8), gl(0x7fe7ff, 3), 1.9, y0 + 2.6, 2, g, false);
  ANIMS.push((t) => {
    pin.position.set(0, y0 + 10 + Math.sin(t * 2) * 1.2, 2); pin.rotation.y = t * .8;
    rings.forEach((r, i) => { const k = (t * .4 + i / 3) % 1; r.scale.setScalar(1 + k * 14); r.material.opacity = .6 * (1 - k); r.position.set(0, y0 + .15, 2); });
    eye.material.emissiveIntensity = 1 + (Math.sin(t * 6) > 0 ? 2 : 0);
  });
  arSign(g, 'GPS وداش كام السيارات', { accent: '#ff3d5e', sub: 'تتبع · كاميرات · مخالفات', w: 19 });
  return y0 + 17;
}

// ===== الشاشات: a TV wall with live menu screens and a sofa with popcorn =====
function tvScene(g, p) {
  const y0 = stage(g, 20, 0x1c1c26);
  mesh(box(26, 1, 2), M.dark, 0, y0 + .5, -6, g);
  for (const x of [-12, 12]) mesh(box(.8, 17, .8), M.steel, x, y0 + 8.5, -6.4, g);
  const labels = ['المنيو', 'السعرات', 'العروض', 'الوجبة', 'الأسعار', 'جديد'];
  const pal = ['#3ddc97', '#ffb84d', '#ff5f7a', '#7fa8ff', '#ffd84d', '#b57bff'];
  for (let i = 0; i < 6; i++) {
    const c = document.createElement('canvas'); c.width = 256; c.height = 144; const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    const x = -7.8 + (i % 3) * 7.8, y = y0 + 6 + (i < 3 ? 6 : 0);
    mesh(box(7.6, 4.6, .4), M.dark, x, y, -6.2, g);
    mesh(new THREE.PlaneGeometry(7.2, 4.2), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }), x, y, -5.98, g, false);
    SCREENS.push({ c, tex, i, col: pal[i], lbl: labels[i] });
  }
  bbLamps(g, 24, y0 + 16, -6.4, 4);
  // sofa + popcorn
  const so = new THREE.Group(); so.position.set(0, y0, 7); so.rotation.y = Math.PI; g.add(so);
  const sm = mt(0xc0392b, { roughness: .8 });
  mesh(box(10, 1.6, 3.6), sm, 0, 1.2, 0, so); mesh(box(10, 3, 1), sm, 0, 2.6, 1.5, so); for (const s of [-1, 1]) mesh(box(1, 2.4, 3.6), sm, s * 5, 1.6, 0, so);
  const pc = new THREE.Group(); pc.position.set(6.5, y0 + 1, 5); g.add(pc);
  mesh(new THREE.CylinderGeometry(1, .7, 2, 12, 1, true), mt(0xffffff, { side: THREE.DoubleSide }), 0, 1, 0, pc);
  for (let k = 0; k < 12; k++) mesh(new THREE.SphereGeometry(.35, 6, 4), mt(0xfff3c4, { roughness: 1 }), (rnd() - .5) * 1.4, 2 + rnd() * .5, (rnd() - .5) * 1.4, pc, false);
  arSign(g, 'الشاشات', { accent: '#ffb84d', sub: 'شاشات المنيو في الفروع', w: 16, x: -9, z: PLOT / 2 - 1.5 });
  return y0 + 17;
}

// ===== الحملات الإعلانية: a megaphone shouting rings at a billboard =====
function adsScene(g, p) {
  const y0 = stage(g, 20, 0x2d2236);
  const adT = canvasTex(1024, 512, (c, W, H) => { const gr = c.createLinearGradient(0, 0, W, H); gr.addColorStop(0, '#ff5f7a'); gr.addColorStop(1, '#ffb84d'); c.fillStyle = gr; c.fillRect(0, 0, W, H); c.fillStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.direction = 'rtl'; c.font = `900 170px ${AR_FONT}`; c.fillText('عرض اليوم!', W / 2, 200); c.font = `700 80px ${AR_FONT}`; c.fillText('لوكارب · صحي وطعم', W / 2, 380); });
  adT.wrapS = adT.wrapT = THREE.ClampToEdgeWrapping;
  for (const x of [-4, 4]) mesh(box(.7, 10, .7), M.steel, x + 4, y0 + 5, -7, g);
  mesh(new THREE.PlaneGeometry(18, 9), new THREE.MeshStandardMaterial({ map: adT, emissiveMap: adT, emissive: 0xffffff, emissiveIntensity: .7 }), 4, y0 + 14, -6.6, g, false);
  mesh(box(18.6, 9.6, .5), M.dark, 4, y0 + 14, -7, g);
  // megaphone
  const MG = new THREE.Group(); MG.position.set(-9, y0 + 7, 4); g.add(MG);
  mesh(new THREE.CylinderGeometry(.6, .6, 7, 10), M.steel, 0, -3.5, 0, MG);
  const horn = new THREE.Group(); MG.add(horn); horn.rotation.set(0, -.9, .35);
  const hornG = new THREE.CylinderGeometry(3.2, 1, 6, 24, 1, true); hornG.rotateZ(-Math.PI / 2); hornG.translate(3, 0, 0);
  mesh(hornG, mt(0xff8a2a, { roughness: .4, side: THREE.DoubleSide }), 0, 0, 0, horn);
  mesh(new THREE.CylinderGeometry(1.1, 1.1, 2, 16).rotateZ(Math.PI / 2), M.white, -1, 0, 0, horn);
  mesh(box(.8, 2.2, .8), M.dark, -.6, -1.6, 0, horn);
  const rings = [0, 1, 2].map(() => { const r = new THREE.Mesh(new THREE.TorusGeometry(3.4, .18, 6, 40), new THREE.MeshBasicMaterial({ color: 0xffd84d, transparent: true, depthWrite: false })); r.rotation.y = Math.PI / 2; horn.add(r); return r; });
  ANIMS.push((t) => {
    horn.rotation.z = .35 + Math.sin(t * 6) * .03;
    rings.forEach((r, i) => { const k = (t * .6 + i / 3) % 1; r.position.x = 6 + k * 12; r.scale.setScalar(1 + k * 1.4); r.material.opacity = .9 * (1 - k); });
  });
  arSign(g, 'الحملات الإعلانية', { accent: '#ff5f7a', sub: 'إعلانات ميتا وإنستجرام', w: 18 });
  return y0 + 19;
}

// ===== الريفيو وجوجل بيزنس: five gold stars doing a stadium wave =====
function starShape(R = 2, r = .9) { const s = new THREE.Shape(); for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2 + Math.PI / 2, rad = i % 2 ? r : R; const x = Math.cos(a) * rad, y = Math.sin(a) * rad; i ? s.lineTo(x, y) : s.moveTo(x, y); } s.closePath(); return s; }
function starsScene(g, p) {
  const y0 = stage(g, 20, 0x2b2a1c);
  // billboard: white Google-style board on two legs, stars pop out of it
  const bT = canvasTex(1024, 384, (c, W, H) => { c.fillStyle = '#ffffff'; c.fillRect(0, 0, W, H); c.textBaseline = 'middle'; c.font = '700 92px system-ui,sans-serif'; let x = 40; [['G', '#4285F4'], ['o', '#EA4335'], ['o', '#FBBC05'], ['g', '#4285F4'], ['l', '#34A853'], ['e', '#EA4335']].forEach(([ch, col]) => { c.fillStyle = col; c.fillText(ch, x, 70); x += c.measureText(ch).width; }); c.fillStyle = '#5f6368'; c.font = `700 64px ${AR_FONT}`; c.direction = 'rtl'; c.textAlign = 'right'; c.fillText('تقييمات الفروع', W - 40, 72); c.fillStyle = '#e8eaed'; c.fillRect(30, 130, W - 60, 6); c.direction = 'ltr'; c.textAlign = 'center'; c.fillStyle = '#202124'; c.font = '800 70px system-ui,sans-serif'; c.fillText('4.9', W / 2, 330); });
  bT.wrapS = bT.wrapT = THREE.ClampToEdgeWrapping;
  const bw = 32, bh = 12, by = y0 + 10;
  for (const x of [-9, 9]) mesh(box(.8, by - y0, .8), M.steel, x, y0 + (by - y0) / 2 - bh / 2 + .5, -1.6, g);
  mesh(box(bw + .8, bh + .8, .7), M.dark, 0, by, -1.6, g);
  mesh(new THREE.PlaneGeometry(bw, bh), new THREE.MeshStandardMaterial({ map: bT, emissiveMap: bT, emissive: 0xffffff, emissiveIntensity: .55, roughness: .6 }), 0, by, -1.2, g, false);
  bbLamps(g, bw, by + bh / 2 + .9, -1.6, 4);
  const sg = new THREE.ExtrudeGeometry(starShape(2.6, 1.15), { depth: .8, bevelEnabled: true, bevelThickness: .25, bevelSize: .2, bevelSegments: 2 }); sg.center();
  const sm = mt(0xffc93c, { metalness: .75, roughness: .25, emissive: 0x4a3000 });
  const stars = []; for (let i = 0; i < 5; i++) { const s = mesh(sg, sm, -12 + i * 6, by - .3, 0, g); stars.push(s); }
  const bub = sprite(bubbleTex('شكرًا على تقييمك!', { border: '#ffc93c' }), 12, 6); bub.position.set(0, by + 11, 0); g.add(bub);
  ANIMS.push((t) => {
    stars.forEach((s, i) => { const k = Math.max(0, Math.sin(t * 2.4 - i * .6)); s.position.z = .2 + k * 1.6; s.position.y = by - .3 + k * .8; s.rotation.y = Math.sin(t * 1.2 + i) * .35; s.scale.setScalar(1 + k * .18); });
    bub.position.y = by + 11 + Math.sin(t * 1.5) * .5;
  });
  arSign(g, 'الريفيو وجوجل بيزنس', { accent: '#ffc93c', sub: 'تقييمات الفروع والرد عليها', w: 19 });
  return by + 15;
}

// ===== الـQR: a giant QR code being scanned by a phone laser =====
function qrScene(g, p) {
  const y0 = stage(g, 18, 0x20242c);
  const qT = canvasTex(330, 330, (c, W) => { c.fillStyle = '#fff'; c.fillRect(0, 0, W, W); const n = 25, s = (W - 40) / n; let seed = 11; const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647; c.fillStyle = '#111'; for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const f = (x < 8 && y < 8) || (x > n - 9 && y < 8) || (x < 8 && y > n - 9); if (!f && r() < .48) c.fillRect(20 + x * s, 20 + y * s, s + .5, s + .5); } const finder = (x, y) => { c.fillStyle = '#111'; c.fillRect(20 + x * s, 20 + y * s, 7 * s, 7 * s); c.fillStyle = '#fff'; c.fillRect(20 + (x + 1) * s, 20 + (y + 1) * s, 5 * s, 5 * s); c.fillStyle = '#111'; c.fillRect(20 + (x + 2) * s, 20 + (y + 2) * s, 3 * s, 3 * s); }; finder(0, 0); finder(n - 7, 0); finder(0, n - 7); c.fillStyle = '#2f8a46'; c.fillRect(W / 2 - 22, W / 2 - 22, 44, 44); });
  qT.wrapS = qT.wrapT = THREE.ClampToEdgeWrapping; qT.magFilter = THREE.NearestFilter;
  const Q = new THREE.Group(); Q.position.set(-3, y0, -4); Q.rotation.y = .25; g.add(Q);
  mesh(box(13, 13, .8), M.dark, 0, 8, 0, Q); mesh(new THREE.PlaneGeometry(12, 12), new THREE.MeshStandardMaterial({ map: qT, emissiveMap: qT, emissive: 0xffffff, emissiveIntensity: .5 }), 0, 8, .41, Q, false);
  mesh(box(1, 2, 1), M.steel, 0, 1, 0, Q); bbLamps(Q, 13, 15.2, 0, 3);
  const laser = mesh(new THREE.PlaneGeometry(12.4, .25), new THREE.MeshBasicMaterial({ color: 0xff2b2b, transparent: true, opacity: .9, blending: THREE.AdditiveBlending, depthWrite: false }), 0, 8, .5, Q, false);
  // phone on a stand
  const ph = new THREE.Group(); ph.position.set(9, y0 + 6, 6); ph.rotation.set(0, -2.2, 0); g.add(ph);
  mesh(box(3.2, 6.2, .4), M.dark, 0, 0, 0, ph); mesh(new THREE.PlaneGeometry(2.8, 5.6), gl(0x3a6df0, .8), 0, 0, -.21, ph, false); ph.children[1].rotation.y = Math.PI;
  mesh(new THREE.CylinderGeometry(.2, .2, 6, 6), M.steel, 9, y0 + 3, 6, g);
  const beam = new THREE.Mesh(new THREE.ConeGeometry(6.5, 13, 4, 1, true), new THREE.MeshBasicMaterial({ color: 0xff4040, transparent: true, opacity: .06, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
  ANIMS.push((t) => { laser.position.y = 8 + Math.sin(t * 2.2) * 5.6; });
  arSign(g, 'الـQR', { accent: '#3ddc97', sub: 'أكواد الفروع والطاولات', w: 15 });
  return y0 + 16;
}

// ===== صفحة الروابط: a giant phone showing the links page, a chain link spinning =====
function linksScene(g, p) {
  const y0 = stage(g, 18, 0x2a2233);
  const scr = canvasTex(360, 720, (c, W, H) => { const gr = c.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, '#1d3b2a'); gr.addColorStop(1, '#0d1610'); c.fillStyle = gr; c.fillRect(0, 0, W, H); c.fillStyle = '#2fae5b'; c.beginPath(); c.arc(W / 2, 120, 60, 0, 7); c.fill(); c.fillStyle = '#fff'; c.font = '800 34px system-ui'; c.textAlign = 'center'; c.fillText('LoCarb', W / 2, 132); ['طلبات', 'المنيو', 'الفروع', 'واتساب', 'تقييم'].forEach((s, i) => { c.fillStyle = 'rgba(255,255,255,.14)'; rr(c, 34, 220 + i * 92, W - 68, 66, 33); c.fill(); c.fillStyle = '#fff'; c.direction = 'rtl'; c.font = `700 32px ${AR_FONT}`; c.fillText(s, W / 2, 264 + i * 92); }); });
  scr.wrapS = scr.wrapT = THREE.ClampToEdgeWrapping;
  const P = new THREE.Group(); P.position.set(-3, y0, -3); P.rotation.y = .3; g.add(P);
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(4.4, 8.6, 6, 16).scale(1, 1, .14), mt(0x15171c, { metalness: .5, roughness: .3 })); body.position.y = 9; body.castShadow = true; P.add(body);
  mesh(new THREE.PlaneGeometry(7.6, 15.2), new THREE.MeshStandardMaterial({ map: scr, emissiveMap: scr, emissive: 0xffffff, emissiveIntensity: .8 }), 0, 9, .66, P, false);
  // chain link
  const ch = new THREE.Group(); ch.position.set(9, y0 + 9, 4); g.add(ch);
  const lm = mt(0xc8cdd4, { metalness: .9, roughness: .2 });
  const t1 = new THREE.Mesh(new THREE.TorusGeometry(2, .5, 10, 28), lm); t1.scale.y = 1.6; t1.position.y = 1.7; const t2 = t1.clone(); t2.position.y = -1.7; t2.rotation.y = Math.PI / 2; ch.add(t1, t2);
  ANIMS.push((t) => { ch.rotation.y = t * .9; ch.rotation.z = Math.sin(t) * .25; ch.position.y = y0 + 9 + Math.sin(t * 1.5) * .6; P.rotation.y = .3 + Math.sin(t * .5) * .12; });
  arSign(g, 'صفحة الروابط', { accent: '#2fae5b', sub: 'روابط الإنستجرام', w: 16 });
  return y0 + 20;
}

// ===== الموقع الرئيسي: a browser window with a spinning globe on top =====
function webScene(g, p) {
  const y0 = stage(g, 19, 0x1c2538);
  const brT = canvasTex(640, 420, (c, W, H) => { c.fillStyle = '#f4f6fa'; c.fillRect(0, 0, W, H); c.fillStyle = '#dfe3ea'; c.fillRect(0, 0, W, 56); ['#ff5f57', '#febc2e', '#28c840'].forEach((k, i) => { c.fillStyle = k; c.beginPath(); c.arc(30 + i * 30, 28, 10, 0, 7); c.fill(); }); c.fillStyle = '#fff'; rr(c, 130, 12, W - 160, 32, 16); c.fill(); c.fillStyle = '#556'; c.font = '600 22px system-ui'; c.fillText('locarbkw.com', 150, 36); const gr = c.createLinearGradient(0, 56, W, H); gr.addColorStop(0, '#2fae5b'); gr.addColorStop(1, '#1d6b3a'); c.fillStyle = gr; c.fillRect(0, 56, W, 190); c.fillStyle = '#fff'; c.font = '900 64px system-ui'; c.textAlign = 'center'; c.fillText('LoCarb', W / 2, 170); for (let i = 0; i < 3; i++) { c.fillStyle = '#e4e8ef'; rr(c, 30 + i * 200, 270, 180, 120, 14); c.fill(); c.fillStyle = ['#ffb84d', '#3ddc97', '#7fa8ff'][i]; c.beginPath(); c.arc(120 + i * 200, 320, 30, 0, 7); c.fill(); } });
  brT.wrapS = brT.wrapT = THREE.ClampToEdgeWrapping;
  mesh(box(20, 13.4, .8), M.dark, 0, y0 + 8, -4, g);
  mesh(new THREE.PlaneGeometry(19.2, 12.6), new THREE.MeshStandardMaterial({ map: brT, emissiveMap: brT, emissive: 0xffffff, emissiveIntensity: .6 }), 0, y0 + 8, -3.58, g, false);
  for (const x of [-6, 6]) mesh(box(.6, 2, .6), M.steel, x, y0 + 1, -4, g);
  const globe = new THREE.Group(); globe.position.set(0, y0 + 20, -4); g.add(globe);
  mesh(new THREE.SphereGeometry(4, 32, 20), mt(0x2f7fd6, { roughness: .35, metalness: .1, emissive: 0x0a2040 }), 0, 0, 0, globe);
  const wire = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.SphereGeometry(4.08, 12, 8)), new THREE.LineBasicMaterial({ color: 0x9fe3ff, transparent: true, opacity: .55 })); globe.add(wire);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(5.6, .14, 6, 48), gl(0x9fe3ff, 2)); ring.rotation.x = 1.2; globe.add(ring);
  ANIMS.push((t) => { globe.rotation.y = t * .5; ring.rotation.z = t * .7; globe.position.y = y0 + 20 + Math.sin(t * 1.2) * .5; });
  arSign(g, 'الموقع الرئيسي', { accent: '#7fa8ff', sub: 'locarbkw.com · المقدمة', w: 17 });
  return y0 + 25;
}


// ---------- extra mini scenes used only for the portal home icons (same style) ----------
function permScene(g) {
  const y0 = stage(g, 16, 0x2c3224);
  const gold = mt(0xffc93c, { metalness: .8, roughness: .25 }), dk = mt(0x15171c, { roughness: .5 });
  const L = new THREE.Group(); L.position.set(-2, y0, 0); g.add(L);
  mesh(new THREE.CapsuleGeometry(4.6, 3, 8, 24).scale(1, 1, .45), gold, 0, 7, 0, L);
  mesh(new THREE.TorusGeometry(3.2, .75, 12, 32, Math.PI), mt(0xc9ced6, { metalness: .9, roughness: .2 }), 0, 11, 0, L);
  for (const x of [-3.2, 3.2]) mesh(new THREE.CylinderGeometry(.75, .75, 1.6, 12), mt(0xc9ced6, { metalness: .9, roughness: .2 }), x, 10.4, 0, L);
  mesh(new THREE.CircleGeometry(.9, 20), dk, 0, 7.6, 2.12, L, false);
  const kh = new THREE.Shape(); kh.moveTo(-.5, 0); kh.lineTo(.5, 0); kh.lineTo(.25, 2); kh.lineTo(-.25, 2); kh.closePath();
  mesh(new THREE.ShapeGeometry(kh), dk, 0, 5.2, 2.12, L, false);
  const K = new THREE.Group(); K.position.set(6.5, y0 + 8.5, 4); K.rotation.set(0, -.5, .5); g.add(K);
  const km = mt(0xff7700, { metalness: .6, roughness: .3, emissive: 0x401c00 });
  mesh(new THREE.TorusGeometry(1.8, .6, 12, 28), km, 3.6, 0, 0, K);
  mesh(new THREE.CylinderGeometry(.45, .45, 6, 12).rotateZ(Math.PI / 2), km, -.6, 0, 0, K);
  for (const [x, h] of [[-2.8, 1.4], [-1.6, 1], [-.6, 1.6]]) mesh(box(.6, h, .5), km, x, -h / 2, 0, K);
  for (let i = 0; i < 5; i++) { const sp = mesh(new THREE.OctahedronGeometry(.45), gl(0xfff1b0, 2.5), Math.cos(i * 1.3) * 9, y0 + 3 + i * 2.6, Math.sin(i * 1.3) * 3 + 3, g, false); }
  return y0 + 14;
}
function chefScene(g) {
  const y0 = stage(g, 17, 0x3a2f24);
  mesh(box(14, 5, 8), mt(0xd9dde2, { metalness: .6, roughness: .3 }), 2, y0 + 2.5, -1, g);
  mesh(new THREE.CylinderGeometry(3.4, 3, 4, 24, 1, true), mt(0x9aa3ad, { metalness: .85, roughness: .25, side: THREE.DoubleSide }), 3, y0 + 7, -1, g);
  mesh(new THREE.CircleGeometry(3.3, 24).rotateX(-Math.PI / 2), mt(0xff9a3c, { roughness: .6, emissive: 0x331400 }), 3, y0 + 8.3, -1, g, false);
  for (let i = 0; i < 4; i++) mesh(new THREE.SphereGeometry(1.1 + i * .3, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: .35 - i * .06, depthWrite: false }), 3 + Math.sin(i) * 1.2, y0 + 10.5 + i * 2.2, -1, g, false);
  const C = pawn(0xf7f5f0); C.scale.setScalar(2.4); C.position.set(-6.5, y0, 2); C.rotation.y = .9; g.add(C);
  const hat = new THREE.Group(); hat.position.set(-6.5, y0 + 12.2, 2); g.add(hat);
  mesh(new THREE.CylinderGeometry(1.9, 1.9, 2.4, 20), M.white, 0, 0, 0, hat);
  for (let i = 0; i < 5; i++) mesh(new THREE.SphereGeometry(1.1, 12, 8), M.white, Math.cos(i * 1.26) * 1.2, 1.8, Math.sin(i * 1.26) * 1.2, hat);
  const sp = mesh(new THREE.CylinderGeometry(.18, .18, 7, 8), mt(0x8a6b44), -2, y0 + 8.5, 0, g); sp.rotation.z = -.7;
  const card = sprite(bubbleTex('طريقة الطبخ', { bg: '#ffffff', border: '#ff9a3c', tail: false, h: 180 }), 8, 2.8); card.position.set(2, y0 + 16, 0); g.add(card);
  return y0 + 17;
}
function tasteScene(g) {
  const y0 = stage(g, 17, 0x3a2430);
  const plate = (x, food) => { const P = new THREE.Group(); P.position.set(x, y0, 0); g.add(P); mesh(new THREE.CylinderGeometry(4.6, 3.6, .8, 28), M.white, 0, 1.6, 0, P); mesh(new THREE.CylinderGeometry(1.5, 1.8, 1.2, 16), M.steel, 0, .6, 0, P); food(P); return P; };
  plate(-6, P => { mesh(new THREE.SphereGeometry(1.8, 14, 10).scale(1.2, .55, .9), mt(0xa8642e, { roughness: .7 }), .8, 2.6, 0, P); mesh(new THREE.SphereGeometry(1.5, 12, 8).scale(1, .45, 1), mt(0xf0dc9c, { roughness: .9 }), -1.5, 2.4, .6, P); });
  plate(6, P => { mesh(new THREE.SphereGeometry(1.8, 14, 10).scale(1.2, .55, .9), mt(0x7a3b1c, { roughness: .7 }), -.6, 2.6, 0, P); for (let k = 0; k < 5; k++) mesh(new THREE.SphereGeometry(.5, 8, 6), mt(0x3f8f3a, { roughness: .9 }), 1 + k * .4, 2.6, -1 + k * .4, P, false); });
  const cl = mesh(new THREE.SphereGeometry(4.2, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), mt(0xd9dde2, { metalness: .9, roughness: .15 }), 6, y0 + 7.5, -1.5, g); cl.rotation.x = -.7;
  const tA = sprite(bubbleTex('أ', { border: '#3ddc97', tail: true, w: 256, h: 256 }), 4.4, 4.4); tA.position.set(-6, y0 + 9.5, 0); g.add(tA);
  const tB = sprite(bubbleTex('ب', { border: '#ffb84d', tail: true, w: 256, h: 256 }), 4.4, 4.4); tB.position.set(6, y0 + 12.5, 0); g.add(tB);
  const sp = new THREE.Group(); sp.position.set(0, y0 + 6, 3); sp.rotation.set(.3, 0, .5); g.add(sp);
  mesh(new THREE.CylinderGeometry(.22, .22, 7, 8), M.steel, 0, 0, 0, sp); mesh(new THREE.SphereGeometry(1, 14, 10).scale(1, 1.3, .35), M.steel, 0, 4.2, 0, sp);
  return y0 + 14;
}
function photoScene(g) {
  const y0 = stage(g, 17, 0x2e2a24);
  const sm = mt(0x3a6df0, { metalness: .5, roughness: .4 }), shelfM = mt(0xff8a2a, { metalness: .4, roughness: .5 });
  for (const x of [-7, 7]) mesh(box(.4, 12, .4), sm, x - 3, y0 + 6, -5, g);
  for (let l = 0; l < 3; l++) { mesh(box(15, .3, 4), shelfM, -3, y0 + 1 + l * 4, -5, g); for (let k = 0; k < 4; k++) { const c = crate([0xc89b62, 0xb58650, 0xd8b07a][(k + l) % 3]); c.position.set(-8.5 + k * 3.6, y0 + 1.2 + l * 4, -5); g.add(c); } }
  const cam = new THREE.Group(); cam.position.set(7, y0 + 7, 5); cam.rotation.y = -2.5; g.add(cam);
  mesh(box(6, 4, 3), M.dark, 0, 0, 0, cam); mesh(new THREE.CylinderGeometry(1.7, 1.7, 2.4, 24).rotateX(Math.PI / 2), M.steel, 0, 0, 2.4, cam); mesh(new THREE.CircleGeometry(1.4, 24), mt(0x223a60, { metalness: .9, roughness: .1 }), 0, 0, 3.62, cam, false);
  mesh(box(1.6, .8, 1), M.dark, -1.6, 2.4, 0, cam); mesh(box(1.4, .9, .4), gl(0xffffff, 3), 1.8, 2.2, .9, cam, false);
  for (const a of [0, 2.1, 4.2]) { const l = new THREE.CylinderGeometry(.15, .15, 7.5, 6); l.rotateZ(.25); l.rotateY(a); mesh(l, M.dark, 7, y0 + 3.4, 5, g, false); }
  const fl = mesh(new THREE.SphereGeometry(1.3, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: .85 }), 5.4, y0 + 9.8, 4.4, g, false);
  for (let i = 0; i < 8; i++) { const r = mesh(box(.15, 2.4, .15), gl(0xfff5c0, 3), 5.4, y0 + 9.8, 4.4, g, false); r.rotation.z = i / 8 * Math.PI * 2; r.translateY(2.6); }
  return y0 + 14;
}
function vprodScene(g) {
  const y0 = stage(g, 17, 0x1f3a2c);
  mesh(box(22, 1, 7), mt(0xe9e4da, { roughness: .6 }), 0, y0 + 4.5, -2, g); mesh(box(22, 1, 7), mt(0xe9e4da, { roughness: .6 }), 0, y0 + 9.5, -3, g);
  for (const x of [-10.5, 10.5]) mesh(box(.8, 10.5, 7), mt(0x2fae5b, { roughness: .5 }), x, y0 + 5.2, -2.5, g);
  for (let r = 0; r < 2; r++) for (let k = 0; k < 5; k++) { const mp = mealPack(); mp.scale.setScalar(1.15); mp.position.set(-8 + k * 4, y0 + 5.4 + r * 5, -1.5 - r); mp.rotation.x = -.25; g.add(mp); }
  const tag = sprite(bubbleTex('1.250 د.ك', { bg: '#ffd84d', tail: false, h: 180 }), 7.5, 2.6); tag.position.set(5, y0 + 15, 0); g.add(tag);
  return y0 + 16;
}
function vsalesScene(g) {
  const y0 = stage(g, 17, 0x1f3a2c);
  const hs = [4, 7, 10, 14];
  hs.forEach((h, i) => { mesh(box(3.2, h, 3.2), mt([0x3ddc97, 0x2fae5b, 0x3ddc97, 0x2fae5b][i], { roughness: .35, emissive: 0x0a2a14 }), -7 + i * 4.4, y0 + h / 2, -2, g); });
  const ar = new THREE.Group(); ar.position.set(0, y0 + 13, 1); ar.rotation.z = -.75; g.add(ar);
  const am = mt(0xff7700, { roughness: .35, emissive: 0x401c00 });
  mesh(new THREE.CylinderGeometry(.6, .6, 16, 12), am, 0, -2, 0, ar); mesh(new THREE.ConeGeometry(1.8, 3.6, 16), am, 0, 7.6, 0, ar);
  const coinM = mt(0xf3c33c, { metalness: .9, roughness: .25, emissive: 0x3a2800 });
  for (let k = 0; k < 3; k++) for (let h = 0; h < 4 + k * 2; h++) mesh(new THREE.CylinderGeometry(1.4, 1.4, .4, 20), coinM, 7 + k * 1.2, y0 + .3 + h * .42, 6 - k * 2.6, g, false);
  return y0 + 18;
}
function boardScene(g) {
  const y0 = stage(g, 17, 0x23272e);
  const B = [[-6, -5, 7, 16, 'glass'], [3, -6, 8, 22, 'glass'], [-7, 4, 7, 10, 'stone'], [4, 4, 8, 13, 'concrete']];
  const ac = [0x3ddc97, 0xff7700, 0x7fa8ff, 0xffc93c];
  B.forEach(([x, z, w, h, type], i) => { mesh(box2(w, h, w, 6 * COL_W * .45, 8 * FLOOR_H * .45), [bmat(type), M.roof], x, y0 + h / 2, z, g); mesh(box(w + .4, .6, w + .4), mt(ac[i], { emissive: ac[i], emissiveIntensity: 1.2 }), x, y0 + h + .3, z, g, false); });
  const cr = new THREE.Group(); cr.position.set(9, y0, -1); g.add(cr); mesh(box(.8, 24, .8), M.crane, 0, 12, 0, cr); mesh(box(14, .7, .7), M.crane, -4, 24, 0, cr); mesh(box(.1, 6, .1), M.dark, -9, 21, 0, cr, false); mesh(box(1.6, 1.2, 1.6), M.plank, -9, 17.6, 0, cr);
  const st = mesh(new THREE.ExtrudeGeometry(starShape(2, .9), { depth: .5, bevelEnabled: false }).center(), gl(0xd97757, 1.6), 3, y0 + 26, -6, g, false);
  return y0 + 28;
}
const ICON_SCN = { perm: permScene, chef: chefScene, taste: tasteScene, photo: photoScene, vprod: vprodScene, vsales: vsalesScene, board: boardScene };
// render one scene alone into a transparent square PNG (dataURL) for the portal home icons
function renderIcon(name, o = {}) {
  const SCN = { vacuum: vacuumScene, costing: costingScene, bots: botsScene, hero: sanadScene, people: peopleScene, devices: devicesScene, stock: stockScene, fleet: fleetScene, tvwall: tvScene, ads: adsScene, stars: starsScene, qr: qrScene, links: linksScene, web: webScene };
  const fn = SCN[name] || ICON_SCN[name]; if (!fn) throw new Error('no scene ' + name);
  const g = new THREE.Group(); scene.add(g); NO_SIGN = true; const a0 = ANIMS.length, S0 = SCREENS.length;
  try { fn(g, { status: 'live', progress: 100 }); } finally { NO_SIGN = false; }
  const an = ANIMS.splice(a0); an.forEach(f => f(o.t ?? 2, .016)); SCREENS.slice(S0).forEach(sc => drawScreen(sc, 3));
  const hidden = []; scene.children.forEach(c => { if (c !== g && !c.isLight && c.visible) { hidden.push(c); c.visible = false; } });
  const bg = scene.background, fog = scene.fog; scene.background = null; scene.fog = null;
  g.updateMatrixWorld(true); const bb = new THREE.Box3().setFromObject(g); const sph = bb.getBoundingSphere(new THREE.Sphere());
  if (o.cy != null) sph.center.y = o.cy;
  const S = o.size || 512, cam = new THREE.PerspectiveCamera(o.fov || 28, 1, 1, 3000);
  const dir = new THREE.Vector3(...(o.dir || [-.45, .5, 1])).normalize();
  cam.position.copy(sph.center).addScaledVector(dir, sph.radius / Math.sin(THREE.MathUtils.degToRad(cam.fov / 2)) * (o.k || 1));
  cam.lookAt(sph.center);
  const sz = renderer.getSize(new THREE.Vector2()), pr = renderer.getPixelRatio(), cc = renderer.getClearColor(new THREE.Color()), ca = renderer.getClearAlpha();
  const ex = renderer.toneMappingExposure, hi = hemi.intensity; renderer.toneMappingExposure = o.exp || 1.2; hemi.intensity = o.hemi || 1.6;
  renderer.setPixelRatio(1); renderer.setSize(S, S, false); renderer.shadowMap.needsUpdate = true;
  // two renders (black + white background) → exact alpha matte, since the board canvas is opaque
  const shots = [0x000000, 0xffffff].map(col => { renderer.setClearColor(col, 1); renderer.render(scene, cam); const c = document.createElement('canvas'); c.width = c.height = S; c.getContext('2d').drawImage(renderer.domElement, 0, 0); return c.getContext('2d').getImageData(0, 0, S, S); });
  const out = document.createElement('canvas'); out.width = out.height = S; const ctx = out.getContext('2d'); const im = ctx.createImageData(S, S);
  const B = shots[0].data, W = shots[1].data, D = im.data;
  for (let i = 0; i < D.length; i += 4) { const a = 255 - Math.max(W[i] - B[i], W[i + 1] - B[i + 1], W[i + 2] - B[i + 2]); D[i + 3] = Math.max(0, Math.min(255, a)); if (a > 0) { const k = 255 / a; D[i] = Math.min(255, B[i] * k); D[i + 1] = Math.min(255, B[i + 1] * k); D[i + 2] = Math.min(255, B[i + 2] * k); } }
  ctx.putImageData(im, 0, 0); const url = out.toDataURL('image/png');
  renderer.toneMappingExposure = ex; hemi.intensity = hi;
  renderer.setPixelRatio(pr); renderer.setSize(sz.x, sz.y, false); renderer.setClearColor(cc, ca);
  SCREENS.splice(S0);
  scene.background = bg; scene.fog = fog; hidden.forEach(c => c.visible = true); scene.remove(g);
  return url;
}

// ---------- data → buildings ----------
const ALL = []; // {p, group, pos, top, label}
let ALERTS = DATA.alerts_snapshot, LIVE = false;
const LOCARB_CELLS = [[1, 4], [2, 4], [0, 4], [3, 4], [0, 3], [3, 3], [1, 2], [2, 2], [0, 2], [3, 2], [1, 1], [2, 1], [0, 1], [3, 1], [1, 0], [2, 0], [0, 0], [3, 0]]; // nearest the camera first
const KAC_CELLS = [[5, 1], [5, 2]];
const OTHER_CELLS = [[0, 5], [1, 5], [2, 5]];
const PLAZA = { cells: [[1, 3], [2, 3]] };
const HEIGHT = { shop: 0, office: 9, castle: 0, radio: 0, screens: 0, kitchen: 0, scaffold: 10, warehouse: 0, theater: 6, billboard: 6, gate: 0, garage: 3, lighthouse: 0, cloud: 0, tower: 0, printer: 0, gym: 4, lab: 6, salon: 2 };
function build(p, cell) {
  const pos = cellPos(cell[0], cell[1]); sidewalk(pos);
  const g = new THREE.Group(); g.position.copy(pos); city.add(g);
  let top = 20; const prog = p.progress ?? (p.status === 'live' ? 100 : 30);
  const k = p.kind;
  const SCN = { vacuum: vacuumScene, costing: costingScene, bots: botsScene, hero: sanadScene, people: peopleScene, devices: devicesScene, stock: stockScene, fleet: fleetScene, tvwall: tvScene, ads: adsScene, stars: starsScene, qr: qrScene, links: linksScene, web: webScene };
  if (SCN[k]) {
    const C = BCFG[k]; let sg = g, base = 0, sc = 1;
    if (C) { const r = bldg(g, C); sg = new THREE.Group(); sg.position.set(C.x || 0, r.y, r.z + (C.dz || 0)); sg.scale.setScalar(C.s); g.add(sg); base = r.y; sc = C.s; ROOF = { ground: g }; }
    try { top = base + SCN[k](sg, p) * sc; } finally { ROOF = null; }
    addCrane(g, p, top); const _s = new THREE.Sphere(); g.traverse(o => { if (o.isMesh && o.castShadow) { if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere(); const sc = o.getWorldScale(new THREE.Vector3()).x; if (o.geometry.boundingSphere.radius * sc < 1.6) o.castShadow = false; } }); }
  else if (k === 'shop') top = shopVacuum(g);
  else if (k === 'office') top = office(g, 18, 16, 34);
  else if (k === 'castle') top = castle(g, prog);
  else if (k === 'radio') top = comms(g, prog);
  else if (k === 'screens') top = ledScreens(g, prog);
  else if (k === 'kitchen') top = kitchen(g, prog);
  else if (k === 'warehouse') top = warehouse(g, prog);
  else if (k === 'tower') top = controlTower(g, prog);
  else if (k === 'printer') top = printer(g, prog);
  else if (p.status === 'idea' || prog <= 20) { const round = k === 'lighthouse' || k === 'cloud'; const hh = { scaffold: 40, lighthouse: 34, cloud: 18, gym: 16, salon: 10 }[k] || 22; idea(g, round ? 14 : 28, round ? 14 : 22, hh, round); top = hh + 2; if (k === 'lighthouse') { const beam = new THREE.Mesh(new THREE.ConeGeometry(4, 40, 16, 1, true), new THREE.MeshBasicMaterial({ color: 0xbfe2ff, transparent: true, opacity: .07, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide })); beam.rotation.z = Math.PI / 2; beam.position.set(20, 0, 0); const piv = new THREE.Group(); piv.position.y = hh; piv.add(beam); g.add(piv); BEAMS.push(piv); } }
  else {
    const floors = { theater: 6, billboard: 6, gate: 4, garage: 3, lab: 6, gym: 4 }[k] || 6;
    const type = { theater: 'stone', billboard: 'glass', gate: 'stone', garage: 'concrete', lab: 'glass' }[k] || 'concrete';
    top = construction(g, k === 'garage' ? 32 : 24, k === 'garage' ? 22 : 18, floors, prog, type, 3.6, rnd() < .5 ? 1 : -1);
    if (k === 'billboard') { const bt = signTex('Google  ★★★★★', '#ffffff', '#1a73e8', 1024, 256); const bb = mesh(box(16, 4, 0.3), new THREE.MeshStandardMaterial({ map: bt, emissiveMap: bt, emissive: 0xffffff, emissiveIntensity: .8 }), 0, top + 5, 0, g); mesh(box(.4, 4, .4), M.steel, -5, top + 2, 0, g); mesh(box(.4, 4, .4), M.steel, 5, top + 2, 0, g); top += 8; }
    if (k === 'theater') { for (let i = 0; i < 14; i++) { const b = mesh(new THREE.SphereGeometry(.22, 6, 4), M.lamp, -10 + i * 1.55, 5, 9.6, g, false); BLINKS.push(b); } }
    if (k === 'garage') { van(g, 18, 8); van(g, 18, -2); }
  }
  if (!SCN[k] && p.sign !== false) arSign(g, p.sign || p.name, { accent: ST[p.status][1], w: 18, z: PLOT / 2 - 1.2, y: 1.2 });
  // perimeter palms on plot corners
  const L = new CSS2DObject(labelEl(p)); L.position.set(0, top + 4, 0); g.add(L);
  g.updateMatrixWorld(true); const box3 = new THREE.Box3().setFromObject(g); const rec = { p, g, pos, top, L, box: box3 };
  ALL.push(rec);
  g.traverse(m => { if (m.isMesh || m.isInstancedMesh) m.userData.pid = p.id; });
  return rec;
}
function labelEl(p) {
  const d = document.createElement('div'); d.className = 'lbl'; d.dataset.id = p.id;
  const st = ST[p.status]; const pr = p.progress ?? 0;
  d.innerHTML = `<span class="dot" style="background:${st[1]}"></span>${esc(p.name)}<span class="pr">${pr}%</span>`;
  return d;
}
const esc = t => String(t ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const worlds = {}; DATA.worlds.forEach(w => worlds[w.id] = w);
worlds.locarb.projects.forEach((p, i) => build(p, LOCARB_CELLS[i]));
worlds.kac.projects.forEach((p, i) => build(p, KAC_CELLS[i]));
worlds.other.projects.forEach((p, i) => build(p, OTHER_CELLS[i]));

// KAC runway + apron
{
  const rp = cellPos(6, 1.5); const rw = new THREE.PlaneGeometry(26, ROWS * CELL * 0.95); rw.rotateX(-Math.PI / 2); planeUV(rw, 2, 30);
  mesh(rw, M.asphalt, rp.x + 6, 0.12, cz0 + ROWS * CELL / 2, city, false);
  const mk = []; for (let z = cz0 + 20; z < cz0 + ROWS * CELL - 20; z += 14) mk.push(new THREE.PlaneGeometry(0.9, 7).rotateX(-Math.PI / 2).translate(rp.x + 6, 0.2, z));
  mesh(mergeGeometries(mk), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0x222222, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), 0, 0, 0, city, false);
  const ed = []; for (let z = cz0 + 10; z < cz0 + ROWS * CELL - 10; z += 7) { ed.push(new THREE.SphereGeometry(.3, 6, 4).translate(rp.x - 7, .3, z)); ed.push(new THREE.SphereGeometry(.3, 6, 4).translate(rp.x + 19, .3, z)); }
  mesh(mergeGeometries(ed), new THREE.MeshStandardMaterial({ color: 0x6fb3ff, emissive: 0x4a9bff, emissiveIntensity: 4 }), 0, 0, 0, city, false);
  // a parked airliner (simple, generic white with blue tail)
  const plane = new THREE.Group(); plane.position.set(rp.x + 6, 0, cz0 + 60); city.add(plane);
  const fus = new THREE.CylinderGeometry(1.9, 1.9, 34, 16); fus.rotateX(Math.PI / 2); mesh(fus, M.white, 0, 3.6, 0, plane);
  const nose = new THREE.SphereGeometry(1.9, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2); nose.rotateX(Math.PI / 2); mesh(nose, M.white, 0, 3.6, 17, plane);
  const wing = new THREE.BoxGeometry(34, 0.35, 5); mesh(wing, M.white, 0, 3, 1, plane);
  mesh(new THREE.BoxGeometry(0.4, 7, 5).translate(0, 7, -15.5), new THREE.MeshStandardMaterial({ color: 0x1b4d9b, roughness: .5 }), 0, 0, 0, plane);
  mesh(new THREE.BoxGeometry(12, 0.3, 3).translate(0, 4.2, -15), M.white, 0, 0, 0, plane);
  for (const s of [-1, 1]) { const e = new THREE.CylinderGeometry(1, 1, 4, 12); e.rotateX(Math.PI / 2); mesh(e, M.steel, s * 7, 2, 2, plane); }
}
// command plaza: glass pavilion with holo-table
let CMD;
{
  const a = cellPos(1, 3), b = cellPos(2, 3); const c = a.clone().add(b).multiplyScalar(0.5);
  sidewalk(c, PLOT + CELL, PLOT);
  const pv = new THREE.Group(); pv.position.copy(c); city.add(pv); CMD = pv;
  // fountain ring + palms
  mesh(new THREE.CylinderGeometry(9, 9.4, 0.8, 32), M.stone, -24, 0.76, 0, pv);
  mesh(new THREE.CylinderGeometry(8.4, 8.4, 0.2, 32), new THREE.MeshStandardMaterial({ color: 0x1f4f6a, roughness: .05, metalness: .3, envMapIntensity: 1.5 }), -24, 1.1, 0, pv, false);
  // pavilion: floor, slim columns, glass, thin roof
  mesh(new THREE.CylinderGeometry(16, 16, 0.6, 48), M.stone, 14, 0.66, 0, pv);
  for (let i = 0; i < 12; i++) { const a = (i + 0.5) / 12 * Math.PI * 2; mesh(new THREE.CylinderGeometry(.18, .18, 8, 8), M.steel, 14 + Math.cos(a) * 14.5, 4.9, Math.sin(a) * 14.5, pv); }
  
  const roof = new THREE.CylinderGeometry(16.2, 15.2, 0.5, 48); mesh(roof, new THREE.MeshStandardMaterial({ color: 0x2a2f38, roughness: .35, metalness: .8 }), 14, 9.3, 0, pv);
  const sky2r = new THREE.CircleGeometry(9, 40); sky2r.rotateX(-Math.PI / 2); mesh(sky2r, new THREE.MeshStandardMaterial({ color: 0x0d1520, roughness: .05, metalness: .9, envMapIntensity: 2 }), 14, 9.56, 0, pv, false);
  const ring = new THREE.TorusGeometry(15.6, 0.12, 6, 64); ring.rotateX(Math.PI / 2); mesh(ring, M.lamp, 14, 8.85, 0, pv, false);
  // holo table with mini city
  mesh(new THREE.CylinderGeometry(3.2, 3.6, 1.1, 32), M.dark, 14, 1.5, 0, pv);
  const disk = new THREE.Mesh(new THREE.CircleGeometry(3.1, 40), new THREE.MeshBasicMaterial({ color: 0x3fa9ff, transparent: true, opacity: .35, blending: THREE.AdditiveBlending })); disk.rotation.x = -Math.PI / 2; disk.position.set(14, 2.08, 0); pv.add(disk);
  const mini = new THREE.Group(); mini.position.set(14, 2.1, 0); pv.add(mini);
  ALL.forEach(r => { const h = Math.max(.15, r.top / 40); const m = new THREE.Mesh(new THREE.BoxGeometry(.32, h, .32), new THREE.MeshBasicMaterial({ color: new THREE.Color(ST[r.p.status][1]), transparent: true, opacity: .85, blending: THREE.AdditiveBlending })); m.position.set(r.pos.x / 80, h / 2, r.pos.z / 80); mini.add(m); });
  HOLOS.push({ spin: mini });
  const cone = new THREE.Mesh(new THREE.CylinderGeometry(3.1, 0.6, 3.5, 32, 1, true), new THREE.MeshBasicMaterial({ color: 0x3fa9ff, transparent: true, opacity: .06, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide })); cone.position.set(14, 3.9, 0); pv.add(cone);
  const L = new CSS2DObject((() => { const d = document.createElement('div'); d.className = 'lbl cmd'; d.innerHTML = '★ غرفة القيادة'; d.addEventListener('click', e => { e.stopPropagation(); cmdView(); }); return d; })()); L.position.set(14, 12, 0); pv.add(L);
}
// district labels (DOM)
function districtLabel(text, cells) {
  const v = new THREE.Vector3(); cells.forEach(c => v.add(cellPos(c[0], c[1]))); v.multiplyScalar(1 / cells.length);
  const d = document.createElement('div'); d.className = 'dist'; d.textContent = text; const o = new CSS2DObject(d); o.position.set(v.x, 1, v.z + (cells === OTHER_CELLS ? 34 : 0)); scene.add(o);
  return o;
}
const DL = [districtLabel('حي لوكارب', LOCARB_CELLS), districtLabel('الخطوط الكويتية', KAC_CELLS), districtLabel('مشاريع تانية', OTHER_CELLS)];

// trees + lamps along roads
{
  const pts = [], lp = [];
  for (let j = 0; j <= ROWS; j++) for (let x = cx0 + 10; x < cx0 + COLS * CELL; x += 16) { const z = cz0 + j * CELL; pts.push(new THREE.Vector3(x + (rnd() - .5) * 2, 0.36, z + ROAD / 2 + 0.5)); if ((x / 16 | 0) % 2) lp.push(Object.assign(new THREE.Vector3(x, 0.36, z - ROAD / 2 - 0.2), { rot: Math.PI / 2 })); }
  for (let i = 0; i <= COLS; i++) for (let z = cz0 + 18; z < cz0 + ROWS * CELL; z += 22) { const x = cx0 + i * CELL; if (i === 6 || i === 7) continue; pts.push(new THREE.Vector3(x - ROAD / 2 - 0.5, 0.36, z)); }
  // palms around the plaza
  const pc = cellPos(1.5, 3); for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2; pts.push(new THREE.Vector3(pc.x - 24 + Math.cos(a) * 13, 0.36, pc.z + Math.sin(a) * 13)); }
  palms(pts.filter((p, i) => !MOBILE || i % 2 === 0)); lamps(lp);
}
const CARSET = cars();
// distant skyline ring + the Gulf
{
  // distant skyline: painted silhouette strip (hazy towers with lit windows) instead of blocky boxes
  const skyTex = canvasTex(4096, 512, (g, W, H) => {
    g.clearRect(0, 0, W, H);
    const layer = (n, hMin, hMax, col, win, alpha) => {
      for (let i = 0; i < n; i++) {
        const w = 18 + rnd() * 46, x = rnd() * W, h = hMin + rnd() * rnd() * (hMax - hMin), y = H - h;
        g.globalAlpha = alpha; g.fillStyle = col;
        const kind = rnd();
        if (kind < .15) { g.beginPath(); g.moveTo(x, H); g.lineTo(x, y + 30); g.quadraticCurveTo(x + w / 2, y - 20, x + w, y + 30); g.lineTo(x + w, H); g.fill(); }
        else if (kind < .3) { g.fillRect(x, y + 20, w, h); g.beginPath(); g.moveTo(x + w * .3, y + 20); g.lineTo(x + w / 2, y - 30); g.lineTo(x + w * .7, y + 20); g.fill(); g.fillRect(x + w / 2 - 1, y - 60, 2, 34); }
        else if (kind < .4) { g.fillRect(x, y, w, h); g.fillRect(x + w * .2, y - 18, w * .6, 18); }
        else g.fillRect(x, y, w, h);
        if (win) for (let yy = y + 26; yy < H - 4; yy += 7) for (let xx = x + 3; xx < x + w - 3; xx += 6) if (rnd() < .22) { g.globalAlpha = alpha * (0.5 + rnd() * .5); g.fillStyle = rnd() < .8 ? '#ffcf8a' : '#cfe4ff'; g.fillRect(xx, yy, 2, 2); g.fillStyle = col; }
      }
      g.globalAlpha = 1;
    };
    layer(150, 50, 300, '#2a2638', false, 1); // far row
    layer(120, 30, 420, '#15131d', true, 1);  // near row
  });
  skyTex.wrapS = THREE.RepeatWrapping; skyTex.repeat.set(2, 1);
  const strip = new THREE.CylinderGeometry(1450, 1450, 340, 96, 1, true, Math.PI * 0.55, Math.PI * 1.35); strip.translate(0, 150, 0);
  const sm = new THREE.MeshBasicMaterial({ map: skyTex, alphaTest: 0.5, side: THREE.BackSide, fog: true, color: 0xb8a6a8 });
  const sk = new THREE.Mesh(strip, sm); sk.renderOrder = -0.5; scene.add(sk); window.__sk = sk;
  const water = new THREE.Mesh(new THREE.PlaneGeometry(4000, 1600).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x3a5466, roughness: 0.32, metalness: 0.25, envMapIntensity: 0.9 }));
  water.position.set(0, 0.0, -1350); scene.add(water);
  // a generic landmark: twin needle towers with spheres on the far shore (stylized, unnamed)
  const lm = new THREE.Group(); lm.position.set(-260, 0, -560); scene.add(lm);
  const tm = new THREE.MeshStandardMaterial({ color: 0xe9e6df, roughness: .5 });
  const sp = new THREE.MeshStandardMaterial({ color: 0x1f6b5a, roughness: .25, metalness: .6, envMapIntensity: 1.5 });
  mesh(new THREE.CylinderGeometry(0.8, 2.8, 140, 12).translate(0, 70, 0), tm, 0, 0, 0, lm); mesh(new THREE.SphereGeometry(12, 24, 16), sp, 0, 80, 0, lm); mesh(new THREE.SphereGeometry(8, 24, 16), sp, 0, 108, 0, lm);
  mesh(new THREE.CylinderGeometry(0.6, 2, 100, 12).translate(0, 50, 0), tm, 22, 0, 6, lm); mesh(new THREE.SphereGeometry(9, 24, 16), sp, 22, 62, 6, lm);
  const tl = mesh(new THREE.SphereGeometry(1.4, 8, 6), M.redLight, 0, 141, 0, lm, false); BLINKS.push(tl);
}

// ---------- UI: panel, bell ----------
const panel = document.getElementById('panel'), pc = document.getElementById('pc');
function li(a, empty) { return a && a.length ? '<ul>' + a.map(x => '<li>' + esc(x) + '</li>').join('') + '</ul>' : '<p class="mut">' + empty + '</p>'; }
function openP(id) {
  const r = ALL.find(a => a.p.id === id); if (!r) return; const p = r.p, st = ST[p.status];
  const ws = DATA.watchers.filter(w => w.at === id);
  const wHtml = ws.map(w => { const n = (ALERTS.sources[w.src] || {}).count || 0; return `<div class="wl" data-src="${w.src}"><span>👁 ${esc(w.name)}</span><span class="cnt ${n ? '' : 'z'}">${n}</span></div>`; }).join('');
  pc.innerHTML = `<h2>${esc(p.name)}</h2><span class="pill" style="background:${st[1]}">${st[0]}</span><span class="pill ghost">${p.progress ?? 0}% متبني</span>
  <div class="bar"><i style="width:${p.progress ?? 0}%;background:${st[1]}"></i></div>
  ${p.inside && p.inside.length ? '<h3>جوه المكان</h3><div class="inside">' + p.inside.map(x => x.link ? `<a class="in" href="${esc(x.link)}" target="_blank" rel="noopener"><b>${esc(x.name)}</b>${x.note ? `<small>${esc(x.note)}</small>` : ''}</a>` : `<span class="in"><b>${esc(x.name)}</b>${x.note ? `<small>${esc(x.note)}</small>` : ''}</span>`).join('') + '</div>' : ''}
  <h3>وقفنا فين</h3><p>${esc(p.stopped)}</p><h3>لسه ناقص</h3>${li(p.todo, 'مفيش')}<h3>مستني موافقتك</h3>${li(p.waiting, 'مفيش')}
  ${ws.length ? '<h3>المراقبين هنا</h3>' + wHtml : ''}<h3>الشات</h3><p>${esc(p.chat)}</p>${p.link ? `<a class="go" href="${esc(p.link)}" target="_blank" rel="noopener">افتح المكان</a>` : ''}`;
  pc.querySelectorAll('.wl').forEach(el => el.onclick = () => openW(el.dataset.src));
  panelOn();
}
function panelOn() { panel.classList.add('on'); if (MOBILE) { camera.setViewOffset(innerWidth, innerHeight, 0, innerHeight * 0.27, innerWidth, innerHeight); } }
function panelOff() { panel.classList.remove('on'); camera.clearViewOffset(); }
function openW(src) {
  const w = DATA.watchers.find(x => x.src === src); if (!w) return; const a = ALERTS.sources[src] || { count: 0, latest: [] };
  const items = (a.latest || []).map(x => `<li>${esc(x.title)}${x.link ? ` <a href="${esc((w.base || '') + x.link)}" target="_blank" rel="noopener">↗</a>` : ''}</li>`).join('');
  pc.innerHTML = `<h2>👁 ${esc(w.name)}</h2><span class="pill" style="background:${a.count ? '#ff5f7a' : '#3ddc97'}">${a.count ? a.count + ' مستنيين' : 'مفيش جديد'}</span>
  <h3>آخر التنبيهات</h3>${items ? '<ul>' + items + '</ul>' : '<p class="mut">مفيش</p>'}<a class="go" href="${esc(w.link)}" target="_blank" rel="noopener">افتح المكان</a>
  <p class="mut small">${LIVE ? 'أرقام حية' : 'أرقام ثابتة من ' + esc((ALERTS.at || '').slice(0, 10))}${w.static_only ? ' · البوتات لسه مش متوصلة بالعداد الحي' : ''}</p>`;
  panelOn();
}
function openBell() {
  const ws = DATA.watchers.map(w => ({ w, n: ((ALERTS.sources[w.src] || {}).count || 0) })).filter(x => x.n > 0).sort((a, b) => b.n - a.n);
  pc.innerHTML = '<h2>المراقبين اللي مستنيينك</h2>' + (ws.length ? ws.map(x => `<div class="wl" data-go="${x.w.src}"><span>👁 ${esc(x.w.name)}<br><small class="mut">${esc((ALL.find(a => a.p.id === x.w.at) || { p: { name: '' } }).p.name)}</small></span><span class="cnt">${x.n}</span></div>`).join('') : '<p>مفيش حاجة مستنياك</p>');
  pc.querySelectorAll('.wl').forEach(el => el.onclick = () => { const w = DATA.watchers.find(x => x.src === el.dataset.go); fly(w.at, () => openW(w.src)); });
  panelOn();
}
document.getElementById('x').onclick = panelOff;
document.getElementById('bell').onclick = openBell;
document.getElementById('cmdb').onclick = () => cmdView();
document.getElementById('home').onclick = () => { panelOff(); flyTo(HOME.pos, HOME.tgt); };
function updateBell() { const n = DATA.watchers.reduce((s, w) => s + ((ALERTS.sources[w.src] || {}).count || 0), 0); const b = document.getElementById('bellN'); b.textContent = n > 999 ? '999+' : n; b.style.display = n ? '' : 'none'; }

// ---------- watchmen ----------
const WATCH = [];
function placeWatchers(xbot) {
  const byAt = {}; DATA.watchers.forEach(w => (byAt[w.at] = byAt[w.at] || []).push(w));
  Object.entries(byAt).forEach(([at, ws]) => {
    const r = ALL.find(a => a.p.id === at); if (!r) return;
    ws.forEach((w, i) => {
      const P = makeHuman(xbot, { color: 0x2b3a5c, joint: 0x15181f, hat: cap, anim: 'idle', rough: .55 });
      P.o.position.set(r.pos.x - 6 + i * 4.5, 0.36, r.pos.z + PLOT / 2 + 1.2); P.o.rotation.y = 0.25 - i * 0.5;
      const d = document.createElement('div'); d.className = 'wb'; d.addEventListener('click', e => { e.stopPropagation(); openW(w.src); });
      const L = new CSS2DObject(d); L.position.set(0, 2.05, 0); P.o.add(L);
      // lantern in left hand
      const lh = findBone(P.o, 'LeftHand'); if (lh) { const lan = new THREE.Mesh(new THREE.SphereGeometry(5, 8, 6), M.lamp); lan.position.set(0, 10, 0); lh.add(lan); }
      WATCH.push({ w, P, d });
    });
  });
}
function drawWatchers() {
  WATCH.forEach(x => { const n = (ALERTS.sources[x.w.src] || {}).count || 0; x.n = n; x.d.innerHTML = n ? `<b>${n > 999 ? '999+' : n}</b>` : '<i>✓</i>'; x.d.classList.toggle('on', !!n); });
  updateBell();
}

// ---------- camera, controls, fly ----------
const controls = new MapControls(camera, labels.domElement);
controls.enableDamping = true; controls.dampingFactor = 0.08; controls.screenSpacePanning = false;
controls.minDistance = 8; controls.maxDistance = 700; controls.maxPolarAngle = Math.PI * 0.47; controls.minPolarAngle = 0.25;
controls.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_ROTATE };
const HOME = MOBILE ? { pos: new THREE.Vector3(-118, 430, 395), tgt: new THREE.Vector3(-96, 0, 2) } : { pos: new THREE.Vector3(-190, 200, 340), tgt: new THREE.Vector3(-45, 0, 0) };
camera.position.copy(HOME.pos); controls.target.copy(HOME.tgt); controls.update();
let FLY = null;
function flyTo(pos, tgt, done) { FLY = { p0: camera.position.clone(), t0: controls.target.clone(), p1: pos.clone(), t1: tgt.clone(), k: 0, done }; }
function fly(id, done) {
  const r = ALL.find(a => a.p.id === id);
  let sph;
  if (r && r.box && !r.box.isEmpty()) { const b = r.box.clone(); b.min.y = Math.max(b.min.y, 0); b.max.y = Math.min(b.max.y, r.top + 8); sph = b.getBoundingSphere(new THREE.Sphere()); }
  else { const c = (r ? r.pos : CMD.position).clone(); sph = new THREE.Sphere(c.setY(6), 26); }
  const vfov = THREE.MathUtils.degToRad(camera.fov), hfov = 2 * Math.atan(Math.tan(vfov / 2) * camera.aspect);
  const half = Math.min(vfov * (MOBILE ? 0.4 : 0.8), hfov * 0.86) / 2;
  const dist = Math.min(600, Math.max(30, sph.radius * 1.08 / Math.sin(half)));
  const dir = new THREE.Vector3(-0.35, 0.62, 1).normalize();
  const t = sph.center.clone();
  flyTo(t.clone().add(dir.multiplyScalar(dist)), t, done);
}
function focus(id) { openP(id); fly(id, () => {}); }
// double-tap / dblclick raycast
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
let lastTap = 0, downAt = null;
function pick(x, y) {
  ndc.set(x / innerWidth * 2 - 1, -(y / innerHeight) * 2 + 1); ray.setFromCamera(ndc, camera);
  const hits = ray.intersectObjects(city.children, true); for (const h of hits) { let o = h.object; while (o && !o.userData.pid) o = o.parent; if (o) return o.userData.pid; }
  // nearest building to ground hit
  const g = new THREE.Vector3(); if (ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), g)) { let best = null, bd = 30; ALL.forEach(r => { const d = r.pos.distanceTo(g); if (d < bd) { bd = d; best = r.p.id; } }); return best; }
  return null;
}
labels.domElement.addEventListener('pointerdown', e => { downAt = [e.clientX, e.clientY, performance.now(), e.target]; }, true);
labels.domElement.addEventListener('pointerup', e => {
  if (!downAt) return; const moved = Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]); if (moved > 10) return;
  if (performance.now() - downAt[2] > 600) return;
  const tg = downAt[3] || e.target;
  if (tg.closest && tg.closest('[data-ask]')) { openAsk(); return; }
  if (CLAUDE) { ndc.set(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight) * 2 + 1); ray.setFromCamera(ndc, camera); if (ray.intersectObject(CLAUDE.o, true).length) { openAsk(); return; } }
  const lb = tg.closest && tg.closest('.lbl[data-id]');
  if (lb) { focus(lb.dataset.id); return; }
  const ob = tg.closest && tg.closest('.wb,.lbl'); if (ob) { if (!ob.__t || performance.now() - ob.__t > 500) { ob.__t = performance.now(); ob.click(); } return; }
  const id = pick(e.clientX, e.clientY); if (id) focus(id);
});


// ---------- post ----------
let composer = null, bloom = null;
function setupPost() {
  const rt = new THREE.WebGLRenderTarget(innerWidth * renderer.getPixelRatio(), innerHeight * renderer.getPixelRatio(), { type: THREE.HalfFloatType, samples: 4 });
  composer = new EffectComposer(renderer, rt);
  composer.addPass(new RenderPass(scene, camera));
  bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth / 2, innerHeight / 2), 0.55, 0.5, 0.92); composer.addPass(bloom);
  composer.addPass(new OutputPass());
  composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(innerWidth, innerHeight);
}
if (Q.get('bloom') !== '0' && !lowMode) setupPost();
if (lowMode) { renderer.setPixelRatio(1); renderer.shadowMap.autoUpdate = false; renderer.shadowMap.needsUpdate = true; }
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); labels.setSize(innerWidth, innerHeight); composer && composer.setSize(innerWidth, innerHeight); });

// ---------- label visibility by distance ----------
const LBLS = () => ALL.map(r => r.L.element);
function declutter() {
  const els = ALL.map(r => ({ el: r.L.element, d: camera.position.distanceTo(r.pos) })).sort((a, b) => a.d - b.d);
  const placed = [];
  els.forEach(({ el }) => { el.style.opacity = ''; const b = el.getBoundingClientRect(); if (!b.width) return; const hit = placed.some(p => !(b.right < p.left - 4 || b.left > p.right + 4 || b.bottom < p.top - 2 || b.top > p.bottom + 2)); if (hit) { el.classList.add('hid'); } else { el.classList.remove('hid'); placed.push(b); } });
}
let LODF = false, LODN = false;
function labelLOD() {
  const d = camera.position.distanceTo(controls.target);
  // hysteresis so labels don't flip back and forth while zooming
  if (!LODF && d > 450) LODF = true; else if (LODF && d < 390) LODF = false;
  if (!LODN && d < 145) LODN = true; else if (LODN && d > 185) LODN = false;
  document.body.classList.toggle('far', LODF);
  document.body.classList.toggle('near', LODN);
}
// keep the camera out of the ground and out of buildings, and keep depth precision tight
const _cp = new THREE.Vector3(), _lastCam = new THREE.Vector3(); let still = 0;
function guardCamera() {
  if (controls.target.y < 0) controls.target.y = 0;
  if (camera.position.y < 4) camera.position.y = 4;
  for (const r of ALL) { if (!r.box) continue; const b = r.box; const p = camera.position;
    if (p.x > b.min.x - 7 && p.x < b.max.x + 7 && p.z > b.min.z - 7 && p.z < b.max.z + 7 && p.y < b.max.y + 4) p.y = b.max.y + 4; }
  const cd = camera.position.distanceTo(controls.target);
  const nn = THREE.MathUtils.clamp(Math.min(cd * 0.035, camera.position.y * 0.35), 0.5, 30);
  if (Math.abs(nn - camera.near) / camera.near > 0.12) { camera.near = nn; camera.far = Math.max(3000, cd + 2700); camera.updateProjectionMatrix(); }
}

function drawScreen(s, t) { const g = s.c.getContext('2d'); const w = 256, h = 144; g.fillStyle = '#05070c'; g.fillRect(0, 0, w, h); g.fillStyle = s.col; const ph = t * 0.6 + s.i; for (let i = 0; i < 9; i++) { const v = (Math.sin(ph * 2 + i) * .5 + .5) * 90 + 20; g.globalAlpha = .9; g.fillRect(14 + i * 26, h - 16 - v, 16, v); } g.globalAlpha = 1; g.fillStyle = '#fff'; g.font = '700 22px system-ui'; g.direction = s.lbl ? 'rtl' : 'ltr'; g.font = s.lbl ? '800 26px ' + AR_FONT : '700 22px system-ui'; g.fillText(s.lbl || ['MENU', 'KCAL', 'OFFER'][s.i], s.lbl ? w - 12 : 12, 32); s.tex.needsUpdate = true; }
// ---------- animate ----------
const clock = new THREE.Clock(); let frames = 0, fpsT = 0, FC = 0, decided = Q.get('low') === '1' || Q.get('hq') === '1', qStart = 0, qT = 0, t0q = 0;
const o3 = new THREE.Object3D();
function tick() {
  const rdt = clock.getDelta(), dt = Math.min(rdt, 0.05), t = clock.elapsedTime;
  if (FLY) { FLY.k = Math.min(1, FLY.k + Math.min(rdt, 0.25) / 1.4); const e = FLY.k < .5 ? 4 * FLY.k ** 3 : 1 - (-2 * FLY.k + 2) ** 3 / 2; camera.position.lerpVectors(FLY.p0, FLY.p1, e); controls.target.lerpVectors(FLY.t0, FLY.t1, e); if (FLY.k >= 1) { const d = FLY.done; FLY = null; d && d(); } }
  controls.update(); guardCamera();
  CRANES.forEach(c => { c.top.rotation.y = Math.sin(t * c.speed + c.phase) * 1.4 + c.phase; const drop = 8 + Math.sin(t * .4 + c.phase) * 6; c.cable.position.set(c.trolleyX, 2 - drop / 2, 0); c.cable.scale.y = drop; c.load.position.set(c.trolleyX, 2 - drop, 0); c.load.rotation.y = Math.sin(t * .7) * .3; c.blink.visible = Math.sin(t * 3 + c.phase) > 0; });
  BLINKS.forEach((b, i) => b.visible = Math.sin(t * 2.4 + i * 1.3) > -0.2);
  HOLOS.forEach(h => { if (h.spin) { h.spin.rotation.y = t * .15; return; } const a = 0.6 + Math.sin(t * 1.6 + h.phase) * 0.4; h.lines.material.opacity = 0.3 + a * 0.35; });
  BEAMS.forEach(b => b.rotation.y = t * 0.6); PALM_U.time.value = t;
  for (let i = 0; i < ANIMS.length; i++) ANIMS[i](t, dt);
  STEAM.forEach(s => { const k = (t * 0.25 + s.t) % 1; s.s.position.set(s.base.x + k * 4, s.base.y + k * 10, s.base.z + Math.sin(k * 6) * 1); s.s.scale.setScalar(1 + k * 3); s.s.material.opacity = 0.3 * (1 - k); });
  if (frames % 6 === 0) SCREENS.forEach(s => drawScreen(s, t));
  // cars
  CARS.forEach((c, i) => {
    c.t = (c.t + c.speed * dt * c.dir + 1) % 1;
    if (c.horiz) { const x = cx0 + c.t * CARSET.Lx, z = cz0 + c.line * CELL + c.lane; o3.position.set(x, 0, z); o3.rotation.set(0, c.dir > 0 ? 0 : Math.PI, 0); }
    else { const z = cz0 + c.t * CARSET.Lz, x = cx0 + Math.min(c.line, 6) * CELL - c.lane; o3.position.set(x, 0, z); o3.rotation.set(0, c.dir > 0 ? -Math.PI / 2 : Math.PI / 2, 0); }
    o3.updateMatrix(); ['body', 'gl', 'hl', 'tl'].forEach(k => CARSET[k].setMatrixAt(i, o3.matrix));
  });
  ['body', 'gl', 'hl', 'tl'].forEach(k => CARSET[k].instanceMatrix.needsUpdate = true);
  // people
  PEOPLE.forEach((P, i) => {
    if (P.path) { P.s = (P.s + dt * P.speed) % P.path.len; const q = P.path.at(P.s); P.o.position.set(q.x, 0.36, q.z); P.o.rotation.y = q.yaw; }
    if (frames % (PEOPLE.length > 20 && i % 2 ? 2 : 1) === 0) P.mixer.update(dt * (PEOPLE.length > 20 && i % 2 ? 2 : 1));
  });
  WATCH.forEach(x => { if (x.n && x.P.rArm) { const k = 0.5 + Math.sin(t * 4) * 0.5; x.P.rArm.rotation.set(0, 0, -2.3 - k * 0.2); if (x.P.rFore) x.P.rFore.rotation.set(0, 0, -0.15 - k * 0.55); } });
  labelLOD();
  const mv = camera.position.distanceTo(_lastCam); _lastCam.copy(camera.position);
  still = mv < 0.05 ? still + 1 : 0; if (still === 8 || (still > 8 && FC % 60 === 0)) declutter();
  if (composer) composer.render(); else renderer.render(scene, camera);
  labels.render(scene, camera);
  frames++; FC++;
  // quality is decided ONCE (2-5 s after start) and never toggled back, so the image doesn't jump while zooming
  if (!decided) { const el = t - t0q; if (el > 2 && !qStart) { qStart = FC; qT = t; } if (qStart && t - qT > 3) { const fps = (FC - qStart) / (t - qT); decided = true; if (fps < 24) { lowMode = true; composer = null; renderer.setPixelRatio(1); renderer.shadowMap.autoUpdate = false; } } }
  if (lowMode && FC % 4 === 0) renderer.shadowMap.needsUpdate = true;
  requestAnimationFrame(tick);
}

// path helper for walking workers
function loopPath(cx, cz, w, d) {
  const pts = [[cx - w / 2, cz - d / 2], [cx + w / 2, cz - d / 2], [cx + w / 2, cz + d / 2], [cx - w / 2, cz + d / 2]];
  const seg = []; let len = 0; for (let i = 0; i < 4; i++) { const a = pts[i], b = pts[(i + 1) % 4]; const l = Math.hypot(b[0] - a[0], b[1] - a[1]); seg.push({ a, b, l, s: len }); len += l; }
  return { len, at(s) { const g = seg.find(x => s >= x.s && s < x.s + x.l) || seg[0]; const k = (s - g.s) / g.l; return { x: g.a[0] + (g.b[0] - g.a[0]) * k, z: g.a[1] + (g.b[1] - g.a[1]) * k, yaw: Math.atan2(g.b[0] - g.a[0], g.b[1] - g.a[1]) }; } };
}

// ---------- Badr's own cartoon (Meshy GLB, loaded at runtime; mannequin stays as fallback) ----------
let CLAUDE = null;
function loadBadr(B) {
  const url = window.__BADR_URL; if (!url) return;
  const gl = new GLTFLoader(); gl.setMeshoptDecoder(MeshoptDecoder); gl.setCrossOrigin('anonymous');
  const onLoad = g => {
    try {
      const o = g.scene;
      const hb = new THREE.Box3().setFromObject(B.o), want = hb.max.y - hb.min.y || 3.5;
      const bb = new THREE.Box3().setFromObject(o), h = bb.max.y - bb.min.y || 1;
      o.scale.setScalar(want / h);
      o.position.copy(B.o.position); o.rotation.y = B.o.rotation.y; o.updateMatrixWorld(true);
      const bb2 = new THREE.Box3().setFromObject(o); o.position.y += hb.min.y - bb2.min.y;
      o.traverse(m => { if (m.isMesh) { m.castShadow = true; m.frustumCulled = false; if (m.material) { m.material.envMapIntensity = 0.8; } } });
      const mixer = new THREE.AnimationMixer(o);
      const clip = g.animations.find(c => /idle/i.test(c.name)) || g.animations[0];
      if (clip) { const a = mixer.clipAction(clip); a.play(); }
      scene.add(o);
      // move the name label to the new figure and hide the mannequin
      const lbl = []; B.o.traverse(c => { if (c.isCSS2DObject) lbl.push(c); }); lbl.forEach(L => { L.position.set(0, (want + 0.25) / o.scale.y, 0); o.add(L); });
      B.o.visible = false; B.o.position.y = -999;
      PEOPLE.push({ o, mixer, still: true });
      window.__badrLoaded = true;
    } catch (e) { console.warn('badr glb', e); }
  };
  const onErr = e => { console.warn('badr glb load failed, keeping mannequin', e && (e.message || e)); };
  // fetch ourselves, then parse with createImageBitmap hidden so GLTFLoader uses the plain TextureLoader
  // (WebKit in-app browsers fail ImageBitmap decoding with "The object can not be cloned").
  fetch(url, { mode: 'cors' }).then(r => { if (!r.ok) throw new Error('http ' + r.status); return r.arrayBuffer(); }).then(buf => {
    const cib = window.createImageBitmap;
    try { window.createImageBitmap = undefined; gl.parse(buf, '', onLoad, onErr); }
    catch (e) { onErr(e); }
    finally { window.createImageBitmap = cib; }
  }).catch(onErr);
}

// ---------- «اسأل Claude» ----------
const ASK = { hist: [], busy: false, rec: null };
const $a = id => document.getElementById(id);
function askMsg(cls, html) { const d = document.createElement('div'); d.className = 'msg ' + cls; d.innerHTML = html; $a('askLog').appendChild(d); $a('askLog').scrollTop = 1e6; return d; }
function mdLinks(t) {
  const allowed = /^https:\/\/(locarbkw\.com|badteam\.github\.io|qr\.locarbkw\.com|review\.locarbkw\.com)\//;
  return esc(t).replace(/\[([^\]]+)\]\((https:[^)\s]+)\)/g, (m, n, u) => allowed.test(u + (u.endsWith('/') ? '' : '/')) ? `<a class="open" href="${u}" target="_top">${n} ↗</a>` : n);
}
function openAsk() {
  panelOff && panelOff(); $a('ask').classList.add('on');
  if (!$a('askLog').children.length) {
    askMsg('ai', 'أهلًا بدر 👋 اسألني فين أي حاجة في الأنظمة، أو مرتب موظف، أو سعر وسعرات أي وجبة، وأوديك على الصفحة.');
    if (!window.__PORTAL) askMsg('note', 'متاح بعد الرفع على البوابة — هنا نسخة عرض بس.');
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition; if (!SR) askMsg('note', 'المايك مش مدعوم في المتصفح ده، اكتب سؤالك.');
  }
  setTimeout(() => { if (innerWidth >= 760) $a('askIn').focus(); }, 350);
}
async function askSend() {
  const q = $a('askIn').value.trim(); if (!q || ASK.busy) return;
  $a('askIn').value = ''; askMsg('me', esc(q));
  if (!window.__PORTAL) { askMsg('ai', 'السؤال ده هيشتغل لما اللوحة تترفع على البوابة بدخولك.'); return; }
  let tok = null; try { tok = JSON.parse(localStorage.getItem('locarb-portal-auth') || 'null')?.access_token; } catch (e) { }
  if (!tok) { askMsg('ai', 'ادخل البوابة الأول وارجع اسألني.'); return; }
  ASK.busy = true; const wait = askMsg('ai', '…');
  try {
    const r = await fetch('https://kuvccaqlyyskuvwoykbs.supabase.co/functions/v1/board-ask', { method: 'POST', headers: { apikey: 'sb_publishable_u9vFCqjbA8EdduLuj_Smzw_ZjXRCly_', Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }, body: JSON.stringify({ q, history: ASK.hist.slice(-6) }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.ok) { wait.innerHTML = j.error === 'owner_only' ? 'ده للملاك بس.' : 'حصلت مشكلة، جرّب تاني.'; }
    else {
      let html = mdLinks(j.answer || '');
      (j.links || []).forEach(l => { if (!(j.answer || '').includes(l.url)) html += `<br><a class="open" href="${esc(l.url)}" target="_top">افتح ${esc(l.name)} ↗</a>`; });
      wait.innerHTML = html; ASK.hist.push({ role: 'user', content: q }, { role: 'assistant', content: j.answer || '' });
    }
  } catch (e) { wait.innerHTML = 'ما قدرتش أوصل، جرّب تاني.'; }
  ASK.busy = false; $a('askLog').scrollTop = 1e6;
}
function askMic() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) { askMsg('note', 'المايك مش مدعوم هنا، اكتب سؤالك.'); return; }
  if (ASK.rec) { ASK.rec.stop(); return; }
  const r = new SR(); r.lang = 'ar-KW'; r.interimResults = true; r.continuous = false; ASK.rec = r; $a('askMic').classList.add('rec');
  r.onresult = e => { let t = ''; for (const x of e.results) t += x[0].transcript; $a('askIn').value = t; if (e.results[e.results.length - 1].isFinal) { } };
  r.onerror = e => { if (e.error === 'not-allowed') askMsg('note', 'اسمح للمايك من إعدادات المتصفح (Safari).'); };
  r.onend = () => { ASK.rec = null; $a('askMic').classList.remove('rec'); if ($a('askIn').value.trim()) askSend(); };
  try { r.start(); } catch (e) { ASK.rec = null; $a('askMic').classList.remove('rec'); }
}
$a('askx').onclick = () => $a('ask').classList.remove('on');
$a('askGo').onclick = askSend; $a('askMic').onclick = askMic;
$a('askIn').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); askSend(); } });
['pointerdown', 'pointermove', 'pointerup', 'wheel', 'touchstart', 'touchmove'].forEach(t => $a('ask').addEventListener(t, e => e.stopPropagation(), { passive: true }));

// ---------- boot ----------
(async () => {
  updateBell();
  try {
    const xbot = await parse(GLB.xbot); const soldier = xbot;
    // workers walking around construction sites
    let nW = 0; const maxW = MOBILE ? 14 : 22;
    ALL.forEach(r => {
      if (r.p.status === 'live' || nW >= maxW) return;
      const n = r.p.status === 'idea' ? 1 : 2;
      for (let i = 0; i < n && nW < maxW; i++, nW++) {
        const P = makeHuman(xbot, { color: i % 2 ? 0xff7a1f : 0xf2a33a, joint: 0x3b3f46, hat: hardHat, anim: 'walk', rough: .6 });
        P.path = loopPath(r.pos.x, r.pos.z, PLOT - 2 - i * 4, PLOT - 2 - i * 4); P.speed = 2.2 + rnd() * .6; P.s = rnd() * P.path.len;
      }
    });
    // customers in front of the vacuum shop
    const shop = ALL.find(r => r.p.kind === 'shop' || r.p.kind === 'vacuum');
    if (shop) for (let i = 0; i < 3; i++) { const P = makeHuman(xbot, { color: [0xf4f2ec, 0x1c1c1f, 0xf4f2ec][i], joint: [0xd8d4cc, 0x111114, 0xd8d4cc][i], hat: i !== 1 ? ghutra : null, anim: i === 2 ? 'walk' : 'idle', rough: .8 }); if (i === 2) { P.path = loopPath(shop.pos.x, shop.pos.z + 20, 28, 4); P.speed = 2; P.s = 3; } else { P.o.position.set(shop.pos.x - 6 + i * 3, 0.36, shop.pos.z + 17); P.o.rotation.y = Math.PI * (0.9 + i * .2); } }
    placeWatchers(soldier);
    // Badr + Claude at the holo table
    const cpos = CMD.position.clone().add(new THREE.Vector3(14, 0.96, 0));
    const B = makeHuman(xbot, { color: 0xf7f5f0, joint: 0xdedad2, hat: ghutra, anim: 'idle', rough: .85 });
    B.o.position.set(cpos.x - 2.3, cpos.y, cpos.z - 4.4); B.o.rotation.y = 0.35;
    const C = makeHuman(xbot, { color: 0xd97757, emissive: 0xd97757, ei: 0.25, anim: 'idle', rough: .35, metal: .2, scale: 2.0 });
    C.o.position.set(cpos.x + 2.3, cpos.y, cpos.z - 4.4); C.o.rotation.y = -0.35;
    const agree = xbot.animations.find(a => a.name === 'agree'); if (agree) { const ad = THREE.AnimationUtils.makeClipAdditive(agree.clone()); const ac = C.mixer.clipAction(ad); ac.blendMode = THREE.AdditiveAnimationBlendMode; ac.play(); ac.setEffectiveWeight(0.8); }
    for (const [P, name] of [[B, 'بدر'], [C, 'Claude']]) { const d = document.createElement('div'); d.className = 'who' + (P === C ? ' ask' : ''); d.textContent = P === C ? 'Claude · اسألني' : name; if (P === C) d.dataset.ask = '1'; const L = new CSS2DObject(d); L.position.set(0, 1.95, 0); P.o.add(L); }
    CLAUDE = C;
    loadBadr(B);
    drawWatchers();
  } catch (e) { console.error('people', e); }
  document.getElementById('load').classList.add('done');
  live(); setInterval(live, 60000);
  if (Q.get('focus')) setTimeout(() => focus(Q.get('focus')), 400);
  if (Q.get('cmd')) setTimeout(cmdView, 400);
  if (Q.get('bell')) setTimeout(openBell, 600);
  tick();
})();

function cmdView() { panelOff(); flyTo(CMD.position.clone().add(new THREE.Vector3(14, 6.8, MOBILE ? 22 : 16)), CMD.position.clone().add(new THREE.Vector3(14, 3.6, -2))); }
async function live() {
  try {
    const raw = localStorage.getItem('locarb-portal-auth'); if (!raw) return; const tok = JSON.parse(raw).access_token; if (!tok) return;
    const r = await fetch('https://kuvccaqlyyskuvwoykbs.supabase.co/rest/v1/rpc/board_alerts', { method: 'POST', headers: { apikey: 'sb_publishable_u9vFCqjbA8EdduLuj_Smzw_ZjXRCly_', Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }, body: '{}' });
    if (!r.ok) return; const j = await r.json(); if (!j || !j.sources) return;
    ALERTS = { at: j.at, sources: Object.assign({}, DATA.alerts_snapshot.sources, j.sources) }; LIVE = true; drawWatchers();
  } catch (e) { }
}
window.__dbg = { camera, controls, ALL, flyTo, focus, PEOPLE, WATCH, scene, renderer, renderIcon, SCREENS };
