"""Exercise clips for Evolve, in the app's own green.

Source: Open Exercises Dataset by Laurent Wu (CC BY 4.0),
https://github.com/laurentwu/open-exercises-dataset — media/<id>.webp

Each clip is a drawing on white with the muscles in red (main) and orange
(helpers). This cuts the white away, paints the muscles green, puts the drawing
on the app's tile colour, and writes for both themes:

    <out>/<theme>/<id>.webp         the moving clip
    <out>/<theme>/still/<id>.webp   its first frame, for lists

    python3 scripts/bake-moves.py <folder with source .webp> ../gauge-project/public/moves [id ...]

Needs numpy and Pillow. With no ids it makes every source clip in the folder.
REVIEW=1 writes one picture per clip instead (8 moments), to check them quickly.
"""
import os, sys
from multiprocessing import Pool
import numpy as np
from PIL import Image

MS = 180                                                  # each frame, as in the source
TILE = {"dark": (35, 39, 36), "light": (238, 243, 239)}   # --surface2 in styles.css
MAIN = {"dark": (47, 229, 125), "light": (10, 150, 72)}
HELP = {"dark": (32, 128, 80), "light": (140, 214, 172)}
EDGE = {"dark": (104, 112, 107), "light": (30, 34, 32)}

# Fixes for single clips, found by looking at every one. Shares of the height (y) or
# width (x), 0 = top / left.
#
# The source painted a muscle the exercise does not train. Keep colour only from this
# height down: one share, or several spread evenly over the clip.
BELOW = {
    "bodyweight-squat": (.42, .52, .56, .645, .62, .51, .47, .42),
    "dumbbell-standing-calf-raise": (.55,),
    "single-leg-calf-raise": (.55,),
    "barbell-seated-calf-raise": (.56,),
    "dumbbell-seated-single-leg-calf-raise": (.50,),
}
# Same, for a part that stays put: no colour inside these boxes (x0, y0, x1, y1).
PLAIN = {
    "dumbbell-concentration-curl": [(.36, .10, .54, .27)],
    "dumbbell-single-arm-preacher-curl": [(.25, .12, .545, .40)],
    "dumbbell-spider-curl": [(.38, .08, .58, .26), (.38, .08, .52, .38)],
    "dumbbell-incline-curl": [(.395, .18, .66, .345)],
}
# A grey floor shadow under the drawing: remove it below this height (and right of this x).
FLOOR = {"push-up": [(.84, 0)], "cable-lying-fly": [(.76, .40), (.87, 0)], "cable-shrug": [(.9, 0)], "stability-ball-hamstring-curl": [(.8, 0)],
         "cable-single-arm-bent-over-reverse-fly": [(.9, 0)], "dumbbell-lying-single-arm-reverse-fly": [(.72, 0)]}
# A white patch the rule gets wrong: (x0, y0, x1, y1, is it a gap?), by its centre.
PATCH = {
    "push-up": [(.66, .72, .84, .86, True)],
    "cable-lying-fly": [(.15, .48, .28, .82, True), (.39, .74, .43, .8, True), (.27, .70, .34, .82, True), (.08, .10, .17, .70, True)],
    "machine-incline-chest-press": [(.32, .34, .34, .39, True), (.285, .27, .33, .33, True), (.36, .03, .54, .27, False)],
    "pull-up": [(.49, .60, .53, .78, True)],
    "machine-standing-calf-raise": [(.30, .60, .50, .95, False)],
    "assisted-pull-up": [(.65, .04, .78, .20, True)],
    "machine-lat-pulldown": [(.62, .19, .66, .24, True), (.555, .82, .58, .86, True), (.30, .30, .40, .50, False)],
    "cable-single-arm-bent-over-reverse-fly": [(.60, .33, .70, .56, True)],
    "machine-shrug": [(.51, .60, .60, .92, True)],
    "cable-single-arm-curl": [(.30, .18, .46, .46, False)],
    "cable-glute-kickback": [(.76, .35, .86, .85, True)],
    "smith-machine-standing-calf-raise": [(.72, .10, .78, .75, True)],
    "cable-incline-overhead-triceps-extension": [(.87, .05, .98, .90, True)],
    "cable-seated-high-row": [(.76, .30, .84, .90, True)],
    "cable-side-bend": [(.90, .02, .99, .80, True)],
    "dumbbell-arnold-press": [(.40, .64, .475, .90, True)],
    "hack-squat": [(.63, .25, .72, .62, True)],
    "single-leg-extension": [(.55, .02, .72, .25, True)],
    "cable-kneeling-crunch": [(.76, .02, .90, .60, True)],
    "cable-standing-chest-press": [(.78, .05, .90, .45, True)],
    "cable-incline-bench-press": [(.82, .02, .93, .70, True)],
    "dumbbell-decline-fly": [(.672, .15, .712, .42, True)],
    "barbell-close-grip-bench-press": [(.33, .66, .42, .97, True)],
    "machine-high-row": [(.24, .72, .37, .92, True), (.72, .36, .82, .66, True)],
    "reverse-grip-lat-pulldown": [(.30, .78, .52, .95, True), (.44, .10, .54, .36, True)],
    "neutral-grip-pull-up": [(.40, .02, .485, .13, True)],
    "close-grip-push-up": [(.28, .15, .68, .62, False)],
    "cable-single-arm-lat-pulldown": [(.4, .78, .45, .9, True), (.35, .4, .39, .5, True), (.7, .05, .735, .95, True)],
    "machine-seated-row": [(.54, .54, .59, .62, True), (.47, .54, .5, .58, True), (.65, .7, .7, .78, True)],
    "dumbbell-fly": [(.61, .2, .66, .27, True)],
    "leg-extension": [(.73, .62, .78, .79, True)],
    "dumbbell-reverse-fly": [(.46, .39, .49, .43, True)],
    "barbell-rear-delt-row": [(.37, .79, .4, .86, True)],
    "barbell-incline-row": [(.18, .8, .2, .83, True)],
    "barbell-upright-row": [(.4, .27, .43, .34, True), (.58, .31, .61, .34, True)],
    "smith-machine-upright-row": [(.415, .34, .445, .5, True), (.56, .38, .59, .54, True), (.265, .05, .285, .9, True), (.725, .05, .74, .9, True)],
    "close-stance-hack-squat": [(.655, .77, .68, .82, True), (.31, .54, .33, .57, True)],
    "machine-glute-kickback": [(.665, .57, .72, .9, True), (.735, .84, .76, .9, True), (.775, .6, .8, .68, True)],
    "reverse-hyperextension": [(.36, .52, .38, .56, True), (.34, .71, .36, .76, True), (.365, .78, .385, .82, True)],
    "smith-machine-vertical-leg-press": [(.52, .35, .56, .57, True)],
    "assisted-chin-up": [(.65, .25, .675, .31, True)],
    "assisted-chest-dip": [(.455, .58, .485, .65, True), (.63, .8, .665, .88, True)],
    "barbell-deadlift": [(.57, .65, .61, .75, True)],
    "cable-shoulder-press": [(.81, .87, .83, .9, True)],
    "machine-seated-torso-rotation": [(.78, .76, .83, .84, True)],
    "cable-pull-through": [(.17, .86, .19, .89, True)],
    "single-leg-press": [(.8, .74, .83, .81, True)],
    "barbell-good-morning": [(.465, .83, .485, .86, True)],
    "smith-machine-incline-bench-press": [(.295, .76, .315, .79, True)],
    "cable-rope-triceps-pushdown": [(.7, .2, .72, .5, True)],
    "cable-low-to-high-fly": [(.84, .1, .875, .6, True)],
    "machine-lateral-raise": [(.6, .76, .625, .81, True), (.275, .47, .3, .52, True)],
    "cable-seated-crunch": [(.53, .27, .555, .31, True), (.5, .23, .52, .26, True)],
    "dumbbell-bent-over-row": [(.58, .56, .61, .61, True)],
    "lying-leg-curl": [(.375, .71, .4, .76, True), (.7, .62, .725, .65, True)],
    "pec-deck-fly": [(.765, .5, .79, .56, True)],
}
# The paper leaks into a head as white as itself: never cut inside this oval (x, y, half width, half height).
SOLID = {"machine-incline-chest-press": (.453, .158, .048, .078)}
# Here pale skin is clearly greyer than the paper, so the whiteness alone decides.
CRISP = {
    "barbell-bent-over-row", "dumbbell-reverse-fly", "back-extension", "machine-preacher-curl",
    "smith-machine-bulgarian-split-squat", "single-leg-extension",
    "dumbbell-bent-over-row", "barbell-incline-row", "reverse-grip-lat-pulldown", "cable-straight-arm-pulldown",
    "barbell-seated-overhead-press", "smith-machine-seated-shoulder-press", "barbell-upright-row",
    "machine-shrug", "cable-reverse-curl", "trap-bar-deadlift", "smith-machine-vertical-leg-press",
    "machine-hip-adduction", "smith-machine-decline-bench-press", "assisted-chest-dip", "machine-lat-pulldown",
    "cable-single-arm-bent-over-reverse-fly", "machine-glute-kickback", "machine-seated-single-arm-row",
    "dumbbell-lying-single-arm-reverse-fly", "smith-machine-hip-thrust", "single-leg-press",
}
# The source shows the main muscle in the helper colour: paint all of it as main.
SOLE = {"bodyweight-squat"}
# Yellow straps are equipment, not a muscle.
STRAPS = {"suspension-row", "suspension-push-up", "suspension-knee-tuck"}


def level(rgb):
    """Bring a tinted paper back to white."""
    a = np.asarray(rgb).astype(np.float32)
    rim = np.concatenate([a[:4].reshape(-1, 3), a[-4:].reshape(-1, 3), a[:, :4].reshape(-1, 3), a[:, -4:].reshape(-1, 3)])
    paper = np.median(rim, 0)
    return (np.clip(a * (254 / paper), 0, 255) if paper.min() > 200 else a), float(paper.min())


def grow(v, r, f=np.maximum):
    """Largest (or smallest) value within r pixels, in a square."""
    v = v.astype(np.uint8)
    while r > 0:
        k = min(r, 2) if r != 3 else 1; r -= k            # steps of 1 and 2 cover the square without holes
        for ax in (0, 1):
            a, b = np.swapaxes(v, 0, ax), np.swapaxes(v, 0, ax).copy()
            for d in range(1, k + 1): f(a[d:], b[:-d], out=a[d:]); f(a[:-d], b[d:], out=a[:-d])
    return v


def patches(a, crisp=False):
    """Label the white patches: (label per pixel, label of the outside, {label: (gap?, sure?)}).

    A white patch inside the drawing is either a gap (the paper shows through) or a
    pale limb. Signs of a gap: as white as the paper over a large area, a dark outline
    all the way round, or straight sides (the slots of a machine). A small patch with
    muscle around it is skin.
    """
    mn = a.min(2); sat = a.max(2) - mn
    m = np.pad((mn >= 241) & (sat < 12), 1, constant_values=True)
    h, w = m.shape; lab = np.zeros((h, w), np.int32); par = [0]

    def find(x):
        while par[x] != x:
            par[x] = par[par[x]]; x = par[x]
        return x

    prev = []
    for y in range(h):
        d = np.diff(np.concatenate(([0], m[y].view(np.int8), [0]))); cur = []
        for s, e in zip(np.nonzero(d == 1)[0], np.nonzero(d == -1)[0]):
            l = 0
            for ps, pe, pl in prev:
                if ps < e and pe > s:
                    r = find(pl)
                    if not l: l = r
                    elif r != l: par[max(r, l)] = min(r, l); l = min(r, l)
            if not l: par.append(len(par)); l = len(par) - 1
            lab[y, s:e] = l; cur.append((s, e, l))
        prev = cur
    root = np.array([find(i) for i in range(len(par))]); lab = root[lab][1:-1, 1:-1]; n = len(par)
    cnt = np.bincount(lab.ravel(), minlength=n); mean = np.bincount(lab.ravel(), mn.ravel(), minlength=n) / np.maximum(cnt, 1)
    out = root[1]; gap = {}
    inner = grow(mn >= 241, 2, np.minimum) > 0
    clear = (lab == out) & inner; paper = mn[clear].mean() if clear.any() else 254
    where = boxes(lab, n)
    dark = grow(np.clip(a.mean(2), 0, 255), 4, np.minimum) <= 150
    red = sat > 70
    for l in np.nonzero((cnt > 50) & (mean >= 243))[0]:
        if l == 0 or l == out: continue
        y0, y1, x0, x1 = where[l]; hh, ww = y1 - y0, x1 - x0
        Y0, Y1, X0, X1 = max(y0 - 6, 0), y1 + 6, max(x0 - 6, 0), x1 + 6
        box = lab[Y0:Y1, X0:X1] == l; core = box & inner[Y0:Y1, X0:X1]
        off = paper - (mn[Y0:Y1, X0:X1][core].mean() if core.sum() > 20 else mean[l] + 1.5)      # how far from paper white
        ring = (grow(box, 4) > 0) & ~box
        if cnt[l] < 600 and red[Y0:Y1, X0:X1][ring].mean() > .28: gap[l] = False, True; continue
        q = np.pad(box, 1); rim = box & ~(q[2:, 1:-1] & q[:-2, 1:-1] & q[1:-1, 2:] & q[1:-1, :-2])
        soft = (~dark[Y0:Y1, X0:X1][rim]).mean()
        slot = (ww <= 17 and hh >= 5 * ww and off < 7) or (hh >= 24 and off < 5 and straight(box))
        gap[l] = bool(slot or (cnt[l] >= 2800 and off < 1.2) or (crisp and off < 1.5) or (soft < .08 and off < 4.5)), bool(soft > .45 and not slot and cnt[l] < 5000 or cnt[l] >= 5000 and off < 1.2)
    return lab, out, gap


def boxes(lab, n):
    """Top, bottom, left and right of every label."""
    h, w = lab.shape; ys, xs = np.mgrid[:h, :w]; v = lab.ravel(); b = np.zeros((n, 4), int); b[:, 0] = h; b[:, 2] = w
    np.minimum.at(b[:, 0], v, ys.ravel()); np.maximum.at(b[:, 1], v, ys.ravel() + 1)
    np.minimum.at(b[:, 2], v, xs.ravel()); np.maximum.at(b[:, 3], v, xs.ravel() + 1)
    return b


def straight(box):
    """Do both sides run in straight, near vertical lines?"""
    rows = np.nonzero(box.sum(1) > 2)[0][3:-3]
    if len(rows) < 16: return False
    for side in (box[rows].argmax(1), box.shape[1] - box[rows][:, ::-1].argmax(1)):
        m, c = np.polyfit(rows, side, 1); e = np.sort(np.abs(side - m * rows - c))
        if abs(m) > .45 or e[int(len(e) * .85)] > 1.6: return False
    return True


def backgrounds(frames, clip):
    """The paper in every frame. A patch keeps the answer that it has in most of the
    neighbouring frames, so that nothing blinks."""
    found = [patches(a, clip in CRISP) for a in frames]; n = len(found); out = []; seen = []
    for lab, o, gap in found:                             # per pixel: 1 gap, 2 outside, -1 pale limb, 0 drawing
        v = np.zeros(int(lab.max()) + 1, np.int8); v[o] = 2
        for l, (g, _) in gap.items(): v[l] = 1 if g else -1
        seen.append(v[lab])
    for f, (lab, o, gap) in enumerate(found):
        bg = lab == o; h, w = bg.shape; where = boxes(lab, int(lab.max()) + 1)
        for l, (g, sure) in gap.items():
            y0, y1, x0, x1 = where[l]; at = slice(y0, y1), slice(x0, x1); m = lab[at] == l; votes = 2 if g else -2
            for d in () if sure else (-3, -2, -1, 1, 2, 3):
                other = seen[(f + d) % n][at][m]
                if ((other == 1) | ((other == 2) & (abs(d) == 1))).mean() > .6: votes += 1
                elif (other == -1).mean() > .6: votes -= 1
            ys, xs = np.nonzero(m); g = votes > 0 or (votes == 0 and g)
            for l0, t0, l1, t1, is_gap in PATCH.get(clip, ()):
                if l0 <= (xs.mean() + x0) / w <= l1 and t0 <= (ys.mean() + y0) / h <= t1: g = is_gap
            if g: bg[at] |= m
        line = np.ones_like(bg); line[3:-3, 3:-3] = False      # a pale line along the picture's edge
        bg |= line & (frames[f].min(2) > 205)
        if clip in SOLID:
            x, y, rx, ry = SOLID[clip]; ys, xs = np.mgrid[:h, :w]
            bg &= ((xs / w - x) / rx) ** 2 + ((ys / h - y) / ry) ** 2 > 1
        out.append(bg)
    return out


def parts(a, bg, clip, at):
    """at: where in the clip, 0 = start, 1 = end."""
    h, w = bg.shape
    L = a.mean(2); mx = a.max(2); mn = a.min(2); chroma = np.maximum(mx - mn, 1)
    k = np.clip(((mx - mn) / np.maximum(mx, 1) - .10) / .30, 0, 1)
    warm = np.clip((np.clip((a[..., 1] - a[..., 2]) / chroma, 0, 1) - .12) / .35, 0, 1)   # red 0 .. orange 1
    if clip in SOLE: warm[:] = 0
    if clip in STRAPS: k *= np.clip((.86 - a[..., 1] / np.maximum(a[..., 0], 1)) / .05, 0, 1)
    if clip in BELOW:
        b = BELOW[clip]; k[:int(np.interp(at * len(b), range(len(b) + 1), (*b, b[0])) * h)] = 0
    for x0, y0, x1, y1 in PLAIN.get(clip, ()): k[int(y0 * h):int(y1 * h), int(x0 * w):int(x1 * w)] = 0
    if clip in FLOOR:
        low = np.any([(np.arange(h)[:, None] >= y * h) & (np.arange(w) >= x * w) for y, x in FLOOR[clip]], 0)
        can = low & (mn > 195) & (mx - mn < 14)
        while True:                                       # spread from the paper, stopped by outlines
            more = bg | (can & (grow(bg, 1) > 0))
            if (more == bg).all(): break
            bg = more
    near = grow(bg, 2) > 0
    return bg, near & ~bg & (k < .5), L, mx, k, warm


def paint(p, theme):
    bg, edge, L, mx, k, warm = p; dark = theme == "dark"
    tint = np.array(MAIN[theme], np.float32) * (1 - warm[..., None]) + np.array(HELP[theme], np.float32) * warm[..., None]
    grey = 255 * np.power(L / 255, .82) * .90 if dark else L
    out = grey[..., None] * np.array([.985, 1, .99]) * (1 - k[..., None]) + tint * np.clip(mx / 245, .35, 1.05)[..., None] * k[..., None]
    al = np.where(bg, 0., 1.)
    al[edge] = np.clip((250 - L[edge]) / 250 * 1.15, 0, 1); out[edge] = np.minimum(out[edge], np.array(EDGE[theme]))
    out = out * al[..., None] + np.array(TILE[theme]) * (1 - al[..., None])
    return Image.fromarray(np.clip(out, 0, 255).astype(np.uint8))


def bake(job):
    src, out, clip = job
    im = Image.open(os.path.join(src, clip + ".webp")); frames = {t: [] for t in TILE}; raw = []; paper = []; ink = []; n = im.n_frames
    for f in range(n):
        im.seek(f); a, white = level(im.convert("RGB")); raw.append(a); paper.append(white)
    cut = backgrounds(raw, clip); shape = lambda f: parts(raw[f], cut[f], clip, f / n)
    if os.environ.get("REVIEW"):                          # one strip per clip, to look at: 8 moments, dark tile
        o = Image.new("RGB", (8 * 196, 147))
        for c in range(8): o.paste(paint(shape(c * n // 8), "dark").resize((194, 145)), (c * 196, 0))
        os.makedirs(out, exist_ok=True); o.save(os.path.join(out, clip + ".png")); return clip, 0, 0, 0, 0, 0, 0
    for f in range(n):
        p = shape(f); ink.append(float((p[4] > .5).mean()))
        for t in frames: frames[t].append(paint(p, t))
    size = 0
    for t, fs in frames.items():
        os.makedirs(os.path.join(out, t, "still"), exist_ok=True)
        a = os.path.join(out, t, clip + ".webp")
        fs[0].save(a, save_all=True, append_images=fs[1:], duration=MS, loop=0, quality=48, method=4)
        fs[0].resize((240, 180), Image.LANCZOS).save(os.path.join(out, t, "still", clip + ".webp"), quality=74, method=6)
        size += os.path.getsize(a)
    step = [float(np.abs(np.asarray(x, np.int16) - np.asarray(y, np.int16)).mean()) for x, y in zip(frames["dark"], frames["dark"][1:] + frames["dark"][:1])]
    return clip, size // 1000, min(paper), min(ink), max(ink), max(step), sorted(step)[len(step) // 2]


if __name__ == "__main__":
    src, out, ids = sys.argv[1], sys.argv[2], sys.argv[3:]
    ids = ids or sorted(f[:-5] for f in os.listdir(src) if f.endswith(".webp"))
    with Pool(int(os.environ.get("JOBS", os.cpu_count() or 2))) as pool:
        for r in pool.imap(bake, [(src, out, i) for i in ids]):
            print("%-52s %4d KB  paper %3d  ink %.3f-%.3f  step %.2f / %.2f" % r, flush=True)
