import {
  ArrowDownRight,
  ArrowUpRight,
  ExternalLink,
  FileImage,
  Link2,
  LoaderCircle,
  RefreshCw,
  Sparkles,
} from 'lucide-react'
import type {
  ComparisonReport,
  DeepReadonly,
  ProductSnapshot,
  ReportCandidate,
} from '../core/evidenceTypes'
import type {
  ComparableCandidate,
  MatchingPanelState,
} from '../core/matchingWorkflow'
import type { Product } from '../core/types'
import type { CombinedMatchAssessment } from '../ml/combiner'
import {
  exportAnonymizedFeedbackJson,
  triggerFeedbackDownload,
} from '../ml/feedbackLog'
import ProductImage from './ProductImage'
import {
  formatLabel,
  formatObservedProductPrice,
  formatPercent,
  formatPrice,
  formatProductQuantity,
  formatSignedPercent,
  describePriceComparison,
  getCandidateSnapshot,
  getSourceSnapshot,
  selectedReportCandidate,
} from './viewUtils'

interface CompareViewProps {
  product: Partial<Product> | null
  matchingState?: MatchingPanelState
  report?: DeepReadonly<ComparisonReport>
  selectedCandidateId?: string
  retrying: boolean
  onRetry: () => void
  onSelectCandidate: (id: string) => void
  onOpenManual: () => void
  onFeedback: (response: 'looks-right' | 'not-a-match') => void
  onClearFeedback?: () => void
  currentFeedback?: 'looks-right' | 'not-a-match'
  onMakeEvidenceCard: () => void
  feedbackMessage?: string
  mlAssessment?: CombinedMatchAssessment
}

export default function CompareView({
  product,
  matchingState,
  report,
  selectedCandidateId,
  retrying,
  onRetry,
  onSelectCandidate,
  onOpenManual,
  onFeedback,
  onClearFeedback,
  currentFeedback,
  onMakeEvidenceCard,
  feedbackMessage,
  mlAssessment,
}: CompareViewProps) {
  const sourceSnapshot = getSourceSnapshot(report)
  const source = sourceSnapshot?.rawProduct || product
  const reportCandidate = selectedReportCandidate(report, selectedCandidateId)
  const candidateSnapshot = report && reportCandidate
    ? getCandidateSnapshot(report, reportCandidate)
    : undefined
  const liveCandidate = findLiveCandidate(matchingState, selectedCandidateId)
  const candidateProduct = candidateSnapshot?.rawProduct ||
    liveCandidate?.product.raw
  const candidateCategory = candidateSnapshot?.normalizedProduct.category.value
  const candidateTitle = reportCandidate
    ? candidateSnapshot?.rawProduct.title
    : liveCandidate?.product.title?.original
  const hasSelectedCandidate = Boolean(candidateProduct?.title?.trim() || candidateTitle?.trim())
  const hasProductTitle = Boolean(source?.title?.trim())
  const automaticResult = matchingState?.status === 'success' ||
    matchingState?.status === 'empty'
  const allLiveCandidates = automaticResult
    ? [...matchingState.result.sameBrand, ...matchingState.result.crossBrand]
    : []
  const readableCandidateCount = allLiveCandidates.filter((candidate) =>
    candidate.product.title?.original.trim(),
  ).length
  const candidateCount = automaticResult
    ? readableCandidateCount
    : 0
  const priceDifference = reportCandidate?.priceBenchmark.actualPriceDifference
  const unitDifference = reportCandidate?.priceBenchmark.unitPriceDifference
  const verdict = reportCandidate?.assessment.verdict
  const priceDirection = priceDifference?.signed

  return (
    <div className="screen-stack">
      <section className="status-strip" aria-live="polite">
        <span className={`status-dot ${matchingState?.status === 'searching' ? 'is-pulsing' : ''}`} />
        <span>
          {matchingState?.status === 'searching'
            ? `Looking for similar products${source?.retailer ? ` on ${source.retailer}` : ''}`
            : automaticResult
              ? candidateCount
                ? `Found ${candidateCount} ${candidateCount === 1 ? 'listing' : 'listings'} to review`
                : allLiveCandidates.length
                  ? 'Product listings found, but their titles could not be read'
                  : 'No similar product listings found'
              : source
                ? 'Product details found'
                : 'Ready when you are'}
        </span>
      </section>

      <section aria-label="Comparison overview" className="compare-summary">
        <div className="summary-eyebrow">
          <Sparkles size={14} />
          <span>PINKYUP PRODUCT CHECK</span>
        </div>
        <h2>
          {hasSelectedCandidate ? 'Your comparison, clearly.' : 'Find similar products.'}
        </h2>
        <p>
          {hasSelectedCandidate
            ? 'A promising listing is not proof of equivalence. Review the evidence and package size below.'
            : 'We look for similar products. A match does not mean the products or prices are the same.'}
        </p>
        {mlAssessment?.ml && (
          <div className="ml-signal" data-testid="ml-signal">
            <span>
              Experimental ML signal: {Math.round(mlAssessment.ml.score * 100)}% — {mlAssessment.ml.explanation}
            </span>
            {mlAssessment.disagreementNote && (
              <p className="ml-disagreement">{mlAssessment.disagreementNote}</p>
            )}
            <button
              type="button"
              className="secondary-button"
              onClick={() => {
                void exportAnonymizedFeedbackJson().then(triggerFeedbackDownload)
              }}
            >
              Export feedback data
            </button>
          </div>
        )}
      </section>

      {matchingState?.status === 'searching' && (
        <div className="inline-state" role="status">
          <LoaderCircle className="spin" size={17} />
          <span>Looking for more of this brand and similar products from other brands…</span>
        </div>
      )}

      {matchingState?.status === 'error' && (
        <div className="state-card state-error" role="alert">
          <strong>
            {matchingState.error.code === 'unsupported'
              ? 'This page is not a supported product listing'
              : 'We could not find similar products'}
          </strong>
          <p>
            {matchingState.error.code === 'unsupported'
              ? 'Open a retailer product page, or paste a supported product link to compare.'
              : 'The search did not finish. You can try again or compare another product by link.'}
          </p>
          {matchingState.error.code !== 'unsupported' && (
            <button type="button" className="button button-primary button-small" disabled={retrying} onClick={onRetry}>
              <RefreshCw size={14} /> {retrying ? 'Retrying…' : 'Retry search'}
            </button>
          )}
        </div>
      )}

      {!source && (
        <div className="state-card state-empty">
          <h3>No product details found</h3>
          <p>This page may not be a product listing. Open a supported retailer product page or paste a product link to get started.</p>
        </div>
      )}

      {source && !hasProductTitle && (
        <div className="state-card state-empty">
          <h3>We couldn’t read this product</h3>
          <p>Try the product’s main listing page, or paste a supported product link. We won’t show a product card until we can identify the product.</p>
        </div>
      )}

      {source && hasProductTitle && (
        <>
          <section
            aria-label="Product comparison"
            className={`pair-panel ${hasSelectedCandidate ? '' : 'is-source-only'}`}
          >
            <ProductCard
              label="ORIGINAL"
              product={source}
              snapshot={sourceSnapshot}
            />
            {hasSelectedCandidate ? (
              <>
                <div className="versus-badge" aria-hidden="true">VS</div>
                <ProductCard
                  label={reportCandidate?.mode === 'manual-comparison' ? 'YOUR PICK' : 'POSSIBLE MATCH'}
                  product={candidateProduct}
                  snapshot={candidateSnapshot}
                  fallbackTitle={candidateTitle}
                  fallbackCategory={candidateCategory}
                />
              </>
            ) : (
              <p className="source-only-note">
                {matchingState?.status === 'searching'
                  ? 'We’ll show possible matches here when the search is complete.'
                  : automaticResult
                    ? 'Select a listing below to compare it with this product.'
                    : 'Open a product page to find similar listings.'}
              </p>
            )}
          </section>

          {hasSelectedCandidate && reportCandidate && (
            <>
              <section className="price-panel" aria-label="Observed price comparison">
                <div className="price-panel-heading">
                  <div>
                    <span className="eyebrow">PRODUCT-PAGE PRICES</span>
                    <h3>Prices when captured</h3>
                  </div>
                  {priceDirection != null && (
                    <span className={`price-delta ${priceDirection > 0 ? 'is-higher' : priceDirection < 0 ? 'is-lower' : ''}`}>
                      {priceDirection > 0
                        ? <ArrowUpRight size={16} />
                        : priceDirection < 0
                          ? <ArrowDownRight size={16} />
                          : null}
                      {formatPrice(Math.abs(priceDirection), priceDifference?.currency)}
                      {priceDirection > 0 ? ' higher' : priceDirection < 0 ? ' lower' : ' same'}
                    </span>
                  )}
                </div>
                <div className="price-compare">
                  <div>
                    <span>Original</span>
                    <strong>{formatObservedProductPrice(source)}</strong>
                  </div>
                  <span className="price-arrow" aria-hidden="true">→</span>
                  <div>
                    <span>{reportCandidate?.mode === 'manual-comparison' ? 'Selected product' : 'Possible match'}</span>
                    <strong>{formatObservedProductPrice(candidateProduct)}</strong>
                  </div>
                </div>
                {unitDifference && (
                  <p className="unit-difference">
                    Unit price: {formatPrice(Math.abs(unitDifference.signed), unitDifference.currency)} {unitDifference.standardUnit}
                    {' · '}{unitDifference.signed > 0 ? 'higher' : unitDifference.signed < 0 ? 'lower' : 'the same'}
                    {unitDifference.percentageOfSource != null
                      ? ` (${formatSignedPercent(unitDifference.percentageOfSource)}%)`
                      : ''}
                  </p>
                )}
                {reportCandidate?.priceBenchmark.actualPriceDifference?.percentageOfSource != null && (
                  <p className="microcopy">
                    Actual price difference: {formatSignedPercent(reportCandidate.priceBenchmark.actualPriceDifference.percentageOfSource)}% of the original price.
                    {reportCandidate.priceBenchmark.actualPriceDifference.percentageUnavailableReason
                      ? ' Percentage unavailable for a zero baseline.'
                      : ''}
                  </p>
                )}
                <p className="price-scope-note">
                  Product-page prices only. Shipping, taxes and import charges are excluded when they are not captured; this is not a checkout total.
                </p>
                <p className={`price-comparison-note ${priceDifference ? 'is-available' : 'is-unavailable'}`}>
                  {describePriceComparison(reportCandidate.priceBenchmark).message}
                </p>
              </section>

              {reportCandidate && (
                <section className="assessment-banner" aria-label="Evidence assessment">
                  <span className={`verdict-mark verdict-${verdict || 'insufficient-evidence'}`} />
                  <div>
                    <span className="eyebrow">WHAT THE DETAILS SHOW</span>
                    <h3>{assessmentTitle(verdict)}</h3>
                    <p>{reportCandidate.assessment.explanation}</p>
                  </div>
                </section>
              )}

              <div className="compare-actions">
                {reportCandidate?.match && (
                  <>
                    <button
                      type="button"
                      className="button button-secondary"
                      aria-pressed={currentFeedback === 'looks-right'}
                      onClick={() => onFeedback('looks-right')}
                    >
                      This looks like a match
                    </button>
                    <button
                      type="button"
                      className="button button-quiet"
                      aria-pressed={currentFeedback === 'not-a-match'}
                      onClick={() => onFeedback('not-a-match')}
                    >
                      Not a match
                    </button>
                    {currentFeedback && onClearFeedback && (
                      <button type="button" className="text-button" onClick={onClearFeedback}>
                        Undo feedback
                      </button>
                    )}
                  </>
                )}
                <button type="button" className="button button-secondary" onClick={onOpenManual}>
                  <Link2 size={15} /> Compare by link
                </button>
                <button
                  type="button"
                  className="button button-primary"
                  onClick={onMakeEvidenceCard}
                  disabled={!reportCandidate}
                  title={!reportCandidate ? 'A saved comparison report is required for an evidence card.' : undefined}
                >
                  <FileImage size={15} /> Make shareable card
                </button>
              </div>
              {feedbackMessage && <p className="feedback-message" role="status">{feedbackMessage}</p>}
              {!reportCandidate && (
                <p className="microcopy">Actions that save feedback and evidence become available once the report has been saved.</p>
              )}
            </>
          )}
        </>
      )}

      {report?.discoveryStatus === 'no-twin-found' && matchingState?.status !== 'searching' && (
        <div className="state-card state-empty">
          <h3>No similar products found</h3>
          <p>You can paste another supported product link to compare products yourself.</p>
        </div>
      )}

      {source && hasProductTitle && (
        <section className="candidate-list">
          <div className="section-title-row">
            <div>
              <span className="eyebrow">DISCOVERY</span>
              <h3>Similar products to review</h3>
            </div>
            <button type="button" className="icon-button" aria-label="Compare another product by link" onClick={onOpenManual}>
              <Link2 size={17} />
            </button>
          </div>
          <CandidateOptions
            title="Same brand"
            candidates={report?.sameBrandCandidates || matchingStateResult(matchingState, 'sameBrand')}
            report={report}
            selectedCandidateId={selectedCandidateId}
            onSelect={onSelectCandidate}
            empty="No similar products from this brand were found."
          />
          <CandidateOptions
            title="Other brands"
            candidates={report?.crossBrandCandidates || matchingStateResult(matchingState, 'crossBrand')}
            report={report}
            selectedCandidateId={selectedCandidateId}
            onSelect={onSelectCandidate}
            empty="No similar products from other brands were found."
          />
          {report?.manualComparison && (
            <CandidateOptions
              title="Your manual comparisons"
              candidates={[report.manualComparison]}
              report={report}
              selectedCandidateId={selectedCandidateId}
              onSelect={onSelectCandidate}
              empty="No manual pair."
            />
          )}
        </section>
      )}

      {source && hasProductTitle && <p className="safety-note">
        A price difference alone can’t tell you why prices differ.
      </p>}
    </div>
  )
}

function ProductCard({
  label,
  product,
  snapshot,
  fallbackTitle,
  fallbackCategory,
}: {
  label: string
  product?: DeepReadonly<Partial<Product>>
  snapshot?: DeepReadonly<ProductSnapshot>
  fallbackTitle?: string
  fallbackCategory?: string
}) {
  const title = product?.title || fallbackTitle || 'Product details unavailable'
  const category = snapshot?.normalizedProduct.category.value ||
    fallbackCategory ||
    'unknown'
  return (
    <article className="product-card">
      <span className="eyebrow">{label}</span>
      <ProductImage src={product?.imageUrl} alt={title} />
      <h3>{title}</h3>
      <p className="product-brand">{product?.brand || 'Brand not listed'}</p>
      <p className="product-meta">
        {formatProductQuantity(product, snapshot)}
      </p>
      <p className="product-meta">
        Category: {category === 'unknown' ? 'Not listed' : formatLabel(category)}
      </p>
      <strong className="product-price">
        {formatObservedProductPrice(product)}
      </strong>
      {product?.price == null && product?.startingPrice != null && (
        <span className="product-price-note">Starting price only; selected price unavailable</span>
      )}
      {product?.productUrl && safeLink(product.productUrl) && (
        <a className="product-link" href={safeLink(product.productUrl)} target="_blank" rel="noreferrer">
          View listing <ExternalLink size={12} />
        </a>
      )}
    </article>
  )
}

function CandidateOptions({
  title,
  candidates,
  report,
  selectedCandidateId,
  onSelect,
  empty,
}: {
  title: string
  candidates: readonly (DeepReadonly<ReportCandidate> | ComparableCandidate)[]
  report?: DeepReadonly<ComparisonReport>
  selectedCandidateId?: string
  onSelect: (id: string) => void
  empty: string
}) {
  const readableCandidates = candidates.filter((candidate) =>
    candidateTitle(candidate, report)?.trim(),
  )
  if (!readableCandidates.length) {
    return (
      <div className="candidate-group">
        <h4>{title}</h4>
        <p className="microcopy">
          {candidates.length
            ? 'Product details could not be read, so these listings are hidden.'
            : empty}
        </p>
      </div>
    )
  }
  return (
    <div className="candidate-group">
      <h4>{title}</h4>
      <div className="candidate-chip-list">
        {readableCandidates.map((candidate) => {
          const isReportCandidate = 'productSnapshotId' in candidate
          const id = isReportCandidate
            ? candidate.id
            : candidateIdentity(candidate)
          const titleText = candidateTitle(candidate, report)
          return (
            <button
              type="button"
              key={id}
              className={`candidate-chip ${id === selectedCandidateId ? 'is-selected' : ''}`}
              onClick={() => onSelect(id)}
              aria-pressed={id === selectedCandidateId}
            >
              <span>{titleText}</span>
              <small>
                {isReportCandidate
                  ? candidate.mode === 'manual-comparison'
                    ? 'Manual pair'
                    : candidate.match
                      ? `${formatLabel(candidate.match.classification)} match`
                      : 'Saved comparison'
                  : `${formatLabel(candidate.classification)} possible match · ${formatPercent(candidate.score * 100)}%`}
              </small>
            </button>
          )
        })}
      </div>
    </div>
  )
}

function candidateTitle(
  candidate: DeepReadonly<ReportCandidate> | ComparableCandidate,
  report?: DeepReadonly<ComparisonReport>,
): string | undefined {
  if ('productSnapshotId' in candidate) {
    return report
      ? getCandidateSnapshot(report, candidate)?.rawProduct.title
      : undefined
  }
  return candidate.product.title?.original
}

function findLiveCandidate(
  state: MatchingPanelState | undefined,
  id?: string,
): ComparableCandidate | undefined {
  const result = matchingStateResult(state, 'sameBrand')
    .concat(matchingStateResult(state, 'crossBrand'))
  return result.find((candidate) => candidateIdentity(candidate) === id) || result[0]
}

function matchingStateResult(
  state: MatchingPanelState | undefined,
  key: 'sameBrand' | 'crossBrand',
): ComparableCandidate[] {
  return state?.status === 'success' || state?.status === 'empty'
    ? state.result[key]
    : []
}

function candidateIdentity(candidate: ComparableCandidate): string {
  return candidate.product.raw.asin ||
    candidate.product.raw.productUrl ||
    candidate.product.title?.value ||
    'candidate'
}

function assessmentTitle(value?: string): string {
  switch (value) {
    case 'evidence-supports': return 'Evidence supports a possible difference'
    case 'no-supporting-difference-found': return 'No supporting difference found'
    default: return 'More information is needed'
  }
}

function safeLink(value: string): string | undefined {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' ? url.href : undefined
  } catch {
    return undefined
  }
}

