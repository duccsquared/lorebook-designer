import type { Model } from './openrouter'

/** Dollars, or null when the model's price is unknown or varies */
export function estimateCost(model: Model | null, inputTokens: number, outputTokens: number): number | null {
  if (!model || model.inputPrice === null || model.outputPrice === null) return null
  return (inputTokens * model.inputPrice + outputTokens * model.outputPrice) / 1_000_000
}

export function formatDollars(value: number): string {
  if (value < 0.01) return '< $0.01'
  return `$${value.toFixed(2)}`
}
