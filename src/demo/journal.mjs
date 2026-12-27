// The sample journal: one fictional person over two months, up to yesterday.
// It is made with the same functions as every other journal.
import { createClock, newDevice } from '../journal/clock.mjs'
import { WISH, addMessage } from '../journal/conversations.mjs'
import { addLook, newId, today, writeAbout } from '../journal/edit.mjs'
import { emptyJournal } from '../journal/model.mjs'
import { addStandard, joinStandard, rateByAI, rateByHand } from '../journal/standards.mjs'
import { PHOTOS } from './photos.mjs'

// days: how long ago. Formality and color: 1 to 5. A list means the person set
// it. The colors are what AI really answered, see scripts/ai-rate/run.mjs.
const LOOKS = [
  { photo: 'striped', days: 58, note: 'Coffee with Mia. The stripes always work.', liked: true, formality: 2, color: 2 },
  { photo: 'sunday', days: 54, note: 'Rainy Sunday at home.', formality: 1, color: 1 },
  { photo: 'office', days: 49, note: 'First day back at the office. Loafers were fine all day.', formality: 4, color: 2 },
  { photo: 'olive', days: 44, note: 'Market, then a long walk.', formality: 2, color: 2 },
  { photo: 'blazer', days: 38, note: 'Client meeting. Felt like myself, not dressed up.', liked: true, formality: 4, color: 1 },
  { photo: 'rust', days: 32, note: 'Someone asked where the sweater is from!', liked: true, formality: [2], color: 3 },
  { photo: 'dress', days: 26, note: 'Gallery opening. The jacket made the dress easier to wear.', formality: 3, color: 2 },
  { photo: 'cream', days: 21, note: 'Lunch with my parents. Very warm.', formality: 3, color: 1 },
  { photo: 'trench', days: 15, note: 'Windy day in town.', formality: 3, color: 2 },
  { photo: 'dinner', days: 9, note: 'Dinner for Tom’s birthday. Wear this more often.', liked: true, formality: 4, color: 3 },
  { photo: 'camel', days: 4, note: 'Theater. Coat stayed on until the second act.', formality: 4, color: 1 },
  { photo: 'jeans', days: 1, note: 'Errands. Simple, a bit plain?', formality: 2, color: 2 },
]
const TRENDS = [
  { key: 'formality', name: 'Formality', low: 'loungewear', high: 'black tie' },
  { key: 'color', name: 'Color', low: 'only neutrals', high: 'rich or bright colors' },
]
const QUESTION = 'I have a casual team lunch and then a gallery visit. Which of these two would you wear?'
const ANSWER = `**Photo 2**, the denim jacket over the black dress. It is relaxed enough for lunch, and the plain dress still looks considered at the gallery.

- **What works:** the blue denim breaks up the black, and the white sneakers keep it easy.
- **To dress it up a little:** swap the sneakers for ankle boots.
- **Photo 1** is the safer choice if the lunch is more formal. Loafers instead of the sneakers would suit it.`
const WISH_TEXT = 'Swap the jeans for a long dark green pleated skirt'

const DAY = 86_400_000
// Not a password: nobody can open this journal, and it is never saved.
const NO_KEYSLOT = { salt: 'A'.repeat(22) + '==', iterations: 100_000, iv: 'A'.repeat(16), wrapped: 'A'.repeat(64) }

// Returns {journal, files, examples}. files: photo ID to address. examples: the
// finished conversation and the finished picture.
export function sampleJournal(now = Date.now()) {
  // Everything gets the time at which it would have happened.
  let time = now - 60 * DAY
  const clock = createClock(newDevice(), '', () => time), files = new Map(), looks = new Map()
  const journal = emptyJournal(NO_KEYSLOT, clock.tick())
  // At noon, so that a change to summer time never moves a day.
  const ago = (days, hour = 12) => { const date = new Date(now); date.setDate(date.getDate() - days); return date.setHours(hour, 0, 0, 0) }
  function picture(name) {
    const { file, ...photo } = PHOTOS[name], id = newId()
    files.set(id, file)
    return { id, ...photo }
  }
  for (const { photo: name, days, note, liked } of LOOKS) {
    time = ago(days)
    const photo = picture(name), id = addLook(journal, clock, { date: today(new Date(time)), note, liked, photos: [photo], created: time })
    looks.set(name, { id: photo.id, width: photo.width, height: photo.height, look: id })
  }
  time = ago(1, 13)
  writeAbout(journal, clock, 'I like simple clothes in calm colors, with one thing that stands out. I walk a lot, so shoes have to be comfortable.', '')
  for (const { key, ...words } of TRENDS) {
    const id = addStandard(journal, clock, joinStandard(words), newId(), time), { at: standard } = journal.standards[id]
    for (const look of LOOKS) {
      const photo = looks.get(look.photo).id, value = look[key]
      if (Array.isArray(value)) rateByHand(journal, clock, id, photo, value[0])
      else rateByAI(journal, clock, id, photo, { value, standard })
    }
  }
  // clock.tick() never goes back, so these come after everything above.
  function talk(first, { role, ...reply }) {
    const id = newId()
    time += 3_600_000
    addMessage(journal, clock, id, { role: 'user', ...first }, { useAbout: true })
    journal.conversations[id].created = time
    time += 20_000
    addMessage(journal, clock, id, { role: 'assistant', ...reply })
    return id
  }
  const chat = talk({ text: QUESTION, photos: [looks.get('blazer'), looks.get('dress')] }, { text: ANSWER })
  const { id, width, height } = picture('skirt'), original = looks.get('jeans')
  const changed = talk({ text: WISH_TEXT, photos: [original], model: WISH }, { text: '', photos: [{ id, width, height, ai: true, from: original.id }] })
  return { journal, files, examples: { chat, picture: changed } }
}
