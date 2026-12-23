import { useEffect, useState } from 'react';
import { getPublicAppSettings } from '../services/api/customerHomeService';

/** Admin's maximum delivery radius for all sellers in km, or null until loaded */
export function useMaxSellerRadius(): number | null {
  const [maxRadiusKm, setMaxRadiusKm] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    getPublicAppSettings()
      .then((response) => {
        if (active) setMaxRadiusKm(response.data?.maxSellerRadiusKm ?? null);
      })
      .catch((err) => console.error('Failed to load the maximum seller radius:', err));
    return () => {
      active = false;
    };
  }, []);

  return maxRadiusKm;
}

/** Radius that applies to a seller: their own choice, limited by the admin's maximum */
export const limitRadius = (radiusKm: number, maxRadiusKm: number | null): number =>
  maxRadiusKm === null ? radiusKm : Math.min(radiusKm, maxRadiusKm);
