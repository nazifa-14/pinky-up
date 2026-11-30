import rawCoefficients from './coefficients.json'
import { extractMlFeatures, type MlProductAttributes } from './features'

export interface MlModelCoefficients {
  schemaVersion: number
  features: string[]
  scaler: {
    mean: number[]
    scale: number[]
  }
  logisticRegression: {
    coefficients: number[]
    intercept: number
  }
}

export interface MlScoreResult {
  score: number
  confidence: number
  explanation: string
  experimental: true
}

const MIN_CONFIDENCE = 0.15

function sigmoid(z: number): number {
  if (z > 30) return 1
  if (z < -30) return 0
  return 1 / (1 + Math.exp(-z))
}

function buildExplanation(features: number[]): string {
  const [titleJ, bExact, , catM, qRatio, qAvail, ingJ] = features
  const signals: string[] = []
  if (bExact >= 1) signals.push('brand match')
  if (titleJ >= 0.45) signals.push('similar title')
  if (catM >= 1) signals.push('same category')
  if (qAvail >= 1 && qRatio >= 0.9) signals.push('matching size')
  if (ingJ >= 0.5) signals.push('shared ingredients')
  if (!signals.length) return 'low attribute overlap'
  return signals.slice(0, 3).join(', ')
}

export function scorePairWithMl(
  source: MlProductAttributes,
  candidate: MlProductAttributes,
  model: MlModelCoefficients | null = rawCoefficients as MlModelCoefficients,
): MlScoreResult | null {
  try {
    if (!model?.scaler?.mean || !model?.scaler?.scale || !model?.logisticRegression?.coefficients) {
      return null
    }
    const features = extractMlFeatures(source, candidate)
    const { mean, scale } = model.scaler
    const { coefficients, intercept } = model.logisticRegression
    if (
      features.length !== mean.length ||
      features.length !== scale.length ||
      features.length !== coefficients.length
    ) {
      return null
    }

    let z = intercept
    for (let i = 0; i < features.length; i++) {
      const s = scale[i] === 0 ? 1 : scale[i]
      z += ((features[i] - mean[i]) / s) * coefficients[i]
    }
    const score = sigmoid(z)
    const confidence = Math.abs(score - 0.5) * 2
    if (confidence < MIN_CONFIDENCE) {
      return null
    }
    return {
      score,
      confidence,
      explanation: buildExplanation(features),
      experimental: true,
    }
  } catch {
    return null
  }
}
