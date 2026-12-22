"""Reads an arched heading (common for university names): finds the letters that lie on a circle,
turns each one upright and lines them up so Tesseract can read them as a normal line."""
import math

from PIL import Image

WIDTH = 1100


def _components(mask, w, h):
    seen = bytearray(w * h)
    for start in range(w * h):
        if not mask[start] or seen[start]:
            continue
        seen[start] = 1
        stack, pixels = [start], []
        while stack:
            p = stack.pop()
            pixels.append(p)
            x, y = p % w, p // w
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (-1, -1), (1, -1), (-1, 1)):
                nx, ny = x + dx, y + dy
                if 0 <= nx < w and 0 <= ny < h:
                    q = ny * w + nx
                    if mask[q] and not seen[q]:
                        seen[q] = 1
                        stack.append(q)
        yield pixels


def _circle(points):
    """Least-squares circle through the points: (cx, cy, r) or None."""
    n = len(points)
    mx, my = sum(p[0] for p in points) / n, sum(p[1] for p in points) / n
    suu = suv = svv = suz = svz = sz = 0.0
    for x, y in points:
        u, v = x - mx, y - my
        z = u * u + v * v
        suu += u * u
        suv += u * v
        svv += v * v
        suz += u * z
        svz += v * z
        sz += z
    det = suu * svv - suv * suv
    if abs(det) < 1e-6:
        return None
    a = (suz * svv - svz * suv) / (2 * det)
    b = (svz * suu - suz * suv) / (2 * det)
    return mx + a, my + b, math.sqrt(a * a + b * b + sz / n)


def straighten(path):
    """A straight-line image of the arched heading in the top part of the page, or None."""
    img = Image.open(path).convert("RGB")
    img = img.resize((WIDTH, max(1, round(img.height * WIDTH / img.width))))
    top = img.crop((0, 0, WIDTH, min(img.height, int(img.height * 0.3) + 1)))
    gray = top.convert("L")
    w, h = gray.size
    mask = bytearray(1 if v < 125 else 0 for v in gray.tobytes())
    letters = []
    for pixels in _components(mask, w, h):
        xs, ys = [p % w for p in pixels], [p // w for p in pixels]
        bw, bh = max(xs) - min(xs) + 1, max(ys) - min(ys) + 1
        size = math.hypot(bw, bh)
        if 22 <= size <= 110 and bw <= 75 and bh <= 85 and len(pixels) >= 90:
            letters.append(((min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2, pixels))
    if len(letters) < 10:
        return None
    # the circle that passes through the most letter centres (tried on triples spread across the page)
    letters.sort(key=lambda c: c[0])
    pts = [(c[0], c[1]) for c in letters]
    n, best = len(pts), []
    for i in range(n):
        for k in range(i + 6, n):
            fit = _circle([pts[i], pts[(i + k) // 2], pts[k]])
            # an upward arch: centre below the letters, clearly curved but not a small round seal
            if not fit or not (WIDTH * 0.3 < fit[2] < WIDTH * 1.5) or fit[1] < pts[(i + k) // 2][1]:
                continue
            inliers = [j for j, p in enumerate(pts) if abs(math.hypot(p[0] - fit[0], p[1] - fit[1]) - fit[2]) < 9]
            if len(inliers) > len(best):
                best = inliers
    if len(best) < 10:
        return None
    fit = _circle([pts[j] for j in best])
    if not fit:
        return None
    cx, cy, radius = fit
    ys = [pts[j][1] for j in best]
    xs = [pts[j][0] for j in best]
    # a straight heading is left to the normal OCR pass
    if max(ys) - min(ys) < 45 or max(xs) - min(xs) < WIDTH * 0.45:
        return None
    glyphs = []
    for j in best:
        x, y, pixels = letters[j]
        angle = math.degrees(math.atan2(x - cx, cy - y))
        xs_, ys_ = [p % w for p in pixels], [p // w for p in pixels]
        x0, y0 = min(xs_), min(ys_)
        tile = Image.new("L", (max(xs_) - x0 + 1, max(ys_) - y0 + 1), 0)
        for p in pixels:
            tile.putpixel((p % w - x0, p // w - y0), 255)
        tile = tile.rotate(angle, expand=True, resample=Image.BICUBIC)
        tile = tile.crop(tile.getbbox())
        glyphs.append((math.radians(angle) * radius, tile))
    glyphs.sort(key=lambda g: g[0])
    height = sorted(t.height for _, t in glyphs)[len(glyphs) // 2]
    tallest = max(t.height for _, t in glyphs)
    gaps = [b[0] - a[0] - (a[1].width + b[1].width) / 2 for a, b in zip(glyphs, glyphs[1:])]
    # a word space is clearly wider than the usual gap between letters
    usual = sorted(gaps)[len(gaps) // 2]
    out = Image.new("L", (sum(t.width + 26 for _, t in glyphs) + 60, tallest + 40), 255)
    x = 30
    for index, (_, tile) in enumerate(glyphs):
        out.paste(0, (x, 20 + (tallest - tile.height) // 2), tile)
        x += tile.width + (22 if index < len(gaps) and gaps[index] > usual + height * 0.2 else 4)
    out = out.crop((0, 0, x + 30, out.height))
    return out.resize((out.width * 2, out.height * 2), Image.LANCZOS)
