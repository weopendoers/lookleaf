import assert from 'node:assert/strict'
import test from 'node:test'
import { createReplies } from '../src/app/replies.mjs'

const settle = () => new Promise(resolve => setTimeout(resolve, 5))
function service(options) {
  const journal = new AbortController(), held = new Set()
  const hold = reason => { const key = Symbol(reason); held.add(key); return () => held.delete(key) }
  return { journal, held, replies: createReplies({ signal: journal.signal, hold, ...options }) }
}
// Work that waits to be told what happens next.
function script() {
  const job = {}
  job.work = tools => new Promise((resolve, reject) => { Object.assign(job, tools, { resolve, reject }) })
  return job
}

test('a reply goes on after its screen is left, and is there on coming back', async () => {
  const { replies, held } = service(), job = script(), screen = new AbortController(), seen = []
  replies.subscribe(id => seen.push(replies.get(id)?.text), screen.signal)
  assert.equal(replies.start('one', job.work), true)
  assert.equal(replies.start('one', job.work), false, 'one request at a time in a conversation')
  await settle()
  job.show('The navy')
  screen.abort()
  job.show('The navy blazer')
  assert.equal(job.signal.aborted, false)
  assert.deepEqual(seen, ['', 'The navy'])
  assert.deepEqual(replies.get('one'), { text: 'The navy blazer', running: true, problem: null })
  assert.equal(held.size, 1)
  job.resolve()
  await settle()
  assert.deepEqual([replies.get('one'), held.size], [null, 0])
})

test('Stop ends one reply and closing the journal ends all', async () => {
  const { journal, replies, held } = service(), one = script(), two = script()
  replies.start('one', one.work)
  replies.start('two', two.work)
  await settle()
  replies.stop('one')
  assert.deepEqual([one.signal.aborted, two.signal.aborted], [true, false])
  one.resolve()
  await settle()
  assert.equal(replies.get('one'), null)
  const told = []
  replies.subscribe(id => told.push(id))
  journal.abort()
  assert.equal(two.signal.aborted, true)
  two.show('too late')
  two.reject(new Error('locked'))
  await settle()
  assert.deepEqual([told, held.size, replies.start('three', script().work)], [[], 0, false])
})

test('a problem waits until someone sees it, also if the work fails at once', async () => {
  const { replies, held } = service(), problem = Object.assign(new Error('No connection'), { code: 'OFFLINE' })
  replies.start('one', () => { throw problem })
  await settle()
  assert.deepEqual(replies.get('one'), { text: '', running: false, problem })
  assert.equal(held.size, 0)
  replies.forget('one')
  assert.equal(replies.get('one'), null)
})

test('a reply that hangs does not keep the journal open for ever', async () => {
  const { replies, held } = service({ limit: 10 }), job = script()
  replies.start('one', job.work)
  assert.equal(held.size, 1)
  await new Promise(resolve => setTimeout(resolve, 30))
  assert.deepEqual([held.size, replies.get('one').running], [0, true])
  job.resolve()
})
