import RouteErrorBoundary from "../../../components/RouteErrorBoundary";
import { ReactNode, useEffect, useLayoutEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import DeliveryBottomNav from './DeliveryBottomNav';
import { DeliveryStatusProvider, useDeliveryStatus } from '../context/DeliveryStatusContext';
import { DeliveryUserProvider, useDeliveryUser } from '../context/DeliveryUserContext';
import { getDeliveryProfile } from '../../../services/api/delivery/deliveryService';
import { useDeliveryOrderNotifications } from '../../../hooks/useDeliveryOrderNotifications';
import { useDeliveryUnreadCount } from '../../../hooks/useDeliveryUnreadCount';
import OrderNotificationCard from './OrderNotificationCard';
import { AnimatePresence } from 'framer-motion';
import { useToast } from '../../../context/ToastContext';

interface DeliveryLayoutContentProps {
  children: ReactNode;
}

function DeliveryLayoutContent({ children }: DeliveryLayoutContentProps) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const mainRef = useRef<HTMLElement>(null);
  const { isOnline } = useDeliveryStatus();
  const { setUserName } = useDeliveryUser();
  const { showToast } = useToast();
  const unreadCount = useDeliveryUnreadCount();
  const {
    currentNotification,
    acceptOrder,
    rejectOrder,
    expireNotification,
    refreshAvailableOrders,
  } = useDeliveryOrderNotifications();

  // The scroll area is shared by all pages, so start each one at the top
  useLayoutEffect(() => {
    if (mainRef.current) mainRef.current.scrollTop = 0;
  }, [pathname]);

  // Going online: show any orders still waiting for a rider right away
  useEffect(() => {
    if (isOnline) refreshAvailableOrders();
  }, [isOnline, refreshAvailableOrders]);

  useEffect(() => {
    const fetchProfile = async () => {
      try {
        const profile = await getDeliveryProfile();
        if (profile?.name) {
          setUserName(profile.name);
        }
      } catch (error) {
        console.error('Failed to fetch profile in layout:', error);
      }
    };

    fetchProfile();
  }, [setUserName]);

  useEffect(() => {
    const handleNotification = (event: Event) => {
      const notification = (event as CustomEvent).detail;
      if (!notification?.title) return;
      showToast(
        `${notification.title}: ${notification.message}`,
        notification.type === 'Success' ? 'success' : notification.type === 'Error' ? 'error' : 'info',
        6000
      );
    };
    window.addEventListener('delivery_notification_received', handleNotification);
    return () => window.removeEventListener('delivery_notification_received', handleNotification);
  }, [showToast]);

  return (
    <>
      <div className={`app-screen flex flex-col bg-neutral-100 transition-all duration-300 ${!isOnline ? 'grayscale' : ''}`}>
        {/* Pages leave their own room at the bottom for the nav */}
        <main ref={mainRef} className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden scrollbar-hide">
          <RouteErrorBoundary>{children}</RouteErrorBoundary>
        </main>
        <DeliveryBottomNav unreadCount={unreadCount} />
      </div>

      {/* Order Notification Card */}
      <AnimatePresence>
        {currentNotification && (
          <OrderNotificationCard
            key={currentNotification.orderId}
            notification={currentNotification}
            onAccept={(orderId) => acceptOrder(orderId, navigate)}
            onReject={rejectOrder}
            onExpire={expireNotification}
          />
        )}
      </AnimatePresence>
    </>
  );
}

interface DeliveryLayoutProps {
  children: ReactNode;
}

export default function DeliveryLayout({ children }: DeliveryLayoutProps) {
  return (
    <DeliveryStatusProvider>
      <DeliveryUserProvider>
        <DeliveryLayoutContent>{children}</DeliveryLayoutContent>
      </DeliveryUserProvider>
    </DeliveryStatusProvider>
  );
}




