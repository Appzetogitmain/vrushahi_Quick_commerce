// Shared helpers for picking a seller's shop location (signup + profile).

export interface ResolvedAddress {
  address: string;
  city: string;
  pincode: string;
}

/** Coordinates -> address, city and pincode via the Google Geocoder (needs the Geocoding API enabled). */
export const reverseGeocode = (lat: number, lng: number): Promise<ResolvedAddress | null> =>
  new Promise((resolve) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const maps = (window as any).google?.maps;
    if (!maps?.Geocoder) return resolve(null);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    new maps.Geocoder().geocode({ location: { lat, lng } }, (results: any[] | null, status: string) => {
      if (status !== 'OK' || !results?.length) return resolve(null);
      const find = (type: string): string => {
        for (const r of results) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const c = r.address_components?.find((ac: any) => ac.types.includes(type));
          if (c) return c.long_name;
        }
        return '';
      };
      resolve({
        address: results[0].formatted_address,
        city: find('locality') || find('administrative_area_level_3'),
        pincode: find('postal_code'),
      });
    });
  });

/** Browser GPS position, rounded to 6 decimals. Rejects with a user-facing message. */
export const getCurrentCoords = (): Promise<{ lat: number; lng: number }> =>
  new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error('Your browser does not support location access'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) =>
        resolve({
          lat: parseFloat(coords.latitude.toFixed(6)),
          lng: parseFloat(coords.longitude.toFixed(6)),
        }),
      (err) =>
        reject(
          new Error(
            err.code === err.PERMISSION_DENIED
              ? 'Location permission denied. Please allow location access or search your address.'
              : 'Unable to fetch your current location. Please search your address.'
          )
        ),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  });

/** True when the pin moved more than ~25 m from the last resolved point. */
export const movedEnough = (last: { lat: number; lng: number } | null, lat: number, lng: number) =>
  !last || Math.abs(last.lat - lat) > 0.00025 || Math.abs(last.lng - lng) > 0.00025;

export const isValidPincode = (pin: string) => /^[1-9][0-9]{5}$/.test(pin);
