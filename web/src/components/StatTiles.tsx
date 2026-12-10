import './StatTiles.css'

export type StatCounts = {
  approved: number
  downloaded: number
  skipped: number
  failed: number
}

type StatTilesProps = {
  counts: StatCounts
}

const TILES: { key: keyof StatCounts; label: string }[] = [
  { key: 'approved', label: 'Approved BRDs' },
  { key: 'downloaded', label: 'Downloaded' },
  { key: 'skipped', label: 'Skipped' },
  { key: 'failed', label: 'Failed' },
]

export function StatTiles({ counts }: StatTilesProps) {
  return (
    <ul className="stat-tiles" aria-label="Run statistics">
      {TILES.map((tile) => (
        <li key={tile.key} className="stat-tiles__item">
          <span className="stat-tiles__value">{counts[tile.key]}</span>
          <span className="stat-tiles__label">{tile.label}</span>
        </li>
      ))}
    </ul>
  )
}
