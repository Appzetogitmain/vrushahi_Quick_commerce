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
      <div className="relative px-4 py-3">
        {/* App Title with Logo */}
        <div className="flex items-center justify-center gap-2 mb-3 cursor-pointer" onClick={() => navigate('/delivery')}>
          <img
            src={vrushahiLogo}
            alt="Vrumarket Logo"
            className="h-9 w-auto object-contain"
          />
          <h1 className={`text-xl font-extrabold transition-colors tracking-tight ${
            isOnline ? 'text-[#118B50]' : 'text-neutral-500'
          }`}>
            Vrumarket Delivery
          </h1>
        </div>
        <button
          type="button"
          onClick={() => navigate('/delivery/notifications')}
          className="absolute right-3 top-3 p-1.5 text-neutral-600 hover:text-green-600 transition-colors"
          aria-label={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : 'Notifications'}
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
            <path d="M13.73 21a2 2 0 0 1-3.46 0" />
          </svg>
          {unreadCount > 0 && (
            <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 flex items-center justify-center rounded-full bg-red-500 text-white text-[10px] font-bold">
              {unreadCount}
            </span>
          )}
        </button>
        
        {/* User Info Bar */}
        <div className={`flex items-center ${
          hideProfile && hideToggle ? 'justify-center' : 
          hideProfile ? 'justify-end' : 
          hideToggle ? 'justify-start' : 
          'justify-between'
        }`}>
          {!hideProfile && (
            <div className="flex items-center gap-4">
              <div 
                className="flex items-center gap-3 cursor-pointer hover:opacity-80 transition-opacity"
                onClick={() => navigate('/delivery/profile')}
              >
                {/* Profile Icon */}
                <div className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors ${
                  isOnline ? 'bg-green-600' : 'bg-neutral-400'
                }`}>
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                    <circle cx="12" cy="8" r="4" stroke="white" strokeWidth="2" fill="none"/>
                    <path d="M4 20c0-4 3.5-7 8-7s8 3 8 7" stroke="white" strokeWidth="2" strokeLinecap="round" fill="none"/>
                  </svg>
                </div>
                <div className="flex flex-col hidden sm:flex">
                  <span className="text-neutral-700 text-sm">Hello</span>
                  <span className="text-neutral-900 text-xs font-medium">{displayName}</span>
                </div>
              </div>


            </div>
          )}
          
          {/* Toggle Switch */}
          {!hideToggle && (
            <button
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
        </div>
      </div>
    </div>
  );
}

// Trigger redeploy
