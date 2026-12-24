import { Product } from '../types/domain';

export interface CalculatedPrice {
  displayPrice: number;
  mrp: number;
  discount: number;
  hasDiscount: boolean;
}

export const calculateProductPrice = (product: any, variationSelector?: number | string): CalculatedPrice => {
  if (!product) {
    return {
      displayPrice: 0,
      mrp: 0,
      discount: 0,
      hasDiscount: false
    };
  }

  let variation;
  if (typeof variationSelector === 'number') {
    variation = product.variations?.[variationSelector];
  } else if (typeof variationSelector === 'string') {
    // Match by _id, id, title, value, or name
    variation = product.variations?.find((v: any) =>
      v._id === variationSelector ||
      v._id?.toString() === variationSelector ||
      v.id === variationSelector ||
      v.title === variationSelector ||
      v.value === variationSelector ||
      v.name === variationSelector
    );
  }

  // Fallback to first variation if no match found but variations exist
  if (!variation && product.variations?.length > 0) {
    variation = product.variations[0];
  }

  // A variant only ever uses its own price and discount.
  // Keep in step with getSellingPrice in backend/src/utils/productPrice.ts.
  const priced = Number(variation?.price) > 0 ? variation : product;
  const displayPrice = Number(priced.discPrice) > 0
    ? Number(priced.discPrice)
    : (Number(priced.price) || 0);

  const mrp = variation?.price || product.mrp || product.compareAtPrice || product.price || 0;

  const hasDiscount = mrp > displayPrice;
  const discount = hasDiscount ? Math.round(((mrp - displayPrice) / mrp) * 100) : 0;

  return {
    displayPrice,
    mrp,
    discount,
    hasDiscount
  };
};
