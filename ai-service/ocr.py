"""Number-plate OCR.

Strategy: crop the lower portion of a vehicle box (where plates sit),
upscale + grayscale/threshold, then try, in order:
  1. easyocr (if installed)  2. pytesseract (if installed + tesseract binary)
If neither engine is available, returns None -- the backend schema treats
vehicleNumber as nullable precisely for this case. Never fabricates text.
"""
import re
import threading

_reader = None
_reader_tried = False
_lock = threading.Lock()

PLATE_RE = re.compile(r"^[A-Z0-9]{4,12}$")


def _sanitize(text: str):
    cleaned = re.sub(r"[^A-Z0-9]", "", (text or "").upper())
    return cleaned if PLATE_RE.match(cleaned) else None


def ocr_available():
    engines = []
    try:
        import easyocr  # noqa: F401

        engines.append("easyocr")
    except Exception:
        pass
    try:
        import pytesseract  # noqa: F401

        engines.append("pytesseract")
    except Exception:
        pass
    return engines


def _get_reader():
    global _reader, _reader_tried
    if _reader_tried:
        return _reader
    with _lock:
        if _reader_tried:
            return _reader
        _reader_tried = True
        try:
            import easyocr

            _reader = easyocr.Reader(["en"], gpu=False, verbose=False)
        except Exception:
            _reader = None
    return _reader


def _preprocess(crop):
    import cv2

    gray = cv2.cvtColor(crop, cv2.COLOR_BGR2GRAY)
    gray = cv2.resize(gray, None, fx=3, fy=3, interpolation=cv2.INTER_CUBIC)
    return cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)[1]


def recognise_plate(image, bbox=None):
    """Returns {vehicleNumber: str|None, engine: str|None}."""
    import cv2

    if bbox and bbox.get("width", 0) > 0:
        x, y, w, h = int(bbox["x"]), int(bbox["y"]), int(bbox["width"]), int(bbox["height"])
        crop = image[y + h // 2 : y + h, x : x + w]
        if crop.size == 0:
            crop = image[y : y + h, x : x + w]
    else:
        crop = image
    if crop is None or crop.size == 0:
        return {"vehicleNumber": None, "engine": None}
    processed = _preprocess(crop)

    reader = _get_reader()
    if reader is not None:
        try:
            texts = reader.readtext(processed, detail=0)
            for t in texts:
                plate = _sanitize(t)
                if plate:
                    return {"vehicleNumber": plate, "engine": "easyocr"}
        except Exception:
            pass

    try:
        import pytesseract

        text = pytesseract.image_to_string(
            processed, config="--psm 7 -c tessedit_char_whitelist=ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"
        )
        plate = _sanitize(text)
        if plate:
            return {"vehicleNumber": plate, "engine": "pytesseract"}
    except Exception:
        pass

    return {"vehicleNumber": None, "engine": None}
