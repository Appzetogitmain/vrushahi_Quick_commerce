import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { getOrdersNeedingRider, OrderNeedingRider } from '../../../services/api/admin/adminOrderService';

const CHECK_EVERY_MS = 15000;
const SILENCED_KEY = 'adminNoRiderSilenced';

const readSilenced = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(SILENCED_KEY) || '[]');
  } catch {
    return [];
  }
};

interface NoRiderAlertProps {
  /** Changes when a notification arrives, to check right away */
  refreshKey?: string;
}

/**
 * Rings while an accepted order has no rider, until the admin opens it or stops
 * the sound, or the order gets a rider or is cancelled.
 */
export default function NoRiderAlert({ refreshKey }: NoRiderAlertProps) {
  const navigate = useNavigate();
  const [orders, setOrders] = useState<OrderNeedingRider[]>([]);
  const [silenced, setSilenced] = useState<string[]>(readSilenced);
  const [soundBlocked, setSoundBlocked] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const check = useCallback(async () => {
    try {
      const response = await getOrdersNeedingRider();
      if (response.success) setOrders(response.data || []);
    } catch (error) {
      console.error('Failed to check for orders without a rider:', error);
    }
  }, []);

  useEffect(() => {
    check();
  }, [check, refreshKey]);

  useEffect(() => {
    const timer = setInterval(check, CHECK_EVERY_MS);
    // Silenced in another tab
    const onStorage = () => setSilenced(readSilenced());
    window.addEventListener('storage', onStorage);
    return () => {
      clearInterval(timer);
      window.removeEventListener('storage', onStorage);
    };
  }, [check]);

  const ringing = orders.filter((order) => !silenced.includes(order._id));
  const isRinging = ringing.length > 0;

  useEffect(() => {
    if (!isRinging) return;
    const audio = audioRef.current || new Audio('/assets/sound/seller_alert.mp3');
    audioRef.current = audio;
    audio.loop = true;

    let active = true;
    const play = () => {
      audio
        .play()
        .then(() => {
          if (active) setSoundBlocked(false);
          else audio.pause();
        })
        .catch((error) => {
          if (active && error?.name === 'NotAllowedError') setSoundBlocked(true);
        });
    };
    // Browsers block sound until the page is clicked once: start it on that click
    const retry = () => {
      if (audio.paused) play();
    };
    play();
    document.addEventListener('click', retry);
    document.addEventListener('keydown', retry);

    return () => {
      active = false;
      document.removeEventListener('click', retry);
      document.removeEventListener('keydown', retry);
      audio.pause();
      audio.currentTime = 0;
    };
  }, [isRinging]);

  const silence = (ids: string[]) => {
    const next = [...new Set([...readSilenced(), ...ids])].slice(-100);
    localStorage.setItem(SILENCED_KEY, JSON.stringify(next));
    setSilenced(next);
  };

  if (!isRinging) return null;

  return createPortal(
    <div
      role="alert"
      className="fixed top-4 right-4 left-4 sm:left-auto sm:w-96 z-[60] bg-white rounded-lg shadow-2xl border-2 border-red-500 overflow-hidden"
    >
      <div className="bg-red-600 text-white px-4 py-3">
        <h2 className="font-semibold">
          {ringing.length === 1 ? 'No rider accepted an order' : `No rider accepted ${ringing.length} orders`}
        </h2>
        {soundBlocked && <p className="text-xs mt-1">Click anywhere on the page to turn on the sound</p>}
      </div>
      <ul className="max-h-72 overflow-y-auto divide-y divide-neutral-200">
        {ringing.map((order) => (
          <li key={order._id} className="px-4 py-3 flex items-center gap-3">
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold text-neutral-900 break-words">Order #{order.orderNumber}</p>
              <p className="text-xs text-neutral-600">{order.noRiderReason}</p>
            </div>
            <button
              onClick={() => {
                silence([order._id]);
                navigate(`/admin/orders/${order._id}`);
              }}
              className="px-3 py-2 text-sm font-medium text-white bg-teal-600 hover:bg-teal-700 rounded-lg whitespace-nowrap"
            >
              Assign or cancel
            </button>
          </li>
        ))}
      </ul>
      <div className="px-4 py-3 border-t border-neutral-200 text-right">
        <button
          onClick={() => silence(ringing.map((order) => order._id))}
          className="px-3 py-1.5 text-sm font-medium text-neutral-700 border border-neutral-300 hover:bg-neutral-50 rounded-lg"
        >
          Stop sound
        </button>
      </div>
    </div>,
    document.body,
  );
}
