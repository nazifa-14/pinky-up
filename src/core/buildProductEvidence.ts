import { normalizeProduct } from './normalizeProduct'
import type {
  EvidenceBuildContext,
  EvidenceConflict,
  EvidenceObservation,
  EvidenceRecord,
  ProductEvidenceBuildResult,
  ProductSnapshot,
} from './evidenceTypes'
import type { Product, ProductField } from './types'

const productFields: ProductField[] = [
  'retailer',
  'title',
  'brand',
  'category',
  'price',
  'currency',
  'startingPrice',
  'startingCurrency',
  'size',
  'quantity',
  'quantityUnit',
  'ingredients',
  'materials',
  'formulation',
  'features',
  'packaging',
  'imageUrl',
  'productUrl',
  'asin',
]

export function buildProductEvidence(
  product: Partial<Product>,
  snapshotId: string,
  context: EvidenceBuildContext,
): ProductEvidenceBuildResult {
  const productCapturedAt = getValidTimestamp(product.capturedAt)
  const capturedAt = productCapturedAt || context.capturedAt
  const captureTimestampSource = productCapturedAt
    ? 'product-extraction'
    : 'report-generation-fallback'
  const normalized = normalizeProduct(product)
  const evidenceRecords: EvidenceRecord[] = []
  const conflicts: EvidenceConflict[] = []
  const recordsByField = new Map<ProductField, EvidenceRecord[]>()

  for (const field of productFields) {
    const observations = getObservations(product, field)
    if (!observations.length) continue
    const records = observations.map((observation) => ({
      id: context.createId(),
      productSnapshotId: snapshotId,
      attribute: field,
      rawValue: cloneValue(observation.value),
      normalizedValue: normalizeObservation(field, observation, product),
      source: {
        type: observation.source,
        retailer: product.retailer,
        url: product.productUrl,
        locator: observation.locator,
      },
      extractionConfidence: observation.confidence,
      capturedAt,
      captureTimestampSource,
      derivedFromEvidenceIds: [],
      conflictGroupIds: [],
    } satisfies EvidenceRecord))
    recordsByField.set(field, records)
    evidenceRecords.push(...records)
  }

  for (const conflict of product.conflicts || []) {
    const records = recordsByField.get(conflict.field) || []
    const observations = getObservations(product, conflict.field)
    const selectedIndex = resolveObservationIndex(
      observations,
      conflict.observationIndexes?.chosen,
      conflict.chosen,
      new Set(),
    )
    const usedIndexes = new Set([selectedIndex])
    const alternativeIndexes = conflict.alternatives.map((alternative, index) =>
      resolveObservationIndex(
        observations,
        conflict.observationIndexes?.alternatives[index],
        alternative,
        usedIndexes,
      ),
    )
    const selectedEvidenceId = records[selectedIndex]?.id
    const alternativeEvidenceIds = alternativeIndexes
      .map((index) => records[index]?.id)
      .filter((id): id is string => Boolean(id))
    if (!selectedEvidenceId || !alternativeEvidenceIds.length) continue

    const id = context.createId()
    const conflictRecord: EvidenceConflict = {
      id,
      productSnapshotId: snapshotId,
      attribute: conflict.field,
      selectedEvidenceId,
      alternativeEvidenceIds,
      observationEvidenceIds: [selectedEvidenceId, ...alternativeEvidenceIds],
    }
    conflicts.push(conflictRecord)
    for (const evidenceId of conflictRecord.observationEvidenceIds) {
      const evidence = evidenceRecords.find((record) => record.id === evidenceId)
      evidence?.conflictGroupIds.push(id)
    }
  }

  const { raw: _raw, ...normalizedProduct } = normalized
  const snapshot: ProductSnapshot = {
    id: snapshotId,
    capturedAt,
    captureTimestampSource,
    rawProduct: cloneValue(product),
    normalizedProduct,
    evidenceRecordIds: evidenceRecords.map(({ id }) => id),
    conflictIds: conflicts.map(({ id }) => id),
  }
  return { snapshot, evidenceRecords, conflicts }
}

function getObservations(
  product: Partial<Product>,
  field: ProductField,
): EvidenceObservation[] {
  const observations = product.observations?.[field]
  if (observations?.length) {
    return observations.map(({ value, source, confidence, locator }) => ({
      value,
      source,
      confidence,
      locator,
    }))
  }

  const conflict = product.conflicts?.find((entry) => entry.field === field)
  if (conflict) {
    return [conflict.chosen, ...conflict.alternatives].map(
      ({ value, source, confidence, locator }) => ({
        value,
        source,
        confidence,
        locator,
      }),
    )
  }

  const value = product[field]
  if (value == null) return []
  const provenance = product.provenance?.[field]
  return [{
    value,
    source: provenance?.source || 'unknown',
    confidence: provenance?.confidence,
  }]
}

function resolveObservationIndex(
  observations: EvidenceObservation[],
  preferredIndex: number | undefined,
  target: EvidenceObservation,
  usedIndexes: Set<number>,
): number {
  if (
    preferredIndex != null &&
    preferredIndex >= 0 &&
    preferredIndex < observations.length &&
    !usedIndexes.has(preferredIndex) &&
    sameObservation(observations[preferredIndex], target)
  ) {
    usedIndexes.add(preferredIndex)
    return preferredIndex
  }
  const foundIndex = observations.findIndex((observation, index) =>
    !usedIndexes.has(index) && sameObservation(observation, target),
  )
  if (foundIndex >= 0) {
    usedIndexes.add(foundIndex)
    return foundIndex
  }
  return -1
}

function sameObservation(
  left: EvidenceObservation,
  right: EvidenceObservation,
): boolean {
  return left.source === right.source &&
    left.confidence === right.confidence &&
    left.locator === right.locator &&
    deepEqual(left.value, right.value)
}

function normalizeObservation(
  field: ProductField,
  observation: EvidenceObservation,
  product: Partial<Product>,
): unknown {
  const partial: Partial<Product> = {
    ...product,
    provenance: { ...product.provenance },
    conflicts: [],
  }
  if (field === 'quantity' || field === 'quantityUnit') {
    partial.size = undefined
    const pairedField = field === 'quantity' ? 'quantityUnit' : 'quantity'
    const pairedObservation = product.observations?.[pairedField]?.find(
      (candidate) => candidate.source === observation.source,
    )
    if (field === 'quantity' && typeof pairedObservation?.value === 'string') {
      partial.quantityUnit = pairedObservation.value
    }
    if (field === 'quantityUnit' && typeof pairedObservation?.value === 'number') {
      partial.quantity = pairedObservation.value
    }
  }
  Object.assign(partial, { [field]: observation.value })
  if (observation.source !== 'unknown' && observation.source !== 'calculation') {
    partial.provenance![field] = {
      source: observation.source,
      confidence: observation.confidence ?? 0,
    }
  }
  const normalized = normalizeProduct(partial)
  switch (field) {
    case 'title': return normalized.title
    case 'brand': return normalized.brand
    case 'category': return normalized.category
    case 'size':
    case 'quantity':
    case 'quantityUnit': return normalized.quantity
    case 'ingredients': return normalized.ingredients
    case 'materials': return normalized.materials
    case 'formulation': return normalized.formulation
    case 'features': return normalized.features
    case 'packaging': return normalized.packaging
    case 'currency':
    case 'startingCurrency':
      return typeof observation.value === 'string'
        ? observation.value.trim().toUpperCase()
        : observation.value
    case 'retailer':
    case 'productUrl':
    case 'asin':
    case 'imageUrl':
    case 'price':
    case 'startingPrice':
      return observation.value
  }
  return observation.value
}

function getValidTimestamp(value: string | undefined): string | undefined {
  return value && Number.isFinite(Date.parse(value))
    ? new Date(value).toISOString()
    : undefined
}

function cloneValue<T>(value: T): T {
  if (Array.isArray(value)) return value.map(cloneValue) as T
  if (!value || typeof value !== 'object') return value
  const cloned: Record<string, unknown> = {}
  for (const [key, child] of Object.entries(value)) {
    cloned[key] = cloneValue(child)
  }
  return cloned as T
}

function deepEqual(left: unknown, right: unknown): boolean {
  if (left === right) return true
  if (Array.isArray(left) && Array.isArray(right)) {
    return left.length === right.length &&
      left.every((value, index) => deepEqual(value, right[index]))
  }
  if (
    typeof left === 'object' &&
    left !== null &&
    typeof right === 'object' &&
    right !== null
  ) {
    const leftEntries = Object.entries(left)
    const rightEntries = Object.entries(right)
    return leftEntries.length === rightEntries.length &&
      leftEntries.every(([key, value]) => deepEqual(value, (right as Record<string, unknown>)[key]))
  }
  return false
}

