import React, { useState, useRef } from 'react';
import { uploadDocument, uploadDocumentPublic, getImageUrl } from '../services/api/uploadService';
import { prepareFileForUpload, MAX_UPLOAD_MB, DOCUMENT_ACCEPT } from '../utils/imageUpload';

interface FileUploadProps {
  label: string;
  onUploadSuccess: (url: string) => void;
  onUploadError?: (error: string) => void;
  accept?: string;
  required?: boolean;
  value?: string;
}

const FileUpload: React.FC<FileUploadProps> = ({
  label,
  onUploadSuccess,
  onUploadError,
  accept = DOCUMENT_ACCEPT,
  required = false,
  value
}) => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(value || null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0];
    // Reset so choosing the same file again (e.g. after an error) still fires onChange
    e.target.value = '';
    if (!picked) return;

    const fail = (msg: string) => {
      setError(msg);
      if (onUploadError) onUploadError(msg);
    };

    setLoading(true);
    setError(null);

    try {
      // Validates type + 5 MB limit, then resizes/compresses photos in the browser
      const prepared = await prepareFileForUpload(picked, { allowPdf: accept.includes('pdf') });
      if (!prepared.file) {
        fail(prepared.error || 'Invalid file');
        return;
      }

      // Signup is unauthenticated; logged-in users go through the protected route.
      // Both use the shared API client (same base URL + auth header as the rest of the app).
      const result = localStorage.getItem('authToken')
        ? await uploadDocument(prepared.file)
        : await uploadDocumentPublic(prepared.file);

      if (!result?.url) throw new Error('Upload failed');
      setPreview(result.url);
      onUploadSuccess(result.url);
    } catch (err: any) {
      console.error("File upload error:", err);
      if (err.response?.status === 413) {
        fail(`File is too large. Maximum allowed size is ${MAX_UPLOAD_MB} MB`);
      } else {
        fail(err.response?.data?.message || err.message || "Failed to upload file");
      }
    } finally {
      setLoading(false);
    }
  };

  const triggerFileInput = () => {
    if (fileInputRef.current) {
      fileInputRef.current.click();
    }
  };

  return (
    <div className="space-y-2">
      <label className="block text-xs font-bold text-neutral-400 uppercase tracking-widest mb-2 ml-1">
        {label} {required && <span className="text-red-500">*</span>}
      </label>
      
      <div 
        onClick={triggerFileInput}
        className={`relative cursor-pointer group border-2 border-dashed rounded-2xl p-4 transition-all duration-300 flex flex-col items-center justify-center min-h-[120px] ${
          error ? 'border-red-300 bg-red-50' : 
          preview ? 'border-green-300 bg-green-50' : 
          'border-green-600/20 bg-neutral-50/50 hover:border-green-500 hover:bg-white'
        }`}
      >
        <input 
          type="file" 
          ref={fileInputRef}
          onChange={handleFileChange}
          accept={accept}
          className="hidden"
        />

        {loading ? (
          <div className="flex flex-col items-center space-y-2">
            <div className="w-8 h-8 border-4 border-green-600 border-t-transparent rounded-full animate-spin"></div>
            <p className="text-xs text-green-600 font-medium font-bold">Uploading...</p>
          </div>
        ) : preview ? (
          <div className="flex flex-col items-center space-y-2 w-full">
            {preview.split('?')[0].toLowerCase().endsWith('.pdf') ? (
              <div className="flex items-center gap-2 p-2 bg-white rounded-lg shadow-sm">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-red-500">
                  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
                  <polyline points="14 2 14 8 20 8"></polyline>
                </svg>
                <span className="text-xs font-medium text-neutral-600 truncate max-w-[150px]">PDF Document</span>
              </div>
            ) : (
              <img src={getImageUrl(preview)} alt="Preview" className="h-20 w-auto object-contain rounded-lg shadow-sm" />
            )}
            <p className="text-[10px] text-green-600 font-bold uppercase tracking-tighter">Click to change</p>
          </div>
        ) : (
          <>
            <div className="w-10 h-10 rounded-full bg-green-500/10 flex items-center justify-center mb-2 group-hover:scale-110 transition-transform">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-green-600">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                <polyline points="17 8 12 3 7 8"></polyline>
                <line x1="12" y1="3" x2="12" y2="15"></line>
              </svg>
            </div>
            <p className="text-sm font-medium text-neutral-500">Tap to upload</p>
            <p className="text-[10px] text-neutral-400 mt-1 uppercase font-bold tracking-widest">
              {accept.includes('pdf') ? 'Image (JPG, PNG, HEIC…) or PDF' : 'JPG, PNG or WEBP'} · max {MAX_UPLOAD_MB} MB
            </p>
          </>
        )}
      </div>
      
      {error && <p className="text-xs text-red-500 mt-1 ml-1">{error}</p>}
    </div>
  );
};

export default FileUpload;
