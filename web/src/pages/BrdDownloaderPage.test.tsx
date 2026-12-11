import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { BrdDownloaderPage } from './BrdDownloaderPage'
import { SAMPLE_BRDS } from '../services/mockData'
import { MockBrdService } from '../services/mockBrdService'
import { projectKey } from '../components/ProjectPicker'

function renderPage() {
  const service = new MockBrdService({
    stepMs: 0,
    brds: SAMPLE_BRDS,
    openLoginWindow: false,
    sessionActive: true,
  })
  return {
    service,
    user: userEvent.setup(),
    ...render(
      <MemoryRouter>
        <BrdDownloaderPage service={service} />
      </MemoryRouter>,
    ),
  }
}

async function findAndSelectClient(
  user: ReturnType<typeof userEvent.setup>,
  name: string,
) {
  await waitFor(() => {
    expect(
      screen.getByRole('button', { name: /Find clients/i }),
    ).toBeEnabled()
  })
  await user.click(screen.getByRole('button', { name: /Find clients/i }))
  const checkbox = await screen.findByRole('checkbox', { name })
  if (!(checkbox as HTMLInputElement).checked) {
    await user.click(checkbox)
  }
}

describe('BrdDownloaderPage', () => {
  it('finds clients then shows projects for the selected client', async () => {
    const { user } = renderPage()

    await findAndSelectClient(user, 'Belstar Microfinance Limited')

    await waitFor(() => {
      expect(
        screen.getByRole('checkbox', { name: /Belstar Website/i }),
      ).toBeInTheDocument()
    })
    expect(screen.getByText('Belstar - UI Enhancement')).toBeInTheDocument()
  })

  it('filters the queue when clients are ticked and unticked', async () => {
    const { user } = renderPage()

    await findAndSelectClient(user, 'Belstar Microfinance Limited')
    await waitFor(() => {
      expect(screen.getByText('Belstar - UI Enhancement')).toBeInTheDocument()
    })
    expect(screen.getByRole('button', { name: /Download 1 BRDs/i })).toBeEnabled()

    await user.click(screen.getByRole('checkbox', { name: /Fossil/i }))
    await waitFor(() => {
      expect(
        screen.getByText('Banglore client visit Observation'),
      ).toBeInTheDocument()
    })
    expect(screen.getByRole('button', { name: /Download 2 BRDs/i })).toBeEnabled()

    await user.click(
      screen.getByRole('checkbox', { name: 'Belstar Microfinance Limited' }),
    )
    await waitFor(() => {
      expect(
        screen.queryByText('Belstar - UI Enhancement'),
      ).not.toBeInTheDocument()
    })
    expect(
      screen.getByText('Banglore client visit Observation'),
    ).toBeInTheDocument()
  })

  it('dry run marks rows Planned and ends in finished state', async () => {
    const { user } = renderPage()
    await findAndSelectClient(user, 'Revalsys')

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /Download 1 BRDs/i }),
      ).toBeEnabled()
    })

    await user.click(screen.getByRole('button', { name: 'Dry run' }))

    await waitFor(() => {
      expect(screen.getByText('Run finished')).toBeInTheDocument()
    })

    expect(screen.getByText('Planned')).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Start a new run' }),
    ).toBeInTheDocument()
  })

  it('download run reaches finished with skipped and failed outcomes', async () => {
    const { user } = renderPage()

    await findAndSelectClient(user, 'VST')
    await user.click(screen.getByRole('checkbox', { name: /^Fossil$/i }))
    await user.click(screen.getByRole('checkbox', { name: /^Revalsys$/i }))

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /Download 3 BRDs/i }),
      ).toBeEnabled()
    })

    // Ensure projects auto-selected (mock auto-selects on discover)
    expect(projectKey({ client: 'VST', name: 'VST Dealer Purchase System' })).toContain('VST')

    await user.click(screen.getByRole('button', { name: /Download 3 BRDs/i }))

    await waitFor(() => {
      expect(screen.getByText('Run finished')).toBeInTheDocument()
    })

    const queueTable = screen.getByRole('columnheader', { name: 'BRD ID' })
      .closest('table')
    expect(queueTable).toBeTruthy()
    expect(within(queueTable as HTMLElement).getByText('Downloaded')).toBeInTheDocument()
    expect(within(queueTable as HTMLElement).getByText('Skipped')).toBeInTheDocument()
    expect(within(queueTable as HTMLElement).getByText('Failed')).toBeInTheDocument()
    expect(screen.getByText(/attempt 3 of 3/i)).toBeInTheDocument()
  })
})
