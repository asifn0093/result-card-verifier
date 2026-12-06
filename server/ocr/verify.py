"""Reads a result card (image or PDF) with OCR and checks the typed marks.
Usage: python verify.py <file> <obtained> [total] [name]
Prints one JSON object to stdout.

Why several passes: result cards are often tilted phone photos with a
watermark, and one OCR setting rarely reads the whole marks table. We read
the card several ways and combine the evidence:
  1. the written sentence "obtained marks Seven Hundred Fifty Five"
  2. numbers found in the marks table across multiple OCR passes
"""
import sys, json, re, difflib
import cv2
import numpy as np
import pytesseract
from PIL import Image

NUM = re.compile(r"\d+(?:\.\d+)?")

ONES = {"zero":0,"one":1,"two":2,"three":3,"four":4,"five":5,"six":6,"seven":7,"eight":8,"nine":9,
        "ten":10,"eleven":11,"twelve":12,"thirteen":13,"fourteen":14,"fifteen":15,"sixteen":16,
        "seventeen":17,"eighteen":18,"nineteen":19}
TENS = {"twenty":20,"thirty":30,"forty":40,"fifty":50,"sixty":60,"seventy":70,"eighty":80,"ninety":90}
ALL_WORDS = list(ONES) + list(TENS) + ["hundred", "thousand"]

def load_pages(path):
    if path.lower().endswith(".pdf"):
        from pdf2image import convert_from_path
        return [cv2.cvtColor(np.array(p), cv2.COLOR_RGB2GRAY) for p in convert_from_path(path, dpi=250)]
    img = cv2.imdecode(np.fromfile(path, dtype=np.uint8), cv2.IMREAD_GRAYSCALE)
    if img is None:
        img = cv2.cvtColor(np.array(Image.open(path).convert("RGB")), cv2.COLOR_RGB2GRAY)
    return [img]

def norm(n):
    return str(float(n)).rstrip("0").rstrip(".")

def prepared_versions(gray):
    """Same page, prepared three ways, so at least one is readable."""
    h, w = gray.shape
    long_side = max(h, w)
    s2 = 2 if long_side < 2200 else 1
    up = cv2.resize(gray, None, fx=s2, fy=s2, interpolation=cv2.INTER_CUBIC) if s2 > 1 else gray
    blur = cv2.GaussianBlur(up, (3, 3), 0)
    adapt = cv2.adaptiveThreshold(blur, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, cv2.THRESH_BINARY, 41, 15)
    otsu = cv2.threshold(blur, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)[1]
    up3 = cv2.resize(gray, None, fx=3, fy=3, interpolation=cv2.INTER_CUBIC) if long_side < 1800 else up
    adapt3 = cv2.adaptiveThreshold(cv2.GaussianBlur(up3, (3, 3), 0), 255,
                                   cv2.ADAPTIVE_THRESH_GAUSSIAN_C, cv2.THRESH_BINARY, 41, 15)
    return {"plain": up, "adaptive": adapt, "otsu": otsu, "adaptive3": adapt3}

def words_to_number(words):
    total, current, seen = 0, 0, False
    for w in words:
        if w in ONES:
            current += ONES[w]; seen = True
        elif w in TENS:
            current += TENS[w]; seen = True
        elif w == "hundred":
            current = max(current, 1) * 100; seen = True
        elif w == "thousand":
            total += max(current, 1) * 1000; current = 0; seen = True
    return total + current if seen else None

def marks_in_words(text):
    """Find 'obtained marks Seven Hundred Fifty Five' even with small OCR typos."""
    m = re.search(r"obtained\s+marks?\s+([A-Za-z\s\-]{3,60})", text, re.I)
    if not m:
        return None
    tokens = re.findall(r"[a-z]+", m.group(1).lower())
    words = []
    for t in tokens:
        close = difflib.get_close_matches(t, ALL_WORDS, n=1, cutoff=0.8)
        if close:
            words.append(close[0])
        elif words:
            break  # sentence ended
    return words_to_number(words) if words else None

def main():
    path, obtained = sys.argv[1], sys.argv[2]
    total = sys.argv[3] if len(sys.argv) > 3 and sys.argv[3] else None
    name = sys.argv[4] if len(sys.argv) > 4 else ""

    gray = load_pages(path)[0]
    pass_numbers = []      # one set of numbers per OCR pass
    all_text = []
    versions = prepared_versions(gray)
    for label, psm in (("plain", 6), ("plain", 11), ("adaptive", 11), ("adaptive", 12)):
        text = pytesseract.image_to_string(versions[label], config=f"--psm {psm}")
        all_text.append(text)
        pass_numbers.append({norm(n) for n in NUM.findall(text)})

    hits = lambda value: sum(1 for s in pass_numbers if value in s)

    # The total is often printed small in the table footer. If it was not seen
    # yet, keep reading the card with stronger settings before giving up.
    if total and hits(norm(total)) == 0:
        for label, psm in (("adaptive3", 11), ("adaptive3", 12), ("otsu", 11)):
            text = pytesseract.image_to_string(versions[label], config=f"--psm {psm}")
            all_text.append(text)
            pass_numbers.append({norm(n) for n in NUM.findall(text)})
            if hits(norm(total)) >= 1:
                break

    joined = "\n".join(all_text)

    ob = norm(obtained)
    words_value = marks_in_words(joined)
    table_hits = hits(ob)

    if words_value is not None and norm(words_value) != ob:
        marks_match, how = False, "words_disagree"
    elif words_value is not None and norm(words_value) == ob:
        marks_match, how = True, "written_in_words"
    elif table_hits >= 2:
        marks_match, how = True, "table"
    else:
        marks_match, how = False, "not_found"

    result = {
        "marks_match": marks_match,
        "evidence": how,
        "typed_obtained": ob,
        "marks_in_words": words_value,
        "table_hits": table_hits,
        "name_found": bool(name) and all(p.lower() in joined.lower() for p in name.split()),
        "text_length": len(joined.strip()),
        "debug_text": joined[:1500],
    }
    if total:
        t = norm(total)
        result["typed_total"] = t
        # match      = the total was read on the card
        # impossible = total is smaller than the obtained marks (can never be right)
        # unconfirmed = the card photo was too faint to read the total
        if hits(t) >= 1:
            result["total_status"] = "match"
        elif float(t) < float(ob):
            result["total_status"] = "impossible"
        else:
            result["total_status"] = "unconfirmed"
        result["total_match"] = result["total_status"] != "impossible"
    print(json.dumps(result))

if __name__ == "__main__":
    try:
        main()
    except Exception as e:
        print(json.dumps({"error": str(e)}))
        sys.exit(1)
