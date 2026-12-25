const GSTIN_FORMAT = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const DIGITS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";

export const normalizeGstin = (value: unknown): string => String(value ?? "").replace(/\s/g, "").toUpperCase();

/** Checks the format and the last character, which is calculated from the first 14 */
export const isValidGstin = (value: unknown): boolean => {
  const gstin = normalizeGstin(value);
  if (!GSTIN_FORMAT.test(gstin)) return false;
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const product = DIGITS.indexOf(gstin[i]) * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(product / 36) + (product % 36);
  }
  return DIGITS[(36 - (sum % 36)) % 36] === gstin[14];
};

/** Why a seller's GST number can't be accepted, or null. A GSTIN contains its owner's PAN. */
export const getGstinProblem = (gstNumber: unknown, panCard: unknown): string | null => {
  const gstin = normalizeGstin(gstNumber);
  if (!isValidGstin(gstin)) return "This GST number is not valid. Please check it against your GST certificate.";
  const pan = String(panCard ?? "").trim().toUpperCase();
  if (pan && gstin.slice(2, 12) !== pan) return "This GST number does not belong to your PAN number.";
  return null;
};

/** The settings page used to save the GST number as taxNumber, the signup form as gstNumber */
export const getSavedGstin = (seller: any): string => normalizeGstin(seller?.gstNumber || seller?.taxNumber);

/**
 * The seller's own GST number, or "" when they sell under the admin's GST. It needs a valid
 * number and the certificate; an admin checks both before the store is approved.
 */
export const getOwnGstin = (seller: any): string => {
  const gstin = getSavedGstin(seller);
  return seller?.gstDocument && isValidGstin(gstin) ? gstin : "";
};
