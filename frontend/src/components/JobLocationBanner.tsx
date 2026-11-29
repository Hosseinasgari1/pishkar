import { ExternalLink, MapPin } from 'lucide-react';
import { ReadOnlyMiniMap } from './IranMapPicker';

interface JobLocationBannerProps {
  address: string | null;
  lat: string | null;
  lng: string | null;
}

export function JobLocationBanner({ address, lat, lng }: JobLocationBannerProps) {
  if (!address && !(lat && lng)) {
    return null;
  }

  const latNum = lat ? Number(lat) : null;
  const lngNum = lng ? Number(lng) : null;
  const hasCoords =
    latNum !== null && lngNum !== null && !Number.isNaN(latNum) && !Number.isNaN(lngNum);

  const mapUrl = hasCoords
    ? `https://www.openstreetmap.org/?mlat=${encodeURIComponent(String(latNum))}&mlon=${encodeURIComponent(String(lngNum))}#map=16/${encodeURIComponent(String(latNum))}/${encodeURIComponent(String(lngNum))}`
    : null;

  return (
    <div className="form-stack" style={{ gap: '0.6rem', marginTop: '0.75rem' }}>
      {hasCoords && <ReadOnlyMiniMap lat={latNum} lng={lngNum} height={160} />}

      <div className="summary-row" style={{ alignItems: 'center', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
          <MapPin size={16} color="var(--primary)" />
          <span>
            {address || 'موقعیت ثبت‌شده روی نقشه'}
            {hasCoords && !address ? ` (${latNum.toFixed(5)}, ${lngNum.toFixed(5)})` : ''}
          </span>
        </div>

        {mapUrl && (
          <a
            href={mapUrl}
            target="_blank"
            rel="noreferrer"
            className="btn-secondary btn-sm"
            style={{ gap: '0.35rem' }}
          >
            <span>باز کردن نقشه</span>
            <ExternalLink size={13} />
          </a>
        )}
      </div>
    </div>
  );
}
