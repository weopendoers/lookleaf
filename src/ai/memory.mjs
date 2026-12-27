// With "Remembered by AI" on, a reply may end with one suggestion:
//   <remember>Prefers silver jewelry</remember>
// It is only ever offered to the person. Nothing here saves anything.
const OPEN = '<remember>'
const WHOLE = /<remember>([\s\S]*?)<\/remember>/gi
const MAX = 200

// The instructions forbid these topics. This list only helps: it knows common
// English and Chinese words and a few in other languages, and misses many. The
// real safeguard is that the person reads the exact sentence and decides.
const SENSITIVE = [
  /\b(?:weigh(?:t|s|ing)?|kilos?|kg|lbs?|pounds?|body|bodies|figure|curvy|curves|petite|plus[- ]size|overweight|thin(?:ner)?|skinny|fat|slimm\w*|bmi|diet\w*|bust|chest|waist(?:line)?|hips?|thighs?|belly|tummy|legs?|height|tall(?:er)?|short(?:er)? (?:person|woman|man)|stomach|(?:broad|wide|narrow) shoulders|size (?:\d+|x*[sml]))\b/i,
  /\b(?:health\w*|ill(?:ness)?|disease|disorder|diabet\w*|cancer|pregnan\w*|disab\w*|autis\w*|adhd|depress\w*|anxi\w*|medic\w*|surgery|scars?|eczema|allerg\w*|pain|injur\w*|menopaus\w*|expecting a (?:baby|child)|maternity|breastfe\w*|nursing|postpartum|wheelchair|mastectomy|arthritis|hiv)\b/i,
  /\b(?:relig\w*|muslim\w*|islam\w*|christian\w*|jew(?:ish)?|faith|ramadan|turban|hindu\w*|buddhis\w*|church|mosque|hijab|ethnic\w*|race|racial|skin|gay|lesbian|bisexual|queer|trans(?:gender)?|sexual\w*|politic\w*|immigra\w*|age|aged|years? old|salary|income|debt|afford|divorc\w*|sk-)\b/i,
  /体重|身材|体型|身高|胖|瘦|苗条|丰满|腰|臀|腿|胸|肚|公斤|斤|减肥|健康|疾病|生病|患|癌|怀孕|孕|残疾|抑郁|焦虑|手术|疤|湿疹|过敏|疼|受伤|宗教|信仰|穆斯林|基督|佛教|民族|种族|肤色|皮肤|同性恋|双性恋|跨性别|性取向|政治|年龄|岁|收入|工资|离婚|没钱|妊娠|哺乳|产后|轮椅|个子|肩宽|大码|回族|艾滋/,
  /embaraz|grávida|enceinte|schwanger|incinta|임신|حامل|गर्भवती|musulman|diabet|c[aá]ncer|barriga|ventre|bauch/i,
]
// Names of cuts that contain such a word.
const CUTS = /\b(?:wide|straight|relaxed|tapered|slim)[- ]legs?\b|\b(?:high|mid|low|natural)[- ]waist(?:ed)?\b|\bskinny jeans\b|阔腿|直腿|高腰|中腰|低腰|收腰/gi
const same = text => text.toLowerCase().replace(/[\s.,!。，！]+/g, ' ').trim()

const isSensitive = text => SENSITIVE.some(words => words.test(text.replace(CUTS, '')))

function suggestion(found, known) {
  const text = found.trim()
  if (!text || text.length > MAX || /[\n<>]|https?:/.test(text) || isSensitive(text)) return null
  return known.some(item => same(item) === same(text)) ? null : text
}

// While the reply streams: hide the suggestion, also when only its first
// letters have arrived.
export function visibleText(text) {
  const rest = text.replace(WHOLE, ''), start = rest.toLowerCase().indexOf('<remember')
  if (start >= 0) return rest.slice(0, start).trimEnd()
  const tail = rest.lastIndexOf('<')
  return tail >= 0 && OPEN.startsWith(rest.slice(tail).toLowerCase()) ? rest.slice(0, tail).trimEnd() : rest
}

// When the reply is complete. The marks go in any case, the suggestion counts
// only with memory on. known: what is already remembered. said: what the person
// wrote in this conversation. A harmless sentence can still come from a
// sensitive one, such as "Needs loose waistbands" from a pregnancy. Then
// nothing is suggested.
export function splitMemory(text, { remember = false, known = [], said = '' } = {}) {
  const found = [...text.matchAll(WHOLE)].map(match => match[1])
  return {
    text: text.replace(WHOLE, '').replace(/<remember[\s\S]*/i, '').replace(/<\/remember[^\n]*/gi, '').trim(),
    memory: remember === true && found.length && !isSensitive(said) ? suggestion(found[0], known) : null,
  }
}
