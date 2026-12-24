"""Traces the carved lines on the lid so the page can draw them on, stroke by stroke.

Reads  memory-box/assets/top.webp and top-normal.webp
Writes memory-box/assets/top-lines.webp   red = how dark the line is, green + blue = when that spot gets drawn (0 first, 65535 last)

Run:  python tools/lines.py assets [preview-folder]
"""
import sys
import numpy as np, cv2
from PIL import Image
from scipy import ndimage
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components, dijkstra

src = sys.argv[1]
preview = sys.argv[2] if len(sys.argv) > 2 else None
normal = np.asarray(Image.open(f'{src}/top-normal.webp').convert('RGB')).astype(np.float32) / 255 * 2 - 1
color = np.asarray(Image.open(f'{src}/top.webp').convert('RGB')).astype(np.float32) / 255
H, W = color.shape[:2]

# Where the wood is carved: the surface tilts there. This is a wide footprint, used to ignore the wood grain.
nx, ny = normal[..., 0], normal[..., 1]
tilt = np.hypot(nx - cv2.GaussianBlur(nx, (0, 0), 25), ny - cv2.GaussianBlur(ny, (0, 0), 25))
carved = cv2.dilate((cv2.GaussianBlur(tilt, (0, 0), 1.2) > 0.10).astype(np.uint8), np.ones((3, 3), np.uint8)) > 0
# The line itself: the shaded side of each groove, which is thin like a pen line.
lum = color.mean(2)
around = cv2.GaussianBlur(lum, (0, 0), 14)
ink = np.clip(((around - lum) / (around + 1e-3) - 0.2) / 0.24, 0, 1) * carved
ink = cv2.GaussianBlur(ink, (0, 0), 0.6)
edge = 18                                 # the rounded rim of the lid is not part of the drawing
ink[:edge] = ink[-edge:] = 0; ink[:, :edge] = ink[:, -edge:] = 0

# Strokes: pixels that touch belong to the same stroke. A one pixel bridge joins lines broken by the grain.
solid = ink > 0.3
solid = ndimage.binary_dilation(solid, np.ones((3, 3), bool))
lab, n = ndimage.label(solid, np.ones((3, 3), int))
sizes = ndimage.sum(solid, lab, range(1, n + 1))
solid &= np.isin(lab, 1 + np.flatnonzero(sizes >= 40))
ys, xs = np.nonzero(solid)
idx = -np.ones((H, W), np.int64); idx[ys, xs] = np.arange(len(ys))
rows, cols, cost = [], [], []
for dy, dx in ((0, 1), (1, 0), (1, 1), (1, -1)):
    y2, x2 = ys + dy, xs + dx
    ok = (y2 < H) & (x2 >= 0) & (x2 < W)
    j = np.where(ok, idx[np.minimum(y2, H - 1), np.clip(x2, 0, W - 1)], -1)
    keep = j >= 0
    rows.append(np.flatnonzero(keep)); cols.append(j[keep]); cost.append(np.full(keep.sum(), np.hypot(dy, dx)))
graph = coo_matrix((np.concatenate(cost), (np.concatenate(rows), np.concatenate(cols))), shape=(len(ys), len(ys))).tocsr()
count, part = connected_components(graph, directed=False)

def far(starts):                      # how far along the lines each pixel is from its stroke's start
    return dijkstra(graph, directed=False, indices=starts, min_only=True)
def ends(dist):                       # the pixel of each stroke that is furthest along
    order = np.lexsort((dist, part)); last = np.flatnonzero(np.diff(part[order], append=count)); return order[last]
first = np.unique(part, return_index=True)[1]
a = ends(far(first)); b = ends(far(a))            # the two far tips of each stroke
start = np.where(xs[a] <= xs[b], a, b)            # begin at the left tip, like handwriting
dist = far(start)
length = np.maximum(np.bincount(part, dist, count) * 0 + ndimage.maximum(dist, part, range(count)), 1)

# When each stroke starts and how long it takes. Left to right across the lid, long vines take longer.
rng = np.random.default_rng(7)
took = np.clip((length / length.max()) ** 0.6 * 0.42, 0.05, None)
begin = np.clip(xs[start] / W * 0.62 + rng.uniform(-0.03, 0.03, count), 0, 1 - took)
when = begin[part] + dist / length[part] * took[part]
when = (when - when.min()) / (when.max() - when.min())

# Soft edges of a line get the time of the nearest stroke pixel.
t = np.zeros((H, W)); t[ys, xs] = when
near = ndimage.distance_transform_edt(~solid, return_distances=False, return_indices=True)
ink *= solid | ndimage.binary_dilation(solid, iterations=2)
# The time reaches a few pixels past the ink, so a line's soft edge never shows before the pen gets there.
t = t[near[0], near[1]] * ndimage.binary_dilation(ink > 0, iterations=4)
code = np.round(t * 65535).astype(np.uint32)
out = np.dstack([np.round(ink * 255), code >> 8, code & 255]).astype(np.uint8)
Image.fromarray(out, 'RGB').save(f'{src}/top-lines.webp', lossless=True, method=6)
print(f'{count} strokes, {len(ys)} line pixels, longest {length.max():.0f} px')

if preview:
    for p in (0.2, 0.5, 0.8, 1.0):
        shown = ink * np.clip((p - t) / 0.006, 0, 1)
        page = 250 - shown[..., None] * (250 - np.array([58, 40, 34]))
        Image.fromarray(page.astype(np.uint8)).resize((W // 2, H // 2), Image.LANCZOS).save(f'{preview}/drawn-{int(p * 100)}.png')
