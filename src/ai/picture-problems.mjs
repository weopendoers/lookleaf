// What to tell the person when a picture fails. Shared texts come from
// problems.mjs. These replace the ones that speak of questions and replies.
import { problem, providerProblem } from './problems.mjs'

const CHARGE = ' OpenAI may still charge for it.'
const MESSAGES = {
  // Found on this device. Nothing was sent.
  WISH: 'Say what you want to wear.',
  LONG_WISH: 'This wish is too long. Shorten it to 1,000 characters.',
  SECRET: 'Your wish contains what looks like an OpenAI key. Remove it before sending.',
  LONG_ABOUT: 'About Me is too long for a picture. Shorten it, or leave it out this time.',
  SECRET_ABOUT: 'About Me contains what looks like an OpenAI key. Remove it there before sending.',
  CONFIRM: 'Tick the box to confirm this first.',
  ORIGINAL: 'Start from your original photo, not an AI picture.',
  SHAPE: 'This photo is too long and narrow. Crop it first.',
  PHOTO: 'This photo could not be prepared. Choose it again or use another one.',
  // Answers from OpenAI, or none.
  MODEL: 'OpenAI may ask you to verify your organization before it makes pictures. Check your account settings there.',
  ACCESS: 'OpenAI refused access. It may ask you to verify your organization first, in your account settings there. Or your key does not allow pictures, or OpenAI does not offer its service where you are.',
  CREDIT: 'Your OpenAI account is out of credit or has reached its spending limit. Check billing at OpenAI, then try again.',
  LIMIT: 'OpenAI is getting too many requests from your account right now. Wait a minute, then try again.',
  REJECTED: 'OpenAI could not use this request. Change your wish or use another photo.',
  LATE: 'The picture took too long.' + CHARGE,
  BROKEN: 'The picture did not arrive in one piece.' + CHARGE,
  BLOCKED: 'OpenAI’s safety check stopped this picture. Change your wish or use another photo.' + CHARGE,
}
export function pictureProblem(code) {
  return Object.hasOwn(MESSAGES, code) ? Object.assign(new Error(MESSAGES[code]), { code }) : problem(code)
}

// error is the {code, type} of a refused request.
export function pictureRefusal(status, error) {
  const code = error?.code === 'moderation_blocked' ? 'BLOCKED' : providerProblem(status, error).code
  return pictureProblem(code)
}
