import {
  fieldSpecWithDbMapping,
  normalizeFieldSpec,
} from '../pdf-engine/schema/fieldSpec.js'
import { inputRoleFromPdfFieldRow } from '../pdf-engine/schema/inputRole.js'
import { parsePlacementsColumn } from '../pdf-engine/schema/placementsColumn.js'

export function claimFieldRowToDto(row) {
  const { placements, textOutput } = parsePlacementsColumn(row.placements)
  const base = normalizeFieldSpec(
    {
      fieldKey: row.field_key,
      label: row.label,
      fieldType: row.field_type,
      required: row.required,
      orderIndex: row.order_index,
      inputOrder: row.input_order != null ? Number(row.input_order) : null,
      inputRole: 'customer',
      options: Array.isArray(row.options) ? row.options : null,
      placements,
      textOutput: textOutput ?? undefined,
    },
    row.order_index,
  )
  const withMapping = fieldSpecWithDbMapping(base, row.data_mapping)
  return {
    id: row.id,
    ...withMapping,
    inputRole: inputRoleFromPdfFieldRow({ ...row, input_role: 'customer' }),
  }
}