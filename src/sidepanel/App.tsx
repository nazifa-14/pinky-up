import { useEffect, useState } from 'react'
import type {
  ComparableCandidate,
  MatchingPanelState,
  ProductMatchingWorkflowResult,
} from '../core/matchingWorkflow'
import type { Product, ProductConflict } from '../core/types'
import { logProductPriceTrace } from '../core/priceTrace'
import {
  ArrowRight,
  Heart,
  LoaderCircle,
  Search,
  ShieldCheck,
} from 'lucide-react'

export default function App() {
  const [product, setProduct] = useState<Partial<Product> | null>(null)
  const [matchingState, setMatchingState] = useState<MatchingPanelState>()
  const [showInfo, setShowInfo] = useState(false)
  const [retrying, setRetrying] = useState(false)

  useEffect(() => {
    chrome.storage.local.get(['currentProduct', 'matchingState'], (result) => {
      logProductPriceTrace('sidepanel.storage.read', result.currentProduct)
      setProduct(result.currentProduct || null)
      setMatchingState(parseMatchingPanelState(result.matchingState))
    })

    const handleStorageChange = (
      changes: { [key: string]: chrome.storage.StorageChange },
    ) => {
      if (changes.currentProduct) {
        logProductPriceTrace('sidepanel.storage.changed', changes.currentProduct.newValue)
        setProduct(changes.currentProduct.newValue || null)
      }
      if (changes.matchingState) {
        setMatchingState(parseMatchingPanelState(changes.matchingState.newValue))
      }
    }

    chrome.storage.onChanged.addListener(handleStorageChange)
    return () => chrome.storage.onChanged.removeListener(handleStorageChange)
  }, [])

  useEffect(() => {
    logProductPriceTrace('sidepanel.render', product)
  }, [product])

  useEffect(() => {
    if (matchingState?.status !== 'searching') setRetrying(false)
  }, [matchingState])

  async function retrySearch() {
    const requestId = matchingState?.requestId || 'retry-pending'
    setRetrying(true)
    setMatchingState({ status: 'searching', requestId })
    try {
      const response = await chrome.runtime.sendMessage({ type: 'RETRY_MATCHING' })
      if (!response?.success) {
        throw new Error(response?.error || 'Could not retry the product search.')
      }
    } catch (error) {
      setRetrying(false)
      setMatchingState({
        status: 'error',
        requestId,
        error: {
          code: 'unavailable',
          message: error instanceof Error
            ? error.message
            : 'Could not retry the product search.',
        },
      })
    }
  }

  const hasProduct = Boolean(
    product && (
      product.title || product.brand || product.price != null ||
      product.imageUrl || product.asin || product.size
    ),
  )

  return (
    <main className="min-h-screen bg-[#fffafc] p-5 text-[#29232b]">
      <header className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Heart className="text-pink-600" size={25} />
          <h1 className="text-2xl font-bold">PinkyUp</h1>
        </div>
        <span className="rounded-full bg-pink-100 px-3 py-1 text-xs text-pink-700">
          BETA
        </span>
      </header>

      <p className="mt-2 text-sm text-gray-500">
        Smarter shopping. Fairer prices.
      </p>

      <section className="mt-8 rounded-2xl border border-pink-100 bg-white p-5">
        <div className="flex items-center gap-2">
          <Search className="text-pink-600" size={20} />
          <h2 className="font-semibold">Product comparison</h2>
        </div>
        <p className="mt-3 text-sm leading-6 text-gray-600">
          Visit a product page to find potential product twins and review how
          similar they are.
        </p>

        <div className="mt-5 rounded-xl bg-pink-50 p-4">
          {hasProduct && product ? (
            <div>
              <p className="text-sm font-semibold text-green-700">
                Product detected
              </p>
              {product.imageUrl && (
                <img
                  src={product.imageUrl}
                  alt={product.title || 'Detected product'}
                  className="mt-3 h-24 w-24 rounded-lg object-contain"
                />
              )}
              <h3 className="mt-3 font-medium">
                {product.title || 'Product details'}
              </h3>
              <p className="mt-1 text-sm text-gray-600">
                {product.brand || 'Brand unavailable'}
              </p>
              <p className="mt-2 font-semibold">
                {product.price != null
                  ? formatPrice(product.currency, product.price)
                  : product.startingPrice != null
                    ? `From ${formatPrice(product.startingCurrency, product.startingPrice)}`
                    : 'Price unavailable'}
              </p>
              <p className="mt-1 text-xs text-gray-500">
                {product.size || 'Size unavailable'}
              </p>
              {product.conflicts?.length ? (
                <ConflictNotice conflicts={product.conflicts} />
              ) : null}
            </div>
          ) : (
            <div>
              <p className="text-sm font-medium">No product detected yet</p>
              <p className="mt-1 text-xs text-gray-500">
                Open a retailer product page to get started.
              </p>
            </div>
          )}
        </div>

        {hasProduct && (
          <MatchingResults
            state={matchingState}
            retrying={retrying}
            onRetry={retrySearch}
          />
        )}
      </section>

      <section className="mt-6">
        <h3 className="font-semibold">How PinkyUp helps</h3>
        <div className="mt-4 space-y-4">
          <Feature
            title="Find product twins"
            description="Discover similar products marketed to different genders."
          />
          <Feature
            title="Compare unit prices"
            description="Check whether one version costs more per unit."
          />
          <Feature
            title="Check comparability"
            description="Review ingredients, size and product similarities."
          />
        </div>
      </section>

      <button
        onClick={() => setShowInfo(!showInfo)}
        className="mt-7 flex w-full items-center justify-between rounded-xl border border-gray-200 bg-white p-4 text-sm"
      >
        <span className="flex items-center gap-2">
          <ShieldCheck size={18} className="text-pink-600" />
          How PinkyUp works
        </span>
        <ArrowRight size={16} />
      </button>

      {showInfo && (
        <p className="mt-2 rounded-xl bg-pink-50 p-4 text-xs leading-5 text-gray-600">
          PinkyUp compares product details to identify potential similarities.
          A price difference alone does not prove discrimination.
        </p>
      )}

      <footer className="mt-8 text-center text-xs text-gray-400">
        PinkyUp · Shop with awareness
      </footer>
    </main>
  )
}

function MatchingResults({
  state,
  retrying,
  onRetry,
}: {
  state?: MatchingPanelState
  retrying: boolean
  onRetry: () => void
}) {
  return (
    <section aria-label="Product matches" className="mt-6 border-t border-pink-100 pt-5">
      <h3 className="font-semibold">Product matches</h3>
      {(!state || state.status === 'idle') && (
        <p className="mt-3 text-sm text-gray-600">
          Waiting for complete product details before searching.
        </p>
      )}
      {state?.status === 'searching' && (
        <p role="status" className="mt-3 flex items-center gap-2 text-sm text-gray-600">
          <LoaderCircle className="animate-spin text-pink-600" size={16} />
          Searching for product candidates…
        </p>
      )}
      {state?.status === 'error' && (
        <div role="alert" className="mt-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-800">
          <p>{state.error.message}</p>
          {state.error.code !== 'unsupported' && (
            <button
              type="button"
              disabled={retrying}
              onClick={onRetry}
              className="mt-3 rounded-lg bg-pink-600 px-3 py-2 text-white disabled:opacity-60"
            >
              Retry search
            </button>
          )}
        </div>
      )}
      {(state?.status === 'empty' || state?.status === 'success') && (
        <div className="mt-4 space-y-5">
          {state.result.sameBrandNoTwinFound && (
            <p className="rounded-lg bg-gray-50 p-3 text-sm text-gray-700">
              No Twin Found in the same-brand results.
            </p>
          )}
          <CandidateSection
            title="Same-brand product twins"
            emptyMessage="No same-brand product twins were found."
            candidates={state.result.sameBrand}
          />
          <CandidateSection
            title="Cross-brand equivalents"
            subtitle="Separate from same-brand results; not eligible for same-brand totals."
            emptyMessage="No cross-brand equivalents were found."
            candidates={state.result.crossBrand}
          />
        </div>
      )}
    </section>
  )
}

function CandidateSection({
  title,
  subtitle,
  emptyMessage,
  candidates,
}: {
  title: string
  subtitle?: string
  emptyMessage: string
  candidates: ComparableCandidate[]
}) {
  return (
    <section>
      <h4 className="text-sm font-semibold">{title}</h4>
      {subtitle && <p className="mt-1 text-xs text-gray-500">{subtitle}</p>}
      {candidates.length === 0 ? (
        <p className="mt-2 text-sm text-gray-500">{emptyMessage}</p>
      ) : (
        <ul className="mt-3 space-y-3">
          {candidates.map((candidate, index) => (
            <li
              key={candidate.product.raw.asin || candidate.product.raw.productUrl || candidate.product.title?.value || index}
              className="rounded-xl border border-gray-100 bg-white p-3"
            >
              <div className="flex gap-3">
                {candidate.product.raw.imageUrl && (
                  <img
                    src={candidate.product.raw.imageUrl}
                    alt=""
                    className="h-16 w-16 shrink-0 rounded-lg object-contain"
                  />
                )}
                <div className="min-w-0">
                  <a
                    href={candidate.product.raw.productUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="font-medium text-pink-800 underline"
                  >
                    {candidate.product.title?.value || 'Product details unavailable'}
                  </a>
                  <p className="mt-1 text-xs text-gray-600">
                    {candidate.product.brand?.value || 'Brand unavailable'}
                    {candidate.product.raw.size ? ` · ${candidate.product.raw.size}` : ''}
                  </p>
                  <p className="mt-1 text-xs text-gray-600">
                    {candidate.product.raw.price != null
                      ? formatPrice(candidate.product.raw.currency, candidate.product.raw.price)
                      : 'Price unavailable'}
                  </p>
                </div>
              </div>
              <div className="mt-3 grid gap-3 text-xs">
                <div>
                  <p className="font-semibold text-pink-800">Match strength</p>
                  <p className="mt-1 font-medium">
                    {candidate.classification} · {Math.round(candidate.score * 100)}%
                  </p>
                  <p className="mt-1 text-gray-600">
                    How closely this listing matches the search; this is not a
                    comparability verdict.
                  </p>
                  {getMatchDetails(candidate.reasons).length > 0 && (
                    <p className="mt-1 text-gray-600">
                      {getMatchDetails(candidate.reasons)
                        .map(humanizeReason)
                        .join(' · ')}
                    </p>
                  )}
                </div>
                <div>
                  <p className="font-semibold text-gray-800">Comparability</p>
                  <p className="mt-1 font-medium">
                    {formatVerdict(candidate.comparability.verdict)}
                  </p>
                  <p className="mt-1 text-gray-600">
                    Whether known product attributes support a like-for-like
                    comparison, evaluated separately from match strength.
                  </p>
                  <ul aria-label="Comparability attributes" className="mt-1 space-y-1 text-gray-600">
                    {Object.entries(candidate.comparability.attributes)
                      .map(([attribute, comparison]) => comparison ? (
                        <li key={attribute}>
                          {formatFieldLabel(attribute)}: {comparison.state}
                          {comparison.reason
                            ? ` (${humanizeReason(comparison.reason)})`
                            : ''}
                        </li>
                      ) : null)}
                  </ul>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function formatPrice(currency: string | undefined, price: number): string {
  if (currency && /^[€£₹₩₽₺₫¥$]+$/.test(currency)) {
    const amount = currency === '$' ? price.toFixed(2) : String(price)
    return `${currency}${amount}`
  }
  return [currency, price].filter(Boolean).join(' ')
}

function formatVerdict(verdict: string): string {
  return verdict.replace(/-/g, ' ').replace(/^\w/, (letter) => letter.toUpperCase())
}

function getMatchDetails(reasons: string[]): string[] {
  return reasons.filter((reason) =>
    reason.startsWith('title-similarity-') ||
    reason === 'within-near-tie-threshold',
  )
}

function humanizeReason(reason: string): string {
  return reason
    .replace(/-([0-9]\.[0-9]{2})$/, ' ($1)')
    .replace(/-/g, ' ')
    .replace(/^\w/, (letter) => letter.toUpperCase())
}

function ConflictNotice({ conflicts }: { conflicts: ProductConflict[] }) {
  return (
    <div aria-label="Conflicting product details" className="mt-3 rounded-lg bg-amber-50 p-3 text-xs text-amber-900">
      <p className="font-semibold">Conflicting product details</p>
      <ul className="mt-1 space-y-1">
        {conflicts.map((conflict, index) => (
          <li key={`${conflict.field}-${index}`}>
            <span className="font-medium">{formatFieldLabel(conflict.field)}:</span>{' '}
            selected {formatConflictSource(conflict.chosen)}; differs from{' '}
            {conflict.alternatives.map(formatConflictSource).join('; ')}.
          </li>
        ))}
      </ul>
    </div>
  )
}

function formatConflictSource(
  value: ProductConflict['chosen'],
): string {
  const sourceNames = {
    jsonld: 'JSON-LD',
    meta: 'metadata',
    dom: 'page markup',
    adapter: 'retailer adapter',
  }
  const confidence = Math.round(value.confidence * 100)
  return `${sourceNames[value.source]} (${confidence}% confidence): “${formatConflictValue(value.value)}”`
}

function formatConflictValue(value: unknown): string {
  const text = Array.isArray(value) ? value.join(', ') : String(value)
  return text.length > 100 ? `${text.slice(0, 97)}…` : text
}

function formatFieldLabel(field: string): string {
  return field.replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/^\w/, (letter) => letter.toUpperCase())
}

function parseMatchingPanelState(value: unknown): MatchingPanelState | undefined {
  if (!value || typeof value !== 'object') return undefined
  const state = value as Record<string, unknown>
  if (typeof state.requestId !== 'string') return undefined
  if (state.status === 'idle' || state.status === 'searching') {
    return { status: state.status, requestId: state.requestId }
  }
  if (state.status === 'success' || state.status === 'empty') {
    if (isProductMatchingWorkflowResult(state.result)) {
      return {
        status: state.status,
        requestId: state.requestId,
        result: state.result,
      }
    }
    return undefined
  }
  if (state.status === 'error' && isMatchingError(state.error)) {
    return {
      status: 'error',
      requestId: state.requestId,
      error: state.error,
    }
  }
  return undefined
}

function isProductMatchingWorkflowResult(
  value: unknown,
): value is ProductMatchingWorkflowResult {
  if (!value || typeof value !== 'object') return false
  const result = value as Record<string, unknown>
  return Array.isArray(result.queries) &&
    Array.isArray(result.sameBrand) &&
    Array.isArray(result.crossBrand) &&
    typeof result.sameBrandNoTwinFound === 'boolean' &&
    typeof result.crossBrandNoTwinFound === 'boolean'
}

function isMatchingError(
  value: unknown,
): value is { code: string; message: string } {
  if (!value || typeof value !== 'object') return false
  const error = value as Record<string, unknown>
  return typeof error.code === 'string' && typeof error.message === 'string'
}

function Feature({
  title,
  description,
}: {
  title: string
  description: string
}) {
  return (
    <div className="flex gap-3">
      <Heart size={18} className="mt-1 shrink-0 text-pink-500" />
      <div>
        <h4 className="text-sm font-medium">{title}</h4>
        <p className="mt-1 text-xs leading-5 text-gray-500">{description}</p>
      </div>
    </div>
  )
}
