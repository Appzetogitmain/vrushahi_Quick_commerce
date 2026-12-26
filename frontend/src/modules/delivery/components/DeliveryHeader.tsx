import { useDeliveryStatus } from '../context/DeliveryStatusContext';
import { useDeliveryUser } from '../context/DeliveryUserContext';
import { useNavigate } from 'react-router-dom';
import { useState, useEffect } from 'react';
import { getNotifications } from '../../../services/api/delivery/deliveryService';
import vrushahiLogo from '@assets/vrumarket-logo/WhatsApp_Image_2026-07-29_at_16.30.56-removebg-preview (1).png';

interface DeliveryHeaderProps {
  userName?: string;
  hideProfile?: boolean;
  hideToggle?: boolean;
}

export default function DeliveryHeader({ userName, hideProfile, hideToggle }: DeliveryHeaderProps) {
  const { isOnline, setIsOnline } = useDeliveryStatus();
  const { userName: contextUserName } = useDeliveryUser();
  const navigate = useNavigate();
  const displayName = userName || contextUserName;

  const [unreadCount, setUnreadCount] = useState(0);

  useEffect(() => {
    // Request push notification permission
    if ("Notification" in window && Notification.permission === "default") {
      Notification.requestPermission();
    }

    let cancelled = false;
    const refreshUnreadCount = async () => {
      try {
        const notifications = await getNotifications();
        if (!cancelled && Array.isArray(notifications)) {
          setUnreadCount(notifications.filter((n: any) => !n.isRead).length);
        }
      } catch (err) {
        console.error("Failed to fetch notifications:", err);
      }
    };

    refreshUnreadCount();
    // Refresh at once on a push message or when one is read, otherwise every 30 seconds
    window.addEventListener("vrushahi_notification_received", refreshUnreadCount);
    window.addEventListener("delivery_notification_read", refreshUnreadCount);
    window.addEventListener("delivery_notification_received", refreshUnreadCount);
    const interval = setInterval(refreshUnreadCount, 30000);

    return () => {
      cancelled = true;
      window.removeEventListener("vrushahi_notification_received", refreshUnreadCount);
      window.removeEventListener("delivery_notification_read", refreshUnreadCount);
      window.removeEventListener("delivery_notification_received", refreshUnreadCount);
      clearInterval(interval);
    };
  }, []);

  return (
    <div className="sticky top-0 z-40 bg-white shadow-sm">
      {/* Offline Banner */}
      {!isOnline && (
        <div className="px-4 py-2 bg-neutral-500 text-white text-xs font-medium text-center">
          Offline
        </div>
      )}
      
      {/* Header Content */}
      <div className="flex items-center justify-between gap-2 px-4 h-14">
        {/* App Title with Logo */}
        <div className="flex items-center gap-2 min-w-0 cursor-pointer" onClick={() => navigate('/delivery')}>
          <img
            src={vrushahiLogo}
            alt="Vrumarket Logo"
            className="w-11 h-9 object-cover shrink-0"
          />
          <h1 className={`min-w-0 leading-none tracking-tight transition-colors ${
            isOnline ? 'text-[#118B50]' : 'text-neutral-500'
          }`}>
            <span className="block text-base min-[360px]:text-lg leading-5 min-[360px]:leading-5 font-extrabold truncate">Vrumarket</span>
            <span className="block text-xs leading-4 font-semibold text-neutral-500">Delivery</span>
          </h1>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {/* Toggle Switch */}
          {!hideToggle && (
            <button
              type="button"
              role="switch"
              aria-checked={isOnline}
              aria-label="Online status"
              onClick={() => setIsOnline(!isOnline)}
              className={`relative w-12 h-6 rounded-full transition-colors ${
                isOnline ? 'bg-green-600' : 'bg-neutral-300'
              }`}
            >
              <div
                className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full transition-transform ${
                  isOnline ? 'translate-x-6' : 'translate-x-0'
                }`}
              />
            </button>
          )}

          <button
            type="button"
            onClick={() => navigate('/delivery/notifications')}
            className="relative w-9 h-9 flex items-center justify-center text-neutral-600 hover:text-green-600 transition-colors"
            aria-label={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : 'Notifications'}
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
              <path d="M13.73 21a2 2 0 0 1-3.46 0" />
            </svg>
            {unreadCount > 0 && (
              <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 flex items-center justify-center rounded-full bg-red-500 text-white text-[10px] font-bold">
                {unreadCount > 99 ? '99+' : unreadCount}
              </span>
            )}
          </button>

          {!hideProfile && (
            <button
              type="button"
              className="flex items-center gap-2 hover:opacity-80 transition-opacity"
              onClick={() => navigate('/delivery/profile')}
              aria-label="Profile"
            >
              <div className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors ${
                isOnline ? 'bg-green-600' : 'bg-neutral-400'
              }`}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                  <circle cx="12" cy="8" r="4" stroke="white" strokeWidth="2" fill="none"/>
                  <path d="M4 20c0-4 3.5-7 8-7s8 3 8 7" stroke="white" strokeWidth="2" strokeLinecap="round" fill="none"/>
                </svg>
              </div>
              <div className="hidden sm:flex flex-col text-left">
                <span className="text-neutral-700 text-sm">Hello</span>
                <span className="text-neutral-900 text-xs font-medium">{displayName}</span>
              </div>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

// Trigger redeploy
