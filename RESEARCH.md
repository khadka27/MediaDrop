# MediaDrop — Technical Research & Proof of Concept Report

Date: 2026-12-31
Workspace: `/home/khadka27/khadka27/MediaDrop`

## 1. Environment & Binary Verification (Phase 1 POC)

| Component | Verified Version / Status | Path / Connection | Notes |
| --- | --- | --- | --- |
| Node.js | `v24.16.0` | `/usr/bin/node` | LTS-compatible runtime for Next.js, NestJS, and BullMQ workers |
| pnpm | `11.21.0` | `/usr/bin/pnpm` | Monorepo workspace package manager |
| Python | `3.12.3` | `/usr/bin/python3` | Required runtime support if using Python-based tools |
| yt-dlp | `2026.12.12` | `/home/khadka27/.local/bin/yt-dlp` | Standalone Linux binary downloaded and verified |
| FFmpeg | `6.1.1-3ubuntu5` | `/usr/bin/ffmpeg` | Built with `libx264`, `libx265`, `libvpx`, `libmp3lame`, `libopus`, `libvorbis`, `aac`, `flac` |
| FFprobe | `6.1.1-3ubuntu5` | `/usr/bin/ffprobe` | Stream, codec, container, duration, and dimension verification |
| PostgreSQL | `16.16` (active) | `postgresql://mediadrop:mediadrop@localhost:5432/mediadrop` | Persistent relational metadata, jobs, users, settings, audit logs |
| Redis | Active (`PONG`) | `redis://localhost:6379` | BullMQ queues, short-lived metadata/rate-limit state |
| Docker / Compose | `29.10.2` / `v5.7.0` | `/usr/bin/docker` | CLI installed; daemon inactive in sandbox (`/var/run/docker.sock` absent) |

### POC Execution Results

1. **FFmpeg / FFprobe local synthesis & verification**:
   - Generated 3-second `1280x720` H.264/AAC MP4 (`sample.mp4`), extracted 192 kbps MP3 (`sample.mp3`), split video-only and audio-only streams, and remuxed with `-c copy -movflags +faststart`.
   - `ffprobe -v error -show_format -show_streams -of json` confirmed exact container format (`mov,mp4,m4a,3gp,3g2,mj2`), duration (`3.000000s`), dimensions (`1280x720`), video codec (`h264`), and audio codec (`aac`).
   - Supported FFmpeg muxers verified via `ffmpeg -formats`: `mp4`, `webm`, `matroska` (MKV), `mov`, `mp3`, `ipod` (M4A), `wav`, `adts` (AAC), `flac`, `ogg`.

2. **yt-dlp extraction & real-time progress template**:
   - Tested `yt-dlp --ignore-config --no-playlist --skip-download --dump-single-json` against a local HTTP server (`http://127.0.0.1:18923/sample.mp4`) and against a public HTTPS sample (`https://www.w3schools.com/html/mov_bbb.mp4`).
   - Observation: For direct HTTP/HTTPS video URLs (handled by yt-dlp's `generic` extractor), yt-dlp returns `id`, `title`, `ext`, and `formats`, while `width`, `height`, and `duration` can be `null` in the JSON output. Combining `yt-dlp` metadata with an `ffprobe` stream probe fills in exact `width` (`320`), `height` (`176`), `duration` (`10.026667s`), `filesize` (`788493`), and codec details (`h264`, `aac`).
   - Verified `yt-dlp --newline --progress-template "download:MEDIADROP_PROG|..."` emits deterministic byte counts, total bytes, speed, and ETA updates during download.

3. **Platform / Network Reality Checks**:
   - `yt-dlp --list-extractors` includes extractors for: `Instagram`, `facebook`, `facebook:reel`, `TikTok`, `youtube`, `twitter`, `Reddit`, `vimeo`, `dailymotion`, `Pinterest`, `twitch:clips`/`twitch:vod`, `telegram:embed`, and `generic`.
   - `threads` has **no dedicated extractor** in `yt-dlp 2026.12.12`.
   - `instagram:user`, `tiktok:effect`, `tiktok:sound`, and `tiktok:tag` are explicitly marked `(CURRENTLY BROKEN)` by `yt-dlp 2026.12.12`.
   - Live check against `https://vimeo.com/1084537` returned: `ERROR: [vimeo] 1084537: The web client only works when logged-in.`
   - Live check against `https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4` returned `HTTP Error 403: Forbidden`.

## 2. Technology Decisions & Rationale

### Frontend
- **Next.js App Router + React + TypeScript (strict)**: Hybrid SSR/RSC for fast, indexable SEO landing pages and clean client islands for interactive downloader workflows.
- **Tailwind CSS + shadcn/ui + Radix UI + Lucide React**: Accessible, composable utility-first components adhering to the Cobalt/Linear/CloudConvert design direction without vendor lock-in.
- **TanStack Query + Zustand + React Hook Form + Zod**: Server-state polling/caching + minimal client state + strict schema-validated forms.
- **Sonner + next-themes + Motion**: Toast notifications, light/dark mode (`#176B56` / `#5DC5A2` palette), subtle motion transitions.
- **Native HTML5 Video/Audio + HLS.js (dynamic import) + Recharts + TanStack Table**: Lightweight media preview with Range support and HLS playback when permitted; Recharts and TanStack Table for the admin dashboard.

### Backend & Workers
- **NestJS (TypeScript) + Prisma ORM + PostgreSQL**: Structured modular REST API (`/api/v1`) with DTO validation (`class-validator`), Swagger/OpenAPI, Helmet, Throttler, and Pino structured logging.
- **Redis + BullMQ + Separate Worker Process**: Isolates CPU/memory-heavy `yt-dlp` and `FFmpeg` child processes from the HTTP API server, enabling concurrency caps, retries on transient errors only, cancellation, stalled job recovery, and real-time progress pub/sub.
- **Server-Sent Events (SSE) + Polling Fallback**: `GET /api/v1/downloads/:id/events` streams live Redis pub/sub progress events over standard HTTP with automatic reconnect and polling fallback (`GET /api/v1/downloads/:id`).
- **Node.js `child_process.spawn` (no shell)**: Fixed executable paths, strict argument arrays, bounded stdout/stderr buffers, timeout enforcement, and process-tree cleanup.

## 3. Platform Compatibility Matrix

| Platform | Slug | Extractor Availability (`yt-dlp 2026.12.12`) | Live Test Status in Sandbox | Default Policy in App |
| --- | --- | --- | --- | --- |
| Direct MP4/WebM & Permitted HLS/DASH | `direct` | `generic` + `ffprobe` | **Verified** (local HTTP + public HTTPS `mov_bbb.mp4` + local HLS) | Enabled |
| User-Uploaded Media | `upload` | `ffprobe` + `ffmpeg` | **Verified** (local FFmpeg/FFprobe pipeline) | Enabled |
| Instagram Reels / Posts | `instagram` | `Instagram`, `InstagramIOS` | Unverified in sandbox (requires live public/auth test) | Enabled behind feature flag / honest status |
| Facebook Videos / Reels | `facebook` | `facebook`, `facebook:reel` | Unverified in sandbox | Enabled behind feature flag / honest status |
| TikTok Videos | `tiktok` | `TikTok` | Unverified in sandbox | Enabled behind feature flag / honest status |
| YouTube Videos / Shorts | `youtube` | `youtube`, `YoutubeYtBe` | Unverified in sandbox (subject to platform PoToken/bot checks) | Configurable / honest error mapping |
| X / Twitter Videos | `twitter` | `twitter` | Unverified in sandbox | Enabled behind feature flag / honest status |
| Reddit Videos | `reddit` | `Reddit` | Unverified in sandbox | Enabled behind feature flag / honest status |
| Vimeo | `vimeo` | `vimeo` | **Auth-gated in live test** (`The web client only works when logged-in`) | Marked `auth_required` / degraded until OAuth or authorized export |
| Dailymotion | `dailymotion` | `dailymotion` | Unverified in sandbox | Enabled behind feature flag |
| Pinterest Video Pins | `pinterest` | `Pinterest` | Unverified in sandbox | Enabled behind feature flag |
| Twitch Clips / VODs | `twitch` | `twitch:clips`, `twitch:vod` | Unverified in sandbox | Enabled behind feature flag |
| Telegram Embeds | `telegram` | `telegram:embed` | Unverified in sandbox | Enabled behind feature flag |
| Threads | `threads` | **None** in `yt-dlp 2026.12.12` | **Unsupported** by current extractor | Disabled / `unsupported` state with clear message |

## 4. Public vs. Authorized Private Media Limitations

- **Public Media**: Permitted only when publicly accessible without bypassing authentication, DRM, CAPTCHA, or paywalls.
- **Private Media**: Handled strictly via separate authorized flows (`ENABLE_PRIVATE_MEDIA=false` by default unless configured): OAuth/official API connections with AES-256-GCM encrypted token storage, user-uploaded media exports, or authorized direct signed links. Passwords and browser session cookies are never collected.

## 5. Dependency Licensing

- **yt-dlp**: Unlicense (public domain).
- **FFmpeg**: GPL v2+ / LGPL v2.1+ (Ubuntu build includes `--enable-gpl` with `libx264`/`libx265`; we invoke FFmpeg as an external CLI binary in a separate worker process, keeping application code cleanly decoupled).
- **Next.js, NestJS, React, Tailwind CSS, Radix UI, shadcn/ui, BullMQ, TanStack Query/Table, Zustand, Zod**: MIT.
- **PostgreSQL**: PostgreSQL License (permissive).
- **Redis**: Dual-licensed (RSALv2 / SSPLv1 / AGPLv3 depending on version; self-hosted internal queue/cache only).
- **Prisma**: Apache-2.0.

## 6. Security Risks & Mitigations

1. **SSRF & DNS Rebinding**: Attackers submitting `http://127.0.0.1`, `http://169.254.169.254`, IPv6 ULA/loopback, or domains resolving to private IPs.
   - *Mitigation*: Strict URL parser (HTTP/HTTPS only, no embedded `user:pass@`), DNS resolution pre-check rejecting private/loopback/link-local/reserved IPv4 & IPv6 ranges before spawning extractors, redirect validation on every hop, and worker network egress isolation in Docker.
2. **Command Injection**: Unsanitized URLs or filenames passed to shells.
   - *Mitigation*: `child_process.spawn` with `shell: false`, `--` end-of-options marker before URLs, server-side opaque format IDs, and strict allowlisted FFmpeg format mappings.
3. **Path Traversal & Unauthorized File Access**: Guessable filenames or paths.
   - *Mitigation*: Internal UUID job directories, HMAC-signed expiring download/preview tokens bound to session/user ID, sanitized `Content-Disposition` filenames, and `fs.realpath` containment checks.
4. **Resource Exhaustion / DoS**: Huge files, infinite streams, or concurrent flood.
   - *Mitigation*: Duration cap (`MAX_VIDEO_DURATION_SECONDS=1800`), file size cap (`MAX_FILE_SIZE_MB=500`), process timeouts, stdout/stderr byte caps, per-guest concurrency limits (`MAX_ACTIVE_JOBS_PER_GUEST=1`), NestJS Throttler rate limits, and automated cleanup cron.

## 7. Server Requirements & Implementation Priorities

- **Target VPS Profile**: 6 vCPU, 12–16 GB RAM, 150 GB SSD/NVMe, host Nginx + Certbot SSL, Docker Compose isolating `web` (3000), `api` (4000), `worker` (2 download / 1 conversion concurrency), `postgres`, and `redis`.
- **Implementation Order**:
  1. Monorepo + Shared Contracts + Prisma Schema + Security/SSRF primitives.
  2. NestJS API + BullMQ Worker (`yt-dlp`, `FFmpeg`, `FFprobe`, Storage, Cleanup, SSE).
  3. Next.js Frontend (Design System, Homepage, Reusable Downloader, Preview, Quality/Audio/Tools).
  4. Admin Dashboard, Auth/Connected Accounts, Platform Landing Pages, SEO, Legal Pages.
  5. Production Dockerfiles, Compose, Nginx Config, Comprehensive Tests, Browser Visual Verification.
