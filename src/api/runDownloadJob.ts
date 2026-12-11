import { config, setOutputDir } from '../config.js';
import { rootLogger } from '../logger.js';
import {
  DownloadService,
  type ClientProjectPair,
} from '../services/DownloadService.js';

export type UiDownloadOptions = {
  clients: string[];
  /** Keys as `client::project` or plain project names. */
  projects: string[];
  dryRun: boolean;
  outputDir: string;
  /** RevalERP Status filter; defaults to Approved. */
  status?: string;
};

export type UiDownloadEvent = {
  t: number;
  level?: 'INFO' | 'OK' | 'WARN' | 'ERROR';
  message?: string;
  brdId?: string;
  status?: 'downloading' | 'downloaded' | 'skipped' | 'failed' | 'planned';
  error?: string;
};

/**
 * Prefer `client::project` keys from the UI. Fall back to a cartesian product
 * of selected clients × bare project names when keys omit the client.
 */
export function buildPairsFromUi(opts: UiDownloadOptions): ClientProjectPair[] {
  const pairs: ClientProjectPair[] = [];
  const seen = new Set<string>();

  for (const key of opts.projects) {
    const trimmed = key.trim();
    if (!trimmed) continue;
    const idx = trimmed.indexOf('::');
    if (idx >= 0) {
      const client = trimmed.slice(0, idx).trim();
      const project = trimmed.slice(idx + 2).trim();
      if (!client || !project) continue;
      const id = `${client}::${project}`;
      if (seen.has(id)) continue;
      seen.add(id);
      pairs.push({ client, project });
      continue;
    }

    for (const client of opts.clients) {
      const id = `${client}::${trimmed}`;
      if (seen.has(id)) continue;
      seen.add(id);
      pairs.push({ client, project: trimmed });
    }
  }

  return pairs;
}

/**
 * Apply UI selections to shared config and run the existing DownloadService.
 * Uses the selected pairs directly (no Client/Project rediscovery) and runs headed
 * so ng-select behaves like Find clients / Find projects.
 */
export async function runDownloadJob(
  opts: UiDownloadOptions,
  onEvent: (event: UiDownloadEvent) => void,
): Promise<void> {
  const log = rootLogger.child({ script: 'ui-download' });
  const pairs = buildPairsFromUi(opts);

  if (!opts.clients.length) {
    throw new Error('Select at least one client');
  }
  if (!pairs.length) {
    throw new Error('Select at least one project');
  }
  if (!opts.outputDir.trim()) {
    throw new Error('Choose a save folder');
  }

  setOutputDir(opts.outputDir.trim());
  (config as { clientAllowlist: string[] }).clientAllowlist = [
    ...new Set(pairs.map((p) => p.client)),
  ];
  (config as { projectAllowlist: string[] }).projectAllowlist = [
    ...new Set(pairs.map((p) => p.project)),
  ];
  const status = (opts.status ?? '').trim() || 'Approved';
  (config as { statusFilter: string }).statusFilter = status;
  // UI download must be headed — headless often hangs on ng-select.
  (config as { headless: boolean }).headless = false;

  onEvent({
    t: Date.now(),
    level: 'INFO',
    message: opts.dryRun
      ? `Dry run: ${pairs.length} pair(s), status=${status} → ${config.outputDir}`
      : `Download starting: ${pairs.length} pair(s), status=${status} → ${config.outputDir}`,
  });

  for (const pair of pairs) {
    onEvent({
      t: Date.now(),
      level: 'INFO',
      message: `Queued ${pair.client} / ${pair.project}`,
    });
  }

  log.info(
    {
      pairs,
      dryRun: opts.dryRun,
      outputDir: config.outputDir,
      headless: config.headless,
    },
    'UI download job configured',
  );

  const service = new DownloadService(log);
  await service.run({
    dryRun: opts.dryRun,
    pairs,
    onProgress: (event) => {
      onEvent({
        t: Date.now(),
        level: event.level,
        message: event.message,
        brdId: event.brdId,
        status: event.status,
        error: event.error,
      });
      if (event.brdId && event.status) {
        onEvent({
          t: Date.now(),
          brdId: event.brdId,
          status: event.status,
          error: event.error,
        });
      }
    },
  });

  onEvent({
    t: Date.now(),
    level: 'OK',
    message: opts.dryRun ? 'Dry run finished' : 'Download finished',
  });
}
