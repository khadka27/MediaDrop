'use client';

import { useState } from 'react';
import { ArrowDownToLine, CheckCircle2, Link2, Sparkles } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';

const SUPPORTED_PLATFORMS = [
  'YouTube',
  'TikTok',
  'Instagram',
  'X / Twitter',
  'Facebook',
  'Reddit',
] as const;

const FORMAT_OPTIONS = ['MP4', 'WEBM', 'MP3', 'M4A'] as const;

type FormatOption = (typeof FORMAT_OPTIONS)[number];

export function MediaDropShell() {
  const [url, setUrl] = useState('');
  const [format, setFormat] = useState<FormatOption>('MP4');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';

  async function handleCheckHealth() {
    setStatusMessage('Checking backend connection...');
    try {
      const response = await fetch(`${apiUrl}/api/health`);
      if (!response.ok) {
        setStatusMessage(`Backend returned HTTP ${response.status}`);
        return;
      }
      const data = (await response.json()) as {
        status?: string;
        checks?: { postgres?: string; redis?: string };
      };
      setStatusMessage(
        `API ${data.status ?? 'ok'} — Postgres: ${data.checks?.postgres ?? 'unknown'}, Redis: ${data.checks?.redis ?? 'unknown'}`,
      );
    } catch {
      setStatusMessage(`Unable to reach backend at ${apiUrl}`);
    }
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!url.trim()) {
      setStatusMessage('Paste a valid social media video URL to continue.');
      return;
    }
    setStatusMessage(
      `Ready to queue ${format} download for "${url.trim()}" via ${apiUrl}.`,
    );
  }

  return (
    <main className="flex flex-1 flex-col items-center justify-center px-4 py-16">
      <div className="w-full max-w-2xl space-y-6">
        <div className="space-y-3 text-center">
          <Badge variant="secondary" className="gap-1.5">
            <Sparkles className="size-3.5" />
            All-in-One Social Media Downloader
          </Badge>
          <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">
            MediaDrop
          </h1>
          <p className="text-muted-foreground text-base sm:text-lg">
            Paste any public video or audio link to prepare fast, clean
            downloads across major social platforms.
          </p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Drop a media link</CardTitle>
            <CardDescription>
              Select an output format and inspect backend readiness.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <form
              onSubmit={handleSubmit}
              className="flex flex-col gap-3 sm:flex-row"
            >
              <div className="relative flex-1">
                <Link2 className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2" />
                <Input
                  type="url"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="https://www.youtube.com/watch?v=..."
                  aria-label="Social media video URL"
                  className="pl-9"
                />
              </div>
              <Button type="submit" className="gap-2">
                <ArrowDownToLine className="size-4" />
                Prepare {format}
              </Button>
            </form>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {FORMAT_OPTIONS.map((option) => (
                  <Button
                    key={option}
                    type="button"
                    size="sm"
                    variant={format === option ? 'default' : 'outline'}
                    onClick={() => setFormat(option)}
                  >
                    {option}
                  </Button>
                ))}
              </div>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => void handleCheckHealth()}
                className="gap-1.5"
              >
                <CheckCircle2 className="size-4" />
                Check API Health
              </Button>
            </div>

            {statusMessage ? (
              <p className="text-muted-foreground rounded-md border px-3 py-2 text-sm">
                {statusMessage}
              </p>
            ) : null}
          </CardContent>
        </Card>

        <div className="flex flex-wrap items-center justify-center gap-2">
          {SUPPORTED_PLATFORMS.map((platform) => (
            <Badge key={platform} variant="outline">
              {platform}
            </Badge>
          ))}
        </div>
      </div>
    </main>
  );
}
