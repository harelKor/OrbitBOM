"use client";

import { cropRound } from "@/lib/assembly/fetch";
import { isPanorama, placeIndex, zoneOf, type Place } from "@/lib/inventory/places";

// Where a thing is, as a picture (2026-12-30): the zone's own photo cropped round its drawer with a ring,
// like Fetch for the next steps' heads. Never a place's name: the map shows none (Harel, 2026-11-14).

export type PlaceShot = { place: Place; zone: Place; url: string };

// The place and its zone's picture, or null when there's nothing to show: no picture, or a whole zone
// of a 360° picture (a strip out of its middle says nothing about where in the room it is).
export function placeShot(places: readonly Place[] | undefined, placeId: string | null | undefined): PlaceShot | null {
  if (!places?.length || !placeId) return null;
  const byId = placeIndex(places as Place[]);
  const place = byId.get(placeId);
  const zone = zoneOf(placeId, byId);
  const url = zone?.imageUrl;
  if (!place || !zone || !url) return null;
  if (place.id === zone.id && isPanorama(zone)) return null;
  return { place, zone, url };
}

const pc = (n: number) => `${n * 100}%`;

// The crop itself; it fills its box, whose width / height is `box`. onError: the picture couldn't load.
export function PlacePicture({ shot, box, onError }: { shot: PlaceShot; box: number; onError?: () => void }) {
  const { place, zone, url } = shot;
  const spot = place.id !== zone.id;
  const c = cropRound(spot ? place : { ...place, spotX: 0.5, spotY: 0.5, spotW: 1 }, zone, box);
  return (
    <span className="absolute inset-0 overflow-hidden bg-ink">
      <span className="absolute" style={{ width: pc(1 / c.w), height: pc(1 / c.h), left: pc(-c.x / c.w), top: pc(-c.y / c.h) }}>
        {/* eslint-disable-next-line @next/next/no-img-element -- short-lived R2 links */}
        <img src={url} alt="" loading="lazy" decoding="async" className="block h-full w-full" onError={onError} />
        {spot && (
          <span
            className="absolute rounded-[3px] border-2 border-accent shadow-[0_0_0_1.5px_#fff,0_0_0_200rem_rgb(0_0_0/0.35)]"
            style={{ left: pc(c.spot.x - c.spot.w / 2), top: pc(c.spot.y - c.spot.h / 2), width: pc(c.spot.w), height: pc(c.spot.h) }}
          />
        )}
      </span>
    </span>
  );
}
