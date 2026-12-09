import type { Download, Locator, Page, Response } from '@playwright/test';
import { expect } from '@playwright/test';
import { CustomDropdown } from '../components/CustomDropdown.js';
import { config, type DownloadTrigger } from '../config.js';
import type { Logger } from '../logger.js';
import { isLoginUrl } from './LoginPage.js';

export interface BrdRow {
  brdId: string;
  brdName: string;
  client: string;
  project: string;
  status: string;
  row: Locator;
}

/**
 * View RDLC page: filters, custom dropdowns, results table, pagination.
 */
export class ViewRdlcPage {
  readonly clientDropdown: CustomDropdown;
  readonly projectDropdown: CustomDropdown;
  readonly userDropdown: CustomDropdown;
  readonly statusDropdown: CustomDropdown;

  constructor(
    private readonly page: Page,
    private readonly logger: Logger,
  ) {
    this.clientDropdown = new CustomDropdown(page, {
      trigger: this.filterTrigger('Client'),
      logger,
    });
    this.projectDropdown = new CustomDropdown(page, {
      trigger: this.filterTrigger('Project'),
      logger,
    });
    this.userDropdown = new CustomDropdown(page, {
      trigger: this.filterTrigger('User'),
      logger,
    });
    this.statusDropdown = new CustomDropdown(page, {
      trigger: this.filterTrigger('Status'),
      logger,
    });
  }

  /**
   * RevalERP uses Angular ng-select inside `.moc-details-select`
   * with a sibling label (Client / Project / User / Status).
   */
  private filterTrigger(label: string): Locator {
    return this.page
      .locator('div.moc-details-select')
      .filter({
        has: this.page.locator('label.search-card-labels', {
          hasText: new RegExp(`^\\s*${label}\\s*$`, 'i'),
        }),
      })
      .locator('ng-select')
      .first();
  }

  get searchInput(): Locator {
    return this.page.locator('#textSearchWord').first();
  }

  get fromDateInput(): Locator {
    return this.page.locator('#FromDate').first();
  }

  get toDateInput(): Locator {
    return this.page.locator('#ToDate').first();
  }

  get searchButton(): Locator {
    return this.page
      .locator('#submit')
      .or(this.page.getByRole('button', { name: /^search$/i }))
      .first();
  }

  get resultsTable(): Locator {
    return this.page.locator('table.emoc-pending-table').first();
  }

  /**
   * Each BRD is a card cell, NOT a normal table row:
   *   table > tr > td.pending-table-value-block  (one card per BRD)
   * Columns live inside .cell.one … .cell.seven
   */
  get resultRows(): Locator {
    return this.resultsTable.locator('td.pending-table-value-block');
  }

  get noRecordsLocator(): Locator {
    return this.page.getByText(
      /no\s+records?|no\s+data|no\s+results?|nothing\s+to\s+display|0\s+records/i,
    );
  }

  /** e.g. "1 - 10 of 34" */
  get paginationLabel(): Locator {
    return this.page.getByText(/\d+\s*-\s*\d+\s*of\s*\d+/i).first();
  }

  get nextPageButton(): Locator {
    return this.page
      .getByRole('button', { name: /^next$/i })
      .or(this.page.getByRole('link', { name: /^next$/i }))
      .or(
        this.page.locator(
          'button:has-text("Next"), [aria-label*="Next" i], .paginate_button.next:not(.disabled), .mat-mdc-paginator-navigation-next:not([disabled])',
        ),
      )
      .first();
  }

  async goto(): Promise<void> {
    const url = `${config.baseUrl}${config.viewRdlcPath}`;
    this.logger.info({ url }, 'Opening View RDLC');
    await this.page.goto(url, { waitUntil: 'domcontentloaded' });
    await this.page
      .waitForLoadState('networkidle', { timeout: 30_000 })
      .catch(() => undefined);
    await this.assertNotRedirectedToLogin();
    await expect(this.searchButton).toBeVisible({ timeout: 30_000 });
    await expect(this.resultsTable).toBeVisible({ timeout: 30_000 });
    await this.resultsTable.scrollIntoViewIfNeeded().catch(() => undefined);
  }

  async assertNotRedirectedToLogin(): Promise<void> {
    if (isLoginUrl(this.page.url())) {
      throw new Error(
        'Session expired or not authenticated: redirected to login. ' +
          'Re-run `npm run login` to refresh auth/state.json.',
      );
    }
  }

  async readAllClients(): Promise<string[]> {
    this.logger.info('Discovering Client options');
    return this.clientDropdown.readAllOptions();
  }

  async selectClient(client: string): Promise<void> {
    this.logger.info({ client }, 'Selecting Client');
    const projectRefresh = this.waitForProjectRefresh();
    await this.clientDropdown.selectByText(client);
    await projectRefresh;
  }

  /**
   * Wait for Project dropdown options to reload after Client change.
   * Uses network idle on likely project APIs and/or option list mutation.
   */
  private async waitForProjectRefresh(): Promise<void> {
    const responsePromise = this.page
      .waitForResponse(
        (res) =>
          res.ok() &&
          /project/i.test(res.url()) &&
          ['GET', 'POST'].includes(res.request().method()),
        { timeout: 20_000 },
      )
      .catch(() => null);

    await responsePromise;

    // Project ng-select should remain visible/interactable after Client change.
    await expect(this.filterTrigger('Project')).toBeVisible({
      timeout: 15_000,
    });
    // Placeholder often resets to "Select Project" while options reload.
    await this.page
      .locator('body')
      .evaluate(
        () =>
          new Promise<void>((r) => {
            requestAnimationFrame(() => requestAnimationFrame(() => r()));
          }),
      );
  }

  async readAllProjects(): Promise<string[]> {
    this.logger.info('Discovering Project options');
    return this.projectDropdown.readAllOptions();
  }

  async selectProject(project: string): Promise<void> {
    this.logger.info({ project }, 'Selecting Project');
    await this.projectDropdown.selectByText(project);
  }

  async selectStatus(status: string): Promise<void> {
    this.logger.info({ status }, 'Selecting Status');
    await this.statusDropdown.selectByText(status);
    // Let any auto-search from status change finish before we click Search.
    await this.page
      .waitForLoadState('networkidle', { timeout: 10_000 })
      .catch(() => undefined);
  }

  /**
   * Clear the User ng-select. ERP often defaults this to the logged-in
   * account (e.g. "Prashant Talele"), which would hide other users' BRDs.
   */
  async clearUserFilter(): Promise<void> {
    const userSelect = this.filterTrigger('User');
    const shown = (
      await userSelect.innerText().catch(() => '')
    ).replace(/\s+/g, ' ').trim();

    if (!shown || /^select\s*user$/i.test(shown) || shown === '×') {
      this.logger.info('User filter already empty');
      return;
    }

    this.logger.info({ previous: shown }, 'Clearing User filter (not filtering by logged-in account)');

    const clear = userSelect.locator('.ng-clear-wrapper, .ng-clear').first();
    if (await clear.isVisible().catch(() => false)) {
      await clear.click();
    } else {
      // Fallback: open and Escape / clear input
      await userSelect.locator('.ng-select-container').click().catch(() => undefined);
      await this.page.keyboard.press('Control+A').catch(() => undefined);
      await this.page.keyboard.press('Backspace').catch(() => undefined);
      await this.page.keyboard.press('Escape').catch(() => undefined);
    }

    await expect(userSelect)
      .toContainText(/select\s*user/i, { timeout: 5_000 })
      .catch(() => undefined);
  }

  async setDateRange(fromDate?: string, toDate?: string): Promise<void> {
    if (fromDate) {
      await this.fromDateInput.fill(fromDate);
    }
    if (toDate) {
      await this.toDateInput.fill(toDate);
    }
  }

  /**
   * Apply filters and wait for GetDatabySearch + table settle.
   */
  async searchAndWaitForResults(): Promise<'rows' | 'empty'> {
    await this.assertNotRedirectedToLogin();

    // Drain in-flight list calls from prior filter changes so we don't
    // resolve on a stale GetDatabySearch before the Search click.
    await this.page
      .waitForLoadState('networkidle', { timeout: 10_000 })
      .catch(() => undefined);

    await Promise.all([
      this.page.waitForResponse(
        (res) => isResultsResponse(res),
        { timeout: 45_000 },
      ),
      this.searchButton.click(),
    ]).catch(() => {
      this.logger.warn('GetDatabySearch wait missed — polling table instead');
    });

    await expect
      .poll(async () => this.readSearchOutcome(), {
        timeout: 30_000,
        intervals: [200, 500, 1000],
      })
      .not.toBe('pending');

    const outcome = await this.readSearchOutcome();
    if (outcome !== 'rows') {
      this.logger.info('Search returned no records');
      return 'empty';
    }

    const rowCount = await this.resultRows.count();
    this.logger.info({ rowCount }, 'Search returned table rows');
    return 'rows';
  }

  private async readSearchOutcome(): Promise<'rows' | 'empty' | 'pending'> {
    if (
      await this.noRecordsLocator
        .first()
        .isVisible()
        .catch(() => false)
    ) {
      return 'empty';
    }

    const total = await this.readPaginationTotal();
    if (total === 0) return 'empty';
    if (total !== null && total > 0) return 'rows';

    const count = await this.resultRows.count();
    if (count === 0) return 'pending';

    const firstText = (
      await this.resultRows
        .first()
        .locator('td')
        .first()
        .innerText()
        .catch(() => '')
    ).trim();
    if (/no\s+records?|no\s+data|no\s+results?/i.test(firstText)) {
      return 'empty';
    }
    return 'rows';
  }

  /** Parse "1 - 10 of 34" → 34. null if label not present. */
  private async readPaginationTotal(): Promise<number | null> {
    const text = (
      await this.paginationLabel.innerText().catch(() => '')
    ).trim();
    const match = text.match(/of\s+(\d+)/i);
    if (!match) return null;
    return Number.parseInt(match[1]!, 10);
  }

  async parseVisibleRows(): Promise<BrdRow[]> {
    const count = await this.resultRows.count();
    const rows: BrdRow[] = [];

    for (let i = 0; i < count; i++) {
      const card = this.resultRows.nth(i);
      const brdId = firstLine(
        await card.locator('.cell.one').innerText().catch(() => ''),
      );
      const brdName = firstLine(
        await card.locator('.cell.two').innerText().catch(() => ''),
      );
      const client = firstLine(
        await card.locator('.cell.three').innerText().catch(() => ''),
      );
      const project = firstLine(
        await card.locator('.cell.four').innerText().catch(() => ''),
      );
      const status = firstLine(
        await card.locator('.cell.five').innerText().catch(() => ''),
      );

      if (!brdId || /no\s+records?/i.test(brdId) || brdId === 'BRD ID') continue;

      rows.push({ brdId, brdName, client, project, status, row: card });
    }
    return rows;
  }

  /**
   * Iterate all pages; yields batches of rows for the current filter.
   */
  async *iterateAllRows(): AsyncGenerator<BrdRow[], void, undefined> {
    let pageIndex = 1;
    const seenKeys = new Set<string>();

    for (;;) {
      await this.assertNotRedirectedToLogin();
      const batch = await this.parseVisibleRows();
      const fresh = batch.filter((r) => {
        const key = `${r.brdId}|${r.brdName}`;
        if (seenKeys.has(key)) return false;
        seenKeys.add(key);
        return true;
      });

      this.logger.info(
        { pageIndex, rowCount: fresh.length },
        'Parsed results page',
      );
      if (fresh.length) yield fresh;

      const moved = await this.gotoNextPageIfAvailable();
      if (!moved) break;
      pageIndex += 1;

      // Guard against infinite loops on sticky "Next".
      if (pageIndex > 500) {
        this.logger.warn('Pagination safety stop at page 500');
        break;
      }
    }
  }

  private async gotoNextPageIfAvailable(): Promise<boolean> {
    const next = this.nextPageButton;
    if (!(await next.count())) return false;

    const disabled =
      (await next.getAttribute('aria-disabled')) === 'true' ||
      (await next.getAttribute('disabled')) !== null ||
      (await next.evaluate((el) => el.classList.contains('disabled')).catch(() => false));

    if (disabled) return false;
    if (!(await next.isVisible().catch(() => false))) return false;

    const responsePromise = this.page
      .waitForResponse((res) => isResultsResponse(res), { timeout: 30_000 })
      .catch(() => null);

    await next.click();
    await responsePromise;
    await expect(this.resultRows.first())
      .toBeVisible({ timeout: 15_000 })
      .catch(() => undefined);
    return true;
  }

  /**
   * Open BRD modify page → Generate PDF → download → return to list.
   *
   * Note: RDLC Status "Click Here" opens a workflow modal (brd-workflow-popup),
   * which does NOT have Generate PDF. The modify page is opened via BRD ID.
   */
  async triggerDownload(row: BrdRow, _trigger: DownloadTrigger): Promise<Download> {
    const listUrl = this.page.url();
    await this.dismissBlockingModals();

    const popupPromise = this.page
      .context()
      .waitForEvent('page', { timeout: 8_000 })
      .catch(() => null);

    await this.openModifyPage(row);

    const popup = await popupPromise;
    const detail = popup ?? this.page;

    try {
      await detail.waitForLoadState('domcontentloaded');
      // If Click Here left a workflow modal, dismiss and open via BRD ID instead.
      await this.dismissBlockingModalsOn(detail);
      if (!(await this.generatePdfButton(detail).isVisible().catch(() => false))) {
        if (!/modify/i.test(detail.url())) {
          await this.dismissBlockingModals();
          await this.openModifyPageViaBrdId(row);
        }
      }

      await expect(this.generatePdfButton(detail)).toBeVisible({
        timeout: 45_000,
      });
      await this.generatePdfButton(detail).scrollIntoViewIfNeeded();

      const downloadPromise = detail.waitForEvent('download', {
        timeout: 90_000,
      });
      await this.generatePdfButton(detail).click();
      return await downloadPromise;
    } finally {
      await this.returnToList(detail, popup, listUrl);
    }
  }

  private generatePdfButton(detail: Page): Locator {
    return detail
      .getByRole('button', { name: /generate\s*pdf/i })
      .or(
        detail.locator(
          'button:has-text("Generate PDF"), a:has-text("Generate PDF")',
        ),
      )
      .first();
  }

  private async openModifyPage(row: BrdRow): Promise<void> {
    await this.openModifyPageViaBrdId(row);
  }

  private async openModifyPageViaBrdId(row: BrdRow): Promise<void> {
    // Card root (td.pending-table-value-block) is clickable and opens modify.
    const idHit = row.row.locator('.cell.one').first();
    if (await idHit.count()) {
      await idHit.click();
    } else {
      await row.row.click();
    }

    await this.page
      .waitForURL(/CreateRDLC\/modify|\/modify/i, { timeout: 30_000 })
      .catch(() => undefined);
    await this.generatePdfButton(this.page)
      .waitFor({ state: 'visible', timeout: 30_000 })
      .catch(() => undefined);
  }

  async dismissBlockingModals(): Promise<void> {
    await this.dismissBlockingModalsOn(this.page);
  }

  private async dismissBlockingModalsOn(detail: Page): Promise<void> {
    const modal = detail.locator(
      'ngb-modal-window.show, ngb-modal-window.modal, .brd-workflow-popup.show, .modal.show',
    );
    if (!(await modal.count())) return;

    const close = modal
      .first()
      .locator(
        'button.btn-close, [aria-label="Close"], button:has-text("Close"), button:has-text("OK"), .close',
      )
      .first();

    if (await close.isVisible().catch(() => false)) {
      await close.click({ force: true }).catch(() => undefined);
    } else {
      await detail.keyboard.press('Escape').catch(() => undefined);
    }

    await modal
      .first()
      .waitFor({ state: 'hidden', timeout: 5_000 })
      .catch(() => undefined);

    // Force-remove leftover modal backdrop if still blocking.
    await detail
      .evaluate(() => {
        document
          .querySelectorAll('ngb-modal-window, .modal-backdrop')
          .forEach((el) => el.remove());
        document.body.classList.remove('modal-open');
        document.body.style.removeProperty('overflow');
        document.body.style.removeProperty('padding-right');
      })
      .catch(() => undefined);
  }

  private async returnToList(
    detail: Page,
    popup: Page | null,
    listUrl: string,
  ): Promise<void> {
    await this.dismissBlockingModalsOn(detail).catch(() => undefined);

    if (popup) {
      await popup.close().catch(() => undefined);
      await this.page.bringToFront().catch(() => undefined);
      await this.dismissBlockingModals();
      return;
    }

    const closeBtn = detail
      .getByRole('button', { name: /^close$/i })
      .or(detail.locator('button:has-text("Close"), a:has-text("Close")'))
      .first();

    if (await closeBtn.isVisible().catch(() => false)) {
      await closeBtn.click().catch(() => undefined);
      await detail
        .waitForURL(/CreateRDLC\/list|ViewRDLC|list/i, { timeout: 15_000 })
        .catch(() => undefined);
    }

    if (!/list/i.test(detail.url())) {
      await detail.goto(listUrl, { waitUntil: 'domcontentloaded' });
    }

    await this.dismissBlockingModals();
    await expect(this.resultsTable)
      .toBeVisible({ timeout: 30_000 })
      .catch(() => undefined);
  }
}

function firstLine(text: string): string {
  return (text ?? '')
    .replace(/\u00a0/g, ' ')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find(Boolean) ?? '';
}

function isResultsResponse(res: Response): boolean {
  if (!res.ok()) return false;
  const url = res.url();
  const method = res.request().method();
  if (!['GET', 'POST'].includes(method)) return false;
  // Live API: https://revalposapi.revalerp.com/api/GetDatabySearch
  return /GetDatabySearch|rdlc|brd|requirement|grid|search|list|view/i.test(
    url,
  );
}
