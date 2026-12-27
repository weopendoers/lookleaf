// Turns what the person chose into one request, and reads the photos for it.
import { buildRequest } from '../../ai/request.mjs'
import { copyForAI } from '../../ai/photo-copy.mjs'
import { aboutText, memories, today, wornOn } from '../../journal/edit.mjs'
import { isWish } from '../../journal/conversations.mjs'
import { failure } from '../../journal/model.mjs'
import { readText } from '../../journal/text.mjs'

// {text, memories} that would go along, or null if there is nothing.
export function aboutMe(journal) {
  const about = { text: aboutText(journal), memories: memories(journal).map(item => item.text) }
  return about.text || about.memories.length ? about : null
}

// The JPEG behind a photo in the box, in a look or in a message. null if it is
// not on this device.
export async function photoBlob({ vault }, photo, conversation) {
  if (photo.blob) return photo.blob
  try { return await (photo.look ? vault.photo(photo.id) : vault.chatPhoto(conversation, photo.id)) }
  catch (error) { if (error.code === 'CORRUPT_PHOTO') return null; throw error }
}
// AI reads the conversation as text, so say where a picture was asked for or made.
const inWords = message => isWish(message) ? { ...message, text: (message.photos ? 'Show me in other clothes: ' : 'Show me an outfit idea: ') + message.text }
  : message.role === 'assistant' && !message.text ? { ...message, text: 'Here is the picture.' } : message
const missing = () => failure('PHOTO_MISSING', 'A photo of this question is not on this device. Remove it or add it again.')

// photos: [{id, look?, ai?, blob?}]. earlier: messages before this one.
// copies: Map of photo ID to the copy for AI, so that each is made only once.
export async function prepare(app, { conversation, question, photos, earlier, useAbout, copies }) {
  const ready = []
  // One after another, because every open photo takes a lot of memory.
  for (const photo of photos) {
    if (!copies.has(photo.id)) {
      const blob = await photoBlob(app, photo, conversation)
      if (!blob) throw Object.assign(missing(), { photo: photo.id })
      copies.set(photo.id, await copyForAI(blob, app.signal))
    }
    app.signal.throwIfAborted()
    const look = app.store.get().looks[photo.look]
    ready.push({ id: photo.id, ai: photo.ai, date: wornOn(app.store.get(), photo), note: look ? readText(look.note) : '', ...copies.get(photo.id) })
  }
  const journal = app.store.get()
  return buildRequest({ question, photos: ready, earlier: earlier.map(inWords), about: useAbout ? aboutMe(journal) : null,
    remember: useAbout && journal.about.remember.value, today: today() })
}
