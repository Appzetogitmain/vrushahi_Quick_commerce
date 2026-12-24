/**
 * What a customer pays for one unit. A variant only ever uses its own price and
 * discount; the product's own price counts only for products without variants.
 * Keep in step with calculateProductPrice in frontend/src/utils/priceUtils.ts.
 */
export const getSellingPrice = (product: any, variation?: any): number => {
  const priced = Number(variation?.price) > 0 ? variation : product;
  const discounted = Number(priced?.discPrice) || 0;
  return discounted > 0 ? discounted : Number(priced?.price) || 0;
};
