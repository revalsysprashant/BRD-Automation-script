import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { assertConfigForLogin, config } from '../config.js';
import { rootLogger } from '../logger.js';
import { isLoginUrl, LoginPage } from '../pages/LoginPage.js';
import {
  ensureListVisible,
  fullWindowContextOptions,
  maximizePage,
} from '../utils/browser.js';
import { ensureDir } from '../utils/fs.js';

/**
 * Opens a maximized browser for manual login, then opens the RDLC list
 * and auto-saves auth/state.json once the list page is ready.
 */
async function main(): Promise<void> {
  assertConfigForLogin();

  const logger = rootLogger.child({ script: 'login' });
  await ensureDir(path.dirname(config.authStatePath));

  const listUrl = `${config.baseUrl}${config.viewRdlcPath}`;

  console.log('\nOpening maximized browser for login...');
  console.log('1) Enter username/password in the browser and sign in.');
  console.log(`2) After login, the script opens: ${listUrl}`);
  console.log('3) Session is saved automatically when the list page loads.\n');

  const browser = await chromium.launch({
    headless: false,
    args: ['--start-maximized'],
  });
  const context = await browser.newContext(
    fullWindowContextOptions(config.baseUrl),
  );
  const page = await context.newPage();
  await maximizePage(page);

  try {
    const loginPage = new LoginPage(page, logger);
    await loginPage.goto();
    await maximizePage(page);
    await loginPage.waitForManualLogin({ timeoutMs: 5 * 60_000 });

    logger.info({ url: listUrl }, 'Opening RDLC list after login');
    console.log(`\nOpening RDLC list: ${listUrl}`);

    const response = await page.goto(listUrl, {
      waitUntil: 'domcontentloaded',
      timeout: 60_000,
    });
    await maximizePage(page);
    await page
      .waitForLoadState('networkidle', { timeout: 30_000 })
      .catch(() => undefined);
    await ensureListVisible(page);

    await page
      .locator('table.emoc-pending-table')
      .first()
      .waitFor({ state: 'visible', timeout: 30_000 });

    // Confirm filter bar is present (View RDLC list).
    await page
      .locator('#submit, button:has-text("Search")')
      .first()
      .waitFor({ state: 'visible', timeout: 15_000 })
      .catch(() => undefined);

    const finalUrl = page.url();
    const status = response?.status();
    logger.info({ finalUrl, status }, 'RDLC list navigation finished');

    if (isLoginUrl(finalUrl)) {
      throw new Error(
        'Opened RDLC list but were redirected to login. Session may be invalid — try again.',
      );
    }

    if (!/RDLC\/CreateRDLC\/list/i.test(finalUrl)) {
      throw new Error(
        `Expected RDLC list page, got: ${finalUrl}. Navigate to View RDLC and re-run login.`,
      );
    }

    console.log(`\nList page ready: ${finalUrl}`);
    console.log('Saving session automatically...');

    await context.storageState({ path: config.authStatePath });
    logger.info(
      { path: config.authStatePath, url: page.url() },
      'Saved storageState',
    );

    if (!fs.existsSync(config.authStatePath)) {
      throw new Error('storageState file was not written');
    }

    console.log(`\nAuth state saved to ${config.authStatePath}`);
    console.log(`Session captured from: ${page.url()}`);
    console.log('You can now run: npm run download\n');
  } finally {
    await context.close();
    await browser.close();
  }
}

main().catch((error) => {
  rootLogger.error(
    { err: error instanceof Error ? error.message : String(error) },
    'Login failed',
  );
  console.error(
    `\nERROR: ${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.exitCode = 1;
});
