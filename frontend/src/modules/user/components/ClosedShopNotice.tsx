interface ClosedShopNoticeProps {
  storeNames: string[];
  /** Removes the closed shops' items; left out when there is nothing to remove from (Buy Now) */
  onRemoveItems?: () => void;
}

export default function ClosedShopNotice({ storeNames, onRemoveItems }: ClosedShopNoticeProps) {
  const names = [...new Set(storeNames)];
  if (names.length === 0) return null;

  return (
    <div role="alert" className="bg-red-50 border border-red-100 rounded-2xl p-4">
      <h4 className="text-sm font-bold text-red-800 mb-1">
        {names.join(", ")} {names.length === 1 ? "is" : "are"} closed right now
      </h4>
      <p className="text-xs text-red-700">
        {onRemoveItems
          ? "You can't place this order until the shop opens. Remove its items to order the rest."
          : "You can't place this order until the shop opens. Please try again later."}
      </p>
      {onRemoveItems && (
        <button
          type="button"
          onClick={onRemoveItems}
          className="mt-3 text-xs font-bold text-red-600 bg-white border border-red-200 px-3 py-2 rounded-lg hover:bg-red-100 transition-colors"
        >
          Remove closed shop items
        </button>
      )}
    </div>
  );
}
