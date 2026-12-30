import { useEffect, useState, useCallback } from 'react';
import { io, Socket } from 'socket.io-client';
import { useAuth } from '../../../context/AuthContext';
import { getSocketBaseURL } from '../../../services/api/config';

export interface SellerNotification {
    type: 'NEW_ORDER' | 'STATUS_UPDATE' | 'ORDER_CANCELLED' | 'RIDER_ARRIVED' | 'PARCEL_PICKED_UP';
    title?: string;
    message?: string;
    orderId: string;
    orderNumber: string;
    status: string;
    paymentStatus: string;
    customer: {
        name: string;
        email: string;
        phone: string;
        address: {
            address: string;
            city: string;
            state?: string;
            pincode: string;
            landmark?: string;
        };
    };
    items: Array<{
        productName: string;
        quantity: number;
        price: number;
        total: number;
        variation?: string;
    }>;
    totalAmount: number;
    timestamp: Date;
    /** NEW_ORDER only: when the accept/reject window closes */
    expiresAt?: string;
}

export const useSellerSocket = (onNotificationReceived?: (notification: SellerNotification) => void) => {
    const { user, token, isAuthenticated } = useAuth();
    const [socket, setSocket] = useState<Socket | null>(null);
    const [isConnected, setIsConnected] = useState(false);

    useEffect(() => {
        // Support legacy sessions where userType might be missing by only rejecting if userType exists and is NOT 'Seller'
        if (!isAuthenticated || !token || !user || !user.id || (user.userType && user.userType !== 'Seller')) {
            if (socket) {
                socket.disconnect();
                setSocket(null);
            }
            return;
        }

        const socketUrl = getSocketBaseURL();
        const newSocket = io(socketUrl, {
            auth: { token },
            path: '/api/v1/socket.io', // ✅ Route through /api/v1 to bypass Nginx route limitations
            // polling-first is required for Nginx reverse proxy on VPS
            // WebSocket upgrade happens automatically after polling is established
            transports: ['polling', 'websocket'],
            reconnection: true,
            reconnectionAttempts: 10,
            reconnectionDelay: 2000,
            reconnectionDelayMax: 10000,
            timeout: 20000,
        });

        newSocket.on('connect', () => {
            console.log('✅ Seller connected to socket server');
            setIsConnected(true);

            // Join seller room
            newSocket.emit('join-seller-room', user.id);
        });

        // Re-join seller room on reconnect (handles PM2 restarts / network drops)
        newSocket.io.on('reconnect', () => {
            console.log('🔄 Seller socket reconnected, re-joining seller room...');
            newSocket.emit('join-seller-room', user.id);
        });

        newSocket.on('joined-seller-room', (data) => {
            console.log('📦 Joined seller notification room:', data.sellerId);
        });

        newSocket.on('seller-notification', (notification: SellerNotification) => {
            console.log('🔔 New seller notification received:', notification);
            if (onNotificationReceived) {
                onNotificationReceived(notification);
            }
        });

        // Accepted or rejected, maybe on another device of this seller
        newSocket.on('seller-order-answered', (data: { orderId: string }) => {
            window.dispatchEvent(new CustomEvent('seller-order-answered', { detail: data }));
        });

        // Account notifications, e.g. approved or rejected by the admin
        newSocket.on('new-seller-notification', (notification) => {
            window.dispatchEvent(new CustomEvent('seller_notification_received', { detail: notification }));
        });

        // Listen for account deletion event
        newSocket.on('seller-account-deleted', (data) => {
            console.error('❌ Seller account deleted by admin:', data);
            window.dispatchEvent(new CustomEvent('seller-deleted', { detail: data }));
        });

        // Listen for account blocked event
        newSocket.on('seller-account-blocked', (data) => {
            console.error('🚫 Seller account blocked by admin:', data);
            window.dispatchEvent(new CustomEvent('seller-blocked', { detail: data }));
        });

        // Listen for account unblocked event
        newSocket.on('seller-account-unblocked', (data) => {
            console.log('✅ Seller account unblocked by admin:', data);
            window.dispatchEvent(new CustomEvent('seller-unblocked', { detail: data }));
        });

        newSocket.on('disconnect', () => {
            console.log('❌ Seller disconnected from socket server');
            setIsConnected(false);
        });

        newSocket.on('connect_error', (error) => {
            console.error('❌ Seller socket connection error:', error.message);
            setIsConnected(false);
        });

        setSocket(newSocket);

        return () => {
            newSocket.disconnect();
        };
    }, [isAuthenticated, token, user?.id, user?.userType]);

    return { socket, isConnected };
};
