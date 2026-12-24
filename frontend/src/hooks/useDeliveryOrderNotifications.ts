import { useState, useEffect, useCallback, useRef } from 'react';
import { io, Socket } from 'socket.io-client';
import { useAuth } from '../context/AuthContext';
import { OrderNotificationData, acceptReturnPickupSocket, rejectReturnPickupSocket } from '../services/api/delivery/deliveryOrderNotificationService';
import { acceptOrder, rejectOrder, getAvailableOrders } from '../services/api/delivery/deliveryOrderNotificationService';
import { getSocketBaseURL } from '../services/api/config';

interface NotificationState {
    currentNotification: OrderNotificationData | null;
    notificationQueue: OrderNotificationData[];
    isConnected: boolean;
    error: string | null;
}

const MAX_RECONNECT_ATTEMPTS = 5;
const INITIAL_RECONNECT_DELAY = 2000;
// How often to re-check the server for orders still open for accept/reject
const AVAILABLE_ORDERS_POLL_MS = 30000;

const isExpired = (n: OrderNotificationData) =>
    !!n.expiresAt && new Date(n.expiresAt).getTime() <= Date.now();

export const useDeliveryOrderNotifications = () => {
    const { isAuthenticated, user } = useAuth();
    const [state, setState] = useState<NotificationState>({
        currentNotification: null,
        notificationQueue: [],
        isConnected: false,
        error: null,
    });

    // Reference to current state to avoid stale closure in callbacks
    const stateRef = useRef(state);
    useEffect(() => {
        stateRef.current = state;
    }, [state]);

    const socketRef = useRef<Socket | null>(null);
    const reconnectTimeoutRef = useRef<NodeJS.Timeout | null>(null);
    const reconnectAttemptsRef = useRef(0);
    // Orders this rider already answered (or that timed out) on this device,
    // so a sync can't bring the popup back before the server catches up.
    const dismissedRef = useRef<Set<string>>(new Set());

    const isDeliveryUser = isAuthenticated && !!user?.id && (!user?.userType || user.userType === 'Delivery');

    /**
     * Load orders still open for this rider from the server, so a rider who
     * opens the app after an order was sent still gets the Accept/Reject popup.
     */
    const syncAvailableOrders = useCallback(async () => {
        if (!isDeliveryUser) return;
        try {
            const list = await getAvailableOrders();
            const fresh = list.filter(o => !dismissedRef.current.has(o.orderId) && !isExpired(o));
            const freshIds = new Set(fresh.map(o => o.orderId));

            setState(prev => {
                const shown = [prev.currentNotification, ...prev.notificationQueue].filter(
                    Boolean,
                ) as OrderNotificationData[];
                // Keep return pickups as they are; keep orders the server still offers
                const kept = shown.filter(n => n.type === 'RETURN' || freshIds.has(n.orderId));
                const keptIds = new Set(kept.map(n => n.orderId));
                const merged = [...kept, ...fresh.filter(o => !keptIds.has(o.orderId))];
                return {
                    ...prev,
                    currentNotification: merged[0] || null,
                    notificationQueue: merged.slice(1),
                };
            });
        } catch (error) {
            console.warn('Could not load available orders:', error);
        }
    }, [isDeliveryUser]);

    const syncRef = useRef(syncAvailableOrders);
    useEffect(() => {
        syncRef.current = syncAvailableOrders;
    }, [syncAvailableOrders]);

    const connectSocket = useCallback(() => {
        if (!isAuthenticated || (user?.userType && user.userType !== 'Delivery') || !user?.id) {
            return;
        }

        // Clear any existing reconnect timeout
        if (reconnectTimeoutRef.current) {
            clearTimeout(reconnectTimeoutRef.current);
            reconnectTimeoutRef.current = null;
        }

        const token = localStorage.getItem('authToken');

        // Check if we already have an active socket connection (prevent duplicates)
        if (socketRef.current && socketRef.current.connected) {
            console.log('🔌 Reusing existing delivery notification socket connection');
            setState(prev => ({
                ...prev,
                isConnected: true,
                error: null,
            }));
            return socketRef.current;
        }

        // Disconnect any stale socket before creating new one
        if (socketRef.current) {
            console.log('🔌 Disconnecting stale socket before creating new connection');
            socketRef.current.disconnect();
        }

        const socket = io(getSocketBaseURL(), {
            auth: {
                token,
            },
            path: '/api/v1/socket.io', // ✅ Route through /api/v1 to bypass Nginx route limitations
            // polling-first for Nginx reverse proxy on Hostinger VPS
            // WebSocket upgrade happens automatically after polling is established
            transports: ['polling', 'websocket'],
            reconnection: true,
            reconnectionAttempts: MAX_RECONNECT_ATTEMPTS,
            reconnectionDelay: INITIAL_RECONNECT_DELAY,
            reconnectionDelayMax: 10000,
            timeout: 20000,
        });

        socketRef.current = socket;

        socket.on('connect', () => {
            console.log('🔌 Delivery notification socket connected');
            reconnectAttemptsRef.current = 0;
            setState(prev => ({
                ...prev,
                isConnected: true,
                error: null,
            }));

            // Join delivery notification room
            socket.emit('join-delivery-notifications', user.id);

            // Pick up any orders sent while the app was closed / disconnected
            syncRef.current();
        });

        socket.on('joined-notifications-room', (data: any) => {
            console.log('✅ Successfully joined notifications room:', data);
        });

        socket.on('connect_error', (error) => {
            console.error('❌ Socket connection error:', error.message);
            setState(prev => ({
                ...prev,
                isConnected: false,
                error: `Connection failed: ${error.message}`,
            }));
            attemptReconnect();
        });

        socket.on('disconnect', (reason) => {
            console.warn('⚠️ Socket disconnected:', reason);
            setState(prev => ({
                ...prev,
                isConnected: false,
            }));

            // Attempt reconnection if not intentional
            if (reason !== 'io server disconnect' && reason !== 'io client disconnect') {
                attemptReconnect();
            }
        });

        socket.on('new-order', (orderData: OrderNotificationData) => {
            console.log('📦 New order notification received:', orderData);
            if (dismissedRef.current.has(orderData.orderId)) return;

            setState(prev => {
                // Already showing (e.g. loaded by a sync)
                if (
                    prev.currentNotification?.orderId === orderData.orderId ||
                    prev.notificationQueue.some(n => n.orderId === orderData.orderId)
                ) {
                    return prev;
                }
                // If there's already a current notification, queue this one
                if (prev.currentNotification) {
                    return {
                        ...prev,
                        notificationQueue: [...prev.notificationQueue, { ...orderData, type: 'ORDER' }],
                    };
                }
                // Otherwise, show it immediately
                return {
                    ...prev,
                    currentNotification: { ...orderData, type: 'ORDER' },
                };
            });
        });

        socket.on('new-return-pickup', (returnData: any) => {
            console.log('📦 New return pickup notification received:', returnData);
            const formatted: any = {
                orderId: returnData.returnId, // Map returnId to orderId for queue compatibility
                orderNumber: returnData.orderNumber,
                customerName: returnData.customerName,
                customerPhone: returnData.customerPhone,
                deliveryAddress: returnData.deliveryAddress,
                total: returnData.expectedEarning || 20,
                subtotal: returnData.expectedEarning || 20,
                shipping: 0,
                expectedEarning: returnData.expectedEarning || 20,
                createdAt: returnData.createdAt || new Date().toISOString(),
                type: 'RETURN',
                // Extra return fields
                returnId: returnData.returnId,
                productName: returnData.productName,
                variation: returnData.variation,
                quantity: returnData.quantity,
                reason: returnData.reason,
                description: returnData.description,
                images: returnData.images || []
            };

            setState(prev => {
                if (prev.currentNotification) {
                    return {
                        ...prev,
                        notificationQueue: [...prev.notificationQueue, formatted],
                    };
                }
                return {
                    ...prev,
                    currentNotification: formatted,
                };
            });
        });

        socket.on('order-accepted', (data: { orderId: string; acceptedBy: string }) => {
            console.log('✅ Order accepted by another delivery boy:', data);

            setState(prev => {
                // If this is the current notification, clear it
                if (prev.currentNotification?.orderId === data.orderId) {
                    // Show next notification from queue if available
                    const nextNotification = prev.notificationQueue[0] || null;
                    return {
                        ...prev,
                        currentNotification: nextNotification,
                        notificationQueue: prev.notificationQueue.slice(1),
                    };
                }
                // Remove from queue if it's there
                return {
                    ...prev,
                    notificationQueue: prev.notificationQueue.filter(
                        notif => notif.orderId !== data.orderId
                    ),
                };
            });
        });

        socket.on('return-pickup-accepted', (data: { returnId: string; acceptedBy: string }) => {
            console.log('✅ Return pickup accepted by another delivery boy:', data);

            setState(prev => {
                if (prev.currentNotification?.orderId === data.returnId) {
                    const nextNotification = prev.notificationQueue[0] || null;
                    return {
                        ...prev,
                        currentNotification: nextNotification,
                        notificationQueue: prev.notificationQueue.slice(1),
                    };
                }
                return {
                    ...prev,
                    notificationQueue: prev.notificationQueue.filter(
                        notif => notif.orderId !== data.returnId
                    ),
                };
            });
        });

        socket.on('order-rejected-by-all', (data: { orderId: string }) => {
            console.log('❌ All delivery boys rejected order:', data);

            setState(prev => {
                // If this is the current notification, clear it
                if (prev.currentNotification?.orderId === data.orderId) {
                    // Show next notification from queue if available
                    const nextNotification = prev.notificationQueue[0] || null;
                    return {
                        ...prev,
                        currentNotification: nextNotification,
                        notificationQueue: prev.notificationQueue.slice(1),
                    };
                }
                // Remove from queue if it's there
                return {
                    ...prev,
                    notificationQueue: prev.notificationQueue.filter(
                        notif => notif.orderId !== data.orderId
                    ),
                };
            });
        });

        // Account notifications, e.g. approved or rejected by the admin
        socket.on('new-delivery-notification', (notification: any) => {
            window.dispatchEvent(new CustomEvent('delivery_notification_received', { detail: notification }));
        });

        socket.on('error', (error: any) => {
            console.error('Socket error:', error);
            setState(prev => ({
                ...prev,
                error: 'Notification service error',
            }));
        });

        return socket;
    }, [isAuthenticated, user]);

    const attemptReconnect = useCallback(() => {
        reconnectAttemptsRef.current += 1;

        if (reconnectAttemptsRef.current > MAX_RECONNECT_ATTEMPTS) {
            console.log('❌ Max reconnection attempts reached');
            setState(prev => ({
                ...prev,
                error: 'Unable to connect. Please refresh the page.',
            }));
            return;
        }

        const delay = INITIAL_RECONNECT_DELAY * Math.pow(2, reconnectAttemptsRef.current - 1);
        console.log(`🔄 Reconnecting in ${delay}ms (attempt ${reconnectAttemptsRef.current})`);

        reconnectTimeoutRef.current = setTimeout(() => {
            disconnectSocket();
            connectSocket();
        }, delay);
    }, [connectSocket]);

    const disconnectSocket = useCallback(() => {
        if (reconnectTimeoutRef.current) {
            clearTimeout(reconnectTimeoutRef.current);
            reconnectTimeoutRef.current = null;
        }

        if (socketRef.current) {
            socketRef.current.disconnect();
            socketRef.current = null;
        }
    }, []);

    const handleAccept = useCallback(async (orderId: string, navigate?: (path: string) => void, isReturn?: boolean) => {
        if (!socketRef.current || !user?.id) {
            return { success: false, message: 'Not connected or user not found' };
        }

        try {
            const actualIsReturn = isReturn || (stateRef.current.currentNotification as any)?.type === 'RETURN';
            let result;
            if (actualIsReturn) {
                result = await acceptReturnPickupSocket(socketRef.current, orderId, user.id);
            } else {
                result = await acceptOrder(socketRef.current, orderId, user.id);
            }

            if (result.success) {
                dismissedRef.current.add(orderId);
                // Clear current notification and show next from queue
                setState(prev => {
                    const nextNotification = prev.notificationQueue[0] || null;
                    return {
                        ...prev,
                        currentNotification: nextNotification,
                        notificationQueue: prev.notificationQueue.slice(1),
                    };
                });

                // Navigate to order detail page
                if (navigate) {
                    if (actualIsReturn) {
                        navigate(`/delivery/orders/return-pickup/${orderId}`);
                    } else {
                        navigate(`/delivery/orders/${orderId}`);
                    }
                }
            } else if (result.message === 'Order notification not found' || result.message?.includes('not found')) {
                // If notification is not found on server (stale), clear it from UI too
                console.warn('⚠️ clearing stale notification:', orderId);
                setState(prev => {
                    const nextNotification = prev.notificationQueue[0] || null;
                    return {
                        ...prev,
                        currentNotification: nextNotification,
                        notificationQueue: prev.notificationQueue.slice(1),
                    };
                });
            }

            return result;
        } catch (error: any) {
            return { success: false, message: error.message || 'Failed to accept' };
        }
    }, [user]);

    const handleReject = useCallback(async (orderId: string, isReturn?: boolean) => {
        if (!socketRef.current || !user?.id) {
            return { success: false, message: 'Not connected or user not found', allRejected: false };
        }

        const actualIsReturn = isReturn || (stateRef.current.currentNotification as any)?.type === 'RETURN';
        dismissedRef.current.add(orderId);

        // Immediately clear the notification from UI
        setState(prev => {
            const nextNotification = prev.notificationQueue[0] || null;
            return {
                ...prev,
                currentNotification: nextNotification,
                notificationQueue: prev.notificationQueue.slice(1),
            };
        });

        try {
            let result;
            if (actualIsReturn) {
                result = await rejectReturnPickupSocket(socketRef.current, orderId, user.id);
            } else {
                result = await rejectOrder(socketRef.current, orderId, user.id);
            }
            return result;
        } catch (error: any) {
            console.error('Failed to reject in background:', error);
            return { success: false, message: error.message || 'Failed to reject', allRejected: false };
        }
    }, [user]);

    const clearCurrentNotification = useCallback(() => {
        setState(prev => {
            const nextNotification = prev.notificationQueue[0] || null;
            return {
                ...prev,
                currentNotification: nextNotification,
                notificationQueue: prev.notificationQueue.slice(1),
            };
        });
    }, []);

    // Drop a popup whose time is over, and show the next one
    const expireNotification = useCallback((orderId: string) => {
        dismissedRef.current.add(orderId);
        setState(prev => {
            const all = [prev.currentNotification, ...prev.notificationQueue].filter(
                n => n && n.orderId !== orderId,
            ) as OrderNotificationData[];
            return { ...prev, currentNotification: all[0] || null, notificationQueue: all.slice(1) };
        });
    }, []);

    // Re-check on a timer and whenever the app comes back to the foreground
    useEffect(() => {
        if (!isDeliveryUser) return;
        syncAvailableOrders();
        const interval = setInterval(syncAvailableOrders, AVAILABLE_ORDERS_POLL_MS);
        const onVisible = () => {
            if (document.visibilityState === 'visible') syncAvailableOrders();
        };
        document.addEventListener('visibilitychange', onVisible);
        window.addEventListener('focus', onVisible);
        return () => {
            clearInterval(interval);
            document.removeEventListener('visibilitychange', onVisible);
            window.removeEventListener('focus', onVisible);
        };
    }, [isDeliveryUser, syncAvailableOrders]);

    useEffect(() => {
        if (!isAuthenticated || (user?.userType && user.userType !== 'Delivery') || !user?.id) {
            disconnectSocket();
            return;
        }

        const socket = connectSocket();

        return () => {
            if (reconnectTimeoutRef.current) {
                clearTimeout(reconnectTimeoutRef.current);
            }
            disconnectSocket();
        };
    }, [isAuthenticated, user, connectSocket, disconnectSocket]);

    return {
        currentNotification: state.currentNotification,
        notificationQueue: state.notificationQueue,
        isConnected: state.isConnected,
        error: state.error,
        acceptOrder: handleAccept,
        rejectOrder: handleReject,
        clearNotification: clearCurrentNotification,
        expireNotification,
        refreshAvailableOrders: syncAvailableOrders,
        socket: socketRef.current,
    };
};

