import fs from 'node:fs';
import { chromium, type Browser } from '@playwright/test';
import { config } from '../config.js';
import { childLogger } from '../logger.js';
import { ViewRdlcPage } from '../pages/ViewRdlcPage.js';
import { isLoginUrl } from '../pages/LoginPage.js';
import {
  fullWindowContextOptions,
  maximizePage,
} from '../utils/browser.js';
import { readAuthSessionStatus } from '../auth/sessionStatus.js';

export type DiscoveredClient = { id: string; name: string };

function toClient(name: string): DiscoveredClient {
  const id = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return { id: id || 'client', name };
}

async function withAuthedPage<T>(
  fn: (view: ViewRdlcPage) => Promise<T>,
): Promise<T> {
  const session = readAuthSessionStatus();
  if (!session.active) {
    throw new Error(
      'RevalERP session unactive. Use Re-login in the UI before finding clients.',
    );
  }
  if (!fs.existsSync(config.authStatePath)) {
    throw new Error('auth/state.json missing. Use Re-login first.');
  }

  const log = childLogger({ phase: 'ui-discovery' });
  let browser: Browser | null = null;

  try {
    // Always headed for discovery — headless often fails to populate ng-select.
    browser = await chromium.launch({
      headless: false,
      args: ['--start-maximized'],
    });
    const context = await browser.newContext(
      fullWindowContextOptions(config.baseUrl, {
        storageState: config.authStatePath,
      }),
    );
    const page = await context.newPage();
    await maximizePage(page);

    const view = new ViewRdlcPage(page, log);
    await view.goto();
    await view.assertNotRedirectedToLogin();

    if (isLoginUrl(page.url())) {
      throw new Error(
        'Session expired — redirected to login. Use Re-login, then try again.',
      );
    }

    return await fn(view);
  } finally {
    await browser?.close().catch(() => undefined);
  }
}

/** Read all Client dropdown options from View RDLC. */
export async function discoverClients(): Promise<DiscoveredClient[]> {
  return withAuthedPage(async (view) => {
    const names = await view.readAllClients();
    if (!names.length) {
      throw new Error(
        'Client dropdown opened but returned 0 names. Try Find clients again.',
      );
    }
    return names.map(toClient).sort((a, b) => a.name.localeCompare(b.name));
  });
}

/** Read Project options for one client (select client first). */
export async function discoverProjectsForClient(
  client: string,
): Promise<string[]> {
  return withAuthedPage(async (view) => {
    await view.selectClient(client);
    const projects = await view.readAllProjects();
    return [...projects].sort((a, b) => a.localeCompare(b));
  });
}

/** Projects for multiple clients: { [clientName]: string[] }. */
export async function discoverProjectsForClients(
  clients: string[],
): Promise<Record<string, string[]>> {
  const unique = [...new Set(clients.map((c) => c.trim()).filter(Boolean))];
  if (!unique.length) return {};

  return withAuthedPage(async (view) => {
    const map: Record<string, string[]> = {};
    for (const client of unique) {
      await view.selectClient(client);
      const projects = await view.readAllProjects();
      map[client] = [...projects].sort((a, b) => a.localeCompare(b));
    }
    return map;
  });
}
