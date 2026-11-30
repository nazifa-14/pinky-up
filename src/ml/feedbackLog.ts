export const ML_FEEDBACK_LOG_KEY = 'mlFeedbackLog'

export interface AnonymizedFeedbackEntry {
  features: number[]
  label: 0 | 1
}

export interface StoredDisagreementEntry extends AnonymizedFeedbackEntry {
  rulesVerdict: string
  mlScore: number
  agreement: 'agree' | 'disagree' | 'rules-only'
  timestamp: string
}

export async function logDisagreementFeedback(
  entry: Omit<StoredDisagreementEntry, 'timestamp'>,
): Promise<void> {
  if (entry.agreement !== 'disagree') return
  if (typeof chrome === 'undefined' || !chrome.storage?.local) return

  const existing = await chrome.storage.local.get(ML_FEEDBACK_LOG_KEY)
  const list = Array.isArray(existing[ML_FEEDBACK_LOG_KEY])
    ? (existing[ML_FEEDBACK_LOG_KEY] as StoredDisagreementEntry[])
    : []

  list.push({
    features: [...entry.features],
    label: entry.label,
    rulesVerdict: entry.rulesVerdict,
    mlScore: entry.mlScore,
    agreement: entry.agreement,
    timestamp: new Date().toISOString(),
  })

  await chrome.storage.local.set({ [ML_FEEDBACK_LOG_KEY]: list })
}

export async function getAnonymizedFeedbackData(): Promise<AnonymizedFeedbackEntry[]> {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) return []
  const existing = await chrome.storage.local.get(ML_FEEDBACK_LOG_KEY)
  const list = Array.isArray(existing[ML_FEEDBACK_LOG_KEY])
    ? (existing[ML_FEEDBACK_LOG_KEY] as StoredDisagreementEntry[])
    : []
  return list.map((item) => ({
    features: item.features,
    label: item.label,
  }))
}

export async function exportAnonymizedFeedbackJson(): Promise<string> {
  const data = await getAnonymizedFeedbackData()
  return JSON.stringify(data, null, 2)
}

export function triggerFeedbackDownload(jsonContent: string): void {
  const blob = new Blob([jsonContent], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = 'pinkyup-feedback-anonymized.json'
  link.click()
  URL.revokeObjectURL(url)
}
