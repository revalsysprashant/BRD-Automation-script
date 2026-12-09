import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { platform } from 'node:os';

/**
 * Open a native folder-selection dialog and return the chosen path.
 * Returns null if the user cancels.
 */
export async function pickFolderViaUi(
  title = 'Select folder to store BRD PDFs',
  initialDir?: string,
): Promise<string | null> {
  const start = resolveInitialDir(initialDir);

  if (platform() === 'win32') {
    return pickFolderWindows(title, start);
  }
  if (platform() === 'darwin') {
    return pickFolderMac(title, start);
  }
  return pickFolderLinux(title, start);
}

function resolveInitialDir(initialDir?: string): string {
  if (initialDir) {
    const abs = path.resolve(initialDir);
    if (fs.existsSync(abs)) return abs;
  }
  const downloads = path.resolve('downloads');
  if (fs.existsSync(downloads)) return downloads;
  return process.cwd();
}

function pickFolderWindows(
  title: string,
  initialDir: string,
): Promise<string | null> {
  // FolderBrowserDialog — visible native Windows UI
  const script = `
Add-Type -AssemblyName System.Windows.Forms
$dialog = New-Object System.Windows.Forms.FolderBrowserDialog
$dialog.Description = @'
${title.replace(/'/g, "''")}
'@
$dialog.SelectedPath = @'
${initialDir.replace(/'/g, "''")}
'@
$dialog.ShowNewFolderButton = $true
$dialog.RootFolder = [Environment+SpecialFolder]::MyComputer
$ready = New-Object System.Windows.Forms.Form
$ready.TopMost = $true
$ready.Opacity = 0
$ready.Show()
$ready.Hide()
$result = $dialog.ShowDialog($ready)
$ready.Dispose()
if ($result -eq [System.Windows.Forms.DialogResult]::OK) {
  [Console]::Out.Write($dialog.SelectedPath)
}
`;

  return runCapture('powershell.exe', [
    '-NoProfile',
    '-STA',
    '-ExecutionPolicy',
    'Bypass',
    '-Command',
    script,
  ]);
}

function pickFolderMac(
  title: string,
  initialDir: string,
): Promise<string | null> {
  const script = `
set chosen to choose folder with prompt "${escapeAppleScript(title)}" default location (POSIX file "${escapeAppleScript(initialDir)}")
return POSIX path of chosen
`;
  return runCapture('osascript', ['-e', script]).catch(() => null);
}

function pickFolderLinux(
  title: string,
  initialDir: string,
): Promise<string | null> {
  // zenity if available
  return runCapture('zenity', [
    '--file-selection',
    '--directory',
    `--title=${title}`,
    `--filename=${initialDir}${path.sep}`,
  ]).catch(() => null);
}

function escapeAppleScript(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function runCapture(
  command: string,
  args: string[],
): Promise<string | null> {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      windowsHide: false,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });
    child.on('error', () => resolve(null));
    child.on('close', (code) => {
      const chosen = stdout.trim();
      if (code === 0 && chosen) {
        resolve(chosen.replace(/\\+$/,'').replace(/\/+$/, '') || null);
        return;
      }
      if (stderr && process.env.LOG_LEVEL === 'debug') {
        console.error(stderr.trim());
      }
      resolve(null);
    });
  });
}
