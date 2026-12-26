interface CategoryPaginationProps {
  currentPage: number;
  itemsPerPage: number;
  totalItems: number;
  itemLabel: string;
  onPageChange: (page: number) => void;
  onItemsPerPageChange: (count: number) => void;
}

const PAGE_SIZES = [10, 20, 50, 100];

export default function CategoryPagination({
  currentPage,
  itemsPerPage,
  totalItems,
  itemLabel,
  onPageChange,
  onItemsPerPageChange,
}: CategoryPaginationProps) {
  if (totalItems === 0) return null;

  const totalPages = Math.ceil(totalItems / itemsPerPage);
  const startIndex = (currentPage - 1) * itemsPerPage;
  const pages = Array.from({ length: totalPages }, (_, i) => i + 1).filter(
    (page) =>
      page === 1 || page === totalPages || Math.abs(page - currentPage) <= 1
  );
  const stepClass =
    "px-3 py-1.5 text-sm font-medium text-neutral-700 bg-white border border-neutral-300 rounded hover:bg-neutral-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors";

  return (
    <div className="mt-4 flex flex-col sm:flex-row items-center justify-between gap-3 px-4 py-3 bg-neutral-50 border-t border-neutral-200">
      <div className="flex flex-wrap items-center justify-center gap-3 text-sm text-neutral-700">
        <span>
          Showing {startIndex + 1} to{" "}
          {Math.min(startIndex + itemsPerPage, totalItems)} of {totalItems}{" "}
          {itemLabel}
        </span>
        <label className="flex items-center gap-2">
          Per page
          <select
            value={itemsPerPage}
            onChange={(e) => onItemsPerPageChange(Number(e.target.value))}
            className="px-2 py-1 border border-neutral-300 rounded text-sm bg-white focus:outline-none focus:ring-1 focus:ring-teal-500">
            {PAGE_SIZES.map((size) => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
          </select>
        </label>
      </div>
      {totalPages > 1 && (
        <div className="flex flex-wrap items-center justify-center gap-2">
          <button
            onClick={() => onPageChange(currentPage - 1)}
            disabled={currentPage === 1}
            className={stepClass}>
            Previous
          </button>
          {pages.map((page, index) => (
            <div key={page} className="flex items-center gap-1">
              {index > 0 && pages[index - 1] !== page - 1 && (
                <span className="px-1 text-neutral-500">...</span>
              )}
              <button
                onClick={() => onPageChange(page)}
                aria-current={currentPage === page ? "page" : undefined}
                className={`px-3 py-1.5 text-sm font-medium rounded transition-colors ${
                  currentPage === page
                    ? "bg-teal-600 text-white"
                    : "bg-white text-neutral-700 border border-neutral-300 hover:bg-neutral-50"
                }`}>
                {page}
              </button>
            </div>
          ))}
          <button
            onClick={() => onPageChange(currentPage + 1)}
            disabled={currentPage === totalPages}
            className={stepClass}>
            Next
          </button>
        </div>
      )}
    </div>
  );
}
