"use client";

/**
 * Leaflet haritası. Tarayıcı API'lerine ihtiyaç duyduğu için App içinde
 * next/dynamic ile ssr: false olarak yüklenir.
 */
import { useEffect } from "react";
import { CircleMarker, MapContainer, Popup, TileLayer, useMap, useMapEvents } from "react-leaflet";
import type { Company } from "@/lib/types";
import { CAREER, markerColor, safeUrl, type Box } from "@/lib/ui";

export interface MapCommand {
  seq: number;
  fit?: [number, number, number, number];
  center?: [number, number];
  zoom?: number;
}

interface Props {
  companies: Company[];
  initialView: { center: [number, number]; zoom: number };
  command: MapCommand | null;
  onViewChange: (box: Box, center: [number, number], zoom: number) => void;
  onSelect: (id: number) => void;
  onVisit: (id: number) => void;
}

function Controller({ command, onViewChange }: Pick<Props, "command" | "onViewChange">) {
  const map = useMap();
  const report = () => {
    const b = map.getBounds();
    const c = map.getCenter();
    onViewChange({ south: b.getSouth(), west: b.getWest(), north: b.getNorth(), east: b.getEast() }, [c.lat, c.lng], map.getZoom());
  };
  useMapEvents({ moveend: report });
  // İlk açılışta görünen alanı bildir
  useEffect(report, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!command) return;
    if (command.fit) {
      const [s, w, n, e] = command.fit;
      map.fitBounds([[s, w], [n, e]]);
    } else if (command.center) {
      map.setView(command.center, Math.max(map.getZoom(), command.zoom ?? 16));
    }
  }, [command, map]);
  return null;
}

export default function MapView({ companies, initialView, command, onViewChange, onSelect, onVisit }: Props) {
  return (
    <MapContainer className="map" center={initialView.center} zoom={initialView.zoom} scrollWheelZoom>
      <TileLayer
        url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
        maxZoom={19}
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
      />
      <Controller command={command} onViewChange={onViewChange} />
      {companies.map((c) => {
        if (c.lat == null || c.lon == null) return null;
        const isNew = c.status === "new";
        const site = safeUrl(c.website);
        return (
          <CircleMarker
            key={c.id}
            center={[c.lat, c.lon]}
            radius={isNew ? 8 : 6}
            pathOptions={{ color: "#fff", weight: 1.5, fillColor: markerColor(c), fillOpacity: isNew ? 0.95 : 0.7 }}
            eventHandlers={{ click: () => onSelect(c.id) }}
          >
            <Popup>
              <b>{c.name}</b>
              {c.category && <div>{c.category}</div>}
              <div>{CAREER[c.career_status]?.label}</div>
              {site && (
                <a href={site} target="_blank" rel="noopener noreferrer" onClick={() => onVisit(c.id)}>
                  Siteyi aç ↗
                </a>
              )}
            </Popup>
          </CircleMarker>
        );
      })}
    </MapContainer>
  );
}
