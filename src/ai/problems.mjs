// Problems in plain words. The provider's own text never reaches the screen or
// a log, because it can repeat what was sent.
const CHARGE = ' OpenAI may still charge for it.'
const CHARGED = ['BUSY', 'OFFLINE', 'LATE', 'BROKEN', 'EMPTY', 'BLOCKED']
const MESSAGES = {
  // Found on this device. Nothing was sent.
  QUESTION: 'Write a question first.',
  LONG_QUESTION: 'This question is too long. Shorten it to 4,000 characters.',
  PHOTOS: 'One message can hold up to eight photos. Remove some first.',
  PHOTO: 'A photo could not be prepared. Remove it and add it again.',
  TOO_MUCH: 'Too much text goes along with this question. Leave out About Me or photos with long notes.',
  SECRET: 'What looks like an OpenAI key was found. Remove it before sending.',
  KEY: 'This does not look like an OpenAI key. It starts with “sk-”. Copy the whole key and try again.',
  // Answers from OpenAI, or none.
  KEY_REFUSED: 'OpenAI did not accept your key. Check it in Settings or make a new one at OpenAI.',
  ACCESS: 'OpenAI refused access. Your key may not allow this model, or OpenAI may not offer its service where you are.',
  MODEL: 'Your OpenAI account cannot use the AI model that Lookleaf needs. Check which models your project allows at OpenAI.',
  CREDIT: 'Your OpenAI account is out of credit or has reached its spending limit. Check billing at OpenAI, then ask again.',
  LIMIT: 'OpenAI is getting too many requests from your account right now. Wait a minute, then ask again.',
  BUSY: 'OpenAI has a problem or is very busy right now. Try again later.',
  REJECTED: 'OpenAI could not use this request. Try another photo or a shorter question.',
  OFFLINE: 'OpenAI could not be reached. Check your connection.',
  LATE: 'OpenAI stopped answering.',
  BROKEN: 'The reply ended before it was finished.',
  EMPTY: 'OpenAI sent no answer.',
  BLOCKED: 'OpenAI’s safety check stopped this reply. Ask in another way or use another photo.',
}
// Where a key was found. An earlier message cannot be changed.
const SECRET_IN = {
  question: 'Your question contains what looks like an OpenAI key. Remove it before sending.',
  note: 'The note of a photo contains what looks like an OpenAI key. Remove it from the note first.',
  about: 'About Me contains what looks like an OpenAI key. Remove it there first.',
  earlier: 'An earlier message in this conversation contains what looks like an OpenAI key. Start a new conversation.',
}
export class Problem extends Error {}
// where: for SECRET, a name from SECRET_IN. free: the request costs nothing.
export function problem(code, { where, free = false } = {}) {
  const message = code === 'SECRET' && SECRET_IN[where] || MESSAGES[code] + (CHARGED.includes(code) && !free ? CHARGE : '')
  return Object.assign(new Problem(message), { code })
}

const CREDIT = /quota|credit|billing|spend_limit|usage_limit/
const BLOCKED = /policy|content_filter|invalid_prompt/

// error is the provider's {code, type}, from an HTTP reply or from the stream.
export function providerProblem(status, error, options) {
  const code = [error?.code, error?.type].filter(value => typeof value === 'string').join(' ')
  if (CREDIT.test(code)) return problem('CREDIT')
  if (BLOCKED.test(code)) return problem('BLOCKED')
  if (/model_not_found/.test(code) || status === 404) return problem('MODEL')
  if (/overloaded|server_error/.test(code) || status >= 500) return problem('BUSY', options)
  if (/rate_limit|slow_down/.test(code) || status === 429) return problem('LIMIT')
  if (status === 401) return problem('KEY_REFUSED')
  if (status === 403) return problem('ACCESS')
  if (/image|context_length/.test(code) || status >= 400) return problem('REJECTED')
  return problem('BROKEN')
}
