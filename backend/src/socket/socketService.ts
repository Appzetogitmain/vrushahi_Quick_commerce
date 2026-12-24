// @ts-nocheck
import { Server as SocketIOServer } from 'socket.io';
import { Server as HttpServer } from 'http';
import jwt from 'jsonwebtoken';
import { handleOrderAcceptance, handleOrderRejection } from '../services/orderNotificationService';
import { handleReturnPickupAcceptance, handleReturnPickupRejection } from '../services/returnNotificationService';
import { canTrackOrder, getLastRiderLocation, recordRiderLocation } from '../services/riderTrackingService';

// Global Socket.io instance
export let globalIO: SocketIOServer | null = null;

export const initializeSocket = (httpServer: HttpServer) => {
    const io = new SocketIOServer(httpServer, {
        path: '/api/v1/socket.io', // ✅ Route through /api/v1 to bypass Nginx route limitations
        cors: {
            origin: (origin, callback) => {
                // Allow requests with no origin (like mobile apps or server-to-server)
                if (!origin) return callback(null, true);

                // In production, check against allowed origins
                if (process.env.NODE_ENV === 'production' || process.env.STAGING === 'true') {
                    // Get allowed origins from environment variable (comma-separated)
                    const frontendUrl = process.env.FRONTEND_URL || "";
                    const allowedOrigins = frontendUrl
                        .split(",")
                        .map((url) => url.trim())
                        .filter((url) => url.length > 0);

                    // Default production origins if FRONTEND_URL not set or for multi-tenant support
                    const defaultOrigins = [
                        "https://www.vrushahi.com",
                        "https://vrushahi.com",
                        "https://vrushahi-frontend.onrender.com",
                        "https://www.kosil.com",
                        "https://kosil.com",
                        "https://kosil-frontend.onrender.com",
                        "https://kosil.biz",
                        "https://www.kosil.biz",
                        "https://vrumarket.com",
                        "https://www.vrumarket.com",
                    ];

                    const allAllowedOrigins = [
                        ...allowedOrigins,
                        ...defaultOrigins,
                    ].filter((url, index, self) => self.indexOf(url) === index); // Unique

                    // Normalize origins for comparison (remove trailing slash, lowercase)
                    const normalizeUrl = (url: string) => url.replace(/\/$/, '').toLowerCase();
                    const normalizedOrigin = normalizeUrl(origin);

                    // Check if origin matches any allowed origin
                    const isAllowed = allAllowedOrigins.some((allowedOrigin) => {
                        if (!allowedOrigin) return false;
                        const normalizedAllowed = normalizeUrl(allowedOrigin);

                        // Exact match
                        if (normalizedOrigin === normalizedAllowed) return true;

                        // Support for www and non-www variants
                        if (normalizedAllowed.includes("www.")) {
                            const nonWww = normalizedAllowed.replace("www.", "");
                            if (normalizedOrigin === nonWww) return true;
                        } else {
                            const withWww = normalizedAllowed.replace(/^(https?:\/\/)/, "$1www.");
                            if (normalizedOrigin === withWww) return true;
                        }
                        return false;
                    });

                    if (!isAllowed) {
                        console.warn(`⚠️ Socket.io connection rejected from origin: ${origin}.`);
                        // Optional: allow anyway if a special env var is set (for emergency debug)
                        if (process.env.ALLOW_ALL_SOCKET_ORIGINS === 'true') {
                            console.warn('⚠️ ALLOW_ALL_SOCKET_ORIGINS is true. Allowing connection anyway.');
                            return callback(null, true);
                        }
                    } else {
                        console.log(`✅ Socket.io connection allowed from origin: ${origin}`);
                    }

                    return callback(null, isAllowed);
                }

                // In development, allow any localhost port or 127.0.0.1
                if (
                    origin.startsWith('http://localhost:') ||
                    origin.startsWith('http://127.0.0.1:') ||
                    origin.startsWith('https://localhost:') ||
                    origin.startsWith('http://192.168.') // Allow local network for mobile testing
                ) {
                    return callback(null, true);
                }

                return callback(null, false);
            },
            methods: ['GET', 'POST'],
            credentials: true,
        },
        // Production-specific Socket.io configuration
        allowEIO3: true, // Allow Engine.IO v3 clients
        pingTimeout: 60000, // 60 seconds
        pingInterval: 25000, // 25 seconds
        transports: ['websocket', 'polling'], // Allow both transports
        upgradeTimeout: 30000, // 30 seconds for upgrade
    });

    // Authentication middleware
    io.use((socket, next) => {
        const token = socket.handshake.auth.token;

        if (!token) {
            // Allow connection but mark as unauthenticated
            return next();
        }

        try {
            const decoded = jwt.verify(token, process.env.JWT_SECRET as string);
            (socket as any).user = decoded;
            next();
        } catch (error) {
            next(new Error('Authentication error'));
        }
    });

    io.on('connection', (socket) => {
        console.log('✅ Socket connected:', socket.id, 'User:', (socket as any).user?.userId || 'Unauthenticated');

        // Customer, seller or admin follows an order live
        socket.on('track-order', async (orderId: string) => {
            const user = (socket as any).user;

            if (!user) {
                console.warn(`⚠️ Unauthenticated socket tried to track order: ${orderId}`);
                socket.emit('tracking-error', { message: 'Authentication required' });
                return;
            }

            try {
                if (!(await canTrackOrder(orderId, user))) {
                    console.warn(`⚠️ User ${user.userId} tried to track unauthorized order: ${orderId}`);
                    socket.emit('tracking-error', { message: 'Unauthorized or order not found' });
                    return;
                }

                socket.join(`order-${orderId}`);

                // Acknowledge, with the rider's last known position to show right away
                socket.emit('tracking-started', {
                    orderId,
                    message: 'Live tracking started',
                    lastLocation: await getLastRiderLocation(orderId),
                });
            } catch (error) {
                console.error(`❌ Error in track-order for order ${orderId}:`, error);
                socket.emit('tracking-error', { message: 'Internal server error' });
            }
        });

        // Stop following an order
        socket.on('stop-tracking', (orderId: string) => {
            console.log(`🛑 Stopped tracking order: ${orderId}`);
            socket.leave(`order-${orderId}`);
        });

        // Delivery partner joins their active deliveries room
        socket.on('join-delivery-room', (deliveryPartnerId: string) => {
            console.log(`🛵 Delivery partner joined: ${deliveryPartnerId}`);
            socket.join(`delivery-${deliveryPartnerId}`);
        });

        // Seller joins their notification room
        socket.on('join-seller-room', (sellerId: string) => {
            const normalizedSellerId = String(sellerId).trim();
            console.log(`🏪 Seller ${normalizedSellerId} joined notifications room`);
            socket.join(`seller-${normalizedSellerId}`);

            socket.emit('joined-seller-room', {
                success: true,
                message: 'Successfully joined seller notifications room',
                sellerId: normalizedSellerId
            });
        });

        // Delivery boy joins notification room
        socket.on('join-delivery-notifications', (deliveryBoyId: string) => {
            // Normalize deliveryBoyId to string to ensure consistent room naming
            const normalizedDeliveryBoyId = String(deliveryBoyId).trim();
            console.log(`🔔 Delivery boy ${normalizedDeliveryBoyId} joined notifications room`);

            // Only join personal room (not general room) to prevent duplicate notifications
            socket.join(`delivery-${normalizedDeliveryBoyId}`);

            console.log(`✅ Delivery boy ${normalizedDeliveryBoyId} joined room: delivery-${normalizedDeliveryBoyId}`);

            // Send confirmation that they joined successfully
            socket.emit('joined-notifications-room', {
                success: true,
                message: 'Successfully joined delivery notifications room',
                deliveryBoyId: normalizedDeliveryBoyId,
                room: `delivery-${normalizedDeliveryBoyId}`
            });
        });

        // Customer joins notification room
        socket.on('join-customer-notifications', (customerId: string) => {
            if (customerId) {
                const normalizedCustomerId = String(customerId).trim();
                socket.join(`customer-notifications-${normalizedCustomerId}`);
                console.log(`🔔 Customer ${normalizedCustomerId} joined notifications room`);
                socket.emit('joined-customer-notifications', {
                    success: true,
                    message: 'Successfully joined customer notifications room',
                    customerId: normalizedCustomerId,
                    room: `customer-notifications-${normalizedCustomerId}`
                });
            }
        });

        // Admin joins notification room
        socket.on('join-admin-notifications', (adminId?: string) => {
            socket.join('admin-notifications-all');
            if (adminId) {
                const normalizedAdminId = String(adminId).trim();
                socket.join(`admin-notifications-${normalizedAdminId}`);
                console.log(`🔔 Admin ${normalizedAdminId} joined notifications room`);
            } else {
                console.log(`🔔 Admin (Unknown) joined general notifications room`);
            }
        });

        // Debugging: Ping/Pong for connection testing
        socket.on('ping-test', () => {
            console.log(`🏓 Ping from ${socket.id}`);
            socket.emit('pong-test', { timestamp: new Date() });
        });

        // Debugging: Broadcast a message to ALL connected clients
        socket.on('broadcast-debug', (data: any) => {
            console.log(`📢 Debug Broadcast from ${socket.id}:`, data);
            io.emit('debug-message', {
                from: socket.id,
                user: (socket as any).user?.userId || 'Unauthenticated',
                data,
                timestamp: new Date()
            });
        });

        // Handle order acceptance
        socket.on('accept-order', async (data: { orderId: string; deliveryBoyId: string }) => {
            try {
                console.log(`✅ Delivery boy ${data.deliveryBoyId} accepting order ${data.orderId}`);
                const result = await handleOrderAcceptance(io, data.orderId, String(data.deliveryBoyId).trim());
                socket.emit('accept-order-response', result);
            } catch (error) {
                console.error('❌ Error in accept-order handler:', error);
                socket.emit('accept-order-response', { success: false, message: 'Internal server error' });
            }
        });

        // Handle order rejection
        socket.on('reject-order', async (data: { orderId: string; deliveryBoyId: string }) => {
            try {
                console.log(`❌ Delivery boy ${data.deliveryBoyId} rejecting order ${data.orderId}`);
                const result = await handleOrderRejection(io, data.orderId, String(data.deliveryBoyId).trim());
                socket.emit('reject-order-response', result);
            } catch (error) {
                console.error('❌ Error in reject-order handler:', error);
                socket.emit('reject-order-response', { success: false, message: 'Internal server error', allRejected: false });
            }
        });

        // Handle return pickup acceptance
        socket.on('accept-return-pickup', async (data: { returnId: string; deliveryBoyId: string }) => {
            try {
                console.log(`✅ Delivery boy ${data.deliveryBoyId} accepting return pickup ${data.returnId}`);
                const result = await handleReturnPickupAcceptance(io, data.returnId, String(data.deliveryBoyId).trim());
                socket.emit('accept-return-pickup-response', result);
            } catch (error) {
                console.error('❌ Error in accept-return-pickup handler:', error);
                socket.emit('accept-return-pickup-response', { success: false, message: 'Internal server error' });
            }
        });

        // Handle return pickup rejection
        socket.on('reject-return-pickup', async (data: { returnId: string; deliveryBoyId: string }) => {
            try {
                console.log(`❌ Delivery boy ${data.deliveryBoyId} rejecting return pickup ${data.returnId}`);
                const result = await handleReturnPickupRejection(io, data.returnId, String(data.deliveryBoyId).trim());
                socket.emit('reject-return-pickup-response', result);
            } catch (error) {
                console.error('❌ Error in reject-return-pickup handler:', error);
                socket.emit('reject-return-pickup-response', { success: false, message: 'Internal server error', allRejected: false });
            }
        });

        // Rider's live position while the order page is open
        socket.on('update-location', async (data: { orderId: string; latitude: number; longitude: number }) => {
            const { orderId, latitude, longitude } = data || ({} as any);
            const user = (socket as any).user;
            if (!user?.userId || !orderId) return;

            try {
                await recordRiderLocation(io, orderId, user.userId, Number(latitude), Number(longitude));
            } catch (err) {
                console.error('Error in socket location update:', err);
            }
        });

        // Handle disconnection
        socket.on('disconnect', (reason) => {
            console.log('❌ Socket disconnected:', socket.id, 'Reason:', reason);
        });

        // Error handling
        socket.on('error', (error) => {
            console.error('Socket error:', error);
        });

        // Handle connection errors
        socket.on('connect_error', (error) => {
            console.error('Socket connection error:', error.message);
        });
    });

    globalIO = io;
    console.log('🔌 Socket.io initialized');
    return io;
};
