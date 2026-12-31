# Grabora Frontend UI/UX Research

Synthesis of four reference interfaces guiding the **Grabora** workspace in `fe/`:

## 1. `cobalt.tools` — Zero-Friction Utility
- **Pattern adopted:** Single-input command center above the fold with zero ads, zero marketing bloat, and a tight *Copy → Paste → Get File* loop.
- **Progressive disclosure:** Advanced account/OAuth/export workflows live in a dedicated secondary workspace tab (`Authorized & Exports`) rather than cluttering the primary downloader canvas.

## 2. `linear.app` — Precision Surfaces & Restraint
- **Pattern adopted:** Tonal surface ladder (`canvas → surface-1 → surface-2`) separated by `1px` hairline borders instead of heavy drop shadows or flashy gradients.
- **Typography:** Geist Sans with tight negative tracking (`-0.025em`) on compact functional headings (avoiding oversized billboards) paired with Geist Mono (`tabular-nums`) for resolutions, bitrates, byte sizes, transfer speeds, and ETAs.
- **Color discipline:** Neutral light/dark canvases anchored by a single cobalt-indigo accent reserved for primary CTAs and focus rings.

## 3. `cloudconvert.com` — Contextual Format & Resolution Matrix
- **Pattern adopted:** Format choices are grouped into `Video` (`MP4`, `WebM`, `MKV`) and `Audio` (`MP3`, `M4A`) tabs and restricted strictly to what the probed source actually supports.
- **Structured selection:** Source resolutions (`144p`–`8K` + `Original Quality`) are displayed in a scannable tabular list showing dimensions, codecs, FFmpeg merge requirement, and file size when reported.

## 4. `snapinsta.app` — Instant Input Affordance & Validation Preview
- **Pattern adopted:** Built-in **Paste** shortcut inside the command bar to reduce mobile/desktop friction, paired with an immediate preview card (playable HTTP-Range `<video>`/`<audio>` preview or honest thumbnail-only fallback) before starting a download.
- **Responsive ergonomics:** Horizontal command bar on desktop (`sm:flex-row`) stacking cleanly to full-width thumb-friendly controls (`min-h-11`) on mobile viewports.
