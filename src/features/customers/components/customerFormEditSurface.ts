export type CustomerFormEditSurfaceVariant = 'pc' | 'mobile'

export function customerFormEditSurfaceClass(variant: CustomerFormEditSurfaceVariant): string {
  return variant === 'pc' ? 'customer-form-edit-surface--pc' : 'customer-form-edit-surface--mobile'
}