import { useEffect, useState } from "react";
import {
  getAllCustomers,
  type Customer,
} from "../../../services/api/admin/adminCustomerService";

export type PickedCustomer = Pick<Customer, "_id" | "name" | "phone">;

interface CustomerPickerProps {
  selected: PickedCustomer[];
  onChange: (customers: PickedCustomer[]) => void;
  disabled?: boolean;
}

/** Search customers by name, phone or email and pick one or more of them */
export default function CustomerPicker({
  selected,
  onChange,
  disabled,
}: CustomerPickerProps) {
  const [search, setSearch] = useState("");
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let outdated = false;
    setLoading(true);
    // Wait until typing stops before asking the server
    const timer = setTimeout(async () => {
      try {
        const response = await getAllCustomers({
          // The server reads the search as a pattern, so "+91..." needs escaping
          search:
            search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&") || undefined,
          status: "Active",
          sortBy: "name",
          sortOrder: "asc",
          limit: 20,
        });
        if (outdated) return;
        setCustomers(response.success ? response.data : []);
        setError(response.success ? "" : "Failed to load customers");
      } catch {
        if (outdated) return;
        setCustomers([]);
        setError("Failed to load customers. Please try again.");
      } finally {
        if (!outdated) setLoading(false);
      }
    }, 300);
    return () => {
      outdated = true;
      clearTimeout(timer);
    };
  }, [search]);

  const isSelected = (id: string) => selected.some((c) => c._id === id);

  const toggle = ({ _id, name, phone }: PickedCustomer) =>
    onChange(
      isSelected(_id)
        ? selected.filter((c) => c._id !== _id)
        : [...selected, { _id, name, phone }]
    );

  return (
    <div>
      <label
        htmlFor="coupon-customer-search"
        className="block text-sm font-medium text-neutral-700 mb-2">
        Select Users <span className="text-red-500">*</span>
        <span className="ml-2 font-normal text-neutral-500">
          {selected.length} selected
        </span>
      </label>

      {selected.length > 0 && (
        <div className="flex flex-wrap gap-2 mb-2">
          {selected.map((customer) => (
            <span
              key={customer._id}
              className="inline-flex items-center gap-1 pl-3 pr-1 py-1 rounded-full bg-teal-100 text-teal-800 text-xs font-medium">
              {customer.name || customer.phone}
              <button
                type="button"
                onClick={() => toggle(customer)}
                disabled={disabled}
                aria-label={`Remove ${customer.name || customer.phone}`}
                className="w-5 h-5 rounded-full hover:bg-teal-200 leading-none">
                ×
              </button>
            </span>
          ))}
        </div>
      )}

      <input
        id="coupon-customer-search"
        type="text"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        // Enter would submit the coupon form
        onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
        placeholder="Search by name, phone or email"
        disabled={disabled}
        autoComplete="off"
        className="w-full px-3 py-2 border border-neutral-300 rounded-t focus:ring-2 focus:ring-teal-500 focus:border-teal-500 outline-none"
      />
      <div className="max-h-56 overflow-y-auto border border-t-0 border-neutral-300 rounded-b divide-y divide-neutral-100">
        {loading ? (
          <p className="p-3 text-sm text-neutral-500">Loading users...</p>
        ) : error ? (
          <p className="p-3 text-sm text-red-600">{error}</p>
        ) : customers.length === 0 ? (
          <p className="p-3 text-sm text-neutral-500">No users found</p>
        ) : (
          customers.map((customer) => (
            <label
              key={customer._id}
              className="flex items-center gap-3 px-3 py-2 text-sm cursor-pointer hover:bg-neutral-50">
              <input
                type="checkbox"
                checked={isSelected(customer._id)}
                onChange={() => toggle(customer)}
                disabled={disabled}
                className="rounded border-neutral-300 text-teal-600 focus:ring-teal-500"
              />
              <span className="font-medium text-neutral-800">
                {customer.name || "No name"}
              </span>
              <span className="text-neutral-500">{customer.phone}</span>
            </label>
          ))
        )}
      </div>
      <p className="mt-1 text-xs text-neutral-500">
        Up to 20 users are listed. Search to find others.
      </p>
    </div>
  );
}
