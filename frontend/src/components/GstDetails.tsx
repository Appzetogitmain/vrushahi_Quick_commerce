import { formatRupees, SellerGst } from "../services/api/gstService";

const METHOD_LABELS = {
  Earnings: "Deducted from earnings",
  Cash: "Cash",
  Razorpay: "Paid online (Razorpay)",
};

/** Product-wise GST and the payments made, shown to both the admin and the seller */
export default function GstDetails({ gst }: { gst: SellerGst }) {
  return (
    <div className="space-y-5">
      <div>
        <h3 className="text-sm font-semibold text-neutral-800 mb-2">GST by product</h3>
        {gst.products.length === 0 ? (
          <p className="text-sm text-neutral-500">No delivered products with GST yet.</p>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-neutral-200 bg-white">
            <table className="w-full min-w-[620px] text-sm">
              <thead className="bg-neutral-50 text-xs text-neutral-600">
                <tr>
                  <th className="p-3 text-left font-semibold">Product</th>
                  <th className="p-3 text-right font-semibold">GST rate</th>
                  <th className="p-3 text-right font-semibold">Qty sold</th>
                  <th className="p-3 text-right font-semibold">Sales (incl. GST)</th>
                  <th className="p-3 text-right font-semibold">GST</th>
                  <th className="p-3 text-right font-semibold">Collected</th>
                  <th className="p-3 text-right font-semibold">Pending</th>
                </tr>
              </thead>
              <tbody>
                {gst.products.map((row) => (
                  <tr key={row.key} className="border-t border-neutral-100">
                    <td className="p-3">
                      <span className="font-medium text-neutral-900">{row.productName}</span>
                      {row.variationName && <span className="block text-xs text-neutral-500">{row.variationName}</span>}
                    </td>
                    <td className="p-3 text-right">{row.gstRate}%</td>
                    <td className="p-3 text-right">{row.quantity}</td>
                    <td className="p-3 text-right whitespace-nowrap">{formatRupees(row.sales)}</td>
                    <td className="p-3 text-right whitespace-nowrap">{formatRupees(row.due)}</td>
                    {row.paidBy === "Seller" ? (
                      <td colSpan={2} className="p-3 text-right text-xs text-neutral-500">
                        Paid to the government by the seller
                      </td>
                    ) : (
                      <>
                        <td className="p-3 text-right whitespace-nowrap text-green-700">{formatRupees(row.collected)}</td>
                        <td className="p-3 text-right whitespace-nowrap font-semibold text-red-600">{formatRupees(row.pending)}</td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-2 text-xs text-neutral-500">
          Payments clear the oldest deliveries first. Returned items are not counted.
        </p>
      </div>

      <div>
        <h3 className="text-sm font-semibold text-neutral-800 mb-2">Payment history</h3>
        {gst.payments.length === 0 ? (
          <p className="text-sm text-neutral-500">No GST payments yet.</p>
        ) : (
          <ul className="divide-y divide-neutral-100 rounded-lg border border-neutral-200 bg-white">
            {gst.payments.map((payment) => (
              <li key={payment._id} className="flex items-start justify-between gap-3 p-3 text-sm">
                <div className="min-w-0">
                  <p className="font-medium text-neutral-900">{METHOD_LABELS[payment.method]}</p>
                  <p className="text-xs text-neutral-500 break-words">
                    {new Date(payment.paidAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}
                    {payment.razorpayPaymentId && ` · ${payment.razorpayPaymentId}`}
                    {payment.note && ` · ${payment.note}`}
                  </p>
                </div>
                <span className="font-semibold text-green-700 whitespace-nowrap">{formatRupees(payment.amount)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
