import { useParams, useNavigate } from 'react-router-dom';
import { useState, useEffect } from 'react';
import { getOrderById, updateOrderStatus, processAdminRefund, Order } from '../../../services/api/admin/adminOrderService';
import { GATEWAY_REFUND_LABELS, getMainOrderNumber, getRefundAmount, getStoreNames, isRefundInProgress } from '../utils/refund';
import { getHoldText } from '../../../utils/earningHold';
import RiderJourneyPanel from '../../../components/RiderJourneyPanel';
import OrderStatusTracker from '../../../components/OrderStatusTracker';
import AssignDeliveryBoyModal from '../components/AssignDeliveryBoyModal';

export default function AdminOrderDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [order, setOrder] = useState<Order | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>('');
  const [updating, setUpdating] = useState(false);
  const [refundReference, setRefundReference] = useState('');
  const [refundNotes, setRefundNotes] = useState('');
  const [processingRefund, setProcessingRefund] = useState(false);
  const [showAssignModal, setShowAssignModal] = useState(false);
  const [showCancelModal, setShowCancelModal] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [showDeliveredModal, setShowDeliveredModal] = useState(false);
  const [deliveryReason, setDeliveryReason] = useState('');
  const [cashCollected, setCashCollected] = useState(false);

  // Fetch order detail from API
  useEffect(() => {
    const fetchOrderDetail = async () => {
      if (!id) return;

      setLoading(true);
      setError('');
      try {
        const response = await getOrderById(id);
        if (response.success && response.data) {
          setOrder(response.data);
        } else {
          setError(response.message || 'Failed to fetch order details');
        }
      } catch (err: any) {
        setError(err.response?.data?.message || err.message || 'Failed to fetch order details');
      } finally {
        setLoading(false);
      }
    };

    fetchOrderDetail();
  }, [id]);

  // The delivery OTP could not be used: complete the order by hand
  const handleMarkDelivered = async () => {
    if (!order || !deliveryReason.trim()) return;
    setUpdating(true);
    try {
      const response = await updateOrderStatus(order._id, {
        status: 'Delivered',
        deliveryReason: deliveryReason.trim(),
        cashCollected,
      });
      if (response.success) {
        setShowDeliveredModal(false);
      } else {
        alert(response.message || 'Failed to mark order delivered');
      }
    } catch (err: any) {
      alert(err.response?.data?.message || 'Failed to mark order delivered');
    } finally {
      await reloadOrder();
      setUpdating(false);
    }
  };

  const reloadOrder = async () => {
    if (!id) return;
    try {
      const response = await getOrderById(id);
      if (response.success && response.data) setOrder(response.data);
    } catch (err) {
      console.error('Failed to refresh order:', err);
    }
  };

  // The seller accepted, but no rider has the order yet
  const needsRider = order?.status === 'Accepted' && !order.deliveryBoy;

  const handleCancelOrder = async () => {
    if (!order) return;
    setUpdating(true);
    try {
      const response = await updateOrderStatus(order._id, {
        status: 'Cancelled',
        cancellationReason: cancelReason.trim() || (needsRider ? 'No rider available' : 'Cancelled by admin'),
      });
      if (response.success) {
        setShowCancelModal(false);
        await reloadOrder();
      } else {
        alert(response.message || 'Failed to cancel order');
      }
    } catch (err: any) {
      alert(err.response?.data?.message || 'Failed to cancel order');
    } finally {
      setUpdating(false);
    }
  };

  // Handle process manual refund
  const handleProcessRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!order || !refundReference.trim()) return;

    setProcessingRefund(true);
    try {
      const response = await processAdminRefund(order._id, {
        refundReference: refundReference.trim(),
        refundNotes: refundNotes.trim(),
      });
      if (response.success && response.data) {
        const updated = await getOrderById(order._id);
        if (updated.success) setOrder(updated.data);
        alert('Refund processed successfully');
      } else {
        alert(response.message || 'Failed to process refund');
      }
    } catch (err: any) {
      alert(err.response?.data?.message || 'Error processing refund');
    } finally {
      setProcessingRefund(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-center">
          <div className="text-neutral-500">Loading order details...</div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-center">
          <h2 className="text-xl font-bold text-neutral-900 mb-4">Error</h2>
          <p className="text-red-600 mb-4">{error}</p>
          <button
            onClick={() => navigate('/admin/orders/all')}
            className="bg-teal-600 hover:bg-teal-700 text-white px-6 py-2 rounded-lg transition-colors"
          >
            Back to Orders
          </button>
        </div>
      </div>
    );
  }

  if (!order) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-center">
          <h2 className="text-xl font-bold text-neutral-900 mb-4">Order Not Found</h2>
          <button
            onClick={() => navigate('/admin/orders/all')}
            className="bg-teal-600 hover:bg-teal-700 text-white px-6 py-2 rounded-lg transition-colors"
          >
            Back to Orders
          </button>
        </div>
      </div>
    );
  }

  const formatDate = (dateString?: string) => {
    if (!dateString) return 'N/A';
    const date = new Date(dateString);
    return date.toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const customer = typeof order.customer === 'object' ? order.customer : null;
  const deliveryBoy = typeof order.deliveryBoy === 'object' ? order.deliveryBoy : null;
  const items = Array.isArray(order.items) ? order.items : [];

  // Rider pay is stored with the commissions, but it is not a commission
  const sellerCommissions = (order.commissions || []).filter((c: any) => c.type !== 'DELIVERY_BOY');
  const riderPay = (order.commissions || []).find((c: any) => c.type === 'DELIVERY_BOY');

  const isOpen = !['Delivered', 'Cancelled', 'Rejected', 'Returned'].includes(order.status);
  // Without a rider, only older orders the seller had sent out themselves
  const canMarkDelivered = isOpen && (!!order.deliveryBoy || ['Shipped', 'Out for Delivery'].includes(order.status));
  const cashDue = !!order.deliveryBoy && order.paymentMethod?.toUpperCase() === 'COD' && order.paymentStatus !== 'Paid';

  return (
    <div className="p-4 sm:p-6 lg:p-8">
      <div className="mb-6">
        <button
          onClick={() => navigate('/admin/orders/all')}
          className="text-teal-600 hover:text-teal-700 mb-4 flex items-center gap-2"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M19 12H5M12 19l-7-7 7-7" />
          </svg>
          Back to Orders
        </button>
        <h1 className="text-2xl font-bold text-neutral-900">Order Details</h1>
        <p className="text-neutral-600 mt-1">Order #{order.orderNumber}</p>
      </div>

      {needsRider && (
        <div className="mb-6 bg-amber-50 border border-amber-300 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center gap-4">
          <div className="flex-1">
            <h2 className="font-semibold text-amber-900">
              {order.noRiderAlertAt ? 'This order needs a rider' : 'Waiting for a rider to accept'}
            </h2>
            <p className="text-sm text-amber-800 mt-1">
              {order.noRiderReason || 'Nearby riders have been offered this order.'} You can assign a rider or cancel the order.
            </p>
          </div>
          <div className="flex gap-3">
            <button
              onClick={() => setShowAssignModal(true)}
              disabled={updating}
              className="px-4 py-2 text-sm font-medium text-white bg-teal-600 hover:bg-teal-700 rounded-lg whitespace-nowrap disabled:opacity-50"
            >
              Assign rider
            </button>
            <button
              onClick={() => setShowCancelModal(true)}
              disabled={updating}
              className="px-4 py-2 text-sm font-medium text-red-600 bg-white border border-red-300 hover:bg-red-50 rounded-lg whitespace-nowrap disabled:opacity-50"
            >
              Cancel order
            </button>
          </div>
        </div>
      )}

      <RiderJourneyPanel orderId={order._id} journey={order.riderJourney} onChange={reloadOrder} />

      <AssignDeliveryBoyModal
        isOpen={showAssignModal}
        onClose={() => setShowAssignModal(false)}
        orderId={order._id}
        orderNumber={order.orderNumber}
        currentDeliveryBoy={order.deliveryBoy}
        onAssignSuccess={reloadOrder}
      />

      {showCancelModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-white rounded-lg shadow-xl w-full max-w-md p-6">
            <h2 className="text-lg font-semibold text-neutral-900">Cancel order #{order.orderNumber}?</h2>
            <p className="text-sm text-neutral-600 mt-1">
              The customer and seller will be notified and the stock restored.
              {order.paymentMethod === 'Online' && order.paymentStatus === 'Paid' && ' The online payment will be refunded.'}
            </p>
            <label className="block text-sm font-medium text-neutral-700 mt-4 mb-2">Reason (optional)</label>
            <input
              type="text"
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder={needsRider ? 'No rider available' : 'Cancelled by admin'}
              maxLength={200}
              className="w-full px-3 py-2 border border-neutral-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
            <div className="flex justify-end gap-3 mt-6">
              <button
                onClick={() => setShowCancelModal(false)}
                disabled={updating}
                className="px-4 py-2 text-sm font-medium text-neutral-700 border border-neutral-300 rounded-lg hover:bg-neutral-50"
              >
                Keep order
              </button>
              <button
                onClick={handleCancelOrder}
                disabled={updating}
                className="px-4 py-2 text-sm font-medium text-white bg-red-600 hover:bg-red-700 rounded-lg disabled:opacity-50"
              >
                {updating ? 'Cancelling...' : 'Cancel order'}
              </button>
            </div>
          </div>
        </div>
      )}

      {showDeliveredModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-white rounded-lg shadow-xl w-full max-w-md p-6">
            <h2 className="text-lg font-semibold text-neutral-900">Mark order #{order.orderNumber} delivered?</h2>
            <p className="text-sm text-neutral-600 mt-1">
              Use this only when the customer has the order but the OTP could not be entered. Earnings are settled and this cannot be undone.
            </p>
            <label htmlFor="delivery-reason" className="block text-sm font-medium text-neutral-700 mt-4 mb-2">Reason</label>
            <input
              id="delivery-reason"
              type="text"
              value={deliveryReason}
              onChange={(e) => setDeliveryReason(e.target.value)}
              placeholder="e.g. Rider's phone switched off"
              maxLength={200}
              className="w-full px-3 py-2 border border-neutral-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
            {cashDue && (
              <label className="flex items-start gap-2 mt-4 text-sm text-neutral-700">
                <input
                  type="checkbox"
                  checked={cashCollected}
                  onChange={(e) => setCashCollected(e.target.checked)}
                  className="mt-0.5"
                />
                The rider collected the cash (₹{order.total?.toFixed(2)}). It is added to what the rider owes.
              </label>
            )}
            <div className="flex justify-end gap-3 mt-6">
              <button
                onClick={() => setShowDeliveredModal(false)}
                disabled={updating}
                className="px-4 py-2 text-sm font-medium text-neutral-700 border border-neutral-300 rounded-lg hover:bg-neutral-50"
              >
                Go back
              </button>
              <button
                onClick={handleMarkDelivered}
                disabled={updating || !deliveryReason.trim() || (cashDue && !cashCollected)}
                className="px-4 py-2 text-sm font-medium text-white bg-teal-600 hover:bg-teal-700 rounded-lg disabled:opacity-50"
              >
                {updating ? 'Saving...' : 'Mark delivered'}
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Main Content */}
        <div className="lg:col-span-2 space-y-6">
          {/* Order Status */}
          <div className="bg-white rounded-lg shadow p-6">
            <h2 className="text-lg font-semibold mb-4">Order Status</h2>
            <div className="mb-4">
              <OrderStatusTracker status={order.status} />
              {isOpen && (
                <div className="flex flex-wrap gap-3 mt-5">
                  {canMarkDelivered && (
                    <button
                      onClick={() => setShowDeliveredModal(true)}
                      disabled={updating}
                      className="px-4 py-2 text-sm font-medium text-teal-700 border border-teal-300 hover:bg-teal-50 rounded-lg disabled:opacity-50"
                    >
                      Mark as delivered
                    </button>
                  )}
                  {!needsRider && (
                    <button
                      onClick={() => setShowCancelModal(true)}
                      disabled={updating}
                      className="px-4 py-2 text-sm font-medium text-red-600 border border-red-300 hover:bg-red-50 rounded-lg disabled:opacity-50"
                    >
                      Cancel order
                    </button>
                  )}
                </div>
              )}
              {order.adminNotes && (
                <p className="mt-4 text-sm text-neutral-600 whitespace-pre-line">{order.adminNotes}</p>
              )}
            </div>
            <div className="grid grid-cols-2 gap-4 text-sm">
              <div>
                <span className="text-neutral-600">Order Date:</span>
                <span className="ml-2 font-medium">{formatDate(order.orderDate)}</span>
              </div>
              <div>
                <span className="text-neutral-600">Payment Status:</span>
                <span className="ml-2 font-medium capitalize">{order.paymentStatus}</span>
              </div>
            </div>
          </div>

          {/* Order Items */}
          <div className="bg-white rounded-lg shadow p-6">
            <h2 className="text-lg font-semibold mb-4">Order Items</h2>
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="border-b">
                    <th className="text-left py-2 px-2">Product</th>
                    <th className="text-right py-2 px-2">Price</th>
                    <th className="text-right py-2 px-2">Qty</th>
                    <th className="text-right py-2 px-2">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item: any, index: number) => {
                    const product = typeof item.product === 'object' ? item.product : null;
                    const seller = typeof item.seller === 'object' ? item.seller : null;
                    return (
                      <tr key={item._id || index} className="border-b">
                        <td className="py-3 px-2">
                          <div>
                            <div className="font-medium">{item.productName || product?.productName || 'N/A'}</div>
                            {item.variation && (
                              <div className="text-xs text-neutral-500 font-semibold uppercase tracking-wider">
                                {(() => {
                                  if (product && product.variations && Array.isArray(product.variations)) {
                                    const varStr = String(item.variation).toLowerCase();
                                    const matched = product.variations.find((v: any) =>
                                      (v._id && String(v._id).toLowerCase() === varStr) ||
                                      (v.title && String(v.title).toLowerCase() === varStr) ||
                                      (v.value && String(v.value).toLowerCase() === varStr) ||
                                      (v.name && String(v.name).toLowerCase() === varStr) ||
                                      (v.pack && String(v.pack).toLowerCase() === varStr)
                                    );
                                    if (matched) {
                                      const vName = matched.name === 'Variation' ? '' : matched.name;
                                      return matched.title || matched.value || matched.pack || vName;
                                    }
                                  }
                                  if (typeof item.variation === 'string' && /^[0-9a-fA-F]{24}$/.test(item.variation)) {
                                    return product?.pack || '1 Unit';
                                  }
                                  return item.variation;
                                })()}
                              </div>
                            )}
                            {seller && (
                              <div className="text-sm text-neutral-500">
                                Seller: {seller.storeName || seller.sellerName}
                              </div>
                            )}
                          </div>
                        </td>
                        <td className="text-right py-3 px-2">₹{item.unitPrice?.toFixed(2) || '0.00'}</td>
                        <td className="text-right py-3 px-2">{item.quantity || 0}</td>
                        <td className="text-right py-3 px-2 font-medium">
                          ₹{item.total?.toFixed(2) || '0.00'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Delivery Address */}
          <div className="bg-white rounded-lg shadow p-6">
            <h2 className="text-lg font-semibold mb-4">Delivery Address</h2>
            <div className="text-neutral-700">
              <p className="font-medium">{order.customerName}</p>
              <p>{order.deliveryAddress.address}</p>
              <p>
                {order.deliveryAddress.city}, {order.deliveryAddress.state || ''} -{' '}
                {order.deliveryAddress.pincode}
              </p>
              {order.deliveryAddress.landmark && (
                <p className="text-sm text-neutral-500">Landmark: {order.deliveryAddress.landmark}</p>
              )}
            </div>
          </div>
        </div>

        {/* Sidebar */}
        <div className="space-y-6">
          {/* Customer Info */}
          <div className="bg-white rounded-lg shadow p-6">
            <h2 className="text-lg font-semibold mb-4">Customer Information</h2>
            <div className="space-y-2 text-sm">
              <div>
                <span className="text-neutral-600">Name:</span>
                <span className="ml-2 font-medium">{order.customerName}</span>
              </div>
              <div>
                <span className="text-neutral-600">Email:</span>
                <span className="ml-2 font-medium">{order.customerEmail}</span>
              </div>
              <div>
                <span className="text-neutral-600">Phone:</span>
                <span className="ml-2 font-medium">{order.customerPhone}</span>
              </div>
            </div>
          </div>

          {/* Order Summary */}
          <div className="bg-white rounded-lg shadow p-6">
            <h2 className="text-lg font-semibold mb-4">Order Summary</h2>
            <div className="space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-neutral-600">Subtotal:</span>
                <span className="font-medium">₹{order.subtotal?.toFixed(2) || '0.00'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-neutral-600">Tax (included in subtotal):</span>
                <span className="font-medium">₹{order.tax?.toFixed(2) || '0.00'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-neutral-600">Shipping:</span>
                <span className="font-medium">₹{order.shipping?.toFixed(2) || '0.00'}</span>
              </div>
              {order.discount > 0 && (
                <div className="flex justify-between text-red-600">
                  <span>Discount:</span>
                  <span className="font-medium">-₹{order.discount.toFixed(2)}</span>
                </div>
              )}
              {order.platformFee !== undefined && order.platformFee > 0 && (
                <div className="flex justify-between">
                  <span className="text-neutral-600">Platform Fee:</span>
                  <span className="font-medium">₹{order.platformFee.toFixed(2)}</span>
                </div>
              )}
              <div className="border-t pt-2 mt-2 flex justify-between font-semibold">
                <span>Total:</span>
                <span>₹{order.total?.toFixed(2) || '0.00'}</span>
              </div>
            </div>
          </div>

          {/* Seller commission */}
          {sellerCommissions.length > 0 && (
            <div className="bg-white rounded-lg shadow p-6 border-l-4 border-teal-500">
              <h2 className="text-lg font-semibold mb-4 flex items-center gap-2">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M6 3h12M6 8h12M6 13l8.5 8M6 13h3M9 13c6.667 0 6.667-10 0-10" />
                </svg>
                Seller Commission
              </h2>
              <div className="space-y-4">
                {sellerCommissions.map((comm: any, idx: number) => (
                  <div key={comm._id || idx} className="text-sm border-b pb-3">
                    <div className="flex justify-between font-medium mb-1">
                      <span>{comm.seller?.storeName || 'Seller'}</span>
                      <span className="text-teal-600">₹{comm.commissionAmount?.toFixed(2)}</span>
                    </div>
                    <p className="text-xs text-neutral-500">
                      {/* Older commissions have no taxableAmount: they were charged on the full price */}
                      {comm.commissionRate}% of ₹{(comm.taxableAmount ?? comm.orderAmount)?.toFixed(2)}
                      {comm.taxableAmount != null && comm.taxableAmount !== comm.orderAmount && ' (price without GST)'}
                      {comm.commissionSourceLabel && ` (${comm.commissionSourceLabel})`}
                    </p>
                    <p className="mt-1 text-xs text-neutral-500">
                      Seller gets ₹{((comm.orderAmount || 0) - (comm.commissionAmount || 0)).toFixed(2)}
                      {!comm.hold && ` · ${comm.releaseStatus}`}
                    </p>
                    {comm.hold && (
                      <p className="mt-2 rounded bg-amber-50 px-2 py-1.5 text-xs text-amber-800">{getHoldText(comm.hold)}</p>
                    )}
                  </div>
                ))}
                <div className="flex justify-between font-bold text-neutral-900">
                  <span>Total Commission</span>
                  <span>₹{sellerCommissions.reduce((acc: number, c: any) => acc + (c.commissionAmount || 0), 0).toFixed(2)}</span>
                </div>
              </div>
            </div>
          )}

          {/* Rider pay */}
          {riderPay && (
            <div className="bg-white rounded-lg shadow p-6">
              <h2 className="text-lg font-semibold mb-4">Rider Pay</h2>
              <div className="space-y-2 text-sm">
                {(riderPay.deliveryBasePay > 0 || riderPay.deliveryKmCommission > 0) && (
                  <>
                    <div className="flex justify-between">
                      <span className="text-neutral-600">Base pay:</span>
                      <span className="font-medium">₹{(riderPay.deliveryBasePay || 0).toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-neutral-600">
                        Distance pay{order.deliveryDistanceKm ? ` (${order.deliveryDistanceKm.toFixed(2)} km)` : ''}:
                      </span>
                      <span className="font-medium">₹{(riderPay.deliveryKmCommission || 0).toFixed(2)}</span>
                    </div>
                  </>
                )}
                <div className="border-t pt-2 flex justify-between font-semibold">
                  <span>Total:</span>
                  <span>₹{riderPay.commissionAmount?.toFixed(2)}</span>
                </div>
              </div>
            </div>
          )}

          {/* Delivery Information */}
          {deliveryBoy && (
            <div className="bg-white rounded-lg shadow p-6">
              <h2 className="text-lg font-semibold mb-4">Delivery Information</h2>
              <div className="space-y-2 text-sm">
                <div>
                  <span className="text-neutral-600">Delivery Boy:</span>
                  <span className="ml-2 font-medium">{deliveryBoy.name}</span>
                </div>
                {deliveryBoy.mobile && (
                  <div>
                    <span className="text-neutral-600">Mobile:</span>
                    <span className="ml-2 font-medium">{deliveryBoy.mobile}</span>
                  </div>
                )}
                {order.deliveryBoyStatus && (
                  <div>
                    <span className="text-neutral-600">Status:</span>
                    <span className="ml-2 font-medium capitalize">{order.deliveryBoyStatus}</span>
                  </div>
                )}
                {/* Only before pickup: after that the rider has the items */}
                {order.status === 'Processed' && order.deliveryBoyStatus === 'Assigned' && (
                  <button
                    onClick={() => setShowAssignModal(true)}
                    className="mt-2 px-3 py-1.5 text-sm font-medium text-teal-700 border border-teal-300 rounded-lg hover:bg-teal-50"
                  >
                    Change rider
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Delivery distance */}
          {order.deliveryDistanceKm != null && (
            <div className="bg-white rounded-lg shadow p-6 text-sm">
              <h2 className="text-lg font-semibold mb-4">Delivery Distance</h2>
              <p>
                <span className="text-neutral-600">Store to customer:</span>
                <span className="ml-2 font-medium">
                  {order.deliveryDistanceKm.toFixed(2)} km
                  {order.deliveryDistanceSource === 'road' && ' by road'}
                </span>
              </p>
              {order.deliveryDistanceSource === 'straight_line' && (
                <p className="mt-2 text-xs text-amber-700">
                  Straight-line distance: Google Maps gave no road route. Check the Google Maps API key in Billing.
                </p>
              )}
            </div>
          )}

          {/* Payment Information */}
          <div className="bg-white rounded-lg shadow p-6">
            <h2 className="text-lg font-semibold mb-4">Payment Information</h2>
            <div className="space-y-2 text-sm">
              <div>
                <span className="text-neutral-600">Method:</span>
                <span className="ml-2 font-medium">{order.paymentMethod}</span>
              </div>
              {order.paidVia && (
                <div>
                  <span className="text-neutral-600">Collected by:</span>
                  <span className={`ml-2 font-medium ${order.paidVia === 'ONLINE_QR' ? 'text-blue-600' : ''}`}>
                    {order.paidVia === 'ONLINE_QR' ? 'QR (paid online to admin, rider has no cash)' : 'Cash (taken by rider)'}
                  </span>
                </div>
              )}
              <div>
                <span className="text-neutral-600">Status:</span>
                <span className="ml-2 font-medium capitalize">{order.paymentStatus}</span>
              </div>
              {order.paymentId && (
                <div>
                  <span className="text-neutral-600">Payment ID:</span>
                  <span className="ml-2 font-medium text-xs">{order.paymentId}</span>
                </div>
              )}
            </div>
          </div>

          {/* Refund Information */}
          {(order.adminRefundStatus === 'Pending' || order.adminRefundStatus === 'Refunded') && (
            <div className="bg-white rounded-lg shadow p-6 border-l-4 border-red-500">
              <h2 className="text-lg font-semibold mb-4 text-red-600">Refund Information</h2>
              <div className="space-y-4 text-sm">
                <div>
                  <span className="text-neutral-600">Refund Status:</span>
                  <span className={`ml-2 font-bold px-2 py-0.5 rounded text-xs ${
                    order.adminRefundStatus === 'Refunded'
                      ? 'bg-green-100 text-green-800'
                      : 'bg-red-100 text-red-800'
                  }`}>
                    {isRefundInProgress(order) ? 'Being refunded' : order.adminRefundStatus}
                  </span>
                </div>

                <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
                  <dt className="text-neutral-600">Store:</dt>
                  <dd className="font-semibold">{getStoreNames(order) || 'Unknown'}</dd>
                  <dt className="text-neutral-600">Store Order ID:</dt>
                  <dd className="font-semibold">{order.orderNumber}</dd>
                  <dt className="text-neutral-600">Main Order ID:</dt>
                  <dd>{getMainOrderNumber(order)}</dd>
                  <dt className="text-neutral-600">{order.adminRefundStatus === 'Refunded' ? 'Refunded:' : 'To refund:'}</dt>
                  <dd className="font-bold text-red-600">₹{getRefundAmount(order).toFixed(2)}</dd>
                </dl>

                {(order.gatewayRefunds || []).map((refund) => (
                  <div key={refund.refundId} className="text-xs">
                    <span className="font-mono select-all">{refund.refundId}</span> ₹{refund.amount.toFixed(2)}
                    <span className={`ml-1 inline-block px-2 py-0.5 rounded font-semibold ${GATEWAY_REFUND_LABELS[refund.status].className}`}>
                      {GATEWAY_REFUND_LABELS[refund.status].text}
                    </span>
                  </div>
                ))}
                {order.adminRefundStatus === 'Pending' && order.adminRefundNotes && (
                  <p className="text-xs text-neutral-600">{order.adminRefundNotes}</p>
                )}

                {/* Customer Bank/UPI details */}
                {order.adminRefundStatus === 'Pending' && (
                  <div className="bg-neutral-50 rounded p-3 border border-neutral-200 space-y-2">
                    <span className="block font-bold text-xs text-neutral-700 uppercase tracking-wider">
                      Customer Settlement Details
                    </span>

                    {(() => {
                      const bankDetails = (customer as any)?.bankDetails;

                      if (!bankDetails || (!bankDetails.accountNumber && !bankDetails.upiId)) {
                        return (
                          <p className="text-xs text-amber-600 italic">
                            No bank/UPI details registered. Contact customer manually.
                          </p>
                        );
                      }

                      return (
                        <div className="space-y-2 text-xs">
                          {bankDetails.upiId && (
                            <div className="bg-blue-50 border border-blue-200 p-2 rounded">
                              <span className="font-semibold text-neutral-500">UPI ID:</span>
                              <span className="block font-bold text-blue-700 select-all">{bankDetails.upiId}</span>
                            </div>
                          )}
                          {bankDetails.accountNumber && (
                            <div className="space-y-1">
                              <div>
                                <span className="font-semibold text-neutral-500">Name:</span> {bankDetails.accountName || 'N/A'}
                              </div>
                              <div>
                                <span className="font-semibold text-neutral-500">Bank:</span> {bankDetails.bankName || 'N/A'}
                              </div>
                              <div>
                                <span className="font-semibold text-neutral-500">A/C No:</span> <span className="font-bold select-all">{bankDetails.accountNumber}</span>
                              </div>
                              <div>
                                <span className="font-semibold text-neutral-500">IFSC:</span> <span className="font-bold select-all">{bankDetails.ifscCode}</span>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                )}

                {/* Form to process refund */}
                {isRefundInProgress(order) ? null : order.adminRefundStatus === 'Pending' ? (
                  <form onSubmit={handleProcessRefund} className="space-y-3 pt-2 border-t">
                    <div>
                      <label className="block text-xs font-semibold text-neutral-700 uppercase mb-1">
                        Refund Reference ID <span className="text-red-500">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        value={refundReference}
                        onChange={(e) => setRefundReference(e.target.value)}
                        className="w-full px-2 py-1.5 border border-neutral-300 rounded text-xs"
                        placeholder="Enter UPI / Bank TXN Ref ID"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-neutral-700 uppercase mb-1">
                        Refund Notes
                      </label>
                      <textarea
                        value={refundNotes}
                        onChange={(e) => setRefundNotes(e.target.value)}
                        className="w-full px-2 py-1.5 border border-neutral-300 rounded text-xs"
                        placeholder="Notes (optional)"
                        rows={2}
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={processingRefund}
                      className="w-full bg-red-600 hover:bg-red-700 text-white rounded py-2 text-xs font-bold transition-colors disabled:opacity-50"
                    >
                      {processingRefund ? 'Processing...' : 'Confirm & Mark Refunded'}
                    </button>
                  </form>
                ) : (
                  <div className="bg-neutral-50 border p-3 rounded space-y-2 text-xs">
                    <div>
                      <span className="font-semibold text-neutral-600">Refunded At:</span>{' '}
                      {formatDate(order.adminRefundedAt)}
                    </div>
                    <div>
                      <span className="font-semibold text-neutral-600">Reference ID:</span>{' '}
                      <span className="font-mono bg-neutral-100 px-1 py-0.5 rounded font-bold">{order.adminRefundReference}</span>
                    </div>
                    {order.adminRefundNotes && (
                      <div>
                        <span className="font-semibold text-neutral-600">Notes:</span> {order.adminRefundNotes}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

