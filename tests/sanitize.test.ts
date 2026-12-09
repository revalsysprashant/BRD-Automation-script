import { describe, expect, it } from 'vitest';
import {
  buildBrdFileBase,
  extensionFromFilename,
  normalizeExtension,
  resolveDownloadPath,
  sanitizeSegment,
} from '../src/utils/sanitize.js';

describe('sanitizeSegment', () => {
  it('strips illegal characters', () => {
    expect(sanitizeSegment('Acme/Corp: "A"*B?')).toBe('Acme_Corp_ _A_B_');
  });

  it('trims trailing dots and spaces', () => {
    expect(sanitizeSegment('Report... ')).toBe('Report');
  });

  it('handles reserved Windows names', () => {
    expect(sanitizeSegment('CON')).toBe('_CON');
    expect(sanitizeSegment('nul.txt')).toBe('_nul.txt');
  });

  it('falls back for empty input', () => {
    expect(sanitizeSegment('   ')).toBe('unnamed');
    expect(sanitizeSegment('...')).toBe('unnamed');
  });

  it('respects max length', () => {
    const long = 'a'.repeat(200);
    expect(sanitizeSegment(long, 20).length).toBeLessThanOrEqual(20);
  });
});

describe('buildBrdFileBase / extensions', () => {
  it('builds id_name base', () => {
    expect(buildBrdFileBase('BRD-001', 'My Spec')).toBe('BRD-001_My Spec');
  });

  it('normalizes extensions', () => {
    expect(normalizeExtension('PDF')).toBe('.pdf');
    expect(normalizeExtension('.Docx')).toBe('.docx');
    expect(normalizeExtension('')).toBe('.bin');
  });

  it('extracts extension from suggested filename', () => {
    expect(extensionFromFilename('invoice.PDF')).toBe('.pdf');
    expect(extensionFromFilename('noext')).toBe('.bin');
  });
});

describe('resolveDownloadPath', () => {
  it('builds client/project nested path', () => {
    const dest = resolveDownloadPath({
      outputDir: 'downloads',
      client: 'Acme',
      project: 'Portal',
      brdId: '100',
      brdName: 'Kickoff',
      extension: '.pdf',
    });
    expect(dest.relativePath.replace(/\\/g, '/')).toBe(
      'Acme/Portal/100_Kickoff.pdf',
    );
    expect(dest.fileName).toBe('100_Kickoff.pdf');
  });

  it('dedupes filenames deterministically', () => {
    const first = resolveDownloadPath({
      outputDir: 'downloads',
      client: 'A',
      project: 'B',
      brdId: '1',
      brdName: 'X',
      extension: '.pdf',
    });
    const taken = new Set([first.absolutePath.replace(/\\/g, '/')]);
    // Normalize set entries the same way path.resolve would — use absolutePath as-is.
    const takenNative = new Set([first.absolutePath]);
    const second = resolveDownloadPath({
      outputDir: 'downloads',
      client: 'A',
      project: 'B',
      brdId: '1',
      brdName: 'X',
      extension: '.pdf',
      existingPaths: takenNative,
    });
    expect(second.fileName).toBe('1_X_2.pdf');
    expect(taken.has(first.absolutePath.replace(/\\/g, '/'))).toBe(true);
  });
});
