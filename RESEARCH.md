# MediaDrop — Technical Research (`yt-dlp`, `FFmpeg`, `FFprobe`, & Official Social Media APIs)

**Date:** 2026-12-31  
**Project:** `media-drop` (MediaDrop)  
**Test Environment:**
- OS: Linux (Ubuntu)
- `yt-dlp`: `2026.12.12` (`/home/khadka27/.local/bin/yt-dlp`)
- `ffmpeg` / `ffprobe`: `6.1.1-3ubuntu5`
- `node`: `v24.16.0` (used as JS runtime for `yt-dlp` EJS)
- `deno`: not installed

---

## 1. `yt-dlp` Research & Observed Behavior

### 1.1 Core Capabilities & CLI Patterns for MediaDrop
`yt-dlp` (`2026.12.12`) ships dedicated extractors for major platforms (`youtube`, `Instagram`, `facebook`, `TikTok`, `Reddit`, `twitter`, `vimeo`, `dailymotion`, `PeerTube`, `soundcloud`, `twitch:*`, `Bluesky`, plus sub-extractors for stories, reels, playlists, and embeds). Note that `yt-dlp --list-extractors` explicitly flags certain sub-extractors as `(CURRENTLY BROKEN)`, including `instagram:user`, `tiktok:effect`, `tiktok:sound`, and `tiktok:tag`.

Key flags verified for backend worker integration (`be/`):
- **Single-item isolation:** `--no-playlist` ensures a URL referencing both a video and a playlist/mix extracts only the target item.
- **Metadata probing:** `--dump-single-json` (`-J`) emits full JSON metadata (title, uploader, duration, thumbnail, formats) without downloading media payloads.
- **Format inspection:** `--list-formats` (`-F`) lists available adaptive/muxed streams.
- **Format selection & sorting:** `-f` (e.g., `bestvideo[height<=1080]+bestaudio/best[height<=1080]`) and `-S` (e.g., `-S "res,ext:mp4:m4a"`) or presets (`-t mp4`, `-t mkv`).
- **Container merging:** `--merge-output-format mp4` invokes FFmpeg to mux separate video-only and audio-only DASH/HLS streams into one `.mp4` container.
- **Audio extraction:** `-x --audio-format mp3` extracts and transcodes audio tracks via FFmpeg + FFprobe.

### 1.2 YouTube EJS & JavaScript Runtime Requirement (2025/2026)
Per current `yt-dlp` documentation and verified locally:
- YouTube challenge solving (`nsig`/player JS) now uses **External JavaScript (EJS)** (`yt-dlp-ejs`).
- **Deno** is the only JS runtime enabled by default in `yt-dlp`.
- When running `yt-dlp` on YouTube **without** Deno and without `--js-runtimes`:
  ```text
  WARNING: [youtube] No supported JavaScript runtime could be found. Only deno is enabled by default; to use another runtime add --js-runtimes RUNTIME[:PATH] to your command/config. YouTube extraction without a JS runtime has been deprecated, and some formats may be missing. See https://github.com/yt-dlp/yt-dlp/wiki/EJS for details on installing one
  ```
- Passing `--js-runtimes node` (with Node.js `v24.16.0`) eliminated the warning and extracted all 61 formats up to `3840x2160` @ `60fps` cleanly.
- **Recommendation for MediaDrop:** Either install `deno` in the worker container or explicitly pass `--js-runtimes node` in `yt-dlp` invocations.

### 1.3 Observed Discrepancies Between `yt-dlp` JSON Metadata and Actual Streams
Live tests across platforms revealed critical differences between `--dump-single-json` metadata and actual downloaded media streams:
1. **Separated DASH streams (`muxed: 0`):**
   - On **YouTube** (`aqz-KE-bpKQ`), 60 of 61 formats were video-only or audio-only; only format `18` (`640x360`, H.264 + AAC) was muxed. Any download above 360p requires FFmpeg merging.
   - On **Instagram** (`CmXl7Usr6ww`), `yt-dlp` reported `muxed: 0` (separate DASH H.264 video + `mp4a.40.5` audio). FFmpeg is **mandatory** for usable MP4 output.
2. **Incomplete codec/resolution fields in extractor JSON:**
   - On **X / Twitter** (`1845958325948895425`), `yt-dlp -J` reported `acodecs: []` and `muxed: 0` with separate `hls-audio-*-Audio` entries (`a=None`) and `http-*` entries (`v=None, a=None`). However, downloading with `-f "bestvideo+bestaudio/best" --merge-output-format mp4` produced a valid `.mp4` that `ffprobe` confirmed contained **both** `h264 1920x1080` and `aac 48000Hz ch=2`.
   - On **PeerTube** (`2963fc1c-928a-43cb-bfbe-e402dd02b91d`), `yt-dlp -J` omitted `vcodec` and `acodec` (`None`) on `480p`/`1080p`, whereas `ffprobe` verified `h264 854x480` + `aac 48000Hz ch=2`.
   - On **Instagram**, `duration` was `None` in `yt-dlp -J`, whereas `ffprobe` measured the exact duration (`90.025011s`).

**Takeaway:** MediaDrop must **not** rely solely on `yt-dlp` JSON for final file metadata (`duration`, `width`, `height`, `vcodec`, `acodec`). Always run `ffprobe` on the output artifact before marking a `DownloadJob` as `COMPLETED`.

---

## 2. `FFmpeg` & `FFprobe` Research (`6.1.1-3ubuntu5`)

### 2.1 Media Verification (`ffprobe`)
Using `ffprobe` with structured JSON output provides deterministic stream and container verification:
```bash
ffprobe -v quiet -print_format json -show_format -show_streams <file>
```
Verified fields extracted reliably across `.mp4` and `.mp3` outputs:
- `format.format_name`, `format.duration`, `format.size`, `format.bit_rate`
- Video stream (`codec_type == "video"`): `codec_name` (`av1`, `hevc`, `h264`), `width`, `height`, `r_frame_rate`
- Audio stream (`codec_type == "audio"`): `codec_name` (`aac`, `mp3`), `sample_rate`, `channels`, `bit_rate`

### 2.2 Stream Merging, Remuxing & Audio Extraction (`ffmpeg`)
- **Zero-loss DASH/HLS merging (stream copy):** Used automatically by `yt-dlp --merge-output-format mp4` (`ffmpeg -c copy`). Verified on YouTube (`av1` + `aac` 6ch), Instagram (`h264` + `aac` 2ch), and X (`h264` + `aac` 2ch).
- **Audio extraction (`MP3`):** Tested directly with:
  ```bash
  ffmpeg -y -v error -i x.mp4 -vn -c:a libmp3lame -b:a 192k x_audio.mp3
  ```
  `ffprobe` verified `x_audio.mp3` (`836,500` bytes, `34.824s`, `mp3`, `192000 bps`).
- **Browser compatibility note:** TikTok's default `720p` stream used `hevc` (H.265) and YouTube's `480p` used `av1`. For maximum browser/Safari/mobile compatibility when the user selects `MP4`, prefer `-S "res,vcodec:h264,acodec:aac,ext:mp4:m4a"` (or `-t mp4`), and use `-movflags +faststart` when remuxing so web `<video>` playback starts immediately without downloading the full file.

---

## 3. Official Social Media APIs — Capabilities & Policy Constraints

| Platform | Official API | Video Download Endpoint? | Policy & Technical Limitations |
| :--- | :--- | :--- | :--- |
| **YouTube** | YouTube Data API v3 | **No** | Strictly for metadata, search, playlists, channel management, and owned captions. Downloading, caching, or bypassing streaming delivery violates YouTube API Services Terms of Service. |
| **Instagram** | Meta Instagram Graph API | **No** (third-party content) | Scoped to Business/Creator accounts for publishing, insights, and comment moderation. Publishing requires a publicly hosted media URL for Meta to ingest; bulk downloading/scraping third-party media violates Meta Platform Terms. |
| **Facebook** | Meta Graph API | **No** (general public content) | Designed for owned Page management, insights, and publishing; no general public video-downloader endpoints. |
| **TikTok** | TikTok Display / Content Posting / Research / Data Portability APIs | **No** (other creators' videos) | Content Posting requires app audit; Data Portability applies only to a user's own personal data export. Programmatic downloading/watermark stripping of others' videos violates TikTok Developer Terms. |
| **X (Twitter)** | X API v2 | **No** (standalone downloader prohibited) | Post payloads can return media metadata/URLs for in-app display, but X's Developer Agreement forbids mass scraping, permanent media warehousing, and standalone video-downloader redistribution; Free/Basic/Pro tiers enforce tight rate limits. |
| **Reddit** | Reddit Data API | **Partial metadata only** (`v.redd.it` split tracks) | Post JSON exposes `v.redd.it` video/audio URLs, but Developer Terms prohibit unauthorized archiving/mirroring, `v.redd.it` separates video & audio (requiring FFmpeg muxing), and unauthenticated requests are aggressively blocked (`HTTP 403`). |
| **Vimeo** | Vimeo API | **Yes (authorized)** | Explicitly supports retrieving progressive MP4/source download links **when** the video owner enables downloads or the caller holds authorized enterprise/owner scope. |

---

## 4. Architectural Implications for MediaDrop (`be/` & `fe/`)

1. **Worker-based Async Execution (`BullMQ`):**
   - Extraction and FFmpeg merging/transcoding can take seconds to minutes (Dailymotion's `best` HLS stream timed out at 120s in testing; `worst`/lower-bitrate completed in seconds). All downloads must run asynchronously in `DownloadProcessor` (`be/src/queue/download.processor.ts`) with per-job timeouts, progress updates, and bounded concurrency.
2. **Mandatory `FFmpeg` + `FFprobe` in Worker Runtime:**
   - Because YouTube (>360p), Instagram (all tested formats), and X (HLS streams) require merging or container verification, `ffmpeg` and `ffprobe` are hard runtime dependencies for `be/`.
3. **Node.js / Deno Runtime for `yt-dlp`:**
   - Configure `yt-dlp` with `--js-runtimes node` (or install `deno`) so YouTube format extraction works reliably without EJS warnings or missing streams.
4. **Authentication & Anti-Bot Boundaries:**
   - Platforms such as **Vimeo**, **Reddit**, and **Facebook** blocked unauthenticated extraction in our live tests (`login required` / `403`). MediaDrop must **never** attempt to bypass CAPTCHAs or anti-bot walls; instead, surface clear platform-status errors in the UI (`DownloadStatus.FAILED` with human-readable `errorMessage`) and only extract public/authorized media.
5. **Post-Download Verification:**
   - Always validate the merged output file via `ffprobe` before updating `DownloadJob` (`COMPLETED`) and serving or storing the artifact.
