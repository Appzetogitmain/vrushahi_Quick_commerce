/**
 * Ids as people see them. Use these wherever an id is shown, exported or shared,
 * so the same order or product has the same id on every page.
 */
const DATABASE_ID = /^[a-f0-9]{24}$/i;

/** Order number (ORD-12345678). The database id is only for links and lookups. */
export function getOrderNumber(order: any): string {
  if (order?.orderNumber) return order.orderNumber;
  const id = String(order?._id || order?.id || '');
  if (!id) return 'N/A';
  return DATABASE_ID.test(id) ? `ORD-${id.slice(-8).toUpperCase()}` : id;
}

/** Short id of a product, variation, category or order item: last 6 characters in capitals. */
export function shortId(id: any): string {
  if (!id) return 'N/A';
  // Products without saved variations use "<product id>-default" / "<product id>-0"
  const [base, ...suffix] = String(id).split('-');
  return DATABASE_ID.test(base)
    ? [base.slice(-6).toUpperCase(), ...suffix].join('-')
    : String(id);
}

/** Name of the variant an order item was bought in; '' rather than a database id. */
export function getVariantName(item: any): string {
  const variant = item?.variant || item?.variation;
  if (item?.variationName) return item.variationName;
  if (!variant) return '';
  if (typeof variant === 'object') return variant.title || variant.value || '';
  const match = (item?.product?.variations || []).find((v: any) => String(v._id) === String(variant));
  if (match) return match.title || match.value || '';
  return /^[a-f\d]{24}$/i.test(String(variant)) ? '' : String(variant);
}
