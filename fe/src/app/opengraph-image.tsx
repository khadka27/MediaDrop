import { ImageResponse } from 'next/og';

export const alt = 'MediaDrop Grabora — Media Extraction & FFmpeg Tools';
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = 'image/png';

export default function OpenGraphImage() {
  return new ImageResponse(
    <div
      style={{
        height: '100%',
        width: '100%',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        backgroundColor: '#09090b',
        color: '#fafafa',
        padding: '64px',
        fontFamily: 'system-ui, sans-serif',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '16px',
        }}
      >
        <div
          style={{
            width: '48px',
            height: '48px',
            borderRadius: '12px',
            backgroundColor: '#fafafa',
            color: '#09090b',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: '26px',
            fontWeight: 700,
          }}
        >
          G
        </div>
        <div style={{ fontSize: '28px', fontWeight: 600 }}>
          MediaDrop · Grabora
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
        <div
          style={{
            fontSize: '56px',
            fontWeight: 700,
            letterSpacing: '-0.03em',
            lineHeight: 1.1,
          }}
        >
          Real Media Extraction &amp; FFmpeg Conversion Workbench
        </div>
        <div style={{ fontSize: '26px', color: '#a1a1aa' }}>
          144p–8K streams · Lossless FFmpeg remux · FFprobe verification · 8
          Media Tools
        </div>
      </div>

      <div
        style={{
          display: 'flex',
          gap: '14px',
          fontSize: '20px',
          color: '#d4d4d8',
        }}
      >
        <span>YouTube</span>
        <span>·</span>
        <span>Instagram Reels</span>
        <span>·</span>
        <span>TikTok</span>
        <span>·</span>
        <span>X (Twitter)</span>
        <span>·</span>
        <span>PeerTube</span>
        <span>·</span>
        <span>SoundCloud</span>
        <span>·</span>
        <span>Vimeo OAuth</span>
      </div>
    </div>,
    {
      ...size,
    },
  );
}
