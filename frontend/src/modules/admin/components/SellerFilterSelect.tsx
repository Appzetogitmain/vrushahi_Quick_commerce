import { useEffect, useState } from "react";
import { getAllSellers, type Seller } from "../../../services/api/sellerService";

interface SellerFilterSelectProps {
  /** Seller id; empty for all sellers */
  value: string;
  onChange: (sellerId: string) => void;
  className?: string;
}

/** Dropdown with every seller, for filtering admin lists */
export default function SellerFilterSelect({ value, onChange, className }: SellerFilterSelectProps) {
  const [sellers, setSellers] = useState<Seller[]>([]);

  useEffect(() => {
    getAllSellers()
      .then((response) => {
        if (!response.success) return;
        setSellers(
          [...response.data].sort((a, b) => (a.storeName || "").localeCompare(b.storeName || ""))
        );
      })
      .catch((err) => console.error("Error fetching sellers:", err));
  }, []);

  return (
    <select
      aria-label="Filter by seller"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={className}>
      <option value="">All Sellers</option>
      {sellers.map((s) => (
        <option key={s._id} value={s._id}>
          {s.storeName} ({s.sellerName}){s.status !== "Approved" ? ` - ${s.status}` : ""}
        </option>
      ))}
    </select>
  );
}
