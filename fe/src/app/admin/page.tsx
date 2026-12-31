import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'Admin Restricted — MediaDrop',
  robots: {
    index: false,
    follow: false,
    noarchive: true,
    nosnippet: true,
  },
};

export default function AdminNoIndexPage() {
  return (
    <main className="mx-auto flex min-h-[60vh] max-w-xl flex-col items-start justify-center gap-3 px-6">
      <h1 className="text-lg font-semibold">Restricted Route</h1>
      <p className="text-muted-foreground text-sm">
        Administrative controls are disabled on public routes and excluded from
        search indexing.
      </p>
      <Link
        href="/"
        className="text-primary text-xs font-medium hover:underline"
      >
        Return to Grabora Workbench
      </Link>
    </main>
  );
}
