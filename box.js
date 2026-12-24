import * as THREE from 'three';
import { createGallery, showcase } from './gallery.js';
import { keep, prepare, memory } from './keep.js';

/* Sizes come straight from the illustration: 500 drawing pixels = 1 unit. */
const W = 3.874, D = 2.5, H = 2.05;
const SEAM = 1.106, GAP = 0.03;           // the black line across the middle
const T = 0.1;                             // board thickness
const PANEL = { x: 1.558, y0: 0.176, y1: 0.874 }, SIDE_PANEL = { x: 0.84, y0: 0.176, y1: 0.874 };
const OPEN = 1.88;                         // lid angle when open, radians

const $ = id => document.getElementById(id);
const canvas = document.getElementById('stage');
const button = document.getElementById('toggle');
const calm = matchMedia('(prefers-reduced-motion: reduce)');

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
renderer.toneMapping = THREE.NoToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.shadowMap.autoUpdate = false;       // only the box casts shadows, so redraw them only while it moves
const scene = new THREE.Scene(); scene.fog = new THREE.Fog(0xffffff, 50, 60);
const camera = new THREE.PerspectiveCamera(26, 1, 0.5, 60);
// Colours come from the page's own style sheet, so the 3D scene always matches the page.
const css = name => { const c = document.createElement('canvas').getContext('2d'); c.canvas.width = c.canvas.height = 1;
  c.fillStyle = getComputedStyle(document.documentElement).getPropertyValue(name).trim(); c.fillRect(0, 0, 1, 1); return [...c.getImageData(0, 0, 1, 1).data].slice(0, 3).map(v => v / 255); };
const GROUND = css('--ground'), INK = css('--ink');
scene.fog.color.setRGB(...GROUND, THREE.SRGBColorSpace);

/* ---------- light ---------- */
// A small photo studio (softboxes in a dark room) for the metal to reflect.
function studio() {
  const s = new THREE.Scene();
  s.background = new THREE.Color(0.10, 0.075, 0.055);
  const card = (w, h, x, y, z, v, warm = 1) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(v, v * (0.9 + 0.1 * warm), v * (0.78 + 0.2 * warm)), side: THREE.DoubleSide }));
    m.position.set(x, y, z); m.lookAt(0, 0, 0); s.add(m);
  };
  card(6, 3, -3, 7, 4, 9); card(1.6, 7, -7, 2, 5, 8); card(1, 7, 7, 2, 6, 9, 0);
  card(3.2, 1.6, -2.4, 3.2, 8, 7); card(1.2, 5, 2.6, 1.5, 8, 5); card(12, 1, 0, -1.2, 9, 1.6); card(8, 3, 2, 4, -8, 2);
  const pm = new THREE.PMREMGenerator(renderer), rt = pm.fromScene(s, 0.02);
  pm.dispose(); return rt.texture;
}
const env = studio();
scene.add(new THREE.HemisphereLight(0xfff6ef, 0xe8dcd4, 2.1));
const sun = new THREE.DirectionalLight(0xfffaf4, 4.0);
sun.position.set(-4.2, 7.5, 5.2); sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048); sun.shadow.radius = 7; sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.012;
Object.assign(sun.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, near: 1, far: 20 });
scene.add(sun);
const rim = new THREE.DirectionalLight(0xffffff, 0.9); rim.position.set(5, 3, 3); scene.add(rim);

/* ---------- materials ---------- */
const loader = new THREE.TextureLoader();
const jobs = [];
function tex(name, color) {
  const t = new THREE.Texture();
  t.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  if (/^(wood|metal)/.test(name)) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  jobs.push(loader.loadAsync(`./assets/${name}.webp`).then(l => { t.image = l.image; t.needsUpdate = true; }));
  return t;
}
const wood = (map, normal, tint = 1, depth = 1) => new THREE.MeshStandardMaterial({
  map, normalMap: normal, normalScale: new THREE.Vector2(depth, depth),
  color: new THREE.Color(tint, tint, tint), roughness: 0.8, envMap: env, envMapIntensity: 0.12 });
const plainMap = tex('wood', true), plainN = tex('wood-normal');
const M = {
  front: wood(tex('front', true), tex('front-normal')),
  side: wood(tex('side', true), tex('side-normal')),
  top: wood(tex('top', true), tex('top-normal')),
  plain: wood(plainMap, plainN),
  inside: wood(plainMap, plainN, 1.9),
};
const MATS = [M.front, M.side, M.top, M.plain, M.inside];
const beaten = tex('metal-normal'); beaten.repeat.set(1.5, 1.5);   // faint hand-beaten ripple so reflections move
const metal = (color, roughness) => new THREE.MeshStandardMaterial({ color, metalness: 0.9, roughness, envMap: env, envMapIntensity: 0.7, normalMap: beaten, normalScale: new THREE.Vector2(0.4, 0.4) });
const gold = metal(0xb8924e, 0.5), goldDark = metal(0x94713a, 0.55);   // soft, aged brass
const dark = new THREE.MeshBasicMaterial({ color: 0x0a0504 });

/* ---------- geometry helpers ---------- */
// Wraps a board in the drawing: every face looks up its spot on the matching side of the box.
function clad(geo) {
  const g = geo.index ? geo.toNonIndexed() : geo, p = g.attributes.position, n = p.count, uv = new Float32Array(n * 2);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), nn = new THREE.Vector3();
  g.clearGroups();
  for (let i = 0; i < n; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2);
    nn.copy(b).sub(a).cross(c.clone().sub(a)).normalize();
    const mid = a.clone().add(b).add(c).divideScalar(3), ax = Math.abs(nn.x), ay = Math.abs(nn.y), az = Math.abs(nn.z);
    let m;
    if (az >= ax && az >= ay) m = Math.abs(mid.x) > W / 2 - T - .01 && Math.abs(mid.z) < D / 2 - T - .01 ? 3 : nn.z > 0 && mid.z > D / 2 - 0.09 ? 0 : nn.z < 0 && mid.z < -D / 2 + 0.03 ? 3 : 4;
    else if (ax >= ay) m = nn.x * mid.x > 0 && Math.abs(mid.x) > W / 2 - 0.09 ? 1 : Math.abs(mid.z) > D / 2 - T ? 3 : 4;
    else m = nn.y > 0 && mid.y > H - 0.03 ? 2 : (Math.abs(mid.z) > D / 2 - T - .01 || Math.abs(mid.x) > W / 2 - T - .01) ? 3 : 4;
    [a, b, c].forEach((v, k) => {
      let u, w;
      if (m === 0) { u = (v.x + W / 2) / W; w = v.y / H; }
      else if (m === 1) { u = (nn.x > 0 ? D / 2 - v.z : v.z + D / 2) / D; w = v.y / H; }
      else if (m === 2) { u = (v.x + W / 2) / W; w = (D / 2 - v.z) / D; }
      else { // plain wood, grain along the long direction
        const q = az >= ax && az >= ay ? [v.x, v.y] : ax >= ay ? [v.z, v.y] : [v.x, v.z];
        u = q[0] / 6 + 0.13; w = q[1] / 1.184 + 0.21;
      }
      uv[(i + k) * 2] = u; uv[(i + k) * 2 + 1] = w;
    });
    g.addGroup(i, 3, m);
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  // merge neighbouring groups so each board is a handful of draw calls
  const order = [...g.groups].sort((x, y) => x.materialIndex - y.materialIndex), idx = [], out = [];
  for (const q of order) {
    const last = out[out.length - 1];
    if (!last || last.materialIndex !== q.materialIndex) out.push({ start: idx.length, count: 3, materialIndex: q.materialIndex }); else last.count += 3;
    idx.push(q.start, q.start + 1, q.start + 2);
  }
  g.setIndex(idx); g.groups = out; return g;
}
const mesh = (geo, mat) => { const m = new THREE.Mesh(geo, mat); m.castShadow = m.receiveShadow = true; return m; };
const rect = (x0, y0, x1, y1, P = THREE.Shape) => { const s = new P(); s.moveTo(x0, y0); s.lineTo(x1, y0); s.lineTo(x1, y1); s.lineTo(x0, y1); s.closePath(); return s; };
const extrude = (shape, depth, bevel, seg = 3) => new THREE.ExtrudeGeometry(shape,
  { depth: depth - bevel * 2, bevelEnabled: true, bevelSize: bevel, bevelOffset: -bevel, bevelThickness: bevel, bevelSegments: seg, curveSegments: 40 }).translate(0, 0, bevel);
// A board between two corners, with softened edges.
function board(x0, y0, z0, x1, y1, z1, b = 0.009) {
  return mesh(clad(extrude(rect(x0, y0, x1, y1), z1 - z0, b).translate(0, 0, z0)), MATS);
}
// An upright wall with a window for the panel. dir: 'front' | 'right' | 'left'
function place(geo, dir) {
  if (dir === 'right') geo.rotateY(Math.PI / 2).translate(W / 2 - D / 2, 0, 0);
  if (dir === 'left') geo.rotateY(-Math.PI / 2).translate(-W / 2 + D / 2, 0, 0);
  return geo;
}
function framed(half, y1, p, dir) {
  const s = rect(-half, 0, half, y1); s.holes.push(rect(-p.x, p.y0, p.x, p.y1, THREE.Path));
  return mesh(clad(place(extrude(s, T, 0.009).translate(0, 0, D / 2 - T), dir)), MATS);
}
// Thin panels set back inside each frame.
function panels() {
  const g = new THREE.Group(), c = 0.01;
  for (const [p, dir] of [[PANEL, 'front'], [SIDE_PANEL, 'right'], [SIDE_PANEL, 'left']])
    g.add(mesh(clad(place(extrude(rect(-p.x - c, p.y0 - c, p.x + c, p.y1 + c), 0.035, 0.002, 1).translate(0, 0, D / 2 - 0.1), dir)), MATS));
  return g;
}

/* ---------- the box ---------- */
const box = new THREE.Group(), body = new THREE.Group(), hinge = new THREE.Group(), lid = new THREE.Group();
scene.add(box); box.add(body, hinge);
hinge.position.set(0, SEAM, -D / 2); hinge.add(lid); lid.position.set(0, -SEAM, D / 2);
const yb = SEAM - GAP / 2, yl = SEAM + GAP / 2, w = W / 2, d = D / 2;

body.add(framed(w, yb, PANEL, 'front'), framed(d - T, yb, SIDE_PANEL, 'right'), framed(d - T, yb, SIDE_PANEL, 'left'),
  board(-w, 0, -d, w, yb, -d + T), board(-w + T, 0.02, -d + T, w - T, 0.1, d - T));
// inner lip the lid closes over, so the seam is a real shadow gap
{ const y = SEAM + 0.055, i = T - 0.002, k = 0.035;
  const lip = new THREE.Group(); body.add(lip);
  lip.add(board(-w + i, .1, d - i - k, w - i, y, d - i, .004), board(-w + i, .1, -d + i, w - i, y - .05, -d + i + k, .004),
    board(-w + i, .1, -d + i, -w + i + k, y - .001, d - i, .004), board(w - i - k, .1, -d + i, w - i, y - .001, d - i, .004));
  const shade = MATS.map(m => { const c = m.clone(); c.color.multiplyScalar(0.3); return c; }); shade[4] = M.inside;
  lip.children.forEach(m => { m.material = shade; }); }
lid.add(board(-w, yl, d - T, w, H, d), board(-w, yl, -d, w, H, -d + T),
  board(-w, yl, -d + T, -w + T, H, d - T), board(w - T, yl, -d + T, w, H, d - T));
// lid top: one sheet laid flat, so the engraving is unbroken
{ const g = extrude(rect(-w, -d, w, d), 0.1, 0.01).rotateX(-Math.PI / 2).translate(0, H - 0.1 + 0.002, 0); lid.add(mesh(clad(g), MATS)); }

body.add(panels());

/* ---------- metal ---------- */
const TH = 0.022;                          // plate thickness
function cornerShape(a, b, o) {            // quarter-round, as drawn. Corner at 0,0 going +x and -y
  const s = new THREE.Shape(); s.moveTo(-o, o); s.lineTo(a, o); s.lineTo(a, 0);
  s.bezierCurveTo(a, -b * 0.6, a * 0.6, -b, 0, -b); s.lineTo(-o, -b); s.closePath(); return s;
}
function tabShape(a, b, o) {               // the tab below the seam
  const s = new THREE.Shape(), k = a - 0.065; s.moveTo(-o, 0); s.lineTo(k, 0);
  s.bezierCurveTo(k + 0.085, -b * 0.18, k + 0.085, -b * 0.82, k, -b); s.lineTo(-o, -b); s.closePath(); return s;
}
const flip = g => { // mirrors x and keeps triangles facing out
  g.scale(-1, 1, 1); const i = g.index, q = i ? i.array : null, p = g.attributes.position;
  if (q) for (let k = 0; k < q.length; k += 3) [q[k], q[k + 2]] = [q[k + 2], q[k]];
  else for (const at of [p, g.attributes.normal, g.attributes.uv]) for (let k = 0; k < at.count; k += 3) for (let c = 0; c < at.itemSize; c++) {
    const A = at.array, a = k * at.itemSize + c, b = (k + 2) * at.itemSize + c; [A[a], A[b]] = [A[b], A[a]]; }
  return g;
};
function plates(group, shape, top, y) {
  const plate = o => extrude(shape(o), TH, 0.008, 4);
  for (const sx of [-1, 1]) for (const back of [0, 1]) {
    // front or back face
    let g = plate(TH); if (sx > 0 !== !!back) flip(g);
    if (back) g.rotateY(Math.PI);
    g.translate(sx * w, y, back ? -d - TH : d); if (back) g.translate(0, 0, TH);
    group.add(mesh(g, gold));
    // side face
    let h = plate(0); if ((sx > 0) === !!back) flip(h);
    h.rotateY(sx * Math.PI / 2).translate(sx * w, y, back ? -d : d); group.add(mesh(h, gold));
    if (top) { let t = plate(0); if (sx > 0) flip(t); t.rotateX(-Math.PI / 2); if (back) t.scale(1, 1, 1);
      if (back) { t = plate(0); if (sx < 0) flip(t); t.rotateX(-Math.PI / 2).rotateY(Math.PI); }
      t.translate(sx * w, H, back ? -d : d);
      group.add(mesh(t, gold)); }
  }
}
plates(lid, o => cornerShape(0.33, 0.3, o), false, H);
// top faces of the lid corners: same quarter-round, lying flat
for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
  const g = extrude(cornerShape(0.33, 0.3, 0), TH, 0.008, 4);   // lies in +x, -y
  if (sx * sz < 0) flip(g); g.rotateX(-Math.PI / 2);            // now +x (or -x), +z
  if (sz > 0) g.rotateY(Math.PI);                              // front corners point back into the lid
  g.translate(sx * w, H, sz * d); lid.add(mesh(g, gold));
}
plates(body, o => tabShape(0.335, 0.27, o), false, yb - 0.004);

// lock: ring, turning plug with a real keyhole
const lock = new THREE.Group(), plug = new THREE.Group(); lock.position.set(0, 0.942, d); body.add(lock); lock.add(plug);
{ const ring = new THREE.Shape().absarc(0, 0, 0.122, 0, Math.PI * 2), hole = new THREE.Path().absarc(0, 0, 0.096, 0, Math.PI * 2, true); ring.holes.push(hole);
  lock.add(mesh(extrude(ring, 0.105, 0.006, 4), goldDark));
  const disc = new THREE.Shape().absarc(0, 0, 0.099, 0, Math.PI * 2), key = new THREE.Path();
  key.absarc(0, 0.026, 0.04, -Math.PI * 0.36, Math.PI * 1.36, false);
  key.lineTo(-0.021, -0.07); key.quadraticCurveTo(0, -0.086, 0.021, -0.07); key.closePath(); disc.holes.push(key);
  plug.add(mesh(extrude(disc, 0.09, 0.007, 4), gold));
  const plugBack = mesh(new THREE.CircleGeometry(0.095, 40).translate(0, 0, 0.02), dark); plugBack.castShadow = false; plug.add(plugBack); }

// the drawn black line: solid shadow in the seam while the lid is down
const seam = new THREE.Mesh(new THREE.BoxGeometry(W - .024, GAP + .012, D - .024).translate(0, SEAM, 0), dark); body.add(seam);

// hinges
body.add(mesh(new THREE.CylinderGeometry(0.016, 0.016, W - .02, 12).rotateZ(Math.PI / 2).translate(0, SEAM, -d + .004), M.plain));
for (const x of [-1.05, 1.05]) {
  const barrel = mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.42, 24).rotateZ(Math.PI / 2).translate(x, SEAM, -d - 0.02), gold);
  const leaf = extrude(rect(x - .19, -d + .012, x + .19, -d + T - .012), 0.008, 0.002, 1);
  body.add(barrel, mesh(leaf.clone().rotateX(Math.PI / 2).translate(0, yb + .007, 0), gold));
  lid.add(mesh(leaf.rotateX(Math.PI / 2).translate(0, yl + .001, 0), gold));
}


/* ---------- floor shadow on white ---------- */
const floor = new THREE.Mesh(new THREE.PlaneGeometry(30, 30).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ color: 0x2a1610, opacity: 0.12, fog: false }));
floor.receiveShadow = true; floor.position.y = -0.004; scene.add(floor);
const blobC = document.createElement('canvas'); blobC.width = 256; blobC.height = 192;
{ const c = blobC.getContext('2d'), im = c.createImageData(256, 192);   // soft contact shadow under the box
  for (let y = 0; y < 192; y++) for (let x = 0; x < 256; x++) {
    const X = (x / 256 - .5) * 6.4, Z = (y / 192 - .5) * 4.8, q = Math.hypot(Math.max(Math.abs(X) - w + .12, 0), Math.max(Math.abs(Z) - d + .12, 0));
    const i = (y * 256 + x) * 4; im.data[i] = 42; im.data[i + 1] = 24; im.data[i + 2] = 18; im.data[i + 3] = 175 * Math.exp(-q * 5.2) * Math.max(0, 1 - q / 1.1); }
  c.putImageData(im, 0, 0); }
const blobT = new THREE.CanvasTexture(blobC); blobT.colorSpace = THREE.SRGBColorSpace;
const blob = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 4.8).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: blobT, transparent: true, fog: false, depthWrite: false, toneMapped: false }));
scene.add(blob);

/* ---------- pictures ---------- */
const softShadow = oval => {                // soft shadow behind each floating frame
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'), im = x.createImageData(128, 128);
  const side = v => 1 / (1 + Math.exp((Math.abs(v - 64) - 51) / 2.6));
  for (let j = 0; j < 128; j++) for (let i = 0; i < 128; i++) im.data.set([42, 24, 18, 85 * (oval ? side(64 + Math.hypot(i - 64, j - 64)) : side(i) * side(j))], (j * 128 + i) * 4);
  x.putImageData(im, 0, 0); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshBasicMaterial({ map: t, transparent: true, fog: false, depthWrite: false, toneMapped: false });
};
const frameMats = { front: M.front, plain: M.plain, gold, goldDark,
  mat: new THREE.MeshStandardMaterial({ color: 0xc9bfae, roughness: 0.95 }), paper: new THREE.MeshStandardMaterial({ color: 0xc2b295, roughness: 0.95 }),
  shadow: softShadow(false), shadowOval: softShadow(true),
  badge: new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.88, depthWrite: false, toneMapped: false }) };
const framesOnly = location.hash === '#frames';
const gallery = framesOnly ? null : createGallery({ scene, camera, renderer, M: frameMats, calm, wake: () => wake(),
  onNote: it => keep.note(it.id, it.note).catch(() => say('That caption could not be kept on this device.')),
  onShow: it => { unsure(); $('remove').hidden = !it?.mine; } });

/* ---------- animation: everything is a function of time ---------- */
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)), seg = (t, a, b) => clamp((t - a) / (b - a));
const ease = x => x * x * (3 - 2 * x), backOut = x => 1 + 2.7 * (x - 1) ** 3 + 1.7 * (x - 1) ** 2;
const LEN = { open: 3.1, close: 1.35 };
const state = { open: false, playing: null, t: 0, view: 0, yaw: -0.36, pitch: 0, tyaw: -0.36, tpitch: 0 };

/* ---------- opening: the carving is sketched on a blank page, turns to wood, then the view pulls back ---------- */
const DRAW = 6.5, REST = 0.6, WOOD = 2.8, PULL = 3.2;      // seconds: sketching, a pause, paper to wood, zooming out
const WOODEN = DRAW + REST + WOOD, PULLED = WOODEN + 0.25 + PULL;
const intro = { on: !framesOnly && !calm.matches, go: false, loaded: false, fast: false, t: 0, k: 0 };
// top-lines.webp (made by tools/lines.py): red is the line, green and blue say when the pen reaches that spot
const lines = new THREE.Texture(); lines.minFilter = lines.magFilter = THREE.LinearFilter; lines.generateMipmaps = false;
const sheet = new THREE.Mesh(new THREE.PlaneGeometry(80, 80).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
  transparent: true, depthTest: false, depthWrite: false,
  uniforms: { map: { value: lines }, drawn: { value: 0 }, paper: { value: 1 }, ink: { value: 1 },
    ground: { value: new THREE.Vector3(...GROUND) }, pen: { value: new THREE.Vector3(...INK) }, lid: { value: new THREE.Vector2(W, D) } },
  vertexShader: `uniform vec2 lid; varying vec2 at;
    void main() { at = vec2(position.x / lid.x + 0.5, 0.5 - position.z / lid.y); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `uniform sampler2D map; uniform float drawn, paper, ink; uniform vec3 ground, pen; varying vec2 at;
    void main() {
      float onLid = step(0.0, at.x) * step(at.x, 1.0) * step(0.0, at.y) * step(at.y, 1.0);
      vec3 s = texture2D(map, at).rgb;
      float when = (s.g * 65280.0 + s.b * 255.0) / 65535.0;
      float line = s.r * onLid * smoothstep(when, when + 0.006, drawn) * ink;
      float a = 1.0 - (1.0 - paper) * (1.0 - line);                       // a sheet of paper with the ink on top of it
      gl_FragColor = vec4((ground * paper * (1.0 - line) + pen * line) / max(a, 0.0001), a);
    }` }));
sheet.position.y = H + 0.002; sheet.renderOrder = 20; sheet.frustumCulled = false; sheet.visible = intro.on; scene.add(sheet);   // it lies on the lid, so the sketch sits exactly over the carving
const linesJob = intro.on ? loader.loadAsync('./assets/top-lines.webp').then(l => { lines.image = l.image; lines.needsUpdate = true; }) : Promise.resolve();
const stopOpening = () => { intro.on = false; sheet.visible = false; };

function pose(kind, t) {
  let turn, lift, shake = 0, hop = 0, squash = 0, rattle = 0, view;
  if (kind === 'open') {
    turn = backOut(seg(t, 0.05, 0.42));
    const s = seg(t, 0.5, 1.4); shake = s > 0 && s < 1 ? Math.sin(Math.PI * s) ** 0.7 * (0.45 + 0.75 * s) : 0;
    rattle = shake * Math.abs(Math.sin(t * 47)) * 0.035;
    squash = Math.sin(Math.PI * seg(t, 1.36, 1.62)) * 0.035;
    hop = Math.sin(Math.PI * seg(t, 1.6, 1.92)) * 0.1;
    const o = Math.max(0, t - 1.58);       // lid: a loose spring that swings past and settles
    lift = o <= 0 ? 0 : OPEN * (1 - Math.exp(-4.4 * o) * (Math.cos(6.2 * o) + 0.71 * Math.sin(6.2 * o)));
    if (o > 1.3) lift += (OPEN - lift) * ease(seg(o, 1.3, 1.52));
    view = ease(seg(t, 1.05, 2.05));
  } else {
    const k = seg(t, 0, 0.62), b = seg(t, 0.62, 0.86);
    lift = OPEN * (1 - k * k * k) + Math.sin(Math.PI * b) * 0.05 * (b > 0 ? 1 : 0);
    squash = Math.sin(Math.PI * seg(t, 0.6, 0.8)) * 0.02;
    turn = 1 - ease(seg(t, 0.92, 1.25)); view = 1 - ease(seg(t, 0.3, 1.3));
  }
  plug.rotation.z = -turn * Math.PI / 2;
  hinge.rotation.x = -(lift + rattle);
  seam.visible = lift + rattle < 0.004;
  box.position.set(Math.sin(t * 58) * 0.022 * shake, hop + Math.abs(Math.sin(t * 41)) * 0.02 * shake, 0);
  box.rotation.set(0, Math.sin(t * 36 + 1) * 0.014 * shake, Math.sin(t * 51) * 0.016 * shake);
  box.scale.set(1 + squash * 0.5, 1 - squash, 1 + squash * 0.5);
  blob.material.opacity = 1 - hop * 3;
  state.view = view;
}

const tallAt = a => Math.max(3.75, 2.75 / a);   // half the height in view once the pictures are out
// Keeps everything in view at any window shape. v: lid open, g: pictures out.
// k is the opening: 0 looks straight down at the lid so it fills the window, 1 is the usual view.
function aim(cam, v, g, turn, tilt, k = 1) {
  const a = innerWidth / innerHeight, tan = Math.tan(cam.fov * Math.PI / 360), mix = (p, q) => p + (q - p) * g;
  const tall = tallAt(a);
  const needH = mix(Math.max(2.45 / a, 1.8 + 0.72 * v), tall), ty = mix(0.93 + 0.72 * v, tall - 0.75);
  let dist = needH / tan + 1.2, el = mix(0.33 + 0.1 * v, 0.24) + tilt, yaw = turn * (1 - 0.35 * v) * (1 - 0.55 * g), cy = ty, look = ty - (innerHeight < 600 ? 0.05 : 0.12);
  cam.up.set(0, 1, 0);
  if (k < 1) {
    const side = a < 0.8, top = H + 0.002, into = (p, q) => p + (q - p) * k;      // on a tall phone the lid lies sideways, to fill the screen
    const cover = (side ? Math.min(W / 2, D / 2 / a) : Math.min(D / 2, W / 2 / a)) / tan * (0.9 + 0.07 * clamp(intro.t / WOODEN));   // drifting back a little as it is drawn
    dist = into(cover, dist); el = into(Math.PI / 2, el); yaw *= k; cy = into(top, cy); look = into(top, look);
    side ? cam.up.set(1 - k, k, 0) : cam.up.set(0, k, k - 1); cam.up.normalize();
  }
  cam.position.set(Math.sin(yaw) * Math.cos(el) * dist, cy + Math.sin(el) * dist, Math.cos(yaw) * Math.cos(el) * dist);
  cam.lookAt(0, look, 0);
}
const out = () => gallery ? ease(seg(gallery.t, 0, 1.7)) : 0;
function frame() {                          // the camera swings round and dips low while the pictures whirl up
  const p = gallery ? gallery.t / gallery.TOTAL : 0, sweep = Math.sin(Math.PI * p) ** 1.5 * (calm.matches ? 0 : 1);
  aim(camera, state.view, out(), state.yaw + sweep * 1.5, state.pitch - sweep * 0.13, intro.on ? intro.k : 1);
  if (gallery) { const d0 = camera.position.length(); scene.fog.near = d0 + 1.8; scene.fog.far = d0 + 10; }   // far pictures fade towards the white page
}
const arrange = () => gallery.layout(tallAt(innerWidth / innerHeight));
function draw() { if (!framesOnly) frame(); renderer.render(scene, camera); }

// The little instructions under the box. They step aside while things move or a picture is open.
const touch = matchMedia('(hover: none)');
let told = '', toldUntil = 0, adding = false;
// A short message in place of the instructions, for a few seconds (0 = until the next one).
function say(text, ms = 6000) { told = text; toldUntil = ms ? performance.now() + ms : Infinity; $('status').textContent = text; wake(); if (ms) setTimeout(wake, ms + 60); }
function hint() {
  const el = $('hint'), moving = intro.on || !!state.playing || !gallery || !!gallery.dir, off = moving || gallery.focus >= 0;
  const news = told && performance.now() < toldUntil && !intro.on && gallery?.focus < 0 ? told : '';
  $('add').classList.toggle('off', off || adding);
  $('name').classList.toggle('off', intro.on || !gallery);
  if (gallery) {                            // beside the title: how many there are, or which one you are on
    const n = gallery.items.length, tally = state.open && !moving ? `${(gallery.focus >= 0 ? gallery.focus : gallery.front()) + 1} of ${n}` : `${n} memories`;
    if ($('tally').textContent !== tally) $('tally').textContent = tally;
  }
  el.classList.toggle('off', off && !news); $('mode').hidden = off || !state.open; if (off && !news) return;
  const shut = touch.matches ? 'Tap the box to close it.' : 'Click the box to close it.';
  const text = news || (state.open ? (gallery.auto ? 'The photos play by themselves. ' : touch.matches ? 'Swipe to view photos. ' : 'Scroll to view photos. ') + shut
    : touch.matches ? 'Tap to open the box' : 'Click to open the box');
  if (el.textContent !== text) el.textContent = text;
}

let last = 0, running = false;
function tick(now) {
  const dt = Math.min(0.05, Math.max(0, (now - last) / 1000)); last = now;
  let busy = false;
  if (intro.on) {                           // the opening runs on its own clock, and waits for the box to load before turning to wood
    if (intro.go) intro.t = Math.min(intro.t + dt * (intro.fast ? 8 : 1), intro.loaded ? PULLED : DRAW + REST);
    const u = sheet.material.uniforms, wood = seg(intro.t, DRAW + REST, WOODEN), e = seg(intro.t, WOODEN + 0.25, PULLED);
    u.drawn.value = clamp(intro.t / DRAW) * 1.01; u.paper.value = 1 - ease(seg(wood, 0, 0.8)); u.ink.value = 1 - ease(seg(wood, 0.4, 1));
    intro.k = e * e * e * (e * (6 * e - 15) + 10);
    if (intro.t >= PULLED) stopOpening();
    busy = true;
  }
  if (state.playing) {
    renderer.shadowMap.needsUpdate = true; state.t += dt; const kind = state.playing;
    if (state.t >= LEN[kind]) { state.playing = null; state.open = kind === 'open'; pose(kind, LEN[kind]); if (!state.open || !gallery) settled(); } else { pose(kind, state.t); busy = true; }
  }
  const f = 1 - Math.exp(-dt * 11);
  state.yaw += (state.tyaw - state.yaw) * f; state.pitch += (state.tpitch - state.pitch) * f;
  if (Math.abs(state.tyaw - state.yaw) + Math.abs(state.tpitch - state.pitch) > 0.0005) busy = true;
  frame();                                  // pictures follow the camera, so aim it first
  if (gallery) {
    if (state.playing === 'open' && state.t > 1.95 && !gallery.t) gallery.dir = 1;
    if (gallery.dir > 0) {                  // the box rumbles while they rush out
      const k = 1 - seg(gallery.t, 0.9, 1.7); box.position.x = Math.sin(gallery.t * 61) * 0.02 * k; box.rotation.z = Math.sin(gallery.t * 47) * 0.007 * k;
    }
    gallery.peek = !seam.visible; gallery.carry.copy(box.position);
    const was = gallery.dir; if (gallery.update(dt)) busy = true;
    if (was < 0 && gallery.t === 0) { state.playing = 'close'; state.t = 0; busy = true; }
    if (was > 0 && !gallery.dir) settled();
    frame();
  }
  draw(); hint();
  if (busy) requestAnimationFrame(tick); else running = false;
}
const wake = () => { if (!running) { running = true; last = performance.now(); requestAnimationFrame(tick); } };
function settled() {
  $('browse').hidden = !state.open;
  button.textContent = state.open ? 'Close the memory box' : 'Open the memory box';
  dispatchEvent(new CustomEvent(state.open ? 'box-opened' : 'box-closed'));   // the photos will listen for this
}
function toggle() {
  if (intro.on) { intro.fast = true; return; }   // a click during the opening hurries it along
  if (state.playing || gallery?.dir) return;
  const kind = state.open ? 'close' : 'open';
  if (calm.matches) { state.open = !state.open; pose(kind, LEN[kind]); gallery.t = state.open ? gallery.TOTAL : 0; state.tyaw = state.open ? 0 : -0.36; settled(); wake(); return; }
  state.tpitch = 0; state.tyaw = state.open ? -0.36 : 0;
  if (state.open) { gallery.show(-1); gallery.dir = -1; wake(); return; }   // pictures go in first, then the lid shuts
  state.playing = kind; state.t = 0; wake();
}

/* ---------- input ---------- */
const ray = new THREE.Raycaster(), pt = new THREE.Vector2();
const over = e => { pt.set(e.clientX / innerWidth * 2 - 1, 1 - e.clientY / innerHeight * 2); ray.setFromCamera(pt, camera); return ray.intersectObject(box, true).length > 0; };
let grab = null;
canvas.addEventListener('pointerdown', e => { if (!gallery) return; if (intro.on) { intro.fast = true; return; } const typing = document.activeElement === $('caption'); if (typing) $('caption').blur();   // a tap outside the caption only finishes the typing
  grab = { x: e.clientX, y: e.clientY, yaw: state.tyaw, pitch: state.tpitch, moved: false, lx: e.clientX, lt: e.timeStamp, v: 0, typing }; gallery.held = true; canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointermove', e => { if (!gallery || intro.on) return;
  if (!grab) {
    if (e.pointerType !== 'mouse') return;
    const onBox = over(e), it = gallery.hit(ray); const h = it ? it.i : -1; if (h !== gallery.hover) { gallery.hover = h; wake(); }
    canvas.style.cursor = gallery.focus >= 0 || it || onBox ? 'pointer' : 'grab'; return;
  }
  if (gallery.focus >= 0) return;
  const dx = e.clientX - grab.x, dy = e.clientY - grab.y;
  if (!grab.moved && Math.hypot(dx, dy) < 7) return;
  grab.moved = true; canvas.style.cursor = 'grabbing';
  if (gallery.t) {                          // pictures out: dragging spins the ring
    const step = e.clientX - grab.lx, ms = Math.max(1, e.timeStamp - grab.lt); grab.v = grab.v * 0.6 + step / ms * 0.4; grab.lx = e.clientX; grab.lt = e.timeStamp;
    gallery.hover = -1; gallery.turnPx(step); return;
  }
  state.tyaw = clamp(grab.yaw - dx * 0.006, -1.35, 1.35); state.tpitch = clamp(grab.pitch + dy * 0.004, -0.2, 0.75); wake();
});
canvas.addEventListener('pointerup', e => {
  const g = grab; grab = null; gallery.held = false; if (!g) return;
  if (gallery.focus >= 0) {                 // swipe for the next picture, tap a video to pause, tap anywhere else to put it back
    if (g.typing) return;
    const dx = e.clientX - g.x; if (Math.abs(dx) > 50) return gallery.step(dx < 0 ? 1 : -1);
    over(e); const it = gallery.hit(ray); if (it?.i === gallery.focus) { gallery.playPause(); return; }
    gallery.show(-1); return;
  }
  if (g.moved) { if (gallery.t && e.timeStamp - g.lt < 80) gallery.turnPx(clamp(g.v, -2, 2) * 150); wake(); return; }   // let go mid-swipe and it keeps going
  const onBox = over(e), it = gallery.hit(ray);
  // the first click brings a picture forward, the next opens it
  if (it) { gallery.hover = -1; it.i === gallery.front() ? gallery.show(it.i) : gallery.bring(it.i); } else if (onBox) toggle();
});
addEventListener('keydown', e => {
  if (e.target instanceof HTMLInputElement) return;
  if (intro.on) { if (['Enter', ' ', 'Escape'].includes(e.key)) intro.fast = true; return; }
  if (!gallery || !state.open || gallery.dir) return;
  const way = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
  if (way) gallery.focus < 0 ? gallery.turn(way) : gallery.step(way);
  else if (e.key === 'Enter' && gallery.focus < 0 && document.activeElement === document.body) gallery.show(gallery.front());
  else if (e.key === 'Escape') gallery.show(-1);
});
$('browse').addEventListener('click', () => { gallery.show(gallery.front()); $('next').focus(); });
canvas.addEventListener('pointercancel', () => { grab = null; if (gallery) gallery.held = false; });
canvas.addEventListener('pointerleave', () => { if (gallery && gallery.hover >= 0) { gallery.hover = -1; wake(); } });
// Scrolling moves one picture at a time, however hard you scroll, with a short rest between pictures.
const NOTCH = 50, WAIT = 480; let rolled = 0, rolledAt = 0, steppedAt = 0;
canvas.addEventListener('wheel', e => {
  if (!gallery?.t) return; e.preventDefault(); if (gallery.focus >= 0) return;
  const px = (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? innerHeight : 1);
  if (e.timeStamp - rolledAt > 250 || px * rolled < 0) rolled = 0;       // a new scroll, or a change of direction, starts again
  rolledAt = e.timeStamp; rolled = clamp(rolled + px, -NOTCH, NOTCH);
  if (Math.abs(rolled) < NOTCH || e.timeStamp - steppedAt < WAIT) return;
  gallery.hover = -1; gallery.turn(Math.sign(rolled)); rolled = 0; steppedAt = e.timeStamp;
}, { passive: false });
button.addEventListener('click', toggle);

// Auto: the ring moves on by itself. Scroll: it waits for you. The choice is remembered on this device.
function setMode(auto, keep) {
  gallery.setAuto(auto); $('auto').setAttribute('aria-pressed', auto); $('manual').setAttribute('aria-pressed', !auto); hint();
  if (keep) try { localStorage.setItem('memory-box-mode', auto ? 'auto' : 'scroll'); } catch {}
}
if (gallery) {
  let saved = null; try { saved = localStorage.getItem('memory-box-mode'); } catch {}
  setMode(saved ? saved === 'auto' : !calm.matches, false);
  $('auto').onclick = () => setMode(true, true); $('manual').onclick = () => setMode(false, true);
}

/* ---------- adding photos and videos, and taking them out again ---------- */
const until = ok => new Promise(r => { (function look() { ok() ? r() : setTimeout(look, 120); })(); });
const many = (n, one, more) => `${n} ${n === 1 ? one : more}`;
async function addFiles(picked) {
  if (!gallery || adding) return;
  const list = [...picked].filter(f => /^(image|video)\//.test(f.type) || /\.(heic|heif|jpe?g|png|webp|gif|mov|mp4|m4v)$/i.test(f.name));
  if (!list.length) return say('Only photos and videos can go in the box.');
  adding = true; intro.fast = true; say(`Adding ${many(list.length, 'memory', 'memories')}…`, 0);
  const made = [], mine = gallery.items.filter(it => it.mine).length; let lost = 0, big = 0, loose = 0;
  for (const f of list) {
    try { const rec = await prepare(f, mine + made.length); await keep.add(rec).catch(() => { loose++; }); made.push(memory(rec)); }
    catch (e) { e.message === 'big' ? big++ : lost++; }
  }
  if (made.length) {
    await until(() => !intro.on && !state.playing && !gallery.dir);
    gallery.show(-1); await gallery.add(made);
    if (!state.open) toggle();
    navigator.storage?.persist?.().catch(() => {});       // asks the browser not to clear them when space runs low
  }
  adding = false;
  const parts = [];
  if (made.length) parts.push(`${many(made.length, 'memory', 'memories')} added. ` + (loose ? 'This browser could not keep everything, so some will be gone when the page closes.' : 'Kept on this device only.'));
  if (big) parts.push(`${many(big, 'video is', 'videos are')} too big for the box (over 200 MB).`);
  if (lost) parts.push(`${many(lost, 'file', 'files')} could not be opened.`);
  say(parts.join(' '), 9000);
}
let sure = 0;                               // Remove asks twice
const unsure = () => { clearTimeout(sure); sure = 0; $('remove').textContent = 'Remove'; };
if (gallery) {
  $('add').onclick = () => $('files').click();
  $('files').onchange = e => { addFiles(e.target.files); e.target.value = ''; };
  addEventListener('dragover', e => { if ([...e.dataTransfer?.types ?? []].includes('Files')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
  addEventListener('drop', e => { if (!e.dataTransfer?.files.length) return; e.preventDefault(); addFiles(e.dataTransfer.files); });
  $('remove').onclick = () => {
    const it = gallery.items[gallery.focus]; if (!it?.mine) return;
    if (!sure) { $('remove').textContent = touch.matches ? 'Tap again to remove' : 'Click again to remove'; sure = setTimeout(unsure, 4000); return; }
    unsure(); gallery.remove(it); keep.remove(it.id).catch(() => {}); say('Taken out of the box.');
  };
  // whatever was added on this device before, and the captions
  Promise.all([keep.added().catch(() => []), keep.notes().catch(() => [])]).then(async ([added, notes]) => {
    if (added.length) await gallery.add(added.sort((a, b) => a.at - b.at).map(memory), true);
    const by = new Map(notes.map(n => [n.id, n.text])); for (const it of gallery.items) if (by.has(it.id)) it.note = by.get(it.id);
    wake();
  });
  // on a phone the keyboard covers the bottom of the page, so the caption rides up above it
  const vv = window.visualViewport, cap = $('caption');
  if (vv) { const lift = () => { $('viewer').style.translate = `0 ${document.activeElement === cap ? -Math.max(0, innerHeight - vv.height - vv.offsetTop) : 0}px`; };
    for (const k of ['resize', 'scroll']) vv.addEventListener(k, lift); for (const k of ['focus', 'blur']) cap.addEventListener(k, lift); }
}

function size() { renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.shadowMap.needsUpdate = true; if (gallery) arrange(); wake(); }
addEventListener('resize', size);

if (intro.on) {                             // the page stays blank, and the drawing starts as soon as its lines arrive
  document.documentElement.classList.add('ready');
  linesJob.then(() => { pose('close', LEN.close); intro.go = true; size(); })
    .catch(() => { stopOpening(); if (!intro.loaded) document.documentElement.classList.remove('ready'); wake(); });
}
Promise.all(jobs).then(() => {
  document.documentElement.classList.add('ready'); intro.loaded = true;
  if (framesOnly) { box.visible = blob.visible = floor.visible = false; running = true; button.hidden = true; size(); showcase({ scene, camera, renderer, M: frameMats, draw }); return; }
  pose('close', LEN.close); size(); gallery.load().catch(() => {});
  window.__box = { pose, state, draw, LEN, gallery, tick, wake, toggle, intro, addFiles, keep };
}).catch(e => { console.error(e); stopOpening(); canvas.style.display = 'none'; document.documentElement.classList.remove('ready'); $('wait').textContent = 'The box could not load. Please refresh the page.'; });

// Once it is on a web address this lets the box be added to a phone's home screen and open without a connection.
if ('serviceWorker' in navigator && !framesOnly) navigator.serviceWorker.register('./sw.js').catch(() => {});
