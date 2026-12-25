import { CartItem } from './cart';

export type OrderStatus = 'Placed' | 'Accepted' | 'On the way' | 'Delivered' | 'Cancelled' | 'Rejected' | 'Received' | 'Pending' | 'Processed' | 'Shipped' | 'Out for Delivery' | 'Returned';

export interface OrderAddress {
  name: string;
  phone: string;
  flat: string;
  street: string;
  address?: string; // Add address field for backend compat
  city: string;
  state?: string;
  pincode: string;
  landmark?: string;
  latitude?: number;
  longitude?: number;
  id?: string;
  _id?: string;
}

export interface OrderFees {
  platformFee?: number;
  deliveryFee?: number;
}

export interface OrderRefund {
  status: 'Pending' | 'Refunded';
  amount: number;
  reference: string;
  refundedAt: string | null;
  /** Sent back to where the customer paid from, not by hand by the admin */
  toOriginalPayment: boolean;
}

export interface Order {
  id: string;
  items: CartItem[];
  totalItems: number;
  subtotal: number;
  fees: OrderFees;
  totalAmount: number;
  address: OrderAddress;
  status: OrderStatus;
  paymentMethod?: string;
  orderDate?: string;
  deliveredAt?: string;
  updatedAt?: string;
  createdAt: string;
  tipAmount?: number;
  donationAmount?: number;
  gstin?: string;
  couponCode?: string;
  refund?: OrderRefund | null;
  giftPackaging?: boolean;
  isParent?: boolean;
  parentOrder?: string;
  childOrders?: string[];
}


