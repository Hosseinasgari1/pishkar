import { useEffect, useState } from 'react';
import { Briefcase, MessageSquare, PlusCircle, Search, Sparkles, Wallet, Wrench } from 'lucide-react';
import { Link } from 'react-router-dom';
import { chatApi } from '../api/chatApi';
import { jobsApi } from '../api/jobsApi';
import { profileApi } from '../api/profileApi';
import { EmployerJobRequest, ProfilePayload, WorkerInboxResponse } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { AppShell } from '../components/AppShell';
import { REQUEST_STATUS_META } from '../components/jobLabels';

export function DashboardPage() {
  const { user } = useAuth();

  const [profile, setProfile] = useState<ProfilePayload | null>(null);
  const [requests, setRequests] = useState<EmployerJobRequest[]>([]);
  const [inbox, setInbox] = useState<WorkerInboxResponse | null>(null);
  const [openJobsCount, setOpenJobsCount] = useState(0);
  const [unreadChatCount, setUnreadChatCount] = useState(0);

  useEffect(() => {
    let active = true;
    profileApi
      .getProfile()
      .then((data) => {
        if (active) setProfile(data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;

    async function fetchSummary() {
      try {
        const [reqs, invs, explore, unread] = await Promise.all([
          jobsApi.listRequests(),
          jobsApi.getInvites(),
          jobsApi.exploreJobs(),
          chatApi.getUnreadCount().catch(() => ({ unread_count: 0 })),
        ]);
        if (!active) return;
        setRequests(reqs);
        setInbox(invs);
        setOpenJobsCount(explore.results.length);
        setUnreadChatCount(unread.unread_count);
      } catch {
        // Ignore transient polling failures
      }
    }

    void fetchSummary();
    const timer = window.setInterval(() => {
      void fetchSummary();
    }, 5000);

    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  const searchingCount = requests.filter((r) => r.status === 'searching').length;
  const waitingSelectionCount = requests
    .filter((r) => r.status === 'searching')
    .reduce((sum, r) => sum + r.accepted_count, 0);

  const workerPendingCount = inbox?.pending_count ?? 0;

  return (
    <AppShell
      title={profile?.full_name ? `سلام، ${profile.full_name}` : 'خانه پیشکار'}
      subtitle="با یک حساب هم درخواست کار ثبت کنید و هم پروژه‌های فعال را انجام دهید"
    >
      <div className="hero-card">
        <div className="hero-top">
          <div>
            <span className="hero-eyebrow">پلتفرم یکپارچه پیشکار</span>
            <h2 className="hero-heading">چه کاری امروز انجام می‌دهید؟</h2>
          </div>
          {profile?.city && <span className="hero-pill">{profile.city}</span>}
        </div>

        <div className="hero-actions-grid">
          <Link to="/requests/new" className="hero-action-tile">
            <span className="hero-action-icon">
              <PlusCircle size={22} />
            </span>
            <div>
              <strong>ثبت درخواست کار</strong>
              <span>یافتن نیروی متخصص برای پروژه</span>
            </div>
          </Link>

          <Link to="/jobs/search" className="hero-action-tile">
            <span className="hero-action-icon">
              <Search size={22} />
            </span>
            <div>
              <strong>جستجوی کار ({openJobsCount})</strong>
              <span>مشاهده آگهی‌ها و اعلام آمادگی</span>
            </div>
          </Link>
        </div>
      </div>

      {!user?.worker_profile_completed && (
        <div className="callout-banner">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
            <span className="callout-icon">
              <Wrench size={20} />
            </span>
            <div>
              <strong>می‌خواهید به‌عنوان نیروی کار هم فعالیت کنید؟</strong>
              <div className="field-hint">
                مهارت‌ها و نحوه همکاری خود را در پروفایل ثبت کنید تا کارهای مرتبط به شما نمایش داده شوند.
              </div>
            </div>
          </div>
          <Link to="/profile?tab=worker" className="btn-primary btn-sm">
            ثبت مهارت‌ها
          </Link>
        </div>
      )}

      <div className="stats-grid">
        <div className="stat-card">
          <span className="stat-value">{searchingCount}</span>
          <span className="stat-label">درخواست‌های فعال من</span>
        </div>
        <div className="stat-card">
          <span className="stat-value">{waitingSelectionCount}</span>
          <span className="stat-label">نامزد آماده انتخاب</span>
        </div>
        <div className="stat-card">
          <span className="stat-value">{workerPendingCount}</span>
          <span className="stat-label">دعوت مستقیم جدید</span>
        </div>
      </div>

      <Link to="/rooms" className="callout-banner" style={{ textDecoration: 'none' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
          <span className="callout-icon">
            <MessageSquare size={20} />
          </span>
          <div>
            <strong>پیام‌ها و اتاق‌های کار</strong>
            <div className="field-hint">
              گفتگوی مستقیم، ارسال تصویر و فایل با نیروهای انتخاب‌شده و کارفرمایان
            </div>
          </div>
        </div>
        <span className="btn-secondary btn-sm">
          {unreadChatCount > 0 ? `${unreadChatCount} پیام جدید` : 'ورود به پیام‌ها'}
        </span>
      </Link>

      <Link to="/wallet" className="callout-banner" style={{ textDecoration: 'none' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
          <span className="callout-icon">
            <Wallet size={20} />
          </span>
          <div>
            <strong>کیف پول و پرداخت امانی</strong>
            <div className="field-hint">
              شارژ کیف پول، مشاهده تراکنش‌های دفتر کل و ثبت درخواست برداشت
            </div>
          </div>
        </div>
        <span className="btn-secondary btn-sm">مشاهده کیف پول</span>
      </Link>

      {inbox && inbox.pending.length > 0 && (
        <div className="panel-card panel-card--highlight">
          <div className="item-card-header">
            <h2 className="section-title" style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
              <Sparkles size={17} color="var(--primary)" />
              <span>دعوت‌های کاری جدید برای شما</span>
            </h2>
            <Link to="/jobs/search" style={{ fontSize: '0.84rem' }}>
              مشاهده همه
            </Link>
          </div>
          <div className="list-stack" style={{ marginTop: '0.65rem' }}>
            {inbox.pending.slice(0, 2).map((inv) => (
              <Link key={inv.id} to={`/jobs/${inv.id}`} className="item-card">
                <div className="item-card-header">
                  <strong>{inv.job.category.name}</strong>
                  <span className="pill pill-warning">دعوت مستقیم</span>
                </div>
                <p className="item-card-desc">
                  {inv.job.description.length > 90
                    ? `${inv.job.description.slice(0, 90)}...`
                    : inv.job.description}
                </p>
              </Link>
            ))}
          </div>
        </div>
      )}

      <div className="panel-card">
        <div className="item-card-header">
          <h2 className="section-title" style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
            <Briefcase size={17} color="var(--primary)" />
            <span>آخرین درخواست‌های ثبت‌شده من</span>
          </h2>
          <Link to="/my-jobs" style={{ fontSize: '0.84rem' }}>
            مدیریت کارها
          </Link>
        </div>

        {requests.length === 0 ? (
          <p className="field-hint" style={{ marginBottom: 0, marginTop: '0.6rem' }}>
            هنوز درخواستی ثبت نکرده‌اید. از دکمه «ثبت کار» در پایین صفحه شروع کنید.
          </p>
        ) : (
          <div className="list-stack" style={{ marginTop: '0.75rem' }}>
            {requests.slice(0, 3).map((req) => {
              const meta = REQUEST_STATUS_META[req.status];
              return (
                <Link key={req.id} to={`/requests/${req.id}`} className="item-card">
                  <div className="item-card-header">
                    <strong>
                      درخواست #{req.id} — {req.category.name}
                    </strong>
                    <span className={meta.badgeClass}>{meta.label}</span>
                  </div>
                  <p className="item-card-desc">
                    {req.description.length > 90
                      ? `${req.description.slice(0, 90)}...`
                      : req.description}
                  </p>
                  <div className="item-card-meta">
                    <span>پذیرفته‌شده: {req.accepted_count} نفر</span>
                    <span>در انتظار پاسخ: {req.pending_count} نفر</span>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </div>
    </AppShell>
  );
}
