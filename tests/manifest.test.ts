import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  Manifest,
  csvEscape,
  mergeManifestEntry,
  toCsv,
  type ManifestEntry,
} from '../src/services/Manifest.js';

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function tempManifest(): Manifest {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'manifest-'));
  tempDirs.push(dir);
  return new Manifest(
    path.join(dir, 'manifest.json'),
    path.join(dir, 'manifest.csv'),
  );
}

function sample(
  overrides: Partial<ManifestEntry> = {},
): ManifestEntry {
  return {
    client: 'Acme',
    project: 'Portal',
    brdId: 'BRD-1',
    brdName: 'Spec',
    status: 'Approved',
    localPath: '',
    downloadedAt: '2026-01-01T00:00:00.000Z',
    result: 'downloaded',
    error: '',
    ...overrides,
  };
}

describe('csv helpers', () => {
  it('escapes commas and quotes', () => {
    expect(csvEscape('a,b')).toBe('"a,b"');
    expect(csvEscape('say "hi"')).toBe('"say ""hi"""');
  });

  it('serializes rows', () => {
    const csv = toCsv([sample({ brdName: 'A,B' })]);
    expect(csv.split('\n')[0]).toContain('client,project,brdId');
    expect(csv).toContain('"A,B"');
  });
});

describe('mergeManifestEntry', () => {
  it('upserts by client/project/brdId', () => {
    const map = new Map<string, ManifestEntry>();
    mergeManifestEntry(map, sample({ result: 'failed', error: 'x' }));
    mergeManifestEntry(map, sample({ result: 'downloaded', error: '' }));
    expect(map.size).toBe(1);
    expect([...map.values()][0]?.result).toBe('downloaded');
  });
});

describe('Manifest', () => {
  it('persists and reloads entries', async () => {
    const m = tempManifest();
    m.upsert(sample());
    await m.save();

    const jsonPath = path.join(tempDirs[0]!, 'manifest.json');
    const csvPath = path.join(tempDirs[0]!, 'manifest.csv');
    const reloaded = new Manifest(jsonPath, csvPath);
    await reloaded.load();
    expect(reloaded.get('Acme', 'Portal', 'BRD-1')?.brdName).toBe('Spec');
    expect(fs.existsSync(csvPath)).toBe(true);
  });

  it('shouldSkip when local file is non-empty', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'manifest-skip-'));
    tempDirs.push(dir);
    const file = path.join(dir, 'file.pdf');
    fs.writeFileSync(file, 'data');

    const m = new Manifest(
      path.join(dir, 'manifest.json'),
      path.join(dir, 'manifest.csv'),
    );
    expect(m.shouldSkip('Acme', 'Portal', 'BRD-1', true, dir)).toBe(true);
    expect(m.shouldSkip('Acme', 'Portal', 'BRD-1', false, dir)).toBe(false);

    m.upsert(sample({ localPath: file, result: 'downloaded' }));
    expect(m.shouldSkip('Acme', 'Portal', 'BRD-1', false, dir)).toBe(true);
  });

  it('does not skip when recorded file is under a different output folder', () => {
    const oldDir = fs.mkdtempSync(path.join(os.tmpdir(), 'manifest-old-'));
    const newDir = fs.mkdtempSync(path.join(os.tmpdir(), 'manifest-new-'));
    tempDirs.push(oldDir, newDir);
    const oldFile = path.join(oldDir, 'Acme', 'Portal', 'BRD-1_Spec.pdf');
    fs.mkdirSync(path.dirname(oldFile), { recursive: true });
    fs.writeFileSync(oldFile, 'data');

    const m = new Manifest(
      path.join(newDir, 'manifest.json'),
      path.join(newDir, 'manifest.csv'),
    );
    m.upsert(sample({ localPath: oldFile, result: 'downloaded' }));

    expect(m.shouldSkip('Acme', 'Portal', 'BRD-1', false, newDir)).toBe(false);
    expect(m.shouldSkip('Acme', 'Portal', 'BRD-1', false, oldDir)).toBe(true);
  });

  it('summarizes by client and result', () => {
    const m = tempManifest();
    m.upsert(sample({ result: 'downloaded' }));
    m.upsert(
      sample({
        brdId: 'BRD-2',
        result: 'skipped',
      }),
    );
    m.upsert(
      sample({
        client: 'Beta',
        brdId: 'BRD-3',
        result: 'failed',
        error: 'boom',
      }),
    );
    const summary = m.summarize();
    expect(summary.total).toBe(3);
    expect(summary.downloaded).toBe(1);
    expect(summary.skipped).toBe(1);
    expect(summary.failed).toBe(1);
    expect(summary.byClient.Acme?.downloaded).toBe(1);
    expect(summary.byClient.Beta?.failed).toBe(1);
  });
});
