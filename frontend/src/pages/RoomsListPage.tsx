import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BadgeCheck,
  Briefcase,
  ChevronLeft,
  Layers,
  MessageSquare,
  User as UserIcon,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { chatApi } from '../api/chatApi';
import { createReconnectingWebSocket } from '../api/chatWs';
import { extractApiErrorMessage } from '../api/client';
import { WorkRoomSummary } from '../api/types';
import { AppShell } from '../components/AppShell';

function formatMessageTime(isoDate: string | null): string {
  if (!isoDate) return '';
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  return sameDay
    ? d.toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString('fa-IR', { month: 'short', day: 'numeric' });
}

function getLastMessagePreview(room: WorkRoomSummary): string {
  const msg = room.last_message;
  if (!msg) return 'هنوز پیامی ثبت نشده است.';
  if (msg.kind === 'image') return msg.body ? `🖼️ ${msg.body}` : '🖼️ تصویر';
  if (msg.kind === 'file') return `📎 ${msg.attachment_name || 'فایل ضمیمه'}`;
  return msg.body;
}

const ROOM_STATUS_BADGE: Record<WorkRoomSummary['status'], { label: string; cls: string }> = {
  active: { label: 'فعال', cls: 'pill pill-success' },
  completed: { label: 'تکمیل‌شده', cls: 'pill pill-info' },
  cancelled: { label: 'لغوشده', cls: 'pill pill-muted' },
};

export function RoomsListPage() {
  const [rooms, setRooms] = useState<WorkRoomSummary[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [wsOpen, setWsOpen] = useState(false);

  const loadRooms = useCallback(async () => {
    try {
      const data = await chatApi.listRooms();
      setRooms(data);
      setError(null);
    } catch (err) {
      setError(extractApiErrorMessage(err, 'دریافت فهرست پیام‌ها با خطا مواجه شد.'));
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRooms();
  }, [loadRooms]);

  useEffect(() => {
    const client = createReconnectingWebSocket('/ws/me/', {
      onStatusChange: (status) => {
        setWsOpen(status === 'open');
      },
      onMessage: (data) => {
        if (data.type === 'unread.update') {
          void loadRooms();
        }
      },
    });
    return () => client.close();
  }, [loadRooms]);

  useEffect(() => {
    if (wsOpen) return;
    const timer = window.setInterval(() => {
      void loadRooms();
    }, 5000);
    return () => window.clearInterval(timer);
  }, [wsOpen, loadRooms]);

  // Group employer workshop rooms under their workshop header; keep standalone & worker rooms separate
  const { workshopGroups, standaloneRooms } = useMemo(() => {
    const groupsMap = new Map<
      number,
      { workshopId: number; title: string; categoryName: string; rooms: WorkRoomSummary[] }
    >();
    const standalone: WorkRoomSummary[] = [];

    for (const room of rooms) {
      if (room.my_role === 'employer' && room.workshop_id) {
        const existing = groupsMap.get(room.workshop_id);
        if (existing) {
          existing.rooms.push(room);
        } else {
          groupsMap.set(room.workshop_id, {
            workshopId: room.workshop_id,
            title: room.workshop_title || `کارگاه #${room.workshop_id}`,
            categoryName: room.job_summary.category_name,
            rooms: [room],
          });
        }
      } else {
        standalone.push(room);
      }
    }

    return {
      workshopGroups: Array.from(groupsMap.values()),
      standaloneRooms: standalone,
    };
  }, [rooms]);

  const renderRoomCard = (room: WorkRoomSummary) => {
    const statusMeta = ROOM_STATUS_BADGE[room.status];
    return (
      <Link key={room.id} to={`/rooms/${room.id}`} className="room-list-card">
        <div className="room-avatar-box">
          {room.counterpart.avatar ? (
            <img src={room.counterpart.avatar} alt={room.counterpart.full_name} />
          ) : (
            <UserIcon size={22} />
          )}
          {room.unread_count > 0 && (
            <span className="room-unread-dot">{room.unread_count.toLocaleString('fa-IR')}</span>
          )}
        </div>

        <div className="room-list-main">
          <div className="room-list-top">
            <div className="room-list-name-row">
              <strong>{room.counterpart.full_name}</strong>
              {room.counterpart.is_verified && (
                <BadgeCheck size={15} style={{ color: 'var(--primary)' }} />
              )}
              <span className="room-role-tag">
                {room.my_role === 'employer' ? 'نیروی کار' : 'کارفرما'}
              </span>
            </div>
            <span className="room-list-time">
              {formatMessageTime(room.last_message_at || room.created_at)}
            </span>
          </div>

          <div className="room-list-job-line">
            <span>{room.job_summary.category_name}</span>
            <span className={statusMeta.cls}>{statusMeta.label}</span>
          </div>

          <div className="room-list-bottom">
            <p className="room-list-preview">{getLastMessagePreview(room)}</p>
            <ChevronLeft size={16} className="room-list-arrow" />
          </div>
        </div>
      </Link>
    );
  };

  return (
    <AppShell
      title="پیام‌ها و اتاق‌های کار"
      subtitle="گفتگوی مستقیم کارفرما و نیروهای کار انتخاب‌شده"
      headerAction={
        <Link to="/my-jobs" className="btn-secondary btn-sm">
          <Briefcase size={15} />
          <span>کارهای من</span>
        </Link>
      }
    >
      {error && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}

      {isLoading ? (
        <div className="panel-card loading-card">
          <div className="spinner" aria-hidden="true" />
          <p>در حال بارگذاری اتاق‌های کار...</p>
        </div>
      ) : rooms.length === 0 ? (
        <div className="panel-card" style={{ textAlign: 'center', padding: '2.5rem 1.2rem' }}>
          <div className="profile-empty-icon" style={{ margin: '0 auto 0.75rem' }}>
            <MessageSquare size={24} />
          </div>
          <h2 style={{ margin: '0 0 0.35rem', fontSize: '1.05rem' }}>
            هنوز اتاق کاری برای شما باز نشده است
          </h2>
          <p style={{ margin: '0 0 1rem', color: 'var(--text-muted)', fontSize: '0.88rem' }}>
            پس از انتخاب نیروی کار توسط کارفرما، اتاق گفتگو و هماهنگی به‌صورت خودکار اینجا ساخته
            می‌شود.
          </p>
          <div style={{ display: 'flex', justifyContent: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
            <Link to="/requests/new" className="btn-primary btn-sm">
              ثبت درخواست کار
            </Link>
            <Link to="/jobs/search" className="btn-secondary btn-sm">
              جستجوی کار
            </Link>
          </div>
        </div>
      ) : (
        <div className="form-stack">
          {workshopGroups.map((group) => {
            const totalUnread = group.rooms.reduce((sum, r) => sum + r.unread_count, 0);
            return (
              <section key={group.workshopId} className="workshop-group-box">
                <div className="workshop-group-header">
                  <div className="workshop-group-title-wrap">
                    <span className="workshop-group-icon">
                      <Layers size={16} />
                    </span>
                    <div>
                      <h2 className="workshop-group-title">{group.title}</h2>
                      <span className="field-hint">
                        کارگاه • {group.categoryName} •{' '}
                        {group.rooms.length.toLocaleString('fa-IR')} اتاق کار
                      </span>
                    </div>
                  </div>
                  <Link
                    to={`/workshops/${group.workshopId}`}
                    className="btn-secondary btn-sm"
                  >
                    <span>نمای کلی کارگاه</span>
                    {totalUnread > 0 && (
                      <span className="pill pill-danger">
                        {totalUnread.toLocaleString('fa-IR')} جدید
                      </span>
                    )}
                  </Link>
                </div>

                <div className="list-stack">{group.rooms.map(renderRoomCard)}</div>
              </section>
            );
          })}

          {standaloneRooms.length > 0 && (
            <div className="list-stack">{standaloneRooms.map(renderRoomCard)}</div>
          )}
        </div>
      )}
    </AppShell>
  );
}
