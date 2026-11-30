// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createComparisonFixture } from './helpers/comparisonFixtures'

const { toPng } = vi.hoisted(() => ({ toPng: vi.fn() }))
vi.mock('html-to-image', () => ({ toPng }))

import EvidenceCard from '../src/sidepanel/EvidenceCard'

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('evidence card', () => {
  it('renders the captured pair and exports a PNG', async () => {
    const { report } = createComparisonFixture()
    const candidate = report.sameBrandCandidates[0]
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
    toPng.mockResolvedValue('data:image/png;base64,test')
    render(
      <EvidenceCard
        report={report}
        candidate={candidate}
        onClose={vi.fn()}
      />,
    )

    expect(screen.getByText('Two products. Captured facts.')).toBeTruthy()
    expect(screen.getByText('OBSERVED PRICE DIFFERENCE')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Download PNG' }))

    await waitFor(() => {
      expect(toPng).toHaveBeenCalledWith(
        expect.any(HTMLElement),
        expect.objectContaining({ pixelRatio: 2 }),
      )
      expect(click).toHaveBeenCalled()
    })
  })

  it('handles long titles, missing images, unknown attributes, and conflicting evidence', () => {
    const { report } = createComparisonFixture()
    const baseCandidate = report.sameBrandCandidates[0]
    const longTitle = 'A'.repeat(180)
    const modifiedReport = {
      ...report,
      productSnapshots: report.productSnapshots.map((snapshot) => ({
        ...snapshot,
        rawProduct: {
          ...snapshot.rawProduct,
          title: longTitle,
          imageUrl: undefined,
        },
      })),
    }
    const candidateWithConflict = {
      ...baseCandidate,
      attributeComparisons: [
        ...baseCandidate.attributeComparisons,
        {
          attribute: 'brand' as const,
          state: 'conflicting' as const,
          sourceEvidenceIds: [],
          candidateEvidenceIds: [],
          materiality: 'potentially-meaningful' as const,
        },
        {
          attribute: 'ingredients' as const,
          state: 'unknown' as const,
          sourceEvidenceIds: [],
          candidateEvidenceIds: [],
          materiality: 'unknown' as const,
        },
      ],
    }

    render(
      <EvidenceCard
        report={modifiedReport}
        candidate={candidateWithConflict}
        onClose={vi.fn()}
      />,
    )

    expect(screen.getAllByText(longTitle)).toHaveLength(2)
    expect(screen.getByText('Conflicting source evidence')).toBeTruthy()
    expect(screen.getByText(/Captured sources disagree on: Brand/)).toBeTruthy()
    expect(screen.getByText(/A measured price difference does not prove intent/)).toBeTruthy()
  })
})
