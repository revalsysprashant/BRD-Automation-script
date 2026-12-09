import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { config } from '../config.js';
import type { Logger } from '../logger.js';

/**
 * Login page object. Prefer manual browser login so credentials stay in the UI.
 */
export class LoginPage {
  constructor(
    private readonly page: Page,
    private readonly logger: Logger,
  ) {}

  async goto(): Promise<void> {
    const url = `${config.baseUrl}${config.loginPath}`;
    this.logger.info({ url }, 'Navigating to login');
    await this.page.goto(url, { waitUntil: 'domcontentloaded' });
  }

  /**
   * Wait until the user completes login in the open browser
   * (URL leaves the login page).
   */
  async waitForManualLogin(options?: { timeoutMs?: number }): Promise<void> {
    const timeout = options?.timeoutMs ?? 5 * 60_000;
    this.logger.info({ timeout }, 'Waiting for manual login in browser');

    await this.page.waitForURL((url) => !isLoginUrl(url.toString()), {
      timeout,
    });

    // Give the app a moment to set cookies / finish post-login navigation.
    await this.page.waitForLoadState('domcontentloaded');
    await this.expectLoggedIn();
    this.logger.info({ url: this.page.url() }, 'Manual login detected');
  }

  async expectLoggedIn(): Promise<void> {
    await expect(this.page).not.toHaveURL(/login|signin|sign-in|auth/i, {
      timeout: 15_000,
    });
  }
}

export function isLoginUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return /login|signin|sign-in|auth/i.test(u.pathname);
  } catch {
    return /login|signin|sign-in|auth/i.test(url);
  }
}
