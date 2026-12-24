/**
 * The price the customer pays: the discounted price when set, otherwise the MRP
 */
const getSellingPrice = (item: any): number =>
  Number(item?.discPrice) > 0 ? Number(item.discPrice) : Number(item?.price);

/**
 * Checks that the cost price is not above the selling price.
 * Returns an error message, or null when valid or when no cost price is given.
 */
export const getCostPriceError = (
  costPrice: any,
  pricedItem: { price?: any; discPrice?: any } | undefined
): string | null => {
  if (costPrice === undefined || costPrice === null || costPrice === "") return null;

  const cost = Number(costPrice);
  if (!Number.isFinite(cost) || cost < 0) {
    return "Cost price must be a valid positive number";
  }

  const sellingPrice = getSellingPrice(pricedItem);
  if (cost > sellingPrice) {
    return `Cost price (${cost}) must be less than or equal to the selling price (${sellingPrice})`;
  }
  return null;
};
