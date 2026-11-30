import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { MoreHorizontal, Settings2, X } from 'lucide-react'
import type {
  ComparisonReport,
  DeepReadonly,
  ReportCandidate,
} from '../core/evidenceTypes'
import type { ManualComparisonState } from '../core/manualComparisonTypes'
import type {
  MatchingPanelState,
  ProductMatchingWorkflowResult,
} from '../core/matchingWorkflow'
import type { Product } from '../core/types'
import { hasSameProductIdentity } from '../core/productIdentity'
import CompareView from './CompareView'
import DiffView from './DiffView'
import EvidenceCard from './EvidenceCard'
import ManualComparisonView, { type ReviewedPair } from './ManualComparisonView'
import ReceiptView from './ReceiptView'
import ReportPanel from './ReportPanel'
import { selectedReportCandidate } from './viewUtils'

type PrimaryView = 'compare' | 'diff' | 'receipt'

export default function App() {
  const [product, setProduct] = useState<Partial<Product> | null>(null)
  const [matchingState, setMatchingState] = useState<MatchingPanelState>()
  const [manualState, setManualState] = useState<ManualComparisonState>()
  const [reportId, setReportId] = useState<string>()
  const [report, setReport] = useState<DeepReadonly<ComparisonReport>>()
  const [activeView, setActiveView] = useState<PrimaryView>('compare')
  const [selectedCandidateId, setSelectedCandidateId] = useState<string>()
  const [showManual, setShowManual] = useState(false)
  const [showMenu, setShowMenu] = useState(false)
  const [showHistory, setShowHistory] = useState(false)
  const [showAbout, setShowAbout] = useState(false)
  const [showEvidenceCard, setShowEvidenceCard] = useState(false)
  const [retrying, setRetrying] = useState(false)
  const [manualBusy, setManualBusy] = useState(false)
  const [manualError, setManualError] = useState<string>()
  const [feedbackMessage, setFeedbackMessage] = useState<string>()
  const [reviewedPairs, setReviewedPairs] = useState<ReviewedPair[]>([])
  const [reportVersion, setReportVersion] = useState(0)
  const currentProductRef = useRef<Partial<Product> | null>(null)
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([])

  useEffect(() => {
    chrome.storage.local.get([
      'currentProduct',
      'matchingState',
      'manualComparison',
    ]).then((result) => {
      const currentProduct = isPartialProduct(result.currentProduct)
        ? result.currentProduct
        : null
      const storedManual = parseManualState(result.manualComparison)
      currentProductRef.current = currentProduct
      setProduct(currentProduct)
      setMatchingState(parseMatchingPanelState(result.matchingState))
      setManualState(
        storedManual && currentProduct &&
          hasSameProductIdentity(storedManual.sourceProduct, currentProduct)
          ? storedManual
          : undefined,
      )
    }).catch((error) => {
      console.error('[PinkyUp] Could not load side-panel state:', error)
    })

    const handleStorageChange = (
      changes: { [key: string]: chrome.storage.StorageChange },
    ) => {
      if (changes.currentProduct) {
        const nextProduct = isPartialProduct(changes.currentProduct.newValue)
          ? changes.currentProduct.newValue
          : null
        const previousProduct = currentProductRef.current
        currentProductRef.current = nextProduct
        setProduct(nextProduct)
        if (
          previousProduct &&
          (!nextProduct || !hasSameProductIdentity(previousProduct, nextProduct))
        ) {
          setReportId(undefined)
          setReport(undefined)
          setManualState(undefined)
          setSelectedCandidateId(undefined)
        }
      }
      if (changes.matchingState) {
        setMatchingState(parseMatchingPanelState(changes.matchingState.newValue))
      }
      if (changes.manualComparison) {
        const nextManual = parseManualState(changes.manualComparison.newValue)
        const currentProduct = currentProductRef.current
        setManualState(
          nextManual && currentProduct &&
            hasSameProductIdentity(nextManual.sourceProduct, currentProduct)
            ? nextManual
            : undefined,
        )
      }
    }

    chrome.storage.onChanged.addListener(handleStorageChange)
    return () => chrome.storage.onChanged.removeListener(handleStorageChange)
  }, [])

  useEffect(() => {
    const activeManualState = manualState && product &&
      hasSameProductIdentity(manualState.sourceProduct, product)
      ? manualState
      : undefined
    const newReportId = activeManualState?.reportId ||
      (matchingState?.status === 'success' || matchingState?.status === 'empty'
        ? matchingState.reportId
        : undefined)
    setReportId(newReportId)
  }, [manualState?.reportId, matchingState, product])

  useEffect(() => {
    if (!reportId) {
      setReport(undefined)
      return
    }
    let active = true
    setReport(undefined)
    void chrome.runtime.sendMessage({ type: 'REPORT_GET', reportId })
      .then((response) => {
        if (!active) return
        if (!response?.success || !isComparisonReport(response.report)) {
          throw new Error(response?.error || 'Could not load the selected report.')
        }
        setReport(response.report)
      })
      .catch((error) => {
        if (!active) return
        console.error('[PinkyUp] Could not load selected comparison report:', error)
      })
    return () => {
      active = false
    }
  }, [reportId])

  useEffect(() => {
    if (!report) return
    const candidates = getReportCandidates(report)
    const currentExists = candidates.some(({ id }) => id === selectedCandidateId)
    if (!currentExists) setSelectedCandidateId(candidates[0]?.id)
  }, [report, selectedCandidateId])

  useEffect(() => {
    void chrome.runtime.sendMessage({ type: 'COMPARISON_FEEDBACK_LIST' })
      .then((response) => {
        if (!response?.success || !response.feedback || typeof response.feedback !== 'object') return
        const values = Object.values(response.feedback as Record<string, unknown>)
          .filter(isReviewedPair)
          .sort((left, right) => right.recordedAt.localeCompare(left.recordedAt))
        setReviewedPairs(values)
      })
      .catch((error) => {
        console.error('[PinkyUp] Could not load reviewed comparison pairs:', error)
      })
  }, [])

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
          message: error instanceof Error ? error.message : 'Could not retry the product search.',
        },
      })
    }
  }

  async function fetchManualProduct(url: string) {
    setManualError(undefined)
    setManualBusy(true)
    try {
      const response = await chrome.runtime.sendMessage({ type: 'MANUAL_FETCH', url })
      if (!response?.success) {
        throw new Error(response?.error || 'Could not fetch the product page.')
      }
      setShowManual(true)
    } catch (error) {
      setManualError(error instanceof Error ? error.message : 'Could not fetch the product page.')
    } finally {
      setManualBusy(false)
    }
  }

  async function compareManualPair(requestId: string) {
    setManualError(undefined)
    setManualBusy(true)
    try {
      const response = await chrome.runtime.sendMessage({
        type: 'MANUAL_COMPARE',
        requestId,
      })
      if (!response?.success) {
        throw new Error(response?.error || 'Could not compare the selected products.')
      }
      setShowManual(false)
      setActiveView('compare')
      if (typeof response.reportId === 'string') setReportId(response.reportId)
    } catch (error) {
      setManualError(error instanceof Error
        ? error.message
        : 'Could not compare the selected products.')
    } finally {
      setManualBusy(false)
    }
  }

  async function cancelManualFetch(requestId: string) {
    await chrome.runtime.sendMessage({ type: 'MANUAL_CANCEL', requestId })
  }

  async function saveFeedback(response: 'looks-right' | 'not-a-match' | 'clear') {
    if (!report || !selectedCandidate) return
    try {
      const saved = await chrome.runtime.sendMessage({
        type: 'COMPARISON_FEEDBACK',
        reportId: report.id,
        candidateId: selectedCandidate.id,
        response,
      })
      if (!saved?.success) throw new Error(saved?.error || 'Could not save your feedback.')
      setFeedbackMessage(
        response === 'clear'
          ? 'Feedback removed.'
          : response === 'looks-right'
            ? 'Thanks. Your feedback is saved and does not change the match result.'
            : 'Thanks. Your feedback is saved; the evidence and match result remain unchanged.',
      )
      const refreshed = await chrome.runtime.sendMessage({ type: 'COMPARISON_FEEDBACK_LIST' })
      if (refreshed?.success && refreshed.feedback && typeof refreshed.feedback === 'object') {
        setReviewedPairs(
          Object.values(refreshed.feedback as Record<string, unknown>)
            .filter(isReviewedPair)
            .sort((left, right) => right.recordedAt.localeCompare(left.recordedAt)),
        )
      }
    } catch (error) {
      setFeedbackMessage(error instanceof Error
        ? error.message
        : 'Could not save your feedback.')
    }
  }

  function openManual() {
    setShowManual(true)
    setManualError(undefined)
  }

  function openSavedReport(id: string) {
    setReportId(id)
    setShowHistory(false)
    setShowManual(false)
    setActiveView('compare')
  }

  const selectedCandidate = useMemo(
    () => selectedReportCandidate(report, selectedCandidateId),
    [report, selectedCandidateId],
  )
  const currentFeedback = useMemo(
    () => (report && selectedCandidate
      ? reviewedPairs.find(
          (pair) => pair.reportId === report.id && pair.candidateId === selectedCandidate.id,
        )?.response
      : undefined),
    [report, selectedCandidate, reviewedPairs],
  )

  const manualSource = manualState && product &&
    hasSameProductIdentity(manualState.sourceProduct, product)
    ? manualState.sourceProduct
    : product
  const hasDetectedProduct = Boolean(product?.title || product?.brand || product?.price != null)

  function chooseView(view: PrimaryView) {
    if (window.scrollY > 0) window.scrollTo(0, 0)
    setActiveView(view)
    setShowManual(false)
  }

  function handleTabKeyDown(event: KeyboardEvent<HTMLElement>) {
    const activeIndex = tabRefs.current.findIndex((tab) => tab === document.activeElement)
    if (activeIndex < 0) return
    let nextIndex: number | undefined
    if (event.key === 'ArrowRight') nextIndex = (activeIndex + 1) % 3
    else if (event.key === 'ArrowLeft') nextIndex = (activeIndex + 2) % 3
    else if (event.key === 'Home') nextIndex = 0
    else if (event.key === 'End') nextIndex = 2
    if (nextIndex == null) return
    event.preventDefault()
    const views: PrimaryView[] = ['compare', 'diff', 'receipt']
    chooseView(views[nextIndex])
    tabRefs.current[nextIndex]?.focus()
  }

  return (
    <main className="pinky-app">
      <header className="app-header">
        <div className="brand-lockup" aria-label="PinkyUp">
          <span className="brand-mark">P</span>
          <span className="brand-word">pinkyup</span>
        </div>
        <div className="header-actions">
          <span className="beta-pill">BETA</span>
          <button
            type="button"
            className="icon-button"
            aria-label="More options"
            aria-expanded={showMenu}
            onClick={() => setShowMenu((open) => !open)}
          >
            <MoreHorizontal size={20} />
          </button>
        </div>
        {showMenu && (
          <div className="menu-popover" aria-label="More options">
            <button type="button" onClick={() => {
              setShowHistory(true)
              setShowMenu(false)
            }}>Saved reports</button>
            <button type="button" onClick={() => {
              setShowAbout(true)
              setShowMenu(false)
            }}><Settings2 size={14} /> How PinkyUp works</button>
          </div>
        )}
      </header>

      <div className="app-tagline">Smarter shopping. Clearer comparisons.</div>

      <nav className="primary-nav" role="tablist" aria-label="PinkyUp sections" onKeyDown={handleTabKeyDown}>
        <button
          ref={(element) => { tabRefs.current[0] = element }}
          id="compare-tab"
          type="button"
          role="tab"
          aria-controls="primary-panel"
          aria-selected={activeView === 'compare'}
          tabIndex={activeView === 'compare' ? 0 : -1}
          onClick={() => chooseView('compare')}
        >Compare</button>
        <button
          ref={(element) => { tabRefs.current[1] = element }}
          id="diff-tab"
          type="button"
          role="tab"
          aria-controls="primary-panel"
          aria-selected={activeView === 'diff'}
          tabIndex={activeView === 'diff' ? 0 : -1}
          onClick={() => chooseView('diff')}
        >Differences</button>
        <button
          ref={(element) => { tabRefs.current[2] = element }}
          id="receipt-tab"
          type="button"
          role="tab"
          aria-controls="primary-panel"
          aria-selected={activeView === 'receipt'}
          tabIndex={activeView === 'receipt' ? 0 : -1}
          onClick={() => chooseView('receipt')}
        >Summary</button>
      </nav>

      <div
        className="page-content"
        id="primary-panel"
        role="tabpanel"
        tabIndex={0}
        aria-labelledby={`${activeView}-tab`}
      >
        {activeView === 'compare' && showManual ? (
          <>
            <button type="button" className="back-link" onClick={() => setShowManual(false)}>← Back to Compare</button>
            <ManualComparisonView
              sourceProduct={manualSource}
              state={manualState}
              reviewedPairs={reviewedPairs}
              onFetch={(url) => void fetchManualProduct(url)}
              onCompare={(requestId) => void compareManualPair(requestId)}
              onCancel={(requestId) => void cancelManualFetch(requestId)}
              onOpenReport={openSavedReport}
              error={manualError}
              busy={manualBusy}
            />
          </>
        ) : activeView === 'compare' ? (
          <CompareView
            product={product}
            matchingState={matchingState}
            report={report}
            selectedCandidateId={selectedCandidateId}
            retrying={retrying}
            onRetry={() => void retrySearch()}
            onSelectCandidate={setSelectedCandidateId}
            onOpenManual={openManual}
            onFeedback={(response) => void saveFeedback(response)}
            onClearFeedback={() => void saveFeedback('clear')}
            currentFeedback={currentFeedback}
            onMakeEvidenceCard={() => setShowEvidenceCard(true)}
            feedbackMessage={feedbackMessage}
          />
        ) : activeView === 'diff' ? (
          <DiffView report={report} candidate={selectedCandidate} />
        ) : (
          <ReceiptView
            key={reportVersion}
            onOpenReport={openSavedReport}
            onOpenHistory={() => setShowHistory(true)}
          />
        )}
      </div>

      <footer className="app-footer">
        <span>pinkyup · local-first product research</span>
        {hasDetectedProduct && product?.retailer && <span>{product.retailer}</span>}
      </footer>

      {showHistory && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setShowHistory(false)
        }}>
          <section className="history-modal" role="dialog" aria-modal="true" aria-label="Saved comparison reports">
            <div className="modal-heading">
              <div>
                <span className="eyebrow">LOCAL REPORT HISTORY</span>
                <h2>Saved reports</h2>
              </div>
              <button type="button" className="icon-button" aria-label="Close saved reports" onClick={() => setShowHistory(false)}><X size={18} /></button>
            </div>
            <ReportPanel
              preferredReportId={reportId}
              onReportSelected={(selected) => {
                setReport(selected)
                setReportId(selected.id)
              }}
              onReportDeleted={() => setReportVersion((v) => v + 1)}
            />
          </section>
        </div>
      )}

      {showAbout && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setShowAbout(false)
        }}>
          <section className="about-modal" role="dialog" aria-modal="true" aria-label="How PinkyUp works">
            <div className="modal-heading">
              <h2>How PinkyUp works</h2>
              <button type="button" className="icon-button" aria-label="Close information" onClick={() => setShowAbout(false)}><X size={18} /></button>
            </div>
            <p>We use page evidence and transparent matching rules to find listings worth comparing.</p>
            <p><strong>Match strength</strong> describes how relevant a listing is to the search. It is not a probability that products are equivalent.</p>
            <p><strong>Price comparison</strong> is only possible when actual prices, currency and compatible package sizes are available.</p>
            <p>Unknown facts stay unknown. A price difference by itself does not establish intent or unfair pricing.</p>
            <p className="microcopy">Reports are stored locally on this device. Source reliability is not independently calibrated.</p>
          </section>
        </div>
      )}

      {showEvidenceCard && report && selectedCandidate && (
        <EvidenceCard
          report={report}
          candidate={selectedCandidate}
          onClose={() => setShowEvidenceCard(false)}
        />
      )}
    </main>
  )
}

function getReportCandidates(
  report: DeepReadonly<ComparisonReport>,
): DeepReadonly<ReportCandidate>[] {
  return [
    ...(report.manualComparison ? [report.manualComparison] : []),
    ...report.sameBrandCandidates,
    ...report.crossBrandCandidates,
  ]
}

function parseMatchingPanelState(value: unknown): MatchingPanelState | undefined {
  if (!value || typeof value !== 'object') return undefined
  const state = value as Record<string, unknown>
  if (typeof state.requestId !== 'string') return undefined
  if (state.status === 'idle' || state.status === 'searching') {
    return { status: state.status, requestId: state.requestId }
  }
  if ((state.status === 'success' || state.status === 'empty') &&
    isProductMatchingWorkflowResult(state.result)) {
    return {
      status: state.status,
      requestId: state.requestId,
      result: state.result,
      ...(typeof state.reportId === 'string' ? { reportId: state.reportId } : {}),
      ...(typeof state.reportPersistenceError === 'string'
        ? { reportPersistenceError: state.reportPersistenceError }
        : {}),
    }
  }
  if (state.status === 'error' && isMatchingError(state.error)) {
    return { status: 'error', requestId: state.requestId, error: state.error }
  }
  return undefined
}

function parseManualState(value: unknown): ManualComparisonState | undefined {
  if (!value || typeof value !== 'object') return undefined
  const state = value as Record<string, unknown>
  if (
    typeof state.requestId !== 'string' ||
    typeof state.url !== 'string' ||
    !isPartialProduct(state.sourceProduct) ||
    !['fetching', 'ready', 'comparing', 'success', 'error'].includes(String(state.status))
  ) return undefined
  return state as unknown as ManualComparisonState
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

function isPartialProduct(value: unknown): value is Partial<Product> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

function isComparisonReport(value: unknown): value is DeepReadonly<ComparisonReport> {
  if (!value || typeof value !== 'object') return false
  const report = value as ComparisonReport
  return typeof report.id === 'string' &&
    Array.isArray(report.productSnapshots) &&
    Array.isArray(report.sameBrandCandidates) &&
    Array.isArray(report.crossBrandCandidates)
}

function isReviewedPair(value: unknown): value is ReviewedPair {
  if (!value || typeof value !== 'object') return false
  const pair = value as Partial<ReviewedPair>
  return typeof pair.reportId === 'string' &&
    typeof pair.candidateId === 'string' &&
    typeof pair.sourceTitle === 'string' &&
    typeof pair.candidateTitle === 'string' &&
    (pair.response === 'looks-right' || pair.response === 'not-a-match') &&
    typeof pair.recordedAt === 'string'
}
