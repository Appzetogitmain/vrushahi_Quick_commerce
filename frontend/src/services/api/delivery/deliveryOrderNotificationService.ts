import { Socket } from 'socket.io-client';
import api from '../config';

export interface OrderNotificationData {
    orderId: string;
    orderNumber: string;
    customerName: string;
    customerPhone: string;
    deliveryAddress: {
        address: string;
        city: string;
        state?: string;
        pincode: string;
        landmark?: string;
    };
    total: number;
    subtotal: number;
    shipping: number;
    expectedEarning?: number;
    createdAt: string;
    expiresAt?: string;
    type?: 'ORDER' | 'RETURN';
    /** When this device received it live */
    receivedAt?: number;
}

/**
 * Orders this rider can still accept or reject (within the offer window).
 * Used to show the popup when the app is opened after the order was sent.
 */
export const getAvailableOrders = async (): Promise<OrderNotificationData[]> => {
    const response = await api.get('/delivery/orders/available');
    return (response.data?.data || []).map((o: OrderNotificationData) => ({ ...o, type: 'ORDER' as const }));
};

export interface ReturnNotificationData {
    returnId: string;
    orderNumber: string;
    customerName: string;
    customerPhone: string;
    deliveryAddress: {
        address: string;
        city: string;
        state?: string;
        pincode: string;
    };
    productName: string;
    variation: string;
    quantity: number;
    reason: string;
    description: string;
    images: string[];
    expectedEarning: number;
    createdAt: string;
    expiresAt?: string;
    type?: 'RETURN';
}

/** A return pickup in the shape the popup queue uses */
export const toReturnNotification = (data: ReturnNotificationData): OrderNotificationData => {
    const earning = data.expectedEarning || 20;
    return {
        ...data,
        orderId: data.returnId,
        total: earning,
        subtotal: earning,
        shipping: 0,
        expectedEarning: earning,
        createdAt: data.createdAt || new Date().toISOString(),
        images: data.images || [],
        type: 'RETURN',
    } as OrderNotificationData;
};

/** Return pickups this rider can still accept or reject */
export const getAvailableReturns = async (): Promise<OrderNotificationData[]> => {
    const response = await api.get('/delivery/orders/available-returns');
    return (response.data?.data || []).map(toReturnNotification);
};

export interface AcceptOrderResponse {
    success: boolean;
    message: string;
}

export interface RejectOrderResponse {
    success: boolean;
    message: string;
    allRejected: boolean;
}

/**
 * Accept an order via WebSocket
 */
export const acceptOrder = (
    socket: Socket,
    orderId: string,
    deliveryBoyId: string
): Promise<AcceptOrderResponse> => {
    return new Promise((resolve) => {
        const timeout = setTimeout(() => {
            resolve({
                success: false,
                message: 'Request timeout',
            });
        }, 10000); // 10 second timeout

        socket.emit('accept-order', { orderId, deliveryBoyId });

        socket.once('accept-order-response', (response: AcceptOrderResponse) => {
            clearTimeout(timeout);
            resolve(response);
        });
    });
};

/**
 * Reject an order via WebSocket
 */
export const rejectOrder = (
    socket: Socket,
    orderId: string,
    deliveryBoyId: string
): Promise<RejectOrderResponse> => {
    return new Promise((resolve) => {
        const timeout = setTimeout(() => {
            resolve({
                success: false,
                message: 'Request timeout',
                allRejected: false,
            });
        }, 10000); // 10 second timeout

        socket.emit('reject-order', { orderId, deliveryBoyId });

        socket.once('reject-order-response', (response: RejectOrderResponse) => {
            clearTimeout(timeout);
            resolve(response);
        });
    });
};

/**
 * Accept a return pickup via WebSocket
 */
export const acceptReturnPickupSocket = (
    socket: Socket,
    returnId: string,
    deliveryBoyId: string
): Promise<AcceptOrderResponse> => {
    return new Promise((resolve) => {
        const timeout = setTimeout(() => {
            resolve({
                success: false,
                message: 'Request timeout',
            });
        }, 10000);

        socket.emit('accept-return-pickup', { returnId, deliveryBoyId });

        socket.once('accept-return-pickup-response', (response: AcceptOrderResponse) => {
            clearTimeout(timeout);
            resolve(response);
        });
    });
};

/**
 * Reject a return pickup via WebSocket
 */
export const rejectReturnPickupSocket = (
    socket: Socket,
    returnId: string,
    deliveryBoyId: string
): Promise<RejectOrderResponse> => {
    return new Promise((resolve) => {
        const timeout = setTimeout(() => {
            resolve({
                success: false,
                message: 'Request timeout',
                allRejected: false,
            });
        }, 10000);

        socket.emit('reject-return-pickup', { returnId, deliveryBoyId });

        socket.once('reject-return-pickup-response', (response: RejectOrderResponse) => {
            clearTimeout(timeout);
            resolve(response);
        });
    });
};

