/**
 * Image upload utility functions
 */

export interface ImagePreview {
  file: File;
  preview: string;
  name: string;
  size: number;
}

/** Per-file upload limit. Keep in sync with MAX_UPLOAD_MB in backend/src/middleware/upload.ts */
export const MAX_UPLOAD_MB = 5;
export const MAX_UPLOAD_BYTES = MAX_UPLOAD_MB * 1024 * 1024;

const ALLOWED_IMAGE_TYPES = [
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/gif",
];
const ALLOWED_DOCUMENT_TYPES = [
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/avif",
  "image/tiff",
  "image/bmp",
  "image/heic",
  "image/heif",
  "application/pdf",
];

/**
 * `accept` attribute for document pickers (licenses, ID proofs…): any photo
 * format plus PDF. Extensions are listed too because some Android/Windows
 * pickers ignore MIME wildcards or report HEIC/PDF with an empty type.
 */
export const DOCUMENT_ACCEPT =
  "image/*,application/pdf,.pdf,.jpg,.jpeg,.png,.webp,.gif,.avif,.tif,.tiff,.bmp,.heic,.heif";

/** Formats the server can read as-is when the browser cannot convert a photo. */
const SERVER_READABLE_IMAGE_TYPES = [
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/avif",
  "image/tiff",
];

// Photos straight from a phone camera are often HEIC (iPhone), and some
// Android pickers hand over files with an empty MIME type. Recognise both.
const CONVERTIBLE_IMAGE_TYPES = ["image/heic", "image/heif"];
const IMAGE_EXTENSION_RE = /\.(jpe?g|png|webp|gif|avif|tiff?|bmp|heic|heif)$/i;
const GENERIC_TYPES = ["", "application/octet-stream"];

const INVALID_IMAGE_MESSAGE = "Please choose a JPG, PNG or WEBP image";
const INVALID_DOCUMENT_MESSAGE = "Please choose an image (JPG, PNG, WEBP, HEIC…) or a PDF";

function toMB(bytes: number): string {
  return (bytes / 1024 / 1024).toFixed(2);
}

function tooLargeMessage(file: File): string {
  return `File is ${toMB(file.size)} MB. Maximum allowed size is ${MAX_UPLOAD_MB} MB`;
}

/** True for anything the browser may be able to decode as a photo. */
function looksLikeImage(file: File): boolean {
  const type = (file.type || "").toLowerCase();
  if (type.startsWith("image/")) return true;
  return GENERIC_TYPES.includes(type) && IMAGE_EXTENSION_RE.test(file.name);
}

/**
 * Validate image file (type + 5 MB size limit)
 */
export function validateImageFile(file: File): {
  valid: boolean;
  error?: string;
} {
  const type = (file.type || "").toLowerCase();
  const typeOk =
    ALLOWED_IMAGE_TYPES.includes(type) ||
    (GENERIC_TYPES.includes(type) && IMAGE_EXTENSION_RE.test(file.name));

  if (!typeOk) {
    return { valid: false, error: INVALID_IMAGE_MESSAGE };
  }

  if (file.size > MAX_UPLOAD_BYTES) {
    return { valid: false, error: tooLargeMessage(file) };
  }

  return { valid: true };
}

/**
 * Validate document file (image or PDF, 5 MB size limit)
 */
export function validateDocumentFile(file: File): {
  valid: boolean;
  error?: string;
} {
  const type = (file.type || "").toLowerCase();
  const typeOk =
    ALLOWED_DOCUMENT_TYPES.includes(type) ||
    (GENERIC_TYPES.includes(type) && (IMAGE_EXTENSION_RE.test(file.name) || /\.pdf$/i.test(file.name)));

  if (!typeOk) {
    return { valid: false, error: INVALID_DOCUMENT_MESSAGE };
  }

  if (file.size > MAX_UPLOAD_BYTES) {
    return { valid: false, error: tooLargeMessage(file) };
  }

  return { valid: true };
}

/**
 * One-stop preparation for a user-picked photo or document:
 *   1. rejects files over 5 MB and unsupported types with a clear message
 *   2. resizes/re-encodes photos in the browser (≤1920px, JPEG) so uploads are
 *      small and fast on mobile data; HEIC photos are converted to JPEG where
 *      the browser can decode them (Safari / iOS)
 * PDFs are passed through unchanged. The server optimises again after upload.
 */
export async function prepareFileForUpload(
  file: File,
  options: { allowPdf?: boolean } = {}
): Promise<{ file?: File; error?: string }> {
  const isPdf =
    /^application\/(x-)?pdf$/i.test(file.type) ||
    (GENERIC_TYPES.includes(file.type) && /\.pdf$/i.test(file.name));

  if (isPdf) {
    if (!options.allowPdf) return { error: INVALID_IMAGE_MESSAGE };
    if (file.size > MAX_UPLOAD_BYTES) return { error: tooLargeMessage(file) };
    return { file };
  }

  if (!looksLikeImage(file)) {
    return { error: options.allowPdf ? INVALID_DOCUMENT_MESSAGE : INVALID_IMAGE_MESSAGE };
  }

  if (file.size > MAX_UPLOAD_BYTES) {
    return { error: tooLargeMessage(file) };
  }

  // GIFs would lose their animation on a canvas; send as-is.
  if (file.type === "image/gif") return { file };

  try {
    const compressed = await compressImage(file);
    return { file: compressed };
  } catch (err) {
    console.warn("Image compression failed, uploading original:", err);
    const type = (file.type || "").toLowerCase();
    if (
      CONVERTIBLE_IMAGE_TYPES.includes(type) ||
      /\.(heic|heif)$/i.test(file.name)
    ) {
      return {
        error:
          "HEIC photos are not supported on this browser. Please choose a JPG or PNG photo",
      };
    }
    if (!SERVER_READABLE_IMAGE_TYPES.includes(type) && !GENERIC_TYPES.includes(type)) {
      return {
        error: "This image format could not be read. Please choose a JPG or PNG photo, or a PDF",
      };
    }
    return { file };
  }
}

/**
 * Create preview URL for image file
 */
export function createImagePreview(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      if (e.target?.result) {
        resolve(e.target.result as string);
      } else {
        reject(new Error("Failed to create image preview"));
      }
    };
    reader.onerror = () => reject(new Error("Failed to read image file"));
    reader.readAsDataURL(file);
  });
}

/**
 * Create preview for multiple image files
 */
export async function createImagePreviews(
  files: File[]
): Promise<ImagePreview[]> {
  const previews = await Promise.all(
    files.map(async (file) => {
      const preview = await createImagePreview(file);
      return {
        file,
        preview,
        name: file.name,
        size: file.size,
      };
    })
  );

  return previews;
}

/**
 * Format file size for display
 */
export function formatFileSize(bytes: number): string {
  if (bytes === 0) return "0 Bytes";

  const k = 1024;
  const sizes = ["Bytes", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));

  return Math.round((bytes / Math.pow(k, i)) * 100) / 100 + " " + sizes[i];
}

/**
 * Get file extension from filename
 */
export function getFileExtension(filename: string): string {
  return filename.slice(((filename.lastIndexOf(".") - 1) >>> 0) + 2);
}

/**
 * Check if file is an image
 */
export function isImageFile(file: File): boolean {
  return looksLikeImage(file);
}

/**
 * Check if file is a PDF
 */
export function isPdfFile(file: File): boolean {
  return /^application\/(x-)?pdf$/i.test(file.type) || /\.pdf$/i.test(file.name);
}

/** Decode an image file, honouring EXIF orientation where supported. */
function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Failed to load image"));
    };
    img.src = url;
  });
}

/**
 * Compress image before upload.
 * Scales the longest side down to `maxWidth` and re-encodes: PNG stays PNG
 * (keeps transparency), everything else (JPEG, WEBP, HEIC…) becomes JPEG.
 * If the result is not smaller than a browser-native original, the original
 * is returned. Rejects if the browser cannot decode the file.
 */
export async function compressImage(
  file: File,
  maxWidth: number = 1920,
  quality: number = 0.82
): Promise<File> {
  if (!isImageFile(file)) return file; // e.g. PDF
  if (file.type === "image/gif") return file;

  const img = await loadImage(file);

  let width = img.naturalWidth || img.width;
  let height = img.naturalHeight || img.height;
  const longest = Math.max(width, height);
  if (longest > maxWidth) {
    const scale = maxWidth / longest;
    width = Math.round(width * scale);
    height = Math.round(height * scale);
  }

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Failed to get canvas context");

  const keepPng = file.type === "image/png";
  const outType = keepPng ? "image/png" : "image/jpeg";
  if (!keepPng) {
    // JPEG has no alpha channel — paint white instead of black behind it
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
  }
  ctx.drawImage(img, 0, 0, width, height);

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, outType, keepPng ? undefined : quality)
  );
  if (!blob) throw new Error("Failed to compress image");

  const browserNative = ["image/jpeg", "image/jpg", "image/png", "image/webp"].includes(
    file.type
  );
  if (browserNative && blob.size >= file.size) return file;

  const baseName = file.name.replace(/\.[^.]+$/, "") || "photo";
  const ext = outType === "image/png" ? ".png" : ".jpg";
  return new File([blob], baseName + ext, {
    type: outType,
    lastModified: Date.now(),
  });
}
