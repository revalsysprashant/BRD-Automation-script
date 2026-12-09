import readline from 'node:readline';
import { stdin as input, stdout as output } from 'node:process';

/**
 * Prompt for a line of text on stdin (visible).
 */
export async function promptText(question: string): Promise<string> {
  const rl = readline.createInterface({ input, output });
  try {
    const answer = await new Promise<string>((resolve) => {
      rl.question(question, (value) => resolve(value));
    });
    return answer.trim();
  } finally {
    rl.close();
  }
}

/**
 * Prompt for a password; characters are not echoed.
 */
export async function promptPassword(question: string): Promise<string> {
  if (!input.isTTY || !output.isTTY) {
    // Non-interactive fallback (CI/piped): still read a line, but warn.
    output.write(`${question}(stdin, not hidden)\n`);
    return promptText('');
  }

  output.write(question);

  return new Promise<string>((resolve, reject) => {
    const chars: string[] = [];
    const wasRaw = input.isRaw;
    input.setRawMode(true);
    input.resume();
    input.setEncoding('utf8');

    const cleanup = () => {
      input.off('data', onData);
      input.setRawMode(wasRaw ?? false);
      input.pause();
    };

    const onData = (chunk: string | Buffer) => {
      const data = typeof chunk === 'string' ? chunk : chunk.toString('utf8');

      for (const ch of data) {
        if (ch === '\n' || ch === '\r' || ch === '\u0004') {
          cleanup();
          output.write('\n');
          resolve(chars.join('').trim());
          return;
        }
        // Ctrl+C
        if (ch === '\u0003') {
          cleanup();
          output.write('\n');
          reject(new Error('Login cancelled'));
          return;
        }
        // Backspace / DEL
        if (ch === '\u0008' || ch === '\u007f') {
          if (chars.length) {
            chars.pop();
            output.write('\b \b');
          }
          continue;
        }
        // Ignore other control chars
        if (ch < ' ') continue;

        chars.push(ch);
        output.write('*');
      }
    };

    input.on('data', onData);
  });
}

export interface RuntimeCredentials {
  username: string;
  password: string;
}

/**
 * Collect ERP credentials at runtime (never stored in .env).
 */
export async function promptCredentials(): Promise<RuntimeCredentials> {
  const username = await promptText('ERP username: ');
  if (!username) {
    throw new Error('Username is required');
  }
  const password = await promptPassword('ERP password: ');
  if (!password) {
    throw new Error('Password is required');
  }
  return { username, password };
}

export interface RuntimeDateRange {
  fromDate: string;
  toDate: string;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function assertIsoDate(label: string, value: string): void {
  if (!value) return;
  if (!DATE_RE.test(value)) {
    throw new Error(`${label} must be YYYY-MM-DD (got "${value}")`);
  }
  const t = Date.parse(value);
  if (Number.isNaN(t)) {
    throw new Error(`${label} is not a valid date (got "${value}")`);
  }
}

/**
 * Prompt for optional From/To date filters at runtime.
 * Leave blank to skip that bound.
 */
export async function promptDateRange(): Promise<RuntimeDateRange> {
  console.log(
    '\nDate filters (YYYY-MM-DD). Press Enter to leave a field empty / skip.\n',
  );
  const fromDate = await promptText('From Date: ');
  assertIsoDate('From Date', fromDate);
  const toDate = await promptText('To Date: ');
  assertIsoDate('To Date', toDate);

  if (fromDate && toDate && fromDate > toDate) {
    throw new Error(`From Date (${fromDate}) cannot be after To Date (${toDate})`);
  }

  return { fromDate, toDate };
}

/**
 * Choose local root folder via native UI dialog (Windows folder picker).
 * Falls back to terminal input only if the dialog is unavailable/cancelled
 * and the user confirms typing a path.
 */
export async function promptOutputDir(defaultDir: string): Promise<string> {
  const { pickFolderViaUi } = await import('./folderPicker.js');

  console.log('\nLocal storage folder');
  console.log(
    'A folder dialog will open — pick where PDFs should be saved.',
  );
  console.log(
    `Structure: <folder>\\<Client>\\<Project>\\<BRD_ID>_<BRD_Name>.pdf\n`,
  );

  const picked = await pickFolderViaUi(
    'Select folder to store BRD PDFs (Client\\Project subfolders will be created)',
    defaultDir,
  );

  if (picked) {
    console.log(`Selected: ${picked}\n`);
    return picked;
  }

  console.log(
    'Folder dialog cancelled or unavailable. Type a path, or press Enter for default.',
  );
  const answer = await promptText(
    `Output folder [${defaultDir}] (Enter to keep default): `,
  );
  const chosen = (answer || defaultDir).trim().replace(/^["']|["']$/g, '');
  if (!chosen) {
    throw new Error('Output folder is required');
  }
  return chosen;
}
