// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import DiffView from '../src/sidepanel/DiffView'
import { createComparisonFixture } from './helpers/comparisonFixtures'

afterEach(cleanup)

describe('Differences view', () => {
  it('shows plain-language states first and keeps source details expandable', () => {
    const report = structuredClone(createComparisonFixture().report)
    const candidate = report.sameBrandCandidates[0]
    const brandComparison = candidate?.attributeComparisons.find(
      ({ attribute }) => attribute === 'brand',
    )
    if (!brandComparison) throw new Error('Brand comparison missing from fixture')
    Object.assign(brandComparison, {
      state: 'conflicting',
      reason: 'One or more extraction sources disagree on this attribute.',
    })

    render(<DiffView report={report} candidate={candidate} />)

    expect(screen.getByText('Conflicting')).toBeTruthy()
    expect(screen.getByText(/captured sources disagree about Brand/)).toBeTruthy()
    const details = screen.getByText(/How we checked these details/)
      .closest('details')
    expect(details?.open).toBe(false)

    const confidence = screen.getAllByText(/extraction confidence/)
    confidence.forEach((item) => expect(item.closest('details')).toBe(details))

    fireEvent.click(screen.getByText(/How we checked these details/))
    expect(details?.open).toBe(true)
  })

  it('keeps missing attributes labeled unknown rather than same', () => {
    const { report } = createComparisonFixture()
    const candidate = report.sameBrandCandidates[0]
    const unknownComparison = candidate?.attributeComparisons.find(
      ({ attribute }) => attribute === 'ingredients',
    )
    if (!unknownComparison) throw new Error('Ingredient comparison missing from fixture')

    render(<DiffView report={report} candidate={candidate} />)

    expect(unknownComparison.state).toBe('unknown')
    fireEvent.click(screen.getByText(/Details that are unknown/))
    const ingredientRow = screen.getByText('Ingredients').closest('.diff-row')
    expect(ingredientRow?.querySelector('.comparison-state')?.textContent)
      .toBe('Unknown')
  })
})
