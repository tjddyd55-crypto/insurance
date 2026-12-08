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
            category: {
              type: 'string',
              enum: [
                'new_product',
                'coverage_change',
                'premium_change',
                'eligibility_change',
                'sales_end',
                'health_info',
                'regulation_change',
                'other',
              ],
            },
            keywords: {
              type: 'array',
              items: { type: 'string' },
            },
            summary: { type: 'string' },
            customerUsableInfo: { type: 'string' },
            effectiveFrom: { type: ['string', 'null'] },
            effectiveToEstimate: { type: ['string', 'null'] },
            conflict: { type: 'boolean' },
          },
          required: [
            'index',
            'insurer',
            'product',
            'topic',
            'category',
            'keywords',
            'summary',
            'customerUsableInfo',
            'effectiveFrom',
            'effectiveToEstimate',
            'conflict',
          ],
        },
      },
    },
    required: ['blocks'],
  },
}