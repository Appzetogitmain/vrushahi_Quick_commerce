import { useEffect, useRef, useState } from 'react';

interface OfferCountdownProps {
  /** When the offer stops being available */
  expiresAt?: string | Date;
  /** Called once when the time runs out */
  onExpire?: () => void;
  className?: string;
}

const formatLeft = (ms: number) => {
  const total = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
};

/**
 * "Respond within 12:34" badge for an Accept/Reject popup.
 */
export default function OfferCountdown({ expiresAt, onExpire, className = '' }: OfferCountdownProps) {
  const expiry = expiresAt ? new Date(expiresAt).getTime() : NaN;
  const [now, setNow] = useState(Date.now());
  const firedRef = useRef(false);

  useEffect(() => {
    if (Number.isNaN(expiry)) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [expiry]);

  const left = expiry - now;

  useEffect(() => {
    if (!Number.isNaN(expiry) && left <= 0 && !firedRef.current) {
      firedRef.current = true;
      onExpire?.();
    }
  }, [left, expiry, onExpire]);

  if (Number.isNaN(expiry)) return null;

  const urgent = left < 2 * 60 * 1000;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-bold ${
        urgent ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-800'
      } ${className}`}>
      ⏱ {left > 0 ? `Respond within ${formatLeft(left)}` : 'Time over'}
    </span>
  );
}
