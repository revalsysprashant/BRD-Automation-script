import type { Locator, Page } from '@playwright/test';
import { expect } from '@playwright/test';
import type { Logger } from '../logger.js';

export interface CustomDropdownOptions {
  /** Root ng-select / combobox control. */
  trigger: Locator;
  /** Max scroll iterations when harvesting virtualized lists. */
  maxScrollIterations?: number;
  /** Stable rounds with no new options before stopping. */
  stableRounds?: number;
  logger?: Logger;
}

/**
 * Angular ng-select helper (RevalERP Client / Project / User / Status).
 */
export class CustomDropdown {
  private readonly page: Page;
  private readonly trigger: Locator;
  private readonly maxScrollIterations: number;
  private readonly stableRounds: number;
  private readonly logger?: Logger;

  constructor(page: Page, opts: CustomDropdownOptions) {
    this.page = page;
    this.trigger = opts.trigger;
    this.maxScrollIterations = opts.maxScrollIterations ?? 120;
    this.stableRounds = opts.stableRounds ?? 3;
    this.logger = opts.logger;
  }

  private get panel(): Locator {
    return this.page.locator('.ng-dropdown-panel').last();
  }

  private get options(): Locator {
    return this.panel.locator(
      '.ng-option:not(.ng-option-disabled):not(.ng-option-filtered)',
    );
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
    await expect(this.panel).toBeVisible({ timeout: 15_000 });
  }

  async close(): Promise<void> {
    await this.page.keyboard.press('Escape').catch(() => undefined);
    await this.panel
      .waitFor({ state: 'hidden', timeout: 3_000 })
      .catch(() => undefined);
  }

  /**
   * Scroll the open ng-select panel until option texts stabilize.
   */
  async readAllOptions(): Promise<string[]> {
    await this.open();
    await this.clearSearch();

    const seen = new Set<string>();
    let stable = 0;
    let lastSize = 0;

    for (let i = 0; i < this.maxScrollIterations; i++) {
      const labels = await this.visibleOptionLabels();
      for (const label of labels) {
        if (label && !isPlaceholder(label)) seen.add(label);
      }

      if (seen.size === lastSize) {
        stable += 1;
        if (stable >= this.stableRounds) break;
      } else {
        stable = 0;
        lastSize = seen.size;
      }

      await this.scrollPanel();
    }

    this.logger?.debug(
      { count: seen.size },
      'CustomDropdown.readAllOptions complete',
    );
    await this.close();
    return [...seen];
  }

  async selectByText(text: string): Promise<void> {
    const target = normalizeLabel(text);
    if (!target) throw new Error('Cannot select empty dropdown option');

    await this.open();

    // 1) Prefer short search token — full strings often yield "No items found".
    const tokens = buildSearchTokens(target);
    for (const token of tokens) {
      const clicked = await this.tryFilterAndClick(target, token);
      if (clicked) {
        await this.afterSelect(target);
        return;
      }
    }

    // 2) Clear filter and scroll the virtualized list to find an exact/loose match.
    await this.clearSearch();
    const clicked = await this.scrollAndClick(target);
    if (clicked) {
      await this.afterSelect(target);
      return;
    }

    await this.close();
    throw new Error(
      `Option not found in ng-select: "${target}". It may have been filtered out or renamed.`,
    );
  }

  private async afterSelect(target: string): Promise<void> {
    await this.panel
      .waitFor({ state: 'hidden', timeout: 5_000 })
      .catch(() => undefined);

    const shown = normalizeLabel(await this.trigger.innerText().catch(() => ''));
    if (!labelsMatch(shown, target)) {
      this.logger?.warn(
        { expected: target, shown },
        'ng-select value text did not match after click (continuing)',
      );
    }
  }

  private async tryFilterAndClick(
    target: string,
    token: string,
  ): Promise<boolean> {
    await this.clearSearch();
    const input = this.searchInput;
    if (!(await input.count())) return false;

    await input.fill(token);
    await this.page
      .locator('.ng-dropdown-panel .ng-option')
      .first()
      .waitFor({ state: 'visible', timeout: 5_000 })
      .catch(() => undefined);

    // If ng-select says no items, this token failed.
    const noItems = this.panel.getByText(/no items found/i);
    if (await noItems.isVisible().catch(() => false)) {
      return false;
    }

    return this.clickMatchingVisibleOption(target);
  }

  private async scrollAndClick(target: string): Promise<boolean> {
    for (let i = 0; i < this.maxScrollIterations; i++) {
      if (await this.clickMatchingVisibleOption(target)) return true;
      const before = await this.scrollTop();
      await this.scrollPanel();
      const after = await this.scrollTop();
      // Reached end of virtual list with no match.
      if (before !== null && after !== null && after <= before) {
        // still allow a few more rounds for lazy render
        if (i > 3) {
          const labels = await this.visibleOptionLabels();
          if (!labels.some((l) => labelsMatch(l, target))) {
            // keep going a bit; break only when size stable at end
          }
        }
      }
    }
    return this.clickMatchingVisibleOption(target);
  }

  private async clickMatchingVisibleOption(target: string): Promise<boolean> {
    const count = await this.options.count();
    for (let i = 0; i < count; i++) {
      const opt = this.options.nth(i);
      const label = normalizeLabel(await opt.innerText().catch(() => ''));
      if (!label || isPlaceholder(label)) continue;
      if (labelsMatch(label, target)) {
        await opt.click();
        return true;
      }
    }
    return false;
  }

  private async clearSearch(): Promise<void> {
    const input = this.searchInput;
    if (!(await input.count())) return;
    await input.fill('');
    await this.page
      .locator('.ng-dropdown-panel .ng-option')
      .first()
      .waitFor({ state: 'visible', timeout: 3_000 })
      .catch(() => undefined);
  }

  private async visibleOptionLabels(): Promise<string[]> {
    const count = await this.options.count();
    const labels: string[] = [];
    for (let i = 0; i < count; i++) {
      const text = normalizeLabel(
        await this.options.nth(i).innerText().catch(() => ''),
      );
      if (text) labels.push(text);
    }
    return labels;
  }

  private async scrollPanel(): Promise<void> {
    const host = this.scrollHost;
    if (await host.count()) {
      await host.evaluate((el) => {
        const node = el as HTMLElement;
        node.scrollTop = Math.min(
          node.scrollTop + Math.max(node.clientHeight, 120),
          node.scrollHeight,
        );
      });
    } else {
      await this.page.mouse.wheel(0, 400);
    }
    await this.page.locator('body').evaluate(
      () =>
        new Promise<void>((r) => {
          requestAnimationFrame(() => requestAnimationFrame(() => r()));
        }),
    );
  }

  private async scrollTop(): Promise<number | null> {
    const host = this.scrollHost;
    if (!(await host.count())) return null;
    return host.evaluate((el) => (el as HTMLElement).scrollTop);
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

/** Short → longer tokens; avoid typing the entire long label first. */
function buildSearchTokens(target: string): string[] {
  const words = target.split(' ').filter(Boolean);
  const tokens: string[] = [];
  if (words[0]) tokens.push(words[0]);
  if (words.length >= 2) tokens.push(`${words[0]} ${words[1]}`);
  if (target.length > 12) tokens.push(target.slice(0, 12));
  // Full text last — some lists need it, many break on it.
  tokens.push(target);
  return [...new Set(tokens.map(normalizeLabel).filter(Boolean))];
}
