// Simulation only. Never posts to a customer balance or the payments ledger.
export function previewPolicy(config, actor, sent) {
  const grant = config.grants.find((entry) => entry.actor === actor)
  const free = config.freePages + (grant?.free ?? 0)
  const price = config.plan === 'free' ? 0 : config.price
  const estimated = BigInt(Math.max(0, sent - free)) * BigInt(price)
  const balance = BigInt(grant?.prepaid ?? 0)
  return {
    free,
    estimated: String(estimated),
    shortfall:
      config.plan === 'prepaid'
        ? String(estimated > balance ? estimated - balance : 0n)
        : null,
  }
}
export function validGrants(entries) {
  return (
    Array.isArray(entries) &&
    entries.length <= 5000 &&
    entries.every(
      (entry) =>
        entry &&
        typeof entry.actor === 'string' &&
        entry.actor.trim().length > 0 &&
        entry.actor.length <= 128 &&
        [entry.free, entry.prepaid, entry.limit].every(
          (n) => Number.isSafeInteger(n) && n >= 0 && n <= 1e12,
        ),
    ) &&
    new Set(entries.map((e) => e.actor)).size === entries.length
  )
}
