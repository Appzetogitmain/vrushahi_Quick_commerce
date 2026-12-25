interface PageNumbersProps {
  currentPage: number;
  totalPages: number;
  onChange: (page: number) => void;
}

/** At most five slots, so the row fits a phone: 1 2 3 … 20, 1 … 9 … 20, 1 … 18 19 20 */
function getSlots(current: number, total: number): (number | '…')[] {
  if (total <= 5) return Array.from({ length: total }, (_, i) => i + 1);
  if (current <= 3) return [1, 2, 3, '…', total];
  if (current >= total - 2) return [1, '…', total - 2, total - 1, total];
  return [1, '…', current, '…', total];
}

/** Page number buttons, placed between a table's previous and next buttons */
export default function PageNumbers({ currentPage, totalPages, onChange }: PageNumbersProps) {
  return (
    <>
      {getSlots(currentPage, totalPages).map((slot, index) =>
        slot === '…' ? (
          <span key={`gap-${index}`} className="text-neutral-400 text-sm">…</span>
        ) : (
          <button
            key={slot}
            onClick={() => onChange(slot)}
            aria-current={currentPage === slot ? 'page' : undefined}
            className={`px-3 py-1.5 border border-teal-600 rounded font-medium text-sm ${
              currentPage === slot ? 'bg-teal-600 text-white' : 'text-teal-600 hover:bg-teal-50'
            }`}
          >
            {slot}
          </button>
        )
      )}
    </>
  );
}
