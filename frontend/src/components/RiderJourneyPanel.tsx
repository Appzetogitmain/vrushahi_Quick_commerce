import { useEffect, useMemo, useRef, useState } from 'react';
import GoogleMapsTracking from './GoogleMapsTracking';
import { useDeliveryTracking } from '../hooks/useDeliveryTracking';

export interface RiderJourney {
  status: string;
  rider: { name: string; mobile?: string; vehicleNumber?: string } | null;
  assignedAt?: string;
  deliveredAt?: string;
  pickups: Array<{
    sellerId: string;
    storeName: string;
    latitude: number;
    longitude: number;
    arrivedAt?: string;
    pickedUpAt?: string;
  }>;
  customer: { latitude: number; longitude: number } | null;
}

interface RiderJourneyPanelProps {
  orderId: string;
  /** null until a rider is assigned */
  journey?: RiderJourney | null;
  /** Called when something changed, so the page can reload the order */
  onChange: () => void;
}

const FINISHED = ['Delivered', 'Cancelled', 'Rejected', 'Returned'];
const LIVE_WITHIN_MS = 60000; // older than this is shown as "last seen", not live
const ROUTE_REFRESH_MS = 30000; // each recalculation is a paid Google Maps request

const time = (value?: string) =>
  value ? new Date(value).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';

const ago = (ms: number) => {
  const minutes = Math.floor(ms / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min ago`;
};

/** Latest of the times, or undefined while any is still missing */
const whenAllDone = (times: Array<string | undefined>) =>
  times.length > 0 && times.every(Boolean) ? (times as string[]).slice().sort().pop() : undefined;

/** Rider details, live map and delivery progress, for the seller and admin order pages */
export default function RiderJourneyPanel({ orderId, journey, onChange }: RiderJourneyPanelProps) {
  const finished = !!journey && FINISHED.includes(journey.status);
  const { deliveryLocation, storeEta, eta, lastUpdate, changes } = useDeliveryTracking(
    finished ? undefined : orderId,
  );
  const [routeInfo, setRouteInfo] = useState<{ duration: string; distance: string } | null>(null);
  const [now, setNow] = useState(Date.now());

  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  useEffect(() => {
    if (changes > 0) onChangeRef.current();
  }, [changes]);

  useEffect(() => {
    if (finished) return;
    const timer = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(timer);
  }, [finished]);

  const pickups = useMemo(() => journey?.pickups || [], [journey]);
  const arrivedAt = whenAllDone(pickups.map((p) => p.arrivedAt));
  const pickedUpAt = whenAllDone(pickups.map((p) => p.pickedUpAt));
  const pickedUp = !!pickedUpAt || journey?.status === 'Out for Delivery' || journey?.status === 'Delivered';

  const nextStore = pickups.find((p) => !p.pickedUpAt);
  const stores = useMemo(
    () => pickups.map((p) => ({ lat: p.latitude, lng: p.longitude, name: p.storeName })),
    [pickups],
  );
  const customer = useMemo(
    () => ({ lat: journey?.customer?.latitude || 0, lng: journey?.customer?.longitude || 0 }),
    [journey],
  );
  const destination = useMemo(() => {
    if (pickedUp) return customer.lat ? customer : undefined;
    return nextStore ? { lat: nextStore.latitude, lng: nextStore.longitude } : undefined;
  }, [pickedUp, customer, nextStore]);

  if (!journey?.rider) return null;

  const { rider } = journey;
  const delivered = journey.status === 'Delivered';
  const steps = [
    { label: 'Rider assigned', done: true, at: journey.assignedAt },
    { label: 'On the way to pickup', done: !!arrivedAt || pickedUp },
    { label: 'Reached pickup location', done: !!arrivedAt || pickedUp, at: arrivedAt },
    { label: 'Parcel picked up', done: pickedUp, at: pickedUpAt },
    { label: 'On the way to customer', done: delivered },
    { label: 'Delivered', done: delivered, at: journey.deliveredAt },
  ];
  // Between arriving and the handover, the pickup is what everyone waits for
  const currentIndex = finished ? -1 : steps.findIndex((step) => !step.done);

  const age = lastUpdate ? Math.max(0, now - new Date(lastUpdate).getTime()) : null;
  const isLive = age !== null && age < LIVE_WITHIN_MS;
  const fallbackEta = pickedUp ? eta : storeEta;
  const arrival = routeInfo?.duration || (fallbackEta ? `${fallbackEta} min` : '');
  const waitingAtStore = !pickedUp && !!arrivedAt;

  return (
    <div className="bg-white mb-6 rounded-lg shadow-sm border border-neutral-200 overflow-hidden print:hidden">
      <div className="px-4 sm:px-6 py-4 border-b border-neutral-200 flex flex-wrap items-center gap-3">
        <div className="flex-1 min-w-[160px]">
          <h2 className="text-base sm:text-lg font-semibold text-neutral-900">Rider Tracking</h2>
          <p className="text-sm text-neutral-600 break-words">
            {rider.name}
            {rider.vehicleNumber && ` · ${rider.vehicleNumber}`}
          </p>
        </div>
        {rider.mobile && !finished && (
          <a
            href={`tel:${rider.mobile}`}
            className="px-4 py-2 text-sm font-medium text-white bg-teal-600 hover:bg-teal-700 rounded-lg"
          >
            Call {rider.mobile}
          </a>
        )}
      </div>

      {!finished && (
        <div className="px-4 sm:px-6 pt-4">
          <div className="flex flex-wrap justify-between gap-2 text-sm">
            <span className="font-medium text-neutral-900">
              {waitingAtStore
                ? 'Rider is at the store'
                : deliveryLocation && arrival
                  ? `Reaches the ${pickedUp ? 'customer' : 'store'} in about ${arrival}`
                  : 'Waiting for the rider’s location'}
            </span>
            {age !== null && (
              <span className={isLive ? 'text-green-700' : 'text-amber-700'}>
                {isLive ? 'Live' : `Last location ${ago(age)}`}
              </span>
            )}
          </div>
          {deliveryLocation && (
            <div className="-mx-4">
              <GoogleMapsTracking
                sellerLocations={stores}
                customerLocation={customer}
                deliveryLocation={deliveryLocation}
                isTracking={isLive}
                showRoute={!!destination && !waitingAtStore}
                routeOrigin={deliveryLocation}
                routeDestination={destination}
                destinationName={pickedUp ? 'customer' : nextStore?.storeName}
                onRouteInfoUpdate={setRouteInfo}
                lastUpdate={lastUpdate}
                routeRefreshMs={ROUTE_REFRESH_MS}
              />
            </div>
          )}
        </div>
      )}

      <ol className="px-4 sm:px-6 py-4 space-y-3">
        {steps.map((step, index) => (
          <li key={step.label} className="flex items-center gap-3 text-sm">
            <span
              className={`w-5 h-5 rounded-full flex items-center justify-center text-[11px] flex-shrink-0 ${
                step.done
                  ? 'bg-teal-600 text-white'
                  : index === currentIndex
                    ? 'border-2 border-teal-600'
                    : 'border-2 border-neutral-300'
              }`}
            >
              {step.done && '✓'}
            </span>
            <span
              className={`flex-1 ${
                index === currentIndex ? 'font-semibold text-teal-700' : step.done ? 'text-neutral-900' : 'text-neutral-500'
              }`}
            >
              {step.label}
            </span>
            <span className="text-neutral-500">{time(step.at)}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}
