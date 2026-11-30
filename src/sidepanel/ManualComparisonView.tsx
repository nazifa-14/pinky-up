import { useState, type FormEvent } from 'react'
import { ArrowUpRight, LoaderCircle, Search, ShieldCheck } from 'lucide-react'
import type { ManualComparisonState } from '../core/manualComparisonTypes'
import type { Product } from '../core/types'
import { formatPrice, formatProductQuantity, formatTimestamp } from './viewUtils'
import ProductImage from './ProductImage'

export interface ReviewedPair {
  reportId: string
  candidateId: string
  sourceTitle: string
  candidateTitle: string
  response: 'looks-right' | 'not-a-match'
  recordedAt: string
}

interface ManualComparisonViewProps {
  sourceProduct: Partial<Product> | null
  state?: ManualComparisonState
  reviewedPairs: ReviewedPair[]
  onFetch: (url: string) => void
  onCompare: (requestId: string) => void
  onCancel: (requestId: string) => void
  onOpenReport: (reportId: string) => void
  error?: string
  busy?: boolean
}

export default function ManualComparisonView({
  sourceProduct,
  state,
  reviewedPairs,
  onFetch,
  onCompare,
  onCancel,
  onOpenReport,
  error,
  busy = false,
}: ManualComparisonViewProps) {
  const [url, setUrl] = useState(state?.url || '')
  const candidate = state?.candidateProduct
  const candidateUrl = candidate?.productUrl
    ? safeHttpsLink(candidate.productUrl)
    : undefined
  const canCompare = Boolean(candidate?.title && state?.status !== 'comparing')

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    onFetch(url.trim())
  }

  return (
    <div className="screen-stack">
      <section className="screen-heading">
        <span className="eyebrow">MANUAL PRODUCT CHECK</span>
        <h2>Compare a product by link</h2>
        <p>Paste a supported product-page link. PinkyUp will read the product details it can find.</p>
      </section>

      <section className="manual-form-panel">
        <form onSubmit={submit}>
          <label htmlFor="manual-product-url">Product page URL</label>
          <input
            id="manual-product-url"
            type="url"
            inputMode="url"
            autoComplete="url"
            placeholder="https://www.amazon.com/dp/…"
            value={url}
            onChange={(event) => setUrl(event.currentTarget.value)}
            required
            aria-describedby="manual-url-help"
          />
          <small id="manual-url-help">Currently supported: secure Amazon product pages. Search and category links are not accepted.</small>
          <button type="submit" className="button button-primary full-width" disabled={busy || !sourceProduct?.title}>
            {busy || state?.status === 'fetching'
              ? <><LoaderCircle className="spin" size={16} /> Fetching product…</>
              : <><Search size={16} /> Fetch product</>}
          </button>
        </form>

        {!sourceProduct?.title && (
          <p className="state-inline-error">Open a supported product page first so there is an original product to compare.</p>
        )}
        {error && <p className="state-inline-error" role="alert">{error}</p>}
        {state?.status === 'fetching' && (
          <div className="manual-progress" role="status">
            <LoaderCircle className="spin" size={17} />
            <span>Opening the product page and extracting available details…</span>
            <button type="button" className="text-button" onClick={() => onCancel(state.requestId)}>Cancel</button>
          </div>
        )}
        {state?.status === 'error' && (
          <div className="state-card state-error" role="alert">
            <strong>Product fetch needs another try</strong>
            <p>{state.error || 'PinkyUp could not read product details from that page.'}</p>
          </div>
        )}
      </section>

      {candidate && state && candidate.title && (
        <section className="manual-preview">
          <span className="eyebrow">FETCHED PRODUCT PREVIEW</span>
          <div className="manual-preview-card">
            <ProductImage src={candidate.imageUrl} alt={candidate.title || 'Selected product'} />
            <div className="manual-preview-copy">
              <h3>{candidate.title || 'Product title unavailable'}</h3>
              <p>{candidate.brand || 'Brand not listed'}</p>
              <p>{formatProductQuantity(candidate)}</p>
              <strong>{formatPrice(candidate.price, candidate.currency)}</strong>
              {candidateUrl && (
                <a href={candidateUrl} target="_blank" rel="noreferrer">
                  Open captured listing <ArrowUpRight size={13} />
                </a>
              )}
            </div>
          </div>
          {state.status === 'ready' || state.status === 'error' || state.status === 'comparing' ? (
            <button
              type="button"
              className="button button-primary full-width"
              disabled={!canCompare || busy}
              onClick={() => onCompare(state.requestId)}
            >
              {busy || state.status === 'comparing'
                ? <><LoaderCircle className="spin" size={16} /> Building report…</>
                : 'Compare these two'}
            </button>
          ) : null}
          {state.status === 'success' && state.reportId && (
            <div className="manual-success" role="status">
              <ShieldCheck size={17} />
              <span>Manual comparison report saved.</span>
              <button type="button" className="text-button" onClick={() => onOpenReport(state.reportId!)}>
                View comparison
              </button>
            </div>
          )}
        </section>
      )}
      {candidate && state && !candidate.title && (
        <div className="state-card state-error" role="alert">
          <strong>We couldn’t read this product</strong>
          <p>Try a product’s main listing page. PinkyUp needs a product title before it can compare the listings.</p>
        </div>
      )}

      <section className="reviewed-pairs">
        <div className="section-title-row">
          <div>
            <span className="eyebrow">YOUR REVIEW HISTORY</span>
            <h3>Reviewed pairs</h3>
          </div>
          <span className="count-pill">{reviewedPairs.length}</span>
        </div>
        {reviewedPairs.length ? (
          <ul>
            {reviewedPairs.map((pair) => (
              <li key={`${pair.reportId}:${pair.candidateId}`}>
                <button type="button" onClick={() => onOpenReport(pair.reportId)}>
                  <strong>{pair.sourceTitle}</strong>
                  <span>{pair.response === 'looks-right' ? 'Looks right' : 'Not a match'} · {formatTimestamp(pair.recordedAt)}</span>
                  <small>Compared with {pair.candidateTitle}</small>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="microcopy">Pairs you review on the Compare screen will appear here. Feedback does not change match results automatically.</p>
        )}
      </section>
    </div>
  )
}

function safeHttpsLink(value: string): string | undefined {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' ? url.href : undefined
  } catch {
    return undefined
  }
}

