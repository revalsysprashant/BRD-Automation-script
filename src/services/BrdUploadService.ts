import fs from 'node:fs';
import path from 'node:path';
import { File } from 'node:buffer';
import {
  config,
  isBrdUploadConfigured,
  resolveBrdUploadUrl,
} from '../config.js';
import { childLogger, type Logger } from '../logger.js';

export type UploadResult = {
  ok: boolean;
  status?: number;
  error?: string;
};

/**
 * POST the saved PDF as multipart form-data field `file` only.
 * Runs a bounded parallel queue so downloads can continue while uploads finish.
 */
export class BrdUploadService {
  private readonly logger: Logger;
  private readonly queue: Promise<void>[] = [];
  private active = 0;
  private readonly waiters: Array<() => void> = [];

  constructor(logger?: Logger) {
    this.logger = logger ?? childLogger({ component: 'BrdUploadService' });
  }

  get enabled(): boolean {
    return isBrdUploadConfigured();
  }

  /**
   * Queue an upload without blocking the download loop.
   * Call {@link drain} before the process exits.
   */
  enqueue(filePath: string, brdId: string): void {
    if (!this.enabled) return;
    const job = this.runWhenSlot(async () => {
      const result = await this.uploadFile(filePath, brdId);
      if (result.ok) {
        this.logger.info(
          { brdId, path: filePath, httpStatus: result.status },
          'BRD uploaded to AI workspace',
        );
      } else {
        this.logger.warn(
          { brdId, path: filePath, err: result.error, httpStatus: result.status },
          'BRD upload failed',
        );
      }
    });
    this.queue.push(job);
  }

  async drain(): Promise<void> {
    await Promise.allSettled(this.queue);
    this.queue.length = 0;
  }

  private async runWhenSlot(fn: () => Promise<void>): Promise<void> {
    while (this.active >= config.brdUploadConcurrency) {
      await new Promise<void>((resolve) => this.waiters.push(resolve));
    }
    this.active += 1;
    try {
      await fn();
    } finally {
      this.active -= 1;
      const next = this.waiters.shift();
      next?.();
    }
  }

  async uploadFile(filePath: string, brdId: string): Promise<UploadResult> {
    if (!this.enabled) {
      return { ok: false, error: 'Upload not configured' };
    }
    if (!fs.existsSync(filePath)) {
      return { ok: false, error: `File missing: ${filePath}` };
    }

    const filename = path.basename(filePath);
    const bytes = await fs.promises.readFile(filePath);
    const mime = filename.toLowerCase().endsWith('.pdf')
      ? 'application/pdf'
      : 'application/octet-stream';

    const form = new FormData();
    // Cast: Node File/Blob vs DOM FormData typings disagree on ArrayBufferLike.
    form.append(
      'file',
      new File([bytes], filename, { type: mime }) as unknown as Blob,
      filename,
    );

    const uploadUrl = resolveBrdUploadUrl();
    const origin = new URL(uploadUrl).origin;
    const headers: Record<string, string> = {
      accept: '*/*',
      authorization: `Bearer ${config.brdUploadToken}`,
      origin,
      referer: `${origin}/admin?tab=workspaces&workspaceId=${encodeURIComponent(config.workspaceId)}`,
    };
    if (config.brdUploadCookie) {
      headers.cookie = config.brdUploadCookie;
    }

    try {
      const res = await fetch(uploadUrl, {
        method: 'POST',
        headers,
        body: form,
      });
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        return {
          ok: false,
          status: res.status,
          error: body
            ? `${res.status} ${res.statusText}: ${body.slice(0, 300)}`
            : `${res.status} ${res.statusText}`,
        };
      }
      return { ok: true, status: res.status };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }
}
