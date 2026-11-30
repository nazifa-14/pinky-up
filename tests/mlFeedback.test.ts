import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  exportAnonymizedFeedbackJson,
  logDisagreementFeedback,
  ML_FEEDBACK_LOG_KEY,
} from '../src/ml/feedbackLog'

describe('ML disagreement feedback logging and anonymized export', () => {
  let store: Record<string, unknown>

  beforeEach(() => {
    store = {}
    vi.stubGlobal('chrome', {
      storage: {
        local: {
          get: vi.fn(async (key: string) => ({ [key]: store[key] })),
          set: vi.fn(async (items: Record<string, unknown>) => {
            Object.assign(store, items)
          }),
        },
      },
    })
  })

  it('logs disagreements to chrome.storage.local and skips agreements', async () => {
    await logDisagreementFeedback({
      features: [1, 1, 1, 1, 1, 1, 1, 1, 1, 0],
      label: 0,
      rulesVerdict: 'not-comparable',
      mlScore: 0.91,
      agreement: 'disagree',
    })
    await logDisagreementFeedback({
      features: [0.5, 1, 1, 1, 1, 1, 1, 1, 1, 0],
      label: 1,
      rulesVerdict: 'comparable',
      mlScore: 0.88,
      agreement: 'agree',
    })

    const saved = store[ML_FEEDBACK_LOG_KEY] as unknown[]
    expect(saved).toHaveLength(1)
  })

  it('exports anonymized JSON with only features and label (no URLs or titles)', async () => {
    await logDisagreementFeedback({
      features: [0.8, 1, 1, 1, 0.5, 1, 0.5, 1, 1, 0],
      label: 0,
      rulesVerdict: 'not-comparable',
      mlScore: 0.85,
      agreement: 'disagree',
    })

    const json = await exportAnonymizedFeedbackJson()
    const parsed = JSON.parse(json) as Array<Record<string, unknown>>
    expect(parsed).toHaveLength(1)
    expect(Object.keys(parsed[0]).sort()).toEqual(['features', 'label'])
    expect(json).not.toContain('http')
    expect(json).not.toContain('title')
  })
})
