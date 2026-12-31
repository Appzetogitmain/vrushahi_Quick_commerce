import { createContext, useContext, useState, ReactNode, useEffect, useRef } from 'react';
import { metersBetween } from '../../../utils/mapRoute';
import { updateStatus, getDeliveryProfile, updateGeneralLocation, getSellersInRadius } from '../../../services/api/delivery/deliveryService';

interface SellerInRange {
  _id: string;
  storeName: string;
  address: string;
  serviceRadiusKm: number;
  distanceFromDeliveryBoy: number;
}

interface DeliveryStatusContextType {
  isOnline: boolean;
  setIsOnline: (status: boolean) => void;
  toggleStatus: () => Promise<void>;
  currentLocation: { latitude: number; longitude: number } | null;
  sellersInRangeCount: number;
  sellersInRange: SellerInRange[];
  locationError: string | null;
  isLoadingSellers: boolean;
}

const DeliveryStatusContext = createContext<DeliveryStatusContextType | undefined>(undefined);

export function DeliveryStatusProvider({ children }: { children: ReactNode }) {
  const [isOnline, setIsOnlineLocal] = useState(false);
  const [currentLocation, setCurrentLocation] = useState<{ latitude: number; longitude: number } | null>(null);
  const [sellersInRangeCount, setSellersInRangeCount] = useState(0);
  const [sellersInRange, setSellersInRange] = useState<SellerInRange[]>([]);
  const [isLoadingSellers, setIsLoadingSellers] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);
  const watchIdRef = useRef<number | null>(null);
  const lastUpdateTimeRef = useRef<number>(0);
  const lastCoordsRef = useRef<{ latitude: number; longitude: number } | null>(null);
  const lastSentRef = useRef<{ time: number; coords: { lat: number; lng: number } | null }>({ time: 0, coords: null });
  const refreshIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const LOCATION_SYNC_MS = 30000;
  // While moving, customers following their order need the position more often
  const MOVING_SYNC_MS = 10000;
  const MOVED_METERS = 20;

  // Fetch initial status
  useEffect(() => {
    const fetchStatus = async () => {
      try {
        const profile = await getDeliveryProfile();
        setIsOnlineLocal(profile.isOnline || false);
      } catch (error) {
        console.error("Failed to fetch initial status", error);
      }
    };
    fetchStatus();
  }, []);

  // Location Tracking Logic
  useEffect(() => {
    if (isOnline) {
      startTracking();
    } else {
      stopTracking();
    }

    return () => stopTracking();
  }, [isOnline]);

  const startTracking = () => {
    if (!navigator.geolocation) {
      setLocationError("Geolocation is not supported by your browser");
      return;
    }

    setLocationError(null);
    stopTracking();
    lastUpdateTimeRef.current = 0;

    // Show the count right away from the last saved location, without
    // waiting for the first GPS fix.
    refreshSellers();

    // watchPosition only fires when the phone moves, so a rider standing at a
    // shop would never refresh. Sync on a timer as well.
    refreshIntervalRef.current = setInterval(() => {
      syncLocation();
    }, LOCATION_SYNC_MS);

    watchIdRef.current = navigator.geolocation.watchPosition(
      handleLocationUpdate,
      handleLocationError,
      {
        enableHighAccuracy: true,
        maximumAge: 0, // Force fresh GPS data
        timeout: 15000,
      }
    );
  };

  const stopTracking = () => {
    if (watchIdRef.current !== null) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    if (refreshIntervalRef.current !== null) {
      clearInterval(refreshIntervalRef.current);
      refreshIntervalRef.current = null;
    }
  };

  // Fetch sellers whose service radius covers the rider. Without coordinates
  // the server uses the rider's last saved location.
  const refreshSellers = async (coords?: { latitude: number; longitude: number }) => {
    try {
      setIsLoadingSellers(true);
      const data = await getSellersInRadius(coords?.latitude, coords?.longitude);
      setSellersInRangeCount(data?.count || 0);
      setSellersInRange(data?.sellers || []);
    } catch (error) {
      console.error("Failed to fetch sellers in radius", error);
    } finally {
      setIsLoadingSellers(false);
    }
  };

  // Save the latest GPS position to the server and refresh the seller count.
  const syncLocation = async () => {
    const coords = lastCoordsRef.current;
    lastUpdateTimeRef.current = Date.now();

    if (coords) {
      lastSentRef.current = { time: Date.now(), coords: { lat: coords.latitude, lng: coords.longitude } };
      try {
        await updateGeneralLocation(coords.latitude, coords.longitude);
      } catch (error) {
        // Keep going: the seller count can still be worked out from coords
        console.error("Failed to update location", error);
      }
    }
    await refreshSellers(coords || undefined);
  };

  const handleLocationUpdate = (position: GeolocationPosition) => {
    const { latitude, longitude } = position.coords;
    setCurrentLocation({ latitude, longitude });
    lastCoordsRef.current = { latitude, longitude };

    // Battery optimization: the timer syncs every 30 seconds; only sync from
    // here on the first fix, or if the timer has fallen behind.
    if (Date.now() - lastUpdateTimeRef.current > LOCATION_SYNC_MS) {
      syncLocation();
      return;
    }

    const lastSent = lastSentRef.current;
    const here = { lat: latitude, lng: longitude };
    if (
      Date.now() - lastSent.time >= MOVING_SYNC_MS &&
      (!lastSent.coords || metersBetween(lastSent.coords, here) >= MOVED_METERS)
    ) {
      lastSentRef.current = { time: Date.now(), coords: here };
      updateGeneralLocation(latitude, longitude).catch((error) => console.error("Failed to update location", error));
    }
  };

  const handleLocationError = (error: GeolocationPositionError) => {
    let message = "An unknown error occurred with location services";
    switch (error.code) {
      case error.PERMISSION_DENIED: {
        const isIOS = /iPhone|iPad|iPod/i.test(navigator.userAgent);
        if (isIOS) {
          message = "Location permission denied. Please go to Settings -> Apps -> vrumarket -> Location -> Allow.";
        } else {
          message = "Location permission denied. Please go to Settings -> Apps -> vrumarket -> Location -> Allow.";
        }
        break;
      }
      case error.POSITION_UNAVAILABLE:
        message = "Location information is unavailable.";
        break;
      case error.TIMEOUT:
        message = "The request to get user location timed out.";
        break;
    }
    setLocationError(message);
    console.error("Location error:", error);
  };

  const toggleStatus = async () => {
    const newStatus = !isOnline;
    // Optimistic update
    setIsOnlineLocal(newStatus);
    try {
      await updateStatus(newStatus);
    } catch (error) {
      console.error("Failed to update status", error);
      // Revert on failure
      setIsOnlineLocal(!newStatus);
    }
  };

  const setIsOnline = (status: boolean) => {
    // Direct setting if needed, but prefer toggleStatus for API sync
    setIsOnlineLocal(status);
    updateStatus(status).catch(err => console.error(err));
  };

  return (
    <DeliveryStatusContext.Provider value={{
      isOnline,
      setIsOnline,
      toggleStatus,
      currentLocation,
      sellersInRangeCount,
      sellersInRange,
      locationError,
      isLoadingSellers
    }}>
      {children}
    </DeliveryStatusContext.Provider>
  );
}

export function useDeliveryStatus() {
  const context = useContext(DeliveryStatusContext);
  if (context === undefined) {
    throw new Error('useDeliveryStatus must be used within a DeliveryStatusProvider');
  }
  return context;
}

