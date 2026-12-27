// The same words for a rating in the chart, the list and for screen readers.
export const scaleText = ({ low, high }) => [low && '1\u00a0=\u00a0' + low, high && '5\u00a0=\u00a0' + high].filter(Boolean).join(' · ')
const counted = (count, one, many) => count.toLocaleString('en-US') + ' ' + (count === 1 ? one : many)
export const looksText = count => counted(count, 'look', 'looks')
export const photosText = count => counted(count, 'photo', 'photos')

export function valueText(rating) {
  if (!rating) return 'Not rated'
  if (rating.value !== null) return rating.value + ' of 5'
  return rating.by === 'person' ? 'Left out' : 'Cannot be judged'
}
// The number in the person's own words, so that it describes a look and is no
// mark: “loungewear”, “closer to black tie”. '' if that end has no words.
export function meaningText(rating, { low, high }) {
  const value = rating?.value
  if (!value || rating.outdated) return ''
  if (value === 3) return low && high ? 'in between' : ''
  const end = value < 3 ? low : high
  return !end ? '' : value === 1 || value === 5 ? end : 'closer to ' + end
}
// The same in the list of trends, where the scale does not stand above it.
export function latestText(rating, standard) {
  const meaning = rating.value === 3 && standard.low && standard.high ? 'between ' + standard.low + ' and ' + standard.high : meaningText(rating, standard)
  return 'Latest look' + (meaning && ': ' + meaning)
}
export const sourceText = rating => !rating ? '' : (rating.by === 'person' ? 'Set by you' : 'AI estimate') + (rating.outdated ? ', earlier wording' : '')
