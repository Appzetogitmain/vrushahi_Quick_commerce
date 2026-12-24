import api from "./config";

// Backend server base URL — used to convert relative paths (/uploads/...) to full URLs
const API_BASE_URL =
  (import.meta.env.VITE_API_BASE_URL as string || "http://localhost:9000/api/v1")
    .replace(/\/api\/v\d+\/?$/, "");

export interface UploadResult {
  /** Relative path stored in DB, e.g. /uploads/products/abc.webp */
  url: string;
  /** Same as url */
  secureUrl: string;
  /** Relative path — used as delete key */
  publicId: string;
  width?: number;
  height?: number;
  format?: string;
  bytes?: number;
}

export interface UploadResponse {
  success: boolean;
  data: UploadResult | UploadResult[];
  message?: string;
}

/**
 * Convert a relative upload path (e.g. /uploads/products/file.webp)
 * to a full URL using the backend base URL.
 * Pass-through if already a full URL (http/https).
 */
export function getImageUrl(path: string | undefined | null): string {
  if (!path) return "";
  if (path.startsWith("http://") || path.startsWith("https://") || path.startsWith("data:")) return path;
  return `${API_BASE_URL}${path}`;
}

/**
 * Save an uploaded file to the user's device.
 *
 * Uploads are served from the API domain, and browsers ignore the `download`
 * attribute on cross-origin links (they just navigate to the file). So fetch
 * the file (the API sends CORS headers for the frontend origin) and save it
 * from a same-origin blob URL. Falls back to opening it in a new tab.
 */
export async function downloadFile(path: string, filename?: string): Promise<void> {
  const url = getImageUrl(path);
  const name =
    filename ||
    decodeURIComponent(url.split("?")[0].split("/").pop() || "document");

  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const blob = await res.blob();
    const blobUrl = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = blobUrl;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 10000);
  } catch (err) {
    console.warn("Direct download failed, opening file instead:", err);
    window.open(url, "_blank", "noopener,noreferrer");
  }
}

/**
 * Upload a single image via backend — returns UploadResult with relative path
 */
export async function uploadImage(
  file: File,
  folder?: string
): Promise<UploadResult> {
  const formData = new FormData();
  if (folder) formData.append("folder", folder);
  formData.append("image", file);

  const response = await api.post<UploadResponse>("/upload/image", formData);

  if (response.data.success && response.data.data) {
    return Array.isArray(response.data.data)
      ? response.data.data[0]
      : response.data.data;
  }

  throw new Error(response.data.message || "Failed to upload image");
}

/**
 * Generic upload function (used by newer components)
 */
export async function uploadFile(
  file: File,
  folder?: string
): Promise<UploadResponse> {
  const formData = new FormData();
  if (folder) formData.append("folder", folder);
  formData.append("image", file);

  const response = await api.post<UploadResponse>("/upload/image", formData);
  return response.data;
}

/**
 * Upload multiple images via backend
 */
export async function uploadImages(
  files: File[],
  folder?: string
): Promise<UploadResult[]> {
  const formData = new FormData();
  if (folder) formData.append("folder", folder);
  files.forEach((file) => formData.append("images", file));

  const response = await api.post<UploadResponse>("/upload/images", formData);

  if (response.data.success && response.data.data) {
    return Array.isArray(response.data.data)
      ? response.data.data
      : [response.data.data];
  }

  throw new Error(response.data.message || "Failed to upload images");
}

/**
 * Upload a document (image or PDF) via backend
 */
export async function uploadDocument(
  file: File,
  folder?: string
): Promise<UploadResult> {
  const formData = new FormData();
  if (folder) formData.append("folder", folder);
  formData.append("document", file);

  const response = await api.post<UploadResponse>("/upload/document", formData);

  if (response.data.success && response.data.data) {
    return Array.isArray(response.data.data)
      ? response.data.data[0]
      : response.data.data;
  }

  throw new Error(response.data.message || "Failed to upload document");
}

/**
 * Public endpoint for uploading documents (e.g., during signup — no auth required)
 */
export async function uploadDocumentPublic(
  file: File,
  folder?: string
): Promise<UploadResult> {
  const formData = new FormData();
  if (folder) formData.append("folder", folder);
  formData.append("document", file);

  const response = await api.post<UploadResponse>(
    "/upload/document-public",
    formData
  );

  if (response.data.success && response.data.data) {
    return Array.isArray(response.data.data)
      ? response.data.data[0]
      : response.data.data;
  }

  throw new Error(response.data.message || "Failed to upload document");
}

/**
 * Upload multiple documents via backend
 */
export async function uploadDocuments(
  files: File[],
  folder?: string
): Promise<UploadResult[]> {
  const formData = new FormData();
  if (folder) formData.append("folder", folder);
  files.forEach((file) => formData.append("documents", file));

  const response = await api.post<UploadResponse>("/upload/documents", formData);

  if (response.data.success && response.data.data) {
    return Array.isArray(response.data.data)
      ? response.data.data
      : [response.data.data];
  }

  throw new Error(response.data.message || "Failed to upload documents");
}

/**
 * Delete a file by its relative path (publicId), e.g. /uploads/products/file.webp
 */
export async function deleteImage(publicId: string): Promise<void> {
  // Strip leading slash for the URL param
  const cleanId = publicId.startsWith("/") ? publicId.slice(1) : publicId;
  const response = await api.delete<{ success: boolean; message?: string }>(
    `/upload/${cleanId}`
  );

  if (!response.data.success) {
    throw new Error(response.data.message || "Failed to delete file");
  }
}

/**
 * Square-cropped variant of a product image, for card thumbnails.
 *
 * Product cards render a square box. Portrait sources (most of the catalogue)
 * letterbox inside it and leave wide empty side margins, so ask for a
 * subject-aware square crop instead:
 *   - Cloudinary: `c_fill,ar_1:1,g_auto` crops around the detected subject.
 *   - Server uploads: the `-sq.webp` file written at upload time.
 *   - Anything else: returned unchanged.
 *
 * The `-sq` file does not exist for images uploaded before this was added, so
 * callers should fall back to getImageUrl(path) on error.
 */
export function getSquareImageUrl(path: string | undefined | null): string {
  if (!path) return "";

  // Cloudinary: insert the transformation right after /upload/
  if (path.includes("res.cloudinary.com") && path.includes("/upload/")) {
    return path.replace(
      "/upload/",
      "/upload/c_fill,ar_1:1,g_auto,q_auto,f_auto/"
    );
  }

  // Locally uploaded images: the squared sibling written by the upload service
  if (/^\/uploads\/.+\.(webp|jpe?g|png|gif|avif)$/i.test(path)) {
    return getImageUrl(path.replace(/\.[^.]+$/, "") + "-sq.webp");
  }

  return getImageUrl(path);
}
