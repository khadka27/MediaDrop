import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'Download Result — MediaDrop',
  robots: {
    index: false,
    follow: false,
    noarchive: true,
    nosnippet: true,
  },
};

export default function DownloadsNoIndexPage() {
  return (
    <main className="mx-auto flex min-h-[60vh] max-w-xl flex-col items-start justify-center gap-3 px-6">
      <h1 className="text-lg font-semibold">Temporary Download Result</h1>
      <p className="text-muted-foreground text-sm">
        Download artifacts are served via short-lived HMAC-signed tokens and
        automatically removed upon expiration. This route is excluded from
        search indexing.
      </p>
      <Link
        href="/"
        className="text-primary text-xs font-medium hover:underline"
      >
        Start New Media Extraction
      </Link>
    </main>
  );
}
