import { FormEvent, Fragment, useEffect, useState } from "react";
import { useToast } from "../../../context/ToastContext";
import GstDetails from "../../../components/GstDetails";
import {
  collectGst,
  formatRupees,
  getGstOfSeller,
  getGstOverview,
  GstSellerRow,
  GstTotals,
  SellerGst,
} from "../../../services/api/gstService";

type Method = "Earnings" | "Cash";

export default function AdminGstCollection() {
  const { showToast } = useToast();
  const [totals, setTotals] = useState<GstTotals | null>(null);
  const [sellers, setSellers] = useState<GstSellerRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [search, setSearch] = useState("");
  const [openSeller, setOpenSeller] = useState<string | null>(null);
  const [details, setDetails] = useState<Record<string, SellerGst>>({});

  const [collecting, setCollecting] = useState<GstSellerRow | null>(null);
  const [method, setMethod] = useState<Method>("Earnings");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  const load = async () => {
    try {
      const data = await getGstOverview();
      setTotals(data.totals);
      setSellers(data.sellers);
      setFailed(false);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const toggleDetails = async (sellerId: string) => {
    if (openSeller === sellerId) {
      setOpenSeller(null);
      return;
    }
    setOpenSeller(sellerId);
    try {
      const gst = await getGstOfSeller(sellerId);
      setDetails((current) => ({ ...current, [sellerId]: gst }));
    } catch (error: any) {
      setOpenSeller(null);
      showToast(error.response?.data?.message || "Failed to load GST details", "error");
    }
  };

  const maxFor = (seller: GstSellerRow, by: Method) =>
    by === "Earnings" ? Math.min(seller.pending, seller.availableEarnings) : seller.pending;

  const chooseMethod = (seller: GstSellerRow, by: Method) => {
    setMethod(by);
    setAmount(String(maxFor(seller, by)));
  };

  const openCollect = (seller: GstSellerRow) => {
    setCollecting(seller);
    setNote("");
    chooseMethod(seller, seller.availableEarnings > 0 ? "Earnings" : "Cash");
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!collecting) return;
    const value = Number(amount);
    const max = maxFor(collecting, method);
    if (!(value > 0) || value > max) {
      showToast(`Enter an amount up to ${formatRupees(max)}`, "error");
      return;
    }
    setSaving(true);
    try {
      const gst = await collectGst(collecting.sellerId, { amount: value, method, note: note.trim() || undefined });
      setDetails((current) => ({ ...current, [collecting.sellerId]: gst }));
      showToast(`${formatRupees(value)} GST collected from ${collecting.storeName}`, "success");
      setCollecting(null);
      load();
    } catch (error: any) {
      showToast(error.response?.data?.message || "Failed to collect GST", "error");
    } finally {
      setSaving(false);
    }
  };

  const term = search.trim().toLowerCase();
  const visible = sellers.filter((seller) =>
    [seller.storeName, seller.sellerName, seller.mobile, seller.ownGstin].some((text) =>
      text.toLowerCase().includes(term)
    )
  );

  if (loading) return <div className="p-8 text-center text-neutral-500">Loading GST...</div>;
  if (failed && !totals) {
    return (
      <div className="p-8 text-center">
        <p className="mb-3 text-neutral-600">Failed to load GST.</p>
        <button onClick={load} className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white">Try again</button>
      </div>
    );
  }

  return (
    <div className="space-y-6 p-4 sm:p-6">
      <div>
        <h1 className="text-2xl font-semibold text-neutral-800">GST Collection</h1>
        <p className="mt-1 text-sm text-neutral-500">
          GST on delivered orders. Sellers using your GST number have to hand it over to you; sellers with their own
          GST number pay it to the government themselves.
        </p>
      </div>

      {totals && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { label: "GST owed to you", value: totals.due, color: "text-neutral-900" },
            { label: "Collected", value: totals.collected, color: "text-green-700" },
            { label: "Pending", value: totals.pending, color: "text-red-600" },
            { label: "Paid by sellers themselves", value: totals.ownGst, color: "text-neutral-900" },
          ].map((card) => (
            <div key={card.label} className="rounded-xl border border-neutral-200 bg-white p-5 shadow-sm">
              <p className="text-sm text-neutral-500">{card.label}</p>
              <p className={`mt-1 text-2xl font-bold ${card.color}`}>{formatRupees(card.value)}</p>
            </div>
          ))}
        </div>
      )}

      <div className="rounded-xl border border-neutral-200 bg-white shadow-sm">
        <div className="border-b border-neutral-200 p-4">
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search seller, mobile or GST number"
            aria-label="Search sellers"
            className="w-full max-w-sm rounded-lg border border-neutral-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
          />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-sm">
            <thead className="bg-neutral-50 text-xs text-neutral-600">
              <tr>
                <th className="p-4 text-left font-semibold">Seller</th>
                <th className="p-4 text-right font-semibold">Sales (incl. GST)</th>
                <th className="p-4 text-right font-semibold">GST owed to you</th>
                <th className="p-4 text-right font-semibold">Collected</th>
                <th className="p-4 text-right font-semibold">Pending</th>
                <th className="p-4 text-right font-semibold">Available earnings</th>
                <th className="p-4 text-right font-semibold">Action</th>
              </tr>
            </thead>
            <tbody>
              {visible.length === 0 && (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-neutral-500">
                    {sellers.length === 0 ? "No GST on delivered orders yet." : "No seller matches your search."}
                  </td>
                </tr>
              )}
              {visible.map((seller) => (
                <Fragment key={seller.sellerId}>
                  <tr className="border-t border-neutral-100">
                    <td className="p-4">
                      <p className="font-medium text-neutral-900">{seller.storeName}</p>
                      <p className="text-xs text-neutral-500">
                        {seller.ownGstin ? `Own GST number: ${seller.ownGstin}` : "Uses your GST number"}
                      </p>
                    </td>
                    <td className="whitespace-nowrap p-4 text-right">{formatRupees(seller.taxedSales)}</td>
                    <td className="whitespace-nowrap p-4 text-right">
                      {formatRupees(seller.due)}
                      {seller.ownGst > 0 && (
                        <span className="block text-xs text-neutral-500">{formatRupees(seller.ownGst)} paid by seller</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap p-4 text-right text-green-700">{formatRupees(seller.collected)}</td>
                    <td className="whitespace-nowrap p-4 text-right font-semibold text-red-600">
                      {formatRupees(seller.pending)}
                      {seller.credit > 0 && (
                        <span className="block text-xs font-normal text-neutral-500">{formatRupees(seller.credit)} paid extra</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap p-4 text-right">{formatRupees(seller.availableEarnings)}</td>
                    <td className="whitespace-nowrap p-4 text-right">
                      <button
                        onClick={() => toggleDetails(seller.sellerId)}
                        aria-expanded={openSeller === seller.sellerId}
                        className="mr-2 rounded-lg border border-neutral-300 px-3 py-1.5 text-xs font-semibold text-neutral-700 hover:bg-neutral-50"
                      >
                        {openSeller === seller.sellerId ? "Hide" : "Products"}
                      </button>
                      <button
                        onClick={() => openCollect(seller)}
                        disabled={seller.pending <= 0}
                        className="rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-40"
                      >
                        Collect GST
                      </button>
                    </td>
                  </tr>
                  {openSeller === seller.sellerId && (
                    <tr>
                      <td colSpan={7} className="bg-neutral-50 p-4">
                        {details[seller.sellerId] ? (
                          <GstDetails gst={details[seller.sellerId]} />
                        ) : (
                          <p className="text-sm text-neutral-500">Loading...</p>
                        )}
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {collecting && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form
            onSubmit={submit}
            role="dialog"
            aria-modal="true"
            aria-labelledby="collect-gst-title"
            className="w-full max-w-md space-y-4 rounded-2xl bg-white p-6"
          >
            <div>
              <h2 id="collect-gst-title" className="text-lg font-bold text-neutral-900">Collect GST</h2>
              <p className="text-sm text-neutral-500">
                {collecting.storeName} · {formatRupees(collecting.pending)} pending
              </p>
            </div>

            <div className="space-y-2">
              {(["Earnings", "Cash"] as Method[]).map((option) => {
                const disabled = option === "Earnings" && collecting.availableEarnings <= 0;
                return (
                  <label
                    key={option}
                    className={`flex items-start gap-3 rounded-lg border p-3 text-sm ${
                      method === option ? "border-teal-600 bg-teal-50" : "border-neutral-200"
                    } ${disabled ? "opacity-50" : "cursor-pointer"}`}
                  >
                    <input
                      type="radio"
                      name="method"
                      className="mt-1"
                      checked={method === option}
                      disabled={disabled}
                      onChange={() => chooseMethod(collecting, option)}
                    />
                    <span>
                      <span className="block font-semibold text-neutral-900">
                        {option === "Earnings" ? "Deduct from earnings" : "Cash received"}
                      </span>
                      <span className="text-xs text-neutral-500">
                        {option === "Earnings"
                          ? `${formatRupees(collecting.availableEarnings)} available in the seller's wallet`
                          : "The seller gave you the money directly"}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>

            <label className="block text-sm font-medium text-neutral-700">
              Amount (₹)
              <input
                type="number"
                required
                min="0.01"
                step="0.01"
                max={maxFor(collecting, method)}
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                className="mt-1 w-full rounded-lg border border-neutral-300 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
            </label>
            <label className="block text-sm font-medium text-neutral-700">
              Note (optional)
              <input
                type="text"
                maxLength={300}
                value={note}
                onChange={(event) => setNote(event.target.value)}
                className="mt-1 w-full rounded-lg border border-neutral-300 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
              <span className="text-xs font-normal text-neutral-500">The seller can see this note.</span>
            </label>

            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => setCollecting(null)}
                disabled={saving}
                className="flex-1 rounded-lg border border-neutral-300 py-2.5 text-sm font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="flex-1 rounded-lg bg-teal-600 py-2.5 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
              >
                {saving ? "Saving..." : "Collect"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
