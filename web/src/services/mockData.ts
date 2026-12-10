import type { Brd, Client } from './brdService'

/**
 * Sample rows for unit tests only.
 * The running UI mock ships with an empty catalog until a real BrdService is injected.
 */
export const SAMPLE_BRDS: Brd[] = [
  {
    id: 'BEL0015221522/BELSTAR2026/RDLC/1585',
    name: 'Belstar - UI Enhancement',
    client: 'Belstar Microfinance Limited',
    project: 'Belstar Website',
  },
  {
    id: 'FOS001505/FIR001/RDLC/1526',
    name: 'Banglore client visit Observation',
    client: 'Fossil',
    project: 'Fossil India',
  },
  {
    id: 'REV0030/REV0030134/RDLC/1183',
    name: 'Internal R&D dashboard refresh',
    client: 'Revalsys',
    project: 'Research and Development',
  },
  {
    id: 'ITC001201/ITCWEB/RDLC/901',
    name: 'ITC portal accessibility fixes',
    client: 'ITC',
    project: 'ITC Website',
  },
  {
    id: 'ERZ001100/LPASS/RDLC/442',
    name: 'LPASS retail campaign reports',
    client: 'Easy Rewardz',
    project: 'LPASS Retail',
  },
  {
    id: 'VST001524/SHIPMENT/RDLC/1323',
    name: 'Shipment Dispatch status sheet',
    client: 'VST',
    project: 'VST Dealer Purchase System',
  },
]

/** Clients are derived from BRD rows — never a separate static list. */
export function clientsFromBrds(brds: Brd[]): Client[] {
  const seen = new Map<string, Client>()
  for (const brd of brds) {
    const name = brd.client.trim()
    if (!name || seen.has(name.toLowerCase())) continue
    const id = name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
    seen.set(name.toLowerCase(), { id: id || 'client', name })
  }
  return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name))
}
