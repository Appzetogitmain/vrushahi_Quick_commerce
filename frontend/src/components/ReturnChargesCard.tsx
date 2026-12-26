/** What one return costs the seller, as sent by the server */
export interface ReturnCharges {
  pickupFee: number;
  pickupFeeStatus: 'deducted' | 'upcoming' | 'none';
  pickupFeeAt?: string;
  saleAmount: number;
  saleStatus: 'deducted' | 'upcoming' | 'none';
  saleAt?: string;
  /** False while the rider still has the cash of this order */
  saleCredited: boolean;
  deducted: number;
  upcoming: number;
}

const money = (amount: number) => `₹${amount.toFixed(2)}`;

const formatDate = (value: string) =>
  new Date(value).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

const STATUS = {
  deducted: { text: 'Deducted', className: 'bg-red-100 text-red-700' },
  upcoming: { text: 'Not deducted yet', className: 'bg-amber-100 text-amber-800' },
  none: { text: 'Not charged', className: 'bg-neutral-100 text-neutral-600' },
};

interface ReturnChargesCardProps {
  charges: ReturnCharges;
  /** Who is reading */
  viewer: 'admin' | 'seller';
  sellerName?: string;
  sellerBalance?: number;
}

/** Shows how much a return takes from the seller's wallet, and why */
export default function ReturnChargesCard({ charges, viewer, sellerName, sellerBalance }: ReturnChargesCardProps) {
  const isSeller = viewer === 'seller';
  const your = isSeller ? 'your' : "the seller's";
  const rows = [
    {
      title: 'Return pickup fee',
      amount: charges.pickupFee,
      status: charges.pickupFeeStatus,
      at: charges.pickupFeeAt,
      why:
        charges.pickupFeeStatus === 'none'
          ? 'No rider brought the product back.'
          : `Goes to the rider for collecting the product from the customer and bringing it back to ${isSeller ? 'you' : 'the seller'}.`,
    },
    {
      title: 'Sale money taken back',
      amount: charges.saleAmount,
      status: charges.saleStatus,
      at: charges.saleAt,
      why:
        charges.saleStatus === 'none'
          ? `${isSeller ? 'You keep' : 'The seller keeps'} the money of this sale.`
          : `The customer is refunded for this product, so ${isSeller ? 'you do' : 'the seller does'} not keep the money of this sale.`,
    },
  ];

  return (
    <div className="border border-emerald-200 bg-emerald-50/40 p-4 rounded-xl text-left space-y-3 shadow-sm">
      <div>
        <span className="text-xs font-bold text-emerald-800 uppercase block tracking-wider">
          {isSeller ? 'What this return costs you' : 'What the seller pays for this return'}
        </span>
        {!isSeller && sellerName && (
          <span className="text-xs text-neutral-600">
            Seller: <b className="text-neutral-800">{sellerName}</b>
            {sellerBalance !== undefined && (
              <> · Wallet now: <b className={sellerBalance < 0 ? 'text-red-600' : 'text-neutral-800'}>{sellerBalance < 0 ? '-' : ''}{money(Math.abs(sellerBalance))}</b></>
            )}
          </span>
        )}
      </div>

      {rows.map((row) => (
        <div key={row.title} className="flex justify-between gap-3 text-xs">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-bold text-neutral-800">{row.title}</span>
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${STATUS[row.status].className}`}>{STATUS[row.status].text}</span>
            </div>
            <p className="text-neutral-500 mt-0.5">{row.why}</p>
            {row.at && <p className="text-[10px] text-neutral-400 mt-0.5">{formatDate(row.at)}</p>}
          </div>
          <span className="shrink-0 font-bold text-neutral-800">{money(row.amount)}</span>
        </div>
      ))}

      <div className="border-t border-emerald-200 pt-2 space-y-1 text-xs">
        <div className="flex justify-between gap-3">
          <span className="text-neutral-600">Already deducted from {your} wallet</span>
          <span className="font-bold text-red-600">{money(charges.deducted)}</span>
        </div>
        {charges.upcoming > 0 && (
          <div className="flex justify-between gap-3">
            <span className="text-neutral-600">Will be deducted if the return is completed</span>
            <span className="font-bold text-amber-700">{money(charges.upcoming)}</span>
          </div>
        )}
      </div>

      {charges.saleStatus === 'upcoming' && !charges.saleCredited && (
        <p className="rounded-lg bg-amber-100/70 px-3 py-2 text-xs text-amber-900">
          {isSeller
            ? `The cash of this order is still with the rider, so ${money(charges.saleAmount)} is not in your wallet yet. Your wallet can go below zero for a short time until it arrives.`
            : `The rider has not paid you the cash of this order yet, so the seller has not received ${money(charges.saleAmount)}. Collect the rider's cash before completing the refund, or the seller's wallet can go below zero until then.`}
        </p>
      )}
      <p className="text-[11px] text-neutral-500">
        {isSeller
          ? 'This is taken from your wallet automatically. You do not need to pay anything separately.'
          : "This is taken from the seller's wallet automatically. Do not deduct it again when you settle."}
      </p>
    </div>
  );
}
