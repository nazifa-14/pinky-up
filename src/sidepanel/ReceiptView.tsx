import { useEffect, useMemo, useState } from 'react'
import { LoaderCircle, Trash2 } from 'lucide-react'
import type {
  ComparisonReport,
  DeepReadonly,
  ProductSnapshot,
  ReportCandidate,
  ReportHistoryEntry,
} from '../core/evidenceTypes'
import { formatPrice, formatProductQuantity, getCandidateSnapshot, getSourceSnapshot } from './viewUtils'

interface ReceiptViewProps {
  onOpenReport: (reportId: string) => void
  onOpenHistory: () => void
}

interface ReceiptRecord {
  report: DeepReadonly<ComparisonReport>
  candidate: DeepReadonly<ReportCandidate>
  source: DeepReadonly<ProductSnapshot>
  product: DeepReadonly<ProductSnapshot>
  eligible: boolean
  needsMoreInformation: boolean
  exclusionReason?: string
}

interface ExtraCostTotal {
  amount?: number
  currency?: string
  reason?: string
}

export default function ReceiptView({ onOpenReport, onOpenHistory }: ReceiptViewProps) {
  const [records, setRecords] = useState<ReceiptRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string>()
  const [receiptClearedBefore, setReceiptClearedBefore] = useState<string>()
  const [confirmClear, setConfirmClear] = useState(false)

  async function loadReceipt() {
    setLoading(true)
    setError(undefined)
    try {
      const [listResponse, storage] = await Promise.all([
        chrome.runtime.sendMessage({ type: 'REPORT_LIST' }),
        chrome.storage.local.get(['receiptClearedBefore']),
      ])
      if (!listResponse?.success || !Array.isArray(listResponse.reports)) {
        throw new Error(listResponse?.error || 'Could not load comparison history.')
      }
      const clearedBefore = typeof storage.receiptClearedBefore === 'string'
        ? storage.receiptClearedBefore
        : undefined
      setReceiptClearedBefore(clearedBefore)
      const history = listResponse.reports.filter(isHistoryEntry) as ReportHistoryEntry[]
      const fullReports = await Promise.all(history.map(async (entry) => {
        const response = await chrome.runtime.sendMessage({
          type: 'REPORT_GET',
          reportId: entry.id,
        })
        if (!response?.success || !isComparisonReport(response.report)) {
          throw new Error(response?.error || `Could not retrieve report ${entry.id}.`)
        }
        return response.report as DeepReadonly<ComparisonReport>
      }))
      const receiptRecords = fullReports.flatMap((report) => {
        if (clearedBefore && report.createdAt <= clearedBefore) return []
        const source = getSourceSnapshot(report)
        if (!source) return []
        return [
          ...report.sameBrandCandidates.map((candidate) =>
            createReceiptRecord(report, candidate, source, 'same-brand')),
          ...report.crossBrandCandidates.map((candidate) =>
            createReceiptRecord(report, candidate, source, 'cross-brand')),
          ...(report.manualComparison
            ? [createReceiptRecord(report, report.manualComparison, source, 'manual')]
            : []),
        ]
      })
      setRecords(receiptRecords)
    } catch (loadError) {
      setError(loadError instanceof Error
        ? loadError.message
        : 'Could not load your saved comparisons.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadReceipt()
  }, [])

  const eligible = useMemo(
    () => records.filter((record) => record.eligible),
    [records],
  )
  const needsMoreInformation = useMemo(
    () => records.filter((record) => record.needsMoreInformation),
    [records],
  )
  const totals = useMemo(() => {
    return calculateExtraCost(eligible)
  }, [eligible])

  async function clearReceipt() {
    const cutoff = new Date().toISOString()
    try {
      await chrome.storage.local.set({ receiptClearedBefore: cutoff })
      setReceiptClearedBefore(cutoff)
      setRecords([])
      setConfirmClear(false)
      setError(undefined)
    } catch (clearError) {
      setError(clearError instanceof Error
        ? clearError.message
        : 'Could not clear the summary.')
    }
  }

  return (
    <div className="screen-stack">
      <section className="receipt-heading">
        <div className="receipt-topline">
          <span className="eyebrow">PINKYUP · YOUR COMPARISON SUMMARY</span>
          <span className="receipt-local">Stored on this device</span>
        </div>
        <h2>Your comparison summary</h2>
        <p>See the product pairs PinkyUp reviewed and why some could not be compared. This is not a checkout total. Shipping, taxes and import charges are not included unless captured.</p>
        <div className="receipt-metrics">
          <div>
            <strong>{records.length}</strong>
            <span>Product comparisons reviewed</span>
          </div>
          <div>
            <strong>{eligible.length}</strong>
            <span>Reliable same-brand comparisons</span>
          </div>
          <div>
            <strong>{needsMoreInformation.length}</strong>
            <span>Comparisons needing more information</span>
          </div>
        </div>
      </section>

      <div className="receipt-toolbar">
        <button type="button" className="button button-secondary" onClick={onOpenHistory}>
          Saved reports
        </button>
        <button type="button" className="button button-quiet" onClick={() => setConfirmClear(true)} disabled={!records.length && !receiptClearedBefore}>
          <Trash2 size={15} /> Clear summary
        </button>
      </div>

      {confirmClear && (
        <div className="confirm-card" role="dialog" aria-label="Confirm clearing digital comparison summary">
          <strong>Clear this summary?</strong>
          <p>This hides these pairs from the summary but keeps saved reports and product details intact.</p>
          <div>
            <button type="button" className="button button-primary button-small" onClick={() => void clearReceipt()}>Clear summary</button>
            <button type="button" className="button button-quiet button-small" onClick={() => setConfirmClear(false)}>Cancel</button>
          </div>
        </div>
      )}

      {error && <p className="state-inline-error" role="alert">{error}</p>}
      {loading ? (
        <p className="inline-state" role="status"><LoaderCircle className="spin" size={16} /> Loading your saved comparisons…</p>
      ) : records.length === 0 ? (
        <div className="state-card state-empty">
          <h3>No comparisons to summarize yet</h3>
          <p>When PinkyUp finds products to compare, you’ll see them here along with any limits on the price comparison.</p>
        </div>
      ) : (
        <>
          <section className="receipt-list">
            <div className="section-title-row">
              <div>
                <span className="eyebrow">SAME-BRAND PRICE COMPARISONS</span>
                <h3>Comparisons with enough information</h3>
              </div>
            </div>
            {eligible.length ? eligible.map((record) => (
              <ReceiptEntry key={`${record.report.id}:${record.candidate.id}`} record={record} onOpenReport={onOpenReport} />
            )) : <p className="microcopy">No pairs had enough matching product and price details for a reliable comparison.</p>}
          </section>

          <section className="receipt-total">
            <span className="eyebrow">ESTIMATED PRICE DIFFERENCE</span>
            {totals.amount != null
              ? <p><strong>{formatPrice(totals.amount, totals.currency)}</strong></p>
              : <p>{totals.reason}</p>}
            <small>Only higher prices from comparable same-brand pairs are added. Totals need one confirmed currency and distinct products. This is not a checkout total; shipping, taxes and import charges may not be included.</small>
          </section>

          {records.some((record) => !record.eligible) && (
            <details className="receipt-exclusions">
              <summary>
                Other comparisons ({records.filter((record) => !record.eligible).length})
              </summary>
              <p className="microcopy">
                Cross-brand and manually selected products stay separate from the same-brand total. Other pairs may need more information.
              </p>
              {records.filter((record) => !record.eligible).map((record) => (
                <ReceiptEntry key={`${record.report.id}:${record.candidate.id}`} record={record} onOpenReport={onOpenReport} />
              ))}
            </details>
          )}
          <p className="receipt-period">Showing comparisons saved {receiptClearedBefore ? `after ${new Date(receiptClearedBefore).toLocaleString()}` : 'in your report history'}.</p>
        </>
      )}
      <p className="microcopy">Your saved comparisons stay on this device.</p>
    </div>
  )
}

function createReceiptRecord(
  report: DeepReadonly<ComparisonReport>,
  candidate: DeepReadonly<ReportCandidate>,
  source: DeepReadonly<ProductSnapshot>,
  group: 'same-brand' | 'cross-brand' | 'manual',
): ReceiptRecord {
  const product = getCandidateSnapshot(report, candidate)
  let exclusionReason = ''
  if (!product) exclusionReason = 'Product details for this listing are unavailable.'
  else if (group === 'cross-brand') exclusionReason = 'Pairs from other brands are shown separately and are not part of this same-brand total.'
  else if (group === 'manual') exclusionReason = 'Pairs you selected yourself are kept separate from automatically found pairs.'
  else if (candidate.comparability.verdict !== 'comparable') {
    exclusionReason = 'There is not enough matching product information for a like-for-like comparison.'
  } else if (candidate.attributeComparisons.find(({ attribute }) => attribute === 'brand')?.state !== 'match') {
    exclusionReason = 'The brand could not be confirmed as the same.'
  } else if (candidate.attributeComparisons.find(({ attribute }) => attribute === 'quantity')?.state !== 'match') {
    exclusionReason = 'The package sizes could not be confirmed as like-for-like.'
  } else if (!candidate.priceBenchmark.actualPriceDifference || !candidate.priceBenchmark.unitPriceDifference) {
    exclusionReason = explainUnavailablePrice(candidate.priceBenchmark.unavailableReasons)
  } else if (candidate.priceBenchmark.dataQualityFlags.some((flag) =>
    flag.includes('stale') || flag.includes('confidence-unavailable'),
  )) {
    exclusionReason = 'The price may be old or could not be confirmed well enough.'
  } else if (!hasCurrencyEvidence(report, source, product)) {
    exclusionReason = 'The currency could not be confirmed from the product information.'
  }
  return {
    report,
    candidate,
    source,
    product: product || source,
    eligible: !exclusionReason,
    needsMoreInformation: group === 'same-brand' && Boolean(exclusionReason),
    exclusionReason: exclusionReason || undefined,
  }
}

function calculateExtraCost(records: readonly ReceiptRecord[]): ExtraCostTotal {
  if (!records.length) {
    return { reason: 'No like-for-like pairs are available to add.' }
  }
  const seenProducts = new Set<string>()
  let currency: string | undefined
  let amount = 0

  for (const record of records) {
    const difference = record.candidate.priceBenchmark.actualPriceDifference
    const sourceIdentity = receiptProductIdentity(record.source)
    const candidateIdentity = receiptProductIdentity(record.product)
    if (!difference || !Number.isFinite(difference.signed)) {
      return { reason: 'A price difference could not be confirmed for every pair.' }
    }
    if (!/^[A-Z]{3}$/.test(difference.currency)) {
      return { reason: 'The total is unavailable because a currency could not be confirmed.' }
    }
    if (!sourceIdentity || !candidateIdentity) {
      return { reason: 'The total is unavailable because a product listing could not be identified.' }
    }
    if (currency && currency !== difference.currency) {
      return { reason: 'The total is unavailable because the pairs use different currencies.' }
    }
    if (
      sourceIdentity === candidateIdentity ||
      seenProducts.has(sourceIdentity) ||
      seenProducts.has(candidateIdentity)
    ) {
      return { reason: 'The total is unavailable because a product appears in more than one pair.' }
    }
    currency = difference.currency
    seenProducts.add(sourceIdentity)
    seenProducts.add(candidateIdentity)
    amount += Math.max(0, difference.signed)
  }

  return currency
    ? { amount, currency }
    : { reason: 'No like-for-like pairs are available to add.' }
}

function receiptProductIdentity(snapshot: DeepReadonly<ProductSnapshot>): string | undefined {
  const product = snapshot.rawProduct
  if (product.asin) return `asin:${product.asin.trim().toUpperCase()}`
  if (!product.productUrl) return undefined
  try {
    const url = new URL(product.productUrl)
    const hostname = url.hostname.toLowerCase().replace(/^www\./, '')
    const pathname = url.pathname.replace(/\/+$/, '') || '/'
    return `url:${hostname}${pathname}`
  } catch {
    return undefined
  }
}

function hasCurrencyEvidence(
  report: DeepReadonly<ComparisonReport>,
  source: DeepReadonly<ProductSnapshot>,
  candidate: DeepReadonly<ProductSnapshot> | undefined,
): boolean {
  if (!candidate) return false
  return [source.id, candidate.id].every((snapshotId) =>
    report.evidenceRecords.some((record) =>
      record.productSnapshotId === snapshotId &&
      record.attribute === 'currency' &&
      record.extractionConfidence != null &&
      record.extractionConfidence > 0,
    ),
  )
}

function ReceiptEntry({
  record,
  onOpenReport,
}: {
  record: ReceiptRecord
  onOpenReport: (reportId: string) => void
}) {
  const difference = record.candidate.priceBenchmark.actualPriceDifference
  return (
    <article className={`receipt-entry ${record.eligible ? '' : 'is-excluded'}`}>
      <div className="receipt-entry-top">
        <div>
          <strong>{record.source.rawProduct.title || 'Original product unavailable'}</strong>
          <span>compared with</span>
          <strong>{record.product.rawProduct.title || 'Candidate unavailable'}</strong>
        </div>
        <span className="receipt-entry-delta">
          {record.eligible && difference
            ? `${difference.signed > 0 ? '+' : ''}${formatPrice(difference.signed, difference.currency)}`
            : 'Excluded'}
        </span>
      </div>
      <p>
        Original product: {formatProductQuantity(record.source.rawProduct, record.source)}
        {' · '}Other product: {formatProductQuantity(record.product.rawProduct, record.product)}
      </p>
      {record.exclusionReason && (
        <details className="receipt-exclusion-reason">
          <summary>Why not included</summary>
          <p>{record.exclusionReason}</p>
        </details>
      )}
      <button type="button" className="text-button" onClick={() => onOpenReport(record.report.id)}>
        View saved comparison
      </button>
    </article>
  )
}

function explainUnavailablePrice(reasons: readonly string[]): string {
  const explanations: Record<string, string> = {
    'missing-price': 'An actual product price is missing.',
    'starting-price-only': 'Only a “from” price was found, not the selected product’s price.',
    'uncertain-price': 'The product price could not be confirmed.',
    'conflicting-price': 'The available price information disagrees.',
    'unknown-currency': 'The currency could not be confirmed.',
    'currency-incompatible': 'The prices use different currencies and are not converted.',
    'quantity-unknown': 'A package size is missing.',
    'quantity-incompatible': 'The package sizes use units that cannot be compared.',
    'conflicting-quantity': 'The available package-size information disagrees.',
    'unit-price-unavailable': 'A compatible unit price is not available for both products.',
  }
  return reasons.map((reason) => explanations[reason]).find(Boolean) ||
    'Price and package-size details are incomplete, so no reliable comparison is available.'
}

function isHistoryEntry(value: unknown): value is ReportHistoryEntry {
  return Boolean(
    value && typeof value === 'object' &&
    typeof (value as ReportHistoryEntry).id === 'string',
  )
}

function isComparisonReport(value: unknown): value is ComparisonReport {
  if (!value || typeof value !== 'object') return false
  const report = value as ComparisonReport
  return typeof report.id === 'string' &&
    Array.isArray(report.productSnapshots) &&
    Array.isArray(report.sameBrandCandidates) &&
    Array.isArray(report.crossBrandCandidates)
}

