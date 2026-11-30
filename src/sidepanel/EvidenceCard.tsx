import { useRef, useState } from 'react'
import { toPng } from 'html-to-image'
import { Download, X } from 'lucide-react'
import type {
  ComparisonReport,
  DeepReadonly,
  ReportCandidate,
} from '../core/evidenceTypes'
import { formatLabel, formatPrice, formatProductQuantity, getCandidateSnapshot, getSourceSnapshot } from './viewUtils'
import ProductImage from './ProductImage'

interface EvidenceCardProps {
  report: DeepReadonly<ComparisonReport>
  candidate: DeepReadonly<ReportCandidate>
  onClose: () => void
}

export default function EvidenceCard({
  report,
  candidate,
  onClose,
}: EvidenceCardProps) {
  const cardRef = useRef<HTMLDivElement>(null)
  const [exporting, setExporting] = useState(false)
  const [error, setError] = useState<string>()
  const source = getSourceSnapshot(report)
  const target = getCandidateSnapshot(report, candidate)
  if (!source || !target) {
    return (
      <div className="modal-backdrop" role="presentation">
        <section className="evidence-modal" role="dialog" aria-modal="true" aria-label="Evidence card">
          <button type="button" className="icon-button modal-close" aria-label="Close evidence card" onClick={onClose}><X size={18} /></button>
          <p className="state-inline-error">A captured product snapshot is unavailable.</p>
        </section>
      </div>
    )
  }
  const price = candidate.priceBenchmark.actualPriceDifference
  const unit = candidate.priceBenchmark.unitPriceDifference
  const differences = candidate.attributeComparisons.filter(
    ({ state, materiality }) => state === 'mismatch' && materiality === 'potentially-meaningful',
  )
  const conflictingAttributes = candidate.attributeComparisons.filter(
    ({ state }) => state === 'conflicting',
  )

  async function exportImage() {
    if (!cardRef.current) return
    setExporting(true)
    setError(undefined)
    try {
      const dataUrl = await toPng(cardRef.current, {
        cacheBust: true,
        pixelRatio: 2,
        backgroundColor: '#fffaf8',
      })
      const link = document.createElement('a')
      link.href = dataUrl
      link.download = `pinkyup-evidence-${report.id.slice(0, 8)}.png`
      link.click()
    } catch (exportError) {
      setError(exportError instanceof Error
        ? `Could not export this card. An image may not allow sharing: ${exportError.message}`
        : 'Could not export this evidence card.')
    } finally {
      setExporting(false)
    }
  }

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose()
    }}>
      <section className="evidence-modal" role="dialog" aria-modal="true" aria-label="Evidence card">
        <div className="modal-heading">
          <div>
            <span className="eyebrow">SHAREABLE SUMMARY</span>
            <h2>Evidence card</h2>
          </div>
          <button type="button" className="icon-button" aria-label="Close evidence card" onClick={onClose}><X size={18} /></button>
        </div>

        <div ref={cardRef} className="evidence-card-canvas">
          <div className="evidence-card-brand">
            <span className="pinky-mark">P</span>
            <span>pinkyup</span>
            <small>COMPARISON SNAPSHOT</small>
          </div>
          <h3>Two products. Captured facts.</h3>
          <div className="evidence-card-products">
            <EvidenceProduct snapshot={source} label="ORIGINAL" />
            <span className="card-vs">VS</span>
            <EvidenceProduct snapshot={target} label={candidate.mode === 'manual-comparison' ? 'YOUR PICK' : 'OTHER PRODUCT'} />
          </div>
          <div className="evidence-card-price">
            <span>OBSERVED PRICE DIFFERENCE</span>
            <strong>
              {price
                ? `${formatPrice(Math.abs(price.signed), price.currency)} ${price.signed > 0 ? 'higher' : price.signed < 0 ? 'lower' : 'the same'}`
                : 'Unavailable'}
            </strong>
            {unit && (
              <p>
                Unit price: {formatPrice(Math.abs(unit.signed), unit.currency)} per {unit.standardUnit}
                {' · '}{unit.signed > 0 ? 'higher' : unit.signed < 0 ? 'lower' : 'the same'}
              </p>
            )}
            <p className="price-scope-note">
              Product-page prices only; shipping, taxes and import charges may not be included. This is not a checkout total.
            </p>
          </div>
          <div className="evidence-card-verdict">
            <span>ASSESSMENT</span>
            <strong>{formatLabel(candidate.assessment.verdict)}</strong>
            <p>{candidate.assessment.explanation}</p>
          </div>
          {differences.length > 0 && (
            <div className="evidence-card-differences">
              <strong>Observed product differences</strong>
              <p>{differences.map(({ attribute }) => formatLabel(attribute)).join(' · ')}</p>
            </div>
          )}
          {conflictingAttributes.length > 0 && (
            <div className="evidence-card-differences">
              <strong>Conflicting source evidence</strong>
              <p>Captured sources disagree on: {conflictingAttributes.map(({ attribute }) => formatLabel(attribute)).join(' · ')}</p>
            </div>
          )}
          <p className="evidence-card-method">
            Based on captured product listings and available evidence. A measured price difference does not prove intent or establish that a premium is justified.
          </p>
          <small className="evidence-card-footer">Captured {new Date(report.createdAt).toLocaleString()} · PinkyUp local report</small>
        </div>

        {error && <p className="state-inline-error" role="alert">{error}</p>}
        <div className="modal-actions">
          <button type="button" className="button button-primary full-width" onClick={() => void exportImage()} disabled={exporting}>
            <Download size={15} /> {exporting ? 'Preparing image…' : 'Download PNG'}
          </button>
        </div>
      </section>
    </div>
  )
}

function EvidenceProduct({
  snapshot,
  label,
}: {
  snapshot: NonNullable<ReturnType<typeof getSourceSnapshot>>
  label: string
}) {
  const product = snapshot.rawProduct
  return (
    <div className="evidence-card-product">
      <small>{label}</small>
      <ProductImage src={product.imageUrl} alt={product.title || label.toLowerCase()} />
      <strong>{product.title || 'Product title unavailable'}</strong>
      <span>{product.brand || 'Brand not listed'}</span>
      <span>{formatProductQuantity(product, snapshot)}</span>
      <b>{formatPrice(product.price, product.currency)}</b>
    </div>
  )
}

