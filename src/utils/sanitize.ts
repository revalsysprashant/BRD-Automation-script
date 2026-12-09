import path from 'node:path';

const WINDOWS_RESERVED = new Set(
  [
    'CON',
    'PRN',
    'AUX',
    'NUL',
    'COM1',
    'COM2',
    'COM3',
    'COM4',
    'COM5',
    'COM6',
    'COM7',
    'COM8',
    'COM9',
    'LPT1',
    'LPT2',
    'LPT3',
    'LPT4',
    'LPT5',
    'LPT6',
    'LPT7',
    'LPT8',
    'LPT9',
  ].map((s) => s.toUpperCase()),
);

const ILLEGAL_CHARS = /[<>:"/\\|?*\u0000-\u001f]/g;

/** Max length for a single path segment (Windows-safe). */
export const MAX_SEGMENT_LENGTH = 120;

/**
 * Sanitize a single filesystem path segment (folder or file name without dirs).
 */
export function sanitizeSegment(input: string, maxLength = MAX_SEGMENT_LENGTH): string {
  let name = (input ?? '').normalize('NFKC').trim();
  name = name.replace(ILLEGAL_CHARS, '_');
  // Collapse whitespace / underscores
  name = name.replace(/\s+/g, ' ').replace(/_+/g, '_').trim();
  // Windows: no trailing dots or spaces
  name = name.replace(/[.\s]+$/g, '');
  if (!name) name = 'unnamed';

  const baseForReserved = name.split('.')[0] ?? name;
  if (WINDOWS_RESERVED.has(baseForReserved.toUpperCase())) {
    name = `_${name}`;
  }

  if (name.length > maxLength) {
    name = name.slice(0, maxLength).replace(/[.\s]+$/g, '');
    if (!name) name = 'unnamed';
  }

  return name;
}

/**
 * Build `<BRD_ID>_<BRD_Name>` file base (no extension).
 */
export function buildBrdFileBase(brdId: string, brdName: string): string {
  const id = sanitizeSegment(brdId, 64);
  const name = sanitizeSegment(brdName, MAX_SEGMENT_LENGTH - id.length - 1);
  return `${id}_${name}`;
}

/**
 * Resolve a unique absolute path under outputDir/client/project.
 * If `absolutePath` exists and is non-empty, returns it with `exists: true`.
 * If a collision exists with different content intent, appends `_2`, `_3`, …
 * (caller decides skip vs write; this only picks a deterministic name).
 */
export function resolveDownloadPath(options: {
  outputDir: string;
  client: string;
  project: string;
  brdId: string;
  brdName: string;
  extension: string;
  existingPaths?: Set<string>;
}): { absolutePath: string; relativePath: string; fileName: string } {
  const clientSeg = sanitizeSegment(options.client);
  const projectSeg = sanitizeSegment(options.project);
  const ext = normalizeExtension(options.extension);
  const base = buildBrdFileBase(options.brdId, options.brdName);

  let fileName = `${base}${ext}`;
  let relativePath = path.join(clientSeg, projectSeg, fileName);
  let absolutePath = path.resolve(options.outputDir, relativePath);

  const taken = options.existingPaths;
  let counter = 2;
  while (taken?.has(path.normalize(absolutePath))) {
    fileName = `${base}_${counter}${ext}`;
    relativePath = path.join(clientSeg, projectSeg, fileName);
    absolutePath = path.resolve(options.outputDir, relativePath);
    counter += 1;
    if (counter > 10_000) {
      throw new Error(`Could not resolve unique filename for ${base}${ext}`);
    }
  }

  return { absolutePath, relativePath, fileName };
}

export function normalizeExtension(ext: string): string {
  const trimmed = (ext ?? '').trim();
  if (!trimmed) return '.bin';
  const withDot = trimmed.startsWith('.') ? trimmed : `.${trimmed}`;
  return sanitizeSegment(withDot, 20).toLowerCase().replace(/^_/, '.');
}

/**
 * Extract extension from a suggested filename (e.g. "doc.pdf" → ".pdf").
 */
export function extensionFromFilename(filename: string): string {
  const base = path.basename(filename || '');
  const idx = base.lastIndexOf('.');
  if (idx <= 0 || idx === base.length - 1) return '.bin';
  return normalizeExtension(base.slice(idx));
}
