import { useEffect, useRef, useState } from 'react'
import type {
  ComparisonReport,
  DeepReadonly,
  EvidenceRecord,
  ProductSnapshot,
  ReportHistoryEntry,
  ReportCandidate,
} from '../core/evidenceTypes'
import { Trash2 } from 'lucide-react'
import {
  formatPercent,
  formatPrice,
  formatProductQuantity,
  formatSignedPercent,
  formatSourceType,
  describePriceComparison,
} from './viewUtils'

interface ReportPanelProps {
  preferredReportId?: string
  persistenceError?: string
  onReportSelected?: (report: DeepReadonly<ComparisonReport>) => void
  onReportDeleted?: () => void
}

function formatCalculationName(value: string): string {
  const names: Record<string, string> = {
    'calculate-unit-price': 'Unit price',
    'actual-price-difference': 'Price difference',
    'unit-price-difference': 'Unit-price difference',
  }
  return names[value] || formatLabel(value)
}

export default function ReportPanel({
  preferredReportId,
  persistenceError,
  onReportSelected,
  onReportDeleted,
}: ReportPanelProps) {
  const [history, setHistory] = useState<ReportHistoryEntry[]>([])
  const [selectedReportId, setSelectedReportId] = useState<string>()
  const [report, setReport] = useState<DeepReadonly<ComparisonReport>>()
  const [loadingHistory, setLoadingHistory] = useState(true)
  const [loadingReport, setLoadingReport] = useState(false)
  const [error, setError] = useState<string>()
  const previousPreferredId = useRef<string | undefined>(undefined)

  async function loadHistory(preferredId?: string) {
    setLoadingHistory(true)
    setError(undefined)
    try {
      const response = await chrome.runtime.sendMessage({ type: 'REPORT_LIST' })
      if (!response?.success || !Array.isArray(response.reports)) {
        throw new Error(response?.error || 'Could not load report history.')
      }
      const reports = response.reports.filter(isReportHistoryEntry) as
        ReportHistoryEntry[]
      setHistory(reports)
      const nextId = reports.some((item) => item.id === preferredId)
        ? preferredId
        : reports[0]?.id
      setSelectedReportId(nextId)
      if (nextId) await loadReport(nextId)
      else setReport(undefined)
    } catch (loadError) {
      setError(loadError instanceof Error
        ? loadError.message
        : 'Could not load report history.')
    } finally {
      setLoadingHistory(false)
    }
  }

  async function loadReport(reportId: string) {
    setLoadingReport(true)
    setError(undefined)
    try {
      const response = await chrome.runtime.sendMessage({
        type: 'REPORT_GET',
        reportId,
      })
      if (!response?.success || !isComparisonReport(response.report)) {
        throw new Error(response?.error || 'Could not retrieve the report.')
      }
      setSelectedReportId(reportId)
      setReport(response.report)
      onReportSelected?.(response.report)
    } catch (loadError) {
      setReport(undefined)
      setError(loadError instanceof Error
        ? loadError.message
        : 'Could not retrieve the report.')
    } finally {
      setLoadingReport(false)
    }
  }

  useEffect(() => {
    if (preferredReportId) previousPreferredId.current = preferredReportId
    void loadHistory(preferredReportId)
  }, [])

  useEffect(() => {
    if (!preferredReportId || previousPreferredId.current === preferredReportId) return
    previousPreferredId.current = preferredReportId
    if (history.some((item) => item.id === preferredReportId)) {
      void loadReport(preferredReportId)
    } else {
      void loadHistory(preferredReportId)
    }
  }, [preferredReportId, history])

  async function deleteReport(reportId: string) {
    setError(undefined)
    try {
      const response = await chrome.runtime.sendMessage({
        type: 'REPORT_DELETE',
        reportId,
      })
      if (!response?.success) {
        throw new Error(response?.error || 'Could not delete the report.')
      }
      await loadHistory(
        selectedReportId === reportId ? undefined : selectedReportId,
      )
      onReportDeleted?.()
    } catch (deleteError) {
      setError(deleteError instanceof Error
        ? deleteError.message
        : 'Could not delete the report.')
    }
  }

  async function clearHistory() {
    setError(undefined)
    try {
      const response = await chrome.runtime.sendMessage({ type: 'REPORT_DELETE_ALL' })
      if (!response?.success) {
        throw new Error(response?.error || 'Could not clear report history.')
      }
      setHistory([])
      setReport(undefined)
      setSelectedReportId(undefined)
      onReportDeleted?.()
    } catch (deleteError) {
      setError(deleteError instanceof Error
        ? deleteError.message
        : 'Could not clear report history.')
    }
  }

  return (
    <section
      aria-label="Comparison report history"
      className="mt-6 rounded-2xl border border-pink-100 bg-white p-5"
    >
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="font-semibold">Comparison reports</h2>
          <p className="mt-1 text-sm text-gray-600">
            Saved product details from the time of each search. Up to 100 reports.
          </p>
        </div>
        {history.length > 0 && (
          <button
            type="button"
            onClick={() => void clearHistory()}
            className="rounded-lg border border-gray-200 px-2 py-1 text-xs text-gray-700"
          >
            Clear history
          </button>
        )}
      </div>

      {persistenceError && (
        <p role="alert" className="mt-3 rounded-lg bg-amber-50 p-3 text-xs text-amber-900">
          Matching results are available, but this report was not saved: {persistenceError}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-3 rounded-lg bg-rose-50 p-3 text-xs text-rose-800">
          {error}
        </p>
      )}
      {loadingHistory ? (
        <p className="mt-3 text-sm text-gray-500">Loading report history…</p>
      ) : history.length ? (
        <ul aria-label="Saved reports" className="mt-3 space-y-2">
          {history.map((item) => {
            const title = item.sourceProductTitle || 'Product title unavailable'
            return (
              <li key={item.id} className="flex items-center gap-2">
                <button
                  type="button"
                  aria-current={item.id === selectedReportId ? 'page' : undefined}
                  onClick={() => void loadReport(item.id)}
                  className={`min-w-0 flex-1 rounded-lg border p-2 text-left text-xs ${
                    item.id === selectedReportId
                      ? 'border-pink-300 bg-pink-50'
                      : 'border-gray-100 bg-white'
                  }`}
                >
                  <span className="block truncate font-medium">{title}</span>
                  <span className="mt-1 block text-gray-500">
                    {formatTimestamp(item.createdAt)} · {item.discoveryStatus === 'no-twin-found'
                      ? 'No similar products found'
                      : 'Products found'}
                  </span>
                </button>
                <button
                  type="button"
                  aria-label={`Delete report for ${title}`}
                  onClick={() => void deleteReport(item.id)}
                  className="rounded-lg p-2 text-gray-500 hover:bg-rose-50 hover:text-rose-700"
                >
                  <Trash2 size={15} />
                </button>
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="mt-3 text-sm text-gray-500">
          No saved comparison reports yet. A report is stored after a search completes.
        </p>
      )}

      {loadingReport && (
        <p role="status" className="mt-4 text-sm text-gray-500">
          Loading selected report…
        </p>
      )}
      {report && !loadingReport && <ComparisonReportView report={report} />}
    </section>
  )
}

function ComparisonReportView({
  report,
}: {
  report: DeepReadonly<ComparisonReport>
}) {
  const source = report.productSnapshots.find(
    (snapshot) => snapshot.id === report.sourceProductSnapshotId,
  )
  if (!source) {
    return <p role="alert" className="mt-4 text-sm text-rose-800">Saved original product details are unavailable.</p>
  }

  const records = new Map(report.evidenceRecords.map((record) => [record.id, record]))
  return (
    <div className="mt-5 border-t border-pink-100 pt-4">
      <div className="text-xs text-gray-500">
        Report {report.id} · captured {formatTimestamp(report.createdAt)}
      </div>

      <section className="mt-4 rounded-xl bg-pink-50 p-3">
        <h3 className="text-sm font-semibold">Original product snapshot</h3>
        <SnapshotDetails snapshot={source} />
      </section>

      {report.discoveryStatus === 'no-twin-found' && (
        <p className="mt-4 rounded-lg bg-gray-50 p-3 text-sm text-gray-700">
          No similar products were found. The search completed, but there were no product listings to compare.
        </p>
      )}

      <CandidateReportSection
        title="Same brand"
        candidates={report.sameBrandCandidates}
        snapshots={report.productSnapshots}
        records={records}
      />
      <CandidateReportSection
        title="Other brands"
        candidates={report.crossBrandCandidates}
        snapshots={report.productSnapshots}
        records={records}
      />
      {report.manualComparison && (
        <CandidateReportSection
          title="Manual comparison"
          candidates={[report.manualComparison]}
          snapshots={report.productSnapshots}
          records={records}
        />
      )}

      {report.discoveryStatus === 'no-twin-found' &&
        report.missingInformation.length > 0 && (
        <InfoList title="Missing information" items={report.missingInformation} />
      )}
      {report.limitations.length > 0 && (
        <InfoList title="Report limitations" items={report.limitations} />
      )}

      <details className="mt-4 rounded-lg border border-gray-100 p-3">
        <summary className="cursor-pointer text-sm font-semibold">
          Product details and their sources ({report.evidenceRecords.length})
        </summary>
        <EvidenceRecordList records={report.evidenceRecords} />
        {report.conflicts.length > 0 && (
          <div className="mt-4">
            <h4 className="text-xs font-semibold">Details that disagree</h4>
            <ul className="mt-2 space-y-2">
              {report.conflicts.map((conflict) => (
                <li key={conflict.id} className="text-xs text-amber-900">
                  <strong>{formatLabel(conflict.attribute)}:</strong>{' '}
                  {formatEvidenceValue(records.get(conflict.selectedEvidenceId)?.rawValue)}
                  {' '}conflicts with{' '}
                  {conflict.alternativeEvidenceIds
                    .map((id) => formatEvidenceValue(records.get(id)?.rawValue))
                    .join('; ')}
                </li>
              ))}
            </ul>
          </div>
        )}
      </details>
    </div>
  )
}

function SnapshotDetails({ snapshot }: { snapshot: DeepReadonly<ProductSnapshot> }) {
  const product = snapshot.rawProduct
  return (
    <div className="mt-2 text-xs text-gray-700">
      <p className="font-medium">{product.title || 'Product title unavailable'}</p>
      <p>
        {product.brand || 'Brand not listed'} · {snapshot.normalizedProduct.category.value === 'unknown'
          ? 'Category not listed'
          : formatLabel(snapshot.normalizedProduct.category.value)}
      </p>
      <p>
        {formatProductQuantity(product, snapshot)} · {product.price != null
          ? `Observed price ${formatPrice(product.price, product.currency)}`
          : product.startingPrice != null
            ? `Starting price ${formatPrice(product.startingPrice, product.startingCurrency)} (not benchmarked)`
            : 'Price unavailable'}
      </p>
      {product.asin && <p>Amazon product ID: {product.asin}</p>}
      {getSafeHttpUrl(product.productUrl) && (
        <a
          href={getSafeHttpUrl(product.productUrl)}
          target="_blank"
          rel="noreferrer"
          className="mt-1 inline-block break-all text-pink-800 underline"
        >
          View product listing
        </a>
      )}
      <p className="mt-1 text-gray-500">
        Saved on {formatTimestamp(snapshot.capturedAt)}
        {snapshot.captureTimestampSource === 'report-generation-fallback'
          ? ' (exact page capture time unavailable)'
          : ''}
      </p>
    </div>
  )
}

function CandidateReportSection({
  title,
  candidates,
  snapshots,
  records,
}: {
  title: string
  candidates: readonly DeepReadonly<ReportCandidate>[]
  snapshots: readonly DeepReadonly<ProductSnapshot>[]
  records: Map<string, DeepReadonly<EvidenceRecord>>
}) {
  const readableCandidates = candidates.filter(({ productSnapshotId }) =>
    snapshots.find(({ id }) => id === productSnapshotId)?.rawProduct.title?.trim(),
  )
  return (
    <section className="mt-5">
      <h3 className="text-sm font-semibold">{title}</h3>
      {readableCandidates.length === 0 ? (
        <p className="mt-2 text-xs text-gray-500">
          {candidates.length === 0
            ? 'No products in this group.'
            : 'Product details could not be read, so no product card is shown.'}
        </p>
      ) : (
        <ul className="mt-3 space-y-3">
          {readableCandidates.map((candidate) => (
            <li key={candidate.id} className="rounded-xl border border-gray-100 p-3">
              <CandidateReportCard
                candidate={candidate}
                snapshot={snapshots.find(({ id }) => id === candidate.productSnapshotId)}
                records={records}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function CandidateReportCard({
  candidate,
  snapshot,
  records,
}: {
  candidate: DeepReadonly<ReportCandidate>
  snapshot: DeepReadonly<ProductSnapshot> | undefined
  records: Map<string, DeepReadonly<EvidenceRecord>>
}) {
  const product = snapshot?.rawProduct
  const candidateUrl = getSafeHttpUrl(candidate.selectedVariant?.productUrl)
  return (
    <div>
      <p className="font-medium">{product?.title || 'Product details unavailable'}</p>
      <p className="mt-1 text-xs text-gray-600">
        {product?.brand || 'Brand not listed'}
        {snapshot ? ` · ${formatProductQuantity(product, snapshot)}` : ''}
        {' · '}
        {product?.price != null
          ? `Observed price ${formatPrice(product.price, product.currency)}`
          : product?.startingPrice != null
            ? `Starting price ${formatPrice(product.startingPrice, product.startingCurrency)} (not benchmarked)`
            : 'Price unavailable'}
      </p>
      {candidate.selectedVariant?.asin && (
        <p className="mt-1 text-xs text-gray-500">
          Product ID: {candidate.selectedVariant.asin}
        </p>
      )}
      {candidateUrl && (
        <a
          href={candidateUrl}
          target="_blank"
          rel="noreferrer"
          className="mt-1 inline-block break-all text-xs text-pink-800 underline"
        >
          View product listing
        </a>
      )}

      {candidate.match ? (
        <div className="mt-3 rounded-lg bg-pink-50 p-2 text-xs">
          <h4 className="font-semibold">How relevant the listing looks</h4>
          <p>{formatLabel(candidate.match.classification)} possible match · {formatPercent(candidate.match.score * 100)}%</p>
          <p className="mt-1 text-gray-600">
            This helps sort search results. It does not prove the products are equivalent.
          </p>
        </div>
      ) : (
        <p className="mt-3 rounded-lg bg-lavender-50 p-2 text-xs">
          User-selected pair · no automatic match score assigned.
        </p>
      )}
      <div className="mt-2 rounded-lg bg-gray-50 p-2 text-xs">
        <h4 className="font-semibold">Can we compare the prices?</h4>
        <p>{formatComparability(candidate.comparability.verdict)}</p>
        <p className="mt-1 text-gray-600">
          A likely match can still have a different size or missing details, so we check price and package information separately.
        </p>
        {candidate.comparability.reasons.length > 0 && (
          <p className="mt-1 text-gray-600">
            {candidate.comparability.reasons.map(explainComparabilityReason).join(' ')}
          </p>
        )}
      </div>
      <section className="mt-3">
        <h4 className="text-xs font-semibold">Price comparison</h4>
        <p className="price-scope-note">
          Product-page prices are not checkout totals. Shipping, taxes and import charges are not included unless captured.
        </p>
        <p className={`price-comparison-note is-${describePriceComparison(candidate.priceBenchmark).status}`}>
          {describePriceComparison(candidate.priceBenchmark).message}
        </p>
        {candidate.priceBenchmark.actualPriceDifference ? (
          <div className="mt-1 text-xs text-gray-700">
            <p>
              Actual price: {formatObservation(candidate.priceBenchmark.sourceActualPrice)}
              {' → '}{formatObservation(candidate.priceBenchmark.candidateActualPrice)}
            </p>
            <p>
              Difference: {formatDifference(
                candidate.priceBenchmark.actualPriceDifference.signed,
                candidate.priceBenchmark.actualPriceDifference.currency,
              )}
              {candidate.priceBenchmark.actualPriceDifference.percentageOfSource != null
                ? ` (${formatSignedPercent(candidate.priceBenchmark.actualPriceDifference.percentageOfSource)}% of source)`
                : ' (percentage unavailable: zero source price)'}
            </p>
            {candidate.priceBenchmark.unitPriceDifference ? (
              <p>
                Unit-price difference ({candidate.priceBenchmark.unitPriceDifference.standardUnit}):{' '}
                {formatDifference(
                  candidate.priceBenchmark.unitPriceDifference.signed,
                  candidate.priceBenchmark.unitPriceDifference.currency,
                )}
              </p>
            ) : (
              <p>Compatible unit-price comparison unavailable.</p>
            )}
          </div>
        ) : null}
      </section>

      <section className="mt-3">
        <h4 className="text-xs font-semibold">Product details compared</h4>
        <ul className="mt-1 space-y-2">
          {candidate.attributeComparisons.map((comparison) => {
            const evidenceCount = comparison.sourceEvidenceIds.length +
              comparison.candidateEvidenceIds.length
            return (
              <li key={comparison.attribute} className="rounded-lg border border-gray-100 p-2 text-xs">
                <p>
                  <strong>{formatLabel(comparison.attribute)}:</strong> {formatComparisonState(comparison.state)}
                  {comparison.reason ? ` — ${explainAttributeReason(comparison.reason)}` : ''}
                  {comparison.materiality === 'potentially-meaningful'
                    ? ' (potentially meaningful)'
                    : ''}
                </p>
                <details className="mt-1">
                  <summary className="cursor-pointer text-gray-500">
                    Evidence and sources ({evidenceCount})
                  </summary>
                  <EvidenceList
                    label="Original product"
                    ids={comparison.sourceEvidenceIds}
                    records={records}
                  />
                  <EvidenceList
                    label="Candidate product"
                    ids={comparison.candidateEvidenceIds}
                    records={records}
                  />
                  {!evidenceCount && <p className="text-gray-500">No evidence was captured for this attribute.</p>}
                </details>
              </li>
            )
          })}
        </ul>
      </section>

      <section className="mt-3 rounded-lg border border-pink-100 p-3">
        <h4 className="text-xs font-semibold">What the details suggest</h4>
        <p className="mt-1 text-xs font-medium">
          {formatAssessmentVerdict(candidate.assessment.verdict)}
        </p>
        <p className="mt-1 text-xs text-gray-700">{candidate.assessment.explanation}</p>
        {candidate.assessment.relevantDifferences.length > 0 && (
          <InfoList
            title="Relevant differences"
            items={candidate.assessment.relevantDifferences.map(formatLabel)}
          />
        )}
        {candidate.assessment.missingInformation.length > 0 && (
          <InfoList title="Missing information" items={candidate.assessment.missingInformation} />
        )}
        {candidate.assessment.limitations.length > 0 && (
          <InfoList title="Limitations" items={candidate.assessment.limitations} />
        )}
      </section>
    </div>
  )
}

function EvidenceList({
  label,
  ids,
  records,
}: {
  label: string
  ids: readonly string[]
  records: Map<string, DeepReadonly<EvidenceRecord>>
}) {
  const matching = ids.map((id) => records.get(id)).filter(Boolean)
  if (!matching.length) return null
  return (
    <div className="mt-1">
      <p className="font-medium">{label}</p>
      <ul className="mt-1 space-y-1 text-gray-600">
        {matching.map((record) => record && (
          <li key={record.id}>
            {formatEvidenceValue(record.rawValue)} · {formatSourceType(record.source.type)}
            {record.extractionConfidence != null
              ? ` · ${formatPercent(record.extractionConfidence * 100)}% extraction confidence`
              : ' · calculated or confidence unavailable'}
            {record.sourceReliability
              ? ` · source reliability ${formatLabel(record.sourceReliability.status)}`
              : ' · source reliability unassessed'}
          </li>
        ))}
      </ul>
    </div>
  )
}

function EvidenceRecordList({
  records,
}: {
  records: readonly DeepReadonly<EvidenceRecord>[]
}) {
  return (
    <ul className="mt-3 space-y-2">
      {records.map((record) => (
        <li key={record.id} className="border-t border-gray-100 pt-2 text-xs">
          <p>
            <strong>{formatLabel(record.attribute)}:</strong> {formatEvidenceValue(record.rawValue)}
          </p>
          {record.normalizedValue !== undefined && (
            <p className="text-gray-600">
              Normalized: {formatEvidenceValue(record.normalizedValue)}
            </p>
          )}
          <p className="text-gray-500">
            {formatSourceType(record.source.type)}
            {record.extractionConfidence != null
              ? ` · ${formatPercent(record.extractionConfidence * 100)}% extraction confidence`
              : ''}
            {' · '}{record.captureTimestampSource === 'product-extraction'
              ? 'product capture time'
              : 'report-generation time'}
            {' · '}{formatTimestamp(record.capturedAt)}
          </p>
          {getSafeHttpUrl(record.source.url) && (
            <a href={getSafeHttpUrl(record.source.url)} target="_blank" rel="noreferrer" className="break-all text-pink-800 underline">
              View product listing
            </a>
          )}
          {record.derivedFromEvidenceIds.length > 0 && (
            <p className="text-gray-500">
              {record.calculation
                ? `${formatCalculationName(record.calculation.name)} calculated from captured product facts`
                : 'Calculated from captured product facts'}
            </p>
          )}
          {record.sourceReliability && (
            <p className="text-gray-500">
              Source reliability: {formatLabel(record.sourceReliability.status)}
              {record.sourceReliability.policyVersion
                ? ` · policy ${record.sourceReliability.policyVersion}`
                : ''}
            </p>
          )}
        </li>
      ))}
    </ul>
  )
}

function InfoList({ title, items }: { title: string; items: readonly string[] }) {
  const uniqueItems = [...new Set(items.map((item) => item.trim()).filter(Boolean))]
  if (!uniqueItems.length) return null
  return (
    <div className="mt-3 text-xs">
      <h4 className="font-semibold">{title}</h4>
      <ul className="mt-1 list-disc space-y-1 pl-4 text-gray-600">
        {uniqueItems.map((item) => <li key={item}>{item}</li>)}
      </ul>
    </div>
  )
}

function formatObservation(
  price: DeepReadonly<ReportCandidate['priceBenchmark']['sourceActualPrice']>,
): string {
  if (!price) return 'unavailable'
  return formatPrice(price.amount, price.currency)
}

function formatDifference(amount: number, currency: string): string {
  const direction = amount > 0 ? 'higher' : amount < 0 ? 'lower' : 'no difference'
  return `${formatPrice(Math.abs(amount), currency)} ${direction}`
}

function formatLabel(value: string): string {
  return value.replace(/-/g, ' ').replace(/^\w/, (letter) => letter.toUpperCase())
}

function formatComparability(value: string): string {
  const labels: Record<string, string> = {
    comparable: 'Enough matching details to compare',
    'partly-comparable': 'Some details match; others are missing',
    'not-comparable': 'Not enough matching details to compare',
    unknown: 'Not enough information yet',
  }
  return labels[value] || 'Not enough information yet'
}

function explainComparabilityReason(value: string): string {
  const messages: Record<string, string> = {
    'brand-mismatch': 'The brands differ.',
    'category-mismatch': 'The product categories differ.',
    'quantity-mismatch': 'The package sizes differ.',
    'quantity-unknown': 'A package size is missing.',
    'ingredients-mismatch': 'The listed ingredients differ.',
    'materials-mismatch': 'The listed materials differ.',
  }
  return messages[value] || 'Some product details do not match or are missing.'
}

function formatComparisonState(value: string): string {
  const labels: Record<string, string> = {
    match: 'Same in the available details',
    mismatch: 'Different',
    conflicting: 'Sources disagree',
    unknown: 'Unknown',
    'not-applicable': 'Not applicable',
  }
  return labels[value] || 'Unknown'
}

function explainAttributeReason(value: string): string {
  const messages: Record<string, string> = {
    'quantity-missing': 'Package size was not found.',
    'quantity-uncertain': 'Package size could not be confirmed.',
    'brand-uncertain': 'Brand could not be confirmed.',
    'category-missing-or-unclassified': 'Category was not confirmed.',
    'ingredients-missing': 'Ingredient lists are not available for both products.',
    'materials-missing': 'Material details are not available for both products.',
    'extraction-sources-disagree': 'The available sources disagree.',
  }
  return messages[value] || 'This detail could not be confirmed.'
}

function formatAssessmentVerdict(value: string): string {
  const labels: Record<string, string> = {
    'evidence-supports': 'A product difference may help explain the price difference',
    'insufficient-evidence': 'More information is needed',
    'no-supporting-difference-found': 'No supporting difference was found',
  }
  return labels[value] || 'More information is needed'
}

function formatEvidenceValue(value: unknown): string {
  if (Array.isArray(value)) return value.map(formatEvidenceValue).join(', ')
  if (value && typeof value === 'object') {
    if ('amount' in value && 'currency' in value) {
      const amount = Number(value.amount)
      const currency = String(value.currency)
      return Number.isFinite(amount) ? formatPrice(amount, currency) : `${currency} ${String(value.amount)}`
    }
    return JSON.stringify(value) ?? String(value)
  }
  return value == null ? 'unavailable' : String(value)
}

function formatTimestamp(value: string): string {
  const timestamp = Date.parse(value)
  return Number.isFinite(timestamp)
    ? new Date(timestamp).toLocaleString()
    : 'timestamp unavailable'
}

function isReportHistoryEntry(value: unknown): value is ReportHistoryEntry {
  if (!value || typeof value !== 'object') return false
  const entry = value as ReportHistoryEntry
  return typeof entry.id === 'string' &&
    typeof entry.requestId === 'string' &&
    typeof entry.createdAt === 'string' &&
    (entry.discoveryStatus === 'candidates-found' ||
      entry.discoveryStatus === 'no-twin-found') &&
    typeof entry.sameBrandCandidateCount === 'number' &&
    typeof entry.crossBrandCandidateCount === 'number'
}

function getSafeHttpUrl(value: string | undefined): string | undefined {
  if (!value) return undefined
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || url.protocol === 'http:'
      ? url.href
      : undefined
  } catch {
    return undefined
  }
}

function isComparisonReport(value: unknown): value is DeepReadonly<ComparisonReport> {
  if (!value || typeof value !== 'object') return false
  const report = value as ComparisonReport
  return typeof report.id === 'string' &&
    typeof report.requestId === 'string' &&
    typeof report.createdAt === 'string' &&
    Array.isArray(report.productSnapshots) &&
    Array.isArray(report.sameBrandCandidates) &&
    Array.isArray(report.crossBrandCandidates) &&
    Array.isArray(report.evidenceRecords)
}

