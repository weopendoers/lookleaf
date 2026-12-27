// The one model the app uses, and what it costs. US dollars per million tokens
// for requests under 272,000 tokens, which MAX_TEXT in request.mjs guarantees.
// Checked on 2026-12-26 at https://developers.openai.com/api/docs/pricing
// Offer another one only after it passes scripts/ai-eval.
export const MODEL = 'gpt-6.1-terra'
const PRICE = { input: 1, cached: 0.05, written: 1.25, output: 5 }
export const MAX_OUTPUT = 4000 // tokens, including the model's own thinking
export const USUAL_OUTPUT = 150 // replies in the evaluation used about 60 to 180

// A photo costs one token per 32-pixel square, times 1.2. OpenAI's page gives
// this factor for similar models and not for this one, so it is assumed. The
// token counts in the evaluation fit it.
// https://developers.openai.com/api/docs/guides/images-vision
export const photoTokens = ({ width, height }) => Math.ceil(Math.ceil(width / 32) * Math.ceil(height / 32) * 1.2)

// Rather too many than too few: English has about four letters per token, and
// one Chinese character, three bytes, is at most about one.
export const textTokens = text => Math.ceil(new TextEncoder().encode(text).length / 3)

// Before sending. `most` can only be passed if OpenAI counts more input than
// expected, because the length of the reply is limited.
export function estimate(input) {
  const cost = tokens => (input * PRICE.written + tokens * PRICE.output) / 1e6
  return { usual: cost(USUAL_OUTPUT), most: cost(MAX_OUTPUT) }
}

// After the reply. null if OpenAI reported nothing that makes sense.
export function readUsage(usage) {
  const input = usage?.input_tokens, output = usage?.output_tokens
  const cached = usage?.input_tokens_details?.cached_tokens ?? 0
  const written = usage?.input_tokens_details?.cache_write_tokens ?? 0
  if (![input, output, cached, written].every(value => Number.isSafeInteger(value) && value >= 0) || cached + written > input) return null
  const cost = ((input - cached - written) * PRICE.input + cached * PRICE.cached + written * PRICE.written + output * PRICE.output) / 1e6
  return { model: MODEL, input, cached, written, output, cost }
}

// What something may cost is rounded up.
export function moneyText(dollars, round = value => Math.ceil(value - 1e-6)) {
  if (dollars < 0.001) return 'less than $0.001'
  return '$' + (dollars < 0.1 ? (round(dollars * 1000) / 1000).toFixed(3) : (round(dollars * 100) / 100).toFixed(2))
}
// What it did cost is not. Rounded up, two runs of ratings together looked as
// expensive as the month, and the question asked in between seemed to be missing.
export const paidText = dollars => moneyText(dollars, Math.round)
export const estimateText = ({ usual, most }) => 'Usually about ' + moneyText(usual) + ', at most about ' + moneyText(most)
