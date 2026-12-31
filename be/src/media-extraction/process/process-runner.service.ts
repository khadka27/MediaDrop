import { Injectable } from '@nestjs/common';
import { spawn } from 'node:child_process';
import {
  MediaErrorCode,
  MediaExtractionError,
} from '../errors/media-extraction.error.js';
import type { SupportedPlatform } from '../types/media-extraction.types.js';

export interface ProcessRunOptions {
  timeoutMs: number;
  signal?: AbortSignal;
  cwd?: string;
  maxOutputBytes?: number;
  platform?: SupportedPlatform;
  errorCodeOnFailure?: MediaErrorCode;
  onStdoutLine?: (line: string) => void;
}

export interface ProcessRunResult {
  stdout: string;
  stderr: string;
  exitCode: number | null;
}

const DEFAULT_MAX_OUTPUT_BYTES = 20 * 1024 * 1024;
const KILL_GRACE_MS = 2000;
const SAFE_CHILD_ENV_KEYS = [
  'PATH',
  'HOME',
  'TMPDIR',
  'TEMP',
  'TMP',
  'LANG',
  'LC_ALL',
  'SSL_CERT_FILE',
  'SSL_CERT_DIR',
  'NODE_ENV',
] as const;

function buildSanitizedChildEnv(): NodeJS.ProcessEnv {
  const clean: NodeJS.ProcessEnv = {};
  for (const key of SAFE_CHILD_ENV_KEYS) {
    const val = process.env[key];
    if (typeof val === 'string' && val.length > 0) {
      clean[key] = val;
    }
  }
  return clean;
}

@Injectable()
export class ProcessRunnerService {
  async run(
    command: string,
    args: readonly string[],
    options: ProcessRunOptions,
  ): Promise<ProcessRunResult> {
    const platform = options.platform ?? 'generic';
    const maxOutputBytes = options.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES;

    if (options.signal?.aborted) {
      throw new MediaExtractionError({
        code: 'CANCELLED',
        message: 'Operation was cancelled before process execution',
        platform,
        retryable: false,
      });
    }

    return new Promise<ProcessRunResult>((resolve, reject) => {
      let settled = false;
      let stdoutBytes = 0;
      let stderrBytes = 0;
      let stdoutLineBuffer = '';
      const stdoutChunks: Buffer[] = [];
      const stderrChunks: Buffer[] = [];
      let killEscalationTimer: NodeJS.Timeout | undefined;

      const child = spawn(command, [...args], {
        shell: false,
        cwd: options.cwd,
        env: buildSanitizedChildEnv(),
        stdio: ['ignore', 'pipe', 'pipe'],
      });

      const terminateChild = (): void => {
        if (child.killed) {
          return;
        }
        child.kill('SIGTERM');
        killEscalationTimer = setTimeout(() => {
          if (!child.killed) {
            child.kill('SIGKILL');
          }
        }, KILL_GRACE_MS);
        killEscalationTimer.unref();
      };

      const cleanup = (): void => {
        clearTimeout(timeoutTimer);
        if (killEscalationTimer) {
          clearTimeout(killEscalationTimer);
        }
        options.signal?.removeEventListener('abort', onAbort);
      };

      const fail = (error: MediaExtractionError): void => {
        if (settled) {
          return;
        }
        settled = true;
        cleanup();
        reject(error);
      };

      const onAbort = (): void => {
        terminateChild();
        fail(
          new MediaExtractionError({
            code: 'CANCELLED',
            message: 'Operation cancelled by caller',
            platform,
            retryable: false,
            details: { binary: command },
          }),
        );
      };

      options.signal?.addEventListener('abort', onAbort, { once: true });

      const timeoutTimer = setTimeout(() => {
        terminateChild();
        fail(
          new MediaExtractionError({
            code: 'TIMEOUT',
            message: `Process "${command}" timed out after ${options.timeoutMs}ms`,
            platform,
            retryable: true,
            details: {
              binary: command,
              timeoutMs: options.timeoutMs,
            },
          }),
        );
      }, options.timeoutMs);

      child.stdout.on('data', (chunk: Buffer) => {
        stdoutBytes += chunk.length;
        if (stdoutBytes + stderrBytes > maxOutputBytes) {
          terminateChild();
          fail(
            new MediaExtractionError({
              code: 'OUTPUT_LIMIT_EXCEEDED',
              message: `Process "${command}" exceeded maximum output buffer (${maxOutputBytes} bytes)`,
              platform,
              retryable: false,
              details: { binary: command },
            }),
          );
          return;
        }
        stdoutChunks.push(chunk);

        if (options.onStdoutLine) {
          stdoutLineBuffer += chunk.toString('utf8');
          const lines = stdoutLineBuffer.split(/\r?\n|\r/);
          stdoutLineBuffer = lines.pop() ?? '';
          for (const line of lines) {
            if (line) {
              options.onStdoutLine(line);
            }
          }
        }
      });

      child.stderr.on('data', (chunk: Buffer) => {
        stderrBytes += chunk.length;
        if (stdoutBytes + stderrBytes > maxOutputBytes) {
          terminateChild();
          fail(
            new MediaExtractionError({
              code: 'OUTPUT_LIMIT_EXCEEDED',
              message: `Process "${command}" exceeded maximum output buffer (${maxOutputBytes} bytes)`,
              platform,
              retryable: false,
              details: { binary: command },
            }),
          );
          return;
        }
        stderrChunks.push(chunk);
      });

      child.on('error', (err: NodeJS.ErrnoException) => {
        if (err.code === 'ENOENT') {
          fail(
            new MediaExtractionError({
              code: 'BINARY_NOT_FOUND',
              message: `Required binary "${command}" was not found on PATH`,
              platform,
              retryable: false,
              details: { binary: command },
            }),
          );
          return;
        }

        fail(
          new MediaExtractionError({
            code: options.errorCodeOnFailure ?? 'EXTRACTION_FAILED',
            message: `Failed to execute "${command}": ${err.message}`,
            platform,
            retryable: false,
            details: { binary: command },
          }),
        );
      });

      child.on('close', (exitCode, signal) => {
        if (settled) {
          return;
        }
        settled = true;
        cleanup();

        if (options.onStdoutLine && stdoutLineBuffer) {
          options.onStdoutLine(stdoutLineBuffer);
          stdoutLineBuffer = '';
        }

        const stdout = Buffer.concat(stdoutChunks).toString('utf8');
        const stderr = Buffer.concat(stderrChunks).toString('utf8');

        if (exitCode !== 0) {
          reject(
            new MediaExtractionError({
              code: options.errorCodeOnFailure ?? 'EXTRACTION_FAILED',
              message:
                stderr.trim() ||
                `Process "${command}" exited with code ${String(exitCode)}`,
              platform,
              retryable: false,
              details: {
                binary: command,
                exitCode,
                signal: signal ?? null,
                stderr: stderr.trim().slice(0, 1000),
              },
            }),
          );
          return;
        }

        resolve({
          stdout,
          stderr,
          exitCode,
        });
      });
    });
  }
}
