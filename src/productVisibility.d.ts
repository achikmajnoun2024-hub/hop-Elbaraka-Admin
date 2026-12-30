export type ExistingProductVisibility = {
  auto_hidden_for_stock?: boolean;
} | null | undefined;

export function preserveAutoHiddenForStock(existingProduct: ExistingProductVisibility): boolean;
