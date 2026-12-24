import * as THREE from 'three';

/* Five frame styles cut from the same wood, engraving and gold as the box.
   Every frame is centred on its picture; the picture covers about 1 square unit. */
export const STYLES = {
  carved: 'Carved vines', plain: 'Plain wood', gold: 'Beaten gold', oval: 'Oval locket', print: 'Scalloped print',
};

const extrude = (shape, depth, bevel, seg = 3) => new THREE.ExtrudeGeometry(shape,
  { depth: depth - bevel * 2, bevelEnabled: true, bevelSize: bevel, bevelOffset: -bevel, bevelThickness: bevel, bevelSegments: seg, curveSegments: 48 }).translate(0, 0, bevel);
const path = (pts, P = THREE.Shape) => { const s = new P(); pts.forEach(([x, y], i) => i ? s.lineTo(x, y) : s.moveTo(x, y)); s.closePath(); return s; };
const box = (x, y, P) => path([[-x, -y], [x, -y], [x, y], [-x, y]], P);
const ellipse = (x, y, P = THREE.Shape) => { const s = new P(); s.absellipse(0, 0, x, y, 0, Math.PI * 2); return s; };
const ring = (outer, inner) => { outer.holes.push(inner); return outer; };

const uvBy = (g, f) => { const p = g.attributes.position, u = g.attributes.uv; for (let i = 0; i < p.count; i++) u.setXY(i, ...f(p.getX(i), p.getY(i))); return g; };
let plank = 0;
const grain = g => { plank += 0.37; const k = plank; return uvBy(g, (x, y) => [x / 3 + k, y / 0.6 + k]); };
// The bottom band of vines on the box front, as a strip that runs along a rail.
const VINE = { y0: 947, y1: 1013, w: 1937, h: 1025 };

// Four mitred rails around a w by h opening.
function rails(g, w, h, t, depth, mat, carved) {
  const centres = [640, 900, 700, 980];
  [[w, h / 2, 0], [h, w / 2, Math.PI / 2], [w, h / 2, Math.PI], [h, w / 2, -Math.PI / 2]].forEach(([len, off, turn], i) => {
    const geo = extrude(path([[-len / 2, 0], [len / 2, 0], [len / 2 + t, t], [-len / 2 - t, t]]), depth, 0.014);
    if (carved) { const k = (VINE.y1 - VINE.y0) / t;
      uvBy(geo, (x, y) => [(centres[i] + x * k) / VINE.w, 1 - (VINE.y1 - y * k) / VINE.h]); } else grain(geo);
    g.add(new THREE.Mesh(geo.translate(0, off, 0).rotateZ(turn), mat));
  });
}
function picture(w, h, oval) {
  const g = oval ? new THREE.ShapeGeometry(ellipse(w / 2, h / 2), 64) : new THREE.PlaneGeometry(w, h);
  return uvBy(g, (x, y) => [x / w + 0.5, y / h + 0.5]);
}

export function buildFrame(style, aspect, M) {
  const g = new THREE.Group(), w = Math.sqrt(aspect), h = 1 / w;
  const photo = new THREE.Mesh(picture(w, h, style === 'oval'), new THREE.MeshBasicMaterial({ color: 0xe9dcc6, toneMapped: false }));
  photo.position.z = 0.03; g.add(photo);
  let ow = w, oh = h, cy = 0;
  const gild = (x, y, t, z, d, mat = M.gold) => { const m = new THREE.Mesh(extrude(ring(box(x + t, y + t), box(x, y, THREE.Path)), d, 0.009), mat); m.position.z = z; g.add(m); };

  if (style === 'carved') {
    const t = 0.15; rails(g, w, h, t, 0.11, M.front, true); gild(w / 2 - 0.018, h / 2 - 0.018, 0.026, 0.03, 0.06, M.plain); ow += t * 2; oh += t * 2;
  } else if (style === 'plain') {
    const t = 0.1; rails(g, w, h, t, 0.09, M.plain); gild(w / 2 - 0.016, h / 2 - 0.016, 0.024, 0.03, 0.05, M.plain);
    ow += t * 2; oh += t * 2;
  } else if (style === 'gold') {
    const m = 0.09, t = 0.075;                               // cream mat inside a stepped gold moulding
    const mat = new THREE.Mesh(extrude(ring(box(w / 2 + m, h / 2 + m), box(w / 2 - 0.004, h / 2 - 0.004, THREE.Path)), 0.03, 0.008), M.mat); mat.position.z = 0.02; g.add(mat);
    rails(g, w + m * 2, h + m * 2, t * 0.55, 0.075, M.goldDark); rails(g, w + m * 2 + t, h + m * 2 + t, t * 0.62, 0.12, M.gold);
    ow += (m + t + 0.01) * 2; oh += (m + t + 0.01) * 2;
  } else if (style === 'oval') {
    const t = 0.13, hoop = (a, b, r, z, d, bev, mat, fn = x => x) => { const e = new THREE.Mesh(fn(extrude(ring(ellipse(w / 2 + b, h / 2 + b), ellipse(w / 2 + a, h / 2 + a, THREE.Path)), d, bev, 5)), mat); e.position.z = z; g.add(e); };
    hoop(-0.012, 0.028, 0, 0.03, 0.09, 0.012, M.gold); hoop(0.02, t, 0, 0, 0.1, 0.03, M.plain, grain); hoop(t - 0.012, t + 0.022, 0, 0, 0.07, 0.012, M.goldDark);
    const loop = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.014, 16, 40), M.gold); loop.position.set(0, h / 2 + t + 0.06, 0.04); g.add(loop);
    ow += (t + 0.022) * 2; oh += (t + 0.022) * 2 + 0.1; cy = 0.05;
  } else {
    const b = 0.075, X = w / 2 + b, Y = h / 2 + b, pts = [];   // old print with a scalloped edge
    const edge = (x0, y0, x1, y1) => { const L = Math.hypot(x1 - x0, y1 - y0), n = Math.round(L / 0.075), ux = (x1 - x0) / L, uy = (y1 - y0) / L;
      for (let i = 0; i < n * 8; i++) { const s = i / 8, d = Math.abs(Math.sin(Math.PI * s)) * 0.016; pts.push([x0 + ux * L * s / n + uy * d, y0 + uy * L * s / n - ux * d]); } };
    edge(-X, -Y, X, -Y); edge(X, -Y, X, Y); edge(X, Y, -X, Y); edge(-X, Y, -X, -Y);
    const card = new THREE.Mesh(extrude(path(pts), 0.028, 0.004, 1), M.paper); g.add(card);
    ow += b * 2 + 0.03; oh += b * 2 + 0.03;
  }
  const sw = ow, sh = style === 'oval' ? oh - 0.1 : oh;
  const holder = new THREE.Group(); g.position.set(0, -cy, 0); holder.add(g);
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(sw * 1.28, sh * 1.28), style === 'oval' ? M.shadowOval : M.shadow); shadow.position.set(0.015, -0.045, -0.03); g.add(shadow);
  return { group: holder, photo, shadow, w: ow, h: oh };
}
