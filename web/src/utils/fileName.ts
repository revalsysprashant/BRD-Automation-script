const ILLEGAL = /[<>:"\\|?*\u0000-\u001f]/g

/**
 * Build a filesystem-safe PDF name for folder preview.
 * "/" in the BRD ID becomes "_"; other illegal characters are removed.
 */
export function sanitizeBrdFileName(brdId: string, brdName: string): string {
  const id = brdId.replaceAll('/', '_').replace(ILLEGAL, '').trim()
  const name = brdName
    .replace(ILLEGAL, '')
    .replaceAll('/', '_')
    .replace(/\s+/g, ' ')
    .trim()
  const base = [id, name].filter(Boolean).join('_') || 'unnamed'
  return `${base}.pdf`
}

export function previewRelativePath(
  outputDir: string,
  client: string,
  project: string,
  brdId: string,
  brdName: string,
): string {
  const root = outputDir.trim() || './downloads'
  const file = sanitizeBrdFileName(brdId, brdName)
  return `${root.replace(/[/\\]+$/, '')}/${client}/${project}/${file}`
}
