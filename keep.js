/* Photos, videos and captions that people add to the box.
   For now they are kept in this browser, on this device, and nothing is sent anywhere.
   Everything goes through `keep`, so a shared family store can take its place later without touching the rest. */
const FULL = 1800, SMALL = 512;               // the same sizes as the pictures that came with the box
const BIGGEST = 200 * 1024 * 1024;            // videos are kept as they are, up to 200 MB
const FRAMES = ['carved', 'gold', 'plain', 'print', 'gold', 'carved', 'oval', 'plain'];

let db;
const open = () => db ??= new Promise((ok, no) => {
  const r = indexedDB.open('memory-box', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('added', { keyPath: 'id' }); r.result.createObjectStore('notes', { keyPath: 'id' }); };
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
}).catch(e => { db = null; throw e; });
const run = async (name, mode, ask) => {
  const d = await open();
  return new Promise((ok, no) => { const tx = d.transaction(name, mode), q = ask(tx.objectStore(name)); tx.oncomplete = () => ok(q.result); tx.onerror = tx.onabort = () => no(tx.error); });
};

export const keep = {
  added: () => run('added', 'readonly', s => s.getAll()),
  add: rec => run('added', 'readwrite', s => s.put(rec)),
  remove: id => run('added', 'readwrite', s => s.delete(id)).then(() => keep.note(id, '')),
  notes: () => run('notes', 'readonly', s => s.getAll()),
  note: (id, text) => run('notes', 'readwrite', s => text ? s.put({ id, text, at: Date.now() }) : s.delete(id)),
};

// What the ring needs to know about an added picture.
export const memory = rec => ({ id: rec.id, frame: rec.frame, aspect: rec.aspect, video: !!rec.video, mine: true,
  urls: { small: URL.createObjectURL(rec.small), full: URL.createObjectURL(rec.full), clip: rec.clip ? URL.createObjectURL(rec.clip) : null } });

const fail = why => new Error(why);           // 'unreadable' or 'big'
function shrink(src, w, h, max) {
  const k = Math.min(1, max / Math.max(w, h)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
  const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, c.width, c.height); return c;
}
const jpeg = c => new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(fail('unreadable')), 'image/jpeg', 0.86));
async function pair(src, w, h) {              // a large copy and a small one, like the pictures that came with the box
  if (!w || !h) throw fail('unreadable');
  const big = shrink(src, w, h, FULL);
  return { aspect: +(big.width / big.height).toFixed(4), full: await jpeg(big), small: await jpeg(shrink(big, big.width, big.height, SMALL)) };
}

async function photo(file) {
  let pic;
  try { pic = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch { pic = await new Promise((ok, no) => { const i = new Image(), u = URL.createObjectURL(file); i.onload = () => { URL.revokeObjectURL(u); ok(i); }; i.onerror = () => { URL.revokeObjectURL(u); no(fail('unreadable')); }; i.src = u; }); }
  try { return await pair(pic, pic.naturalWidth || pic.width, pic.naturalHeight || pic.height); } finally { pic.close?.(); }
}
async function video(file) {                  // a still from half a second in stands for the video until it plays
  if (file.size > BIGGEST) throw fail('big');
  const v = document.createElement('video'), u = URL.createObjectURL(file); v.muted = true; v.playsInline = true; v.preload = 'auto';
  try {
    await new Promise((ok, no) => { v.onloadeddata = ok; v.onerror = () => no(fail('unreadable')); setTimeout(() => no(fail('unreadable')), 15000); v.src = u; v.play().then(() => v.pause(), () => {}); });
    v.pause();
    if (v.duration > 1) await new Promise(ok => { v.onseeked = ok; setTimeout(ok, 4000); v.currentTime = 0.5; });
    return { ...await pair(v, v.videoWidth, v.videoHeight), video: true, clip: file };
  } finally { v.removeAttribute('src'); v.load(); URL.revokeObjectURL(u); }
}

// Gets a file ready to keep. nth: how many have been added before it, so the frames take turns.
export async function prepare(file, nth) {
  const isVideo = file.type.startsWith('video/') || /\.(mov|mp4|m4v|webm)$/i.test(file.name);
  const made = await (isVideo ? video : photo)(file);
  let frame = FRAMES[nth % FRAMES.length];
  if (frame === 'oval' && (isVideo || made.aspect < 0.62 || made.aspect > 0.86)) frame = 'plain';   // the locket suits upright portraits only
  return { id: `added-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`, at: Date.now(), frame, ...made };
}
