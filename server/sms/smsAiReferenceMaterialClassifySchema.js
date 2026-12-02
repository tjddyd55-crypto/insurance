/** JSON schema — 참고자료 붙여넣기 블록 메타 분류 (배치) */
export const SMS_AI_REFERENCE_CLASSIFY_JSON_SCHEMA = {
  name: 'sms_ai_reference_material_classify',
  schema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      blocks: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            index: { type: 'integer' },
            insurer: { type: 'string' },
            product: { type: 'string' },
            topic: { type: 'string' },
            effectiveToEstimate: { type: ['string', 'null'] },
            conflict: { type: 'boolean' },
          },
          required: ['index', 'insurer', 'product', 'topic', 'effectiveToEstimate', 'conflict'],
        },
      },
    },
    required: ['blocks'],
  },
}