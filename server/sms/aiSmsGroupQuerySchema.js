/** JSON schema for NL → customerQuery parsing (SMS AI group only). */
export const SMS_AI_GROUP_QUERY_JSON_SCHEMA = {
  name: 'sms_ai_group_customer_query',
  schema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      requiresClarification: { type: 'boolean' },
      clarificationQuestion: { type: ['string', 'null'] },
      suggestedGroupName: { type: ['string', 'null'] },
      ageBasisNote: { type: ['string', 'null'] },
      customerQuery: {
        type: ['object', 'null'],
        additionalProperties: false,
        properties: {
          logic: { type: 'string', enum: ['AND'] },
          filters: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                field: { type: 'string' },
                operator: { type: 'string' },
                value: { type: ['string', 'number', 'boolean', 'null'] },
                valueTo: { type: ['string', 'number', 'null'] },
              },
              required: ['field', 'operator', 'value', 'valueTo'],
            },
          },
          anyOf: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                filters: {
                  type: 'array',
                  items: {
                    type: 'object',
                    additionalProperties: false,
                    properties: {
                      field: { type: 'string' },
                      operator: { type: 'string' },
                      value: { type: ['string', 'number', 'boolean', 'null'] },
                      valueTo: { type: ['string', 'number', 'null'] },
                    },
                    required: ['field', 'operator', 'value', 'valueTo'],
                  },
                },
              },
              required: ['filters'],
            },
          },
          sort: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                field: { type: 'string' },
                direction: { type: 'string' },
              },
              required: ['field', 'direction'],
            },
          },
          limit: { type: ['number', 'null'] },
          unsupportedField: { type: ['string', 'null'] },
        },
        required: ['logic', 'filters', 'anyOf', 'sort', 'limit', 'unsupportedField'],
      },
    },
    required: [
      'requiresClarification',
      'clarificationQuestion',
      'suggestedGroupName',
      'ageBasisNote',
      'customerQuery',
    ],
  },
}