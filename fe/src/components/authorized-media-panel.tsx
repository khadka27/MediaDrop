'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  ArrowDownToLine,
  CheckCircle2,
  FileUp,
  KeyRound,
  Link2,
  Loader2,
  ShieldCheck,
  Trash2,
  Unlink,
} from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Separator } from '@/components/ui/separator';

interface OAuthProviderCapability {
  platform: 'vimeo' | 'youtube';
  displayName: string;
  configured: boolean;
  scopes: string[];
  supportsMetadata: boolean;
  supportsPrivateDownload: boolean;
  policyNote: string;
}

interface PublicConnectedAccount {
  id: string;
  platform: 'vimeo' | 'youtube';
  providerAccountId: string;
  providerDisplayName: string | null;
  scopes: string[];
  status: 'active' | 'expired' | 'revoked';
  expiresAt: string | null;
  revokedAt: string | null;
}

interface AuthorizedDownloadPackage {
  downloadUrl: string;
  expiresAt: string;
  fileName: string;
  mimeType: string;
  remuxMode: string;
  probed: {
    fileSizeBytes: number;
    hasVideo: boolean;
    hasAudio: boolean;
  };
}

interface ApiErrorPayload {
  error?: {
    code?: string;
    message?: string;
  };
  message?: string;
}

const EXPORT_FORMATS = ['mp4', 'webm', 'mkv', 'mp3', 'm4a'] as const;
type ExportFormat = (typeof EXPORT_FORMATS)[number];
const MAX_UPLOAD_BYTES = 500 * 1024 * 1024;

export function AuthorizedMediaPanel({ apiUrl }: { apiUrl: string }) {
  const queryClient = useQueryClient();
  const [privateUrl, setPrivateUrl] = useState('');
  const [selectedAccountId, setSelectedAccountId] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [authorizedDownload, setAuthorizedDownload] =
    useState<AuthorizedDownloadPackage | null>(null);
  const [disconnectCandidate, setDisconnectCandidate] =
    useState<PublicConnectedAccount | null>(null);

  const [exportFile, setExportFile] = useState<File | null>(null);
  const [exportFormat, setExportFormat] = useState<ExportFormat>('mp4');
  const [exportResult, setExportResult] =
    useState<AuthorizedDownloadPackage | null>(null);

  const providersQuery = useQuery({
    queryKey: ['oauth-providers', apiUrl],
    queryFn: async () => {
      const res = await fetch(`${apiUrl}/api/oauth/providers`);
      if (!res.ok) {
        throw new Error('Failed to load OAuth providers');
      }
      const data = (await res.json()) as {
        providers: OAuthProviderCapability[];
      };
      return data.providers;
    },
  });

  const accountsQuery = useQuery({
    queryKey: ['oauth-accounts', apiUrl],
    queryFn: async () => {
      const res = await fetch(`${apiUrl}/api/oauth/accounts`);
      if (!res.ok) {
        throw new Error('Failed to load connected accounts');
      }
      const data = (await res.json()) as {
        accounts: PublicConnectedAccount[];
      };
      return data.accounts;
    },
  });

  const connectMutation = useMutation({
    mutationFn: async (platform: 'vimeo' | 'youtube') => {
      const response = await fetch(
        `${apiUrl}/api/oauth/${platform}/authorize`,
        {
          method: 'POST',
          credentials: 'include',
        },
      );
      const payload = (await response.json()) as
        { authorizationUrl?: string } | ApiErrorPayload;

      if (!response.ok) {
        const err = payload as ApiErrorPayload;
        throw new Error(
          err.error?.message ??
            err.message ??
            `Unable to start ${platform} OAuth flow`,
        );
      }

      return payload as { authorizationUrl: string };
    },
    onSuccess: (data) => {
      if (data.authorizationUrl) {
        window.location.assign(data.authorizationUrl);
      }
    },
    onError: (err: Error) => {
      setAuthError(err.message);
      toast.error(err.message);
    },
  });

  const revokeMutation = useMutation({
    mutationFn: async (accountId: string) => {
      const res = await fetch(
        `${apiUrl}/api/oauth/accounts/${accountId}/revoke`,
        { method: 'POST' },
      );
      if (!res.ok) {
        throw new Error('Failed to revoke account token');
      }
    },
    onSuccess: () => {
      toast.success('OAuth token revoked and scrubbed from storage.');
      void queryClient.invalidateQueries({ queryKey: ['oauth-accounts'] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const disconnectMutation = useMutation({
    mutationFn: async (accountId: string) => {
      const res = await fetch(`${apiUrl}/api/oauth/accounts/${accountId}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        throw new Error('Failed to disconnect account');
      }
      return accountId;
    },
    onSuccess: (accountId) => {
      if (selectedAccountId === accountId) {
        setSelectedAccountId('');
      }
      setDisconnectCandidate(null);
      toast.success('Account disconnected.');
      void queryClient.invalidateQueries({ queryKey: ['oauth-accounts'] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const authorizedFetchMutation = useMutation({
    mutationFn: async (targetUrl: string) => {
      const extractRes = await fetch(`${apiUrl}/api/authorized/extract`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: targetUrl,
          ...(selectedAccountId ? { accountId: selectedAccountId } : {}),
        }),
      });

      const extractPayload = (await extractRes.json()) as
        { title?: string } | ApiErrorPayload;

      if (!extractRes.ok) {
        const err = extractPayload as ApiErrorPayload;
        throw new Error(
          err.error?.message ??
            err.message ??
            `Authorized access failed (HTTP ${extractRes.status})`,
        );
      }

      const dlRes = await fetch(`${apiUrl}/api/authorized/download`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: targetUrl,
          ...(selectedAccountId ? { accountId: selectedAccountId } : {}),
          mode: 'video',
          format: 'mp4',
          quality: 'original',
        }),
      });

      const dlPayload = (await dlRes.json()) as
        AuthorizedDownloadPackage | ApiErrorPayload;

      if (!dlRes.ok) {
        const err = dlPayload as ApiErrorPayload;
        if ('title' in extractPayload && extractPayload.title) {
          setAuthNotice(
            `Authorized metadata verified for "${extractPayload.title}".`,
          );
        }
        throw new Error(
          err.error?.message ??
            err.message ??
            `Download restricted (HTTP ${dlRes.status})`,
        );
      }

      return dlPayload as AuthorizedDownloadPackage;
    },
    onSuccess: (pkg) => {
      setAuthorizedDownload(pkg);
      toast.success('Authorized download packaged and verified.');
    },
    onError: (err: Error) => {
      setAuthError(err.message);
      toast.error(err.message);
    },
  });

  const exportUploadMutation = useMutation({
    mutationFn: async (params: { file: File; format: ExportFormat }) => {
      if (params.file.size > MAX_UPLOAD_BYTES) {
        throw new Error('File exceeds 500 MB export upload limit.');
      }
      const mode =
        params.format === 'mp3' || params.format === 'm4a' ? 'audio' : 'video';
      const formData = new FormData();
      formData.append('file', params.file);
      formData.append('mode', mode);
      formData.append('format', params.format);

      const response = await fetch(`${apiUrl}/api/authorized/exports/upload`, {
        method: 'POST',
        body: formData,
      });

      const payload = (await response.json()) as
        AuthorizedDownloadPackage | ApiErrorPayload;

      if (!response.ok) {
        const err = payload as ApiErrorPayload;
        throw new Error(
          err.error?.message ??
            err.message ??
            `Export processing failed (HTTP ${response.status})`,
        );
      }

      return payload as AuthorizedDownloadPackage;
    },
    onSuccess: (pkg) => {
      setExportResult(pkg);
      toast.success(`Export verified and packaged as ${pkg.fileName}`);
    },
    onError: (err: Error) => {
      setAuthError(err.message);
      toast.error(err.message);
    },
  });

  function handleAuthorizedSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = privateUrl.trim();
    if (!trimmed) {
      toast.error('Enter an authorized private video URL.');
      return;
    }
    setAuthError(null);
    setAuthNotice(null);
    setAuthorizedDownload(null);
    authorizedFetchMutation.mutate(trimmed);
  }

  function handleExportSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!exportFile) {
      toast.error('Select an account-owner export file first.');
      return;
    }
    setAuthError(null);
    setAuthNotice(null);
    setExportResult(null);
    exportUploadMutation.mutate({ file: exportFile, format: exportFormat });
  }

  const providers = providersQuery.data ?? [];
  const accounts = accountsQuery.data ?? [];

  return (
    <div className="space-y-6">
      {/* OAuth Providers & Connected Accounts */}
      <section className="bg-card rounded-xl border">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
          <div className="space-y-0.5">
            <h2 className="flex items-center gap-2 text-sm font-semibold tracking-tight">
              <ShieldCheck className="text-primary size-4" />
              Official OAuth Connections
            </h2>
            <p className="text-muted-foreground text-xs">
              AES-256-GCM encrypted tokens via official platform APIs. No
              passwords, no browser cookies, no DRM bypass.
            </p>
          </div>
          <Badge variant="outline" className="font-mono text-[11px]">
            OAuth 2.0 + PKCE
          </Badge>
        </div>

        <Separator />

        <div className="grid gap-4 p-5 sm:grid-cols-2">
          {providers.map((provider) => (
            <div
              key={provider.platform}
              className="bg-background/60 flex flex-col justify-between gap-3 rounded-lg border p-4"
            >
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium">
                    {provider.displayName}
                  </span>
                  <Badge
                    variant={provider.configured ? 'secondary' : 'outline'}
                    className="text-[11px]"
                  >
                    {provider.configured ? 'Ready' : 'Env Required'}
                  </Badge>
                </div>
                <p className="text-muted-foreground text-xs leading-relaxed">
                  {provider.policyNote}
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={connectMutation.isPending}
                onClick={() => connectMutation.mutate(provider.platform)}
                className="w-fit gap-1.5"
              >
                <KeyRound className="size-3.5" />
                Connect {provider.platform}
              </Button>
            </div>
          ))}
        </div>

        {accounts.length > 0 ? (
          <>
            <Separator />
            <div className="space-y-2 p-5">
              <p className="text-muted-foreground text-xs font-medium uppercase tracking-wider">
                Connected Accounts
              </p>
              <div className="divide-y rounded-lg border">
                {accounts.map((acc) => (
                  <div
                    key={acc.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 text-sm"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge className="capitalize">{acc.platform}</Badge>
                      <span className="font-medium">
                        {acc.providerDisplayName || acc.providerAccountId}
                      </span>
                      <Badge
                        variant={
                          acc.status === 'active' ? 'secondary' : 'destructive'
                        }
                        className="text-[11px]"
                      >
                        {acc.status}
                      </Badge>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        variant={
                          selectedAccountId === acc.id ? 'default' : 'outline'
                        }
                        onClick={() =>
                          setSelectedAccountId(
                            selectedAccountId === acc.id ? '' : acc.id,
                          )
                        }
                      >
                        {selectedAccountId === acc.id ? 'Selected' : 'Use'}
                      </Button>
                      {acc.status !== 'revoked' ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={revokeMutation.isPending}
                          onClick={() => revokeMutation.mutate(acc.id)}
                          className="gap-1"
                        >
                          <Unlink className="size-3.5" />
                          Revoke
                        </Button>
                      ) : null}
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => setDisconnectCandidate(acc)}
                        className="text-muted-foreground hover:text-destructive gap-1"
                      >
                        <Trash2 className="size-3.5" />
                        Disconnect
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </>
        ) : null}
      </section>

      {/* Authorized Private Media + Account-Owner Export */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="bg-card flex flex-col justify-between rounded-xl border p-5">
          <form onSubmit={handleAuthorizedSubmit} className="space-y-4">
            <div className="space-y-1">
              <h3 className="text-sm font-semibold tracking-tight">
                Authorized Private Media Lookup
              </h3>
              <p className="text-muted-foreground text-xs">
                Access private videos owned by your connected Vimeo or YouTube
                account via official APIs.
              </p>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row">
              <div className="relative flex-1">
                <Link2 className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2" />
                <Input
                  type="url"
                  value={privateUrl}
                  onChange={(e) => setPrivateUrl(e.target.value)}
                  placeholder="https://vimeo.com/..."
                  className="pl-9"
                />
              </div>
              <Button
                type="submit"
                disabled={authorizedFetchMutation.isPending}
                className="min-h-9 gap-1.5"
              >
                {authorizedFetchMutation.isPending ? (
                  <>
                    <Loader2 className="size-4 animate-spin" />
                    Checking...
                  </>
                ) : (
                  <>
                    <ArrowDownToLine className="size-4" />
                    Fetch
                  </>
                )}
              </Button>
            </div>
          </form>

          {authorizedDownload ? (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-xs">
              <span className="flex items-center gap-1.5 font-medium">
                <CheckCircle2 className="size-4 text-emerald-600" />
                {authorizedDownload.fileName}
              </span>
              <a
                href={authorizedDownload.downloadUrl}
                download={authorizedDownload.fileName}
                className="bg-primary text-primary-foreground inline-flex h-7 items-center gap-1 rounded px-2.5 font-medium"
              >
                <ArrowDownToLine className="size-3.5" />
                Save
              </a>
            </div>
          ) : null}
        </section>

        <section className="bg-card rounded-xl border p-5">
          <form onSubmit={handleExportSubmit} className="space-y-4">
            <div className="space-y-1">
              <h3 className="text-sm font-semibold tracking-tight">
                Account-Owner Media Exports
              </h3>
              <p className="text-muted-foreground text-xs">
                Convert and verify files exported via Google Takeout, TikTok
                Data Export, Meta Information Export, or Vimeo Source Export.
              </p>
            </div>

            <div className="space-y-3">
              <Input
                type="file"
                accept=".mp4,.mov,.mkv,.webm,.mp3,.m4a,.wav,.ogg"
                onChange={(e) => setExportFile(e.target.files?.[0] ?? null)}
              />

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1.5">
                  {EXPORT_FORMATS.map((fmt) => (
                    <Button
                      key={fmt}
                      type="button"
                      size="sm"
                      variant={exportFormat === fmt ? 'default' : 'outline'}
                      onClick={() => setExportFormat(fmt)}
                      className="font-mono uppercase"
                    >
                      {fmt}
                    </Button>
                  ))}
                </div>

                <Button
                  type="submit"
                  size="sm"
                  disabled={!exportFile || exportUploadMutation.isPending}
                  className="gap-1.5"
                >
                  {exportUploadMutation.isPending ? (
                    <>
                      <Loader2 className="size-3.5 animate-spin" />
                      Processing...
                    </>
                  ) : (
                    <>
                      <FileUp className="size-3.5" />
                      Process Export
                    </>
                  )}
                </Button>
              </div>
            </div>
          </form>

          {exportResult ? (
            <div className="mt-4 space-y-3 rounded-lg border p-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 font-medium">
                  <CheckCircle2 className="size-4 text-emerald-600" />
                  {exportResult.fileName} ({exportResult.remuxMode})
                </span>
                <a
                  href={exportResult.downloadUrl}
                  download={exportResult.fileName}
                  className="bg-primary text-primary-foreground inline-flex h-7 items-center gap-1 rounded px-2.5 font-medium"
                >
                  <ArrowDownToLine className="size-3.5" />
                  Download
                </a>
              </div>
              {exportResult.probed.hasVideo ? (
                <video
                  controls
                  preload="metadata"
                  src={`${exportResult.downloadUrl}?disposition=inline`}
                  className="max-h-48 w-full rounded bg-black"
                />
              ) : exportResult.probed.hasAudio ? (
                <audio
                  controls
                  preload="metadata"
                  src={`${exportResult.downloadUrl}?disposition=inline`}
                  className="w-full"
                />
              ) : null}
            </div>
          ) : null}
        </section>
      </div>

      {authNotice ? (
        <p className="text-muted-foreground bg-card rounded-lg border px-4 py-2.5 text-xs">
          {authNotice}
        </p>
      ) : null}

      {authError ? (
        <div className="border-destructive/40 bg-destructive/10 text-destructive flex items-start gap-2 rounded-lg border px-4 py-3 text-xs">
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <span>{authError}</span>
        </div>
      ) : null}

      <Dialog
        open={Boolean(disconnectCandidate)}
        onOpenChange={(open) => {
          if (!open) {
            setDisconnectCandidate(null);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Disconnect connected account?</DialogTitle>
            <DialogDescription>
              This revokes the active OAuth token for{' '}
              <span className="text-foreground font-medium">
                {disconnectCandidate?.providerDisplayName ||
                  disconnectCandidate?.providerAccountId}
              </span>{' '}
              and deletes the encrypted credentials from Grabora.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setDisconnectCandidate(null)}
            >
              Keep Connected
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={disconnectMutation.isPending}
              onClick={() => {
                if (disconnectCandidate) {
                  disconnectMutation.mutate(disconnectCandidate.id);
                }
              }}
            >
              Disconnect Account
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
