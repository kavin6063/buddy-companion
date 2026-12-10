"""Turns one character image into a buddy sprite sheet (command-line twin of the app's Tools → Image to sprite sheet).

Same layout as the built-in sheets: 6 columns x 27 rows of 64px frames, one animation per row, feet on pixel row 61,
hang frames hanging from a web at the top of the cell. Every frame is the real image posed with an affine transform
(bob, tilt, squash, upside down) plus overlays (web lines, marks, laptop), drawn at 8x and shrunk with Lanczos.
Landmarks and the frame plan mirror src/frontend/lib/avatars/imageSheet/ so both produce the same sheet.

Image rules: PNG/WebP with a transparent background, one upright full-body character (feet at the bottom),
arms a little away from the body, at least 300px tall.

Usage: python3 -I scripts/image-to-sheet.py <image> [-o sprites.png] [--preview preview.png]
"""

import argparse
import math
import sys

from PIL import Image, ImageDraw, ImageFont

S, COLS, K = 64, 6, 8  # frame px, columns, supersampling
C = S * K
HEIGHT, MAX_WIDTH = 52, 56  # figure size in frame px
GROUND, HANG_TOP = 61, 6
SWING_PIVOT, SWING_HAND = (56, 4), (6, 12)
WEB_W = 1.7
ALPHA_ON = 128
HAND_BAND, HAND_INSET = (0.25, 0.7), 0.05
MIN_HEIGHT = 300

INK = (18, 18, 24, 255)
WEB = (236, 238, 246, 255)
WHITE = (250, 250, 252, 255)
YELLOW = (255, 210, 80, 255)
FONT_PATH = "/System/Library/Fonts/Supplemental/Arial Bold.ttf"


# ---------- landmarks (see landmarks.ts) ----------
def landmarks(im):
    alpha = im.getchannel("A").point(lambda v: 255 if v >= ALPHA_ON else 0)
    box = alpha.getbbox()
    if not box:
        sys.exit("The image has no visible character (it is fully transparent).")
    x0, y0, x1, y1 = box
    w, h = x1 - x0, y1 - y0
    if h < MIN_HEIGHT:
        sys.exit(f"The character is {h}px tall; use an image where it is at least {MIN_HEIGHT}px tall.")
    a = alpha.load()

    def hand(side):
        edges = []
        for y in range(math.floor(y0 + h * HAND_BAND[0]), math.ceil(y0 + h * HAND_BAND[1])):
            xs = range(x0, x1) if side < 0 else range(x1 - 1, x0 - 1, -1)
            for x in xs:
                if a[x, y]:
                    edges.append((x, y))
                    break
        inset = w * HAND_INSET
        if not edges:
            return (x0 + inset if side < 0 else x1 - inset, y0 + h * 0.45)
        best = min(e[0] for e in edges) if side < 0 else max(e[0] for e in edges)
        rows = [e[1] for e in edges if abs(e[0] - best) <= 2]
        return (best + 0.5 - side * inset, rows[len(rows) // 2] + 0.5)

    cx = (x0 + x1) / 2
    return {"box": box, "feet": (cx, y1), "handL": hand(-1), "handR": hand(1), "chest": (cx, y0 + h * 0.35)}


# ---------- pose (see pose.ts) ----------
class Pose:
    def __init__(self, anchor, target, base, deg=0.0, sx=1.0, sy=1.0, upside=False, scale=1.0):
        r = math.radians(deg)
        c, s = math.cos(r), math.sin(r)
        flip = -1 if upside else 1
        kx, ky = base * sx * scale * flip, base * sy * scale * flip
        self.m = (c * kx, -s * ky, s * kx, c * ky)
        self.a, self.t = anchor, target

    def __call__(self, p):
        m00, m01, m10, m11 = self.m
        dx, dy = p[0] - self.a[0], p[1] - self.a[1]
        return (self.t[0] + m00 * dx + m01 * dy, self.t[1] + m10 * dx + m11 * dy)

    def inverse(self):
        m00, m01, m10, m11 = self.m
        det = m00 * m11 - m01 * m10
        i00, i01, i10, i11 = m11 / det, -m01 / det, -m10 / det, m00 / det
        tx, ty = self.t
        return (i00, i01, self.a[0] - i00 * tx - i01 * ty, i10, i11, self.a[1] - i10 * tx - i11 * ty)


# ---------- frame plan (see plan.ts) ----------
def stand(**o):
    return {"kind": "stand", **o}


def hang(**o):
    return {"kind": "hang", **o}


def swing(**o):
    return {"kind": "swing", **o}


def m(ch, x, y):
    return (ch, x, y)


WALK = [stand(deg=d, bob=b) for d, b in ((-4, 0), (-2, -1), (0, 0), (4, 0), (2, -1), (0, 0))]
PLAN = [
    ("idle", [stand(bob=b, deg=1 if i == 5 else 0) for i, b in enumerate((0, 0, 1, 1, 0, 0))]),
    ("happy", [stand(bob=2, sy=0.97), stand(bob=-3, sy=1.02), stand(bob=-6, sy=1.03, marks=[m("*", 3, 4)]),
               stand(bob=-5, sy=1.02, marks=[m("*", 55, 8)]), stand(bob=-2), stand(bob=1, sy=0.98)]),
    ("thinking", [stand(deg=4, marks=[m("dot", 50 + 5 * k, 6 - 3 * k) for k in range(i)]) for i in range(4)]),
    ("sleep", [stand(bob=2, deg=6, marks=[m("z", 50, 6)]), stand(bob=2, deg=6, marks=[m("z", 51, 4)]),
               stand(bob=3, deg=7, marks=[m("Z", 52, 0)]), stand(bob=3, deg=7, marks=[m("Z", 53, -2), m("z", 47, 8)])]),
    ("alert", [stand(bob=-2, sy=1.02, marks=[m("!", 54, -2)]) if i % 2 else stand(marks=[m("!", 54, 0)]) for i in range(4)]),
    ("walk", WALK),
    ("walk_bottle", WALK),
    ("show_bottle", [stand(bob=b, marks=[m("*", 6, 4)] if i == 2 else []) for i, b in enumerate((0, -1, -2, -1))]),
    ("sit", [stand(sy=sy, sx=1.03) for sy in (0.86, 0.87, 0.86, 0.87)]),
    ("hang", [hang(bob=b) for b in (0, 0, 1, 1, 0, 0)]),
    ("hang_bottle", [hang(bob=b) for b in (0, 1, 0, 1)]),
    ("drink", [hang(bob=i % 2, marks=[m("*", 4, 30 if i == 2 else 18)] if i >= 2 else []) for i in range(4)]),
    ("curious", [stand(deg=-5, marks=[m("?", 52, 0)]), stand(deg=-9, marks=[m("?", 52, -2)]), stand(deg=5, marks=[m("?", 52, -1)]), stand()]),
    ("work", [stand(typing=1 if i % 2 else -1, extras=["laptop"]) for i in range(4)]),
    ("talk", [stand(deg=2), stand(bob=1), stand(deg=-2), stand(bob=1)]),
    ("jump", [stand(bob=3, sy=0.94), stand(bob=-6, deg=-6, sy=1.04, extras=["webUp"])]),
    ("drag", [stand(bob=-1, deg=-6), stand(bob=-1, deg=6)]),
    ("hang_happy", [hang(bob=1 if i == 2 else 0, marks=[m("*", 4, 34)] if i == 1 else [m("*", 54, 30)] if i == 2 else []) for i in (0, 1, 2, 1)]),
    ("hang_curious", [hang(deg=-5, marks=[m("?", 52, 34)]), hang(bob=1, deg=-8, marks=[m("?", 52, 32)]), hang(deg=4, marks=[m("?", 52, 33)]), hang()]),
    ("hang_alert", [hang(bob=b, marks=[m("!", 54, 32 + b)]) for b in (0, 1, 0, 1)]),
    ("hang_think", [hang(deg=3, marks=[m("dot", 52 + 4 * k, 44 - 4 * k) for k in range(i)]) for i in range(4)]),
    ("hang_sleep", [hang(marks=[m("z", 52, 40)]), hang(marks=[m("z", 53, 37)]), hang(bob=1, marks=[m("Z", 53, 32)]),
                    hang(bob=1, marks=[m("Z", 54, 29), m("z", 49, 41)])]),
    ("hang_talk", [hang(deg=2), hang(bob=1), hang(deg=-2), hang(bob=1)]),
    ("hang_sad", [hang(bob=b, deg=-2 if i % 2 else 0) for i, b in enumerate((0, 0, 1, 1))]),
    ("swing", [swing(sway=s) for s in (0, 1, 0, -1)]),
    ("swing_shoot", [swing(sway=s, extras=["shoot"]) for s in (0, 1)]),
    ("hang_laptop", [hang(bob=1 if i == 2 else 0, typing=t, extras=["laptop"]) for i, t in enumerate((-1, 1, -1, 1))]),
]


# ---------- scene (see scene.ts) ----------
def scene(f, lm):
    x0, y0, x1, y1 = lm["box"]
    base = min(HEIGHT * K / (y1 - y0), MAX_WIDTH * K / (x1 - x0))
    bob = f.get("bob", 0)
    lines, extras = [], []

    def px(p):
        return (p[0] * K, p[1] * K)

    if f["kind"] == "hang":
        pose = Pose(lm["feet"], px((32, HANG_TOP + bob)), base, deg=f.get("deg", 0), upside=True, scale=0.98)
        fx, fy = pose(lm["feet"])
        lines.append(((32 * K, 0), (fx, fy + 3 * K), WEB_W))
    elif f["kind"] == "swing":
        pose = Pose(lm["handR"], px((50, 13)), base, deg=-38 + f.get("sway", 0) * 3, scale=0.86)
        lines.append((pose(lm["handR"]), px(SWING_PIVOT), WEB_W))
    else:
        sy = f.get("sy", 1) * (1 - max(0, bob) * 0.015)
        pose = Pose(lm["feet"], px((32, GROUND + min(0, bob))), base, deg=f.get("deg", 0), sx=f.get("sx", 1), sy=sy)
    for e in f.get("extras", []):
        if e == "webUp":
            hx, hy = pose(lm["handR"])
            lines.append(((hx, hy), (hx + 3 * K, 0), WEB_W))
        elif e == "shoot":
            lines.append((pose(lm["handL"]), px(SWING_HAND), 1.6))
        else:
            extras.append((pose(lm["chest"]), f["kind"] == "hang", f.get("typing", 0)))
    return pose, lines, extras


# ---------- drawing ----------
def mark(d, ch, x, y):
    if ch == "*":
        cx, cy, r = (x + 2.5) * K, (y + 2.5) * K, 3 * K
        pts = [(cx + (r if i % 2 == 0 else r * 0.38) * math.cos(i * math.pi / 4 - math.pi / 2),
                cy + (r if i % 2 == 0 else r * 0.38) * math.sin(i * math.pi / 4 - math.pi / 2)) for i in range(8)]
        d.polygon(pts, fill=YELLOW, outline=INK, width=K)
    elif ch == "dot":
        d.ellipse([x * K, y * K, (x + 2.4) * K, (y + 2.4) * K], fill=WHITE, outline=INK, width=K)
    else:
        font = ImageFont.truetype(FONT_PATH, (8 if ch == "z" else 11) * K)
        d.text((x * K, y * K), ch, font=font, fill=WHITE, stroke_width=round(1.2 * K), stroke_fill=INK)


def laptop(d, center, upside, typing):
    cx, cy = center
    w, h = 24 * K, 12 * K
    shift = (-2 if upside else 2) * K
    bx0, by0 = cx - w / 2, cy - h / 2 + shift
    d.rounded_rectangle([bx0, by0, bx0 + w, by0 + h], radius=1.5 * K, fill=(118, 124, 150, 255), outline=INK, width=K)
    ey = by0 + K if upside else by0 + h - 2.5 * K
    d.rectangle([bx0 + K, ey, bx0 + w - K, ey + 1.5 * K], fill=(78, 82, 104, 255))
    d.ellipse([cx - 1.6 * K, by0 + h / 2 - 1.6 * K, cx + 1.6 * K, by0 + h / 2 + 1.6 * K], fill=(170, 225, 255, 255))
    for side in (-1, 1):
        lift = K if typing == side else 0
        hx = bx0 + 1.5 * K if side < 0 else bx0 + w - 1.5 * K
        hy = by0 + 1.5 * K + lift if upside else by0 + h - 1.5 * K - lift
        d.ellipse([hx - 2.6 * K, hy - 2.6 * K, hx + 2.6 * K, hy + 2.6 * K], fill=(214, 36, 46, 255), outline=INK, width=K)


def render(src, f, lm):
    pose, lines, extras = scene(f, lm)
    canvas = Image.new("RGBA", (C, C), (0, 0, 0, 0))
    canvas.alpha_composite(src.transform((C, C), Image.Transform.AFFINE, pose.inverse(), resample=Image.Resampling.BICUBIC))
    d = ImageDraw.Draw(canvas)
    for p0, p1, w in lines:
        d.line([p0, p1], fill=WEB, width=max(1, round(w * K)))
    for center, upside, typing in extras:
        laptop(d, center, upside, typing)
    for ch, x, y in f.get("marks", []):
        mark(d, ch, x, y)
    small = canvas.resize((S, S), Image.Resampling.LANCZOS)
    r, g, b, a = small.split()
    return Image.merge("RGBA", (r, g, b, a.point(lambda v: 255 if v >= ALPHA_ON else 0)))


def main():
    ap = argparse.ArgumentParser(description="Character image -> buddy sprite sheet (384x1728).")
    ap.add_argument("image")
    ap.add_argument("-o", "--out", default="sprites.png")
    ap.add_argument("--preview", help="also write a 4x preview on a checkerboard")
    args = ap.parse_args()

    src = Image.open(args.image).convert("RGBA")
    corners = [src.getpixel(p)[3] for p in ((0, 0), (src.width - 1, 0), (0, src.height - 1), (src.width - 1, src.height - 1))]
    if max(corners) >= ALPHA_ON:
        sys.exit("The background isn't transparent. Remove it first, then save as PNG or WebP.")
    lm = landmarks(src)

    sheet = Image.new("RGBA", (COLS * S, len(PLAN) * S), (0, 0, 0, 0))
    for row, (name, frames) in enumerate(PLAN):
        assert len(frames) <= COLS, name
        for col, f in enumerate(frames):
            sheet.alpha_composite(render(src, f, lm), (col * S, row * S))
    sheet.save(args.out)

    if args.preview:
        sc = 4
        prev = Image.new("RGBA", (sheet.width * sc, sheet.height * sc), (230, 230, 238, 255))
        d = ImageDraw.Draw(prev)
        for row in range(len(PLAN)):
            for col in range(COLS):
                if (row + col) % 2:
                    d.rectangle([col * S * sc, row * S * sc, (col + 1) * S * sc - 1, (row + 1) * S * sc - 1], fill=(214, 214, 224, 255))
        prev.alpha_composite(sheet.resize(prev.size, Image.Resampling.LANCZOS))
        prev.convert("RGB").save(args.preview)
    print(f"wrote {args.out} {sheet.size}" + (f" and {args.preview}" if args.preview else ""))


if __name__ == "__main__":
    main()
