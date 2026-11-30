import { AlertCircle, Check, CircleHelp, Minus } from 'lucide-react'
import type {
  ComparisonReport,
  DeepReadonly,
  EvidenceLinkedComparison,
  EvidenceRecord,
  ProductSnapshot,
  ReportCandidate,
} from '../core/evidenceTypes'
import {
  formatLabel,
  formatPercent,
  formatProductQuantity,
  getCandidateSnapshot,
  getSourceSnapshot,
  formatSourceType,
} from './viewUtils'
import ProductImage from './ProductImage'

interface DiffViewProps {
  report?: DeepReadonly<ComparisonReport>
  candidate?: DeepReadonly<ReportCandidate>
}

export default function DiffView({ report, candidate }: DiffViewProps) {
  if (!report || !candidate) {
    return (
      <section className="state-card state-empty">
        <h2>Product differences</h2>
        <p>Product differences appear here after a comparison is saved. Details PinkyUp could not confirm remain unknown.</p>
      </section>
    )
  }
  const source = getSourceSnapshot(report)
  const target = getCandidateSnapshot(report, candidate)
  if (!source || !target) {
    return <p className="state-card state-error">A captured product snapshot is unavailable.</p>
  }
  const records = new Map(report.evidenceRecords.map((record) => [record.id, record]))
  const visibleComparisons = candidate.attributeComparisons.filter(
    ({ state }) => state === 'mismatch' || state === 'conflicting' || state === 'match',
  )
  const otherComparisons = candidate.attributeComparisons.filter(
    ({ state }) => state === 'unknown' || state === 'not-applicable',
  )
  const detailRecords = report.evidenceRecords.filter((record) =>
    record.productSnapshotId === source.id || record.productSnapshotId === target.id,
  )
  const hasConfirmedDifference = visibleComparisons.some(
    ({ state }) => state === 'mismatch' || state === 'conflicting',
  )

  return (
    <div className="screen-stack">
      <section className="screen-heading">
        <span className="eyebrow">PRODUCT DETAILS</span>
        <h2>What’s different?</h2>
        <p>Known details come from the captured product listings. Unknown details are not treated as a match.</p>
      </section>

      <div className="diff-products">
        <ProductColumn label="ORIGINAL" snapshot={source} />
        <ProductColumn
          label={candidate.mode === 'manual-comparison' ? 'YOUR PICK' : 'OTHER PRODUCT'}
          snapshot={target}
        />
      </div>

      <section className="diff-table" aria-label="Attribute comparison">
        {!hasConfirmedDifference && (
          <p className="microcopy">No confirmed differences were found in the details available.</p>
        )}
        {visibleComparisons.map((comparison) => (
          <AttributeRow
            key={comparison.attribute}
            comparison={comparison}
            source={source}
            candidate={target}
            records={records}
          />
        ))}
      </section>

      {otherComparisons.length > 0 && (
        <details className="diff-missing-details">
          <summary>Details that are unknown ({otherComparisons.length})</summary>
          <section className="diff-table" aria-label="Unknown product details">
            {otherComparisons.map((comparison) => (
              <AttributeRow
                key={comparison.attribute}
                comparison={comparison}
                source={source}
                candidate={target}
                records={records}
              />
            ))}
          </section>
        </details>
      )}

      {candidate.assessment.missingInformation.length > 0 && (
        <details className="diff-missing-details">
          <summary>
            What we couldn’t confirm ({new Set(candidate.assessment.missingInformation).size})
          </summary>
          <ul>
            {[...new Set(candidate.assessment.missingInformation)].map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </details>
      )}

      <details className="diff-missing-details">
        <summary>How we checked these details ({detailRecords.length} observations)</summary>
        <p className="microcopy">
          PinkyUp compares information captured from both product pages. Sources can disagree, and missing details stay unknown.
        </p>
        <EvidenceSourceList records={detailRecords} />
      </details>

      <section className="match-explanation">
        <span className="eyebrow">WHY THESE PRODUCTS</span>
        <h3>{candidate.match ? 'Why this listing appeared' : 'Your selected products'}</h3>
        {candidate.match ? (
          <>
            <p>
              {formatLabel(candidate.match.classification)} possible match · {formatPercent(candidate.match.score * 100)}%.
              This reflects how relevant the listing looks, not proof the products are the same.
            </p>
            <ul>
              {candidate.match.reasons.length
                ? candidate.match.reasons.map((reason) => (
                    <li key={reason}>{explainMatchFactor(reason)}</li>
                  ))
                : <li>No specific reason was recorded.</li>}
            </ul>
          </>
        ) : (
          <p>
            You selected these products yourself. PinkyUp still reviews their known details and price information separately.
          </p>
        )}
        <p className="microcopy">
          A strong match means this listing is relevant to your search, not that it is the same product.
        </p>
      </section>
    </div>
  )
}

function ProductColumn({
  label,
  snapshot,
}: {
  label: string
  snapshot: DeepReadonly<ProductSnapshot>
}) {
  const product = snapshot.rawProduct
  return (
    <div className="diff-product-column">
      <span className="eyebrow">{label}</span>
      <ProductImage src={product.imageUrl} alt={product.title || label} />
      <strong>{product.title || 'Product title unavailable'}</strong>
      <span>{product.brand || 'Brand not listed'}</span>
      <small>{formatProductQuantity(product, snapshot)}</small>
    </div>
  )
}

function AttributeRow({
  comparison,
  source,
  candidate,
  records,
}: {
  comparison: DeepReadonly<EvidenceLinkedComparison>
  source: DeepReadonly<ProductSnapshot>
  candidate: DeepReadonly<ProductSnapshot>
  records: Map<string, DeepReadonly<EvidenceRecord>>
}) {
  const sourceRecords = comparison.sourceEvidenceIds
    .map((id) => records.get(id))
    .filter((record): record is DeepReadonly<EvidenceRecord> => Boolean(record))
  const candidateRecords = comparison.candidateEvidenceIds
    .map((id) => records.get(id))
    .filter((record): record is DeepReadonly<EvidenceRecord> => Boolean(record))
  const sourceValues = sourceRecords.length
    ? unique(sourceRecords.map(({ rawValue }) => presentValue(rawValue)))
    : fallbackValue(source, comparison.attribute)
  const candidateValues = candidateRecords.length
    ? unique(candidateRecords.map(({ rawValue }) => presentValue(rawValue)))
    : fallbackValue(candidate, comparison.attribute)

  return (
    <article className={`diff-row state-${comparison.state}`}>
      <div className="diff-row-heading">
        <strong>{formatLabel(comparison.attribute)}</strong>
        <span className={`comparison-state state-pill-${comparison.state}`}>
          <StateIcon state={comparison.state} />
          {comparisonStateLabel(comparison.state)}
        </span>
      </div>
      <div className="diff-values">
        <div>
          <span className="eyebrow">ORIGINAL</span>
          <p>{sourceValues}</p>
        </div>
        <div>
          <span className="eyebrow">OTHER PRODUCT</span>
          <p>{candidateValues}</p>
        </div>
      </div>
      {comparison.reason && (
        <p className="diff-reason">
          {explainComparison(comparison.reason, comparison.state, comparison.attribute)}
        </p>
      )}
      {comparison.materiality === 'potentially-meaningful' && comparison.state === 'mismatch' && (
        <span className="materiality-note">Potentially meaningful difference</span>
      )}
    </article>
  )
}

function EvidenceSourceList({
  records,
}: {
  records: readonly DeepReadonly<EvidenceRecord>[]
}) {
  if (!records.length) {
    return null
  }
  return (
    <ul className="evidence-source-list">
      {records.map((record) => (
        <li key={record.id}>
          <span>
            {record.source.type === 'adapter'
              ? `${record.source.retailer || 'Retailer'}-specific extraction`
              : formatSourceType(record.source.type)}
          </span>
          {record.extractionConfidence != null && (
            <span>{formatPercent(record.extractionConfidence * 100)}% extraction confidence</span>
          )}
          <details>
            <summary>Source information</summary>
            <p>
              {record.source.retailer
                ? `Product information from ${record.source.retailer}`
                : formatSourceType(record.source.type)}
              {' · '}Captured {new Date(record.capturedAt).toLocaleString()}
            </p>
            {record.sourceReliability && (
              <p>Source quality: {formatLabel(record.sourceReliability.status)}</p>
            )}
            {record.source.locator && <p>Page location: {record.source.locator}</p>}
            {record.source.url && safeHttpLink(record.source.url) && (
              <a href={safeHttpLink(record.source.url)} target="_blank" rel="noreferrer">
                View captured product page
              </a>
            )}
          </details>
        </li>
      ))}
    </ul>
  )
}

function StateIcon({ state }: { state: string }) {
  if (state === 'match') return <Check size={12} />
  if (state === 'mismatch' || state === 'conflicting') return <AlertCircle size={12} />
  if (state === 'not-applicable') return <Minus size={12} />
  return <CircleHelp size={12} />
}

function fallbackValue(
  snapshot: DeepReadonly<ProductSnapshot>,
  attribute: string,
): string {
  const product = snapshot.rawProduct
  const values: Record<string, unknown> = {
    brand: product.brand,
    category: snapshot.normalizedProduct.category.value === 'unknown'
      ? undefined
      : product.category,
    quantity: product.size,
    ingredients: product.ingredients,
    materials: product.materials,
    formulation: product.formulation,
    features: product.features,
    packaging: product.packaging,
  }
  return presentValue(values[attribute])
}

function presentValue(value: unknown): string {
  if (value == null || value === '') return 'Unknown'
  if (Array.isArray(value)) return value.length ? value.join(', ') : 'Unknown'
  if (typeof value === 'object') return JSON.stringify(value) || 'Information unavailable'
  return String(value)
}

function unique(values: string[]): string {
  return [...new Set(values)].join(' · ')
}

function comparisonStateLabel(state: string): string {
  const labels: Record<string, string> = {
    match: 'Same',
    mismatch: 'Different',
    unknown: 'Unknown',
    conflicting: 'Conflicting',
    'not-applicable': 'Not relevant',
  }
  return labels[state] || 'Unknown'
}

function explainComparison(
  reason: string,
  state: string,
  attribute: string,
): string {
  if (state === 'conflicting') {
    return `The captured sources disagree about ${formatLabel(attribute)}. We can’t confirm which value is correct.`
  }
  const messages: Record<string, string> = {
    'quantity-dimension-differs': 'These amounts use different kinds of units.',
    'quantity-missing': 'Package-size information is missing from one or both listings.',
    'quantity-uncertain': 'Package-size information could not be confirmed.',
    'category-missing-or-unclassified': 'A product category is missing or could not be identified.',
    'ingredients-missing': 'Ingredient information is missing from one or both listings.',
    'ingredients-uncertain': 'Ingredient information could not be confirmed.',
    'materials-missing': 'Material information is missing from one or both listings.',
    'materials-uncertain': 'Material information could not be confirmed.',
    'attribute-missing': 'This information is missing from one or both listings.',
    'attribute-uncertain': 'This information could not be confirmed.',
  }
  if (messages[reason]) return messages[reason]
  if (state === 'mismatch') return 'The captured product details differ.'
  if (state === 'unknown') return 'There is not enough confirmed information to compare this detail.'
  return 'The available product details are the same.'
}

function explainMatchFactor(reason: string): string {
  if (reason === 'brand-matches') return 'The detected brand names align.'
  if (reason === 'category-matches') return 'Both listings have explicit matching category evidence.'
  if (reason.startsWith('quantity-similarity-')) {
    return 'The individual product quantities were similar; pack totals are compared separately.'
  }
  if (reason.startsWith('title-similarity-')) {
    return 'The product titles share relevant terms.'
  }
  if (reason.startsWith('ingredients-')) return 'Ingredient data contributed to search relevance.'
  if (reason.startsWith('materials-')) return 'Material data contributed to search relevance.'
  if (reason === 'within-near-tie-threshold') return 'This listing scored near another result.'
  return formatLabel(reason)
}

function safeHttpLink(value: string): string | undefined {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || url.protocol === 'http:'
      ? url.href
      : undefined
  } catch {
    return undefined
  }
}

