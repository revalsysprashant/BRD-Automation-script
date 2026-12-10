import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { platform } from 'node:os';
import { randomBytes } from 'node:crypto';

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
    if (fs.existsSync(abs) && fs.statSync(abs).isDirectory()) return abs;
    const parent = path.dirname(abs);
    if (fs.existsSync(parent)) return parent;
  }
  const downloads = path.resolve('downloads');
  if (fs.existsSync(downloads)) return downloads;
  return process.cwd();
}

/**
 * Prefer the modern WinForms folder dialog with a top-most owner so it
 * appears above the browser. Fall back to Shell.Application BrowseForFolder.
 */
function pickFolderWindows(
  title: string,
  initialDir: string,
): Promise<string | null> {
  const scriptPath = path.join(
    os.tmpdir(),
    `brd-folder-pick-${randomBytes(8).toString('hex')}.ps1`,
  );

  const script = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
[System.Windows.Forms.Application]::EnableVisualStyles() | Out-Null

$title = ${psLiteral(title)}
$initial = ${psLiteral(initialDir)}
$chosen = $null

try {
  $dialog = New-Object System.Windows.Forms.FolderBrowserDialog
  $dialog.Description = $title
  $dialog.SelectedPath = $initial
  $dialog.ShowNewFolderButton = $true
  $dialog.RootFolder = [Environment+SpecialFolder]::MyComputer

  $owner = New-Object System.Windows.Forms.Form
  $owner.Text = $title
  $owner.TopMost = $true
  $owner.ShowInTaskbar = $false
  $owner.FormBorderStyle = 'FixedToolWindow'
  $owner.StartPosition = 'CenterScreen'
  $owner.Size = New-Object System.Drawing.Size(0, 0)
  $owner.Opacity = 0
  $owner.Show()
  $owner.Activate()
  $owner.TopMost = $true

  $result = $dialog.ShowDialog($owner)
  if ($result -eq [System.Windows.Forms.DialogResult]::OK -and $dialog.SelectedPath) {
    $chosen = $dialog.SelectedPath
  }
  $owner.Close()
  $owner.Dispose()
  $dialog.Dispose()
} catch {
  # ignore — try COM fallback below
}

if (-not $chosen) {
  try {
    $shell = New-Object -ComObject Shell.Application
    # 0x0041 = BIF_RETURNONLYFSDIRS + BIF_NEWDIALOGSTYLE
    $folder = $shell.BrowseForFolder(0, $title, 0x41, $initial)
    if ($null -ne $folder -and $null -ne $folder.Self -and $folder.Self.Path) {
      $chosen = $folder.Self.Path
    }
  } catch {
    [Console]::Error.WriteLine($_.Exception.Message)
  }
}

if ($chosen) {
  [Console]::Out.Write($chosen)
}
`;

  fs.writeFileSync(scriptPath, script, 'utf8');

  return runCapture('powershell.exe', [
    '-NoProfile',
    '-STA',
    '-ExecutionPolicy',
    'Bypass',
    '-File',
    scriptPath,
  ]).finally(() => {
    try {
      fs.unlinkSync(scriptPath);
    } catch {
      // ignore
    }
  });
}

function psLiteral(value: string): string {
  // PowerShell single-quoted string; escape ' as ''
  return `'${value.replace(/'/g, "''")}'`;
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
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      windowsHide: false,
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: false,
    });

    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });
    child.on('error', (err) => reject(err));
    child.on('close', (code) => {
      const chosen = stdout.trim().replace(/[\r\n]+$/g, '');
      if (code === 0 && chosen) {
        resolve(chosen.replace(/[\\/]+$/, '') || null);
        return;
      }
      if (stderr.trim()) {
        console.error('[folderPicker]', stderr.trim());
      }
      // Cancel or empty selection
      resolve(null);
    });
  });
}
