"""Procedural textures: items, blocks, particles and a ray traced black hole."""
import math, os
import numpy as np
from PIL import Image, ImageDraw

NS = "scaleshift"

def save(img, path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    img.save(path, optimize=True)

def pixels(rows, palette):
    img = Image.new("RGBA", (len(rows[0]), len(rows)), (0, 0, 0, 0))
    for y, r in enumerate(rows):
        for x, c in enumerate(r):
            if c in palette: img.putpixel((x, y), palette[c] + ((255,) if len(palette[c]) == 3 else ()))
    return img

# ------------------------------------------------------------------ items (16x16 pixel art)
def lens(tint, light, sign):
    img = Image.new("RGBA", (16, 16), (0, 0, 0, 0)); p = img.putpixel
    for y in range(16):
        for x in range(16):
            r = math.hypot(x - 9, y - 6)
            if r < 3.7: p((x, y), tuple(light) + (215,) if (x - 9) + (y - 6) < -2 else tuple(tint) + (205,))
            elif r < 5.0: p((x, y), (247, 206, 84, 255) if x - 9 + y - 6 < 0 else (186, 126, 36, 255))
            elif r < 5.75: p((x, y), (92, 56, 20, 255))
    for i in range(5):  # handle
        x, y = 4 - i, 11 + i
        for dx, dy, c in ((0, 0, (150, 98, 48)), (1, 0, (112, 70, 32)), (0, -1, (78, 46, 20))):
            if 0 <= x + dx < 16 and 0 <= y + dy < 16 and img.getpixel((x + dx, y + dy))[3] == 0: p((x + dx, y + dy), c + (255,))
    for d in (-2, -1, 0, 1, 2): p((9 + d, 6), (255, 255, 255, 255))
    if sign > 0:
        for d in (-2, -1, 1, 2): p((9, 6 + d), (255, 255, 255, 255))
    return img

CANNON = ["................", "..........kkk...", ".........kvVvk..", "........kvWWVvk.", ".......okVWWVvk.", "......oOokVVvk..", ".....oOPOokkk...", "....oOPwPOo.....", "...koOPPOok.....",
          "..kggoOOokk.....", ".kgGGgookgk.....", ".kgGGggkkgk.....", "..kggggkkk......", "...kkkggk.......", ".....kgGk.......", "......kk........"]
def cannon():
    return pixels(CANNON, {"k": (22, 16, 32), "o": (56, 40, 84), "O": (92, 66, 138), "P": (148, 96, 214), "w": (238, 214, 255), "g": (66, 68, 82), "G": (112, 116, 134),
                           "v": (255, 138, 48), "V": (255, 206, 110), "W": (6, 2, 12)})

def packed_dome():
    img = Image.new("RGBA", (16, 16), (0, 0, 0, 0)); d = ImageDraw.Draw(img)
    d.rectangle((2, 13, 13, 14), fill=(104, 68, 38, 255)); d.rectangle((3, 12, 12, 12), fill=(148, 100, 58, 255))
    d.rectangle((3, 3, 12, 11), fill=(170, 220, 240, 70), outline=(206, 240, 252, 255)); d.rectangle((5, 2, 10, 2), fill=(206, 240, 252, 255)); d.rectangle((7, 1, 8, 1), fill=(247, 206, 84, 255))
    d.rectangle((4, 9, 11, 11), fill=(116, 80, 52, 255)); d.rectangle((4, 8, 11, 8), fill=(98, 168, 62, 255)); d.rectangle((6, 6, 6, 8), fill=(112, 78, 44, 255)); d.rectangle((5, 4, 7, 6), fill=(62, 132, 48, 255))
    d.rectangle((9, 7, 10, 8), fill=(236, 236, 236, 255)); d.point((5, 4), fill=(255, 255, 255, 255))
    return img

# ------------------------------------------------------------------ blocks
def noise(rng, size, rgb, amount):
    a = np.array(rgb, float)[None, None] * (1 + rng.normal(0, amount, (size, size, 1)))
    return np.dstack([np.clip(a, 0, 255), np.full((size, size), 255)]).astype(np.uint8)

def bench(face):
    rng = np.random.default_rng(5); img = Image.fromarray(noise(rng, 16, (58, 62, 78), 0.05)); d = ImageDraw.Draw(img)
    brass, dark = (214, 164, 66, 255), (128, 88, 32, 255)
    d.rectangle((0, 0, 15, 15), outline=dark); d.line((0, 0, 15, 0), fill=brass); d.line((0, 0, 0, 15), fill=brass)
    if face == "top":
        d.rectangle((3, 3, 12, 12), fill=(24, 40, 52, 255), outline=brass)
        for i in (5, 7, 9, 11): d.line((4, i, 11, i), fill=(60, 176, 190, 255)); d.line((i, 4, i, 11), fill=(60, 176, 190, 255))
        for x, y in ((5, 5), (11, 5), (5, 11), (11, 11)): d.point((x, y), fill=(200, 255, 250, 255))
    elif face == "front":
        for y in range(16):
            for x in range(16):
                r = math.hypot(x - 7.5, y - 7.5)
                if r < 3: img.putpixel((x, y), (150, 240, 240, 255) if x + y < 13 else (64, 168, 186, 255))
                elif r < 4.2: img.putpixel((x, y), brass)
                elif r < 5: img.putpixel((x, y), dark)
    elif face == "side":
        d.rectangle((3, 4, 12, 11), fill=(40, 44, 58, 255), outline=dark); d.line((5, 7, 10, 7), fill=(60, 176, 190, 255)); d.line((5, 9, 8, 9), fill=(60, 176, 190, 255))
    else: d.rectangle((4, 4, 11, 11), outline=dark)
    return img

def glass_pane(edge, fill):
    img = Image.new("RGBA", (16, 16), fill); d = ImageDraw.Draw(img); d.rectangle((0, 0, 15, 15), outline=edge)
    for a, b in ((3, 6), (4, 6), (10, 13)): d.line((a, b, b, a), fill=(255, 255, 255, 90))
    return img

def wood(rgb):
    rng = np.random.default_rng(9); a = noise(rng, 16, rgb, 0.04).astype(float)
    a[::4, :, :3] *= 0.72; a[1::4, :, :3] *= 1.08
    for i, y in enumerate(range(0, 16, 4)): a[y:y + 4, (i * 5 + 3) % 16, :3] *= 0.78
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))

def exit_pad():
    img = wood((86, 60, 40)); d = ImageDraw.Draw(img)
    d.rectangle((1, 1, 14, 14), outline=(60, 220, 210, 255)); d.rectangle((3, 3, 12, 12), fill=(30, 130, 140, 255), outline=(170, 255, 246, 255))
    d.polygon([(7, 5), (8, 5), (11, 8), (4, 8)], fill=(240, 255, 255, 255)); d.rectangle((7, 9, 8, 11), fill=(240, 255, 255, 255))
    return img

# ------------------------------------------------------------------ particles
def radial(size, fn):
    y, x = np.mgrid[0:size, 0:size]; c = (size - 1) / 2
    r = np.hypot(x - c, y - c) / c; t = np.arctan2(y - c, x - c)
    rgb, alpha = fn(r, t)
    out = np.zeros((size, size, 4)); out[..., :3] = np.broadcast_to(rgb, (size, size, 3)); out[..., 3] = np.clip(alpha, 0, 1) * 255
    return Image.fromarray(np.clip(out, 0, 255).astype(np.uint8))

def premul(size, fn):
    """For additive particles the glow lives in the colour, not in the alpha."""
    img = np.asarray(radial(size, fn)).astype(float); a = img[..., 3:] / 255
    return Image.fromarray(np.dstack([img[..., :3] * a, np.full(img.shape[:2], 255)]).astype(np.uint8))

# ------------------------------------------------------------------ black hole
def trace(size=192, extent=8.2, tilt=math.radians(80), distance=40.0, steps=2600):
    """Schwarzschild light paths (horizon radius 1). Returns captured mask and up to 3 disk crossings per pixel."""
    y, x = np.mgrid[0:size, 0:size]; c = (size - 1) / 2
    bx = (x - c) / c * extent; by = (c - y) / c * extent
    eye = np.array([0.0, math.cos(tilt), -math.sin(tilt)]) * distance  # tilt measured from the disk axis (Y)
    fwd = -eye / distance; right = np.array([1.0, 0, 0]); up = np.cross(fwd, right) * -1
    if up[1] < 0: up = -up
    pos = eye + bx[..., None] * right + by[..., None] * up; vel = np.broadcast_to(fwd, pos.shape).copy()
    h2 = (np.cross(pos, vel) ** 2).sum(-1); alive = np.ones((size, size), bool); captured = np.zeros_like(alive)
    hits = np.zeros((3, size, size, 2)); count = np.zeros((size, size), int)
    acc = lambda p: -1.5 * h2[..., None] * p / (np.maximum((p * p).sum(-1), 0.2) ** 2.5)[..., None]
    for _ in range(steps):
        r = np.sqrt((pos * pos).sum(-1)); dt = np.clip(r * 0.035, 0.01, 0.9)[..., None] * alive[..., None]
        if not alive.any(): break
        k1 = acc(pos); mid = pos + vel * dt / 2 + k1 * dt * dt / 8; k2 = acc(mid)
        new = pos + vel * dt + k2 * dt * dt / 2; vel = vel + k2 * dt
        cross = alive & (pos[..., 1] * new[..., 1] < 0)
        if cross.any():
            f = (pos[..., 1] / (pos[..., 1] - new[..., 1] + 1e-12))[..., None]; at = pos + (new - pos) * f
            rad = np.hypot(at[..., 0], at[..., 2]); ok = cross & (rad > 2.6) & (rad < 7.4) & (count < 3)
            i, j = np.nonzero(ok); hits[count[i, j], i, j, 0] = rad[i, j]; hits[count[i, j], i, j, 1] = np.arctan2(at[..., 2], at[..., 0])[i, j]; count[ok] += 1
        pos = new; r = np.sqrt((pos * pos).sum(-1))
        fell = alive & (r < 1.01); captured |= fell; alive &= ~fell & ~((r > distance * 1.15))
    return captured, hits, count

def black_hole(folder, frames=12, size=192):
    captured, hits, count = trace(size); rng = np.random.default_rng(11); waves = [(m, int(rng.integers(1, 3)), rng.uniform(0, 6.28), rng.uniform(1.5, 5)) for m in (2, 3, 5, 7, 9, 13)]
    bayer = np.array([[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]]) / 16.0; dither = np.tile(bayer, (size // 4 + 1, size // 4 + 1))[:size, :size]
    for f in range(frames):
        phase = 2 * math.pi * f / frames; light = np.zeros((size, size, 3)); through = np.ones((size, size))
        for k in range(3):
            on = count > k; r = np.where(on, hits[k, ..., 0], 3.0); a = hits[k, ..., 1]
            swirl = sum(math.sin(p) * 0 + np.cos(m * (a + 2.2 * np.log(r)) - n * phase + p + q * r) / (1 + 0.25 * m) for m, n, p, q in waves)
            glow = np.clip(1 - np.exp(-(r - 2.6) * 2.2), 0, 1) * (3.0 / r) ** 2.1 * np.clip((7.4 - r) / 1.6, 0, 1) * (0.92 + 0.34 * swirl)
            v = np.sqrt(0.5 / r); doppler = (1 / (1 + 0.95 * v * np.cos(a))) ** 3.2; heat = np.clip(glow * doppler, 0, 3) * on * through
            light += np.dstack([heat * 2.3, heat ** 1.35 * 1.35, heat ** 2.0 * 0.85]); through = np.where(on, through * 0.35, through)
        rgb = 1 - np.exp(-light * 1.25); lum = rgb.max(-1)
        visible = captured | (lum > 0.10 + 0.22 * dither)
        # entity_emissive_alpha: alpha 0 is discarded, a low alpha glows at full brightness.
        out = np.zeros((size, size, 4), np.uint8); out[..., :3] = (np.clip(rgb, 0, 1) * 255).astype(np.uint8); out[..., 3] = np.where(visible, np.where(lum > 0.05, 8, 255), 0)
        out[~visible] = 0
        save(Image.fromarray(out), f"{folder}/{f}.png")

def pack_icon():
    img = Image.new("RGBA", (256, 256), (18, 14, 34, 255)); d = ImageDraw.Draw(img)
    for i in range(256): d.line((0, i, 255, i), fill=(18 + i // 9, 14 + i // 14, 40 + i // 5, 255))
    big = packed_dome().resize((176, 176), Image.NEAREST); img.alpha_composite(big, (72, 66))
    img.alpha_composite(lens((255, 150, 60), (255, 220, 160), 1).resize((96, 96), Image.NEAREST), (6, 10))
    return img

def run(rp, bp, hole=True):
    t = f"{rp}/textures/{NS}"
    save(lens((236, 124, 48), (255, 196, 120), 1), f"{t}/items/enlarging_lens.png"); save(lens((52, 142, 226), (150, 214, 255), -1), f"{t}/items/reducing_lens.png")
    save(cannon(), f"{t}/items/black_hole_cannon.png"); save(packed_dome(), f"{t}/items/packed_dome.png")
    for f in ("top", "front", "side", "bottom"): save(bench(f), f"{t}/blocks/miniaturizer_{f}.png")
    save(glass_pane((222, 244, 252, 150), (190, 226, 240, 34)), f"{t}/blocks/dome_glass.png"); save(wood((116, 78, 46)), f"{t}/blocks/dome_base.png")
    save(exit_pad(), f"{t}/blocks/exit_pad.png"); save(Image.new("RGBA", (16, 16), (0, 0, 0, 0)), f"{t}/blocks/nothing.png")
    save(premul(64, lambda r, a: (255, np.clip(1 - r, 0, 1) ** 2.4)), f"{t}/particles/glow.png")
    save(premul(128, lambda r, a: (255, np.exp(-((r - 0.86) / 0.05) ** 2))), f"{t}/particles/ring.png")
    save(radial(128, lambda r, a: (np.dstack([np.full_like(r, 14), np.full_like(r, 8), np.full_like(r, 30)]), 0.55 * np.exp(-((r - 0.8) / 0.07) ** 2) * (0.7 + 0.3 * np.cos(3 * a + 9 * r)))), f"{t}/particles/warp.png")
    save(Image.new("RGBA", (4, 4), (255, 255, 255, 255)), f"{t}/particles/dot.png")
    icon = pack_icon(); save(icon, f"{rp}/pack_icon.png"); save(icon, f"{bp}/pack_icon.png")
    if hole: black_hole(f"{t}/black_hole")

if __name__ == "__main__":
    import sys; root = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); run(f"{root}/RP", f"{root}/BP")
