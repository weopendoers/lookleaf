// Do something exactly while something else is encrypting. text is part of the
// encryption context, for example 'journal/'. Happens once.
export function duringEncryption(text, work) {
  const { subtle } = crypto, real = Object.getPrototypeOf(subtle).encrypt
  let done = false
  subtle.encrypt = async function (...input) {
    if (!done && new TextDecoder().decode(input[0].additionalData).includes(text)) {
      done = true
      delete subtle.encrypt
      await work()
    }
    return real.apply(subtle, input)
  }
  return () => { delete subtle.encrypt; return done }
}
