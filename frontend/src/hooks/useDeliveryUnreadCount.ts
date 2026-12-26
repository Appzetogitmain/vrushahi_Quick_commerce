import { useEffect, useState } from 'react';
import { getNotifications } from '../services/api/delivery/deliveryService';

/** How many notifications the rider hasn't read yet */
export const useDeliveryUnreadCount = (): number => {
  const [unreadCount, setUnreadCount] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const refreshUnreadCount = async () => {
      try {
        const notifications = await getNotifications();
        if (!cancelled && Array.isArray(notifications)) {
          setUnreadCount(notifications.filter((n: any) => !n.isRead).length);
        }
      } catch (err) {
        console.error('Failed to fetch notifications:', err);
      }
    };

    refreshUnreadCount();
    // Refresh at once on a push message or when one is read, otherwise every 30 seconds
    const events = ['vrushahi_notification_received', 'delivery_notification_read', 'delivery_notification_received'];
    events.forEach((name) => window.addEventListener(name, refreshUnreadCount));
    const interval = setInterval(refreshUnreadCount, 30000);

    return () => {
      cancelled = true;
      events.forEach((name) => window.removeEventListener(name, refreshUnreadCount));
      clearInterval(interval);
    };
  }, []);

  return unreadCount;
};
