import { describe, expect, it } from 'vitest'
import { previewRelativePath, sanitizeBrdFileName } from './fileName'

describe('sanitizeBrdFileName', () => {
  it('replaces slashes in BRD ID with underscores', () => {
    expect(
      sanitizeBrdFileName(
        'BEL0015221522/BELSTAR2026/RDLC/1585',
        'Belstar - UI Enhancement',
      ),
    ).toBe('BEL0015221522_BELSTAR2026_RDLC_1585_Belstar - UI Enhancement.pdf')
  })

  it('strips illegal path characters', () => {
    expect(sanitizeBrdFileName('A/B:C*?', 'Name<>|"')).toBe('A_BC_Name.pdf')
  })
})

describe('previewRelativePath', () => {
  it('builds downloads/Client/Project/file tree path', () => {
    expect(
      previewRelativePath(
        './downloads',
        'VST',
        'VST Dealer Purchase System',
        'VST001524/SHIPMENT/RDLC/1323',
        'Shipment Dispatch',
      ),
    ).toBe(
      './downloads/VST/VST Dealer Purchase System/VST001524_SHIPMENT_RDLC_1323_Shipment Dispatch.pdf',
    )
  })
})
