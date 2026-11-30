export const ML_SCORING_FLAG_KEY = 'mlScoringEnabled'

export async function isMlScoringEnabled(): Promise<boolean> {
  try {
    if (typeof chrome === 'undefined' || !chrome.storage?.local) {
      return false
    }
    const result = await chrome.storage.local.get(ML_SCORING_FLAG_KEY)
    return Boolean(result[ML_SCORING_FLAG_KEY])
  } catch {
    return false
  }
}

export async function setMlScoringEnabled(enabled: boolean): Promise<void> {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) {
    return
  }
  await chrome.storage.local.set({ [ML_SCORING_FLAG_KEY]: enabled })
}
