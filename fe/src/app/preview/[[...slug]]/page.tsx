import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'Private Media Preview — MediaDrop',
  robots: {
    index: false,
    follow: false,
    noarchive: true,
    nosnippet: true,
  },
};

export default function PreviewNoIndexPage() {
  return (
    <main className="mx-auto flex min-h-[60vh] max-w-xl flex-col items-start justify-center gap-3 px-6">
      <h1 className="text-lg font-semibold">Private Preview Stream</h1>
      <p className="text-muted-foreground text-sm">
        Media previews use signed expiring tokens served from the API and are
        not indexed by search engines.
      </p>
      <Link
        href="/"
        className="text-primary text-xs font-medium hover:underline"
      >
        Open MediaDrop Downloader
      </Link>
    </main>
  );
}
