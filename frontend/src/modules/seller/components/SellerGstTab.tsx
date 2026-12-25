import { useEffect, useState } from "react";
import { useAuth } from "../../../context/AuthContext";
import { useToast } from "../../../context/ToastContext";
import GstDetails from "../../../components/GstDetails";
import { formatRupees, getMyGst, SellerGst, startGstPayment, verifyGstPayment } from "../../../services/api/gstService";

const loadRazorpay = (): Promise<boolean> =>
  new Promise((resolve) => {
    if ((window as any).Razorpay) return resolve(true);
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });

/** GST the seller owes the admin, with online payment */
export default function SellerGstTab({ onPaid }: { onPaid: () => void }) {
  const { user } = useAuth();
  const { showToast } = useToast();
  const [gst, setGst] = useState<SellerGst | null>(null);
  const [failed, setFailed] = useState(false);
  const [amount, setAmount] = useState("");
  const [paying, setPaying] = useState(false);

  const show = (data: SellerGst) => {
    setGst(data);
    setAmount(data.totals.pending ? String(data.totals.pending) : "");
  };

  const load = async () => {
    setFailed(false);
    try {
      show(await getMyGst());
    } catch {
      setFailed(true);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const pay = async () => {
    if (!gst) return;
    const value = Number(amount);
    if (!(value >= 1) || value > gst.totals.pending) {
      showToast(`Enter an amount from ₹1 to ${formatRupees(gst.totals.pending)}`, "error");
      return;
    }
    setPaying(true);
    try {
      if (!(await loadRazorpay())) throw new Error("Could not open the payment page. Check your internet connection.");
      const order = await startGstPayment(value);
      const checkout = new (window as any).Razorpay({
        key: order.razorpayKey,
        amount: order.amount,
        currency: order.currency,
        order_id: order.razorpayOrderId,
        name: "VruMarket",
        description: "GST payment to admin",
        prefill: { name: user?.sellerName || "", email: user?.email || "", contact: user?.mobile || "" },
        theme: { color: "#2563eb" },
        modal: { ondismiss: () => setPaying(false) },
        handler: async (response: any) => {
          try {
            show(
              await verifyGstPayment({
                razorpayOrderId: response.razorpay_order_id,
                razorpayPaymentId: response.razorpay_payment_id,
                razorpaySignature: response.razorpay_signature,
              })
            );
            showToast("GST paid successfully", "success");
            onPaid();
          } catch {
            showToast("Payment received but not confirmed yet. Reopen this page in a minute; do not pay again.", "error", 8000);
          } finally {
            setPaying(false);
          }
        },
      });
      checkout.open();
    } catch (error: any) {
      setPaying(false);
      showToast(error.response?.data?.message || error.message || "Failed to start the payment", "error");
    }
  };

  if (failed) {
    return (
      <div className="py-8 text-center">
        <p className="mb-3 text-gray-500">Failed to load GST.</p>
        <button onClick={load} className="font-semibold text-blue-600">Try again</button>
      </div>
    );
  }
  if (!gst) return <p className="py-8 text-center text-gray-500">Loading GST...</p>;

  return (
    <div className="space-y-5">
      {gst.ownGstin ? (
        <div className="rounded-lg bg-green-50 p-3 text-sm text-green-900">
          <p className="font-semibold">You sell under your own GST number: {gst.ownGstin}</p>
          <p className="mt-1 text-xs">
            You have to report the GST on your sales and pay it to the government yourself. It is part of your
            earnings here.
          </p>
        </div>
      ) : (
        <div className="rounded-lg bg-blue-50 p-3 text-sm text-blue-900">
          <p className="font-semibold">You sell under the admin's GST number</p>
          <p className="mt-1 text-xs">
            The GST on your delivered orders has to be handed over to the admin. To use your own, add your GST number
            and certificate in Account Settings. The admin has to approve them, and only new orders are affected.
          </p>
          {gst.gstinNotAccepted && (
            <p className="mt-2 text-xs font-semibold text-red-700">
              The GST number in your Account Settings can't be used: it is not valid or its certificate is missing.
            </p>
          )}
        </div>
      )}
      {gst.totals.ownGst > 0 && (
        <p className="text-sm text-gray-700">
          GST you pay to the government yourself: <strong>{formatRupees(gst.totals.ownGst)}</strong>
        </p>
      )}
      <div className="grid grid-cols-3 gap-2 text-center">
        {[
          { label: "Owed to admin", value: gst.totals.due, color: "text-gray-900" },
          { label: "Paid", value: gst.totals.collected, color: "text-green-600" },
          { label: "Pending", value: gst.totals.pending, color: "text-red-600" },
        ].map((card) => (
          <div key={card.label} className="rounded-lg bg-gray-50 p-3">
            <p className="text-xs text-gray-500">{card.label}</p>
            <p className={`text-sm font-bold sm:text-lg ${card.color}`}>{formatRupees(card.value)}</p>
          </div>
        ))}
      </div>
      {gst.totals.credit > 0 && (
        <p className="text-xs text-gray-600">
          You paid {formatRupees(gst.totals.credit)} extra for items that were returned. It covers your next GST.
        </p>
      )}
      {gst.totals.pending >= 1 && (
        <div className="flex items-end gap-2">
          <label className="flex-1 text-sm font-medium text-gray-700">
            Amount to pay (₹)
            <input
              type="number"
              min="1"
              step="0.01"
              max={gst.totals.pending}
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2.5"
            />
          </label>
          <button
            onClick={pay}
            disabled={paying}
            className="rounded-lg bg-blue-600 px-5 py-2.5 font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {paying ? "Please wait..." : "Pay GST"}
          </button>
        </div>
      )}
      <GstDetails gst={gst} />
    </div>
  );
}
