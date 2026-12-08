import { resolveMessageType } from './smsMessageUtils.js'

/**
 * @param {string} messageBody
 * @param {{ sendable: number; excluded: number }} counts
 */
export function estimateAiRecurringSendCost(messageBody, counts) {
  const sendable = Math.max(0, Number(counts.sendable) || 0)
  const messageType = resolveMessageType(messageBody)
  return {
    estimatedPrice: null,
    costNote: '알리고 잔여 건수 기준 차감',
    estimatedSendUnits: sendable > 0 ? [{ type: messageType, count: sendable }] : [],
    messageType,
  }
}