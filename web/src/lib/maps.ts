// A plain link to Google Maps, for ratings and photos. Google sees the place only when the user clicks.
export const googleMaps = (name: string | null, lng: number, lat: number) => name
  ? `https://www.google.com/maps/search/${encodeURIComponent(name)}/@${lat},${lng},17z`
  : `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
export const GOOGLE_MAPS = 'Ratings and photos on Google Maps';

// The color of a walking time: up to 5 minutes green, up to 10 yellow, more gray.
export const walkClass = (minutes: number) => `walk-tag ${minutes <= 5 ? 'short' : minutes <= 10 ? 'middle' : 'long'}`;
