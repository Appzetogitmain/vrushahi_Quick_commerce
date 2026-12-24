/**
 * A cart line is one product + one variant. Every part of the app that looks
 * up a cart line must go through these helpers so variants never get mixed up.
 */
const MONGO_ID = /^[0-9a-fA-F]{24}$/;

const labelOf = (v: any): string => String(v?.title || v?.value || v?.name || '');
const idOf = (v: any): string => String(v?._id || labelOf(v).toLowerCase());

/** Identifies a variant of a product from an id, or from its title for older cart lines. */
export function getVariantKey(product: any, variantId?: any, variantTitle?: any): string {
  const variations: any[] = product?.variations || [];
  const wantedId = variantId ? String(variantId) : '';

  const byId = wantedId && variations.find((v) => String(v._id) === wantedId);
  if (byId) return idOf(byId);
  if (MONGO_ID.test(wantedId)) return wantedId;
  if (variations.length === 0) return '';

  for (const label of [variantId, variantTitle]) {
    if (!label) continue;
    const wanted = String(label).toLowerCase();
    const match =
      variations.find((v) => [v.title, v.value].some((x) => x && String(x).toLowerCase() === wanted)) ||
      variations.find((v) => v.name && v.name !== 'Variation' && String(v.name).toLowerCase() === wanted);
    if (match) return idOf(match);
  }
  // The backend also falls back to the first variant
  return idOf(variations[0]);
}

export function getLineKey(product: any, variantId?: any, variantTitle?: any): string {
  return `${product?.id || product?._id}|${getVariantKey(product, variantId, variantTitle)}`;
}

/** Key of an item that is already in the cart. */
export function getItemKey(item: any): string {
  const product = item?.product;
  const variant = item?.variant && typeof item.variant === 'object' ? item.variant._id : item?.variant;
  return getLineKey(
    product,
    product?.variantId || product?.selectedVariant?._id || variant,
    product?.variantTitle || product?.pack
  );
}

/** All cart lines (one per variant) of a product. */
export function getProductLines<T extends { product: any }>(items: T[], productId: any): T[] {
  return (items || []).filter(
    (item) => item?.product && String(item.product.id || item.product._id) === String(productId)
  );
}
