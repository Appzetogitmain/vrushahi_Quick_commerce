export interface MapPoint {
  lat: number;
  lng: number;
}

const METERS_PER_DEGREE = 111320;
// Two parts of a route this close to equally near: the rider is on the earlier one
const SAME_ROAD_METERS = 15;

/** False for a missing location, which is often saved as 0,0 */
export const isValidPoint = (point?: MapPoint | null): point is MapPoint =>
  !!point && Number.isFinite(point.lat) && Number.isFinite(point.lng) && !(point.lat === 0 && point.lng === 0);

/** Rough distance in meters, exact enough within a city */
export const metersBetween = (a: MapPoint, b: MapPoint): number =>
  Math.hypot(b.lat - a.lat, (b.lng - a.lng) * Math.cos((a.lat * Math.PI) / 180)) * METERS_PER_DEGREE;

/** Part of the route still ahead of the rider, and how far the rider is from the route */
export const routeAhead = (route: MapPoint[], rider: MapPoint): { path: MapPoint[]; offRouteMeters: number } => {
  if (route.length < 2) return { path: [], offRouteMeters: Infinity };

  const scale = Math.cos((rider.lat * Math.PI) / 180);
  const distances: number[] = [];
  for (let i = 0; i < route.length - 1; i++) {
    // Segment relative to the rider, who is at 0,0
    const ax = (route[i].lng - rider.lng) * scale;
    const ay = route[i].lat - rider.lat;
    const dx = (route[i + 1].lng - route[i].lng) * scale;
    const dy = route[i + 1].lat - route[i].lat;
    const length = dx * dx + dy * dy;
    const t = length ? Math.min(1, Math.max(0, -(ax * dx + ay * dy) / length)) : 0;
    distances.push(Math.hypot(ax + t * dx, ay + t * dy) * METERS_PER_DEGREE);
  }

  const nearest = distances.reduce((min, d) => Math.min(min, d), Infinity);
  const segment = distances.findIndex((d) => d <= nearest + SAME_ROAD_METERS);
  return { path: [rider, ...route.slice(segment + 1)], offRouteMeters: nearest };
};
