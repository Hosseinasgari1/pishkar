import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import {
  Check,
  Crosshair,
  Globe,
  MapPin,
  Minus,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';

const IRAN_CENTER: [number, number] = [32.4279, 53.688];
const IRAN_ZOOM = 5;
const IRAN_BOUNDS = L.latLngBounds([23.5, 42.0], [41.5, 65.5]);

const IRAN_CITIES: { name: string; lat: number; lng: number; zoom: number }[] = [
  { name: 'کل ایران', lat: 32.4279, lng: 53.688, zoom: 5 },
  { name: 'تهران', lat: 35.6892, lng: 51.389, zoom: 12 },
  { name: 'مشهد', lat: 36.2605, lng: 59.6168, zoom: 12 },
  { name: 'اصفهان', lat: 32.6539, lng: 51.666, zoom: 12 },
  { name: 'شیراز', lat: 29.5918, lng: 52.5837, zoom: 12 },
  { name: 'تبریز', lat: 38.0962, lng: 46.2738, zoom: 12 },
  { name: 'کرج', lat: 35.84, lng: 50.9391, zoom: 12 },
  { name: 'اهواز', lat: 31.3183, lng: 48.6706, zoom: 12 },
  { name: 'رشت', lat: 37.2808, lng: 49.5832, zoom: 12 },
];

interface NominatimSearchResult {
  place_id: number;
  display_name: string;
  lat: string;
  lon: string;
}

const PIN_DIV_ICON = L.divIcon({
  className: 'snapp-static-pin-wrap',
  html: `<div class="snapp-static-pin"><div class="snapp-static-pin-dot"></div></div>`,
  iconSize: [28, 36],
  iconAnchor: [14, 34],
});

function createTileLayer() {
  return L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '&copy; OpenStreetMap',
    maxZoom: 19,
  });
}

export interface SelectedMapLocation {
  lat: number;
  lng: number;
  address?: string;
}

interface ReadOnlyMiniMapProps {
  lat: number;
  lng: number;
  height?: number;
  onClick?: () => void;
}

export function ReadOnlyMiniMap({
  lat,
  lng,
  height = 160,
  onClick,
}: ReadOnlyMiniMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const map = L.map(el, {
      center: [lat, lng],
      zoom: 14,
      zoomControl: false,
      attributionControl: false,
      dragging: false,
      scrollWheelZoom: false,
      doubleClickZoom: false,
      boxZoom: false,
      keyboard: false,
      touchZoom: false,
    });
    createTileLayer().addTo(map);
    const marker = L.marker([lat, lng], { icon: PIN_DIV_ICON, interactive: false }).addTo(map);

    mapRef.current = map;
    markerRef.current = marker;

    return () => {
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (mapRef.current && markerRef.current) {
      mapRef.current.setView([lat, lng], 14);
      markerRef.current.setLatLng([lat, lng]);
    }
  }, [lat, lng]);

  return (
    <div
      className={`snapp-mini-map-shell ${onClick ? 'is-clickable' : ''}`}
      style={{ height }}
      onClick={onClick}
    >
      <div ref={containerRef} className="snapp-mini-map-canvas" />
      {onClick && (
        <span className="snapp-mini-map-overlay">تغییر نقطه روی نقشه</span>
      )}
    </div>
  );
}

interface IranMapPickerModalProps {
  isOpen: boolean;
  initialLat?: number | null;
  initialLng?: number | null;
  initialAddress?: string | null;
  onClose: () => void;
  onConfirm: (loc: SelectedMapLocation) => void;
}

export function IranMapPickerModal({
  isOpen,
  initialLat,
  initialLng,
  initialAddress,
  onClose,
  onConfirm,
}: IranMapPickerModalProps) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const reverseAbortRef = useRef<AbortController | null>(null);
  const reverseTimerRef = useRef<number | null>(null);

  const hasInitial =
    typeof initialLat === 'number' &&
    !Number.isNaN(initialLat) &&
    typeof initialLng === 'number' &&
    !Number.isNaN(initialLng);

  const [centerCoords, setCenterCoords] = useState<{ lat: number; lng: number }>(() =>
    hasInitial
      ? { lat: initialLat as number, lng: initialLng as number }
      : { lat: IRAN_CENTER[0], lng: IRAN_CENTER[1] }
  );
  const [detectedAddress, setDetectedAddress] = useState<string>(initialAddress || '');
  const [isDragging, setIsDragging] = useState(false);
  const [isResolvingAddress, setIsResolvingAddress] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<NominatimSearchResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);

  useEffect(() => {
    if (!isOpen) return;

    const startLat = hasInitial ? (initialLat as number) : IRAN_CENTER[0];
    const startLng = hasInitial ? (initialLng as number) : IRAN_CENTER[1];
    const startZoom = hasInitial ? 14 : IRAN_ZOOM;

    setCenterCoords({ lat: startLat, lng: startLng });
    setDetectedAddress(initialAddress || '');
    setGpsError(null);
    setSearchResults([]);

    const el = mapContainerRef.current;
    if (!el) return;

    const map = L.map(el, {
      center: [startLat, startLng],
      zoom: startZoom,
      minZoom: 4,
      maxZoom: 18,
      maxBounds: IRAN_BOUNDS,
      maxBoundsViscosity: 0.75,
      zoomControl: false,
    });

    createTileLayer().addTo(map);
    mapInstanceRef.current = map;

    const invalidateTimer = window.setTimeout(() => {
      map.invalidateSize();
    }, 80);

    function scheduleReverseGeocode(lat: number, lng: number, zoom: number) {
      if (reverseTimerRef.current) {
        window.clearTimeout(reverseTimerRef.current);
      }
      if (zoom < 9) {
        setIsResolvingAddress(false);
        return;
      }
      reverseTimerRef.current = window.setTimeout(async () => {
        reverseAbortRef.current?.abort();
        const controller = new AbortController();
        reverseAbortRef.current = controller;
        setIsResolvingAddress(true);
        try {
          const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&accept-language=fa`;
          const res = await fetch(url, { signal: controller.signal });
          if (res.ok) {
            const data = (await res.json()) as { display_name?: string };
            if (data.display_name) {
              setDetectedAddress(data.display_name);
            }
          }
        } catch {
          // Reverse geocoding is optional; ignore offline/abort errors
        } finally {
          setIsResolvingAddress(false);
        }
      }, 450);
    }

    map.on('movestart', () => {
      setIsDragging(true);
    });

    map.on('move', () => {
      const c = map.getCenter();
      setCenterCoords({ lat: Number(c.lat.toFixed(6)), lng: Number(c.lng.toFixed(6)) });
    });

    map.on('moveend', () => {
      setIsDragging(false);
      const c = map.getCenter();
      const lat = Number(c.lat.toFixed(6));
      const lng = Number(c.lng.toFixed(6));
      setCenterCoords({ lat, lng });
      scheduleReverseGeocode(lat, lng, map.getZoom());
    });

    map.on('click', (evt: L.LeafletMouseEvent) => {
      map.panTo(evt.latlng, { animate: true });
    });

    return () => {
      window.clearTimeout(invalidateTimer);
      if (reverseTimerRef.current) window.clearTimeout(reverseTimerRef.current);
      reverseAbortRef.current?.abort();
      map.remove();
      mapInstanceRef.current = null;
    };
  }, [isOpen, hasInitial, initialLat, initialLng, initialAddress]);

  if (!isOpen) return null;

  function flyToPoint(lat: number, lng: number, zoom: number) {
    const map = mapInstanceRef.current;
    if (!map) return;
    map.flyTo([lat, lng], zoom, { duration: 0.7 });
  }

  function handleLocateGps() {
    setGpsError(null);
    if (!navigator.geolocation) {
      setGpsError('مرورگر شما از موقعیت مکانی پشتیبانی نمی‌کند.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        flyToPoint(pos.coords.latitude, pos.coords.longitude, 15);
      },
      () => {
        setGpsError('دسترسی به موقعیت فعلی داده نشد. لطفاً نقطه را روی نقشه انتخاب کنید.');
      }
    );
  }

  async function handleSearchPlace(e: React.FormEvent) {
    e.preventDefault();
    const q = searchQuery.trim();
    if (!q) return;

    setIsSearching(true);
    setSearchResults([]);
    try {
      const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&countrycodes=ir&accept-language=fa&limit=5&q=${encodeURIComponent(q)}`;
      const res = await fetch(url);
      if (res.ok) {
        const list = (await res.json()) as NominatimSearchResult[];
        setSearchResults(list);
      }
    } catch {
      // Ignore network errors cleanly
    } finally {
      setIsSearching(false);
    }
  }

  return (
    <div
      className="snapp-map-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="انتخاب موقعیت روی نقشه ایران"
    >
      <div className="snapp-map-sheet">
        <div className="snapp-map-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <MapPin size={19} color="var(--primary)" />
            <strong>انتخاب موقعیت روی نقشه ایران</strong>
          </div>
          <button
            type="button"
            className="btn-ghost btn-sm"
            onClick={onClose}
            aria-label="بستن نقشه"
          >
            <X size={20} />
          </button>
        </div>

        <div className="snapp-map-controls-bar">
          <form className="snapp-map-search-form" onSubmit={(e) => void handleSearchPlace(e)}>
            <Search size={16} className="search-bar-icon" />
            <input
              type="search"
              className="input search-bar-input"
              placeholder="جستجوی شهر، محله یا خیابان در ایران..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            <button type="submit" className="btn-primary btn-sm" disabled={isSearching}>
              {isSearching ? '...' : 'جستجو'}
            </button>
          </form>

          {searchResults.length > 0 && (
            <div className="snapp-search-dropdown">
              {searchResults.map((item) => (
                <button
                  key={item.place_id}
                  type="button"
                  className="snapp-search-option"
                  onClick={() => {
                    const latNum = Number(item.lat);
                    const lngNum = Number(item.lon);
                    setDetectedAddress(item.display_name);
                    setSearchResults([]);
                    flyToPoint(latNum, lngNum, 14);
                  }}
                >
                  <MapPin size={14} style={{ flexShrink: 0 }} />
                  <span>{item.display_name}</span>
                </button>
              ))}
            </div>
          )}

          <div className="snapp-city-chips">
            {IRAN_CITIES.map((city) => (
              <button
                key={city.name}
                type="button"
                className="filter-tab"
                onClick={() => {
                  if (city.zoom === 5) setDetectedAddress('');
                  flyToPoint(city.lat, city.lng, city.zoom);
                }}
              >
                {city.name}
              </button>
            ))}
          </div>
        </div>

        <div className="snapp-map-viewport">
          <div ref={mapContainerRef} className="snapp-map-canvas" />

          {/* Snapp-style animated center pin */}
          <div
            className={`snapp-center-pin ${isDragging ? 'is-lifting' : ''}`}
            aria-hidden="true"
          >
            <div className="snapp-center-pin-head">
              <div className="snapp-center-pin-inner" />
            </div>
            <div className="snapp-center-pin-stem" />
            <div className="snapp-center-pin-shadow" />
          </div>

          <div className="snapp-floating-tools">
            <button
              type="button"
              className="snapp-tool-btn"
              onClick={handleLocateGps}
              title="موقعیت فعلی من"
            >
              <Crosshair size={18} />
            </button>
            <button
              type="button"
              className="snapp-tool-btn"
              onClick={() => flyToPoint(IRAN_CENTER[0], IRAN_CENTER[1], IRAN_ZOOM)}
              title="نمای کل ایران"
            >
              <Globe size={18} />
            </button>
            <button
              type="button"
              className="snapp-tool-btn"
              onClick={() => mapInstanceRef.current?.zoomIn()}
              title="بزرگ‌نمایی"
            >
              <Plus size={18} />
            </button>
            <button
              type="button"
              className="snapp-tool-btn"
              onClick={() => mapInstanceRef.current?.zoomOut()}
              title="کوچک‌نمایی"
            >
              <Minus size={18} />
            </button>
          </div>
        </div>

        <div className="snapp-map-footer">
          {gpsError && (
            <div className="alert alert-error" style={{ marginBottom: '0.6rem', padding: '0.5rem 0.75rem' }}>
              {gpsError}
            </div>
          )}

          <div className="snapp-coords-summary">
            <div style={{ fontSize: '0.84rem', fontWeight: 600 }}>
              {isResolvingAddress
                ? 'در حال تشخیص آدرس...'
                : detectedAddress || 'نقشه را حرکت دهید یا روی نقطه دلخواه بزنید'}
            </div>
            <div className="field-hint" dir="ltr">
              {centerCoords.lat.toFixed(5)}, {centerCoords.lng.toFixed(5)}
            </div>
          </div>

          <button
            type="button"
            className="btn-primary btn-full"
            onClick={() => {
              onConfirm({
                lat: centerCoords.lat,
                lng: centerCoords.lng,
                ...(detectedAddress ? { address: detectedAddress } : {}),
              });
              onClose();
            }}
          >
            <Check size={18} />
            <span>تایید این موقعیت</span>
          </button>
        </div>
      </div>
    </div>
  );
}

interface LocationPickerCardProps {
  title?: string;
  lat: string;
  lng: string;
  address?: string;
  showAddressInput?: boolean;
  addressPlaceholder?: string;
  onLocationChange: (next: { lat: string; lng: string; address?: string }) => void;
}

export function LocationPickerCard({
  title = 'انتخاب موقعیت روی نقشه',
  lat,
  lng,
  address = '',
  showAddressInput = true,
  addressPlaceholder = 'توضیح تکمیلی آدرس (اختیاری)',
  onLocationChange,
}: LocationPickerCardProps) {
  const [isMapOpen, setIsMapOpen] = useState(false);

  const parsedLat = lat.trim() ? Number(lat) : null;
  const parsedLng = lng.trim() ? Number(lng) : null;
  const hasValidPoint =
    parsedLat !== null &&
    parsedLng !== null &&
    !Number.isNaN(parsedLat) &&
    !Number.isNaN(parsedLng);

  return (
    <div className="panel-card">
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.5rem',
          marginBottom: '0.75rem',
          flexWrap: 'wrap',
        }}
      >
        <h2
          className="section-title"
          style={{ margin: 0, display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}
        >
          <MapPin size={17} color="var(--primary)" />
          <span>{title}</span>
        </h2>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
          <button
            type="button"
            className="btn-secondary btn-sm"
            onClick={() => setIsMapOpen(true)}
          >
            <MapPin size={14} />
            <span>{hasValidPoint ? 'تغییر روی نقشه' : 'انتخاب روی نقشه ایران'}</span>
          </button>
          {hasValidPoint && (
            <button
              type="button"
              className="btn-ghost btn-sm"
              onClick={() => onLocationChange({ lat: '', lng: '', address })}
              title="حذف موقعیت مکانی"
            >
              <Trash2 size={14} />
            </button>
          )}
        </div>
      </div>

      {hasValidPoint ? (
        <div className="form-stack" style={{ gap: '0.65rem' }}>
          <ReadOnlyMiniMap
            lat={parsedLat}
            lng={parsedLng}
            height={155}
            onClick={() => setIsMapOpen(true)}
          />
          <div className="field-hint" dir="ltr">
            مختصات ثبت‌شده: {parsedLat.toFixed(5)}, {parsedLng.toFixed(5)}
          </div>
        </div>
      ) : (
        <button
          type="button"
          className="snapp-empty-map-btn"
          onClick={() => setIsMapOpen(true)}
        >
          <Globe size={22} color="var(--primary)" />
          <div>
            <strong>باز کردن نقشه کل ایران</strong>
            <div className="field-hint">
              روی نقشه جابجا شوید و نقطه دقیق محل را انتخاب کنید
            </div>
          </div>
        </button>
      )}

      {showAddressInput && (
        <div className="field" style={{ marginTop: '0.75rem' }}>
          <label className="field-label">توضیح آدرس یا محدوده (اختیاری)</label>
          <input
            type="text"
            className="input"
            placeholder={addressPlaceholder}
            value={address}
            onChange={(e) => onLocationChange({ lat, lng, address: e.target.value })}
          />
        </div>
      )}

      <IranMapPickerModal
        isOpen={isMapOpen}
        initialLat={parsedLat}
        initialLng={parsedLng}
        initialAddress={address}
        onClose={() => setIsMapOpen(false)}
        onConfirm={(loc) => {
          onLocationChange({
            lat: loc.lat.toFixed(6),
            lng: loc.lng.toFixed(6),
            address: loc.address ?? address,
          });
        }}
      />
    </div>
  );
}
