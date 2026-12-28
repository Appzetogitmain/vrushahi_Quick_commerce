import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useJsApiLoader } from "@react-google-maps/api";
import { useAuth } from "../context/AuthContext";
import { useLocation } from "../hooks/useLocation";
import { Address, getAddresses, updateAddress } from "../services/api/customerAddressService";
import { GOOGLE_MAPS_LOADER_OPTIONS } from "../utils/googleMapsLoader";

const ICONS: Record<Address["type"], string> = { Home: "🏠", Work: "🏢", Hotel: "🏨", Other: "📍" };

const toText = (addr: Address) =>
  [addr.address, addr.city, [addr.state, addr.pincode].filter(Boolean).join(" ")].filter(Boolean).join(", ");

/** The current location and the customer's saved addresses, to deliver to one of them with a tap */
export default function SavedAddressPicker({ onSelected }: { onSelected: () => void }) {
  const { user, isAuthenticated } = useAuth();
  const { location, updateLocation } = useLocation();
  const { isLoaded } = useJsApiLoader(GOOGLE_MAPS_LOADER_OPTIONS);
  const navigate = useNavigate();
  const isCustomer = isAuthenticated && user?.userType === "Customer";

  const [addresses, setAddresses] = useState<Address[]>([]);
  const [loading, setLoading] = useState(isCustomer);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!isCustomer) return;
    let cancelled = false;
    setLoading(true);
    getAddresses()
      .then((res) => {
        if (!cancelled && res.success && Array.isArray(res.data)) setAddresses(res.data);
      })
      .catch(() => {
        if (!cancelled) setError("Could not load your saved addresses.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isCustomer]);

  /** Addresses saved without the map have no coordinates (0,0), so look them up */
  const getCoordinates = async (addr: Address) => {
    if (addr.latitude && addr.longitude) return { latitude: addr.latitude, longitude: addr.longitude };
    if (!isLoaded) return null;
    try {
      const { results } = await new google.maps.Geocoder().geocode({ address: toText(addr) });
      const point = results[0]?.geometry?.location;
      return point ? { latitude: point.lat(), longitude: point.lng() } : null;
    } catch {
      return null;
    }
  };

  const handleSelect = async (addr: Address) => {
    if (busyId || !addr._id) return;
    setBusyId(addr._id);
    setError("");
    try {
      const coordinates = await getCoordinates(addr);
      if (!coordinates) {
        setError("Could not find this address on the map. Please edit it in your address book.");
        return;
      }
      // Checkout starts with the default address, and saving an address makes it the default
      if (!addr.isDefault || !addr.latitude || !addr.longitude) {
        const { fullName, phone, address, city, state, pincode, landmark, type } = addr;
        await updateAddress(addr._id, { fullName, phone, address, city, state, pincode, landmark, type, ...coordinates });
      }
      await updateLocation({
        ...coordinates,
        address: toText(addr),
        city: addr.city,
        state: addr.state,
        pincode: addr.pincode,
      });
      onSelected();
    } catch {
      setError("Could not select this address. Please try again.");
    } finally {
      setBusyId(null);
    }
  };

  const isCurrent = (addr: Address) =>
    !!location && location.latitude === addr.latitude && location.longitude === addr.longitude && location.address === toText(addr);
  const showCurrent = !!location?.address && !addresses.some(isCurrent);

  if (!isCustomer && !showCurrent) return null;

  return (
    <div className="mb-5 text-left">
      {showCurrent && (
        <div className="mb-4">
          <p className="text-xs font-bold text-neutral-500 mb-2">Current location</p>
          <div className="flex items-start gap-3 p-3 rounded-lg border border-orange-300 bg-orange-50">
            <span aria-hidden="true">📍</span>
            <p className="text-xs text-neutral-700 line-clamp-2">{location?.address}</p>
          </div>
        </div>
      )}

      {isCustomer && (
        <>
          <div className="flex items-center justify-between mb-2">
            <p className="text-xs font-bold text-neutral-500">Saved addresses</p>
            <button
              type="button"
              onClick={() => {
                onSelected();
                navigate("/checkout/address", { state: { isNew: true, fromAddressBook: true } });
              }}
              className="text-xs font-bold text-orange-600 hover:underline">
              + Add new
            </button>
          </div>

          {loading ? (
            <p className="text-xs text-neutral-500 py-2">Loading addresses...</p>
          ) : addresses.length === 0 ? (
            !error && <p className="text-xs text-neutral-500 py-2">No saved addresses yet.</p>
          ) : (
            <div className="space-y-2 max-h-52 overflow-y-auto">
              {addresses.map((addr) => (
                <button
                  key={addr._id}
                  type="button"
                  onClick={() => handleSelect(addr)}
                  disabled={!!busyId}
                  className={`w-full flex items-start gap-3 p-3 rounded-lg border text-left transition-colors disabled:opacity-60 ${
                    isCurrent(addr) ? "border-orange-300 bg-orange-50" : "border-neutral-200 hover:bg-neutral-50"
                  }`}>
                  <span aria-hidden="true">{ICONS[addr.type] || "📍"}</span>
                  <span className="flex-1 min-w-0">
                    <span className="flex items-center gap-2 text-sm font-bold text-neutral-900">
                      {addr.type}
                      {isCurrent(addr) && <span className="text-[10px] font-bold text-orange-600">Current</span>}
                    </span>
                    <span className="block text-xs text-neutral-600 line-clamp-2">{toText(addr)}</span>
                  </span>
                  {busyId === addr._id && <span className="text-xs text-neutral-500">Setting...</span>}
                </button>
              ))}
            </div>
          )}
          {error && <p className="text-xs text-red-600 mt-2">{error}</p>}
        </>
      )}
    </div>
  );
}
