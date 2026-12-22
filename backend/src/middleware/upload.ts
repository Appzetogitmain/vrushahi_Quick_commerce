import multer from "multer";
import path from "path";
import { Request } from "express";


// ─── File Size Limits ────────────────────────────────────────────────────────
// Keep in sync with MAX_UPLOAD_BYTES in frontend/src/utils/imageUpload.ts
export const MAX_UPLOAD_MB = 5;
const MAX_IMAGE_SIZE = MAX_UPLOAD_MB * 1024 * 1024;
const MAX_DOCUMENT_SIZE = MAX_UPLOAD_MB * 1024 * 1024;

// ─── Allowed MIME types ───────────────────────────────────────────────────────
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
  "image/heic",
  "image/heif",
  "application/pdf",
  "application/x-pdf",
];
const IMAGE_EXTENSIONS = [".jpg", ".jpeg", ".png", ".webp", ".gif"];
const DOCUMENT_EXTENSIONS = [
  ".jpg", ".jpeg", ".png", ".webp", ".gif", ".avif",
  ".tif", ".tiff", ".heic", ".heif", ".pdf",
];

// Some phones/browsers send camera photos with an empty or generic MIME type.
// Fall back to the file extension in that case; the upload service then checks
// the actual bytes with Sharp, so a renamed non-image is still rejected.
const GENERIC_MIME_TYPES = ["", "application/octet-stream", "binary/octet-stream"];

function isAllowed(
  file: Express.Multer.File,
  mimeTypes: string[],
  extensions: string[]
): boolean {
  const mime = (file.mimetype || "").toLowerCase();
  if (mimeTypes.includes(mime)) return true;
  const ext = path.extname(file.originalname || "").toLowerCase();
  return GENERIC_MIME_TYPES.includes(mime) && extensions.includes(ext);
}

const INVALID_IMAGE_MESSAGE =
  "Invalid file type. Please upload a JPG, PNG or WEBP image";
const INVALID_DOCUMENT_MESSAGE =
  "Invalid file type. Please upload an image (JPG, PNG, WEBP, HEIC…) or a PDF";

// ─── Memory storage (buffers passed to localUploadService for Sharp processing)
// We keep memory storage so the buffer can be passed through Sharp before
// writing to disk inside localUploadService.
const storage = multer.memoryStorage();

// ─── File filters ─────────────────────────────────────────────────────────────
const imageFileFilter = (
  _req: Request,
  file: Express.Multer.File,
  cb: multer.FileFilterCallback
) => {
  if (isAllowed(file, ALLOWED_IMAGE_TYPES, IMAGE_EXTENSIONS)) {
    cb(null, true);
  } else {
    cb(new Error(INVALID_IMAGE_MESSAGE));
  }
};

const documentFileFilter = (
  _req: Request,
  file: Express.Multer.File,
  cb: multer.FileFilterCallback
) => {
  if (isAllowed(file, ALLOWED_DOCUMENT_TYPES, DOCUMENT_EXTENSIONS)) {
    cb(null, true);
  } else {
    cb(new Error(INVALID_DOCUMENT_MESSAGE));
  }
};

// ─── Multer instances ─────────────────────────────────────────────────────────

/** Single image upload (max 5 MB) */
export const uploadSingleImage = multer({
  storage,
  limits: { fileSize: MAX_IMAGE_SIZE },
  fileFilter: imageFileFilter,
});

/** Multiple image uploads (max 5 MB each) */
export const uploadMultipleImages = multer({
  storage,
  limits: { fileSize: MAX_IMAGE_SIZE },
  fileFilter: imageFileFilter,
});

/** Single document upload — image or PDF (max 5 MB) */
export const uploadDocument = multer({
  storage,
  limits: { fileSize: MAX_DOCUMENT_SIZE },
  fileFilter: documentFileFilter,
});

/** Multiple document uploads (max 5 MB each) */
export const uploadMultipleDocuments = multer({
  storage,
  limits: { fileSize: MAX_DOCUMENT_SIZE },
  fileFilter: documentFileFilter,
});

// ─── Error handler ────────────────────────────────────────────────────────────

export const handleUploadError = (
  err: any,
  _req: Request,
  res: any,
  _next: any
) => {
  if (err instanceof multer.MulterError) {
    if (err.code === "LIMIT_FILE_SIZE") {
      return res.status(400).json({
        success: false,
        message: `File is too large. Maximum allowed size is ${MAX_UPLOAD_MB} MB`,
      });
    }
    if (err.code === "LIMIT_FILE_COUNT") {
      return res.status(400).json({
        success: false,
        message: "Too many files uploaded",
      });
    }
    if (err.code === "LIMIT_UNEXPECTED_FILE") {
      return res.status(400).json({
        success: false,
        message: "Unexpected file field",
      });
    }
  }

  if (err?.message?.includes("Invalid file type")) {
    return res.status(400).json({
      success: false,
      message: err.message,
    });
  }

  _next(err);
};
