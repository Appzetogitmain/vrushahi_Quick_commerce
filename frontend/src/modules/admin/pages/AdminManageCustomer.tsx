import { useState, useEffect } from "react";
import {
  getAllCustomers,
  type Customer,
  type GetCustomersParams,
} from "../../../services/api/admin/adminCustomerService";
import { useAuth } from "../../../context/AuthContext";
import { useToast } from "../../../context/ToastContext";
import { toCsv } from "../../../utils/csv";

type SortField =
  | "id"
  | "name"
  | "email"
  | "phone"
  | "registrationDate"
  | "status"
  | "totalOrders"
  | "totalSpent";
type SortDirection = "asc" | "desc";

export default function AdminManageCustomer() {
  const { isAuthenticated, token } = useAuth();
  const { showToast } = useToast();
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [totalCustomers, setTotalCustomers] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [dateRange, setDateRange] = useState({ startDate: "", endDate: "" });
  const today = new Date().toISOString().split("T")[0];
  const [statusFilter, setStatusFilter] = useState<"Active" | "Inactive" | undefined>(
    undefined
  );
  const [entriesPerPage, setEntriesPerPage] = useState("10");
  const [searchQuery, setSearchQuery] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const [sortField, setSortField] = useState<SortField | null>(null);
  const [sortDirection, setSortDirection] = useState<SortDirection>("asc");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  /** What the list and the export have in common: the filters and the sorting */
  const getListParams = (): GetCustomersParams => ({
    ...(statusFilter && { status: statusFilter }),
    ...(searchQuery && { search: searchQuery }),
    ...(dateRange.startDate && { dateFrom: dateRange.startDate }),
    ...(dateRange.endDate && { dateTo: dateRange.endDate }),
    ...(sortField && { sortBy: sortField, sortOrder: sortDirection }),
  });

  // Load the current page whenever it, the filters or the sorting change
  useEffect(() => {
    if (!isAuthenticated || !token) {
      setLoading(false);
      return;
    }

    // Ignore the answer to an earlier request that arrives after a newer one
    let isCurrent = true;
    const fetchCustomers = async () => {
      try {
        setLoading(true);
        setError(null);

        const response = await getAllCustomers({
          ...getListParams(),
          page: currentPage,
          limit: parseInt(entriesPerPage),
        });
        if (!isCurrent) return;
        if (response.success) {
          setCustomers(response.data);
          setTotalCustomers(response.pagination?.total ?? response.data.length);
        }
      } catch (err) {
        if (!isCurrent) return;
        console.error("Error fetching customers:", err);
        if (err && typeof err === "object" && "response" in err) {
          const axiosError = err as {
            response?: { data?: { message?: string } };
          };
          setError(
            axiosError.response?.data?.message ||
            "Failed to load customers. Please try again."
          );
        } else {
          setError("Failed to load customers. Please try again.");
        }
      } finally {
        if (isCurrent) setLoading(false);
      }
    };

    fetchCustomers();
    return () => {
      isCurrent = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    isAuthenticated,
    token,
    currentPage,
    entriesPerPage,
    statusFilter,
    searchQuery,
    dateRange,
    sortField,
    sortDirection,
  ]);

  const changeDateRange = (range: { startDate: string; endDate: string }) => {
    setDateRange(range);
    setCurrentPage(1);
  };

  const handleSort = (field: SortField) => {
    setCurrentPage(1);
    if (sortField === field) {
      setSortDirection(sortDirection === "asc" ? "desc" : "asc");
    } else {
      setSortField(field);
      setSortDirection("asc");
    }
  };

  const totalPages = Math.max(1, Math.ceil(totalCustomers / Number(entriesPerPage)));
  const startIndex = (currentPage - 1) * Number(entriesPerPage);

  /** Every customer that matches the filters, not only the page on screen */
  const loadAllCustomers = async () => {
    const all: Customer[] = [];
    for (let page = 1, pages = 1; page <= pages; page++) {
      const response = await getAllCustomers({ ...getListParams(), page, limit: 500 });
      if (!response.success) throw new Error(response.message);
      all.push(...response.data);
      pages = response.pagination?.pages ?? 1;
    }
    return all;
  };

  const handleExport = async () => {
    setExporting(true);
    try {
      downloadCsv(await loadAllCustomers());
    } catch (err) {
      console.error("Error exporting customers:", err);
      showToast("Failed to export customers. Please try again.", "error");
    } finally {
      setExporting(false);
    }
  };

  const downloadCsv = (rows: Customer[]) => {
    const csvContent = toCsv([
      ["ID", "Name", "Email", "Phone", "Registration Date", "Status", "Ref Code", "Total Orders", "Total Spent"],
      ...rows.map((customer) => [
        customer._id.slice(-6),
        customer.name,
        customer.email,
        customer.phone,
        customer.registrationDate ? new Date(customer.registrationDate).toLocaleString() : "",
        customer.status,
        customer.refCode,
        customer.totalOrders,
        customer.totalSpent.toFixed(2),
      ]),
    ]);

    // The BOM makes Excel read names in other scripts correctly
    const blob = new Blob(["\uFEFF" + csvContent], { type: "text/csv;charset=utf-8;" });
    const link = document.createElement("a");
    const url = URL.createObjectURL(blob);
    link.setAttribute("href", url);
    link.setAttribute(
      "download",
      `customers_${new Date().toISOString().split("T")[0]}.csv`
    );
    link.style.visibility = "hidden";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const SortIcon = ({ field }: { field: SortField }) => (
    <span className="text-neutral-300 text-[10px]">
      {sortField === field ? (sortDirection === "asc" ? "↑" : "↓") : "⇅"}
    </span>
  );

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="bg-white px-4 sm:px-6 py-4 border-b border-neutral-200">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-neutral-900">
              Manage Customer
            </h1>
          </div>
          <div className="text-sm text-neutral-600">
            <span className="text-blue-600">Home</span> /{" "}
            <span className="text-neutral-900">Manage Customer</span>
          </div>
        </div>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-neutral-50">
        <div className="bg-white rounded-lg shadow-sm border border-neutral-200 overflow-hidden">
          {/* Filters */}
          <div className="p-4 sm:p-6 border-b border-neutral-200 bg-neutral-50">
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-[minmax(22rem,2fr)_1fr_1fr_auto] gap-4">
              <div className="sm:col-span-2 xl:col-span-1">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs font-medium text-neutral-700">Registration Date</span>
                  {(dateRange.startDate || dateRange.endDate) && (
                    <button
                      type="button"
                      onClick={() => changeDateRange({ startDate: "", endDate: "" })}
                      className="text-xs font-medium text-teal-700 hover:underline">
                      Clear
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="date"
                    aria-label="Registered from"
                    max={dateRange.endDate || today}
                    value={dateRange.startDate}
                    onChange={(e) => changeDateRange({ ...dateRange, startDate: e.target.value })}
                    className="flex-1 min-w-0 h-10 px-3 text-sm border border-neutral-300 rounded bg-white focus:outline-none focus:ring-2 focus:ring-teal-500 focus:border-teal-500"
                  />
                  <span className="text-sm text-neutral-500">to</span>
                  <input
                    type="date"
                    aria-label="Registered to"
                    min={dateRange.startDate || undefined}
                    max={today}
                    value={dateRange.endDate}
                    onChange={(e) => changeDateRange({ ...dateRange, endDate: e.target.value })}
                    className="flex-1 min-w-0 h-10 px-3 text-sm border border-neutral-300 rounded bg-white focus:outline-none focus:ring-2 focus:ring-teal-500 focus:border-teal-500"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-neutral-700 mb-1">
                  Status
                </label>
                <select
                  value={statusFilter || "All"}
                  onChange={(e) => {
                    const val = e.target.value;
                    setStatusFilter(val === "All" ? undefined : (val as "Active" | "Inactive"));
                    setCurrentPage(1);
                  }}
                  className="w-full h-10 px-3 text-sm border border-neutral-300 rounded focus:outline-none focus:ring-2 focus:ring-teal-500 focus:border-teal-500 bg-white">
                  <option value="All">All</option>
                  <option value="Active">Active</option>
                  <option value="Inactive">Inactive</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-neutral-700 mb-1">
                  Show
                </label>
                <select
                  value={entriesPerPage}
                  onChange={(e) => {
                    setEntriesPerPage(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="w-full h-10 px-3 text-sm border border-neutral-300 rounded focus:outline-none focus:ring-2 focus:ring-teal-500 focus:border-teal-500 bg-white">
                  <option value="10">10</option>
                  <option value="20">20</option>
                  <option value="50">50</option>
                  <option value="100">100</option>
                </select>
              </div>
              <div className="flex items-end sm:col-span-2 xl:col-span-1">
                <button
                  onClick={handleExport}
                  disabled={exporting}
                  className="w-full h-10 bg-teal-600 hover:bg-teal-700 text-white px-6 rounded text-sm font-medium disabled:opacity-60 disabled:cursor-not-allowed transition-colors flex items-center justify-center gap-2">
                  {exporting ? "Exporting..." : "Export"}
                  <svg
                    width="14"
                    height="14"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2">
                    <polyline points="6 9 12 15 18 9"></polyline>
                  </svg>
                </button>
              </div>
            </div>
          </div>

          {/* Search */}
          <div className="p-4 sm:p-6 border-b border-neutral-200">
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400 text-sm">
                Search:
              </span>
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setCurrentPage(1);
                }}
                className="w-full pl-14 pr-3 py-2 bg-neutral-100 border-none rounded text-sm focus:ring-1 focus:ring-teal-500"
                placeholder="Search by name, email, phone, or ref code..."
              />
            </div>
          </div>

          {/* Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-neutral-50 text-xs font-bold text-neutral-800">
                  <th
                    className="p-4 border border-neutral-200 cursor-pointer hover:bg-neutral-100 transition-colors"
                    onClick={() => handleSort("id")}>
                    <div className="flex items-center justify-between">
                      ID <SortIcon field="id" />
                    </div>
                  </th>
                  <th
                    className="p-4 border border-neutral-200 cursor-pointer hover:bg-neutral-100 transition-colors"
                    onClick={() => handleSort("name")}>
                    <div className="flex items-center justify-between">
                      Name <SortIcon field="name" />
                    </div>
                  </th>
                  <th
                    className="p-4 border border-neutral-200 cursor-pointer hover:bg-neutral-100 transition-colors"
                    onClick={() => handleSort("email")}>
                    <div className="flex items-center justify-between">
                      Email <SortIcon field="email" />
                    </div>
                  </th>
                  <th
                    className="p-4 border border-neutral-200 cursor-pointer hover:bg-neutral-100 transition-colors"
                    onClick={() => handleSort("phone")}>
                    <div className="flex items-center justify-between">
                      Phone <SortIcon field="phone" />
                    </div>
                  </th>
                  <th
                    className="p-4 border border-neutral-200 cursor-pointer hover:bg-neutral-100 transition-colors"
                    onClick={() => handleSort("registrationDate")}>
                    <div className="flex items-center justify-between">
                      Registration Date <SortIcon field="registrationDate" />
                    </div>
                  </th>
                  <th
                    className="p-4 border border-neutral-200 cursor-pointer hover:bg-neutral-100 transition-colors"
                    onClick={() => handleSort("status")}>
                    <div className="flex items-center justify-between">
                      Status <SortIcon field="status" />
                    </div>
                  </th>
                  <th className="p-4 border border-neutral-200">Ref Code</th>
                  <th
                    className="p-4 border border-neutral-200 cursor-pointer hover:bg-neutral-100 transition-colors"
                    onClick={() => handleSort("totalOrders")}>
                    <div className="flex items-center justify-between">
                      Total Orders <SortIcon field="totalOrders" />
                    </div>
                  </th>
                  <th
                    className="p-4 border border-neutral-200 cursor-pointer hover:bg-neutral-100 transition-colors"
                    onClick={() => handleSort("totalSpent")}>
                    <div className="flex items-center justify-between">
                      Total Spent <SortIcon field="totalSpent" />
                    </div>
                  </th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td
                      colSpan={9}
                      className="p-8 text-center text-neutral-400 border border-neutral-200">
                      Loading customers...
                    </td>
                  </tr>
                ) : error ? (
                  <tr>
                    <td
                      colSpan={9}
                      className="p-8 text-center text-red-600 border border-neutral-200">
                      {error}
                    </td>
                  </tr>
                ) : customers.length === 0 ? (
                  <tr>
                    <td
                      colSpan={9}
                      className="p-8 text-center text-neutral-400 border border-neutral-200">
                      No customers found.
                    </td>
                  </tr>
                ) : (
                  customers.map((customer) => (
                    <tr
                      key={customer._id}
                      className="hover:bg-neutral-50 transition-colors text-sm text-neutral-700">
                      <td className="p-4 border border-neutral-200">
                        {customer._id.slice(-6)}
                      </td>
                      <td className="p-4 border border-neutral-200">
                        {customer.name}
                      </td>
                      <td className="p-4 border border-neutral-200">
                        {customer.email}
                      </td>
                      <td className="p-4 border border-neutral-200">
                        {customer.phone}
                      </td>
                      <td className="p-4 border border-neutral-200">
                        {customer.registrationDate
                          ? new Date(customer.registrationDate).toLocaleString()
                          : "-"}
                      </td>
                      <td className="p-4 border border-neutral-200">
                        <span
                          className={`px-2 py-1 rounded text-xs font-medium ${customer.status === "Active"
                            ? "bg-green-100 text-green-800"
                            : "bg-red-100 text-red-800"
                            }`}>
                          {customer.status}
                        </span>
                      </td>
                      <td className="p-4 border border-neutral-200">
                        {customer.refCode}
                      </td>
                      <td className="p-4 border border-neutral-200">
                        {customer.totalOrders}
                      </td>
                      <td className="p-4 border border-neutral-200">
                        ₹{customer.totalSpent.toFixed(2)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          <div className="px-4 sm:px-6 py-3 border-t border-neutral-200 flex flex-col sm:flex-row items-center justify-between gap-3 sm:gap-0">
            <div className="text-xs sm:text-sm text-neutral-700">
              Showing {totalCustomers === 0 ? 0 : startIndex + 1} to{" "}
              {Math.min(startIndex + Number(entriesPerPage), totalCustomers)} of{" "}
              {totalCustomers} entries
            </div>
            <div className="flex items-center gap-2">
              <button
                aria-label="Previous page"
                onClick={() => setCurrentPage((prev) => Math.max(1, prev - 1))}
                disabled={currentPage === 1}
                className={`p-2 border border-teal-600 rounded ${currentPage === 1
                  ? "text-neutral-400 cursor-not-allowed bg-neutral-50"
                  : "text-teal-600 hover:bg-teal-50"
                  }`}>
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2">
                  <path d="M15 18L9 12L15 6"></path>
                </svg>
              </button>
              <span className="px-2 text-sm font-medium text-neutral-700">
                Page {currentPage} of {totalPages}
              </span>
              <button
                onClick={() =>
                  setCurrentPage((prev) => Math.min(totalPages, prev + 1))
                }
                aria-label="Next page"
                disabled={currentPage >= totalPages}
                className={`p-2 border border-teal-600 rounded ${currentPage >= totalPages
                  ? "text-neutral-400 cursor-not-allowed bg-neutral-50"
                  : "text-teal-600 hover:bg-teal-50"
                  }`}>
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2">
                  <path d="M9 18L15 12L9 6"></path>
                </svg>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
