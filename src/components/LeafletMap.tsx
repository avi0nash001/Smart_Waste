import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { VehicleRecord, SmartBinRecord, ComplaintRecord } from '../types/smartwaste';

interface RouteOverlay {
  originalPoints?: Array<{ lat: number; lng: number; name?: string }>;
  optimizedPoints?: Array<{ lat: number; lng: number; name?: string }>;
  osrmGeometry?: Array<[number, number]> | null;
}

interface LeafletMapProps {
  center?: [number, number];
  zoom?: number;
  heightClass?: string;
  vehicles?: VehicleRecord[];
  bins?: SmartBinRecord[];
  complaints?: ComplaintRecord[];
  showHeatmap?: boolean;
  routeOverlay?: RouteOverlay;
  userPin?: { lat: number; lng: number; label: string } | null;
  onMapClick?: (lat: number, lng: number) => void;
  defaultLayer?: 'street' | 'satellite';
}

export function LeafletMap({
  center = [12.9716, 77.615],
  zoom = 13,
  heightClass = 'h-80',
  vehicles = [],
  bins = [],
  complaints = [],
  showHeatmap = false,
  routeOverlay,
  userPin,
  onMapClick,
  defaultLayer = 'street',
}: LeafletMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const streetTileRef = useRef<L.TileLayer | null>(null);
  const satTileGroupRef = useRef<L.LayerGroup | null>(null);
  const clickCallbackRef = useRef(onMapClick);
  clickCallbackRef.current = onMapClick;
  const [baseLayer, setBaseLayer] = useState<'street' | 'satellite'>(defaultLayer);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center,
      zoom,
      zoomControl: true,
    });

    const streetLayer = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    });

    const satImagery = L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      {
        attribution: 'Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics',
        maxZoom: 19,
      }
    );
    const satLabels = L.tileLayer(
      'https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
      {
        maxZoom: 19,
      }
    );
    const satGroup = L.layerGroup([satImagery, satLabels]);

    if (baseLayer === 'satellite') {
      satGroup.addTo(map);
    } else {
      streetLayer.addTo(map);
    }

    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerGroupRef.current = group;
    streetTileRef.current = streetLayer;
    satTileGroupRef.current = satGroup;

    map.on('click', (e: L.LeafletMouseEvent) => {
      clickCallbackRef.current?.(Number(e.latlng.lat.toFixed(6)), Number(e.latlng.lng.toFixed(6)));
    });

    return () => {
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
      streetTileRef.current = null;
      satTileGroupRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const streetLayer = streetTileRef.current;
    const satGroup = satTileGroupRef.current;
    if (!map || !streetLayer || !satGroup) return;

    if (baseLayer === 'satellite') {
      if (map.hasLayer(streetLayer)) map.removeLayer(streetLayer);
      if (!map.hasLayer(satGroup)) satGroup.addTo(map);
    } else {
      if (map.hasLayer(satGroup)) map.removeLayer(satGroup);
      if (!map.hasLayer(streetLayer)) streetLayer.addTo(map);
    }
  }, [baseLayer]);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();

    // User / street pin
    if (userPin) {
      L.circleMarker([userPin.lat, userPin.lng], {
        radius: 8,
        color: '#11382B',
        fillColor: '#10B981',
        fillOpacity: 0.9,
        weight: 2,
      })
        .bindPopup(`<strong>Your Location</strong><br/>${userPin.label}`)
        .addTo(group);
    }

    // Route polylines
    if (routeOverlay?.originalPoints && routeOverlay.originalPoints.length > 1) {
      L.polyline(
        routeOverlay.originalPoints.map((p) => [p.lat, p.lng] as [number, number]),
        { color: '#9CA3AF', weight: 3, dashArray: '6 6', opacity: 0.85 }
      ).addTo(group);
    }

    if (routeOverlay?.osrmGeometry && routeOverlay.osrmGeometry.length > 1) {
      L.polyline(routeOverlay.osrmGeometry, {
        color: '#059669',
        weight: 4,
        opacity: 0.95,
      }).addTo(group);
    } else if (routeOverlay?.optimizedPoints && routeOverlay.optimizedPoints.length > 1) {
      L.polyline(
        routeOverlay.optimizedPoints.map((p) => [p.lat, p.lng] as [number, number]),
        { color: '#059669', weight: 4, opacity: 0.95 }
      ).addTo(group);
    }

    if (routeOverlay?.optimizedPoints) {
      routeOverlay.optimizedPoints.forEach((pt, idx) => {
        L.circleMarker([pt.lat, pt.lng], {
          radius: 6,
          color: '#064E3B',
          fillColor: '#FFFFFF',
          fillOpacity: 1,
          weight: 2,
        })
          .bindPopup(`<strong>Stop #${idx + 1}</strong><br/>${pt.name || 'Collection Point'}`)
          .addTo(group);
      });
    }

    // Smart Bins
    for (const b of bins) {
      const color =
        b.fill_status === 'Critical'
          ? '#DC2626'
          : b.fill_status === 'High'
          ? '#D97706'
          : b.fill_status === 'Moderate'
          ? '#2563EB'
          : '#16A34A';

      L.circleMarker([b.lat, b.lng], {
        radius: 7,
        color: '#1F2937',
        fillColor: color,
        fillOpacity: 0.85,
        weight: 1.5,
      })
        .bindPopup(
          `<div style="font-size:12px;">
            <strong>${b.bin_code} — ${b.name}</strong><br/>
            Fill: <b>${b.fill_level}%</b> (${b.fill_status})<br/>
            Category: ${b.waste_category_name}<br/>
            Sensor: ${b.sensor_status} · ${b.is_simulated ? 'Simulated' : 'Live IoT'}
          </div>`
        )
        .addTo(group);
    }

    // Complaints / Heatmap
    for (const c of complaints) {
      if (showHeatmap) {
        L.circle([c.lat, c.lng], {
          radius: c.priority === 'critical' ? 360 : 220,
          color: '#DC2626',
          fillColor: '#EF4444',
          fillOpacity: 0.25,
          weight: 1,
        })
          .bindPopup(
            `<div style="font-size:12px;">
              <strong>${c.complaint_code}</strong> (${c.status})<br/>
              ${c.category.replace('_', ' ')} · Priority: ${c.priority}
            </div>`
          )
          .addTo(group);
      } else {
        L.circleMarker([c.lat, c.lng], {
          radius: 6,
          color: '#7F1D1D',
          fillColor: c.status === 'Resolved' ? '#6B7280' : '#EF4444',
          fillOpacity: 0.85,
          weight: 1.5,
        })
          .bindPopup(
            `<div style="font-size:12px;">
              <strong>${c.complaint_code}</strong> — ${c.status}<br/>
              ${c.description}
            </div>`
          )
          .addTo(group);
      }
    }

    // Vehicles (custom crisp HTML divIcon for clear truck identification)
    for (const v of vehicles) {
      if (typeof v.lat !== 'number' || typeof v.lng !== 'number') continue;
      const isDelayed = v.operational_status === 'Delayed' || v.operational_status === 'Offline';
      const bg = isDelayed ? '#D97706' : v.operational_status === 'Completed' ? '#4B5563' : '#11382B';

      const icon = L.divIcon({
        className: '!bg-transparent !border-0 !overflow-visible',
        html: `<div style="display:inline-flex;align-items:center;justify-content:center;width:76px;height:24px;background:${bg};color:#fff;border-radius:4px;font-family:JetBrains Mono,monospace;font-size:11px;font-weight:600;white-space:nowrap;border:1.5px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.28);">${v.vehicle_code}</div>`,
        iconSize: [76, 24],
        iconAnchor: [38, 12],
      });

      L.marker([v.lat, v.lng], { icon })
        .bindPopup(
          `<div style="font-size:12px;">
            <strong>${v.vehicle_code} (${v.vehicle_type})</strong><br/>
            Status: <b>${v.operational_status}</b><br/>
            Speed: ${Math.round(v.speed_kmh || 0)} km/h<br/>
            Source: ${v.is_simulated ? 'Simulation Mode' : 'Live GPS'}
          </div>`
        )
        .addTo(group);
    }

    // Fit map cleanly around route overlay when active
    const routeCoords: Array<[number, number]> = [];
    if (routeOverlay?.osrmGeometry && routeOverlay.osrmGeometry.length > 1) {
      routeCoords.push(...routeOverlay.osrmGeometry);
    } else if (routeOverlay?.optimizedPoints && routeOverlay.optimizedPoints.length > 1) {
      routeCoords.push(...routeOverlay.optimizedPoints.map((p) => [p.lat, p.lng] as [number, number]));
    }
    if (routeCoords.length > 1) {
      map.fitBounds(L.latLngBounds(routeCoords), { padding: [36, 36], maxZoom: 16, animate: false });
    }
  }, [vehicles, bins, complaints, showHeatmap, routeOverlay, userPin]);

  useEffect(() => {
    const hasRoute =
      (routeOverlay?.osrmGeometry && routeOverlay.osrmGeometry.length > 1) ||
      (routeOverlay?.optimizedPoints && routeOverlay.optimizedPoints.length > 1);
    if (mapRef.current && center && !hasRoute) {
      mapRef.current.setView(center, zoom, { animate: false });
    }
  }, [center[0], center[1], zoom, routeOverlay]);

  return (
    <div className="relative w-full">
      <div
        className="absolute top-3 right-3 z-[1000] inline-flex bg-white/95 backdrop-blur-sm border border-neutral-300 rounded-md p-0.5 shadow-sm"
        role="group"
        aria-label="Map layer switcher"
      >
        <button
          type="button"
          onClick={() => setBaseLayer('street')}
          className={`px-2.5 py-1 text-[11px] font-semibold rounded cursor-pointer transition-colors ${
            baseLayer === 'street' ? 'bg-[#11382B] text-white' : 'text-neutral-700 hover:bg-neutral-100'
          }`}
        >
          Street Map
        </button>
        <button
          type="button"
          onClick={() => setBaseLayer('satellite')}
          className={`px-2.5 py-1 text-[11px] font-semibold rounded cursor-pointer transition-colors ${
            baseLayer === 'satellite' ? 'bg-[#11382B] text-white' : 'text-neutral-700 hover:bg-neutral-100'
          }`}
        >
          Satellite
        </button>
      </div>
      <div
        ref={containerRef}
        data-testid="smartwaste-map"
        className={`w-full ${heightClass} rounded-lg border border-neutral-200 overflow-hidden`}
      />
    </div>
  );
}
