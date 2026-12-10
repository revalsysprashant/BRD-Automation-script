import fs from 'node:fs';
import { config } from '../config.js';

export type AuthSessionStatus = {
  active: boolean;
  authStatePath: string;
  updatedAt: string | null;
};

type StorageStateFile = {
  cookies?: unknown[];
  origins?: Array<{
    origin?: string;
    localStorage?: Array<{ name?: string; value?: string }>;
  }>;
};

/**
 * RevalERP often stores auth in localStorage (not cookies).
 * Treat the session as active when either cookies or login localStorage exist.
 */
export function isStorageStateActive(parsed: StorageStateFile): boolean {
  if (Array.isArray(parsed.cookies) && parsed.cookies.length > 0) {
    return true;
  }

  for (const origin of parsed.origins ?? []) {
    const items = origin.localStorage ?? [];
    if (
      items.some(
        (item) =>
          item.name === 'userEmail' &&
          typeof item.value === 'string' &&
          item.value.trim().length > 0,
      )
    ) {
      return true;
    }
    // Any non-empty ERP origin storage is enough to reuse Playwright state.
    if (items.length > 0) return true;
  }

  return false;
}

/**
 * True when a usable Playwright storageState file exists.
 */
export function readAuthSessionStatus(): AuthSessionStatus {
  const authStatePath = config.authStatePath;
  try {
    if (!fs.existsSync(authStatePath)) {
      return { active: false, authStatePath, updatedAt: null };
    }
    const raw = fs.readFileSync(authStatePath, 'utf8');
    const parsed = JSON.parse(raw) as StorageStateFile;
    const updatedAt = fs.statSync(authStatePath).mtime.toISOString();
    return {
      active: isStorageStateActive(parsed),
      authStatePath,
      updatedAt,
    };
  } catch {
    return { active: false, authStatePath, updatedAt: null };
  }
}
