import assert from 'node:assert/strict'
import test from 'node:test'

import { SMS_AI_GROUP_QUERY_JSON_SCHEMA } from './aiSmsGroupQuerySchema.js'
import { SMS_AI_GROUP_PARSE_SYSTEM } from './parseAiSmsGroupNaturalLanguage.js'

test('customerQuery.logic schema is enum AND only', () => {
  const logicSchema =
    SMS_AI_GROUP_QUERY_JSON_SCHEMA.schema.properties.customerQuery.properties.logic
  assert.deepEqual(logicSchema, { type: 'string', enum: ['AND'] })
})

test('anyOf group items expose filters only (OR via groups, not root logic)', () => {
  const anyOfItem =
    SMS_AI_GROUP_QUERY_JSON_SCHEMA.schema.properties.customerQuery.properties.anyOf.items
  assert.equal(anyOfItem.additionalProperties, false)
  assert.deepEqual(Object.keys(anyOfItem.properties).sort(), ['filters'])
  assert.deepEqual(anyOfItem.required, ['filters'])
})

test('parse system prompt requires logic AND and OR via anyOf', () => {
  assert.match(SMS_AI_GROUP_PARSE_SYSTEM, /customerQuery\.logic must ALWAYS be the string "AND"/)
  assert.match(SMS_AI_GROUP_PARSE_SYSTEM, /Express OR only via customerQuery\.anyOf/)
})