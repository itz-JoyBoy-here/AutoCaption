# AutoCaption

Upload a video of **any length** — vertical or horizontal — and get editable
captions. Hindi + English speech becomes **Hinglish** (Roman letters), the same
caption engine as NeonClipping / AutoClipping. Everything runs locally on your
computer; no video or audio is uploaded anywhere.

## What it does

1. **Upload** a video (drag & drop). Any length: transcription runs in
   10-minute pieces with progress, so long videos work too.
2. **Generate captions** locally with faster-whisper. Language modes:
   Hinglish (Hindi + English in Roman letters, default), Hindi (Devanagari),
   English, Auto-detect. Every word keeps its own timing.
3. **Edit** in the editor:
   - Transcript: every word is an editable chip — fix spelling, delete, add a
     word, click to jump to it. Fix a word once and choose **Always fix** to
     spell it right in every future caption (your-words glossary).
   - Timeline: caption blocks you can **drag** to move in time and
     **stretch/squeeze** by their edges when timing is off. Zoom for long videos.
   - Preview: live caption overlay on the video; drag it up/down to position.
   - Undo/redo, autosave, projects list to reopen old videos.
4. **Style** with everything from the NeonClipping editor:
   - 13 caption styles: Karaoke, TikTok, Pill, One word, Cinematic, Boxed,
     Outlined, Comic, GTA Neon, Impact, Hormozi, MrBeast, Clean
   - 6 animations: Highlight, Pop in, Pop line, One by one, Build up, Full line
   - Fonts: Arial, Arial Black, Impact, Verdana, Georgia, Nirmala UI,
     DejaVu Sans, Liberation Sans (plus Auto)
   - Size (S/M/L/XL or slider 24–140), words per caption (1–12),
     text / active-word / outline colours (swatches or any colour),
     caption position, saved caption profiles
5. **Export**:
   - MP4 with captions burned in — Original, Vertical 9:16, Horizontal 16:9,
     Square 1:1, Portrait 4:5 or 3:4; fit by blur background, fill/crop or
     black bars; 720p / 1080p / 1440p / 2160p
   - SRT and VTT subtitles, styled ASS, transcript `.txt`, word timings `.json`

## Run it

Windows (PowerShell):

```powershell
git clone https://github.com/itz-JoyBoy-here/AutoCaption.git
cd AutoCaption
.\run.ps1
```

If PowerShell blocks the script, run this once in that window first:
`Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass -Force`

Linux / macOS:

```bash
git clone https://github.com/itz-JoyBoy-here/AutoCaption.git
cd AutoCaption
./run.sh
```

Then open http://127.0.0.1:8780 (the launcher opens it for you).
First run creates `.venv` and installs requirements. The first caption
generation downloads the speech model once (about 1.6 GB) and caches it.
FFmpeg is required; if it is missing the app tries a portable copy, otherwise
install it with `winget install Gyan.FFmpeg` and restart.

Python 3.10–3.13 recommended (the speech-model packages may not have wheels
for newer Pythons yet).

## Honest limits

- Transcription quality depends on the audio; names and slang can be wrong —
  that is what the word editor and glossary are for. It is not a translator:
  Hinglish mode writes Hindi speech in Roman letters, it does not translate
  the meaning into English.
- Very long videos take proportionally long to transcribe and export, and use
  disk space for the source + export under `data/projects/`.
- A GPU speeds transcription up a lot; CPU works but is slower.
- The preview is an approximation of the burned-in result (same styles,
  colours and timing; exact font rendering can differ slightly).

## Layout

- `app.py` — FastAPI server: upload, chunked transcription jobs, export, downloads
- `captions.py`, `translit.py`, `brands.py`, `glossary.py`, `loanwords.py`,
  `compat.py` — caption engine shared with NeonClipping/AutoClipping
- `static/` — the editor UI (no build step)
- `data/` — your projects, models cache, profiles, glossary (git-ignored)

## License

AGPL-3.0, same as NeonClipping. See `LICENSE` and `NOTICE`.

## Speed

Transcription speed depends mostly on whether an NVIDIA GPU is used. The
progress line says `Transcribing on GPU` or `Transcribing on CPU`. On Windows
`run.ps1` installs the CUDA libraries automatically when it finds an NVIDIA
card. Speed modes next to Generate: **Fast** (small model, quickest, less
accurate), **Balanced** (default), **Accurate** (large model, slowest).
Generating again after a dictionary update is instant (cached audio words are
re-spelled, not re-transcribed).

## AI accuracy (optional key)

The **🔑 AI key** button opens the provider card (Muse, Gemini, Groq,
OpenRouter, OpenAI, LM Studio or any OpenAI-compatible address). Paste a key,
press **Find models** to fetch the provider's model list, pick one, then
**Save & test** — the test is a real request and shows the model and response
time. When switched on, AI fixes caption spelling after transcription (names,
brands, mishearings; Hinglish stays Hinglish). Only caption text is sent to
the provider; video and audio never leave this computer. The key is stored
only in `data/llm.json` and is never shown again.
