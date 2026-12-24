import api from './config';

/**
 * Create Razorpay order for payment
 */
export const createRazorpayOrder = async (orderId: string) => {
    try {
        const response = await api.post('/payment/create-order', { orderId });
        return response.data;
    } catch (error: any) {
        console.error('Error creating Razorpay order:', error);
        throw error;
    }
};

/**
 * Verify payment after Razorpay checkout
 */
export const verifyPayment = async (paymentData: {
    orderId: string;
    razorpayOrderId: string;
    razorpayPaymentId: string;
    razorpaySignature: string;
}) => {
    try {
        const response = await api.post('/payment/verify', paymentData);
        return response.data;
    } catch (error: any) {
        console.error('Error verifying payment:', error);
        throw error;
    }
};

/**
 * Where Razorpay sends the customer after a payment made in redirect mode.
 * The backend verifies the payment, then returns them to /checkout on this site.
 */
export const getPaymentCallbackUrl = (orderId: string) => {
    const base = new URL(api.defaults.baseURL || '', window.location.origin).href.replace(/\/$/, '');
    return `${base}/payment/callback?${new URLSearchParams({ orderId, origin: window.location.origin })}`;
};

/**
 * Get payment history (if needed)
 */
export const getPaymentHistory = async () => {
    try {
        const response = await api.get('/customer/payments');
        return response.data;
    } catch (error: any) {
        console.error('Error getting payment history:', error);
        throw error;
    }
};
