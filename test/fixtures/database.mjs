// The small part of IndexedDB that the app uses, with rollback. Everything
// else in the tests, including Web Crypto and Web Locks, is real.
globalThis.IDBKeyRange ??= { bound: (lower, upper) => ({ lower, upper }) }
const matches = (key, range) => !range || typeof range === 'string' ? !range || key === range : key >= range.lower && key <= range.upper

export function memoryDatabase() {
  const databases = new Map()
  const storage = {
    databases,
    failNextPut: false, // simulate a full disk
    links: [],
    cut() { for (const link of storage.links.splice(0)) link.close() }, // as iOS does in the background
    rows: (name, store) => databases.get(name)?.get(store) ?? new Map(),
    open(name) {
      const request = {}
      setImmediate(() => {
        const fresh = !databases.has(name)
        if (fresh) databases.set(name, new Map())
        request.result = connection(databases.get(name))
        storage.links.push(request.result)
        if (fresh) request.onupgradeneeded?.()
        request.onsuccess?.()
      })
      return request
    },
  }
  let tail = Promise.resolve()
  function connection(stores) {
    const paths = stores.paths ??= new Map()
    let closed = false
    return {
      close() { closed = true },
      createObjectStore(name, { keyPath } = {}) {
        stores.set(name, new Map())
        paths.set(name, keyPath)
      },
      transaction(names, mode) {
        if (closed) throw new DOMException('Closed', 'InvalidStateError')
        names = [names].flat()
        const tasks = []
        let aborted = false, finished = false, copy
        const active = () => { if (finished || aborted) throw new DOMException('Inactive', 'TransactionInactiveError') }
        const tx = {
          error: null,
          abort() { active(); aborted = true },
          objectStore(name) {
            if (!names.includes(name)) throw new DOMException('Not found', 'NotFoundError')
            const schedule = operation => {
              active()
              const request = {}
              const task = () => { request.result = operation(copy.get(name)); request.onsuccess?.({ target: request }) }
              tasks.push(task)
              return request
            }
            const write = operation => {
              if (mode !== 'readwrite') throw new DOMException('Read only', 'ReadOnlyError')
              return schedule(operation)
            }
            return {
              get: key => schedule(rows => structuredClone(rows.get(key))),
              getKey: key => schedule(rows => rows.has(key) ? key : undefined),
              getAllKeys: range => schedule(rows => [...rows.keys()].filter(key => matches(key, range)).sort()),
              put: (value, key = value[paths.get(name)]) => write(rows => {
                if (storage.failNextPut) {
                  storage.failNextPut = false
                  tx.error = new DOMException('Full', 'QuotaExceededError')
                  aborted = true
                  return
                }
                rows.set(key, structuredClone(value))
              }),
              delete: key => write(rows => { rows.delete(key) }),
              clear: () => write(rows => { rows.clear() }),
              openCursor() {
                active()
                const request = {}
                let index = -1, keys
                const step = () => {
                  const rows = copy.get(name)
                  keys ??= [...rows.keys()].sort()
                  const key = keys[++index]
                  request.result = key === undefined ? null : { key, value: structuredClone(rows.get(key)),
                    delete: () => { rows.delete(key) }, continue: () => { tasks.push(step) } }
                  request.onsuccess?.()
                }
                tasks.push(step)
                return request
              },
            }
          },
        }
        tail = tail.then(() => {
          copy = new Map(names.map(name => [name, new Map(stores.get(name))]))
          for (let i = 0; i < tasks.length && !aborted; i++) tasks[i]()
          finished = true
          if (aborted) return tx.onabort?.()
          if (mode === 'readwrite') for (const [name, rows] of copy) stores.set(name, rows)
          tx.oncomplete?.()
        })
        return tx
      },
    }
  }
  return storage
}

// Each simulated device is a separate browser. use() makes it the current one,
// so do not switch while another device still works.
export function useDatabase(storage = memoryDatabase()) {
  globalThis.indexedDB = storage
  return storage
}
