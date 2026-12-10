import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BadgeCheck,
  Briefcase,
  Building2,
  ChevronLeft,
  ClipboardList,
  Layers,
  MessageSquare,
  Plus,
  Search,
  User as UserIcon,
  Users,
  X,
} from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { chatApi } from '../api/chatApi';
import { createReconnectingWebSocket } from '../api/chatWs';
import { extractApiErrorMessage } from '../api/client';
import { jobsApi } from '../api/jobsApi';
import { profileApi } from '../api/profileApi';
import {
  ColleagueCollaborationOffer,
  EmployerJobRequest,
  IncomingColleagueRequest,
  IncomingEndorsementRequest,
  IncomingWorkCaseConfirmation,
  SocialChannelSummary,
  VirtualCompanyInvitation,
  WorkerInboxResponse,
  WorkerInvite,
  WorkRoomSummary,
} from '../api/types';
import { AppShell } from '../components/AppShell';
import { MessengerComposeView } from '../components/MessengerComposeView';
import {
  getWorkModeLabel,
  INVITE_STATUS_META,
  REQUEST_STATUS_META,
} from '../components/jobLabels';

export type MessengerTab = 'chats' | 'requests' | 'received';
type ReceivedFilter = 'all' | 'pending' | 'accepted' | 'selected' | 'past';

function resolveTab(rawTab: string | null, fallback: MessengerTab): MessengerTab {
  if (rawTab === 'requests' || rawTab === 'employer') return 'requests';
  if (rawTab === 'received' || rawTab === 'worker') return 'received';
  if (rawTab === 'chats') return 'chats';
  return fallback;
}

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

function getRequestPreview(req: EmployerJobRequest): { text: string; highlight: boolean } {
  if (req.status === 'searching' && req.accepted_count > 0) {
    return {
      text: `${req.accepted_count.toLocaleString('fa-IR')} نفر اعلام آمادگی کرده‌اند — برای بررسی و انتخاب بزنید`,
      highlight: true,
    };
  }
  const desc = req.description.trim();
  if (!desc) return { text: 'بدون توضیحات اضافه', highlight: false };
  return {
    text: desc.length > 90 ? `${desc.slice(0, 90)}...` : desc,
    highlight: false,
  };
}

function getRequestLeadAvatar(req: EmployerJobRequest): string | null {
  const preferred =
    req.candidates.find((c) => c.status === 'selected' && c.avatar) ||
    req.candidates.find((c) => c.status === 'accepted' && c.avatar) ||
    req.candidates.find((c) => Boolean(c.avatar));
  return preferred?.avatar ?? null;
}

const ROOM_STATUS_BADGE: Record<WorkRoomSummary['status'], { label: string; cls: string }> = {
  active: { label: 'فعال', cls: 'pill pill-success' },
  completed: { label: 'تکمیل‌شده', cls: 'pill pill-info' },
  cancelled: { label: 'لغوشده', cls: 'pill pill-muted' },
};

const RECEIVED_FILTERS: { id: ReceivedFilter; label: string }[] = [
  { id: 'all', label: 'همه' },
  { id: 'pending', label: 'دعوت جدید' },
  { id: 'accepted', label: 'در انتظار انتخاب' },
  { id: 'selected', label: 'انتخاب‌شده' },
  { id: 'past', label: 'گذشته' },
];

export function RoomsListPage({ defaultTab = 'chats' }: { defaultTab?: MessengerTab }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = resolveTab(searchParams.get('tab'), defaultTab);

  const [receivedFilter, setReceivedFilter] = useState<ReceivedFilter>('all');
  const [query, setQuery] = useState('');

  const [rooms, setRooms] = useState<WorkRoomSummary[]>([]);
  const [requests, setRequests] = useState<EmployerJobRequest[]>([]);
  const [inbox, setInbox] = useState<WorkerInboxResponse | null>(null);
  const [verifications, setVerifications] = useState<IncomingEndorsementRequest[]>([]);
  const [respondingVerifId, setRespondingVerifId] = useState<number | null>(null);
  const [workCaseConfirmations, setWorkCaseConfirmations] = useState<
    IncomingWorkCaseConfirmation[]
  >([]);
  const [respondingWorkCaseId, setRespondingWorkCaseId] = useState<number | null>(null);
  const [colleagueRequests, setColleagueRequests] = useState<IncomingColleagueRequest[]>([]);
  const [respondingColleagueId, setRespondingColleagueId] = useState<number | null>(null);
  const [colleagueOffers, setColleagueOffers] = useState<ColleagueCollaborationOffer[]>([]);
  const [respondingOfferId, setRespondingOfferId] = useState<number | null>(null);
  const [socialChannels, setSocialChannels] = useState<SocialChannelSummary[]>([]);
  const [companyInvites, setCompanyInvites] = useState<VirtualCompanyInvitation[]>([]);
  const [respondingCompanyId, setRespondingCompanyId] = useState<number | null>(null);
  const [composeOpen, setComposeOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [wsOpen, setWsOpen] = useState(false);

  const loadAll = useCallback(async () => {
    try {
      const [
        roomsData,
        reqsData,
        inboxData,
        verifData,
        workCaseData,
        colleagueData,
        offersData,
        channelsData,
        companyInvitesData,
      ] = await Promise.all([
        chatApi.listRooms(),
        jobsApi.listRequests(),
        jobsApi.getInvites(),
        profileApi.getIncomingVerifications().catch(() => ({ pending_count: 0, results: [] })),
        profileApi
          .getIncomingWorkCaseConfirmations()
          .catch(() => ({ pending_count: 0, results: [] })),
        profileApi.getColleagueRequests().catch(() => ({ pending_count: 0, results: [] })),
        profileApi.getColleagueOffers().catch(() => ({ pending_count: 0, results: [] })),
        chatApi.listSocialChannels().catch(() => []),
        chatApi
          .listVirtualCompanyInvitations()
          .catch(() => ({ pending_count: 0, results: [] })),
      ]);
      setRooms(roomsData);
      setRequests(reqsData);
      setInbox(inboxData);
      setVerifications(verifData.results || []);
      setWorkCaseConfirmations(workCaseData.results || []);
      setColleagueRequests(colleagueData.results || []);
      setColleagueOffers(offersData.results || []);
      setSocialChannels(channelsData || []);
      setCompanyInvites(companyInvitesData.results || []);
      setError(null);
    } catch (err) {
      setError(extractApiErrorMessage(err, 'دریافت اطلاعات پیام‌رسان با خطا مواجه شد.'));
    } finally {
      setIsLoading(false);
    }
  }, []);

  const handleRespondCompanyInvite = async (id: number, decision: 'approve' | 'reject') => {
    setRespondingCompanyId(id);
    setError(null);
    try {
      const updated = await chatApi.respondVirtualCompanyInvitation(id, decision);
      setCompanyInvites((prev) => prev.map((item) => (item.id === id ? updated : item)));
      if (decision === 'approve') {
        void loadAll();
      }
    } catch (err) {
      setError(extractApiErrorMessage(err, 'ثبت پاسخ دعوت‌نامه شرکت مجازی ناموفق بود.'));
    } finally {
      setRespondingCompanyId(null);
    }
  };

  const handleRespondOffer = async (id: number, decision: 'approve' | 'reject') => {
    setRespondingOfferId(id);
    setError(null);
    try {
      const updated = await profileApi.respondColleagueOffer(id, decision);
      setColleagueOffers((prev) => prev.map((item) => (item.id === id ? updated : item)));
    } catch (err) {
      setError(extractApiErrorMessage(err, 'ثبت پاسخ پیشنهاد همکار ناموفق بود.'));
    } finally {
      setRespondingOfferId(null);
    }
  };

  const handleRespondColleague = async (id: number, decision: 'approve' | 'reject') => {
    setRespondingColleagueId(id);
    setError(null);
    try {
      const updated = await profileApi.respondColleagueRequest(id, decision);
      setColleagueRequests((prev) => prev.map((item) => (item.id === id ? updated : item)));
    } catch (err) {
      setError(extractApiErrorMessage(err, 'ثبت پاسخ درخواست همکاری ناموفق بود.'));
    } finally {
      setRespondingColleagueId(null);
    }
  };

  const handleRespondWorkCase = async (id: number, decision: 'approve' | 'reject') => {
    setRespondingWorkCaseId(id);
    setError(null);
    try {
      const updated = await profileApi.respondWorkCaseConfirmation(id, decision);
      setWorkCaseConfirmations((prev) => prev.map((item) => (item.id === id ? updated : item)));
    } catch (err) {
      setError(extractApiErrorMessage(err, 'ثبت پاسخ تایید پرونده کاری ناموفق بود.'));
    } finally {
      setRespondingWorkCaseId(null);
    }
  };

  const handleRespondVerification = async (id: number, decision: 'approve' | 'reject') => {
    setRespondingVerifId(id);
    setError(null);
    try {
      const updated = await profileApi.respondVerification(id, decision);
      setVerifications((prev) => prev.map((item) => (item.id === id ? updated : item)));
    } catch (err) {
      setError(extractApiErrorMessage(err, 'ثبت پاسخ درخواست تایید مهارت ناموفق بود.'));
    } finally {
      setRespondingVerifId(null);
    }
  };

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    const client = createReconnectingWebSocket('/ws/me/', {
      onStatusChange: (status) => {
        setWsOpen(status === 'open');
      },
      onMessage: (data) => {
        if (data.type === 'unread.update') {
          void loadAll();
        }
      },
    });
    return () => client.close();
  }, [loadAll]);

  useEffect(() => {
    const intervalMs = wsOpen && activeTab === 'chats' ? 15000 : 5000;
    const timer = window.setInterval(() => {
      void loadAll();
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [wsOpen, activeTab, loadAll]);

  const switchTab = (tab: MessengerTab) => {
    setSearchParams({ tab }, { replace: true });
  };

  const normalizedQuery = query.trim().toLowerCase();

  const filteredRooms = useMemo(() => {
    if (!normalizedQuery) return rooms;
    return rooms.filter((room) => {
      const haystack = [
        room.counterpart.full_name,
        room.job_summary.category_name,
        room.job_summary.description,
        room.workshop_title || '',
        room.last_message?.body || '',
        String(room.request_id),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(normalizedQuery);
    });
  }, [rooms, normalizedQuery]);

  // Group employer workshop rooms under their workshop header; keep standalone & worker rooms separate
  const { workshopGroups, standaloneRooms } = useMemo(() => {
    const groupsMap = new Map<
      number,
      { workshopId: number; title: string; categoryName: string; rooms: WorkRoomSummary[] }
    >();
    const standalone: WorkRoomSummary[] = [];

    for (const room of filteredRooms) {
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
  }, [filteredRooms]);

  const filteredRequests = useMemo(() => {
    if (!normalizedQuery) return requests;
    return requests.filter((req) => {
      const candidateNames = req.candidates.map((c) => c.full_name).join(' ');
      const haystack = [
        `#${req.id}`,
        String(req.id),
        req.category.name,
        req.description,
        candidateNames,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(normalizedQuery);
    });
  }, [requests, normalizedQuery]);

  const allWorkerInvites = useMemo(() => {
    if (!inbox) return [];
    return [...inbox.pending, ...inbox.history];
  }, [inbox]);

  const filteredInvites = useMemo(() => {
    let list = allWorkerInvites;
    if (receivedFilter === 'pending') {
      list = list.filter((i) => i.status === 'pending');
    } else if (receivedFilter === 'accepted') {
      list = list.filter((i) => i.status === 'accepted');
    } else if (receivedFilter === 'selected') {
      list = list.filter((i) => i.status === 'selected');
    } else if (receivedFilter === 'past') {
      list = list.filter((i) => ['rejected', 'expired', 'not_selected'].includes(i.status));
    }

    if (!normalizedQuery) return list;
    return list.filter((inv) => {
      const haystack = [
        `#${inv.job.id}`,
        String(inv.job.id),
        inv.job.category.name,
        inv.job.description,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(normalizedQuery);
    });
  }, [allWorkerInvites, receivedFilter, normalizedQuery]);

  const pendingVerificationsCount = useMemo(
    () => verifications.filter((v) => v.verification_status === 'pending').length,
    [verifications]
  );
  const pendingWorkCasesCount = useMemo(
    () =>
      workCaseConfirmations.filter((item) => item.employer_confirmation_status === 'pending')
        .length,
    [workCaseConfirmations]
  );
  const pendingColleaguesCount = useMemo(
    () => colleagueRequests.filter((item) => item.status === 'pending').length,
    [colleagueRequests]
  );
  const pendingColleagueOffersCount = useMemo(
    () =>
      colleagueOffers.filter(
        (item) => item.direction === 'incoming' && item.status === 'pending'
      ).length,
    [colleagueOffers]
  );
  const pendingCompanyInvitesCount = useMemo(
    () => companyInvites.filter((item) => item.status === 'invited').length,
    [companyInvites]
  );
  const filteredSocialChannels = useMemo(() => {
    if (!normalizedQuery) return socialChannels;
    return socialChannels.filter((ch) => {
      const text = [
        ch.title,
        ch.skill_category?.name || '',
        ch.last_message?.body || '',
        ch.channel_type_label,
      ]
        .join(' ')
        .toLowerCase();
      return text.includes(normalizedQuery);
    });
  }, [socialChannels, normalizedQuery]);
  const unreadChatsTotal = useMemo(
    () =>
      rooms.reduce((sum, r) => sum + (r.unread_count || 0), 0) +
      socialChannels.reduce((sum, ch) => sum + (ch.unread_count || 0), 0) +
      pendingVerificationsCount +
      pendingWorkCasesCount +
      pendingColleaguesCount +
      pendingColleagueOffersCount +
      pendingCompanyInvitesCount,
    [
      rooms,
      socialChannels,
      pendingVerificationsCount,
      pendingWorkCasesCount,
      pendingColleaguesCount,
      pendingColleagueOffersCount,
      pendingCompanyInvitesCount,
    ]
  );
  const requestsAttentionCount = useMemo(
    () => requests.filter((r) => r.status === 'searching' && r.accepted_count > 0).length,
    [requests]
  );
  const receivedPendingCount = inbox?.pending_count ?? 0;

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

  const renderRequestChatCard = (req: EmployerJobRequest) => {
    const statusMeta = REQUEST_STATUS_META[req.status];
    const leadAvatar = getRequestLeadAvatar(req);
    const preview = getRequestPreview(req);
    const needsAction = req.status === 'searching' && req.accepted_count > 0;

    return (
      <Link key={req.id} to={`/requests/${req.id}`} className="room-list-card">
        <div className="room-avatar-box room-avatar-box--request">
          {leadAvatar ? <img src={leadAvatar} alt={req.category.name} /> : <ClipboardList size={21} />}
          {needsAction && (
            <span className="room-unread-dot">{req.accepted_count.toLocaleString('fa-IR')}</span>
          )}
        </div>

        <div className="room-list-main">
          <div className="room-list-top">
            <div className="room-list-name-row">
              <strong>
                درخواست #{req.id.toLocaleString('fa-IR')} — {req.category.name}
              </strong>
              {req.is_urgent && <span className="pill pill-danger">فوری</span>}
            </div>
            <span className="room-list-time">
              {formatMessageTime(req.updated_at || req.created_at)}
            </span>
          </div>

          <div className="room-list-job-line">
            <span>
              {getWorkModeLabel(req.work_mode)} • {req.workers_needed.toLocaleString('fa-IR')} نفر •{' '}
              {req.accepted_count.toLocaleString('fa-IR')} پذیرش
            </span>
            <span className={statusMeta.badgeClass}>{statusMeta.label}</span>
          </div>

          <div className="room-list-bottom">
            <p
              className={`room-list-preview ${preview.highlight ? 'room-list-preview--highlight' : ''}`}
            >
              {preview.text}
            </p>
            <ChevronLeft size={16} className="room-list-arrow" />
          </div>
        </div>
      </Link>
    );
  };

  const renderInviteChatCard = (inv: WorkerInvite) => {
    const meta = INVITE_STATUS_META[inv.status];
    const targetHref = inv.status === 'selected' && inv.room_id ? `/rooms/${inv.room_id}` : `/jobs/${inv.id}`;
    const isPending = inv.status === 'pending';
    const desc = inv.job.description.trim();
    const previewText = isPending
      ? 'دعوت جدید برای شما — برای مشاهده و پاسخ بزنید'
      : inv.status === 'selected' && inv.room_id
        ? 'انتخاب شدید — ورود مستقیم به گفتگو و اتاق کار'
        : desc
          ? desc.length > 90
            ? `${desc.slice(0, 90)}...`
            : desc
          : 'بدون توضیحات اضافه';

    return (
      <Link key={inv.id} to={targetHref} className="room-list-card">
        <div className="room-avatar-box room-avatar-box--invite">
          <Briefcase size={21} />
          {isPending && <span className="room-unread-dot">جدید</span>}
        </div>

        <div className="room-list-main">
          <div className="room-list-top">
            <div className="room-list-name-row">
              <strong>
                کار #{inv.job.id.toLocaleString('fa-IR')} — {inv.job.category.name}
              </strong>
              {inv.job.is_urgent && <span className="pill pill-danger">فوری</span>}
            </div>
            <span className="room-list-time">{formatMessageTime(inv.created_at)}</span>
          </div>

          <div className="room-list-job-line">
            <span>
              {getWorkModeLabel(inv.job.work_mode)} • راند {inv.round.toLocaleString('fa-IR')}
            </span>
            <span className={meta.badgeClass}>{meta.label}</span>
          </div>

          <div className="room-list-bottom">
            <p className={`room-list-preview ${isPending ? 'room-list-preview--highlight' : ''}`}>
              {previewText}
            </p>
            <ChevronLeft size={16} className="room-list-arrow" />
          </div>
        </div>
      </Link>
    );
  };

  const renderSocialChannelCard = (ch: SocialChannelSummary) => {
    const unread = ch.unread_count > 0;
    const subTag =
      ch.channel_type === 'company'
        ? `شرکت مجازی • ${ch.skill_category?.name || 'تخصصی'} • ${ch.members_count.toLocaleString('fa-IR')} عضو`
        : ch.channel_type === 'group'
          ? `گروه همکاران • ${ch.members_count.toLocaleString('fa-IR')} عضو`
          : 'گفتگوی مستقیم همکار';
    const preview = ch.last_message?.body
      ? ch.last_message.body
      : 'گفتگو آماده ارسال پیام است.';

    return (
      <Link key={`social-${ch.id}`} to={`/messenger/${ch.id}`} className="room-list-card">
        <div
          className={`room-avatar-box ${
            ch.channel_type === 'company'
              ? 'room-avatar-box--company'
              : ch.channel_type === 'group'
                ? 'room-avatar-box--group'
                : ''
          }`}
        >
          {ch.channel_type === 'company' ? (
            <Building2 size={21} />
          ) : ch.channel_type === 'group' ? (
            <Users size={21} />
          ) : ch.counterpart?.avatar ? (
            <img src={ch.counterpart.avatar} alt={ch.title} />
          ) : (
            <UserIcon size={21} />
          )}
          {unread && (
            <span className="room-unread-dot">{ch.unread_count.toLocaleString('fa-IR')}</span>
          )}
        </div>

        <div className="room-list-main">
          <div className="room-list-top">
            <div className="room-list-name-row">
              <strong>{ch.title}</strong>
              {ch.channel_type === 'company' && (
                <span className="pill pill-info">شرکت مجازی</span>
              )}
              {ch.channel_type === 'group' && <span className="pill pill-success">گروه</span>}
            </div>
            <span className="room-list-time">
              {formatMessageTime(ch.last_message?.created_at || ch.last_message_at || ch.created_at)}
            </span>
          </div>

          <div className="room-list-job-line">
            <span>{subTag}</span>
          </div>

          <div className="room-list-bottom">
            <p className="room-list-preview">{preview}</p>
            <ChevronLeft size={16} className="room-list-arrow" />
          </div>
        </div>
      </Link>
    );
  };

  return (
    <AppShell hideTopBar hidePageHeader>
      {composeOpen ? (
        <MessengerComposeView onClose={() => setComposeOpen(false)} />
      ) : (
        <>
          {/* Fullscreen Messenger Search */}
          <div className="explore-search-bar" style={{ marginBottom: '0.65rem' }}>
            <Search size={17} className="explore-search-icon" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="جستجو در گفتگوها، درخواست‌ها و کارهای دریافتی..."
              className="explore-search-input"
              aria-label="جستجو در پیام‌رسان"
            />
            {query && (
              <button
                type="button"
                className="explore-search-clear"
                onClick={() => setQuery('')}
                aria-label="پاک کردن جستجو"
              >
                <X size={14} />
              </button>
            )}
          </div>

          {/* Instagram Direct-style Underline Tabs */}
          <div className="messenger-tabs-bar" role="tablist" aria-label="سربرگ‌های پیام‌رسان">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'chats'}
              className={`messenger-tab-btn ${activeTab === 'chats' ? 'is-active' : ''}`}
              onClick={() => switchTab('chats')}
            >
              <MessageSquare size={15} />
              <span>گفتگوها</span>
              {unreadChatsTotal > 0 ? (
                <span className="messenger-tab-badge is-alert">
                  {unreadChatsTotal.toLocaleString('fa-IR')}
                </span>
              ) : (
                <span className="messenger-tab-count">
                  {(rooms.length + socialChannels.length).toLocaleString('fa-IR')}
                </span>
              )}
            </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'requests'}
          className={`messenger-tab-btn ${activeTab === 'requests' ? 'is-active' : ''}`}
          onClick={() => switchTab('requests')}
        >
          <ClipboardList size={15} />
          <span>درخواست‌های من</span>
          {requestsAttentionCount > 0 ? (
            <span className="messenger-tab-badge is-alert">
              {requestsAttentionCount.toLocaleString('fa-IR')}
            </span>
          ) : (
            <span className="messenger-tab-count">{requests.length.toLocaleString('fa-IR')}</span>
          )}
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'received'}
          className={`messenger-tab-btn ${activeTab === 'received' ? 'is-active' : ''}`}
          onClick={() => switchTab('received')}
        >
          <Briefcase size={15} />
          <span>کارهای دریافتی</span>
          {receivedPendingCount > 0 ? (
            <span className="messenger-tab-badge is-alert">
              {receivedPendingCount.toLocaleString('fa-IR')}
            </span>
          ) : (
            <span className="messenger-tab-count">
              {allWorkerInvites.length.toLocaleString('fa-IR')}
            </span>
          )}
        </button>
      </div>

      {error && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}

      {isLoading ? (
        <div className="panel-card loading-card">
          <div className="spinner" aria-hidden="true" />
          <p>در حال بارگذاری پیام‌رسان...</p>
        </div>
      ) : activeTab === 'chats' ? (
        filteredRooms.length === 0 &&
        filteredSocialChannels.length === 0 &&
        verifications.length === 0 &&
        workCaseConfirmations.length === 0 &&
        colleagueRequests.length === 0 &&
        colleagueOffers.length === 0 &&
        companyInvites.length === 0 ? (
          <div className="panel-card" style={{ textAlign: 'center', padding: '2.5rem 1.2rem' }}>
            <div className="profile-empty-icon" style={{ margin: '0 auto 0.75rem' }}>
              <MessageSquare size={24} />
            </div>
            <h2 style={{ margin: '0 0 0.35rem', fontSize: '1.05rem' }}>
              {normalizedQuery ? 'گفتگویی با این جستجو پیدا نشد' : 'هنوز گفتگویی باز نشده است'}
            </h2>
            <p style={{ margin: '0 0 1rem', color: 'var(--text-muted)', fontSize: '0.88rem' }}>
              با همکاران خود گفتگوی مستقیم، گروه یا شرکت مجازی بسازید یا پس از تایید کار گفتگو را ادامه دهید.
            </p>
            <button
              type="button"
              className="btn-primary btn-sm"
              onClick={() => setComposeOpen(true)}
            >
              <Plus size={15} />
              <span>افزودن گفتگو</span>
            </button>
          </div>
        ) : (
          <div className="form-stack">
            {companyInvites.length > 0 && (
              <section className="verification-inbox-section">
                <div className="verification-inbox-heading">
                  <Building2 size={17} />
                  <span>دعوت‌نامه‌های شرکت مجازی</span>
                  {pendingCompanyInvitesCount > 0 && (
                    <span className="pill pill-info">
                      {pendingCompanyInvitesCount.toLocaleString('fa-IR')} در انتظار تایید
                    </span>
                  )}
                </div>
                <div className="list-stack">
                  {companyInvites.map((inv) => (
                    <div key={inv.id} className="verification-inbox-card">
                      <div className="verification-inbox-top">
                        <div className="room-avatar-box room-avatar-box--company">
                          <Building2 size={20} />
                        </div>
                        <div className="verification-inbox-info">
                          <div className="verification-inbox-title">
                            <strong>{inv.title}</strong>
                            {inv.skill_category && (
                              <span className="pill pill-info">{inv.skill_category.name}</span>
                            )}
                          </div>
                          <p className="verification-inbox-desc">
                            <strong>{inv.inviter_name}</strong> شما را به عضویت در این شرکت مجازی دعوت کرده است.
                            {inv.description ? ` (${inv.description})` : ''}
                          </p>
                        </div>
                      </div>
                      {inv.status === 'invited' ? (
                        <div className="verification-inbox-actions">
                          <button
                            type="button"
                            className="btn-primary btn-sm"
                            disabled={respondingCompanyId === inv.id}
                            onClick={() => void handleRespondCompanyInvite(inv.id, 'approve')}
                          >
                            {respondingCompanyId === inv.id
                              ? 'در حال ثبت...'
                              : 'تایید و عضویت در شرکت مجازی'}
                          </button>
                          <button
                            type="button"
                            className="btn-ghost btn-sm"
                            disabled={respondingCompanyId === inv.id}
                            onClick={() => void handleRespondCompanyInvite(inv.id, 'reject')}
                          >
                            رد دعوت
                          </button>
                        </div>
                      ) : (
                        <div className="verification-inbox-actions">
                          <span
                            className={`pill ${
                              inv.status === 'active' ? 'pill-success' : 'pill-danger'
                            }`}
                          >
                            {inv.status_label}
                          </span>
                          {inv.status === 'active' && (
                            <Link to={`/messenger/${inv.channel_id}`} className="btn-secondary btn-sm">
                              ورود به گفتگو
                            </Link>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            )}
            {filteredSocialChannels.length > 0 && (
              <div className="list-stack">{filteredSocialChannels.map(renderSocialChannelCard)}</div>
            )}
            {colleagueOffers.length > 0 && (
              <section className="verification-inbox-section">
                <div className="verification-inbox-heading">
                  <Briefcase size={17} />
                  <span>پیشنهادات کاری و همکاری بین همکاران</span>
                  {pendingColleagueOffersCount > 0 && (
                    <span className="pill pill-info">
                      {pendingColleagueOffersCount.toLocaleString('fa-IR')} جدید
                    </span>
                  )}
                </div>
                <div className="list-stack">
                  {colleagueOffers.map((offer) => {
                    const partnerId =
                      offer.direction === 'incoming' ? offer.sender_id : offer.recipient_id;
                    const partnerName =
                      offer.direction === 'incoming' ? offer.sender_name : offer.recipient_name;
                    const partnerAvatar =
                      offer.direction === 'incoming' ? offer.sender_avatar : offer.recipient_avatar;
                    return (
                      <div key={offer.id} className="verification-inbox-card">
                        <div className="verification-inbox-top">
                          <Link to={`/workers/${partnerId}`} className="room-avatar-box">
                            {partnerAvatar ? (
                              <img src={partnerAvatar} alt={partnerName} />
                            ) : (
                              <UserIcon size={20} />
                            )}
                          </Link>
                          <div className="verification-inbox-info">
                            <div className="verification-inbox-title">
                              <Link to={`/workers/${partnerId}`}>
                                <strong>{partnerName}</strong>
                              </Link>
                              <span className="pill pill-info">{offer.offer_type_label}</span>
                              {offer.direction === 'outgoing' && (
                                <span className="verification-inbox-handle">ارسال‌شده</span>
                              )}
                            </div>
                            <p className="verification-inbox-desc">
                              <strong>{offer.title}</strong>
                              {offer.message ? ` — ${offer.message}` : ''}
                            </p>
                          </div>
                        </div>
                        <div className="verification-inbox-actions">
                          {offer.job_request_id && (
                            <Link
                              to={`/jobs/explore/${offer.job_request_id}`}
                              className="btn-secondary btn-sm"
                            >
                              مشاهده کار #{offer.job_request_id}
                            </Link>
                          )}
                          {offer.direction === 'incoming' && offer.status === 'pending' ? (
                            <>
                              <button
                                type="button"
                                className="btn-primary btn-sm"
                                disabled={respondingOfferId === offer.id}
                                onClick={() => void handleRespondOffer(offer.id, 'approve')}
                              >
                                {respondingOfferId === offer.id
                                  ? 'در حال ثبت...'
                                  : 'پذیرش همکاری'}
                              </button>
                              <button
                                type="button"
                                className="btn-ghost btn-sm"
                                disabled={respondingOfferId === offer.id}
                                onClick={() => void handleRespondOffer(offer.id, 'reject')}
                              >
                                رد پیشنهاد
                              </button>
                            </>
                          ) : (
                            <span
                              className={`pill ${
                                offer.status === 'accepted'
                                  ? 'pill-success'
                                  : offer.status === 'rejected'
                                    ? 'pill-danger'
                                    : 'pill-info'
                              }`}
                            >
                              {offer.status_label}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}
            {colleagueRequests.length > 0 && (
              <section className="verification-inbox-section">
                <div className="verification-inbox-heading">
                  <Users size={17} />
                  <span>درخواست‌های همکاری</span>
                  {pendingColleaguesCount > 0 && (
                    <span className="pill pill-info">
                      {pendingColleaguesCount.toLocaleString('fa-IR')} در انتظار تایید
                    </span>
                  )}
                </div>
                <div className="list-stack">
                  {colleagueRequests.map((req) => (
                    <div key={req.id} className="verification-inbox-card">
                      <div className="verification-inbox-top">
                        <Link to={`/workers/${req.requester_id}`} className="room-avatar-box">
                          {req.requester_avatar ? (
                            <img src={req.requester_avatar} alt={req.requester_name} />
                          ) : (
                            <UserIcon size={20} />
                          )}
                        </Link>
                        <div className="verification-inbox-info">
                          <div className="verification-inbox-title">
                            <Link to={`/workers/${req.requester_id}`}>
                              <strong>{req.requester_name}</strong>
                            </Link>
                            {req.requester_username && (
                              <span className="verification-inbox-handle">
                                @{req.requester_username}
                              </span>
                            )}
                          </div>
                          <p className="verification-inbox-desc">
                            درخواست ایجاد ارتباط <strong>همکاری</strong> برای تبادل پیشنهادات
                            کاری مرتبط و پروژه‌های مشترک ارسال کرده است.
                          </p>
                        </div>
                      </div>
                      {req.status === 'pending' ? (
                        <div className="verification-inbox-actions">
                          <button
                            type="button"
                            className="btn-primary btn-sm"
                            disabled={respondingColleagueId === req.id}
                            onClick={() => void handleRespondColleague(req.id, 'approve')}
                          >
                            {respondingColleagueId === req.id
                              ? 'در حال ثبت...'
                              : 'پذیرش همکاری'}
                          </button>
                          <button
                            type="button"
                            className="btn-ghost btn-sm"
                            disabled={respondingColleagueId === req.id}
                            onClick={() => void handleRespondColleague(req.id, 'reject')}
                          >
                            رد درخواست
                          </button>
                        </div>
                      ) : (
                        <div className="verification-inbox-actions">
                          <span
                            className={`pill ${req.status === 'accepted' ? 'pill-success' : 'pill-danger'
                              }`}
                          >
                            {req.status_label}
                          </span>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            )}
            {verifications.length > 0 && (
              <section className="verification-inbox-section">
                <div className="verification-inbox-heading">
                  <BadgeCheck size={17} />
                  <span>درخواست‌های تایید مهارت همکاران</span>
                  {pendingVerificationsCount > 0 && (
                    <span className="pill pill-info">
                      {pendingVerificationsCount.toLocaleString('fa-IR')} در انتظار تایید
                    </span>
                  )}
                </div>
                <div className="list-stack">
                  {verifications.map((verif) => (
                    <div key={verif.id} className="verification-inbox-card">
                      <div className="verification-inbox-top">
                        <div className="room-avatar-box">
                          {verif.requester_avatar ? (
                            <img src={verif.requester_avatar} alt={verif.requester_name} />
                          ) : (
                            <UserIcon size={20} />
                          )}
                        </div>
                        <div className="verification-inbox-info">
                          <div className="verification-inbox-title">
                            <strong>{verif.requester_name}</strong>
                            <span className="verification-inbox-handle">@{verif.requester_username}</span>
                          </div>
                          <p className="verification-inbox-desc">
                            درخواست احراز و تایید مهارت <strong>«{verif.skill_name}»</strong> را برای شما ارسال کرده است.
                          </p>
                          <span className="room-list-time">{formatMessageTime(verif.created_at)}</span>
                        </div>
                      </div>

                      {verif.verification_status === 'pending' ? (
                        <div className="verification-inbox-actions">
                          <button
                            type="button"
                            className="btn-primary btn-sm"
                            disabled={respondingVerifId === verif.id}
                            onClick={() => void handleRespondVerification(verif.id, 'approve')}
                          >
                            {respondingVerifId === verif.id ? 'در حال ثبت...' : 'تایید مهارت'}
                          </button>
                          <button
                            type="button"
                            className="btn-ghost btn-sm"
                            disabled={respondingVerifId === verif.id}
                            onClick={() => void handleRespondVerification(verif.id, 'reject')}
                          >
                            رد درخواست
                          </button>
                        </div>
                      ) : (
                        <div className="verification-inbox-actions">
                          <span
                            className={`pill ${verif.verification_status === 'verified' ? 'pill-success' : 'pill-danger'
                              }`}
                          >
                            {verif.verification_status === 'verified' ? 'تایید شد' : 'رد شد'}
                          </span>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            )}
            {workCaseConfirmations.length > 0 && (
              <section className="verification-inbox-section">
                <div className="verification-inbox-heading">
                  <Briefcase size={17} />
                  <span>درخواست‌های تایید پرونده کاری (به‌عنوان کارفرما)</span>
                  {pendingWorkCasesCount > 0 && (
                    <span className="pill pill-info">
                      {pendingWorkCasesCount.toLocaleString('fa-IR')} در انتظار تایید
                    </span>
                  )}
                </div>
                <div className="list-stack">
                  {workCaseConfirmations.map((wc) => (
                    <div key={`wc-${wc.id}`} className="verification-inbox-card">
                      <div className="verification-inbox-top">
                        <div className="room-avatar-box">
                          {wc.worker_avatar ? (
                            <img src={wc.worker_avatar} alt={wc.worker_name} />
                          ) : (
                            <UserIcon size={20} />
                          )}
                        </div>
                        <div className="verification-inbox-info">
                          <div className="verification-inbox-title">
                            <strong>{wc.worker_name}</strong>
                            <span className="verification-inbox-handle">@{wc.worker_username}</span>
                            {wc.is_pishkar_project && (
                              <span className="pill pill-info">پروژه پیشکار</span>
                            )}
                          </div>
                          <p className="verification-inbox-desc">
                            شما را به‌عنوان کارفرمای پرونده کاری{' '}
                            <strong>«{wc.description || wc.title}»</strong>
                            {wc.skill_name ? ` (${wc.skill_name})` : ''} معرفی کرده است.
                          </p>
                          <span className="room-list-time">
                            پیشرفت: {wc.progress_percent.toLocaleString('fa-IR')}٪ •{' '}
                            {formatMessageTime(wc.created_at)}
                          </span>
                        </div>
                      </div>

                      {wc.employer_confirmation_status === 'pending' ? (
                        <div className="verification-inbox-actions">
                          <button
                            type="button"
                            className="btn-primary btn-sm"
                            disabled={respondingWorkCaseId === wc.id}
                            onClick={() => void handleRespondWorkCase(wc.id, 'approve')}
                          >
                            {respondingWorkCaseId === wc.id
                              ? 'در حال ثبت...'
                              : 'تایید می‌کنم (کارفرما بودم)'}
                          </button>
                          <button
                            type="button"
                            className="btn-ghost btn-sm"
                            disabled={respondingWorkCaseId === wc.id}
                            onClick={() => void handleRespondWorkCase(wc.id, 'reject')}
                          >
                            رد درخواست
                          </button>
                        </div>
                      ) : (
                        <div className="verification-inbox-actions">
                          <span
                            className={`pill ${wc.employer_confirmation_status === 'verified'
                              ? 'pill-success'
                              : 'pill-danger'
                              }`}
                          >
                            {wc.employer_confirmation_status === 'verified'
                              ? 'تایید شد'
                              : 'رد شد'}
                          </span>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            )}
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
                          {group.rooms.length.toLocaleString('fa-IR')} گفتگو
                        </span>
                      </div>
                    </div>
                    <Link to={`/workshops/${group.workshopId}`} className="btn-secondary btn-sm">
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
        )
      ) : activeTab === 'requests' ? (
        filteredRequests.length === 0 ? (
          <div className="panel-card" style={{ textAlign: 'center', padding: '2.4rem 1rem' }}>
            <div className="profile-empty-icon" style={{ margin: '0 auto 0.75rem' }}>
              <ClipboardList size={24} />
            </div>
            <p style={{ marginTop: 0, color: 'var(--text-muted)' }}>
              {normalizedQuery
                ? 'درخواستی با این جستجو پیدا نشد.'
                : 'هنوز درخواست کاری ثبت نکرده‌اید.'}
            </p>
            <Link to="/requests/new" className="btn-primary btn-sm">
              ثبت اولین درخواست کار
            </Link>
          </div>
        ) : (
          <div className="list-stack">{filteredRequests.map(renderRequestChatCard)}</div>
        )
      ) : (
        <>
          <div className="filter-tabs" style={{ marginBottom: '0.75rem' }}>
            {RECEIVED_FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                className={`filter-tab ${receivedFilter === f.id ? 'is-active' : ''}`}
                onClick={() => setReceivedFilter(f.id)}
              >
                {f.label}
                {f.id === 'all' && ` (${allWorkerInvites.length.toLocaleString('fa-IR')})`}
              </button>
            ))}
          </div>

          {filteredInvites.length === 0 ? (
            <div className="panel-card" style={{ textAlign: 'center', padding: '2.4rem 1rem' }}>
              <div className="profile-empty-icon" style={{ margin: '0 auto 0.75rem' }}>
                <Briefcase size={24} />
              </div>
              <p style={{ marginTop: 0, color: 'var(--text-muted)' }}>
                {normalizedQuery ? 'کاری با این جستجو پیدا نشد.' : 'کاری در این بخش وجود ندارد.'}
              </p>
              <Link to="/jobs/search" className="btn-primary btn-sm">
                رفتن به جستجوی کار
              </Link>
            </div>
          ) : (
            <div className="list-stack">{filteredInvites.map(renderInviteChatCard)}</div>
          )}
        </>
      )}

          <button
            type="button"
            className="messenger-compose-fab"
            onClick={() => setComposeOpen(true)}
            aria-label="افزودن گفتگو"
            title="افزودن گفتگو"
          >
            <Plus size={24} />
          </button>
        </>
      )}
    </AppShell>
  );
}
