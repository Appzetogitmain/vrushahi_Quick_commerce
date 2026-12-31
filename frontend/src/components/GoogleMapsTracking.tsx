import { useCallback, useMemo, useRef, useEffect, useState } from 'react'
// @ts-ignore - @react-google-maps/api types may not be available
import { GoogleMap, useJsApiLoader, Marker, Polyline } from '@react-google-maps/api'
import { motion } from 'framer-motion'
import { GOOGLE_MAPS_LOADER_OPTIONS } from '../utils/googleMapsLoader';
import { isValidPoint, metersBetween, routeAhead } from '../utils/mapRoute';

const RIDER_ICON_URL = '/assets/deliveryboy/riderMarker.png';
const FRESH_LOCATION_MS = 60000; // older than this is not shown as live
const MIN_ROUTE_INTERVAL_MS = 5000;
const OFF_ROUTE_METERS = 60; // the rider took another road: get a new route
const OFF_ROUTE_INTERVAL_MS = 10000;
const ANIMATION_MS = 3800; // slightly less than the 4 s between live positions
const ANIMATION_FRAME_MS = 60;
const JUMP_METERS = 1000; // too far to be a move between two positions
const MIN_VIEW_DEGREES = 0.0015; // about 150 m around the points, so the map is never too close
const DEFAULT_CENTER = { lat: 20.5937, lng: 78.9629 }; // India, until a location is known

const emojiIcon = (emoji: string) =>
    `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><text x="8" y="32" font-size="32">${emoji}</text></svg>`)}`;

/** Keeps the same object until its values change, so passing a new one on each render is fine */
function useSameValue<T>(value: T): T {
    const ref = useRef(value);
    if (JSON.stringify(ref.current) !== JSON.stringify(value)) ref.current = value;
    return ref.current;
}

interface Location {
    lat: number
    lng: number
    name?: string
}

interface GoogleMapsTrackingProps {
    storeLocation?: Location
    sellerLocations?: Location[]
    customerLocation: Location
    deliveryLocation?: Location
    isTracking: boolean
    showRoute?: boolean // Whether to show actual route using Directions API
    routeOrigin?: Location // Origin for route (delivery partner location)
    routeDestination?: Location // Destination for route (seller shop or customer)
    routeWaypoints?: Location[] // Intermediate waypoints for the route
    destinationName?: string // Name of the destination for the overlay
    onRouteInfoUpdate?: (info: {
        distance: string;
        duration: string;
        durationValue: number; // raw seconds
        distanceValue: number; // raw meters
    } | null) => void
    lastUpdate?: Date | null // Last location update timestamp
    routeRefreshMs?: number // While the rider follows the route, recalculate it at most this often
    className?: string // Spacing around the map
}

const MAP_OPTIONS = {
    disableDefaultUI: true,
    styles: [{ featureType: 'poi', elementType: 'labels', stylers: [{ visibility: 'off' }] }],
}
const ROUTE_LINE = { strokeColor: '#2563eb', strokeWeight: 6, strokeOpacity: 0.9 }
const STRAIGHT_LINE = { strokeColor: '#ef4444', strokeWeight: 4, strokeOpacity: 0.7, geodesic: true }

const mapContainerStyle = {
    width: '100%',
    height: '22rem'
}

export default function GoogleMapsTracking({
    storeLocation: storeLocationProp,
    sellerLocations: sellerLocationsProp,
    customerLocation: customerLocationProp,
    deliveryLocation: deliveryLocationProp,
    isTracking,
    showRoute: showRouteProp = false,
    routeOrigin: routeOriginProp,
    routeDestination: routeDestinationProp,
    routeWaypoints: routeWaypointsProp,
    destinationName,
    onRouteInfoUpdate,
    lastUpdate,
    routeRefreshMs = 0,
    className = 'mx-4 mt-4'
}: GoogleMapsTrackingProps) {
    const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY
    // A place without a saved location (0,0) must never reach the map
    const allSellers = useSameValue(
        [storeLocationProp, ...(sellerLocationsProp || [])].filter(isValidPoint) as Location[]
    );
    const customerLocation = useSameValue(isValidPoint(customerLocationProp) ? customerLocationProp : undefined);
    const deliveryLocation = useSameValue(isValidPoint(deliveryLocationProp) ? deliveryLocationProp : undefined);
    const routeOrigin = useSameValue(isValidPoint(routeOriginProp) ? routeOriginProp : undefined);
    const routeDestination = useSameValue(isValidPoint(routeDestinationProp) ? routeDestinationProp : undefined);
    const routeWaypoints = useSameValue((routeWaypointsProp || []).filter(isValidPoint));
    const showRoute = showRouteProp && !!routeOrigin && !!routeDestination;

    const [map, setMap] = useState<any>(null)
    const directionsServiceRef = useRef<any>(null)
    // The last route asked for; stops is the destination and waypoints
    const lastRouteCalcRef = useRef<{ time: number, stops: string }>({ time: 0, stops: '' })
    const [route, setRoute] = useState<{ stops: string, path: Location[] } | null>(null)
    const [userHasInteracted, setUserHasInteracted] = useState<boolean>(false)
    const [isFullScreen, setIsFullScreen] = useState<boolean>(false)
    const [routeInfo, setRouteInfo] = useState<{
        distance: string;
        duration: string;
        durationValue: number;
        distanceValue: number;
    } | null>(null)
    const [routeError, setRouteError] = useState<string | null>(null)
    const [locationAgeMs, setLocationAgeMs] = useState(0)

    // Know when the shown location is old, so it is not presented as live
    useEffect(() => {
        if (!lastUpdate) return;

        const checkGPS = () => {
            setLocationAgeMs(Date.now() - new Date(lastUpdate).getTime());
        };

        const interval = setInterval(checkGPS, 10000); // Check every 10 seconds
        checkGPS(); // Initial check

        return () => clearInterval(interval);
    }, [lastUpdate]);

    // Sync routeInfo with parent
    useEffect(() => {
        if (onRouteInfoUpdate) {
            onRouteInfoUpdate(routeInfo);
        }
    }, [routeInfo, onRouteInfoUpdate]);

    const { isLoaded, loadError } = useJsApiLoader(GOOGLE_MAPS_LOADER_OPTIONS)

    // Only for the initial load; the map is fitted to the locations after that
    const [initialCenter] = useState(deliveryLocation || customerLocation || allSellers[0] || DEFAULT_CENTER);

    const stops = JSON.stringify([routeDestination, routeWaypoints]);
    const routePath = showRoute && route?.stops === stops ? route.path : null;

    // Keep the rider and everything still ahead in view, until the user moves the map
    useEffect(() => {
        if (!map || userHasInteracted) return;

        if (deliveryLocation && isFullScreen) {
            map.panTo(deliveryLocation);
            map.setZoom(17);
            return;
        }

        const points: Location[] = deliveryLocation ? [deliveryLocation] : [];
        if (showRoute) {
            points.push(routeOrigin!, routeDestination!, ...routeWaypoints);
            if (routePath) points.push(...routeAhead(routePath, routeOrigin!).path);
        } else {
            points.push(...allSellers);
            if (customerLocation) points.push(customerLocation);
        }
        if (points.length === 0) return;

        const bounds = new window.google.maps.LatLngBounds();
        points.forEach((point) => {
            bounds.extend({ lat: point.lat - MIN_VIEW_DEGREES, lng: point.lng - MIN_VIEW_DEGREES });
            bounds.extend({ lat: point.lat + MIN_VIEW_DEGREES, lng: point.lng + MIN_VIEW_DEGREES });
        });
        map.fitBounds(bounds, 40);
    }, [map, deliveryLocation, showRoute, routeOrigin, routeDestination, routeWaypoints, routePath, allSellers, customerLocation, userHasInteracted, isFullScreen]);

    // Also follows the rider again
    const handleRecenter = () => setUserHasInteracted(false);

    const toggleFullScreen = () => {
        setIsFullScreen(!isFullScreen);
        setUserHasInteracted(false);
    };

    const onLoad = useCallback((loadedMap: any) => {
        // A zoom counts as the user's only right after a gesture: fitting the map changes it too
        let lastGestureAt = 0;
        const onGesture = () => { lastGestureAt = Date.now(); };
        const div: HTMLElement = loadedMap.getDiv();
        for (const event of ['wheel', 'dblclick', 'touchmove']) {
            div.addEventListener(event, onGesture, { passive: true, capture: true });
        }
        loadedMap.addListener('dragstart', () => setUserHasInteracted(true));
        loadedMap.addListener('zoom_changed', () => {
            if (Date.now() - lastGestureAt < 1000) setUserHasInteracted(true);
        });
        setMap(loadedMap);
    }, [])

    // Calculate and display route using Google Directions Service
    const calculateRoute = useCallback((origin: Location, destination: Location, waypoints: Location[], forStops: string) => {
        lastRouteCalcRef.current = { time: Date.now(), stops: forStops }

        if (!directionsServiceRef.current) {
            directionsServiceRef.current = new window.google.maps.DirectionsService()
        }

        // Prepare waypoints
        const googleWaypoints = waypoints.map(wp => ({
            location: new window.google.maps.LatLng(wp.lat, wp.lng),
            stopover: true
        }));

        // Calculate route
        directionsServiceRef.current.route(
            {
                origin: origin,
                destination: destination,
                waypoints: googleWaypoints,
                travelMode: window.google.maps.TravelMode.DRIVING,
                drivingOptions: {
                    departureTime: new Date(),
                    trafficModel: 'bestguess'
                },
                optimizeWaypoints: waypoints.length > 1,
            },
            (result: any, status: any) => {
                // The rider has another stop by now
                if (lastRouteCalcRef.current.stops !== forStops) return
                if (status === 'OK' && result.routes && result.routes[0]) {
                    setRouteError(null)
                    // Extract route information
                    const route = result.routes[0]
                    if (route.legs && route.legs.length > 0) {
                        let totalDistance = 0
                        let totalDurationSeconds = 0

                        route.legs.forEach((leg: any) => {
                            totalDistance += leg.distance?.value || 0
                            totalDurationSeconds += leg.duration?.value || 0
                        })

                        // Add 2-minute buffer (120 seconds) as requested
                        totalDurationSeconds += 120

                        const formatDuration = (seconds: number) => {
                            if (seconds < 60) return `${Math.ceil(seconds)} sec`
                            const mins = Math.ceil(seconds / 60)
                            if (mins < 60) return `${mins} mins`
                            const hours = Math.floor(mins / 60)
                            const remainingMins = mins % 60
                            return `${hours}h ${remainingMins}m`
                        }

                        const formatDistance = (meters: number) => {
                            if (meters < 1000) return `${meters}m`
                            return `${(meters / 1000).toFixed(1)} km`
                        }

                        setRouteInfo({
                            distance: formatDistance(totalDistance),
                            duration: formatDuration(totalDurationSeconds),
                            durationValue: totalDurationSeconds,
                            distanceValue: totalDistance,
                        })
                    }

                    // Every bend of the road, for a line that follows it exactly
                    setRoute({
                        stops: forStops,
                        path: route.legs.flatMap((leg: any) =>
                            leg.steps.flatMap((step: any) => step.path.map((p: any) => ({ lat: p.lat(), lng: p.lng() })))
                        ),
                    });
                } else {
                    console.error('❌ Directions request failed:', status, { origin, destination })
                    setRouteInfo(null)
                    setRoute(null)

                    // Fallback to straight line if route fails
                    if (status === 'ZERO_RESULTS') {
                        setRouteError('No road route found. Showing straight line.')
                    } else if (status === 'OVER_QUERY_LIMIT') {
                        setRouteError('Map service busy. Showing straight line.')
                    } else {
                        setRouteError('Navigation error. Showing straight line.')
                    }
                }
            }
        )
    }, [])

    // Get a route when there is none to these stops, the rider left it, or it is getting old
    useEffect(() => {
        if (!map) return
        if (!showRoute) {
            lastRouteCalcRef.current = { time: 0, stops: '' }
            setRoute(null)
            setRouteInfo(null)
            setRouteError(null)
            return
        }
        const last = lastRouteCalcRef.current
        const elapsed = Date.now() - last.time
        if (last.stops === stops) {
            const offRoute = !!routePath && routeAhead(routePath, routeOrigin!).offRouteMeters > OFF_ROUTE_METERS
            const wait = Math.max(MIN_ROUTE_INTERVAL_MS, routeRefreshMs)
            if (elapsed < (offRoute ? Math.min(wait, OFF_ROUTE_INTERVAL_MS) : wait)) return
        }
        calculateRoute(routeOrigin!, routeDestination!, routeWaypoints, stops)
        // routePath is left out: a new route must not ask for the next one
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [map, showRoute, routeOrigin, routeDestination, routeWaypoints, stops, routeRefreshMs, calculateRoute])

    // Interpolation State
    const [animatedDeliveryLocation, setAnimatedDeliveryLocation] = useState<Location | undefined>(deliveryLocation);
    const animationRef = useRef<number>();
    const lastDeliveryLocationRef = useRef<Location | undefined>(deliveryLocation);

    // Animation Logic
    useEffect(() => {
        if (!deliveryLocation) return;

        // If no previous location, snap to current (initial load)
        if (!lastDeliveryLocationRef.current) {
            setAnimatedDeliveryLocation(deliveryLocation);
            lastDeliveryLocationRef.current = deliveryLocation;
            return;
        }

        // If location hasn't changed (deep check), do nothing
        if (deliveryLocation.lat === lastDeliveryLocationRef.current.lat &&
            deliveryLocation.lng === lastDeliveryLocationRef.current.lng) {
            return;
        }

        const startLocation = animatedDeliveryLocation || lastDeliveryLocationRef.current;
        const targetLocation = deliveryLocation;
        if (metersBetween(startLocation, targetLocation) > JUMP_METERS) {
            setAnimatedDeliveryLocation(targetLocation);
            lastDeliveryLocationRef.current = targetLocation;
            return;
        }
        const startTime = performance.now();
        let lastFrame = 0;

        const animate = (currentTime: number) => {
            const progress = Math.min((currentTime - startTime) / ANIMATION_MS, 1);
            if (progress < 1 && currentTime - lastFrame < ANIMATION_FRAME_MS) {
                animationRef.current = requestAnimationFrame(animate);
                return;
            }
            lastFrame = currentTime;

            // Ease out slightly for more natural movement (optional, linear is fine for tracking)
            // const ease = 1 - Math.pow(1 - progress, 3);
            const ease = progress; // Linear for constant speed prediction

            const lat = startLocation.lat + (targetLocation.lat - startLocation.lat) * ease;
            const lng = startLocation.lng + (targetLocation.lng - startLocation.lng) * ease;

            setAnimatedDeliveryLocation({ lat, lng });

            if (progress < 1) {
                animationRef.current = requestAnimationFrame(animate);
            } else {
                lastDeliveryLocationRef.current = targetLocation;
            }
        };

        cancelAnimationFrame(animationRef.current!);
        animationRef.current = requestAnimationFrame(animate);

        // Update ref for next comparison
        lastDeliveryLocationRef.current = deliveryLocation;

        return () => {
            if (animationRef.current) cancelAnimationFrame(animationRef.current);
        };
    }, [deliveryLocation]);

    // The line starts at the rider and only shows the road still ahead
    const remainingPath = useMemo(
        () => (routePath && animatedDeliveryLocation ? routeAhead(routePath, animatedDeliveryLocation).path : routePath),
        [routePath, animatedDeliveryLocation]
    );
    const straightPath = useMemo(
        () => (showRoute && routeError ? [routeOrigin!, ...routeWaypoints, routeDestination!] : null),
        [showRoute, routeError, routeOrigin, routeWaypoints, routeDestination]
    );

    const icons = useMemo(() => {
        if (!isLoaded || !window.google?.maps?.Size) return null;
        const { Size, Point, SymbolPath } = window.google.maps;
        return {
            home: { url: emojiIcon('📍'), scaledSize: new Size(40, 40), anchor: new Point(20, 36) },
            store: { url: emojiIcon('🏪'), scaledSize: new Size(40, 40), anchor: new Point(20, 24) },
            nextStore: { path: SymbolPath.CIRCLE, scale: 10, fillColor: '#ef4444', fillOpacity: 1, strokeWeight: 3, strokeColor: '#ffffff' },
            rider: { url: RIDER_ICON_URL, scaledSize: new Size(34, 60), anchor: new Point(17, 30) },
        } as any;
    }, [isLoaded]);

    const isFresh = locationAgeMs < FRESH_LOCATION_MS;

    const containerClasses = isFullScreen
        ? "fixed inset-0 z-[100] bg-white w-screen h-screen flex flex-col"
        : `relative ${className} rounded-lg overflow-hidden shadow-sm`;

    if (loadError) {
        return (
            <div className={containerClasses + " bg-red-50 border border-red-200 p-4 text-center"}>
                <p className="text-red-800 text-sm">❌ Failed to load Google Maps</p>
            </div>
        )
    }

    if (!isLoaded) {
        return (
            <div className={containerClasses + " bg-gray-100 p-8 text-center"}>
                <div className="animate-spin text-2xl">🗺️</div>
                <p className="text-gray-600 text-sm mt-2">Loading map...</p>
            </div>
        )
    }

    if (!apiKey) {
        return (
            <div className={containerClasses + " bg-yellow-50 border border-yellow-200 p-4 text-center"}>
                <p className="text-yellow-800 text-sm">⚠️ Google Maps API key not configured</p>
            </div>
        )
    }

    return (
        <div className={containerClasses}>
            {/* Map UI Overlays */}
            <div className={`absolute ${isFullScreen ? 'left-6 top-[calc(1.5rem+var(--status-bar-height))]' : 'left-3 top-3'} flex flex-col gap-2 z-10`}>
                {isTracking && isFresh && (
                    <div className="flex items-center gap-2">
                        <div className="h-3 w-3 rounded-full bg-green-500 animate-pulse"></div>
                        <span className="text-white bg-black/70 px-2 py-1 rounded text-sm font-medium">Live</span>
                    </div>
                )}

                {deliveryLocation && !isFresh && (
                    <div className="bg-amber-600 text-white px-3 py-1.5 rounded-md text-xs font-semibold shadow-lg">
                        Rider location from {locationAgeMs < 3600000 ? `${Math.floor(locationAgeMs / 60000)} min` : 'over an hour'} ago
                    </div>
                )}

                {routeInfo && isFullScreen && (
                    <motion.div
                        initial={{ opacity: 0, y: -20 }}
                        animate={{ opacity: 1, y: 0 }}
                        className="bg-white p-3 rounded-lg shadow-xl border border-gray-100 min-w-[150px]"
                    >
                        <div className="text-[10px] text-gray-400 uppercase font-bold tracking-wider mb-1">Estimated Arrival</div>
                        <div className="flex items-end gap-2">
                            <span className="text-xl font-bold text-gray-900">{routeInfo.duration}</span>
                            <span className="text-sm text-gray-500 mb-0.5">({routeInfo.distance})</span>
                        </div>
                        {destinationName && (
                            <div className="text-xs text-blue-600 mt-1 font-medium truncate">
                                to {destinationName}
                            </div>
                        )}
                    </motion.div>
                )}
            </div>

            <div className={`absolute ${isFullScreen ? 'right-6 top-[calc(1.5rem+var(--status-bar-height))]' : 'right-3 top-3'} flex flex-col gap-2 z-10`}>
                <button
                    onClick={toggleFullScreen}
                    className="p-2 bg-white rounded-full shadow-md hover:bg-gray-50 transition-colors"
                    title={isFullScreen ? "Exit Full Screen" : "Full Screen"}
                >
                    {isFullScreen ? (
                        <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M8 3v3a2 2 0 0 1-2 2H3m18 0h-3a2 2 0 0 1-2-2V3m0 18v-3a2 2 0 0 1 2-2h3M3 16h3a2 2 0 0 1 2 2v3"/></svg>
                    ) : (
                        <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/></svg>
                    )}
                </button>
                <button
                    onClick={handleRecenter}
                    className="p-2 bg-white rounded-full shadow-md hover:bg-gray-50 transition-colors"
                    title="Recenter"
                >
                    <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="3"/><path d="M3 12h3m12 0h3M12 3v3m0 12v3"/></svg>
                </button>
            </div>

            {routeError && (
                <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-10">
                    <div className="bg-yellow-50 border border-yellow-200 text-yellow-800 px-4 py-2 rounded-full text-xs font-medium shadow-lg flex items-center gap-2">
                        <span>⚠️</span>
                        {routeError}
                    </div>
                </div>
            )}

            {/* Warning when customer location is missing */}
            {isTracking && !customerLocation && (
                <div className="absolute bottom-16 left-1/2 -translate-x-1/2 z-10 w-max max-w-[90%]">
                    <div className="bg-orange-50 border border-orange-200 text-orange-800 px-4 py-3 rounded-lg text-xs font-medium shadow-lg flex flex-col items-center gap-1 text-center">
                        <div className="flex items-center gap-2">
                             <span>📍</span>
                             <span className="font-bold">Location Unavailable</span>
                        </div>
                        <span>The delivery address has no location on the map.</span>
                        <span className="text-orange-600/80 text-[10px]">Please rely on the written address.</span>
                    </div>
                </div>
            )}

            <GoogleMap
                mapContainerStyle={isFullScreen ? { width: '100%', height: '100%' } : mapContainerStyle}
                center={initialCenter}
                zoom={13}
                onLoad={onLoad}
                options={MAP_OPTIONS}
            >
                {/* Customer Marker */}
                {/* Customer Marker - Only show if valid location */}
                {customerLocation && (
                <Marker
                    position={customerLocation}
                    icon={icons?.home}
                    title="Delivery Address"
                />
                )}

                {/* Seller Markers */}
                {allSellers.map((seller, index) => (
                    <Marker
                        key={`seller-${index}`}
                        position={seller}
                        icon={showRoute && routeDestination?.lat === seller.lat ? icons?.nextStore : icons?.store}
                        title={seller.name || "Seller Shop"}
                    />
                ))}

                {/* Delivery Partner Marker (Animated) */}
                {animatedDeliveryLocation && (
                    <Marker
                        position={animatedDeliveryLocation}
                        icon={icons?.rider}
                        zIndex={1000}
                        title="Delivery Partner"
                    />
                )}
                {remainingPath && (
                    <Polyline path={remainingPath} options={ROUTE_LINE} />
                )}
                {straightPath && (
                    <Polyline path={straightPath} options={STRAIGHT_LINE} />
                )}
            </GoogleMap>
        </div>
    )
}

