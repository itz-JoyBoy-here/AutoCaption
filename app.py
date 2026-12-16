"""AutoCaption — upload a video of any length, get editable Hinglish/English captions.

One job only: captions. Speech is transcribed locally with faster-whisper
(Hindi + English speech becomes Roman-letter Hinglish, the same engine as
NeonClipping/AutoClipping), every word keeps its timing, and the editor lets
you fix words, drag caption blocks on a timeline, restyle them with all the
NeonClipping caption styles/fonts, and export a captioned MP4 (vertical,
horizontal, square or original) plus SRT/ASS/TXT.

Run:  python app.py   ->  http://127.0.0.1:8780
"""
import compat  # noqa: F401  (ffmpeg/PyAV shims, must run first)
import hashlib
import json
import os
import re
import shutil
import subprocess
import threading
import time
import uuid
from pathlib import Path

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

import brands
import capfix
import captions
import glossary
import llm

ROOT = Path(__file__).resolve().parent
DATA = Path(os.environ.get("AUTOCAPTION_DATA_DIR", ROOT / "data"))
PROJECTS = DATA / "projects"
PROJECTS.mkdir(parents=True, exist_ok=True)
glossary.setup(DATA)

app = FastAPI(title="AutoCaption")
JOBS = {}
JOBS_LOCK = threading.Lock()
CHUNK = 600.0        # transcribe in 10-minute pieces so any length works
OVERLAP = 3.0
VIDEO_EXTS = {".mp4", ".mov", ".mkv", ".webm", ".avi", ".m4v", ".mpg", ".mpeg", ".ts", ".wmv", ".flv"}
LANGUAGES = ("hinglish", "hi", "en", "auto")
SPEEDS = ("fast", "balanced", "accurate")
ASPECTS = {  # name -> (width, height) at 1080 reference; None = keep source
    "original": None,
    "vertical": (1080, 1920),
    "horizontal": (1920, 1080),
    "square": (1080, 1080),
    "portrait": (1080, 1350),
    "threefour": (1080, 1440),
}
FITS = ("fill", "blur", "pad")
DEFAULT_SETTINGS = {
    "caption_style": "karaoke",
    "anim": "highlight",
    "caption_font": "",
    "caption_size": "",
    "caption_color": "",
    "caption_active": "",
    "caption_outline": "",
    "caption_max_words": 4,
    "caption_y": 0.76,          # fraction of frame height
    "aspect": "original",
    "fit": "blur",
    "resolution": 1080,
}


# ---------------------------------------------------------------- projects
def _pid(value):
    if not re.fullmatch(r"[0-9a-f]{16}", str(value or "")):
        raise HTTPException(404, "Project not found")
    return value


def _dir(pid):
    return PROJECTS / _pid(pid)


def _meta(pid):
    path = _dir(pid) / "meta.json"
    if not path.exists():
        raise HTTPException(404, "Project not found")
    return json.loads(path.read_text(encoding="utf-8"))


def _save_meta(pid, meta):
    (_dir(pid) / "meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")


def _file_sha256(path):
    digest = hashlib.sha256()
    with Path(path).open("rb") as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _find_duplicate(digest, size):
    """Best existing project with identical bytes, or None.

    Older projects have no stored hash: same-size sources are hashed once
    and backfilled, so duplicates created before this check are recognised
    too. Prefer the copy with the most captioned words (never reopen an
    empty copy when a finished one exists), then the most recently updated.
    """
    matches = []
    for folder in PROJECTS.iterdir():
        meta_file = folder / "meta.json"
        if not meta_file.exists():
            continue
        try:
            meta = json.loads(meta_file.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        if meta.get("sha256") != digest:
            source = folder / str(meta.get("source") or "")
            try:
                if not source.is_file() or source.stat().st_size != size:
                    continue
                found = _file_sha256(source)
            except OSError:
                continue
            meta["sha256"], meta["size"] = found, size
            try:
                _save_meta(meta["id"], meta)
            except (OSError, KeyError):
                pass
            if found != digest:
                continue
        matches.append(meta)
    if not matches:
        return None
    return max(matches, key=lambda m: (len(m.get("words") or []), m.get("updated") or 0))


def probe(path):
    r = subprocess.run(
        ["ffprobe", "-v", "error", "-show_streams", "-show_format", "-of", "json", str(path)],
        capture_output=True, text=True, check=True, timeout=120)
    info = json.loads(r.stdout)
    video = next((s for s in info.get("streams", []) if s.get("codec_type") == "video"), None)
    if not video:
        raise ValueError("That file has no video stream.")
    rotation = 0
    for side in video.get("side_data_list", []) or []:
        if "rotation" in side:
            rotation = abs(int(side["rotation"])) % 360
    width, height = int(video["width"]), int(video["height"])
    if rotation in (90, 270):
        width, height = height, width
    duration = float(info.get("format", {}).get("duration") or video.get("duration") or 0)
    if duration <= 0:
        raise ValueError("Could not read the video duration.")
    has_audio = any(s.get("codec_type") == "audio" for s in info.get("streams", []))
    return {"width": width, "height": height, "duration": round(duration, 3), "has_audio": has_audio}


def clean_words(words, duration):
    out = []
    for w in words or []:
        try:
            start, end = float(w["start"]), float(w["end"])
            text = str(w["text"]).strip()
        except (KeyError, TypeError, ValueError):
            continue
        start = max(0.0, min(start, duration))
        end = max(start + 0.02, min(end, duration))
        if text:
            out.append({"start": round(start, 3), "end": round(end, 3), "text": text[:120]})
    out.sort(key=lambda w: (w["start"], w["end"]))
    return out


def clean_settings(body):
    body = body or {}
    settings = dict(DEFAULT_SETTINGS)
    style = body.get("caption_style", settings["caption_style"])
    if style not in captions.STYLE_NAMES:
        raise HTTPException(400, f"Unknown caption style: {style}")
    settings["caption_style"] = style
    anim = body.get("anim", settings["anim"])
    if anim not in captions.ANIMS:
        raise HTTPException(400, f"Unknown caption animation: {anim}")
    settings["anim"] = anim
    try:
        settings.update(brands.appearance(body))
    except ValueError as error:
        raise HTTPException(400, str(error))
    for key in ("caption_font", "caption_size", "caption_color", "caption_active", "caption_outline"):
        if key not in brands.appearance(body):
            settings[key] = ""
    if "caption_max_words" not in brands.appearance(body):
        settings["caption_max_words"] = DEFAULT_SETTINGS["caption_max_words"]
    try:
        settings["caption_y"] = max(0.05, min(0.97, float(body.get("caption_y", settings["caption_y"]))))
    except (TypeError, ValueError):
        raise HTTPException(400, "caption_y must be a number")
    aspect = body.get("aspect", settings["aspect"])
    if aspect not in ASPECTS:
        raise HTTPException(400, f"Unknown aspect: {aspect}")
    settings["aspect"] = aspect
    fit = body.get("fit", settings["fit"])
    if fit not in FITS:
        raise HTTPException(400, f"Unknown fit: {fit}")
    settings["fit"] = fit
    try:
        resolution = int(body.get("resolution", settings["resolution"]))
    except (TypeError, ValueError):
        raise HTTPException(400, "resolution must be a number")
    if resolution not in (720, 1080, 1440, 2160):
        raise HTTPException(400, "resolution must be 720, 1080, 1440 or 2160")
    settings["resolution"] = resolution
    return settings


def output_size(meta, settings):
    aspect = settings["aspect"]
    if aspect == "original":
        width, height = meta["width"], meta["height"]
        # keep the source size, only cap the long side at the chosen resolution x2 for 4K-ish sources
        cap = settings["resolution"] * 2
        if max(width, height) > cap:
            scale = cap / max(width, height)
            width, height = round(width * scale), round(height * scale)
    else:
        width, height = ASPECTS[aspect]
        scale = settings["resolution"] / 1080
        width, height = round(width * scale), round(height * scale)
    return width - width % 2, height - height % 2


# ---------------------------------------------------------------- jobs
def _job(kind, pid):
    job_id = uuid.uuid4().hex[:16]
    with JOBS_LOCK:
        JOBS[job_id] = {"id": job_id, "kind": kind, "project": pid, "status": "running",
                        "progress": 0, "message": "Starting", "error": "", "result": None}
    return job_id


def _update(job_id, **fields):
    with JOBS_LOCK:
        if job_id in JOBS:
            JOBS[job_id].update(fields)


def transcribe_project(job_id, pid, language, speed="balanced"):
    try:
        meta = _meta(pid)
        folder = _dir(pid)
        source = folder / meta["source"]
        duration = meta["duration"]
        fixes = glossary.entries()
        words, detected = [], language
        starts = [i * CHUNK for i in range(int(duration // CHUNK) + 1)] if duration > CHUNK else [0.0]
        for index, start in enumerate(starts):
            end = min(duration, start + CHUNK + (OVERLAP if start + CHUNK < duration else 0))
            keep_until = min(duration, start + CHUNK)

            def report(message, start=start, index=index):
                match = re.match(r"speech (\d+)/(\d+) s", message)
                if match and int(match.group(2)):
                    frac = (start + int(match.group(1))) / max(duration, 1)
                    _update(job_id, progress=min(97, int(frac * 100)),
                            message=f"Transcribing… {int(start + int(match.group(1)))}s / {int(duration)}s")
                else:
                    _update(job_id, message=message)

            model = {"fast": "small", "accurate": captions.large_v3()}.get(speed)
            result = captions.transcribe(source, start, end, folder / "cache",
                                          report=report, model=model,
                                          language=None if language == "auto" else language)
            detected = result.get("language") or detected
            for w in result.get("words", []):
                absolute = {"start": round(start + w["start"], 3),
                            "end": round(start + w["end"], 3), "text": w["text"]}
                if absolute["start"] < keep_until or index == len(starts) - 1:
                    words.append(absolute)
            _update(job_id, progress=min(97, int(keep_until / max(duration, 1) * 100)))
        # drop boundary duplicates from the overlap
        deduped = []
        for w in sorted(words, key=lambda x: x["start"]):
            if deduped and w["text"].lower() == deduped[-1]["text"].lower() \
                    and abs(w["start"] - deduped[-1]["start"]) < 1.0:
                continue
            deduped.append(w)
        words = glossary.fix_words(clean_words(deduped, duration), fixes)
        ai_fixed = 0
        if llm.config():
            _update(job_id, progress=98, message="AI fixing caption spelling…")
            words, ai_fixed = capfix.fix(words, title=meta.get("name", ""))
            words = glossary.fix_words(clean_words(words, duration), fixes)
        meta.update({"words": words, "language": language, "detected_language": detected,
                     "speed": speed, "ai_fixed": ai_fixed,
                     "status": "ready", "updated": time.time()})
        _save_meta(pid, meta)
        note = f"{len(words)} words captioned"
        if ai_fixed:
            note += f" · AI fixed {ai_fixed} words"
        _update(job_id, status="done", progress=100, message=note,
                result={"words": len(words), "ai_fixed": ai_fixed})
    except Exception as error:  # noqa: BLE001 - reported to the user, never swallowed
        _update(job_id, status="error", error=str(error), message="Transcription failed")


def export_project(job_id, pid):
    try:
        meta = _meta(pid)
        folder = _dir(pid)
        settings = clean_settings(meta.get("settings"))
        words = clean_words(meta.get("words"), meta["duration"])
        if not words:
            raise ValueError("No caption words to export. Generate captions first.")
        width, height = output_size(meta, settings)
        appearance = {k: settings[k] for k in brands.KEYS if settings.get(k) not in ("", None)}
        captions.write(words, settings["caption_style"], folder, "captions",
                       position=int(settings["caption_y"] * height),
                       width=width, height=height, anim=settings["anim"],
                       appearance=appearance)
        ass = folder / "captions.ass"
        out = folder / "export.mp4"
        source = folder / meta["source"]
        if settings["aspect"] == "original" and (width, height) == (meta["width"], meta["height"]):
            vf = f"ass={_ass_path(ass)}"
        elif settings["fit"] == "fill":
            vf = (f"scale={width}:{height}:force_original_aspect_ratio=increase,"
                  f"crop={width}:{height},ass={_ass_path(ass)}")
        elif settings["fit"] == "pad":
            vf = (f"scale={width}:{height}:force_original_aspect_ratio=decrease,"
                  f"pad={width}:{height}:(ow-iw)/2:(oh-ih)/2:black,ass={_ass_path(ass)}")
        else:  # blur-fill background
            vf = (f"split[a][b];[a]scale={width}:{height}:force_original_aspect_ratio=increase,"
                  f"crop={width}:{height},gblur=sigma=40[bg];"
                  f"[b]scale={width}:{height}:force_original_aspect_ratio=decrease[fg];"
                  f"[bg][fg]overlay=(W-w)/2:(H-h)/2,ass={_ass_path(ass)}")
        cmd = ["ffmpeg", "-y", "-v", "error", "-stats", "-i", str(source),
               "-vf", vf, "-c:v", "libx264", "-preset", "medium", "-crf", "18",
               "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "160k",
               "-movflags", "+faststart", str(out)]
        _update(job_id, message="Rendering captioned video…")
        proc = subprocess.Popen(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True)
        tail = []
        for line in proc.stderr:
            tail.append(line)
            match = re.search(r"time=(\d+):(\d+):([\d.]+)", line)
            if match:
                done = int(match.group(1)) * 3600 + int(match.group(2)) * 60 + float(match.group(3))
                _update(job_id, progress=min(99, int(done / max(meta["duration"], 1) * 100)))
        proc.stderr.close()
        if proc.wait() != 0:
            raise RuntimeError("FFmpeg export failed: " + "".join(tail[-5:])[-500:])
        meta["export"] = {"file": "export.mp4", "width": width, "height": height, "at": time.time()}
        _save_meta(pid, meta)
        _update(job_id, status="done", progress=100, message="Export ready",
                result={"download": f"/api/projects/{pid}/download/export.mp4",
                        "width": width, "height": height})
    except Exception as error:  # noqa: BLE001
        _update(job_id, status="error", error=str(error), message="Export failed")


def _ass_path(path):
    # ffmpeg filter escaping: backslashes and the drive colon on Windows
    text = str(path).replace("\\", "/")
    return "'" + text.replace(":", "\\:").replace("'", "\\'") + "'"


# ---------------------------------------------------------------- api
@app.get("/api/health")
def health():
    return {"ok": True, "ffmpeg": compat.ffmpeg_ready(),
            "styles": list(captions.STYLE_NAMES), "anims": list(captions.ANIMS),
            "fonts": list(brands.FONTS), "languages": list(LANGUAGES)}


@app.get("/api/projects")
def list_projects():
    items = []
    for folder in sorted(PROJECTS.iterdir(), key=lambda p: p.stat().st_mtime, reverse=True):
        meta_file = folder / "meta.json"
        if not meta_file.exists():
            continue
        try:
            meta = json.loads(meta_file.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        items.append({k: meta.get(k) for k in
                      ("id", "name", "duration", "width", "height", "status", "language", "updated")})
    return {"projects": items}


@app.post("/api/projects")
async def upload(file: UploadFile = File(...), force_new: bool = Form(False)):
    name = Path(file.filename or "video.mp4").name
    ext = Path(name).suffix.lower()
    if ext not in VIDEO_EXTS:
        raise HTTPException(400, f"Unsupported file type {ext or '(none)'}. Upload a video file.")
    if not compat.ffmpeg_ready():
        raise HTTPException(500, "FFmpeg is not available. Install it (winget install Gyan.FFmpeg) and restart.")
    pid = uuid.uuid4().hex[:16]
    folder = PROJECTS / pid
    folder.mkdir(parents=True)
    source = folder / f"source{ext}"
    digest, size = hashlib.sha256(), 0
    try:
        with source.open("wb") as out:
            while chunk := await file.read(1024 * 1024):
                out.write(chunk)
                digest.update(chunk)
                size += len(chunk)
        # Same bytes uploaded again (easy with drag-drop + Choose video, or a
        # retry after an error) used to pile up identical projects. Reopen
        # the best existing copy instead; force_new keeps an intentional copy.
        if not force_new:
            existing = _find_duplicate(digest.hexdigest(), size)
            if existing:
                shutil.rmtree(folder, ignore_errors=True)
                return {**existing, "duplicate": True}
        info = probe(source)
        if not info["has_audio"]:
            raise ValueError("That video has no audio track, so there is nothing to caption.")
    except HTTPException:
        raise
    except Exception as error:
        shutil.rmtree(folder, ignore_errors=True)
        raise HTTPException(400, str(error))
    meta = {"id": pid, "name": name, "source": source.name, **info,
            "sha256": digest.hexdigest(), "size": size,
            "words": [], "settings": dict(DEFAULT_SETTINGS), "language": "hinglish",
            "status": "uploaded", "created": time.time(), "updated": time.time()}
    _save_meta(pid, meta)
    return meta


@app.get("/api/projects/{pid}")
def get_project(pid: str):
    return _meta(pid)


@app.delete("/api/projects/{pid}")
def delete_project(pid: str):
    folder = _dir(pid)
    if not folder.exists():
        raise HTTPException(404, "Project not found")
    shutil.rmtree(folder)
    return {"ok": True}


@app.post("/api/projects/{pid}/transcribe")
def transcribe(pid: str, body: dict):
    meta = _meta(pid)
    language = (body or {}).get("language", "hinglish")
    if language not in LANGUAGES:
        raise HTTPException(400, f"Unknown language mode: {language}")
    speed = (body or {}).get("speed", "balanced")
    if speed not in SPEEDS:
        raise HTTPException(400, f"Unknown speed mode: {speed}")
    # one transcription per project at a time: a second Generate click joins
    # the running job instead of starting a competing one (progress flipping,
    # CPU contention, minutes of extra wait)
    with JOBS_LOCK:
        for existing in JOBS.values():
            if (existing["kind"] == "transcribe" and existing["project"] == pid
                    and existing["status"] == "running"):
                return {"job": existing["id"], "already_running": True}
    job_id = _job("transcribe", pid)
    threading.Thread(target=transcribe_project, args=(job_id, pid, language, speed), daemon=True).start()
    return {"job": job_id}


@app.post("/api/projects/{pid}/save")
def save(pid: str, body: dict):
    meta = _meta(pid)
    if "words" in (body or {}):
        meta["words"] = clean_words(body["words"], meta["duration"])
    if "settings" in (body or {}):
        meta["settings"] = clean_settings(body["settings"])
    meta["updated"] = time.time()
    _save_meta(pid, meta)
    return {"ok": True, "words": len(meta["words"])}


@app.post("/api/projects/{pid}/export")
def export(pid: str, body: dict):
    meta = _meta(pid)
    if "words" in (body or {}):
        meta["words"] = clean_words(body["words"], meta["duration"])
    if "settings" in (body or {}):
        meta["settings"] = clean_settings(body["settings"])
    meta["updated"] = time.time()
    _save_meta(pid, meta)
    job_id = _job("export", pid)
    threading.Thread(target=export_project, args=(job_id, pid), daemon=True).start()
    return {"job": job_id}


@app.get("/llm/settings")
def llm_settings():
    return llm.public()


@app.post("/llm/settings")
def llm_save(body: dict):
    try:
        return llm.save(bool(body.get("enabled")), body.get("base_url"),
                        body.get("model"), body.get("api_key"))
    except ValueError as error:
        raise HTTPException(400, str(error))


@app.post("/llm/forget-key")
def llm_forget():
    llm.clear_key()
    return llm.public()


@app.post("/llm/models")
def llm_models(body: dict):
    try:
        return {"models": llm.list_models(body.get("base_url"), body.get("api_key"))}
    except Exception as error:  # noqa: BLE001 - shown to the user
        raise HTTPException(400, str(error)[-260:])


@app.post("/llm/test")
def llm_test():
    result = llm.test()
    llm.record_live_test(result.get("ok"), result.get("model"), result.get("ms"))
    return result


@app.get("/api/jobs/{job_id}")
def job_status(job_id: str):
    with JOBS_LOCK:
        job = JOBS.get(job_id)
    if not job:
        raise HTTPException(404, "Job not found")
    return job


@app.get("/api/projects/{pid}/media")
def media(pid: str):
    meta = _meta(pid)
    return FileResponse(_dir(pid) / meta["source"])


@app.get("/api/projects/{pid}/download/{kind}")
def download(pid: str, kind: str):
    meta = _meta(pid)
    folder = _dir(pid)
    settings = clean_settings(meta.get("settings"))
    words = clean_words(meta.get("words"), meta["duration"])
    stem = re.sub(r"[^\w -]+", "", Path(meta["name"]).stem).strip() or "autocaption"
    if kind == "export.mp4":
        path = folder / "export.mp4"
        if not path.exists():
            raise HTTPException(404, "Export the video first")
        return FileResponse(path, filename=f"{stem}-captioned.mp4", media_type="video/mp4")
    if kind in ("captions.srt", "captions.ass", "captions.vtt"):
        if not words:
            raise HTTPException(404, "No captions yet")
        width, height = output_size(meta, settings)
        appearance = {k: settings[k] for k in brands.KEYS if settings.get(k) not in ("", None)}
        captions.write(words, settings["caption_style"], folder, "captions",
                       position=int(settings["caption_y"] * height), width=width, height=height,
                       anim=settings["anim"], appearance=appearance)
        if kind == "captions.vtt":
            srt = (folder / "captions.srt").read_text(encoding="utf-8")
            vtt = "WEBVTT\n\n" + re.sub(r"(\d{2}:\d{2}:\d{2}),(\d{3})", r"\1.\2", srt)
            path = folder / "captions.vtt"
            path.write_text(vtt, encoding="utf-8")
            return FileResponse(path, filename=f"{stem}.vtt", media_type="text/vtt")
        return FileResponse(folder / kind, filename=f"{stem}.{kind.rsplit('.', 1)[1]}")
    if kind == "transcript.txt":
        text = " ".join(w["text"] for w in words)
        path = folder / "transcript.txt"
        path.write_text(text, encoding="utf-8")
        return FileResponse(path, filename=f"{stem}.txt", media_type="text/plain")
    if kind == "words.json":
        path = folder / "words.json"
        path.write_text(json.dumps(words, ensure_ascii=False, indent=2), encoding="utf-8")
        return FileResponse(path, filename=f"{stem}-words.json", media_type="application/json")
    raise HTTPException(404, "Unknown download")


brands.attach(app, DATA)
glossary.attach(app, DATA)


@app.get("/")
def index():
    return FileResponse(ROOT / "static" / "index.html")


app.mount("/static", StaticFiles(directory=ROOT / "static"), name="static")

if __name__ == "__main__":
    import uvicorn
    port = int(os.environ.get("AUTOCAPTION_PORT", "8780"))
    print(f"AutoCaption running at http://127.0.0.1:{port}")
    uvicorn.run(app, host="127.0.0.1", port=port)
