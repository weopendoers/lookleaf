// What AI replies cost, added up per month. Encrypted, on this device only,
// never in sync or a backup. Settings shows the sum.
const NAME = 'ai-usage'
const monthOf = date => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0')].join('-')

// usage: from askOpenAI, or null if OpenAI reported none although the question
// was sent. That counts as an unknown cost, never as zero.
export const recordUsage = (vault, usage, now = new Date()) => vault.changeSecret(NAME, record => {
  const months = { ...record?.months }, month = monthOf(now), before = months[month] ?? { requests: 0, unknown: 0, cost: 0 }
  const known = Number.isFinite(usage?.cost) && usage.cost >= 0
  months[month] = { requests: before.requests + 1, unknown: before.unknown + (known ? 0 : 1), cost: before.cost + (known ? usage.cost : 0) }
  return { months }
})

// Call right before a request. It counts at once, with an unknown cost, so that
// a lock or a lost connection never makes it look free. Then give the function
// it returns what src/ai/ came back with. Counting never stops a request.
export async function countRequest(vault, now = new Date()) {
  let counted = true
  await recordUsage(vault, null, now).catch(() => { counted = false })
  return async ({ usage, sent }) => {
    if (!counted || sent && !usage) return
    await vault.changeSecret(NAME, record => {
      const month = monthOf(now), { [month]: before, ...others } = record?.months ?? {}
      if (!before) return undefined
      const requests = before.requests - (sent ? 0 : 1)
      return { months: requests ? { ...others, [month]: { requests, unknown: before.unknown - 1, cost: before.cost + (sent ? usage.cost : 0) } } : others }
    }).catch(() => {})
  }
}

// {month, total, since}: {requests, unknown, cost} for this month and for all
// months, and the first month as 'YYYY-MM'. null if nothing was recorded.
export async function readUsageTotals(vault, now = new Date()) {
  const months = (await vault.secret(NAME))?.months ?? {}, names = Object.keys(months).sort()
  if (!names.length) return null
  const none = { requests: 0, unknown: 0, cost: 0 }
  const total = Object.values(months).reduce((sum, item) => ({ requests: sum.requests + item.requests, unknown: sum.unknown + item.unknown, cost: sum.cost + item.cost }), none)
  return { month: months[monthOf(now)] ?? none, total, since: names[0] }
}
