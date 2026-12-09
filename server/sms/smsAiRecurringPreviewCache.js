import crypto from 'node:crypto'

/**
 * @param {object} config
 */
export function hashAiRecurringPreviewConfig(config) {
  const payload = JSON.stringify({
    version: 2,
    referenceFingerprint: config.referenceFingerprint ?? null,
    keywords: config.keywords ?? [],
    keywordMode: config.keywordMode,
    style: config.style,
    length: config.length,
    extraInstructions: config.extraInstructions ?? null,
    generationMode: config.generationMode,
    referencePeriodDays: config.referencePeriodDays ?? null,
    targetType: config.targetType,
    groupId: config.groupId ?? null,
    occurrenceIndex: config.occurrenceIndex ?? 0,
  })
  return crypto.createHash('sha256').update(payload, 'utf8').digest('hex').slice(0, 24)
}

/**
 * @param {object} config
 * @param {string} dateYmd
 * @param {object} cacheEntry
 */
export function readPreviewCache(config, dateYmd, cacheEntry) {
  if (!cacheEntry || typeof cacheEntry !== 'object') {
    return null
  }
  const hash = hashAiRecurringPreviewConfig(config)
  if (String(cacheEntry.configHash) !== hash) {
    return null
  }
  if (String(cacheEntry.dateYmd) !== String(dateYmd).slice(0, 10)) {
    return null
  }
  const body = String(cacheEntry.body ?? '').trim()
  if (!body) {
    return null
  }
  return {
    messageBody: body,
    keywords: cacheEntry.keywords ?? [],
    referenceSources: cacheEntry.referenceSources ?? [],
  }
}

/**
 * @param {object} input
 */
export function buildPreviewCacheEntry(input) {
  return {
    configHash: hashAiRecurringPreviewConfig(input.config),
    dateYmd: String(input.dateYmd).slice(0, 10),
    body: String(input.messageBody ?? ''),
    keywords: input.keywords ?? [],
    referenceSources: input.referenceSources ?? [],
    cachedAt: new Date().toISOString(),
  }
}