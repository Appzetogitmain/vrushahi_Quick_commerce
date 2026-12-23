import { FormEvent, useState } from "react";
import { settleMissedPayout, type AgentCashSummary } from "../../../services/api/admin/adminCashService";
import { useToast } from "../../../context/ToastContext";

interface MissedPayoutFormProps {
  agents: AgentCashSummary[];
  onSettled: () => void;
}

/** A rider paid through Razorpay but the balance was not reduced: settle it by payment ID */
export default function MissedPayoutForm({ agents, onSettled }: MissedPayoutFormProps) {
  const { showToast } = useToast();
  const [riderId, setRiderId] = useState("");
  const [paymentId, setPaymentId] = useState("");
  const [saving, setSaving] = useState(false);

  const settle = async (confirmed = false): Promise<void> => {
    try {
      const res = await settleMissedPayout({ deliveryBoyId: riderId, paymentId: paymentId.trim(), confirmed });
      showToast(res.message || "Payment settled", "success");
      setPaymentId("");
      setRiderId("");
      onSettled();
    } catch (err: any) {
      const data = err.response?.data;
      if (data?.needsConfirmation && !confirmed) {
        if (window.confirm(data.message)) await settle(true);
        return;
      }
      showToast(data?.message || "Could not settle this payment", "error");
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    await settle();
    setSaving(false);
  };

  const field = "w-full px-3 py-2.5 bg-white border border-neutral-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-neutral-900";

  return (
    <form onSubmit={handleSubmit} className="bg-white rounded-2xl shadow-sm border border-neutral-200 p-4 sm:p-6">
      <h2 className="text-lg font-bold text-neutral-900">Settle a missed Razorpay payment</h2>
      <p className="text-sm text-neutral-500 mt-1">
        Use this when a rider paid online but still shows as pending. Copy the payment ID from the Razorpay dashboard.
      </p>
      <div className="mt-4 grid grid-cols-1 md:grid-cols-[1fr_1fr_auto] gap-3 md:items-end">
        <label className="text-sm font-medium text-neutral-700">
          Rider
          <select required value={riderId} onChange={(e) => setRiderId(e.target.value)} className={`${field} mt-1`}>
            <option value="">Select rider</option>
            {agents
              .filter((agent) => agent.pending > 0)
              .map((agent) => (
                <option key={agent._id} value={agent._id}>
                  {agent.name} ({agent.mobile}) – ₹{agent.pending} pending
                </option>
              ))}
          </select>
        </label>
        <label className="text-sm font-medium text-neutral-700">
          Razorpay payment ID
          <input
            required
            value={paymentId}
            onChange={(e) => setPaymentId(e.target.value)}
            placeholder="pay_..."
            className={`${field} mt-1`}
          />
        </label>
        <button
          type="submit"
          disabled={saving}
          className="px-5 py-2.5 bg-neutral-900 text-white rounded-xl text-sm font-bold hover:bg-neutral-800 disabled:opacity-50"
        >
          {saving ? "Checking..." : "Settle"}
        </button>
      </div>
    </form>
  );
}
