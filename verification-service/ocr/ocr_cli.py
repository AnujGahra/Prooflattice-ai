#!/usr/bin/env python3
"""Local OCR worker. Reads raw document bytes from stdin and returns OCR text as UTF-8 JSON."""
import json
import os
import subprocess
import sys
import tempfile

TESSERACT = os.getenv("TESSERACT_CMD") or "tesseract"
MAX_PAGES = int(os.getenv("OCR_MAX_PAGES", "4"))
TIMEOUT = int(os.getenv("OCR_TIMEOUT_SECONDS", "90"))


def out(obj):
    sys.stdout.buffer.write(json.dumps(obj, ensure_ascii=False).encode("utf-8", "replace"))
    sys.stdout.flush()


def language():
    forced = os.getenv("OCR_LANG", "").strip()
    if forced:
        return forced
    try:
        langs = subprocess.run([TESSERACT, "--list-langs"], capture_output=True,
                               text=True, timeout=20).stdout.split()
        return "eng+hin" if "hin" in langs else "eng"
    except Exception:
        return "eng"


def tesseract(image_path, lang, psm):
    proc = subprocess.run([TESSERACT, image_path, "stdout", "-l", lang, "--psm", str(psm)],
                          capture_output=True, timeout=TIMEOUT)
    return proc.stdout.decode("utf-8", "replace")


def prepare(path, workdir):
    try:
        from PIL import Image, ImageOps, ImageEnhance, ImageFilter
        img = ImageOps.exif_transpose(Image.open(path)).convert("L")
        if img.width < 1800:
            scale = 1800 / img.width
            img = img.resize((int(img.width * scale), int(img.height * scale)))
        img = ImageEnhance.Contrast(img).enhance(1.25)
        img = img.filter(ImageFilter.SHARPEN)
        target = os.path.join(workdir, "prep.png")
        img.save(target)
        return target
    except Exception:
        return path


def ocr_image(path, lang, workdir):
    prepared = prepare(path, workdir)
    # Complementary page segmentation modes help cards and certificates.
    primary = tesseract(prepared, lang, 3)
    block = tesseract(prepared, lang, 6)
    sparse = tesseract(prepared, lang, 11)
    extra = ""
    if "hin" in lang:
        # Mixed eng+hin often garbles Latin names on ID cards: also read in English only,
        # from both the enhanced and the untouched image.
        extra = "\n".join((tesseract(prepared, "eng", 6), tesseract(path, "eng", 11)))
    seen, lines = set(), []
    for line in (primary + "\n" + block + "\n" + sparse + "\n" + extra + "\n" + near_dob(path, lang, workdir)
                 + "\n" + tesseract(flatten(path, workdir), lang, 11)).splitlines():
        value = " ".join(line.split()).strip()
        key = value.casefold()
        if value and key not in seen:
            seen.add(key)
            lines.append(value)
    heading = arched_heading(path, lang, workdir)
    if heading:
        lines.insert(0, heading)
    return "\n".join(lines)


def flatten(path, workdir):
    """Removes uneven photo lighting so that only the dark print is left, on white."""
    try:
        from PIL import Image, ImageChops, ImageFilter, ImageOps
        img = ImageOps.exif_transpose(Image.open(path)).convert("L")
        scale = max(1.0, 2400 / img.width)
        img = img.resize((int(img.width * scale), int(img.height * scale)), Image.LANCZOS)
        ink = ImageChops.subtract(img.filter(ImageFilter.BoxBlur(25)), img)
        target = os.path.join(workdir, "flat.png")
        ink.point(lambda v: 0 if v > 22 else 255).save(target)
        return target
    except Exception:
        return path


def near_dob(path, lang, workdir):
    """ID cards print the holder's name just above the date of birth: zoom in there and read again."""
    try:
        import re
        from PIL import Image, ImageOps
        img = ImageOps.exif_transpose(Image.open(path)).convert("L")
        prepared = prepare(path, workdir)
        scale = Image.open(prepared).width / img.width
        tsv = subprocess.run([TESSERACT, prepared, "stdout", "-l", lang, "--psm", "11", "tsv"],
                             capture_output=True, timeout=TIMEOUT).stdout.decode("utf-8", "replace")
        for row in tsv.splitlines()[1:]:
            c = row.split("\t")
            if len(c) == 12 and re.search(r"\d{2}[/-]\d{2}[/-]\d{4}", c[11]):
                x, y, w, h = (int(int(v) / scale) for v in c[6:10])
                crop = img.crop((max(0, x - 3 * w), max(0, y - 6 * h), min(img.width, x + 2 * w), min(img.height, y + 2 * h)))
                zoom = max(1.0, min(6.0, 48 / max(h, 1)))
                crop = ImageOps.autocontrast(crop.resize((int(crop.width * zoom), int(crop.height * zoom)), Image.LANCZOS))
                target = os.path.join(workdir, "dob.png")
                crop.save(target)
                return tesseract(target, "eng", 6) + "\n" + tesseract(target, lang, 6)
    except Exception as exc:
        sys.stderr.write(f"zoom pass failed: {exc}")
    return ""


def arched_heading(path, lang, workdir):
    """Curved headings are not read by Tesseract as they are; straighten them first."""
    try:
        sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
        from arc_text import straighten
        line = straighten(path)
        if line is None:
            return ""
        target = os.path.join(workdir, "arc.png")
        line.save(target)
        text = " ".join(tesseract(target, "eng", 7).split())
        return text if len(text) >= 8 else ""
    except Exception:
        return ""


def fake_marks(source, text, workdir):
    """SAMPLE / NOT VALID / FAKE stamps, from the text and from the page picture."""
    try:
        sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
        from watermark import scan, text_marks
        found = text_marks(text)
        if not found:
            picture = source
            if source.endswith(".pdf"):
                import fitz
                picture = os.path.join(workdir, "first-page.png")
                with fitz.open(source) as doc:
                    doc[0].get_pixmap(dpi=150).save(picture)
            found = scan(picture, workdir)
        return found
    except Exception as exc:
        sys.stderr.write(f"watermark check failed: {exc}")
        return []


def where(text):
    """The lines a fake/sample mark was read from (digits hidden), so an admin can check the claim."""
    import re
    from watermark import find_marks, text_marks
    if not text_marks(text):
        return []
    lines = [re.sub(r"\d", "#", line)[:80] for line in text.splitlines() if find_marks(line)]
    return lines[:3]


def main():
    try:
        raw = sys.stdin.buffer.read()
        ext = sys.argv[1] if len(sys.argv) > 1 else ""
        if not raw or ext not in (".pdf", ".png", ".jpg", ".jpeg", ".webp"):
            out({"text": "", "method": "none", "error": "invalid in-memory document"})
            return
        lang = language()
        with tempfile.TemporaryDirectory(prefix="prooflattice-ocr-") as workdir:
            source = os.path.join(workdir, "source" + ext)
            with open(source, "wb") as fh:
                fh.write(raw)
            if raw.startswith(b"%PDF-"):
                import fitz
                doc = fitz.open(stream=raw, filetype="pdf")
                parts, method = [], "pdf-text"
                for index, page in enumerate(doc):
                    if index >= MAX_PAGES:
                        break
                    # A PDF may contain an incomplete or stale hidden text layer.
                    # Always OCR a rendered page as well, then merge both sources;
                    # never let a >40-character but incorrect text layer suppress OCR.
                    native_text = page.get_text().strip()
                    png = os.path.join(workdir, f"page{index}.png")
                    page.get_pixmap(dpi=300).save(png)
                    image_text = ocr_image(png, lang, workdir)
                    if image_text:
                        method = "pdf-hybrid"
                    seen, merged = set(), []
                    for line in (native_text + "\n" + image_text).splitlines():
                        value = " ".join(line.split()).strip()
                        key = value.casefold()
                        if value and key not in seen:
                            seen.add(key)
                            merged.append(value)
                    parts.append("\n".join(merged))
                doc.close()
                text = "\n".join(parts)
                out({"text": text, "method": method, "error": None, "marks": fake_marks(source, text, workdir), "where": where(text)})
            else:
                text = ocr_image(source, lang, workdir)
                out({"text": text, "method": "image-ocr", "error": None, "marks": fake_marks(source, text, workdir), "where": where(text)})
    except FileNotFoundError:
        out({"text": "", "method": "none", "error": "Tesseract is not installed or TESSERACT_CMD is wrong"})
    except Exception as exc:
        out({"text": "", "method": "none", "error": str(exc)[:300]})


if __name__ == "__main__":
    main()
