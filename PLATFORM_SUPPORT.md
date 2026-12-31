# MediaDrop — Verified Platform Support Matrix

**Test Date:** 2026-12-31  
**Tooling:** `yt-dlp 2026.12.12`, `ffmpeg 6.1.1-3ubuntu5`, `ffprobe 6.1.1-3ubuntu5`, `node v24.16.0`  
**Test Scope:** Unauthenticated public URLs only (no login cookies, no proxy rotation, no anti-bot/CAPTCHA bypassing).

> **Strict Accuracy Policy:** Only platforms whose metadata extraction, media stream download, and `ffprobe` verification succeeded in live tests on 2026-12-31 are marked **Verified Working**. Platforms that returned authentication gates, HTTP 403 blocks, or unavailable media are marked **Blocked / Unverified** and are **not** claimed as working.

---

## Summary Matrix

| Platform | Test Status (Unauthenticated) | Metadata (`yt-dlp -J`) | File Download | `ffprobe` Verified | FFmpeg Merge Required? |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **YouTube** | **Verified Working** (with `--js-runtimes node`) | Yes (61 formats) | Yes (`.mp4`) | Yes (`av1` + `aac`) | **Yes** (>360p) |
| **TikTok** | **Verified Working** | Yes (8 formats) | Yes (`.mp4`) | Yes (`hevc` + `aac`) | No (muxed available) |
| **Instagram** | **Verified Working** (public Reel) | Yes (6 formats) | Yes (`.mp4`) | Yes (`h264` + `aac`) | **Yes** (DASH only) |
| **X (Twitter)** | **Verified Working** (public video post) | Yes (11 formats) | Yes (`.mp4`) | Yes (`h264` + `aac`) | **Yes** (HLS/separate streams) |
| **Dailymotion** | **Verified Working** (with caveats) | Yes (2 formats) | Yes (`.mp4`) | Yes (`h264` + `aac`) | No (muxed HLS) |
| **PeerTube** | **Verified Working** | Yes (3 formats) | Yes (`.mp4`) | Yes (`h264` + `aac`) | No (progressive MP4) |
| **SoundCloud** | **Verified Working** (audio-only) | Yes (2 formats) | Yes (`.mp3`) | Yes (`mp3`) | No |
| **Vimeo** | **Blocked (Login Required)** | Failed (`rc=1`) | Not run | N/A | N/A |
| **Reddit** | **Blocked (Auth Required / 403)** | Failed (`rc=1`) | Not run | N/A | Yes (`v.redd.it` splits A/V) |
| **Facebook** | **Blocked (Login / No Video Found)** | Failed (`rc=1`) | Not run | N/A | N/A |
| **Twitch (Clips)** | **Unverified (Clip Unavailable)** | Failed (`rc=1`) | Not run | N/A | N/A |
| **Bluesky** | **Unverified (API HTTP 403)** | Not run | Not run | N/A | N/A |

---

## Detailed Verified Results

### 1. YouTube — Verified Working (Requires JS Runtime for Full Formats)
- **Test URL:** `https://www.youtube.com/watch?v=aqz-KE-bpKQ` (*Big Buck Bunny 60fps 4K - Official Blender Foundation Short Film*)
- **Extractor:** `youtube`
- **Metadata (`--js-runtimes node`):**
  - Title: `Big Buck Bunny 60fps 4K - Official Blender Foundation Short Film`
  - Uploader: `Blender` | Duration: `635s`
  - Extracted **61 formats**:
    - Video resolutions: `144p`, `240p`, `360p`, `480p`, `720p` (30/60fps), `1080p` (60fps), `1440p` (60fps), `2160p` / 4K (60fps)
    - Video codecs: `avc1` (H.264), `vp9` / `vp09`, `av01` (AV1)
    - Audio codecs: `mp4a.40.2` (AAC-LC), `mp4a.40.5` (HE-AAC), `opus`, `ac-3`, `ec-3`
    - Muxed formats: **1** (`360p` MP4 format `18`); all higher resolutions are video-only DASH/HLS streams.
- **Download & `ffprobe` Verification:**
  - Command: `yt-dlp --no-playlist --js-runtimes node -f "bestvideo[height<=480]+bestaudio/best[height<=480]" --merge-output-format mp4`
  - Output: `youtube.mp4` (`57,406,697` bytes, `mov,mp4,m4a,3gp,3g2,mj2`, `634.624s`)
  - Streams: `video: av1 854x480 30/1 fps`, `audio: aac 48000Hz 6ch`
- **Observed Limitation / Warning:**
  - Without `--js-runtimes node` (or Deno), `yt-dlp` emits: `WARNING: [youtube] No supported JavaScript runtime could be found... YouTube extraction without a JS runtime has been deprecated, and some formats may be missing.`

---

### 2. TikTok — Verified Working
- **Test URL:** `https://www.tiktok.com/@nasa/video/7705574810113314061`
- **Extractor:** `TikTok`
- **Metadata:**
  - Title: `Special delivery: the Moon. 📦🌕 Building a Moon Base takes a steady su...`
  - Uploader: `nasa` | Duration: `94s`
  - Extracted **8 formats**:
    - Muxed MP4 (`576x1024` HEVC+AAC, `720x1280` H.264+AAC, `720x1280` HEVC+AAC) + `download` MP4 + audio-only `mp3` (`7` muxed video+audio formats total).
- **Download & `ffprobe` Verification:**
  - Output: `tiktok.mp4` (`6,734,432` bytes, `mov,mp4,m4a,3gp,3g2,mj2`, `94.293333s`)
  - Streams: `audio: aac 44100Hz 2ch`, `video: hevc 720x1280 2997/100 fps`
- **Known Limitations:**
  - Selected default `best` chose `hevc` (H.265), which has narrower browser playback support than `h264`.
  - Sub-extractors `tiktok:effect`, `tiktok:sound`, and `tiktok:tag` are marked `(CURRENTLY BROKEN)` in `yt-dlp 2026.12.12`.
  - Subject to aggressive rate limiting (`429`) and CAPTCHAs on repeated automated requests.

---

### 3. Instagram — Verified Working (Public Reel Only; High Risk of Login Wall)
- **Test URL:** `https://www.instagram.com/reel/CmXl7Usr6ww`
- **Extractor:** `Instagram`
- **Metadata:**
  - Title: `Video by franceinla` | Uploader: `Consulate General of France in LA`
  - Duration: `None` in `yt-dlp` JSON (resolved via `ffprobe` after download)
  - Extracted **6 formats**:
    - Video-only DASH MP4: `480x854` (`avc1.4D401E`, 30fps) and `720x1280` (`avc1.64001E`, 30fps)
    - Audio-only DASH M4A: `mp4a.40.5` (~99kbps)
    - Muxed formats: **0** (FFmpeg merge required)
- **Download & `ffprobe` Verification:**
  - Output: `instagram.mp4` (`16,290,663` bytes, `mov,mp4,m4a,3gp,3g2,mj2`, `90.025011s`)
  - Streams: `video: h264 720x1280 30/1 fps`, `audio: aac 44100Hz 2ch`
- **Known Limitations:**
  - `instagram:user` is marked `(CURRENTLY BROKEN)` in `yt-dlp 2026.12.12`.
  - Many posts, stories, and datacenter IPs immediately hit `Requested content is not available, rate-limit reached or login required`.

---

### 4. X (Twitter) — Verified Working (Public Video Post)
- **Test URL:** `https://x.com/SpaceX/status/1845958325948895425`
- **Extractor:** `twitter` (`Twitter`)
- **Metadata:**
  - Title: `SpaceX - The final phase of Super Heavy's landing burn used the three center R...`
  - Uploader: `SpaceX` | Duration: `34.734s`
  - Extracted **11 formats**:
    - Resolutions: `480x270`, `640x360`, `1280x720`, `1920x1080` (both `http-*` and `hls-*` variants) plus 3 `hls-audio-*-Audio` streams (`32k`, `64k`, `128k`).
    - Note: `yt-dlp` JSON listed `acodec: None` on the HLS entries.
- **Download & `ffprobe` Verification:**
  - Output: `x.mp4` (`3,504,319` bytes, `mov,mp4,m4a,3gp,3g2,mj2`, `34.794667s`)
  - Streams: `video: h264 1920x1080 30000/1001 fps`, `audio: aac 48000Hz 2ch`
  - Additional FFmpeg test: extracted `x_audio.mp3` (`836,500` bytes, `34.824s`, `mp3`, `192000 bps`).
- **Known Limitations:**
  - Non-video tweets fail cleanly with `ERROR: [twitter] ...: No video could be found in this tweet` (observed on `https://x.com/NASA/status/1571977394151383042`).
  - NSFW, protected, or rate-limited posts require authenticated session cookies.

---

### 5. Dailymotion — Verified Working (With Stream Timeout Caveat)
- **Test URL:** `https://www.dailymotion.com/video/x9uf8a8` (note: `x338w4s` and `x97e6pi` returned `Not found`)
- **Extractor:** `dailymotion`
- **Metadata:**
  - Title: `CONCLUYE REUNIÓN CAO Y GOBIERNO` | Uploader: `Notivisión` | Duration: `680s`
  - Extracted **2 muxed HLS formats**: `hls-380` (`512x344`, `avc1.42001e` + `mp4a.40.2`) and `hls-480` (`720x480`, `avc1.64001f` + `mp4a.40.2`)
- **Download & `ffprobe` Verification:**
  - Initial attempt (`-f "best[height<=480]/best"`) timed out after `120s`.
  - Subsequent download (`-f worst`) completed cleanly: `dailymotion.mp4` (`70,320,761` bytes, `648.047007s`)
  - Streams: `video: h264 720x480 30/1 fps`, `audio: aac 44100Hz 2ch`

---

### 6. PeerTube — Verified Working
- **Test URL:** `https://video.blender.org/videos/watch/2963fc1c-928a-43cb-bfbe-e402dd02b91d`
- **Extractor:** `PeerTube`
- **Metadata:**
  - Title: `Blender Open Movies: The 20 Years Supercut` | Uploader: `Blender` | Duration: `170s`
  - Extracted **3 progressive MP4 formats**: `Audio_only` (`6.8 MB`), `480p` (`22.8 MB`, `24fps`), `1080p` (`68.9 MB`, `24fps`)
- **Download & `ffprobe` Verification:**
  - Output (`480p`): `peertube.mp4` (`22,833,315` bytes, `169.579s`)
  - Streams: `video: h264 854x480 24/1 fps`, `audio: aac 48000Hz 2ch`

---

### 7. SoundCloud — Verified Working (Audio-Only)
- **Test URL:** `https://soundcloud.com/chrisbjerken/you-still-have-my-heart`
- **Extractor:** `soundcloud`
- **Metadata:**
  - Title: `You Still Have My Heart` | Uploader: `Chris Bjerken` | Duration: `320.787s`
  - Extracted **2 audio formats**: `hls_mp3_0_0` (`mp3`, `128kbps`) and `http_mp3_0_0` (`mp3`, `128kbps`)
- **Download & `ffprobe` Verification:**
  - Output: `soundcloud.mp3` (`5,132,119` bytes, `mp3`, `320.731429s`)
  - Streams: `audio: mp3 44100Hz 2ch`

---

## Blocked / Unverified Platforms (Not Claimed Working)

### 8. Vimeo — Blocked (Authentication Required)
- **Test URL:** `https://vimeo.com/1084537`
- **Observed Result:** `rc=1`
- **Exact Error:**
  ```text
  ERROR: [vimeo] 1084537: The web client only works when logged-in. Use --cookies, --cookies-from-browser, --username and --password, --netrc-cmd, or --netrc (vimeo) to provide account credentials.
  ```
- **Assessment:** Vimeo's web client in `yt-dlp` now blocks unauthenticated scraping. Unauthenticated public downloads via `yt-dlp` are **not** working here. (Authorized downloads are officially supported via the Vimeo API when account tokens and owner download permissions are present.)

### 9. Reddit — Blocked (Authentication Required / HTTP 403)
- **Test URL:** `https://www.reddit.com/r/blender/comments/1fnbm62/my_first_video_animation_let_me_know_what_yall_think/`
- **Observed Results:**
  - `yt-dlp`: `rc=1` — `ERROR: [Reddit] 1fnbm62: Account authentication is required. Use --cookies-from-browser or --cookies for the authentication.`
  - Direct Reddit JSON fetch (`https://www.reddit.com/r/blender/top.json`): `HTTP Error 403: Blocked`
- **Assessment:** Unauthenticated Reddit extraction is **not** working in this environment. Additionally, `v.redd.it` serves video and audio as separate streams requiring FFmpeg merging.

### 10. Facebook — Blocked (Login Required / No Video Found)
- **Test URLs:**
  - `https://www.facebook.com/watch/?v=10156291361956447`
  - `https://www.facebook.com/watch/?v=398867018694606`
- **Observed Result:** `rc=1` on both URLs
- **Exact Error:**
  ```text
  ERROR: [facebook] <ID>: No video found. Check if this post is accessible in your browser without being logged-in. If it is not, then use --cookies-from-browser or --cookies for the authentication.
  ```
- **Assessment:** Unauthenticated Facebook Watch extraction did **not** succeed in this environment and is **not** claimed as working.

### 11. Twitch (Clips) & Bluesky — Unverified
- **Twitch Clip (`https://clips.twitch.tv/BlitheScrumptiousChimpanzeeHassanChop-9qA78hGfx2f17o2i`):** Failed with `ERROR: [twitch:clips] ...: This clip is no longer available` (clip expired/deleted).
- **Bluesky (`https://public.api.bsky.app/xrpc/app.bsky.feed.searchPosts`):** Returned `HTTP Error 403: Forbidden` when queried from this host, so no live video post extraction was verified.
