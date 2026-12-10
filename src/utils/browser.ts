import type { BrowserContext, Page } from '@playwright/test';

/**
 * Launch context options so the ERP layout can use the full window
 * (fixed small viewports clip the BRD table and look "unscrollable").
 */
export function fullWindowContextOptions(
  baseURL: string,
  extras: Record<string, unknown> = {},
) {
  return {
    baseURL,
    viewport: null as unknown as undefined,
    ...extras,
  };
}

/**
 * Maximize the OS window for a page (Chromium CDP).
 */
export async function maximizePage(page: Page): Promise<void> {
  try {
    const session = await page.context().newCDPSession(page);
    const { windowId } = await session.send('Browser.getWindowForTarget');
    await session.send('Browser.setWindowBounds', {
      windowId,
      bounds: { windowState: 'maximized' },
    });
  } catch {
    // Headless / unsupported — ignore
  }
}

/**
 * Ensure document can scroll and bring the results table into view.
 */
export async function ensureListVisible(page: Page): Promise<void> {
  await page.evaluate(`(() => {
    const html = document.documentElement;
    const body = document.body;
    html.style.setProperty('overflow', 'auto', 'important');
    body.style.setProperty('overflow', 'auto', 'important');
    html.style.setProperty('height', 'auto', 'important');
    body.style.setProperty('height', 'auto', 'important');
  })()`);

  const table = page.locator('table.emoc-pending-table, table').first();
  if (await table.count()) {
    await table.scrollIntoViewIfNeeded().catch(() => undefined);
  }
}

export async function prepareAuthedPage(
  context: BrowserContext,
): Promise<Page> {
  const page = await context.newPage();
  await maximizePage(page);
  return page;
}
