import type { RiderJourney } from "../../../components/RiderJourneyPanel";
import api from "../config";


import { ApiResponse } from "./types";

export interface OrderItem {
  _id: string;
  order: string;
  product: string | { productName: string; mainImage?: string };
  seller: string | { sellerName: string; storeName: string };
  productName: string;
  productImage?: string;
  sku?: string;
  unitPrice: number;
  quantity: number;
  total: number;
  variation?: string;
  status: "Pending" | "Shipped" | "Delivered" | "Cancelled" | "Returned";
}

export interface DeliveryAddress {
  address: string;
  city: string;
  state?: string;
  pincode: string;
  landmark?: string;
  latitude?: number;
  longitude?: number;
}

export interface PickupLocation {
  seller: string;
  storeName?: string;
  address?: string;
  city?: string;
  latitude: number;
  longitude: number;
}

export interface Order {
  _id: string;
  orderNumber: string;
  orderDate: string;
  customer: string | { name: string; email: string; phone: string };
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  deliveryAddress: DeliveryAddress;
  items: string[] | OrderItem[];
  /** Categories of the products in the order; sent by the order lists */
  categoryNames?: string[];
  subtotal: number;
  tax: number;
  shipping: number;
  platformFee?: number;
  discount: number;
  couponCode?: string;
  total: number;
  paymentMethod: string;
  paymentStatus: "Pending" | "Paid" | "Failed" | "Refunded";
  /** How a COD order was paid at the door */
  paidVia?: "CASH" | "ONLINE_QR";
  paymentId?: string;
  status:
  | "Received"
  | "Accepted"
  | "Pending"
  | "Processed"
  | "Shipped"
  | "Out for Delivery"
  | "Delivered"
  | "Cancelled"
  | "Rejected"
  | "Returned";
  deliveryBoy?: string | { _id: string; name: string; mobile: string; email?: string };
  deliveryBoyStatus?:
  | "Assigned"
  | "Picked Up"
  | "In Transit"
  | "Delivered"
  | "Failed";
  assignedAt?: string;
  trackingNumber?: string;
  estimatedDeliveryDate?: string;
  deliveredAt?: string;
  adminNotes?: string;
  customerNotes?: string;
  cancellationReason?: string;
  cancelledAt?: string;
  cancelledBy?: string | { firstName: string; lastName: string };
  createdAt?: string;
  updatedAt?: string;
  commissions?: any[];
  adminRefundStatus?: "Not Applicable" | "Pending" | "Refunded";
  adminRefundReference?: string;
  /** What was refunded so far */
  adminRefundAmount?: number;
  /** Razorpay refunds of this store order, also failed ones */
  gatewayRefunds?: GatewayRefund[];
  /** The customer's whole order, when it had several stores */
  parentOrder?: string | { _id: string; orderNumber: string };
  adminRefundedAt?: string;
  adminRefundNotes?: string;
  // Store to customer; rider pay is based on it
  deliveryDistanceKm?: number;
  deliveryDistanceSource?: "road" | "straight_line";
  // Seller locations saved when the order was placed
  pickupLocations?: PickupLocation[];
  // Set when no rider took the order and admins were alerted
  noRiderAlertAt?: string;
  noRiderReason?: string;
  riderJourney?: RiderJourney | null;
}

export interface GatewayRefund {
  refundId: string;
  paymentId?: string;
  amount: number;
  status: "pending" | "processed" | "failed";
  createdAt?: string;
  updatedAt?: string;
}

export interface GetOrdersParams {
  page?: number;
  limit?: number;
  status?: string;
  paymentStatus?: string;
  seller?: string;
  category?: string;
  dateFrom?: string;
  dateTo?: string;
  search?: string;
  sortBy?: string;
  sortOrder?: "asc" | "desc";
  adminRefundStatus?: string;
}

export interface UpdateOrderStatusData {
  status: 'Delivered' | 'Cancelled';
  cancellationReason?: string;
  /** Why the order is marked delivered without the OTP (required for Delivered) */
  deliveryReason?: string;
  /** Unpaid cash order: the rider has the money */
  cashCollected?: boolean;
}

/** A rider close enough to the order's store to be assigned by the admin */
export interface AssignableRider {
  _id: string;
  name: string;
  mobile: string;
  city?: string;
  isOnline: boolean;
  distanceKm: number;
}

export interface AssignableRiders {
  riders: AssignableRider[];
  radiusKm: number;
  hasStoreLocation: boolean;
}

export interface AssignDeliveryBoyData {
  deliveryBoyId: string;
}

export interface ReturnRequest {
  _id: string;
  order: string | Order;
  orderItem: string | OrderItem;
  customer: string | { name: string; email: string; phone: string };
  reason: string;
  description?: string;
  status: "Pending" | "Approved" | "Rejected" | "Processing" | "Completed";
  quantity: number;
  images?: string[];
  processedBy?: string;
  processedAt?: string;
  rejectionReason?: string;
  pickupScheduled?: string;
  pickupCompleted?: string;
  refundAmount?: number;
  refundId?: string;
}

export interface ProcessReturnRequestData {
  status: "Approved" | "Rejected" | "Processing" | "Completed";
  rejectionReason?: string;
  refundAmount?: number;
}

export interface ExportOrdersParams {
  status?: string;
  dateFrom?: string;
  dateTo?: string;
}

/**
 * Get all orders
 */
export const getAllOrders = async (
  params?: GetOrdersParams
): Promise<ApiResponse<Order[]>> => {
  const response = await api.get<ApiResponse<Order[]>>("/admin/orders", {
    params,
  });
  return response.data;
};

/**
 * Get orders by status
 */
export const getOrdersByStatus = async (
  status: string,
  params?: Omit<GetOrdersParams, "status">
): Promise<ApiResponse<Order[]>> => getAllOrders({ ...params, status });

/**
 * Get order by ID
 */
export const getOrderById = async (id: string): Promise<ApiResponse<Order>> => {
  const response = await api.get<ApiResponse<Order>>(`/admin/orders/${id}`);
  return response.data;
};

/**
 * Update order status
 */
export const updateOrderStatus = async (
  id: string,
  data: UpdateOrderStatusData
): Promise<ApiResponse<Order>> => {
  const response = await api.patch<ApiResponse<Order>>(
    `/admin/orders/${id}/status`,
    data
  );
  return response.data;
};

export interface OrderNeedingRider {
  _id: string;
  orderNumber: string;
  noRiderReason?: string;
  noRiderAlertAt: string;
}

/**
 * Accepted orders that no rider took
 */
export const getOrdersNeedingRider = async (): Promise<ApiResponse<OrderNeedingRider[]>> => {
  const response = await api.get<ApiResponse<OrderNeedingRider[]>>('/admin/orders/needs-rider');
  return response.data;
};

/**
 * Riders near the order's store that the admin can assign
 */
export const getAssignableRiders = async (
  id: string
): Promise<ApiResponse<AssignableRiders>> => {
  const response = await api.get<ApiResponse<AssignableRiders>>(
    `/admin/orders/${id}/assignable-riders`
  );
  return response.data;
};

/**
 * Riders near the store that the admin can assign to a return pickup
 */
export const getAssignableReturnRiders = async (
  returnId: string
): Promise<ApiResponse<AssignableRiders>> => {
  const response = await api.get<ApiResponse<AssignableRiders>>(
    `/admin/return-requests/${returnId}/assignable-riders`
  );
  return response.data;
};

/**
 * Assign delivery boy to order
 */
export const assignDeliveryBoy = async (
  id: string,
  data: AssignDeliveryBoyData
): Promise<ApiResponse<Order>> => {
  const response = await api.patch<ApiResponse<Order>>(
    `/admin/orders/${id}/assign-delivery`,
    data
  );
  return response.data;
};

/**
 * Process return request
 */
export const processReturnRequest = async (
  id: string,
  data: ProcessReturnRequestData
): Promise<ApiResponse<ReturnRequest>> => {
  const response = await api.patch<ApiResponse<ReturnRequest>>(
    `/admin/returns/${id}/process`,
    data
  );
  return response.data;
};

/**
 * Export orders to CSV
 */
export const exportOrders = async (
  params?: ExportOrdersParams
): Promise<Blob> => {
  const response = await api.get("/admin/orders/export/csv", {
    params,
    responseType: "blob",
  });
  return response.data;
};

/**
 * Process manual refund for an order
 */
export const processAdminRefund = async (
  id: string,
  data: { refundReference: string; refundNotes?: string }
): Promise<ApiResponse<Order>> => {
  const response = await api.post<ApiResponse<Order>>(
    `/admin/orders/${id}/process-refund`,
    data
  );
  return response.data;
};
