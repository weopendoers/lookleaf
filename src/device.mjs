// What matters about the browser for keeping a journal. Safari deletes the data
// of a website after 7 days of use without a tap or key press on that site. An
// app on the Home Screen is exempt and keeps its own data, apart from Safari's.
// https://webkit.org/tracking-prevention/ read on 2026-12-26.
const agent = navigator.userAgent
// An iPad calls itself a Mac, but no Mac has a touch screen.
export const isIPhoneOrIPad = /iPhone|iPad|iPod/.test(agent) || /Macintosh/.test(agent) && navigator.maxTouchPoints > 1
export const isSafari = /Version\/[\d.]+ .*Safari\//.test(agent) && !/Chrome|Chromium|Android/.test(agent)
export const isInstalled = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches
