import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { ensureDir } from '../utils/fs.js';

export type ManifestResult = 'downloaded' | 'skipped' | 'failed' | 'planned';

export interface ManifestEntry {
  client: string;
  project: string;
  brdId: string;
  brdName: string;
  status: string;
  localPath: string;
  downloadedAt: string;
  result: ManifestResult;
  error: string;
}

export interface ManifestSummary {
  total: number;
  downloaded: number;
  skipped: number;
  failed: number;
  planned: number;
  byClient: Record<
    string,
    { downloaded: number; skipped: number; failed: number; planned: number }
  >;
}

function entryKey(e: Pick<ManifestEntry, 'client' | 'project' | 'brdId'>): string {
  return `${e.client}::${e.project}::${e.brdId}`.toLowerCase();
}

/**
 * Persistent download manifest (JSON + CSV) for resume / idempotency.
 */
export class Manifest {
  private readonly entries = new Map<string, ManifestEntry>();

  constructor(
    private readonly jsonPath: string,
    private readonly csvPath: string,
  ) {}

  async load(): Promise<void> {
    try {
      const raw = await fsp.readFile(this.jsonPath, 'utf8');
      const parsed = JSON.parse(raw) as ManifestEntry[];
      if (!Array.isArray(parsed)) return;
      for (const entry of parsed) {
        if (entry?.brdId && entry?.client && entry?.project) {
          this.entries.set(entryKey(entry), entry);
        }
      }
    } catch (error) {
      const err = error as NodeJS.ErrnoException;
      if (err.code !== 'ENOENT') throw error;
    }
  }

  get(client: string, project: string, brdId: string): ManifestEntry | undefined {
    return this.entries.get(entryKey({ client, project, brdId }));
  }

  /**
   * True only when the file is already present for THIS run's output folder.
   * A previous download under a different path must not skip the new folder.
   */
  shouldSkip(
    client: string,
    project: string,
    brdId: string,
    localPathExists: boolean,
    outputDir?: string,
  ): boolean {
    if (localPathExists) return true;
    const existing = this.get(client, project, brdId);
    if (!existing) return false;
    if (existing.result !== 'downloaded' && existing.result !== 'skipped') {
      return false;
    }
    if (!existing.localPath) return false;

    // Different output folder → re-download; do not honor old paths.
    if (outputDir) {
      const root = path.resolve(outputDir);
      const recorded = path.resolve(existing.localPath);
      const rootPrefix = root.toLowerCase() + path.sep;
      const recordedLower = recorded.toLowerCase();
      if (
        recordedLower !== root.toLowerCase() &&
        !recordedLower.startsWith(rootPrefix)
      ) {
        return false;
      }
    }

    if (!fs.existsSync(existing.localPath)) return false;
    try {
      return fs.statSync(existing.localPath).size > 0;
    } catch {
      return false;
    }
  }

  upsert(entry: ManifestEntry): void {
    this.entries.set(entryKey(entry), entry);
  }

  all(): ManifestEntry[] {
    return [...this.entries.values()].sort((a, b) => {
      const c = a.client.localeCompare(b.client);
      if (c !== 0) return c;
      const p = a.project.localeCompare(b.project);
      if (p !== 0) return p;
      return a.brdId.localeCompare(b.brdId);
    });
  }

  summarize(filter?: {
    clients?: string[];
  }): ManifestSummary {
    const byClient: ManifestSummary['byClient'] = {};
    const summary: ManifestSummary = {
      total: 0,
      downloaded: 0,
      skipped: 0,
      failed: 0,
      planned: 0,
      byClient,
    };

    const allow = filter?.clients?.length
      ? new Set(filter.clients.map((c) => c.toLowerCase()))
      : null;

    for (const e of this.all()) {
      if (allow && !allow.has(e.client.toLowerCase())) continue;
      summary.total += 1;
      summary[e.result] += 1;
      if (!byClient[e.client]) {
        byClient[e.client] = {
          downloaded: 0,
          skipped: 0,
          failed: 0,
          planned: 0,
        };
      }
      byClient[e.client][e.result] += 1;
    }
    return summary;
  }

  async save(): Promise<void> {
    const entries = this.all();
    await ensureDir(path.dirname(this.jsonPath));
    await ensureDir(path.dirname(this.csvPath));
    await fsp.writeFile(this.jsonPath, JSON.stringify(entries, null, 2), 'utf8');
    await fsp.writeFile(this.csvPath, toCsv(entries), 'utf8');
  }
}

const CSV_HEADERS: (keyof ManifestEntry)[] = [
  'client',
  'project',
  'brdId',
  'brdName',
  'status',
  'localPath',
  'downloadedAt',
  'result',
  'error',
];

export function toCsv(entries: ManifestEntry[]): string {
  const lines = [CSV_HEADERS.join(',')];
  for (const e of entries) {
    lines.push(CSV_HEADERS.map((h) => csvEscape(String(e[h] ?? ''))).join(','));
  }
  return `${lines.join('\n')}\n`;
}

export function csvEscape(value: string): string {
  if (/[",\n\r]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

/** Pure helper for unit tests — merge a new result into an in-memory map. */
export function mergeManifestEntry(
  map: Map<string, ManifestEntry>,
  entry: ManifestEntry,
): Map<string, ManifestEntry> {
  map.set(entryKey(entry), entry);
  return map;
}
