import { Request, Response } from "express";
import mongoose from "mongoose";
import path from "path";
import fs from "fs";
import sharp from "sharp";
import Product from "../../../models/Product";
import { asyncHandler } from "../../../utils/asyncHandler";
import { getApprovedSellerIds } from "../../../utils/locationHelper";

const SITE_URL = "https://vrumarket.com";

// Size WhatsApp, Facebook and others show as a large preview
const IMAGE_WIDTH = 1200;
const IMAGE_HEIGHT = 630;
const API_URL = "https://api.vrumarket.com/api/v1";
const UPLOADS_DIR = path.join(process.cwd(), "uploads");

const escapeHtml = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

/** The product as customers can see it, or null */
const findPublicProduct = async (id: string): Promise<any> => {
  if (!mongoose.isValidObjectId(id)) return null;
  return Product.findOne({
    _id: id,
    status: "Active",
    publish: true,
    seller: { $in: await getApprovedSellerIds() },
  })
    .select("productName smallDescription mainImage variations.image updatedAt")
    .lean();
};

const getProductImage = (product: any): string =>
  product?.mainImage || product?.variations?.find((v: any) => v.image)?.image || "";

const getPreviewImageUrl = (product: any): string => {
  const image = getProductImage(product);
  if (image.startsWith("/uploads/")) {
    // The version makes apps fetch the picture again after the product changes
    const version = new Date(product.updatedAt || 0).getTime();
    return `${API_URL}/share/product/${product._id}/image.jpg?v=${version}`;
  }
  if (/^https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\//.test(image)) {
    return image.replace(
      "/image/upload/",
      `/image/upload/c_pad,b_white,w_${IMAGE_WIDTH},h_${IMAGE_HEIGHT},f_jpg,q_auto/`
    );
  }
  return image.startsWith("https://") ? image : `${SITE_URL}/icons/icon-512.png`;
};

const isResized = (imageUrl: string) =>
  imageUrl.startsWith(API_URL) || imageUrl.includes(`w_${IMAGE_WIDTH},h_${IMAGE_HEIGHT}`);

const preparedImages = new Set<string>();

/**
 * Cloudinary makes the preview picture the first time it is requested, which can
 * be too slow for WhatsApp. Request it when the product is opened, so it is ready
 * before anyone shares it. Runs in the background and never throws.
 */
export const preparePreviewImage = (product: any): void => {
  const url = getPreviewImageUrl(product);
  if (!url.startsWith("https://res.cloudinary.com/") || !isResized(url) || preparedImages.has(url)) return;
  preparedImages.add(url);
  fetch(url, { signal: AbortSignal.timeout(30000) })
    .then(async (response) => {
      await response.arrayBuffer();
      if (!response.ok) throw new Error(`status ${response.status}`);
    })
    .catch((error) => {
      preparedImages.delete(url); // try again next time
      console.warn(`[Share] Could not prepare preview picture ${url}:`, error?.message);
    });
};

/**
 * Small page with the product's name and picture for apps that build link
 * previews. They don't run the website's JavaScript, so nginx sends them here.
 */
export const getProductPreview = asyncHandler(async (req: Request, res: Response) => {
  const product = await findPublicProduct(req.params.id);
  const title = escapeHtml(product?.productName || "VruMarket");
  const description = escapeHtml(
    String(product?.smallDescription || "").trim().slice(0, 200) ||
      (product ? `Buy ${product.productName} on VruMarket` : "Your own & reliable store")
  );
  const url = product ? `${SITE_URL}/product/${product._id}` : SITE_URL;
  const imageUrl = getPreviewImageUrl(product);
  const image = escapeHtml(imageUrl);
  // With the size given, apps can lay out the preview before they have the picture
  const imageSize = isResized(imageUrl)
    ? `
<meta property="og:image:width" content="${IMAGE_WIDTH}" />
<meta property="og:image:height" content="${IMAGE_HEIGHT}" />`
    : "";

  res
    .status(product ? 200 : 404)
    .set("Cache-Control", "public, max-age=300")
    .type("html")
    .send(`<!DOCTYPE html>
<html lang="en" prefix="og: https://ogp.me/ns#">
<head>
<meta charset="UTF-8" />
<title>${title}</title>
<meta name="description" content="${description}" />
<link rel="canonical" href="${url}" />
<meta property="og:type" content="website" />
<meta property="og:site_name" content="VruMarket" />
<meta property="og:title" content="${title}" />
<meta property="og:description" content="${description}" />
<meta property="og:url" content="${url}" />
<meta property="og:image" content="${image}" />${imageSize}
<meta property="og:image:alt" content="${title}" />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:title" content="${title}" />
<meta name="twitter:description" content="${description}" />
<meta name="twitter:image" content="${image}" />
</head>
<body><h1>${title}</h1><p>${description}</p><a href="${url}">Open on VruMarket</a></body>
</html>`);
});

/** Uploaded product picture as a JPG; uploads are WebP, which not every app can preview */
export const getProductPreviewImage = asyncHandler(async (req: Request, res: Response) => {
  const image = getProductImage(await findPublicProduct(req.params.id));
  const file = path.join(process.cwd(), image);
  if (
    !image.startsWith("/uploads/") ||
    !file.startsWith(UPLOADS_DIR + path.sep) ||
    !fs.existsSync(file)
  ) {
    return res.redirect(302, `${SITE_URL}/icons/icon-512.png`);
  }

  const jpg = await sharp(file)
    .rotate()
    .resize(IMAGE_WIDTH, IMAGE_HEIGHT, { fit: "contain", background: "#ffffff" })
    .flatten({ background: "#ffffff" })
    .jpeg({ quality: 80 })
    .toBuffer();
  return res.set("Cache-Control", "public, max-age=86400").type("jpeg").send(jpg);
});
