/** Validate an explicit customer classification from a write or list filter. */
export function isCustomerContractStatus(value) {
  return value === 'CONTRACTED' || value === 'UNCONTRACTED'
}
