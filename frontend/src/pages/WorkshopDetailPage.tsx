import { useCallback, useEffect, useState } from 'react';
import {
  ArrowRight,
  BadgeCheck,
  Eye,
  Layers,
  MessageSquare,
  User as UserIcon,
} from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { chatApi } from '../api/chatApi';
import { createReconnectingWebSocket } from '../api/chatWs';
import { extractApiErrorMessage } from '../api/client';
import { WorkshopDetail } from '../api/types';
import { AppShell } from '../components/AppShell';

const ROOM_STATUS_BADGE = {
  active: { label: 'فعال', cls: 'pill pill-success' },
  completed: { label: 'تکمیل‌شده', cls: 'pill pill-info' },
  cancelled: { label: 'لغوشده', cls: 'pill pill-muted' },
} as const;

export function WorkshopDetailPage() {
  const { id } = useParams<{ id: string }>();
  const workshopId = Number(id);

  const [workshop, setWorkshop] = useState<WorkshopDetail | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchWorkshop = useCallback(async () => {
    if (!workshopId) return;
    try {
      const data = await chatApi.getWorkshop(workshopId);
      setWorkshop(data);
      setError(null);
    } catch (err) {
      setError(extractApiErrorMessage(err, 'دریافت اطلاعات کارگاه با خطا مواجه شد.'));
    } finally {
      setIsLoading(false);
    }
  }, [workshopId]);

  useEffect(() => {
    void fetchWorkshop();
  }, [fetchWorkshop]);

  useEffect(() => {
    const client = createReconnectingWebSocket('/ws/me/', {
      onMessage: (data) => {
        if (data.type === 'unread.update') {
          void fetchWorkshop();
        }
      },
    });
    return () => client.close();
  }, [fetchWorkshop]);

  return (
    <AppShell
      title={workshop ? `کارگاه: ${workshop.title}` : 'نمای کلی کارگاه'}
      subtitle={
        workshop
          ? `${workshop.category_name} • ${workshop.rooms.length.toLocaleString('fa-IR')} اتاق کار مجزا`
          : 'مدیریت اتاق‌های کار نیروهای انتخاب‌شده'
      }
      headerAction={
        workshop ? (
          <Link to={`/requests/${workshop.request_id}`} className="btn-secondary btn-sm">
            جزئیات درخواست
          </Link>
        ) : undefined
      }
    >
      <div>
        <Link to="/rooms" className="btn-ghost btn-sm">
          <ArrowRight size={16} />
          <span>بازگشت به پیام‌ها</span>
        </Link>
      </div>

      {error && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}

      {isLoading || !workshop ? (
        <div className="panel-card loading-card">
          <div className="spinner" aria-hidden="true" />
          <p>در حال بارگذاری کارگاه...</p>
        </div>
      ) : (
        <div className="form-stack">
          <div className="section-box">
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.5rem' }}>
              <span className="workshop-group-icon">
                <Layers size={16} />
              </span>
              <strong>خلاصه پروژه کارگاه</strong>
            </div>
            <p style={{ margin: 0, color: 'var(--text-muted)' }}>{workshop.description}</p>
          </div>

          <div className="workshop-rooms-grid">
            {workshop.rooms.map((room) => {
              const statusMeta = ROOM_STATUS_BADGE[room.status];
              return (
                <article key={room.id} className="workshop-worker-card">
                  <div className="workshop-worker-top">
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                      <div className="room-avatar-box" style={{ width: 46, height: 46 }}>
                        {room.counterpart.avatar ? (
                          <img src={room.counterpart.avatar} alt={room.counterpart.full_name} />
                        ) : (
                          <UserIcon size={20} />
                        )}
                      </div>
                      <div>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                          <strong>{room.counterpart.full_name}</strong>
                          {room.counterpart.is_verified && (
                            <BadgeCheck size={14} style={{ color: 'var(--primary)' }} />
                          )}
                        </div>
                        {room.counterpart.headline && (
                          <div className="field-hint">{room.counterpart.headline}</div>
                        )}
                      </div>
                    </div>

                    <span className={statusMeta.cls}>{statusMeta.label}</span>
                  </div>

                  <p className="workshop-worker-lastmsg">
                    {room.last_message?.body || 'گفتگو آماده شروع است.'}
                  </p>

                  <div className="workshop-worker-actions">
                    <Link
                      to={`/workers/${room.counterpart.id}?request=${workshop.request_id}`}
                      className="btn-secondary btn-sm"
                    >
                      <Eye size={14} />
                      <span>پروفایل</span>
                    </Link>

                    <Link to={`/rooms/${room.id}`} className="btn-primary btn-sm" style={{ flex: 1 }}>
                      <MessageSquare size={14} />
                      <span>
                        ورود به اتاق
                        {room.unread_count > 0
                          ? ` (${room.unread_count.toLocaleString('fa-IR')} جدید)`
                          : ''}
                      </span>
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      )}
    </AppShell>
  );
}
