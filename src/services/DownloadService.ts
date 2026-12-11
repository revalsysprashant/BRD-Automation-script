import fs from 'node:fs';
import path from 'node:path';
import type { Browser, BrowserContext, Page } from '@playwright/test';
import { chromium } from '@playwright/test';
import {
  config,
  isBrdUploadConfigured,
  resolveBrdUploadUrl,
} from '../config.js';
import { childLogger, type Logger } from '../logger.js';
import {
  PdfButtonMissingError,
  ViewRdlcPage,
  type BrdRow,
} from '../pages/ViewRdlcPage.js';
import { isLoginUrl } from '../pages/LoginPage.js';
import {
  extensionFromFilename,
  resolveDownloadPath,
  sanitizeSegment,
} from '../utils/sanitize.js';
import { withRetry } from '../utils/retry.js';
import {
  fullWindowContextOptions,
  maximizePage,
} from '../utils/browser.js';
import {
  ensureDir,
  fileExistsNonEmpty,
  stampForFilename,
  writeTextFile,
} from '../utils/fs.js';
import { Manifest, type ManifestEntry } from './Manifest.js';
import { BrdUploadService } from './BrdUploadService.js';

export interface ClientProjectPair {
  client: string;
  project: string;
}

export type DownloadProgressEvent = {
  level: 'INFO' | 'OK' | 'WARN' | 'ERROR';
  message: string;
  brdId?: string;
  status?: 'downloading' | 'downloaded' | 'skipped' | 'failed' | 'planned';
  error?: string;
};

export interface RunOptions {
  dryRun: boolean;
  /** When provided, skip Client/Project rediscovery and use these pairs. */
  pairs?: ClientProjectPair[];
  onProgress?: (event: DownloadProgressEvent) => void;
}

type SkippedBrdRecord = {
  brdId: string;
  brdName: string;
  client: string;
  project: string;
  reason: string;
};

export class DownloadService {
  private readonly manifest: Manifest;
  private readonly logger: Logger;
  private readonly uploader: BrdUploadService;
  private readonly skippedThisRun: SkippedBrdRecord[] = [];

  constructor(logger?: Logger) {
    this.logger = logger ?? childLogger({ component: 'DownloadService' });
    this.manifest = new Manifest(
      config.manifestJsonPath,
      config.manifestCsvPath,
    );
    this.uploader = new BrdUploadService(this.logger.child({ phase: 'upload' }));
  }

  private recordSkip(
    pair: ClientProjectPair,
    row: Pick<BrdRow, 'brdId' | 'brdName'>,
    reason: string,
  ): void {
    this.skippedThisRun.push({
      brdId: row.brdId,
      brdName: row.brdName || row.brdId,
      client: pair.client,
      project: pair.project,
      reason,
    });
  }

  private async writeSkippedBrdsFile(
    options: RunOptions,
  ): Promise<string | null> {
    if (!this.skippedThisRun.length) return null;
    const stamp = stampForFilename();
    const filePath = path.join(
      config.outputDir,
      `skipped_brds_${stamp}.txt`,
    );
    const headers = ['#', 'BRD Name', 'Client', 'Project', 'BRD ID', 'Reason'];
    const rows = this.skippedThisRun.map((r, i) => [
      String(i + 1),
      r.brdName,
      r.client,
      r.project,
      r.brdId,
      r.reason,
    ]);
    const table = formatPlainTextTable(headers, rows);
    const contents = [
      'Skipped BRDs',
      `Generated: ${new Date().toISOString()}`,
      `Total skipped: ${this.skippedThisRun.length}`,
      '',
      table,
      '',
    ].join('\n');
    await writeTextFile(filePath, contents);
    this.logger.info(
      { path: filePath, count: this.skippedThisRun.length },
      'Skipped BRDs text file written',
    );
    this.emit(options, {
      level: 'INFO',
      message: `Wrote ${this.skippedThisRun.length} skipped BRD(s) → ${filePath}`,
    });
    return filePath;
  }

  private emit(
    options: RunOptions,
    event: DownloadProgressEvent,
  ): void {
    options.onProgress?.(event);
  }

  async run(options: RunOptions): Promise<void> {
    this.skippedThisRun.length = 0;
    await this.manifest.load();
    await ensureDir(config.outputDir);
    await ensureDir(config.artifactsDir);

    this.assertAuthStatePresent();

    this.emit(options, {
      level: 'INFO',
      message: `Launching browser (${config.headless ? 'headless' : 'headed'})…`,
    });
    if (isBrdUploadConfigured()) {
      this.emit(options, {
        level: 'INFO',
        message: `AI upload enabled → ${resolveBrdUploadUrl()} (workspace=${config.workspaceId}, concurrency ${config.brdUploadConcurrency})`,
      });
    } else if (config.brdUploadEnabled) {
      this.emit(options, {
        level: 'WARN',
        message:
          'AI upload skipped — set BRD_UPLOAD_TOKEN in .env to enable parallel uploads',
      });
    }

    const browser = await chromium.launch({
      headless: config.headless,
      args: config.headless ? [] : ['--start-maximized'],
    });
    try {
      const pairs =
        options.pairs?.length
          ? options.pairs
          : await this.discoverPairs(browser);
      this.logger.info({ pairCount: pairs.length }, 'Discovery complete');
      this.emit(options, {
        level: 'INFO',
        message: `Ready: ${pairs.length} client/project pair(s)`,
      });

      if (!pairs.length) {
        this.emit(options, {
          level: 'WARN',
          message: 'No client/project pairs to process',
        });
        return;
      }

      if (config.concurrency <= 1) {
        const context = await this.newAuthedContext(browser);
        try {
          await this.processPairs(context, pairs, options);
        } finally {
          await context.tracing.stop().catch(() => undefined);
          await context.close();
        }
      } else {
        await this.processPairsParallel(browser, pairs, options);
      }
    } finally {
      await browser.close().catch(() => undefined);
      if (this.uploader.enabled) {
        this.emit(options, {
          level: 'INFO',
          message: 'Waiting for parallel AI uploads to finish…',
        });
        await this.uploader.drain();
      }
      await this.manifest.save().catch(() => undefined);
      await this.writeSkippedBrdsFile(options).catch((error) => {
        const message = error instanceof Error ? error.message : String(error);
        this.logger.warn({ err: message }, 'Failed to write skipped BRDs file');
      });
      // Summary reflects this run's manifest file (includes prior resumed items).
      this.printSummary();
    }
  }

  private assertAuthStatePresent(): void {
    if (!fs.existsSync(config.authStatePath)) {
      throw new Error(
        `Auth state not found at ${config.authStatePath}. Run \`npm run login\` first.`,
      );
    }
  }

  private async newAuthedContext(browser: Browser): Promise<BrowserContext> {
    const context = await browser.newContext(
      fullWindowContextOptions(config.baseUrl, {
        storageState: config.authStatePath,
        acceptDownloads: true,
      }),
    );
    await context.tracing.start({ screenshots: true, snapshots: true });
    return context;
  }

  private async discoverPairs(browser: Browser): Promise<ClientProjectPair[]> {
    const context = await this.newAuthedContext(browser);
    const page = await context.newPage();
    if (!config.headless) await maximizePage(page);
    const log = childLogger({ phase: 'discovery' });
    const view = new ViewRdlcPage(page, log);

    try {
      await view.goto();
      let clients = await view.readAllClients();
      log.info({ clientCount: clients.length, clients }, 'All clients discovered');

      clients = applyAllowlist(clients, config.clientAllowlist);
      if (config.clientAllowlist.length) {
        log.info({ clients }, 'CLIENT_ALLOWLIST / --client applied');
      } else {
        log.info({ clientCount: clients.length }, 'Auto mode: processing ALL clients');
      }

      const pairs: ClientProjectPair[] = [];

      for (const client of clients) {
        await view.selectClient(client);
        const allProjects = await view.readAllProjects();
        log.info(
          { client, projectCount: allProjects.length, projects: allProjects },
          'Projects discovered for client',
        );

        let projects = applyAllowlist(allProjects, config.projectAllowlist);
        if (config.projectAllowlist.length && !projects.length) {
          log.warn(
            {
              client,
              allowlist: config.projectAllowlist,
              available: allProjects,
            },
            'PROJECT_ALLOWLIST matched nothing — check the exact project name',
          );
        } else if (!config.projectAllowlist.length) {
          log.info(
            { client, projectCount: projects.length },
            'Auto mode: processing ALL projects for client',
          );
        }

        if (!projects.length) {
          log.info({ client }, 'No projects for client — skipping');
          continue;
        }

        for (const project of projects) {
          pairs.push({ client, project });
        }
      }

      log.info(
        { pairCount: pairs.length, pairs: pairs.slice(0, 20) },
        'Discovery pairs ready (Client × Project)',
      );
      return pairs;
    } finally {
      await context.tracing.stop().catch(() => undefined);
      await context.close();
    }
  }

  private async processPairs(
    context: BrowserContext,
    pairs: ClientProjectPair[],
    options: RunOptions,
  ): Promise<void> {
    const page = await context.newPage();
    if (!config.headless) await maximizePage(page);
    const view = new ViewRdlcPage(page, this.logger);
    await view.goto();

    for (const pair of pairs) {
      try {
        this.emit(options, {
          level: 'INFO',
          message: `Processing ${pair.client} / ${pair.project}`,
        });
        await this.processPair(page, view, pair, options);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        this.logger.error(
          { client: pair.client, project: pair.project, err: message },
          'Client/project failed — continuing with next pair',
        );
        this.emit(options, {
          level: 'ERROR',
          message: `${pair.client} / ${pair.project}: ${message}`,
        });
        await this.captureFailureArtifacts(
          page,
          pair,
          'pair',
          message,
        ).catch(() => undefined);
        // Recover to list page for the next pair.
        await view.goto().catch(() => undefined);
      }
      await this.manifest.save();
    }
  }

  private async processPairsParallel(
    browser: Browser,
    pairs: ClientProjectPair[],
    options: RunOptions,
  ): Promise<void> {
    const byClient = groupByClient(pairs);
    const clients = Object.keys(byClient);
    const concurrency = Math.min(config.concurrency, clients.length);

    this.logger.info(
      { concurrency, clientCount: clients.length },
      'Processing clients in parallel (separate contexts)',
    );

    let index = 0;
    const workers = Array.from({ length: concurrency }, async () => {
      while (index < clients.length) {
        const client = clients[index++];
        const clientPairs = byClient[client] ?? [];
        const context = await this.newAuthedContext(browser);
        try {
          const page = await context.newPage();
          if (!config.headless) await maximizePage(page);
          const log = childLogger({ client });
          const view = new ViewRdlcPage(page, log);
          await view.goto();
          for (const pair of clientPairs) {
            try {
              await this.processPair(page, view, pair, options, log);
            } catch (error) {
              const message =
                error instanceof Error ? error.message : String(error);
              log.error(
                { project: pair.project, err: message },
                'Client/project failed — continuing with next pair',
              );
              await this.captureFailureArtifacts(
                page,
                pair,
                'pair',
                message,
              ).catch(() => undefined);
              await view.goto().catch(() => undefined);
            }
            await this.manifest.save();
          }
        } finally {
          await context.tracing.stop().catch(() => undefined);
          await context.close();
        }
      }
    });

    await Promise.all(workers);
  }

  private async processPair(
    page: Page,
    view: ViewRdlcPage,
    pair: ClientProjectPair,
    options: RunOptions,
    logger: Logger = this.logger,
  ): Promise<void> {
    const log = logger.child({ client: pair.client, project: pair.project });
    log.info('Processing client/project');

    if (isLoginUrl(page.url())) {
      throw new Error(
        'Session expired or not authenticated: redirected to login. ' +
          'Re-run `npm run login` to refresh auth/state.json.',
      );
    }

    await view.selectClient(pair.client);
    await view.selectProject(pair.project);
    // Do NOT filter by logged-in user (ERP often defaults User = current account).
    await view.clearUserFilter();
    // Always filter Status = Approved (or STATUS_FILTER) — never ask the user.
    const status = config.statusFilter || 'Approved';
    await view.selectStatus(status);
    if (config.fromDate || config.toDate) {
      await view.setDateRange(config.fromDate || undefined, config.toDate || undefined);
    }

    this.emit(options, {
      level: 'INFO',
      message: `Searching Approved BRDs for ${pair.client} / ${pair.project}…`,
    });
    const resultState = await view.searchAndWaitForResults();
    if (resultState === 'empty') {
      log.info(
        { status: config.statusFilter },
        'Zero Approved BRDs — skipping cleanly',
      );
      this.emit(options, {
        level: 'WARN',
        message: `No Approved BRDs for ${pair.client} / ${pair.project}`,
      });
      return;
    }

    for await (const batch of view.iterateAllRows()) {
      for (const row of batch) {
        if (
          config.statusFilter &&
          row.status &&
          !row.status.toLowerCase().includes(config.statusFilter.toLowerCase())
        ) {
          log.debug(
            { brdId: row.brdId, status: row.status },
            'Row status mismatch — skipping',
          );
          continue;
        }
        await this.handleRow(page, view, pair, row, options, log);
      }
    }
  }

  private async handleRow(
    page: Page,
    view: ViewRdlcPage,
    pair: ClientProjectPair,
    row: BrdRow,
    options: RunOptions,
    log: Logger,
  ): Promise<void> {
    const provisional = resolveDownloadPath({
      outputDir: config.outputDir,
      client: pair.client,
      project: pair.project,
      brdId: row.brdId,
      brdName: row.brdName,
      extension: '.bin',
    });

    // Skip only if a file for this BRD already exists under the CURRENT output folder.
    // Prior downloads in a different path must not block a new destination.
    const destDir = path.dirname(provisional.absolutePath);
    const existingMatch = findExistingBrdFile(destDir, row.brdId);
    const provisionalExists = fileExistsNonEmpty(provisional.absolutePath);
    const manifestSkip = this.manifest.shouldSkip(
      pair.client,
      pair.project,
      row.brdId,
      provisionalExists,
      config.outputDir,
    );

    if (existingMatch || manifestSkip) {
      const localPath =
        existingMatch ??
        this.manifest.get(pair.client, pair.project, row.brdId)?.localPath ??
        provisional.absolutePath;
      const entry: ManifestEntry = {
        client: pair.client,
        project: pair.project,
        brdId: row.brdId,
        brdName: row.brdName,
        status: row.status || config.statusFilter,
        localPath,
        downloadedAt: new Date().toISOString(),
        result: options.dryRun ? 'planned' : 'skipped',
        error: '',
      };
      // dry-run should report planned even if file exists? Spec: dry-run lists what would be downloaded.
      // Prefer: if exists → skipped; else → planned.
      if (options.dryRun && !existingMatch && !fileExistsNonEmpty(localPath)) {
        entry.result = 'planned';
        entry.localPath = provisional.relativePath;
      } else if (options.dryRun && (existingMatch || fileExistsNonEmpty(localPath))) {
        entry.result = 'skipped';
      }

      this.manifest.upsert(entry);
      log.info(
        { brdId: row.brdId, result: entry.result, localPath: entry.localPath },
        options.dryRun ? 'Dry-run row' : 'Skipping existing BRD (already in this folder)',
      );
      if (entry.result === 'skipped') {
        this.recordSkip(pair, row, 'Already exists in folder / resume skip');
      }
      this.emit(options, {
        level: 'INFO',
        message:
          entry.result === 'planned'
            ? `Would download ${row.brdId}`
            : `Skipped ${row.brdId} (already in folder)`,
        brdId: row.brdId,
        status: entry.result === 'planned' ? 'planned' : 'skipped',
      });
      return;
    }

    if (options.dryRun) {
      this.manifest.upsert({
        client: pair.client,
        project: pair.project,
        brdId: row.brdId,
        brdName: row.brdName,
        status: row.status || config.statusFilter,
        localPath: provisional.relativePath,
        downloadedAt: new Date().toISOString(),
        result: 'planned',
        error: '',
      });
      log.info(
        { brdId: row.brdId, path: provisional.relativePath },
        'Dry-run: would download',
      );
      this.emit(options, {
        level: 'INFO',
        message: `Would download ${row.brdId}`,
        brdId: row.brdId,
        status: 'planned',
      });
      return;
    }

    try {
      await withRetry(
        async (attempt) => {
          log.info({ brdId: row.brdId, attempt }, 'Downloading BRD');
          this.emit(options, {
            level: 'INFO',
            message: `Downloading ${row.brdId}${attempt > 1 ? ` (try ${attempt})` : ''}`,
            brdId: row.brdId,
            status: 'downloading',
          });
          const download = await view.triggerDownload(
            row,
            config.downloadTrigger,
          );
          const suggested = download.suggestedFilename();
          const ext = extensionFromFilename(suggested);
          const dest = resolveDownloadPath({
            outputDir: config.outputDir,
            client: pair.client,
            project: pair.project,
            brdId: row.brdId,
            brdName: row.brdName,
            extension: ext,
          });
          await ensureDir(path.dirname(dest.absolutePath));
          await download.saveAs(dest.absolutePath);

          if (!fileExistsNonEmpty(dest.absolutePath)) {
            throw new Error(
              `Saved file is missing or empty: ${dest.absolutePath}`,
            );
          }

          this.manifest.upsert({
            client: pair.client,
            project: pair.project,
            brdId: row.brdId,
            brdName: row.brdName,
            status: row.status || config.statusFilter,
            localPath: dest.absolutePath,
            downloadedAt: new Date().toISOString(),
            result: 'downloaded',
            error: '',
          });
          log.info(
            { brdId: row.brdId, path: dest.absolutePath, suggested },
            'Download saved',
          );
          this.emit(options, {
            level: 'OK',
            message: `Saved ${row.brdId}`,
            brdId: row.brdId,
            status: 'downloaded',
          });
          if (this.uploader.enabled) {
            this.emit(options, {
              level: 'INFO',
              message: `Queued AI upload for ${row.brdId}`,
              brdId: row.brdId,
            });
            this.uploader.enqueue(dest.absolutePath, row.brdId);
          }
        },
        {
          attempts: 3,
          initialDelayMs: 750,
          // Missing PDF button = skip immediately, do not burn retries.
          shouldRetry: (error) => !(error instanceof PdfButtonMissingError),
          onRetry: (error, attempt, delayMs) => {
            log.warn(
              {
                brdId: row.brdId,
                attempt,
                delayMs,
                err: error instanceof Error ? error.message : String(error),
              },
              'Download failed — retrying',
            );
          },
        },
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);

      if (error instanceof PdfButtonMissingError) {
        log.warn(
          { brdId: row.brdId, err: message },
          'Generate PDF not found — skipped, moving to next BRD',
        );
        this.manifest.upsert({
          client: pair.client,
          project: pair.project,
          brdId: row.brdId,
          brdName: row.brdName,
          status: row.status || config.statusFilter,
          localPath: '',
          downloadedAt: new Date().toISOString(),
          result: 'skipped',
          error: message,
        });
        this.recordSkip(pair, row, 'Generate PDF button missing');
        this.emit(options, {
          level: 'WARN',
          message: `No PDF button — skipped ${row.brdId}`,
          brdId: row.brdId,
          status: 'skipped',
          error: message,
        });
        return;
      }

      log.error(
        { brdId: row.brdId, err: message },
        'Download failed after retries',
      );
      await this.captureFailureArtifacts(page, pair, row.brdId, message);
      this.manifest.upsert({
        client: pair.client,
        project: pair.project,
        brdId: row.brdId,
        brdName: row.brdName,
        status: row.status || config.statusFilter,
        localPath: '',
        downloadedAt: new Date().toISOString(),
        result: 'failed',
        error: message,
      });
      this.emit(options, {
        level: 'ERROR',
        message: `Failed ${row.brdId}: ${message}`,
        brdId: row.brdId,
        status: 'failed',
        error: message,
      });
    }
  }

  private async captureFailureArtifacts(
    page: Page,
    pair: ClientProjectPair,
    brdId: string,
    errorMessage: string,
  ): Promise<void> {
    const stamp = stampForFilename();
    const base = [
      sanitizeSegment(pair.client, 40),
      sanitizeSegment(pair.project, 40),
      sanitizeSegment(brdId, 40),
      stamp,
    ].join('__');

    await ensureDir(config.artifactsDir);
    const screenshotPath = path.join(config.artifactsDir, `${base}.png`);
    const tracePath = path.join(config.artifactsDir, `${base}.trace.zip`);
    const errorPath = path.join(config.artifactsDir, `${base}.error.txt`);

    try {
      await page.screenshot({ path: screenshotPath, fullPage: true });
    } catch {
      // ignore screenshot errors
    }

    try {
      await fs.promises.writeFile(
        errorPath,
        `${errorMessage}\nURL: ${page.url()}\n`,
        'utf8',
      );
    } catch {
      // ignore
    }

    try {
      const context = page.context();
      await context.tracing.stop({ path: tracePath });
      // Keep collecting evidence for later failures in this context.
      await context.tracing.start({ screenshots: true, snapshots: true });
    } catch {
      // ignore
    }

    this.logger.info(
      { screenshotPath, errorPath, tracePath },
      'Failure artifacts saved',
    );
  }

  private printSummary(): void {
    const summary = this.manifest.summarize();
    this.logger.info({ summary }, 'Run summary');

    console.log('\n========== DOWNLOAD SUMMARY ==========');
    console.log(
      `Total: ${summary.total} | downloaded: ${summary.downloaded} | skipped: ${summary.skipped} | failed: ${summary.failed} | planned: ${summary.planned}`,
    );
    for (const [client, counts] of Object.entries(summary.byClient)) {
      console.log(
        `  ${client}: downloaded=${counts.downloaded} skipped=${counts.skipped} failed=${counts.failed} planned=${counts.planned}`,
      );
    }
    console.log('======================================\n');
  }
}

/** Fixed-width ASCII table for skipped_brds_*.txt */
function formatPlainTextTable(
  headers: string[],
  rows: string[][],
): string {
  const cols = headers.length;
  const widths = headers.map((h, i) =>
    Math.max(h.length, ...rows.map((r) => (r[i] ?? '').length)),
  );

  const pad = (cell: string, i: number) => (cell ?? '').padEnd(widths[i]!);
  const rule = `+-${widths.map((w) => '-'.repeat(w)).join('-+-')}-+`;
  const line = (cells: string[]) =>
    `| ${cells.map((c, i) => pad(c, i)).join(' | ')} |`;

  return [
    rule,
    line(headers),
    rule,
    ...rows.map((r) =>
      line(Array.from({ length: cols }, (_, i) => r[i] ?? '')),
    ),
    rule,
  ].join('\n');
}

function applyAllowlist(values: string[], allowlist: string[]): string[] {
  if (!allowlist.length) return values;
  const needles = allowlist.map((v) => v.toLowerCase().replace(/\s+/g, ' ').trim());
  return values.filter((value) => {
    const hay = value.toLowerCase().replace(/\s+/g, ' ').trim();
    return needles.some(
      (needle) =>
        hay === needle || hay.includes(needle) || needle.includes(hay),
    );
  });
}

function groupByClient(
  pairs: ClientProjectPair[],
): Record<string, ClientProjectPair[]> {
  const map: Record<string, ClientProjectPair[]> = {};
  for (const p of pairs) {
    (map[p.client] ??= []).push(p);
  }
  return map;
}

function findExistingBrdFile(dir: string, brdId: string): string | null {
  if (!fs.existsSync(dir)) return null;
  const prefix = sanitizeSegment(brdId, 64) + '_';
  try {
    const files = fs.readdirSync(dir);
    for (const f of files) {
      if (f.startsWith(prefix)) {
        const full = path.join(dir, f);
        if (fileExistsNonEmpty(full)) return full;
      }
    }
  } catch {
    return null;
  }
  return null;
}
