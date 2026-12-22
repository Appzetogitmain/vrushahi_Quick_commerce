import fs from "fs";
import path from "path";
import crypto from "crypto";
import { getAbsoluteUploadPath, UPLOAD_DIRS } from "../config/uploadPaths";

// Conditionally import sharp — graceful fallback if not available
let sharp: any;
try {
  sharp = require("sharp");
} catch {
  console.warn("⚠️  sharp not available — images will be stored as-is without optimization");
}

// ===== Interfaces (same shape as old cloudinaryService) =====

export interface UploadResult {
  /** Relative path stored in DB, e.g. /uploads/products/abc123.webp */
  url: string;
  /** Same as url — used by frontend callers that reference secureUrl */
  secureUrl: string;
  /** Relative path — used as the delete key (publicId) */
  publicId: string;
  width?: number;
  height?: number;
  format?: string;
  bytes?: number;
}

export interface UploadOptions {
  /** Relative upload dir, e.g. "uploads/products" */
  folder?: string;
  resourceType?: "image" | "raw" | "auto";
  /** Max width in px for image resize (default 1920) */
  maxWidth?: number;
  /** Sharp quality 1-100 (default 82) */
  quality?: number;
}

/** Error with an HTTP status, picked up by the global error handler. */
class UploadError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = "UploadError";
    this.statusCode = statusCode;
  }
}

/**
 * Resolve a caller-supplied folder to an absolute directory that is guaranteed
 * to be inside the uploads directory. The folder comes from the request body
 * (including on the public signup endpoint), so "../" must not escape it.
 */
function resolveUploadFolder(folder: string): { relative: string; absolute: string } {
  const uploadsRoot = path.resolve(getAbsoluteUploadPath("uploads"));
  const cleaned = String(folder || "")
    .replace(/\\/g, "/")
    .replace(/^\/+/, "")
    .replace(/^uploads(\/|$)/, "");
  const absolute = path.resolve(uploadsRoot, cleaned);
  if (absolute !== uploadsRoot && !absolute.startsWith(uploadsRoot + path.sep)) {
    throw new UploadError("Invalid upload folder");
  }
  const relative = path.relative(getAbsoluteUploadPath(""), absolute).split(path.sep).join("/");
  return { relative, absolute };
}

// ===== Helpers =====

/**
 * Generate a unique filename: timestamp + random hex + extension
 */
function generateFilename(originalName: string, ext: string): string {
  const timestamp = Date.now();
  const random = crypto.randomBytes(6).toString("hex");
  const safeName = path
    .basename(originalName, path.extname(originalName))
    .replace(/[^a-zA-Z0-9]/g, "-")
    .slice(0, 30);
  return `${safeName}-${timestamp}-${random}${ext}`;
}

/**
 * Process image buffer with Sharp (WebP conversion + resize).
 * Falls back to original buffer if Sharp is unavailable.
 */
async function optimizeImage(
  buffer: Buffer,
  options: UploadOptions = {}
): Promise<{ data: Buffer; ext: string; format: string }> {
  if (!sharp) {
    return { data: buffer, ext: ".jpg", format: "jpeg" };
  }

  const maxWidth = options.maxWidth ?? 1920;
  const quality = options.quality ?? 82;

  // .rotate() with no args applies the EXIF orientation. Without it, phone
  // photos come out sideways because the WebP output drops the EXIF tag.
  const image = sharp(buffer, { failOn: "none" }).rotate();
  const metadata = await sharp(buffer, { failOn: "none" }).metadata();

  // Cap the longest side at maxWidth (portrait phone photos are taller than wide)
  const longest = Math.max(metadata.width || 0, metadata.height || 0);
  const pipeline = longest > maxWidth
    ? image.resize({ width: maxWidth, height: maxWidth, fit: "inside", withoutEnlargement: true })
    : image;

  const data = await pipeline
    .webp({ quality })
    .toBuffer();

  return { data, ext: ".webp", format: "webp" };
}

/**
 * Square thumbnail written next to every uploaded image as `<name>-sq.webp`.
 * Product cards show images in a square box; without this, portrait sources are
 * letterboxed and leave wide empty margins. `position: "attention"` makes Sharp
 * crop around the busiest region, so the product stays in frame.
 * Best effort: a failure here must never fail the upload.
 */
export const SQUARE_THUMB_SUFFIX = "-sq.webp";
const SQUARE_THUMB_SIZE = 600;

async function writeSquareThumbnail(
  buffer: Buffer,
  absFilePath: string
): Promise<void> {
  if (!sharp) return;

  const thumbPath = absFilePath.replace(/\.[^.]+$/, "") + SQUARE_THUMB_SUFFIX;
  try {
    const data = await sharp(buffer)
      .resize(SQUARE_THUMB_SIZE, SQUARE_THUMB_SIZE, {
        fit: "cover",
        position: "attention",
        withoutEnlargement: true,
      })
      .webp({ quality: 80 })
      .toBuffer();
    fs.writeFileSync(thumbPath, data);
  } catch (err) {
    console.warn("⚠️  Square thumbnail generation failed:", err);
  }
}

/**
 * Save a buffer to disk and return the relative URL path stored in DB.
 */
async function saveBufferToDisk(
  buffer: Buffer,
  folder: string,
  originalName: string,
  isImage: boolean,
  options: UploadOptions = {}
): Promise<UploadResult> {
  // Always lands inside uploads/ (legacy frontend passes "products" instead of
  // "uploads/products"), and never outside it.
  const { relative: actualFolder, absolute: absDir } = resolveUploadFolder(folder);

  // Ensure directory exists
  if (!fs.existsSync(absDir)) {
    fs.mkdirSync(absDir, { recursive: true });
  }

  let fileBuffer = buffer;
  let ext = path.extname(originalName).toLowerCase() || ".jpg";
  let format = ext.replace(".", "");
  let width: number | undefined;
  let height: number | undefined;

  // Optimize images (resize + convert to WebP)
  if (isImage && sharp) {
    try {
      const optimized = await optimizeImage(buffer, options);
      fileBuffer = optimized.data;
      ext = optimized.ext;
      format = optimized.format;

      // Get dimensions from optimized image
      const meta = await sharp(fileBuffer).metadata();
      width = meta.width;
      height = meta.height;
    } catch (err) {
      // Sharp could not decode it, so it is not a usable image (corrupt, HEIC,
      // or a renamed file). Saving it would only produce a broken image later.
      console.warn("⚠️  Rejected unreadable image upload:", originalName, err);
      throw new UploadError(
        "This image could not be read. Please upload a JPG, PNG or WEBP photo, or a PDF"
      );
    }
  } else if (!isImage) {
    // Non-image uploads are PDFs only (see the document filter). Check the
    // header so a renamed file is not stored and served as a "document".
    if (buffer.subarray(0, 5).toString("latin1") !== "%PDF-") {
      throw new UploadError("This PDF could not be read. Please upload a valid PDF file");
    }
    ext = ".pdf";
    format = "pdf";
  }

  const filename = generateFilename(originalName, ext);
  const absFilePath = path.join(absDir, filename);

  // Write to disk
  fs.writeFileSync(absFilePath, fileBuffer);

  // Square variant for product cards (best effort, never blocks the upload)
  if (isImage) {
    await writeSquareThumbnail(fileBuffer, absFilePath);
  }

  // Relative path for DB storage (no domain)
  const relativePath = `/${actualFolder}/${filename}`.replace(/\/\//g, "/");

  return {
    url: relativePath,
    secureUrl: relativePath,
    publicId: relativePath,
    width,
    height,
    format,
    bytes: fileBuffer.length,
  };
}

// ===== Public API (drop-in replacement for cloudinaryService) =====

/**
 * Upload a single image from buffer to local disk.
 * Converts to WebP with Sharp if available.
 */
export async function uploadImageFromBuffer(
  buffer: Buffer,
  options: UploadOptions = {},
  originalName: string = "image.jpg"
): Promise<UploadResult> {
  const folder = options.folder || UPLOAD_DIRS.PRODUCTS;
  return saveBufferToDisk(buffer, folder, originalName, true, options);
}

/**
 * Upload a document (image or PDF) from buffer to local disk.
 * Images are optimized; PDFs are stored as-is.
 */
export async function uploadDocumentFromBuffer(
  buffer: Buffer,
  options: UploadOptions = {},
  originalName: string = "document.pdf"
): Promise<UploadResult> {
  const folder = options.folder || UPLOAD_DIRS.SELLER_DOCUMENTS;
  const isImage = options.resourceType === "image" ||
    (!originalName.endsWith(".pdf") && options.resourceType !== "raw");
  return saveBufferToDisk(buffer, folder, originalName, isImage, options);
}

/**
 * Delete a file by its relative path (publicId).
 * Silently succeeds if file does not exist.
 */
export async function deleteImage(publicId: string): Promise<void> {
  try {
    // publicId is a relative path like /uploads/products/file.webp.
    // Only ever delete inside uploads/ — reject "../" escapes.
    const uploadsRoot = path.resolve(getAbsoluteUploadPath("uploads"));
    const absPath = path.resolve(process.cwd(), String(publicId).replace(/^[\\/]+/, ""));
    if (!absPath.startsWith(uploadsRoot + path.sep)) {
      console.warn(`⚠️  Refused to delete path outside uploads: ${publicId}`);
      return;
    }
    if (fs.existsSync(absPath)) {
      fs.unlinkSync(absPath);
    }
  } catch (err) {
    console.warn(`⚠️  Could not delete file ${publicId}:`, err);
  }
}

/**
 * Delete multiple files by their relative paths.
 */
export async function deleteMultipleImages(publicIds: string[]): Promise<void> {
  await Promise.all(publicIds.map((id) => deleteImage(id)));
}
