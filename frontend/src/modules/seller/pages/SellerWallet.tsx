import { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { useToast } from '../../../context/ToastContext';
import { EarningHold, getHoldText, HOLD_LABELS } from '../../../utils/earningHold';
import SellerGstTab from '../components/SellerGstTab';
import {
  getSellerWalletBalance,
  getSellerWalletTransactions,
  requestSellerWithdrawal,
  getSellerWithdrawals,
  getSellerCommissions,
} from '../../../services/api/sellerWalletService';

type Tab = 'transactions' | 'withdrawals' | 'commissions' | 'gst';

/** How the wallet amount of an order is made up, and what is left for the seller after GST */
function EarningBreakdown({ commission }: { commission: any }) {
  const { orderAmount, amount, gstAmount, gstPaidBy } = commission;
  const owesGst = gstAmount > 0 && gstPaidBy === 'Admin';
  const rows = [
    ['Order amount', `₹${orderAmount.toFixed(2)}`],
    ['Commission', `-₹${amount.toFixed(2)}`],
    ...(owesGst ? [['GST (to be paid to admin)', `-₹${gstAmount.toFixed(2)}`]] : []),
  ];
  return (
    <div className="mt-2 border-t border-gray-200 pt-2 text-xs text-gray-600 space-y-1">
      {rows.map(([label, value]) => (
        <div key={label} className="flex justify-between gap-3">
          <span>{label}</span>
          <span>{value}</span>
        </div>
      ))}
      <div className="flex justify-between gap-3 font-semibold text-gray-900">
        <span>Your earning</span>
        <span>₹{(orderAmount - amount - (owesGst ? gstAmount : 0)).toFixed(2)}</span>
      </div>
      {gstAmount > 0 && !owesGst && (
        <p>Includes ₹{gstAmount.toFixed(2)} GST, which you pay to the government with your own GST number.</p>
      )}
    </div>
  );
}

export default function SellerWallet() {
  const { showToast } = useToast();
  const [activeTab, setActiveTab] = useState<Tab>('transactions');
  const [balance, setBalance] = useState(0);
  const [gstOnHold, setGstOnHold] = useState(0);
  const [withdrawable, setWithdrawable] = useState(0);
  const [transactions, setTransactions] = useState<any[]>([]);
  const [withdrawals, setWithdrawals] = useState<any[]>([]);
  const [commissions, setCommissions] = useState<any>({ commissions: [], total: 0, paid: 0, pending: 0 });
  const [loading, setLoading] = useState(true);
  const [showWithdrawModal, setShowWithdrawModal] = useState(false);
  const [withdrawAmount, setWithdrawAmount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'Bank Transfer' | 'UPI'>('Bank Transfer');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    fetchWalletData();
  }, []);

  const showFunds = (funds: { balance: number; gstOnHold: number; withdrawable: number }) => {
    setBalance(funds.balance);
    setGstOnHold(funds.gstOnHold);
    setWithdrawable(funds.withdrawable);
  };

  // Paying GST releases the amount on hold
  const refreshFunds = async () => {
    try {
      const response = await getSellerWalletBalance();
      if (response.success) showFunds(response.data);
    } catch (error) {
      console.error('Failed to refresh wallet balance:', error);
    }
  };

  const fetchWalletData = async () => {
    try {
      setLoading(true);
      const [balanceRes, transactionsRes, withdrawalsRes, commissionsRes] = await Promise.all([
        getSellerWalletBalance(),
        getSellerWalletTransactions(),
        getSellerWithdrawals(),
        getSellerCommissions(),
      ]);

      if (balanceRes.success) showFunds(balanceRes.data);
      if (transactionsRes.success) setTransactions(transactionsRes.data.transactions || []);
      if (withdrawalsRes.success) setWithdrawals(withdrawalsRes.data || []);
      if (commissionsRes.success) setCommissions(commissionsRes.data);
    } catch (error: any) {
      showToast(error.response?.data?.message || 'Failed to load wallet data', 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleWithdrawRequest = async () => {
    try {
      const amount = parseFloat(withdrawAmount);
      if (isNaN(amount) || amount <= 0) {
        showToast('Please enter a valid amount', 'error');
        return;
      }

      if (amount > withdrawable) {
        showToast(`You can withdraw up to ₹${withdrawable.toFixed(2)}`, 'error');
        return;
      }

      setIsSubmitting(true);
      const response = await requestSellerWithdrawal(amount, paymentMethod);
      if (response.success) {
        showToast('Withdrawal request submitted successfully', 'success');
        setShowWithdrawModal(false);
        setWithdrawAmount('');
        fetchWalletData();
      }
    } catch (error: any) {
      showToast(error.response?.data?.message || 'Failed to request withdrawal', 'error', 5000);
    } finally {
      setIsSubmitting(false);
    }
  };

  // Money the seller will still get, by what it is waiting for
  const held: Partial<Record<EarningHold['reason'], number>> = {};
  for (const c of commissions.commissions || []) {
    if (c.hold) held[c.hold.reason as EarningHold['reason']] = (held[c.hold.reason as EarningHold['reason']] || 0) + c.orderAmount - c.amount;
  }
  const heldTotal = Object.values(held).reduce((sum, value) => sum + value, 0);

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-gray-50">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-500"></div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 pb-20">
      {/* Page Header */}
      <div className="flex justify-between items-center mb-6 px-4 pt-4">
        <h1 className="text-2xl font-semibold text-neutral-800">
          Wallet
        </h1>
        <div className="text-sm text-blue-500">
          <span className="cursor-pointer hover:underline">Home</span>{" "}
          <span className="text-neutral-400">/</span>{" "}
          <span className="text-neutral-600">Wallet</span>
        </div>
      </div>

      {/* Balance Card */}
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="m-4 bg-gradient-to-r from-blue-500 to-blue-600 rounded-2xl p-6 text-white shadow-lg"
      >
        <p className="text-sm opacity-90 mb-1">Wallet Balance</p>
        <h1 className="text-4xl font-bold mb-4">{balance < 0 ? '-' : ''}₹{Math.abs(balance).toFixed(2)}</h1>
          {balance < 0 && (
            <p className="text-sm mb-4">Commission due on cash orders. It will be adjusted from your next earnings.</p>
          )}
        {heldTotal > 0 && (
          <div className="mb-4 rounded-lg bg-white/15 p-3 text-sm">
            <div className="flex justify-between gap-3">
              <p className="opacity-90">Coming soon (on hold)</p>
              <p className="text-lg font-bold">₹{heldTotal.toFixed(2)}</p>
            </div>
            {(Object.keys(HOLD_LABELS) as EarningHold['reason'][]).filter((reason) => held[reason]).map((reason) => (
              <div key={reason} className="mt-1 flex justify-between gap-3 text-xs opacity-90">
                <span>{HOLD_LABELS[reason]}</span>
                <span>₹{held[reason]!.toFixed(2)}</span>
              </div>
            ))}
            <p className="mt-2 text-xs opacity-90">Added to your wallet balance after the return period ends. The date is shown on each order below.</p>
          </div>
        )}
        {gstOnHold > 0 && (
          <div className="mb-4 grid grid-cols-2 gap-3 rounded-lg bg-white/15 p-3 text-sm">
            <div>
              <p className="opacity-90">On hold for GST</p>
              <p className="text-lg font-bold">₹{gstOnHold.toFixed(2)}</p>
            </div>
            <div>
              <p className="opacity-90">You can withdraw</p>
              <p className="text-lg font-bold">₹{withdrawable.toFixed(2)}</p>
            </div>
          </div>
        )}
        <button
          onClick={() => setShowWithdrawModal(true)}
          className="bg-white text-blue-600 px-6 py-2.5 rounded-lg font-semibold hover:bg-blue-50 transition-all shadow-md"
        >
          Request Withdrawal
        </button>
      </motion.div>


      {/* Tabs */}
      <div className="bg-white mx-4 rounded-xl shadow-sm overflow-hidden">
        <div className="flex border-b">
          <button
            onClick={() => setActiveTab('transactions')}
            className={`flex-1 py-3 text-sm font-semibold transition-colors ${activeTab === 'transactions'
              ? 'text-blue-600 border-b-2 border-blue-600'
              : 'text-gray-600'
              }`}
          >
            Transactions
          </button>
          <button
            onClick={() => setActiveTab('withdrawals')}
            className={`flex-1 py-3 text-sm font-semibold transition-colors ${activeTab === 'withdrawals'
              ? 'text-blue-600 border-b-2 border-blue-600'
              : 'text-gray-600'
              }`}
          >
            Withdrawals
          </button>
          <button
            onClick={() => setActiveTab('commissions')}
            className={`flex-1 py-3 text-sm font-semibold transition-colors ${activeTab === 'commissions'
              ? 'text-blue-600 border-b-2 border-blue-600'
              : 'text-gray-600'
              }`}
          >
            Commissions
          </button>
          <button
            onClick={() => setActiveTab('gst')}
            className={`flex-1 py-3 text-sm font-semibold transition-colors ${activeTab === 'gst'
              ? 'text-blue-600 border-b-2 border-blue-600'
              : 'text-gray-600'
              }`}
          >
            GST
          </button>
        </div>

        <div className="p-4">
          {/* Transactions Tab */}
          {activeTab === 'transactions' && (
            <div className="space-y-3">
              {(() => {
                // Combine transactions and pending commissions
                const commissionById = new Map<string, any>(
                  (commissions.commissions || []).map((c: any) => [String(c.id), c])
                );
                const allItems = [
                  ...transactions.map((t: any) => ({
                    ...t,
                    source: 'transaction',
                    commission: t.type === 'Credit' ? commissionById.get(String(t.relatedCommission?._id ?? t.relatedCommission)) : undefined,
                  })),
                  ...(commissions.commissions || [])
                    .filter((c: any) => c.status === 'Pending')
                    .map((c: any) => ({
                      _id: c.id || c._id,
                      description: `Order ${c.orderId || 'Unknown'} (Pending)`,
                      amount: c.orderAmount - c.amount, // Calculate Net Earning: Order Amount - Commission Fee
                      type: 'Credit',
                      createdAt: c.createdAt,
                      status: 'Pending',
                      source: 'commission',
                      commission: c
                    }))
                ].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

                if (allItems.length === 0) {
                  return <p className="text-center text-gray-500 py-8">No transactions yet</p>;
                }

                return allItems.map((item: any) => (
                  <div key={item._id} className="p-3 bg-gray-50 rounded-lg">
                    <div className="flex justify-between items-start">
                    <div className="flex-1">
                      <div className="flex items-center gap-2">
                        <p className="font-medium text-gray-900">{item.description}</p>
                        {item.status === 'Pending' && (
                          <span className="bg-orange-100 text-orange-700 text-xs px-2 py-0.5 rounded-full font-medium">
                            Pending
                          </span>
                        )}
                        {item.status === 'Completed' && item.commission?.hold && (
                          <span className="bg-orange-100 text-orange-700 text-xs px-2 py-0.5 rounded-full font-medium whitespace-nowrap">
                            On hold
                          </span>
                        )}
                        {item.status === 'Completed' && !item.commission?.hold && (
                          <span className="bg-green-100 text-green-700 text-xs px-2 py-0.5 rounded-full font-medium">
                            Success
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-gray-500 mt-1">
                        {new Date(item.createdAt).toLocaleDateString('en-IN', {
                          day: 'numeric',
                          month: 'short',
                          year: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </p>
                    </div>
                    <p className={`font-bold text-lg ${item.type === 'Credit' ? 'text-green-600' : 'text-red-600'} ${item.status === 'Pending' || item.commission?.hold ? 'opacity-60' : ''}`}>
                      {item.type === 'Credit' ? '+' : '-'}₹{item.amount.toFixed(2)}
                    </p>
                    </div>
                    {item.commission?.hold && (
                      <p className="mt-2 rounded bg-orange-50 px-2 py-1.5 text-xs text-orange-800">{getHoldText(item.commission.hold)}</p>
                    )}
                    {item.commission && <EarningBreakdown commission={item.commission} />}
                  </div>
                ));
              })()}
            </div>
          )}

          {/* Withdrawals Tab */}
          {activeTab === 'withdrawals' && (
            <div className="space-y-3">
              {withdrawals.length === 0 ? (
                <p className="text-center text-gray-500 py-8">No withdrawal requests yet</p>
              ) : (
                withdrawals.map((withdrawal: any) => (
                  <div key={withdrawal._id} className="p-3 bg-gray-50 rounded-lg">
                    <div className="flex justify-between items-start mb-2">
                      <div>
                        <p className="font-bold text-gray-900">₹{withdrawal.amount.toFixed(2)}</p>
                        <p className="text-xs text-gray-600">{withdrawal.paymentMethod}</p>
                      </div>
                      <span
                        className={`px-2 py-1 rounded-full text-xs font-semibold ${withdrawal.status === 'Completed'
                          ? 'bg-green-100 text-green-700'
                          : withdrawal.status === 'Approved'
                            ? 'bg-blue-100 text-blue-700'
                            : withdrawal.status === 'Rejected'
                              ? 'bg-red-100 text-red-700'
                              : 'bg-yellow-100 text-yellow-700'
                          }`}
                      >
                        {withdrawal.status}
                      </span>
                    </div>
                    <p className="text-xs text-gray-500">
                      {new Date(withdrawal.createdAt).toLocaleDateString('en-IN', {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric',
                      })}
                    </p>
                    {withdrawal.remarks && (
                      <p className="text-xs text-gray-600 mt-2 italic">{withdrawal.remarks}</p>
                    )}
                  </div>
                ))
              )}
            </div>
          )}

          {activeTab === 'gst' && <SellerGstTab onPaid={refreshFunds} />}

          {/* Commissions Tab */}
          {activeTab === 'commissions' && (
            <div className="space-y-3">
              <p className="text-xs text-gray-500">
                Each order keeps the rate that applied when its commission was recorded. Later rate changes affect new orders only. Commission is charged on the item price without GST.
              </p>
              {commissions.commissions?.length === 0 ? (
                <p className="text-center text-gray-500 py-8">No commissions yet</p>
              ) : (
                commissions.commissions?.map((comm: any) => (
                  <div key={comm.id} className="p-3 bg-gray-50 rounded-lg">
                    <div className="flex justify-between items-start mb-2">
                      <div>
                        <p className="font-medium text-gray-900">Commission on {comm.orderId || 'order'}</p>
                        <p className="text-xs text-gray-600">
                          Rate: {comm.rate}%{comm.rateSource ? ` (${comm.rateSource})` : ''}
                        </p>
                      </div>
                      <p className="font-bold text-green-600">₹{comm.amount.toFixed(2)}</p>
                    </div>
                    <div className="flex justify-between text-xs text-gray-500">
                      <span>
                        Order Amount: ₹{comm.orderAmount.toFixed(2)}
                        {comm.taxableAmount != null && comm.taxableAmount !== comm.orderAmount &&
                          ` · Without GST: ₹${comm.taxableAmount.toFixed(2)}`}
                      </span>
                      <span>{new Date(comm.createdAt).toLocaleDateString('en-IN')}</span>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>

      {/* Withdrawal Modal */}
      {
        showWithdrawModal && (
          <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              className="bg-white rounded-2xl p-6 max-w-md w-full"
            >
              <h2 className="text-2xl font-bold mb-4">Request Withdrawal</h2>
              <div className="mb-4">
                <label className="block text-sm font-medium text-gray-700 mb-2">Amount</label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500">₹</span>
                  <input
                    type="number"
                    value={withdrawAmount}
                    onChange={(e) => setWithdrawAmount(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === '-' || e.key === 'e' || e.key === '+') {
                        e.preventDefault();
                      }
                    }}
                    className="w-full border border-gray-300 rounded-lg pl-8 pr-4 py-2.5 focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                    placeholder="Enter amount"
                    min="0"
                    step="0.01"
                  />
                </div>
                <p className="text-xs text-gray-500 mt-1">Available: ₹{withdrawable.toFixed(2)}{gstOnHold > 0 && ` (₹${gstOnHold.toFixed(2)} is on hold for GST)`}</p>
              </div>
              <div className="mb-6">
                <label className="block text-sm font-medium text-gray-700 mb-2">Payment Method</label>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value as any)}
                  className="w-full border border-gray-300 rounded-lg px-4 py-2.5 focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                >
                  <option value="Bank Transfer">Bank Transfer</option>
                  <option value="UPI">UPI</option>
                </select>
              </div>
              <div className="flex gap-3">
                <button
                  onClick={() => {
                    setShowWithdrawModal(false);
                    setWithdrawAmount('');
                  }}
                  className="flex-1 border border-gray-300 rounded-lg py-2.5 font-semibold hover:bg-gray-50 transition"
                  disabled={isSubmitting}
                >
                  Cancel
                </button>
                <button
                  onClick={handleWithdrawRequest}
                  className="flex-1 bg-blue-600 text-white rounded-lg py-2.5 font-semibold hover:bg-blue-700 transition disabled:opacity-50"
                  disabled={isSubmitting}
                >
                  {isSubmitting ? 'Submitting...' : 'Submit Request'}
                </button>
              </div>
            </motion.div>
          </div>
        )
      }
    </div >
  );
}
