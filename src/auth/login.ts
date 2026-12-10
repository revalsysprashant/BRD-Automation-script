import { rootLogger } from '../logger.js';
import { runInteractiveLogin } from './runInteractiveLogin.js';

/**
 * CLI entry: `npm run login`
 * Opens a maximized browser for manual login, then opens the RDLC list
 * and auto-saves auth/state.json once the list page is ready.
 */
async function main(): Promise<void> {
  await runInteractiveLogin();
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
