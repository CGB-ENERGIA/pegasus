import type { Hotel, StopPoint } from "../types";
import { distanceMeters } from "./fuel";

/** Hotel da lista das equipes: o ponto é conferido, não precisa de folga. */
export const TEAM_HOTEL_M = 120;
const HOTEL_MATCH_RADIUS_M = 280;
/** Paradas longas (pernoite) aceitam GPS mais frouxo perto do hotel. */
const HOTEL_LONG_STAY_RADIUS_M = 700;
const HOTEL_LONG_STAY_MINUTES = 90;

export function nearestHotel(
  latitude: number,
  longitude: number,
  hotels: Hotel[],
  radiusMeters = HOTEL_MATCH_RADIUS_M
) {
  let best: { hotel: Hotel; distance: number } | null = null;
  for (const hotel of hotels) {
    const distance = distanceMeters(
      latitude,
      longitude,
      hotel.latitude,
      hotel.longitude
    );
    if (distance > (hotel.team ? Math.min(radiusMeters, TEAM_HOTEL_M) : radiusMeters)) continue;
    if (!best || distance < best.distance) {
      best = { hotel, distance };
    }
  }
  return best;
}

function hotelRadiusForStop(durationMinutes: number) {
  return durationMinutes >= HOTEL_LONG_STAY_MINUTES
    ? HOTEL_LONG_STAY_RADIUS_M
    : HOTEL_MATCH_RADIUS_M;
}

export function annotateStopsWithHotels(stops: StopPoint[], hotels: Hotel[]): StopPoint[] {
  const list = Array.isArray(hotels) ? hotels : [];
  return stops.map((stop) => {
    // Cartão de combustível ou posto curto: não vira hotel.
    if (
      stop.kind !== "stop" ||
      stop.anchor ||
      stop.durationMinutes <= 0 ||
      stop.fuelRefillId ||
      (stop.isFuelStop && stop.durationMinutes < HOTEL_LONG_STAY_MINUTES)
    ) {
      return { ...stop, isHotelStop: false, hotelName: null };
    }
    const match = nearestHotel(
      stop.latitude,
      stop.longitude,
      list,
      hotelRadiusForStop(stop.durationMinutes)
    );
    if (!match) {
      return { ...stop, isHotelStop: false, hotelName: null };
    }
    return {
      ...stop,
      isFuelStop: false,
      fuelStationName: null,
      isHotelStop: true,
      hotelName: match.hotel.name,
      title: `Hotel · ${
        stop.durationMinutes >= 60
          ? `${(stop.durationMinutes / 60).toFixed(1)} h`
          : `${stop.durationMinutes} min`
      }`
    };
  });
}
