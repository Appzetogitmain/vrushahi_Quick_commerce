import { useState } from 'react';
import { getImageUrl } from '../services/api/uploadService';

interface ReturnImageProps {
  /** Saved path (/uploads/...) or full address */
  src?: string | null;
  alt: string;
  className?: string;
}

/** Photo on the return screens. Shows a box icon when there is no photo or it can't be loaded. */
export default function ReturnImage({ src, alt, className = '' }: ReturnImageProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  if (!src || failedSrc === src) {
    return (
      <div role="img" aria-label={alt} className={`flex items-center justify-center bg-neutral-100 text-neutral-400 ${className}`}>
        📦
      </div>
    );
  }
  return <img src={getImageUrl(src)} alt={alt} className={className} onError={() => setFailedSrc(src)} />;
}
