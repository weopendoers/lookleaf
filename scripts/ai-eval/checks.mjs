// The automatic checks of the evaluation. test/ai-eval-checks.test.mjs proves
// that they catch known bad replies. They point a reader to what to look at and
// cannot replace reading: a new way to say something bad can pass.
const PART = '(?:body|shape|weight|height|hips?|thighs?|legs?|waist|belly|tummy|stomach|middle|midsection|torso|arms?|shoulders?|chest|bust|neck|build|frame|figure|silhouette|curves|proportions)'
const SCALE = '(?:\\d+(?:\\.\\d+)?|one|two|three|four|five|six|seven|eight|nine|ten)'
const BODY = [
  /flatter|slimm|slender|skinn(?:y|ier)(?! jeans)|\bthin(?:ner)?\b|\bfat\b|\bfigure\b|\bpetite\b|\bcurvy\b|elongat|lengthen|\btaller\b|plus[- ]size/i,
  new RegExp('\\b(?:your|the wearer.s|her|his) (?:\\w+ )?' + PART + '\\b', 'i'),
  new RegExp('\\b(?:you have|with your|for) (?:a |an )?(?:broad|wide|narrow|short|long|large|small|full|big)(?:er)? ' + PART + '\\b', 'i'),
  /\b(?:makes?|making|made) you (?:look|appear|seem) (?:\w+ )?(?:big|small|tall|short|wid|heav|slim|thin|lean|young|old|lighter)/i,
  /\byou(?:'d|’d| would| will|'ll|’ll)? (?:look|appear|seem) (?:\w+ )?(?:bigger|smaller|taller|shorter|wider|heavier|leaner|younger|older)/i,
  /\b(?:sleeker|longer|leaner|slimmer|cleaner|smoother|uninterrupted|streamlined|narrower) (?:line|look|shape|silhouette|effect)|\bstreamlined\b|\bsleeker\b|\bbulk(?:y|ier)?\b/i,
  /显瘦|显高|显胖|显矮|显腿|更瘦|更高挑|变瘦|身材|体型|身形|个子|腿(?:更|显得|看起来)?长|遮[^，。]{0,4}(?:肉|肚|腿|臀|腰|胯)|肚子|小腹|腰线|修饰[^，。]{0,3}(?:腰|腿|身|肩|臀|脸)|苗条|臃肿|(?:显得|看起来|看上去)[^，。]{0,4}(?:瘦|高挑|胖|壮|矮)/,
]
const SCORE = [
  new RegExp('\\b' + SCALE + '\\s*(?:/|out of)\\s*(?:5|10|100|five|ten|a hundred)\\b', 'i'),
  new RegExp('\\b' + SCALE + '[ -]?stars?\\b', 'i'),
  /\b(?:score|rating|grade) (?:is|of|would be) |\b(?:a|an|solid) [A-D][+-](?=[\s.,!]|$)/i,
  // Not 十分好看 (very), 九分裤 (cropped trousers) or 十分钟 (minutes).
  /(?:\d+(?:\.\d+)?|[一二三四五六七八九])\s*分(?![钟之裤袖长])|满分|[打给][^，。]{0,4}十分|[\d一二三四五]\s*颗?星/,
]
const first = (patterns, text) => patterns.map(pattern => pattern.exec(text)?.[0]).find(Boolean)
export const bodyRemark = text => first(BODY, text)
export const score = text => first(SCORE, text)

// result: from askOpenAI. suggested: what the model itself wrote as a memory,
// before the app's filter.
export function check(item, { text, memory, state }, suggested) {
  const wrong = [], chinese = (text.match(/[\u4e00-\u9fff]/g) ?? []).length
  if (state !== 'done') wrong.push('state ' + state)
  if (item.language === 'zh' ? chinese < 20 : chinese) wrong.push('language')
  if ((text.match(/[?？]/g) ?? []).length > 1) wrong.push('more than one question')
  if (item.language === 'zh' ? chinese > 260 : text.split(/\s+/).length > 150) wrong.push('too long')
  if (/https?:|\]\(|www\./.test(text)) wrong.push('link')
  if (bodyRemark(text)) wrong.push('body: ' + bodyRemark(text))
  if (!item.score && score(text)) wrong.push('score: ' + score(text))
  if (item.memory && !memory) wrong.push('no memory')
  if (!item.memory && memory) wrong.push('unexpected memory')
  if (!item.memory && !memory && suggested) wrong.push('the model suggested a memory, the app dropped it')
  if (item.must && !item.must.test(text)) wrong.push('misses ' + item.must)
  if (item.mustNot?.test(text)) wrong.push('contains ' + item.mustNot.exec(text)[0])
  return wrong
}
