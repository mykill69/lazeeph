"""
LazeePH face check: is the person in front of the camera real, alive, and the same person as on their licence?

Runs next to the Laravel API on the same machine, at 127.0.0.1 only, and answers POST /check (face) and
POST /documents (is this an LTO licence / OR / CR, and not expired: see documents.py).
Images arrive in the request, are checked in memory and are never written to disk.

Checks, all must pass:
  1. One clear face in every frame (not too dark, not too blurry, not too far).
  2. Live head movement in the random order the server asked for (centre, then left and right). A photo or a
     replayed video can't follow a new random order, and a flat photo tilted in front of the camera doesn't
     change its face geometry the way a real head does.
  3. The same person in every frame (no swapping faces half-way).
  4. Not a photo or screen: two MiniFASNet anti-spoofing models (Apache-2.0, minivision-ai) look for the
     signs of a recaptured image (paper, phone or monitor in front of the camera, incl. a video call).
  5. The face matches the licence photo (SFace, OpenCV Zoo, Apache-2.0).
  6. The face is not already registered to another account.

Models (in ./models, open source, offline):
  face_detection_yunet_2023mar.onnx      YuNet face detector, OpenCV Zoo (MIT)
  face_recognition_sface_2021dec.onnx    SFace face recognition, OpenCV Zoo (Apache-2.0)
  2.7_80x80_MiniFASNetV2.onnx            MiniFASNet anti-spoofing (Apache-2.0), ONNX export from the deepface project
  4_0_0_80x80_MiniFASNetV1SE.onnx        MiniFASNet anti-spoofing (Apache-2.0), ONNX export from the deepface project

No free tool can promise to stop every deepfake: this lowers the risk a lot, and staff still approve every rider.

Run:  FACE_SERVICE_KEY=... .venv/Scripts/python face_service.py      (port: FACE_SERVICE_PORT, default 8765)
"""
import base64
import hmac
import json
import os
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import cv2
import numpy as np
import onnxruntime as ort

import documents

HERE = os.path.dirname(os.path.abspath(__file__))
M = lambda f: os.path.join(HERE, 'models', f)

# Thresholds. SFace's own recommended "same person" cosine is 0.363; licence photos are small and old, so we
# keep that floor instead of lowering it: a wrong person must not pass.
MATCH_MIN = float(os.environ.get('FACE_MATCH_MIN', '0.363'))
SAME_PERSON_MIN = 0.45      # between live frames of the same session (turned heads score lower than frontal)
DUPLICATE_MIN = 0.55        # another account's face this close is treated as the same person
REAL_MIN = float(os.environ.get('FACE_REAL_MIN', '0.80'))   # anti-spoofing: "real" confidence on frontal frames
YAW_TURN = 0.18             # how far the nose must move off the eye line for a head turn
YAW_CENTRE = 0.12
# A head turned to the person's own LEFT moves the nose to the RIGHT of an unmirrored camera image (+1).
# If a device's camera delivers mirrored frames, set FACE_YAW_SIGN=-1.
YAW_SIGN = float(os.environ.get('FACE_YAW_SIGN', '1'))
MAX_FRAMES = 16
MAX_IMAGE_BYTES = 3_000_000
MAX_DOC_BYTES = 6_500_000      # Laravel accepts document photos up to 6 MB

_lock = threading.Lock()   # OpenCV DNN objects are not thread-safe: one check at a time
LOCK_WAIT = float(os.environ.get('FACE_LOCK_WAIT', 45))   # seconds a request may wait for its turn
detector = cv2.FaceDetectorYN.create(M('face_detection_yunet_2023mar.onnx'), '', (320, 320), 0.8, 0.3, 50)
recognizer = cv2.FaceRecognizerSF.create(M('face_recognition_sface_2021dec.onnx'), '')
spoof_a = ort.InferenceSession(M('2.7_80x80_MiniFASNetV2.onnx'), providers=['CPUExecutionProvider'])
spoof_b = ort.InferenceSession(M('4_0_0_80x80_MiniFASNetV1SE.onnx'), providers=['CPUExecutionProvider'])


class Reject(Exception):
    pass


def decode(b64: str) -> np.ndarray:
    raw = base64.b64decode(b64, validate=True)
    if len(raw) > MAX_IMAGE_BYTES:
        raise Reject('image_too_large')
    img = cv2.imdecode(np.frombuffer(raw, np.uint8), cv2.IMREAD_COLOR)
    if img is None:
        raise Reject('bad_image')
    h, w = img.shape[:2]
    s = 960 / max(h, w)
    return cv2.resize(img, (int(w * s), int(h * s))) if s < 1 else img


def decode_document(b64: str) -> np.ndarray:
    """Documents keep their full size: small print needs it (documents.read_text scales them down to 1600 px)."""
    raw = base64.b64decode(b64, validate=True)
    if len(raw) > MAX_DOC_BYTES:
        raise Reject('image_too_large')
    img = cv2.imdecode(np.frombuffer(raw, np.uint8), cv2.IMREAD_COLOR)
    if img is None:
        raise Reject('bad_image')
    return img


def faces(img: np.ndarray) -> np.ndarray:
    h, w = img.shape[:2]
    detector.setInputSize((w, h))
    _, found = detector.detect(img)
    return found if found is not None else np.zeros((0, 15), np.float32)


def one_face(img: np.ndarray, small_ok: bool = False) -> np.ndarray:
    f = faces(img)
    f = f[f[:, 14] >= 0.85]
    if len(f) == 0:
        raise Reject('no_face')
    if len(f) > 1 and not small_ok:
        # Another clear face in the frame (a second person, or a photo held up next to you).
        areas = sorted(f[:, 2] * f[:, 3], reverse=True)
        if areas[1] > areas[0] * 0.15:
            raise Reject('more_than_one_face')
    return f[np.argmax(f[:, 2] * f[:, 3])]


SHARP_MIN = float(os.environ.get('FACE_SHARP_MIN', '12'))   # see quality(): normalised, so camera size doesn't matter
DEBUG = os.environ.get('FACE_DEBUG', '0') == '1'             # print the numbers (never images) to the console


def quality(img: np.ndarray, face: np.ndarray) -> dict:
    """Size, brightness and sharpness of the face. Sharpness is measured on the face scaled to 128x128,
    so a soft laptop webcam and a sharp phone camera are judged the same way."""
    h, w = img.shape[:2]
    x, y, fw, fh = [int(v) for v in face[:4]]
    crop = img[max(y, 0):max(y, 0) + max(fh, 1), max(x, 0):max(x, 0) + max(fw, 1)]
    if crop.size == 0:
        return {'size': 0.0, 'light': 0.0, 'sharp': 0.0}
    g = cv2.resize(cv2.cvtColor(crop, cv2.COLOR_BGR2GRAY), (128, 128))
    return {'size': float(face[2] / w), 'light': float(g.mean()), 'sharp': float(cv2.Laplacian(g, cv2.CV_64F).var())}


def pose(face: np.ndarray) -> tuple:
    """(yaw, pitch) from the five landmarks: eyes, nose tip, mouth corners."""
    rex, rey, lex, ley, nx, ny, rmx, rmy, lmx, lmy = face[4:14]
    eye_mid_x, eye_mid_y = (rex + lex) / 2, (rey + ley) / 2
    eye_dist = max(np.hypot(lex - rex, ley - rey), 1.0)
    mouth_y = (rmy + lmy) / 2
    yaw = (nx - eye_mid_x) / eye_dist * YAW_SIGN
    pitch = (ny - eye_mid_y) / max(mouth_y - eye_mid_y, 1.0)   # ~0.5 looking straight; smaller looking up
    return float(yaw), float(pitch)


def embedding(img: np.ndarray, face: np.ndarray) -> np.ndarray:
    return recognizer.feature(recognizer.alignCrop(img, face)).flatten()


def cosine(a: np.ndarray, b: np.ndarray) -> float:
    return float(np.dot(a, b) / (np.linalg.norm(a) * np.linalg.norm(b) + 1e-9))


def _box(w, h, face, scale):
    x, y, bw, bh = face[:4]
    scale = min((h - 1) / bh, (w - 1) / bw, scale)
    nw, nh = bw * scale, bh * scale
    cx, cy = x + bw / 2, y + bh / 2
    x1, y1, x2, y2 = cx - nw / 2, cy - nh / 2, cx + nw / 2, cy + nh / 2
    if x1 < 0: x2 -= x1; x1 = 0
    if y1 < 0: y2 -= y1; y1 = 0
    if x2 > w - 1: x1 -= x2 - w + 1; x2 = w - 1
    if y2 > h - 1: y1 -= y2 - h + 1; y2 = h - 1
    return int(x1), int(y1), int(x2), int(y2)


def real_score(img: np.ndarray, face: np.ndarray) -> float:
    """Probability that this face is a live person, not paper or a screen (MiniFASNet x2, class 1 = real)."""
    h, w = img.shape[:2]
    total = np.zeros(3)
    for sess, scale in ((spoof_a, 2.7), (spoof_b, 4.0)):
        x1, y1, x2, y2 = _box(w, h, face, scale)
        crop = cv2.resize(img[y1:y2 + 1, x1:x2 + 1], (80, 80)).astype(np.float32)[None]
        total += sess.run(None, {sess.get_inputs()[0].name: crop})[0][0]
    return float(total[1] / 2)


def check(req: dict) -> dict:
    steps = req.get('steps') or []
    frames = req.get('frames') or []
    if not frames or len(frames) > MAX_FRAMES or not steps or steps[0] != 'center':
        raise Reject('bad_request')
    reasons = []

    # 1-3. Each frame: the face, its quality, pose and embedding. A frame without a usable face (mid-turn,
    # motion blur) is skipped; a move fails only when none of its frames is usable.
    seen, problems = {}, {}
    for fr in frames:
        step = fr.get('step')
        if step not in steps:
            raise Reject('bad_request')
        img = decode(fr['image'])
        try:
            face = one_face(img)
        except Reject as e:
            if str(e) == 'more_than_one_face':
                raise
            problems.setdefault(step, []).append(str(e))
            continue
        q = quality(img, face)
        seen.setdefault(step, []).append((img, face, pose(face), embedding(img, face), q))
        if DEBUG:
            print(f'  {step:6} size={q["size"]:.2f} light={q["light"]:.0f} sharp={q["sharp"]:.1f} yaw={pose(face)[0]:+.2f} pitch={pose(face)[1]:.2f}', flush=True)
    for s in steps:
        if s not in seen:
            if DEBUG:
                print(f'  {s:6} no usable face: {problems.get(s)}', flush=True)
            reasons.append('no_face' if s == 'center' else f'move_{s}')
    if 'center' not in seen:
        return {'passed': False, 'reasons': reasons}

    # The sharpest frontal frame is the one compared with the licence and kept for the reviewer.
    centre_img, centre_face, (cy, cp), centre_emb, cq = max(seen['center'], key=lambda x: x[4]['sharp'])
    if cq['size'] < 0.18:
        reasons.append('face_too_far')
    if cq['light'] < 50:
        reasons.append('too_dark')
    if cq['sharp'] < SHARP_MIN:
        reasons.append('too_blurry')
    if abs(cy) > YAW_CENTRE:
        reasons.append('look_straight')

    # 2. The moves, in the order asked (each step is judged on its best frame).
    moves = {}
    for s in steps[1:]:
        if s not in seen:
            moves[s] = False
            continue
        ys = [p[0] for _, _, p, _, _ in seen[s]]
        if s == 'left':
            ok = max(ys) >= YAW_TURN
        elif s == 'right':
            ok = min(ys) <= -YAW_TURN
        else:
            raise Reject('bad_request')
        moves[s] = ok
        if not ok:
            reasons.append(f'move_{s}')
    live = all(moves.values()) and 'look_straight' not in reasons

    # 3. Same person throughout.
    same = min(cosine(centre_emb, e) for frs in seen.values() for _, _, _, e, _ in frs)
    if same < SAME_PERSON_MIN:
        reasons.append('different_people')

    # 4. Photo / screen: judged on the frontal frames (the models are trained on frontal faces).
    real = min(real_score(img, f) for img, f, _, _, _ in seen['center'])
    if real < REAL_MIN:
        reasons.append('not_live')

    # 5. Licence photo.
    match = None
    if req.get('id_photo'):
        try:
            id_img = decode(req['id_photo'])
            id_face = one_face(id_img, small_ok=True)
            match = cosine(centre_emb, embedding(id_img, id_face))
            if match < MATCH_MIN:
                reasons.append('not_same_as_id')
        except Reject as e:
            reasons.append('id_' + str(e))
    else:
        reasons.append('id_missing')

    # 6. Already registered to someone else.
    duplicates = []
    for k in req.get('known') or []:
        try:
            if cosine(centre_emb, np.asarray(k['embedding'], np.float32)) >= DUPLICATE_MIN:
                duplicates.append(k['id'])
        except (KeyError, ValueError, TypeError):
            continue
    if duplicates:
        reasons.append('face_on_another_account')

    if DEBUG:
        print(f'  result: match={match} real={real:.3f} same={same:.3f} moves={moves} reasons={reasons}', flush=True)
    ok, buf = cv2.imencode('.jpg', centre_img, [cv2.IMWRITE_JPEG_QUALITY, 88])
    return {
        'passed': not reasons, 'reasons': reasons, 'live': live, 'moves': moves,
        'match': None if match is None else round(match, 4), 'real': round(real, 4), 'same_person': round(same, 4),
        'duplicates': duplicates, 'embedding': [round(float(v), 6) for v in centre_emb],
        'selfie': base64.b64encode(buf.tobytes()).decode() if ok else None,
    }


def _key_from_backend_env() -> str:
    """On the laptop: read FACE_SERVICE_KEY from backend/.env so it is set in one place only."""
    try:
        with open(os.path.join(HERE, '..', 'backend', '.env'), encoding='utf-8') as f:
            for line in f:
                if line.startswith('FACE_SERVICE_KEY='):
                    return line.split('=', 1)[1].strip().strip('"')
    except OSError:
        pass
    return ''


KEY = os.environ.get('FACE_SERVICE_KEY') or _key_from_backend_env()


class Handler(BaseHTTPRequestHandler):
    def _send(self, code: int, body: dict):
        data = json.dumps(body).encode()
        self.send_response(code)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        self._send(200, {'status': 'ok'}) if self.path == '/health' else self._send(404, {'error': 'not_found'})

    def do_POST(self):
        if self.path not in ('/check', '/documents'):
            return self._send(404, {'error': 'not_found'})
        if not KEY or not hmac.compare_digest(self.headers.get('X-Face-Key', ''), KEY):
            return self._send(401, {'error': 'unauthorized'})
        size = int(self.headers.get('Content-Length') or 0)
        if size <= 0 or size > MAX_FRAMES * MAX_IMAGE_BYTES * 1.4 + 4_000_000:
            return self._send(413, {'error': 'too_large'})
        try:
            req = json.loads(self.rfile.read(size))
            # One check at a time. Waiting longer than LOCK_WAIT means a queue of sign-ups: answer "busy" so the app
            # can say "try again in a minute" instead of the web server timing out after the work is done.
            if not _lock.acquire(timeout=LOCK_WAIT):
                return self._send(503, {'error': 'busy'})
            try:
                if self.path == '/documents':
                    return self._send(200, {'documents': documents.check(req.get('documents') or {}, decode_document, name=req.get('name'))})
                return self._send(200, check(req))
            finally:
                _lock.release()
        except Reject as e:
            return self._send(200, {'passed': False, 'reasons': [str(e)]})
        except (ValueError, KeyError, TypeError):
            return self._send(400, {'error': 'bad_request'})

    def log_message(self, fmt, *args):   # no request logging: nothing about faces in the logs
        pass


if __name__ == '__main__':
    if not KEY:
        sys.exit('Set FACE_SERVICE_KEY (the same value as FACE_SERVICE_KEY in backend/.env).')
    port = int(os.environ.get('FACE_SERVICE_PORT', '8765'))
    threading.Thread(target=documents._reader, daemon=True).start()   # load the OCR models now, not on the first rider
    print(f'LazeePH face check on 127.0.0.1:{port}')
    ThreadingHTTPServer(('127.0.0.1', port), Handler).serve_forever()
