"""Looks for "SAMPLE", "NOT VALID", "FAKE" and similar marks stamped across a document.
The normal OCR pass misses them because they are tilted and faint, so the stamp colour is
separated from the page and read again at a few angles."""
import os
import re
import subprocess

from PIL import Image, ImageChops

TESSERACT = os.getenv("TESSERACT_CMD") or "tesseract"
ANGLES = (-20, -30, -15, -25, -35, -45, 0, 20, 30, 45)

MARKS = (
    ("SAMPLE", re.compile(r"(?<![a-z])sample(?![a-z])")),
    ("SPECIMEN", re.compile(r"(?<![a-z])specimen(?![a-z])")),
    ("FAKE", re.compile(r"(?<![a-z])fake(?![a-z])")),
    # "not valid without seal" is normal wording on real documents
    ("NOT VALID", re.compile(r"(?<![a-z])not\s*(?:a\s+)?valid(?![a-z])(?!\s*(?:without|unless|if|after|for|until|in\s+case))")),
)


def find_marks(text):
    lowered = " ".join(str(text or "").lower().split())
    return [name for name, pattern in MARKS if pattern.search(lowered)]


def text_marks(text):
    """Marks in the ordinary OCR text. A lone lower-case "fake" inside a longer line is OCR noise
    (seen on a real card: "Ward fake Terai STATO"); a stamp is printed as FAKE / Fake, stands alone
    or is read on more than one line. Anything faint is still looked for by scan()."""
    lines = str(text or "").splitlines()
    out = []
    for name in find_marks(text):
        hits = [line for line in lines if name in find_marks(line)]
        word = name.lower()
        if (name == "NOT VALID" or len(hits) != 1 or hits[0].strip(" .*-_|").lower() == word
                or re.search(rf"(?<![A-Za-z])(?:{name}|{word.title()})(?![A-Za-z])", hits[0])):
            out.append(name)
    return out


def _layers(img):
    """Black-on-white pictures of (1) reddish stamp ink and (2) faint grey watermark."""
    r, g, b = img.split()
    red = ImageChops.subtract(r, g).point(lambda v: 255 if v > 35 else 0)
    yield ImageChops.invert(red)
    high = ImageChops.lighter(ImageChops.lighter(r, g), b)
    low = ImageChops.darker(ImageChops.darker(r, g), b)
    neutral = ImageChops.subtract(high, low).point(lambda v: 255 if v < 16 else 0)
    light = img.convert("L").point(lambda v: 255 if 195 <= v <= 240 else 0)
    yield ImageChops.invert(ImageChops.multiply(neutral, light))


def _read(picture, target, psm):
    picture.save(target)
    proc = subprocess.run([TESSERACT, target, "stdout", "-l", "eng", "--psm", psm],
                          capture_output=True, timeout=30)
    return find_marks(proc.stdout.decode("utf-8", "replace"))


def scan(path, workdir):
    img = Image.open(path).convert("RGB")
    scale = 1400 / max(img.size)
    img = img.resize((max(1, int(img.width * scale)), max(1, int(img.height * scale))))
    # decorative borders are not part of a stamp
    dx, dy = int(img.width * 0.06), int(img.height * 0.06)
    img = img.crop((dx, dy, img.width - dx, img.height - dy))
    target = os.path.join(workdir, "mark.png")
    layers = list(_layers(img))
    hits = {}
    for angle in ANGLES:
        for layer in layers:
            if layer.histogram()[0] < 500:  # nothing of this colour on the page
                continue
            found = _read(layer.rotate(angle, expand=True, fillcolor=255), target, "11")
            for name in found:
                hits[name] = hits.get(name, 0) + 1
                if hits[name] >= 2:  # a real stamp is read more than once; OCR noise is not
                    return [name]
    return ["?" + name for name in hits]
