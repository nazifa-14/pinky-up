import {
  compareBrands,
  compareCategories,
  compareIngredients,
  compareMaterials,
  compareQuantities,
} from './comparison'
import type {
  EvidenceAttribute,
  EvidenceConflict,
  EvidenceLinkedComparison,
  EvidenceRecord,
  ProductSnapshot,
} from './evidenceTypes'
import type { ProductField } from './types'

const fieldsByAttribute: Record<EvidenceAttribute, ProductField[]> = {
  brand: ['brand'],
  category: ['category'],
  quantity: ['size', 'quantity', 'quantityUnit'],
  ingredients: ['ingredients'],
  materials: ['materials'],
  formulation: ['formulation'],
  features: ['features'],
  packaging: ['packaging'],
}

const potentiallyMeaningfulAttributes = new Set<EvidenceAttribute>([
  'ingredients',
  'materials',
  'formulation',
  'features',
  'packaging',
])

export function compareEvidenceAttributes(
  source: ProductSnapshot,
  candidate: ProductSnapshot,
  evidenceRecords: EvidenceRecord[],
  conflicts: EvidenceConflict[],
): EvidenceLinkedComparison[] {
  const attributes: EvidenceAttribute[] = [
    'brand',
    'category',
    'quantity',
    'ingredients',
    'materials',
    'formulation',
    'features',
    'packaging',
  ]
  const evidenceById = new Map(evidenceRecords.map((record) => [record.id, record]))

  return attributes.map((attribute) => {
    const sourceEvidenceIds = getEvidenceIds(source, attribute, evidenceRecords)
    const candidateEvidenceIds = getEvidenceIds(candidate, attribute, evidenceRecords)
    const relevantFields = fieldsByAttribute[attribute]
    const hasConflict = conflicts.some((conflict) =>
      (conflict.productSnapshotId === source.id ||
        conflict.productSnapshotId === candidate.id) &&
      relevantFields.includes(conflict.attribute) &&
      !hasEquivalentBrandObservations(conflict, evidenceById, attribute),
    )
    const sourceNotApplicable = Boolean(
      source.rawProduct.notApplicable?.[attribute],
    )
    const candidateNotApplicable = Boolean(
      candidate.rawProduct.notApplicable?.[attribute],
    )
    const materiality = potentiallyMeaningfulAttributes.has(attribute)
      ? 'potentially-meaningful'
      : 'contextual'

    if (hasConflict) {
      return {
        attribute,
        state: 'conflicting',
        sourceEvidenceIds,
        candidateEvidenceIds,
        reason: 'One or more extraction sources disagree on this attribute.',
        materiality,
      }
    }

    if (sourceNotApplicable || candidateNotApplicable) {
      const state = sourceNotApplicable && candidateNotApplicable
        ? 'not-applicable'
        : (sourceNotApplicable && hasKnownAttributeValue(candidate, attribute)) ||
            (candidateNotApplicable && hasKnownAttributeValue(source, attribute))
          ? 'mismatch'
          : 'unknown'
      return {
        attribute,
        state,
        sourceEvidenceIds,
        candidateEvidenceIds,
        reason: state === 'mismatch'
          ? 'One product explicitly marks this attribute not applicable.'
          : undefined,
        materiality,
      }
    }

    const comparison = compareAttribute(source, candidate, attribute)
    return {
      attribute,
      state: comparison.state,
      sourceEvidenceIds,
      candidateEvidenceIds,
      reason: comparison.reason,
      materiality: comparison.state === 'unknown' ? 'unknown' : materiality,
    }
  })
}

function hasEquivalentBrandObservations(
  conflict: EvidenceConflict,
  evidenceById: ReadonlyMap<string, EvidenceRecord>,
  attribute: EvidenceAttribute,
): boolean {
  if (attribute !== 'brand' || conflict.attribute !== 'brand') return false
  const values = conflict.observationEvidenceIds.map((id) =>
    getNormalizedTextValue(evidenceById.get(id)?.normalizedValue),
  )
  return values.length > 1 &&
    values.every((value) => value !== undefined) &&
    new Set(values).size === 1
}

function getNormalizedTextValue(value: unknown): string | undefined {
  if (
    typeof value !== 'object' ||
    value === null ||
    !('value' in value) ||
    typeof value.value !== 'string' ||
    !value.value
  ) return undefined
  return value.value
}

function compareAttribute(
  source: ProductSnapshot,
  candidate: ProductSnapshot,
  attribute: EvidenceAttribute,
) {
  switch (attribute) {
    case 'brand':
      return compareBrands(
        source.normalizedProduct.brand,
        candidate.normalizedProduct.brand,
      )
    case 'category':
      return compareCategories(
        source.normalizedProduct.category,
        candidate.normalizedProduct.category,
      )
    case 'quantity':
      return compareQuantities(
        source.normalizedProduct.quantity,
        candidate.normalizedProduct.quantity,
      )
    case 'ingredients':
      return compareIngredients(
        source.normalizedProduct.ingredients,
        candidate.normalizedProduct.ingredients,
      )
    case 'materials':
      return compareMaterials(
        source.normalizedProduct.materials,
        candidate.normalizedProduct.materials,
      )
    case 'formulation':
      return compareNormalizedTexts(
        source.normalizedProduct.formulation
          ? [source.normalizedProduct.formulation]
          : [],
        candidate.normalizedProduct.formulation
          ? [candidate.normalizedProduct.formulation]
          : [],
      )
    case 'features':
      return compareNormalizedTexts(
        source.normalizedProduct.features,
        candidate.normalizedProduct.features,
        true,
      )
    case 'packaging':
      return compareNormalizedTexts(
        source.normalizedProduct.packaging
          ? [source.normalizedProduct.packaging]
          : [],
        candidate.normalizedProduct.packaging
          ? [candidate.normalizedProduct.packaging]
          : [],
      )
  }
}

function compareNormalizedTexts(
  source: Array<{ value: string; certainty: string }>,
  candidate: Array<{ value: string; certainty: string }>,
  compareAsSets = false,
) {
  if (!source.length || !candidate.length) {
    return { state: 'unknown' as const, reason: 'attribute-missing' }
  }
  if (
    source.some((value) => value.certainty === 'uncertain') ||
    candidate.some((value) => value.certainty === 'uncertain')
  ) {
    return { state: 'unknown' as const, reason: 'attribute-uncertain' }
  }

  const sourceValues = source.map(({ value }) => value)
  const candidateValues = candidate.map(({ value }) => value)
  const state = compareAsSets
    ? sourceValues.length === candidateValues.length &&
      sourceValues.every((value) => candidateValues.includes(value))
    : sourceValues[0] === candidateValues[0]
  return { state: state ? 'match' as const : 'mismatch' as const }
}

function getEvidenceIds(
  snapshot: ProductSnapshot,
  attribute: EvidenceAttribute,
  records: EvidenceRecord[],
): string[] {
  const fields = new Set(fieldsByAttribute[attribute])
  return records
    .filter((record) =>
      record.productSnapshotId === snapshot.id && fields.has(record.attribute as ProductField),
    )
    .map(({ id }) => id)
}

function hasKnownAttributeValue(
  snapshot: ProductSnapshot,
  attribute: EvidenceAttribute,
): boolean {
  const fields = fieldsByAttribute[attribute]
  return fields.some((field) => {
    const value = snapshot.rawProduct[field]
    if (Array.isArray(value)) return value.length > 0
    return value != null && value !== ''
  })
}

