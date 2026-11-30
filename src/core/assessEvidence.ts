import type {
  EvidenceAssessment,
  EvidenceLinkedComparison,
  EvidenceRecord,
  PriceBenchmark,
} from './evidenceTypes'
import type { ProductComparability } from './matchingTypes'

const meaningfulAttributes = new Set([
  'ingredients',
  'materials',
  'formulation',
  'features',
  'packaging',
])

export function assessEvidence(
  comparability: ProductComparability,
  comparisons: EvidenceLinkedComparison[],
  benchmark: PriceBenchmark,
  evidenceRecords: EvidenceRecord[],
): EvidenceAssessment {
  const missingInformation: string[] = []
  const limitations = [
    'Source reliability has not been independently calibrated; extraction confidence is not a reliability score.',
  ]
  const priceDifference = benchmark.actualPriceDifference
  if (benchmark.status !== 'available' || !priceDifference) {
    missingInformation.push(...benchmark.unavailableReasons.map(humanize))
  }
  if (!benchmark.unitPriceDifference) {
    missingInformation.push('Compatible unit-price comparison is unavailable.')
  }
  const unresolved = comparisons.filter((comparison) =>
    meaningfulAttributes.has(comparison.attribute) &&
    (comparison.state === 'unknown' || comparison.state === 'conflicting'),
  )
  for (const comparison of unresolved) {
    missingInformation.push(
      `${comparison.attribute}: ${comparison.state === 'conflicting'
        ? 'extraction sources disagree'
        : comparison.reason || 'information is missing'}.`,
    )
  }

  const relevantDifferences = comparisons
    .filter((comparison) =>
      meaningfulAttributes.has(comparison.attribute) &&
      comparison.state === 'mismatch',
    )
    .map(({ attribute }) => attribute)
  const supportableDifferences = comparisons.filter((comparison) =>
    meaningfulAttributes.has(comparison.attribute) &&
    comparison.state === 'mismatch' &&
    hasUsableEvidence(comparison.sourceEvidenceIds, evidenceRecords) &&
    hasUsableEvidence(comparison.candidateEvidenceIds, evidenceRecords),
  )
  const canAssessPriceDifference =
    benchmark.status === 'available' &&
    Boolean(priceDifference) &&
    (priceDifference?.absolute ?? 0) > 0 &&
    Boolean(benchmark.unitPriceDifference) &&
    (comparability.verdict === 'comparable' ||
      comparability.verdict === 'partly-comparable')

  if (supportableDifferences.length && canAssessPriceDifference) {
    const supportingEvidenceIds = unique(supportableDifferences.flatMap(
      ({ sourceEvidenceIds, candidateEvidenceIds }) =>
        [...sourceEvidenceIds, ...candidateEvidenceIds],
    ))
    return {
      verdict: 'evidence-supports',
      explanation:
        `Observed ${supportableDifferences.map(({ attribute }) => attribute).join(', ')} differences have supporting product evidence. They may help explain the measured price difference, but do not establish that its exact amount is justified.`,
      supportingEvidenceIds,
      relevantDifferences,
      missingInformation: unique(missingInformation),
      limitations: [...limitations],
    }
  }

  const allMeaningfulAttributesKnown = comparisons
    .filter(({ attribute }) => meaningfulAttributes.has(attribute))
    .every(({ state }) => state === 'match' || state === 'not-applicable')
  const atLeastOneKnownAttribute = comparisons.some((comparison) =>
    meaningfulAttributes.has(comparison.attribute) &&
    comparison.state === 'match',
  )
  if (
    canAssessPriceDifference &&
    !supportableDifferences.length &&
    !relevantDifferences.length &&
    allMeaningfulAttributesKnown &&
    atLeastOneKnownAttribute
  ) {
    limitations.push(
      'No supporting difference was found in the observed attributes; this is not proof of unfair pricing.',
    )
    return {
      verdict: 'no-supporting-difference-found',
      explanation:
        'The compared products have a measurable price difference, but no meaningful difference was found in the available, comparable attributes.',
      supportingEvidenceIds: [],
      relevantDifferences: [],
      missingInformation: [],
      limitations,
    }
  }

  if (!canAssessPriceDifference) {
    if (!priceDifference || priceDifference.absolute === 0) {
      missingInformation.push('A non-zero, compatible actual-price difference is not available.')
    }
    if (
      comparability.verdict !== 'comparable' &&
      comparability.verdict !== 'partly-comparable'
    ) {
      missingInformation.push(
        `Product comparability is ${comparability.verdict.replace(/-/g, ' ')}.`,
      )
    }
  }
  if (relevantDifferences.length && !supportableDifferences.length) {
    missingInformation.push(
      'One or more observed differences lack usable evidence with extraction confidence.',
    )
  }
  limitations.push(
    'Match strength is a discovery signal and does not establish product equivalence.',
  )
  return {
    verdict: 'insufficient-evidence',
    explanation:
      'Available product and price evidence is not sufficient to assess whether a meaningful product difference may help explain the price difference.',
    supportingEvidenceIds: [],
    relevantDifferences,
    missingInformation: unique(missingInformation),
    limitations,
  }
}

function hasUsableEvidence(
  ids: string[],
  records: EvidenceRecord[],
): boolean {
  return ids.some((id) => {
    const record = records.find((item) => item.id === id)
    return Boolean(
      record &&
      record.extractionConfidence != null &&
      record.extractionConfidence > 0 &&
      record.sourceReliability?.status !== 'unreliable',
    )
  })
}

function unique(values: string[]): string[] {
  return [...new Set(values)]
}

function humanize(value: string): string {
  return value.replace(/-/g, ' ')
}

