import { Fragment, useState } from "react";
import type { SellerReturnChargesSummary } from "../../../services/api/admin/adminWalletService";

const money = (amount: number) => `₹${amount.toFixed(2)}`;

const chargeText = (amount: number, status: "deducted" | "upcoming" | "none") =>
  status === "none" ? "Not charged" : `${money(amount)} ${status === "deducted" ? "(deducted)" : "(not yet)"}`;

/** What returns cost each seller, and which sellers owe the admin money */
export default function SellerReturnCharges({ sellers }: { sellers: SellerReturnChargesSummary[] }) {
  const [openSeller, setOpenSeller] = useState<string | null>(null);
  const totalOwed = sellers.reduce((sum, s) => sum + s.owes, 0);

  return (
    <div className="bg-white rounded-2xl shadow-sm border border-neutral-200 overflow-hidden">
      <div className="p-4 sm:p-5 border-b border-neutral-100 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-neutral-900">Return Charges by Seller</h2>
          <p className="text-xs text-neutral-500 mt-1 max-w-2xl">
            Taken from seller wallets automatically, so do not deduct them again when you settle. If a wallet goes below
            zero, the seller owes that amount and it is recovered from their next sales.
          </p>
        </div>
        <div className="text-right">
          <p className="text-xs text-neutral-500">Sellers owe you now</p>
          <p className={`text-xl font-bold ${totalOwed > 0 ? "text-red-600" : "text-neutral-900"}`}>{money(totalOwed)}</p>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[900px] text-left border-collapse">
          <thead>
            <tr className="bg-neutral-50/50 text-neutral-500 text-[11px] uppercase tracking-wider font-bold border-b border-neutral-100">
              <th className="px-6 py-3">Seller</th>
              <th className="px-6 py-3 text-right">Pickup fees deducted</th>
              <th className="px-6 py-3 text-right">Sale money taken back</th>
              <th className="px-6 py-3 text-right">Still to be deducted</th>
              <th className="px-6 py-3 text-right">Wallet now</th>
              <th className="px-6 py-3 text-right">Seller owes</th>
              <th className="px-6 py-3">Returns</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-100 text-sm">
            {sellers.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-6 py-8 text-center text-neutral-400 font-medium">No return charges</td>
              </tr>
            ) : (
              sellers.map((s) => {
                const isOpen = openSeller === s.sellerId;
                return (
                  <Fragment key={s.sellerId}>
                    <tr>
                      <td className="px-6 py-4 font-semibold text-neutral-900">{s.storeName}</td>
                      <td className="px-6 py-4 text-right">{money(s.pickupFeesDeducted)}</td>
                      <td className="px-6 py-4 text-right">{money(s.salesTakenBack)}</td>
                      <td className="px-6 py-4 text-right text-amber-700">{money(s.upcoming)}</td>
                      <td className={`px-6 py-4 text-right ${s.balance < 0 ? "text-red-600" : ""}`}>{s.balance < 0 ? "-" : ""}{money(Math.abs(s.balance))}</td>
                      <td className={`px-6 py-4 text-right font-bold ${s.owes > 0 ? "text-red-600" : "text-neutral-400"}`}>{money(s.owes)}</td>
                      <td className="px-6 py-4">
                        {s.returns.length > 0 ? (
                          <button
                            type="button"
                            aria-expanded={isOpen}
                            onClick={() => setOpenSeller(isOpen ? null : s.sellerId)}
                            className="text-sm font-bold text-blue-600 hover:underline whitespace-nowrap"
                          >
                            {isOpen ? "Hide" : "View"} details ({s.returns.length})
                          </button>
                        ) : (
                          <span className="text-neutral-400">None</span>
                        )}
                      </td>
                    </tr>
                    {isOpen && (
                      <tr className="bg-neutral-50/60">
                        <td colSpan={7} className="px-6 py-3">
                          <table className="w-full text-xs">
                            <thead>
                              <tr className="text-neutral-500">
                                <th className="py-2 pr-4">Order</th>
                                <th className="py-2 pr-4">Product</th>
                                <th className="py-2 pr-4">Return reason</th>
                                <th className="py-2 pr-4">Return status</th>
                                <th className="py-2 pr-4">Pickup fee</th>
                                <th className="py-2">Sale money</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-neutral-200 text-neutral-700">
                              {s.returns.map((r) => (
                                <tr key={r.returnId}>
                                  <td className="py-2 pr-4 whitespace-nowrap">
                                    <span className="font-semibold">{r.orderNumber}</span>
                                    <span className="block text-neutral-400">{new Date(r.requestedAt).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}</span>
                                  </td>
                                  <td className="py-2 pr-4">{r.productName}</td>
                                  <td className="py-2 pr-4">{r.reason}</td>
                                  <td className="py-2 pr-4">{r.status}</td>
                                  <td className="py-2 pr-4 whitespace-nowrap">{chargeText(r.charges.pickupFee, r.charges.pickupFeeStatus)}</td>
                                  <td className="py-2 whitespace-nowrap">{chargeText(r.charges.saleAmount, r.charges.saleStatus)}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
