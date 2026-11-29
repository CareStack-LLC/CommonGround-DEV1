'use client';

import { useMemo } from 'react';
import Map, { Source, Layer, Marker, NavigationControl } from 'react-map-gl/mapbox';
import type { FillLayer, LineLayer } from 'mapbox-gl';
import 'mapbox-gl/dist/mapbox-gl.css';

// Mapbox public token from environment
const MAPBOX_TOKEN = process.env.NEXT_PUBLIC_MAPBOX_TOKEN || '';

interface ParentPosition {
  lat: number;
  lng: number;
  name: string;
  inGeofence: boolean;
}

interface GeofenceMapProps {
  center: { lat: number; lng: number };
  radiusMeters: number;
  parentPositions?: ParentPosition[];
  height?: string;
  interactive?: boolean;
}

/**
 * Generate a GeoJSON circle polygon from a center point and radius.
 * Uses the Haversine-derived offset to compute circle points at the given latitude.
 */
function createGeoJSONCircle(center: { lat: number; lng: number }, radiusMeters: number, points: number = 64) {
  const coords: [number, number][] = [];
  const earthRadius = 6371000; // meters
  const latRad = (center.lat * Math.PI) / 180;

  for (let i = 0; i <= points; i++) {
    const angle = (i * 2 * Math.PI) / points;
    const dLat = (radiusMeters * Math.cos(angle)) / earthRadius;
    const dLng = (radiusMeters * Math.sin(angle)) / (earthRadius * Math.cos(latRad));

    coords.push([
      center.lng + (dLng * 180) / Math.PI,
      center.lat + (dLat * 180) / Math.PI,
    ]);
  }

  return {
    type: 'Feature' as const,
    geometry: {
      type: 'Polygon' as const,
      coordinates: [coords],
    },
    properties: {},
  };
}

/**
 * Calculate the appropriate zoom level based on geofence radius.
 */
function getZoomForRadius(radiusMeters: number): number {
  // Approximate zoom levels for different radii
  if (radiusMeters <= 50) return 17;
  if (radiusMeters <= 100) return 16.5;
  if (radiusMeters <= 200) return 16;
  if (radiusMeters <= 300) return 15.5;
  if (radiusMeters <= 500) return 15;
  return 14;
}

/**
 * Mapbox paint properties are parsed by Mapbox GL, not the browser, so CSS
 * custom properties like `var(--cg-sage)` are invalid there. Resolve the
 * design token to its computed value at runtime instead.
 */
function resolveCssToken(name: string): string {
  if (typeof window === 'undefined') return '';
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

// Layer styles
function geofenceFillStyle(color: string): FillLayer {
  return {
    id: 'geofence-fill',
    type: 'fill',
    source: 'geofence',
    paint: {
      'fill-color': color,
      'fill-opacity': 0.1,
    },
  };
}

function geofenceLineStyle(color: string): LineLayer {
  return {
    id: 'geofence-line',
    type: 'line',
    source: 'geofence',
    paint: {
      'line-color': color,
      'line-width': 2,
      'line-dasharray': [3, 2],
    },
  };
}

/**
 * Interactive Mapbox map showing a geofence boundary and optional parent positions.
 * Used in the check-in modal and exchange form preview.
 */
export default function GeofenceMap({
  center,
  radiusMeters,
  parentPositions = [],
  height = '200px',
  interactive = false,
}: GeofenceMapProps) {
  const circleGeoJSON = useMemo(
    () => createGeoJSONCircle({ lat: center.lat, lng: center.lng }, radiusMeters),
    [center.lat, center.lng, radiusMeters]
  );

  const zoom = useMemo(() => getZoomForRadius(radiusMeters), [radiusMeters]);

  // Falls back to Mapbox's default (black) only if the token is missing.
  const sageColor = useMemo(() => resolveCssToken('--cg-sage') || 'black', []);

  const initialViewState = useMemo(
    () => ({
      longitude: center.lng,
      latitude: center.lat,
      zoom,
    }),
    [center.lat, center.lng, zoom]
  );

  return (
    <div
      style={{ height, width: '100%' }}
      className="rounded-lg overflow-hidden border border-border"
      role="img"
      aria-label={`Map of the handoff location with a ${radiusMeters} m check-in area${
        parentPositions.length > 0
          ? `. ${parentPositions
              .map((p) => `${p.name} is ${p.inGeofence ? 'inside' : 'outside'} the area`)
              .join('; ')}`
          : ''
      }`}
    >
      <Map
        initialViewState={initialViewState}
        mapboxAccessToken={MAPBOX_TOKEN}
        mapStyle="mapbox://styles/mapbox/streets-v12"
        interactive={interactive}
        scrollZoom={interactive}
        dragPan={interactive}
        dragRotate={false}
        pitchWithRotate={false}
        touchZoomRotate={interactive}
        attributionControl={false}
        style={{ width: '100%', height: '100%' }}
      >
        {interactive && <NavigationControl position="top-right" showCompass={false} />}

        {/* Geofence circle */}
        <Source id="geofence" type="geojson" data={circleGeoJSON}>
          <Layer {...geofenceFillStyle(sageColor)} />
          <Layer {...geofenceLineStyle(sageColor)} />
        </Source>

        {/* Center marker (exchange location) */}
        <Marker longitude={center.lng} latitude={center.lat} anchor="center">
          <div className="flex items-center justify-center w-6 h-6">
            <div className="w-3 h-3 bg-cg-slate rounded-full border-2 border-white shadow-md" />
          </div>
        </Marker>

        {/* Parent position markers */}
        {parentPositions.map((parent, idx) => (
          <Marker key={idx} longitude={parent.lng} latitude={parent.lat} anchor="bottom">
            <div className="flex flex-col items-center">
              <div
                className={`w-8 h-8 rounded-full flex items-center justify-center text-white text-xs font-bold shadow-md ${
                  parent.inGeofence
                    ? 'bg-cg-sage border-2 border-cg-sage-light'
                    : 'bg-cg-amber border-2 border-dashed border-white'
                }`}
                aria-hidden="true"
              >
                {parent.name.charAt(0).toUpperCase()}
              </div>
              <div
                className={`mt-0.5 px-1.5 py-0.5 rounded text-xs font-medium whitespace-nowrap shadow-sm ${
                  parent.inGeofence
                    ? 'bg-cg-sage-subtle text-foreground'
                    : 'bg-cg-amber-subtle text-cg-amber-dark'
                }`}
              >
                {parent.name.split(' ')[0]}
                {parent.inGeofence ? '' : ' (outside)'}
              </div>
            </div>
          </Marker>
        ))}
      </Map>
    </div>
  );
}
