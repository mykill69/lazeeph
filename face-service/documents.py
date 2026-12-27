"""
LazeePH document check: is this photo an LTO driver's licence, OR or CR, and is it still valid?

Reads the printed text with RapidOCR (PP-OCRv4 models, Apache-2.0, bundled in the rapidocr_onnxruntime wheel; offline).
Images are read in memory and never written to disk; the text is not logged.

  licence  must say LAND TRANSPORTATION OFFICE and DRIVER'S LICENSE (not a student permit), carry a licence number
           like N01-23-456789, an expiration date that has not passed, and the rider's name.
           The OR/CR may be in someone else's name (a relative's or a friend's motorcycle): only the licence must be theirs.
  or       must be an LTO OFFICIAL RECEIPT with "valid until MM/YYYY" (or the renewal week) not passed.
  cr       must be an LTO CERTIFICATE OF REGISTRATION with a plate number.

This proves the photo looks like the real LTO document and is not expired. It can't ask LTO whether the
document is genuine: LTO has no public way to look a licence or registration up.
"""
import calendar
import datetime as dt
import re

import cv2
import numpy as np

_ocr = None


def _reader():
    global _ocr
    if _ocr is None:
        from rapidocr_onnxruntime import RapidOCR   # loaded on first use: the face check doesn't need it
        _ocr = RapidOCR()
    return _ocr


def read_text(img: np.ndarray) -> list:
    h, w = img.shape[:2]
    s = min(1.0, 1600 / max(h, w))   # phone photos are big; 1600 px reads as well and much faster
    if s < 1:
        img = cv2.resize(img, (int(w * s), int(h * s)), interpolation=cv2.INTER_AREA)
    res, _ = _reader()(img)
    return [r[1] for r in res or []]


def _flat(lines: list) -> str:
    """Upper case, letters and digits only: OCR often drops spaces ("OFFICIALRECEIPT") or a letter at a fold."""
    return re.sub(r'[^A-Z0-9]', '', ' '.join(lines).upper())


def _has(flat: str, *words: str) -> bool:
    return all(w in flat for w in words)


def _dates(text: str) -> list:
    """Full dates in YYYY/MM/DD or MM/DD/YYYY (also with - or .)."""
    out = []
    for y, m, d in re.findall(r'(?<!\d)((?:19|20)\d{2})[/.-](\d{1,2})[/.-](\d{1,2})(?!\d)', text):
        out.append((int(y), int(m), int(d)))
    for m, d, y in re.findall(r'(?<!\d)(\d{1,2})[/.-](\d{1,2})[/.-]((?:19|20)\d{2})(?!\d)', text):
        out.append((int(y), int(m), int(d)))
    good = []
    for y, m, d in out:
        try:
            good.append(dt.date(y, m, d))
        except ValueError:
            pass
    return good


def name_matches(lines: list, name: str) -> bool:
    """Every word of the typed name (2+ letters) is printed on the licence. OCR drops the spaces, so words are found
    inside the run of letters ("DELACRUZ,JUANSANTOS"); the order and a comma don't matter."""
    words = [w for w in re.sub(r'[^A-Z ]', ' ', name.upper().replace('Ñ', 'N')).split() if len(w) >= 2]
    flat = _flat(lines).replace('Ñ', 'N')
    return bool(words) and all(w in flat for w in words)


def check_licence(lines: list, today: dt.date, name: str | None = None) -> dict:
    flat, text = _flat(lines), ' '.join(lines).upper()
    if 'STUDENTPERMIT' in flat:
        return {'ok': False, 'reason': 'student_permit'}
    if not (_has(flat, 'DRIVERSLICEN') and ('TRANSPORTATI' in flat or 'LTO' in flat)):
        return {'ok': False, 'reason': 'not_licence'}
    m = re.search(r'(?<![A-Z0-9])([A-Z]\d{2})\s*-?\s*(\d{2})\s*-?\s*(\d{6})(?!\d)', text)
    number = f'{m.group(1)}-{m.group(2)}-{m.group(3)}' if m else None
    dates = _dates(text)
    expires = max(dates) if dates else None   # birth and issue dates are always earlier than the expiry
    if not number or not expires or expires.year < today.year - 20:
        return {'ok': False, 'reason': 'unreadable', 'number': number}
    if expires < today:
        return {'ok': False, 'reason': 'expired', 'number': number, 'expires': expires.isoformat()}
    if name is not None and not name_matches(lines, name):
        return {'ok': False, 'reason': 'name_mismatch', 'number': number, 'expires': expires.isoformat()}
    return {'ok': True, 'number': number, 'expires': expires.isoformat()}


def check_or(lines: list, today: dt.date) -> dict:
    flat, text = _flat(lines), ' '.join(lines).upper()
    if not (_has(flat, 'OFFICIALRECEIPT') and ('TRANSPORTATI' in flat or 'LTO' in flat)):
        return {'ok': False, 'reason': 'not_or'}
    found = []
    m = re.search(r'VA\w{0,3}D\s*UNTIL\s*(\d{1,2})\s*/\s*((?:19|20)\d{2})', text)
    if m and 1 <= int(m.group(1)) <= 12:   # "valid until 05/2028": the end of that month
        y, mo = int(m.group(2)), int(m.group(1))
        found.append(dt.date(y, mo, calendar.monthrange(y, mo)[1]))
    r = re.search(r'RENEWAL\s*ON\s*(.{0,40})', text)
    ds = _dates(r.group(1)) if r else []
    if ds:   # "due for renewal on 05/01/2028-05/07/2028": the last day of the renewal week
        found.append(max(ds))
    until = min(found) if found else None   # both printed: the earlier one, to be safe
    if not until:
        return {'ok': False, 'reason': 'unreadable'}
    if until < today:
        return {'ok': False, 'reason': 'expired', 'valid_until': until.isoformat()}
    return {'ok': True, 'valid_until': until.isoformat()}


def check_cr(lines: list, today: dt.date) -> dict:
    flat = _flat(lines)
    if not (_has(flat, 'CERTIFICATEOFREGISTRATION') and ('TRANSPORTATI' in flat or 'LTO' in flat)):
        return {'ok': False, 'reason': 'not_cr'}
    if 'PLATE' not in flat:
        return {'ok': False, 'reason': 'unreadable'}
    return {'ok': True}


CHECKS = {'licence': check_licence, 'or': check_or, 'cr': check_cr}


def check(docs: dict, decode, today: dt.date | None = None, name: str | None = None) -> dict:
    """docs: {'licence': b64, 'or': b64, 'cr': b64} (any of them). name: the rider's typed name, checked against the
    licence. Returns one result per document."""
    today = today or dt.date.today()
    out = {}
    for kind, b64 in docs.items():
        if kind not in CHECKS:
            raise ValueError('unknown document')
        lines = read_text(decode(b64))
        out[kind] = check_licence(lines, today, name) if kind == 'licence' else CHECKS[kind](lines, today)
    return out
