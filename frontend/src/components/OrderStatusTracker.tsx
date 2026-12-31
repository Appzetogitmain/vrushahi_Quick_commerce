// Each step with the order statuses that mean it was reached
const STEPS = [
  { label: 'Received', statuses: ['Received'], next: 'Waiting for the seller to accept' },
  { label: 'Accepted', statuses: ['Accepted'], next: 'Waiting for a rider to accept' },
  { label: 'Rider assigned', statuses: ['Processed', 'Shipped'], next: 'Waiting for the rider to pick up with the pickup OTP' },
  { label: 'Out for delivery', statuses: ['Out for Delivery', 'Out For Delivery'], next: 'Delivered once the rider enters the customer’s OTP' },
  { label: 'Delivered', statuses: ['Delivered'], next: '' },
];

const OTHER: Record<string, { text: string; className: string }> = {
  Pending: { text: 'Waiting for the online payment', className: 'bg-orange-50 text-orange-700 border-orange-200' },
  Cancelled: { text: 'This order was cancelled', className: 'bg-red-50 text-red-700 border-red-200' },
  Rejected: { text: 'This order was rejected', className: 'bg-red-50 text-red-700 border-red-200' },
  Returned: { text: 'This order was returned', className: 'bg-neutral-100 text-neutral-700 border-neutral-200' },
};

/** Read-only order progress for the seller and admin order pages */
export default function OrderStatusTracker({ status }: { status: string }) {
  const current = STEPS.findIndex((step) => step.statuses.includes(status));

  if (current === -1) {
    const other = OTHER[status] || { text: status, className: OTHER.Returned.className };
    return <p className={`px-4 py-2 text-sm font-medium border rounded-lg ${other.className}`}>{other.text}</p>;
  }

  return (
    <div>
      <ol className="flex">
        {STEPS.map((step, index) => {
          const done = index <= current;
          return (
            <li
              key={step.label}
              aria-current={index === current ? 'step' : undefined}
              className="relative flex-1 min-w-0 flex flex-col items-center text-center"
            >
              {index > 0 && (
                <span className={`absolute top-3 right-1/2 w-full h-0.5 ${done ? 'bg-teal-600' : 'bg-neutral-300'}`} />
              )}
              <span
                className={`relative w-6 h-6 rounded-full flex items-center justify-center text-xs ${
                  done ? 'bg-teal-600 text-white' : 'bg-white border-2 border-neutral-300'
                }`}
              >
                {done && '✓'}
              </span>
              <span
                className={`mt-1 px-0.5 text-[11px] sm:text-xs ${
                  index === current ? 'font-semibold text-teal-700' : done ? 'text-neutral-900' : 'text-neutral-500'
                }`}
              >
                {step.label}
              </span>
            </li>
          );
        })}
      </ol>
      {STEPS[current].next && <p className="mt-3 text-sm text-neutral-600">{STEPS[current].next}</p>}
    </div>
  );
}
