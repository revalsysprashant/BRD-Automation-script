import type { Locator, Page } from '@playwright/test';
import { expect } from '@playwright/test';
import type { Logger } from '../logger.js';

export interface CustomDropdownOptions {
  /** Root ng-select / combobox control. */
  trigger: Locator;
  logger?: Logger;
}

/**
 * Angular ng-select helper (RevalERP Client / Project / User / Status).
 */
export class CustomDropdown {
  private readonly page: Page;
  private readonly trigger: Locator;
  private readonly logger?: Logger;

  constructor(page: Page, opts: CustomDropdownOptions) {
    this.page = page;
    this.trigger = opts.trigger;
    this.logger = opts.logger;
  }

  private get panel(): Locator {
    return this.page.locator('.ng-dropdown-panel').last();
  }

  private get optionLocator(): Locator {
    // Do not exclude .ng-option-filtered — with an empty search ng-select
    // still marks rows that way on some builds, which hid every client.
    return this.panel.locator('.ng-option:not(.ng-option-disabled)');
  }

  private get searchInput(): Locator {
    return this.trigger.locator('.ng-input input, input[type="text"]').first();
  }

  private get scrollHost(): Locator {
    return this.panel
      .locator(
        '.ng-dropdown-panel-items.scroll-host, .ng-dropdown-panel-items, .scroll-host',
      )
      .first();
  }

  async open(): Promise<void> {
    await this.trigger.scrollIntoViewIfNeeded();
    const container = this.trigger.locator('.ng-select-container').first();
    if (await container.count()) {
      await container.click();
    } else {
      await this.trigger.click();
    }
    await expect(this.panel).toBeVisible({ timeout: 10_000 });
  }

  async close(): Promise<void> {
    await this.page.keyboard.press('Escape').catch(() => undefined);
    await this.panel
      .waitFor({ state: 'hidden', timeout: 2_000 })
      .catch(() => undefined);
  }

  /**
   * Harvest option labels via allTextContents + panel scroll (fast, no page.evaluate fn).
   */
  async readAllOptions(): Promise<string[]> {
    await this.open();
    await this.clearSearchFast();

    // Wait until real options appear (empty panel used to exit after 2 empty passes).
    const deadline = Date.now() + 15_000;
    while (Date.now() < deadline) {
      const texts = await this.optionLocator.allTextContents();
      const labels = texts
        .map(normalizeLabel)
        .filter((label) => label && !isPlaceholder(label));
      if (labels.length > 0) break;
      await this.page.waitForTimeout(250);
    }

    const seen = new Set<string>();
    let stable = 0;
    let lastSize = 0;

    for (let i = 0; i < 80; i++) {
      const texts = await this.optionLocator.allTextContents();
      for (const raw of texts) {
        const label = normalizeLabel(raw);
        if (label && !isPlaceholder(label)) seen.add(label);
      }

      if (seen.size > 0 && seen.size === lastSize) {
        stable += 1;
        if (stable >= 3) break;
      } else {
        stable = 0;
        lastSize = seen.size;
      }

      await this.scrollPanelDown();
      await this.page.waitForTimeout(80);
    }

    this.logger?.info(
      { count: seen.size },
      'CustomDropdown.readAllOptions complete',
    );
    await this.close();

    if (seen.size === 0) {
      throw new Error(
        'No dropdown options found. Open View RDLC manually to confirm the Client list loads, then try Find clients again.',
      );
    }

    return [...seen];
  }

  async selectByText(text: string): Promise<void> {
    const target = normalizeLabel(text);
    if (!target) throw new Error('Cannot select empty dropdown option');

    await this.open();

    const token = buildSearchTokens(target)[0] ?? target;
    const input = this.searchInput;
    if (await input.count()) {
      await input.fill(token);
      await this.optionLocator
        .first()
        .waitFor({ state: 'visible', timeout: 3_000 })
        .catch(() => undefined);
    }

    let clicked = await this.clickMatchingVisible(target);
    if (!clicked) {
      await this.clearSearchFast();
      for (let i = 0; i < 40 && !clicked; i++) {
        clicked = await this.clickMatchingVisible(target);
        if (clicked) break;
        await this.scrollPanelDown();
      }
    }

    if (!clicked) {
      await this.close();
      throw new Error(
        `Option not found in ng-select: "${target}". It may have been filtered out or renamed.`,
      );
    }

    await this.panel
      .waitFor({ state: 'hidden', timeout: 3_000 })
      .catch(() => undefined);
  }

  private async clickMatchingVisible(target: string): Promise<boolean> {
    const count = await this.optionLocator.count();
    for (let i = 0; i < count; i++) {
      const opt = this.optionLocator.nth(i);
      const label = normalizeLabel(await opt.innerText().catch(() => ''));
      if (!label || isPlaceholder(label)) continue;
      if (labelsMatch(label, target)) {
        await opt.click();
        return true;
      }
    }
    return false;
  }

  private async scrollPanelDown(): Promise<void> {
    const host = this.scrollHost;
    if (await host.count()) {
      await host.evaluate(
        // Keep this callback tiny/expression-like to avoid tsx __name injection issues.
        (el) => {
          const node = el as HTMLElement;
          node.scrollTop = Math.min(
            node.scrollTop + Math.max(node.clientHeight, 200),
            node.scrollHeight,
          );
        },
      );
    } else {
      await this.page.mouse.wheel(0, 500);
    }
  }

  private async clearSearchFast(): Promise<void> {
    const input = this.searchInput;
    if (!(await input.count())) return;
    await input.fill('');
  }
}

export function normalizeLabel(text: string): string {
  return (text ?? '')
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isPlaceholder(label: string): boolean {
  const lower = label.toLowerCase();
  return (
    lower === 'select' ||
    lower.startsWith('select ') ||
    lower === '--select--' ||
    lower === 'all' ||
    lower === 'please select' ||
    lower.includes('no items found')
  );
}

export function labelsMatch(a: string, b: string): boolean {
  const left = normalizeLabel(a).toLowerCase();
  const right = normalizeLabel(b).toLowerCase();
  if (!left || !right) return false;
  return left === right || left.includes(right) || right.includes(left);
}

function buildSearchTokens(target: string): string[] {
  const words = target.split(' ').filter(Boolean);
  const tokens: string[] = [];
  if (words[0]) tokens.push(words[0]);
  if (words.length >= 2) tokens.push(`${words[0]} ${words[1]}`);
  tokens.push(target);
  return [...new Set(tokens.map(normalizeLabel).filter(Boolean))];
}
