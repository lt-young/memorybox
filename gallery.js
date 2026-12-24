import * as THREE from 'three';
import { memories } from './memories.js';
import { buildFrame, STYLES } from './frames.js';

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)), seg = (t, a, b) => clamp((t - a) / (b - a));
const ease = x => x * x * (3 - 2 * x), TAU = Math.PI * 2;
const BURST = 1.25, FLY = 2.1;               // seconds: from first to last picture leaving, and each one's flight
const HOLD = 4000;                           // milliseconds each picture stays zoomed in before the ring moves on
const $ = id => document.getElementById(id);
// Where a picture's files are. The ones that came with the box sit in media/; added ones bring their own.
const files = m => m.urls ?? { small: `./media/${m.id}-s.webp`, full: `./media/${m.id}.webp`, clip: `./media/${m.id}.mp4` };

export function createGallery({ scene, camera, renderer, M, calm, wake, onNote, onShow }) {
  const loader = new THREE.TextureLoader(), root = new THREE.Group(); root.visible = false; scene.add(root);
  const fetchTex = url => loader.loadAsync(url).then(t => { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; renderer.initTexture(t); return t; });
  const show = (it, tex) => { const m = it.photo.material; m.map = tex; m.color.set(0xffffff); m.needsUpdate = true; wake(); };

  const items = []; let STEP = TAU, TOTAL = FLY, made = 0;
  function make(m) {
    const it = { ...m, ...buildFrame(m.frame, m.aspect, M), seed: made++, f: 0, hover: 0, slip: 0, rise: 0, born: 1, note: m.note ?? '' };
    it.rnd = (Math.sin(it.seed * 12.9898) * 43758.5453) % 1;     // -1 to 1, the same every time
    if (m.video) { it.badge = new THREE.Mesh(new THREE.ShapeGeometry(play()), M.badge); it.badge.position.z = 0.05; it.photo.add(it.badge); }
    it.group.traverse(o => { o.userData.item = it; }); return it;
  }
  // Numbers the pictures: who leaves the box first, and where each one lies in the pile inside it.
  function order() {
    const n = items.length, layers = Math.ceil(n / 6), lift = Math.min(0.135, 0.56 / Math.max(1, layers - 1)); STEP = TAU / n;
    items.forEach((it, i) => {
      it.i = i; it.start = BURST * (i / n) ** 0.65;           // one, two, then all in a rush
      // lying flat in loose layers, first one out on top
      const k = n - 1 - i, layer = Math.floor(k / 6), cell = k % 6, j = v => { const w = Math.sin((it.seed + 1) * v) * 9973.13; return w - Math.floor(w) - 0.5; };
      it.pile = { pos: new THREE.Vector3((cell % 3 - 1) * 1.08 + j(3.1) * 0.24, 0.25 + layer * lift + cell * 0.004, (cell < 3 ? -0.52 : 0.52) + j(5.7) * 0.18), s: 0.98 / Math.max(it.w, it.h),
        quat: new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2 + j(7.3) * 0.16, j(2.9) * 0.16, j(9.1) * 0.8)) };
    });
    TOTAL = G.TOTAL = items[n - 1].start + FLY;
    if (G.ring) G.layout(G.tall);
  }
  function play() { const s = new THREE.Shape(); s.absarc(0, 0, 0.17, 0, Math.PI * 2); const p = new THREE.Path(); p.moveTo(-0.05, -0.085); p.lineTo(-0.05, 0.085); p.lineTo(0.095, 0); p.closePath(); s.holes.push(p); return s; }
  const thumb = it => it.thumbJob ??= fetchTex(files(it).small).then(t => { it.thumb = t; if (!it.full && !it.vidTex) show(it, t); });
  const load = () => Promise.all(items.map(thumb));

  const veil = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, toneMapped: false }));
  veil.material.color.copy(scene.fog.color); veil.renderOrder = 10; veil.visible = false; scene.add(veil);   // the same colour as the page

  // spin: how far the ring has turned. goal: where it is heading.
  const G = { items, t: 0, dir: 0, focus: -1, hover: -1, TOTAL, spin: 0, vel: 0, goal: 0, held: false, ring: null, tall: 0, spot: 0, lead: -1, auto: true, peek: false, carry: new THREE.Vector3() };   // peek: the lid is off the box, so the pile shows
  for (const m of memories) { const it = make(m); items.push(it); root.add(it.group); } order();

  /* The pictures circle the box in staggered rows. tall: half the height in view. */
  G.layout = tall => {
    G.tall = tall; measure();
    const wide = tall * innerWidth / innerHeight, phone = innerWidth < innerHeight * 1.05;
    G.ring = phone ? { r: Math.max(2.5, Math.min(4, wide - 0.25)), rows: 3, y: 4.3, gap: Math.min(2.3, (tall * 2 - 6.4) / 2.2), size: 1.6 }
      : { r: Math.max(3.4, Math.min(5.4, wide - 1.25)), rows: 2, y: 3.2, gap: 1.85, size: 1.6 };
    for (const it of items) { it.y = G.ring.y + (it.i % G.ring.rows) * G.ring.gap; it.size = G.ring.size * Math.min(1 / it.w, 1 / it.h); }
  };
  const wrap = a => { a = ((a % TAU) + TAU) % TAU; return a > Math.PI ? a - TAU : a; };
  const facing = (i, at = G.goal) => wrap(i * STEP + at);       // 0 = at the front
  G.front = (at = G.goal) => ((Math.round(-at / STEP) % items.length) + items.length) % items.length;
  let snapping, cycling;
  const snap = () => { G.goal = Math.round(G.goal / STEP) * STEP; wake(); };
  // After a pause the ring moves on by itself, unless someone is holding, pointing or looking closer.
  const cycle = () => { clearTimeout(cycling); if (!G.auto) return;
    cycling = setTimeout(() => { if (G.t === TOTAL && !G.dir && !G.held && G.focus < 0 && G.hover < 0 && !document.hidden) { snap(); G.goal -= STEP; wake(); } cycle(); }, HOLD); };
  G.setAuto = on => { G.auto = on; cycle(); };   // Auto: it moves on by itself. Otherwise it waits for you.
  G.turn = steps => { G.goal -= steps * STEP; clearTimeout(snapping); snapping = setTimeout(snap, 170); cycle(); wake(); };
  G.turnPx = px => G.turn(-px / Math.min(innerWidth, 900) * 3);
  G.bring = i => { snap(); G.goal -= facing(i); cycle(); wake(); };

  // The full-size file is only kept for the picture at the front.
  function sharpen(it, yes) {
    it.want = yes;
    if (!yes) { if (it.full) { if (it.thumb) show(it, it.thumb); it.full.dispose(); it.full = null; } return; }
    if (it.full || it.loading) return; it.loading = true;
    fetchTex(files(it).full).then(t => { it.loading = false; if (!it.want || it.gone) return t.dispose(); it.full = t; if (!it.vidTex) show(it, t); }).catch(() => { it.loading = false; });
  }

  /* ---------- looking at one picture ---------- */
  const bar = $('viewer'), count = $('count'), playBtn = $('play'), cap = $('caption'), tag = $('tag');
  let room = 136;                             // the space the caption and buttons take under an open picture
  function measure() { if (!bar.hidden) room = bar.offsetHeight + parseFloat(getComputedStyle(bar).bottom) + 28; }
  function leave(it) {
    if (it.vid) { it.vid.pause(); it.vidTex?.dispose(); it.vid.removeAttribute('src'); it.vid.load(); it.vid = it.vidTex = null; it.badge.visible = true; }
    it.token = null; const t = it.full ?? it.thumb; if (t) show(it, t); if (it.i !== G.lead) sharpen(it, false);
  }
  G.show = i => {
    const n = items.length, old = items[G.focus]; i = i < 0 ? -1 : i % n;
    if (i === G.focus || (i >= 0 && G.t < TOTAL)) return;
    if (old) leave(old);
    G.focus = i; bar.hidden = i < 0; const it = items[i]; wake(); onShow?.(it);
    if (!it) return;
    cap.value = it.note; measure();
    G.bring(i);                               // the ring turns with you, so it goes back to the front
    count.textContent = `${it.video ? 'Video' : 'Photo'}, ${i + 1} of ${n}${it.note ? '. ' + it.note : ''}`; playBtn.hidden = !it.video;
    const token = it.token = {};
    if (it.video) {
      const v = it.vid = document.createElement('video'); v.src = files(it).clip; v.playsInline = true; v.loop = true;
      v.onplay = v.onpause = () => { if (it.vid !== v) return; playBtn.textContent = v.paused ? 'Play' : 'Pause'; it.badge.visible = v.paused; wake(); };
      v.addEventListener('loadeddata', () => { if (it.token !== token) return; it.vidTex = new THREE.VideoTexture(v); it.vidTex.colorSpace = THREE.SRGBColorSpace; show(it, it.vidTex); }, { once: true });
      playBtn.textContent = 'Play'; v.play().catch(() => { it.badge.visible = true; });
    } else sharpen(it, true);
  };
  G.step = d => G.show((G.focus + d + items.length) % items.length);
  G.playPause = () => { const v = items[G.focus]?.vid; if (v) v.paused ? v.play() : v.pause(); };
  $('prev').onclick = () => G.step(-1); $('next').onclick = () => G.step(1); $('back').onclick = () => G.show(-1); playBtn.onclick = G.playPause;

  /* ---------- captions ---------- */
  // Under an open picture the caption can be typed. It is saved when you press Return or move on.
  cap.addEventListener('change', () => {
    const it = items[G.focus], text = cap.value.replace(/\s+/g, ' ').trim(); cap.value = text;
    if (!it || text === it.note) return; it.note = text; onNote?.(it); wake();
  });
  cap.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') cap.blur(); else if (e.key === 'Escape') { cap.value = items[G.focus]?.note ?? ''; cap.blur(); } });
  // In the ring, the picture at the front wears its caption as a small paper label under the frame.
  let tagOn = '0';
  function label(it, lit) {
    const on = it?.note && G.focus < 0 ? lit : 0, o = on.toFixed(2);
    if (on > 0) {
      if (tag.textContent !== it.note) tag.textContent = it.note;
      const H = innerHeight, W = innerWidth, tall = it.h * Math.min(H * 0.56 / it.h, W * 0.84 / it.w, H * 0.66 / it.w);
      tag.style.translate = `0 ${Math.round(H * 0.425 + tall / 2 + 10)}px`;
    }
    if (o !== tagOn) tag.style.opacity = tagOn = o;
  }

  /* ---------- adding and removing ---------- */
  // Number the pictures again, keeping the same one at the front and letting the rest glide to their new places.
  function reorder(change) {
    const was = items.map(it => [it, facing(it.i, G.spin), it.y]), all = G.t > 0 && G.t === TOTAL;
    const f = G.front(G.spin), front = items[f], lead = items[G.lead], open = items[G.focus];
    change(); order();
    G.spin = G.goal = -(items.includes(front) ? front.i : Math.min(f, items.length - 1)) * STEP; G.vel = 0; if (all) G.t = TOTAL;
    G.lead = items.indexOf(lead); G.focus = items.indexOf(open); G.hover = -1;
    for (const [it, face, y] of was) if (!calm.matches && G.t > 0 && items.includes(it)) { it.slip = wrap(face - facing(it.i, G.spin)); it.rise = y - it.y; }
    cycle(); wake();
  }
  // New pictures join at the end of the ring. If the box is open they fly up out of it, and the ring turns to the first of them.
  G.add = async (list, quiet) => {
    const fresh = list.map(make); await Promise.all(fresh.map(it => thumb(it).catch(() => {})));
    const out = G.t > 0; reorder(() => { for (const it of fresh) { items.push(it); root.add(it.group); } });
    if (quiet) return fresh;
    if (out) {
      if (!calm.matches) fresh.forEach((it, j) => { it.born = -Math.min(j, 12) * 0.18; }); G.bring(fresh[0].i);
      clearTimeout(cycling); if (G.auto) cycling = setTimeout(cycle, (1 + Math.min(fresh.length, 12) * 0.18) * FLY * 1000);   // the ring waits for them to arrive before moving on
    }
    else G.spin = G.goal = -fresh[0].i * STEP;
    return fresh;
  };
  G.remove = it => {
    if (!items.includes(it) || items.length < 2) return;
    if (G.focus === it.i) G.show(-1);
    reorder(() => items.splice(it.i, 1));
    it.gone = true; root.remove(it.group); it.group.traverse(o => o.geometry?.dispose()); it.photo.material.dispose(); it.thumb?.dispose(); it.full?.dispose();
    if (it.urls) for (const u of Object.values(it.urls)) if (u) URL.revokeObjectURL(u);
  };

  /* ---------- per frame ---------- */
  const a = new THREE.Vector3(), a2 = new THREE.Vector3(), q = new THREE.Quaternion(), zAxis = new THREE.Vector3(0, 0, 1), fwd = new THREE.Vector3(), up = new THREE.Vector3();
  const yAxis = new THREE.Vector3(0, 1, 0);
  G.update = dt => {
    let busy = false;
    if (G.dir) { G.t = clamp(G.t + dt * G.dir * (G.dir < 0 ? 1.9 : 1), 0, TOTAL); busy = true; if (G.dir < 0 ? G.t === 0 : G.t === TOTAL) { G.dir = 0; if (G.t) cycle(); } }
    root.visible = G.t > 0 || G.peek; if (!root.visible) { veil.visible = false; label(null, 0); return busy; }
    const k = calm.matches ? 1 : 1 - Math.exp(-dt * 9), H = innerHeight, W = innerWidth, D = 4, wpp = 2 * D * Math.tan(camera.fov * Math.PI / 360) / H;
    fwd.set(0, 0, -1).applyQuaternion(camera.quaternion); up.set(0, 1, 0).applyQuaternion(camera.quaternion);
    // the ring turns on a soft spring, so it glides off and settles
    const gap = G.goal - G.spin;
    if (calm.matches) { G.spin = G.goal; G.vel = 0; } else for (let n = 4, h = dt / 4; n--;) { G.vel += ((G.goal - G.spin) * 24 - G.vel * 8.8) * h; G.spin += G.vel * h; }
    if (Math.abs(gap) + Math.abs(G.vel) > 0.0006) busy = true; else { G.spin = G.goal; G.vel = 0; }
    const want = G.t === TOTAL ? 1 : 0; G.spot += (want - G.spot) * (calm.matches ? 1 : 1 - Math.exp(-dt * (want ? 4 : 12))); if (Math.abs(want - G.spot) < 0.002) G.spot = want; else busy = true;
    if (want && Math.abs(gap) < STEP * 0.3) { const f = G.front(G.spin); if (f !== G.lead) { if (G.lead >= 0 && G.lead !== G.focus) sharpen(items[G.lead], false); G.lead = f; } if (!items[f].full) sharpen(items[f], true); }
    let top = 0, leadLit = 0;
    for (const it of items) {
      if (it.born < 1) { it.born = calm.matches ? 1 : it.born + dt / FLY; busy = true; }           // a new picture, on its way out of the box
      if (it.slip || it.rise) { const d = Math.exp(-dt * 6); it.slip *= d; it.rise *= d; if (Math.abs(it.slip) + Math.abs(it.rise) < 0.002) it.slip = it.rise = 0; else busy = true; }
      const u = Math.min(seg(G.t, it.start, it.start + FLY), clamp(it.born)), g = it.group, away = ease(seg(u, 0, 0.32));   // 0 = in the pile, 1 = in the air
      const near = it.i === G.focus ? 1 : 0, over = it.i === G.hover && G.focus < 0 ? 1 : 0;
      it.f += (near - it.f) * k; if (Math.abs(near - it.f) < 0.002) it.f = near; else busy = true;
      it.hover += (over - it.hover) * k; if (Math.abs(over - it.hover) < 0.01) it.hover = over; else busy = true;
      // whirlwind: up in a tight column, flung wide past the ring, then drawn in to its place
      const e = 1 - (1 - u) ** 3, left = 1 - e, swell = Math.sin(Math.PI * u);
      const face = wrap(facing(it.i, G.spin) + it.slip), off = Math.abs(face), lit = ease(clamp(1 - off / (STEP * 0.95))) * G.spot * ease(seg(u, 0.55, 1));    // lit: how much this one is zoomed in
      if (it.i === G.lead) leadLit = lit;
      const part = Math.sign(face) * 0.26 * G.spot * clamp(off / STEP) * (1 - off / Math.PI);                         // neighbours make room for it
      const ang = face + part - left * (TAU * 1.4 + it.i * 2.4), r = G.ring.r * ease(seg(u, 0.06, 0.8)) * (1 + 0.3 * swell);
      g.position.set(Math.sin(ang) * r, 0.7 + (it.y + it.rise - 0.7) * e + Math.sin(Math.PI * u ** 0.7) * (1.1 + 0.6 * it.rnd), Math.cos(ang) * r);
      g.quaternion.copy(camera.quaternion).multiply(q.setFromAxisAngle(yAxis, Math.sin(ang) * 0.6 * e + Math.sin((1 - u) * 11 + it.i) * 0.95 * (1 - u)))
        .multiply(q.setFromAxisAngle(zAxis, it.rnd * 0.045 + left * it.rnd * 7));
      g.scale.setScalar(it.size * (0.84 + 0.16 * Math.cos(ang)) * (1 + it.hover * 0.08 * (1 - lit)));
      if (away < 1) {
        a.copy(it.pile.pos).add(G.carry); g.position.lerpVectors(a, a2.copy(g.position), away);
        g.quaternion.slerpQuaternions(it.pile.quat, q.copy(g.quaternion), away); g.scale.setScalar(it.pile.s + (g.scale.x - it.pile.s) * ease(seg(u, 0, 0.45)));
      } else if (u < 0.45) g.scale.setScalar(it.pile.s + (g.scale.x - it.pile.s) * ease(seg(u, 0, 0.45)));
      if (it.photo.material.map) it.photo.material.color.setScalar(0.74 + 0.26 * away);   // a little shade inside the box
      if (lit > 0) {                          // swoop forward to the middle of the window
        const far = Math.max(3, camera.position.length() - G.ring.r - 4), px = 2 * far * Math.tan(camera.fov * Math.PI / 360) / H;
        a.copy(camera.position).addScaledVector(fwd, far).addScaledVector(up, H * 0.075 * px);
        const fit = Math.min(H * 0.56 / it.h, W * 0.84 / it.w, H * 0.66 / it.w) * px * (1 + it.hover * 0.03);
        g.position.lerp(a, lit); g.quaternion.slerp(camera.quaternion, lit); g.scale.setScalar(g.scale.x + (fit - g.scale.x) * lit);
      }
      if (it.f > 0) {
        const f = ease(it.f), fit = Math.min((H - room - 36) / it.h, (W - 40) / it.w) * wpp;
        a.copy(camera.position).addScaledVector(fwd, D).addScaledVector(up, (room - 36) / 2 * wpp);
        g.position.lerp(a, f); g.quaternion.slerp(camera.quaternion, f); g.scale.setScalar(g.scale.x + (fit - g.scale.x) * f); top = Math.max(top, f);
      }
      it.shadow.renderOrder = it.f > 0.5 ? 11 : 0;
      if (it.badge) it.badge.renderOrder = it.f > 0.5 ? 12 : 1;
    }
    label(items[G.lead], leadLit);
    veil.visible = top > 0; veil.material.opacity = top * 0.92;
    veil.position.copy(camera.position).addScaledVector(fwd, D + 0.8); veil.quaternion.copy(camera.quaternion); veil.scale.set(wpp * W * 1.5, wpp * H * 1.5, 1);
    if (items[G.focus]?.vid && !items[G.focus].vid.paused) busy = true;
    return busy;
  };
  G.hit = ray => { if (G.t < TOTAL) return null; const r = ray.intersectObject(root, true).find(h => h.object !== h.object.userData.item.shadow); return r ? r.object.userData.item : null; };
  G.load = load; G.show(-1);
  return G;
}

/* The five styles side by side, on the same picture: open the page with #frames. */
export function showcase({ scene, camera, renderer, M, draw }) {
  const pic = memories.find(m => m.id === 'IMG_0950') ?? memories.find(m => !m.video), root = new THREE.Group(); scene.add(root);
  const keys = Object.keys(STYLES), frames = keys.map(k => buildFrame(k, pic.aspect, M)); frames.forEach(f => root.add(f.group));
  const labels = document.createElement('div'); labels.id = 'labels'; labels.innerHTML = keys.map(k => `<p>${STYLES[k]}</p>`).join(''); document.body.append(labels);
  const place = () => {
    const W = innerWidth, H = innerHeight, cols = W > 1000 ? 5 : W > 600 ? 3 : 2, rows = Math.ceil(5 / cols), cw = W / cols, ch = H / rows, D = 10, px = 2 * D * Math.tan(camera.fov * Math.PI / 360) / H;
    camera.position.set(0, 0, D); camera.rotation.set(0, 0, 0);
    frames.forEach((f, i) => { const r = Math.floor(i / cols), inRow = Math.min(cols, 5 - r * cols), x = (i % cols + .5 + (cols - inRow) / 2) * cw, y = (r + .5) * ch - 16;
      const s = Math.min(cw * 0.86 / f.w, (ch - 90) / f.h); f.group.position.set((x - W / 2) * px, (H / 2 - y) * px, 0); f.group.scale.setScalar(s * px);
      Object.assign(labels.children[i].style, { left: x + 'px', top: y + f.h * s / 2 + 18 + 'px' }); });
    draw();
  };
  new THREE.TextureLoader().load(`./media/${pic.id}.webp`, t => { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; for (const f of frames) { f.photo.material.map = t; f.photo.material.color.set(0xffffff); f.photo.material.needsUpdate = true; } place(); document.documentElement.dataset.frames = 'ready'; });
  addEventListener('resize', place); place();
}
