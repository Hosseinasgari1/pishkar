import { useCallback, useEffect, useState } from 'react';
import { ArrowRight, Check, Clock, MessageSquare, Users, X } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { extractApiErrorMessage } from '../api/client';
import { jobsApi } from '../api/jobsApi';
import { WorkerInvite } from '../api/types';
import { AppShell } from '../components/AppShell';
import { JobLocationBanner } from '../components/JobLocationBanner';
import { SendColleagueOfferModal } from '../components/ProfileNetworkModal';
import {
  formatCountdownMmSs,
  formatRemainingSeconds,
  getWorkModeLabel,
  INVITE_STATUS_META,
} from '../components/jobLabels';

export function WorkerInviteDetailPage() {
  const { inviteId } = useParams<{ inviteId: string }>();
  const id = Number(inviteId);

  const [invite, setInvite] = useState<WorkerInvite | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isActing, setIsActing] = useState(false);
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const fetchInvite = useCallback(async () => {
    if (!id) return;
    try {
      const data = await jobsApi.getInviteDetail(id);
      setInvite(data);
    } catch (err) {
      setError(extractApiErrorMessage(err, 'دریافت جزئیات دعوت با خطا مواجه شد.'));
    } finally {
      setIsLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void fetchInvite();
  }, [fetchInvite]);

  useEffect(() => {
    if (!invite || (invite.status !== 'pending' && invite.status !== 'accepted')) {
      return;
    }
    const poll = window.setInterval(() => {
      void fetchInvite();
    }, 5000);
    return () => window.clearInterval(poll);
  }, [invite, fetchInvite]);

  useEffect(() => {
    if (!invite || invite.status !== 'pending') return;
    const tick = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(tick);
  }, [invite]);

  async function handleAccept() {
    if (!invite || isActing) return;
    setIsActing(true);
    setError(null);
    try {
      const updated = await jobsApi.acceptInvite(invite.id);
      setInvite(updated);
    } catch (err) {
      setError(extractApiErrorMessage(err, 'ثبت پذیرش با خطا مواجه شد.'));
      await fetchInvite();
    } finally {
      setIsActing(false);
    }
  }

  async function handleReject() {
    if (!invite || isActing) return;
    setIsActing(true);
    setError(null);
    try {
      const updated = await jobsApi.rejectInvite(invite.id);
      setInvite(updated);
    } catch (err) {
      setError(extractApiErrorMessage(err, 'رد کردن دعوت با خطا مواجه شد.'));
      await fetchInvite();
    } finally {
      setIsActing(false);
    }
  }

  const remaining = invite ? formatRemainingSeconds(invite.expires_at, nowMs) : 0;

  return (
    <AppShell
      title={invite ? `دعوت کار #${invite.job.id} — ${invite.job.category.name}` : 'جزئیات کار'}
      subtitle="جزئیات درخواست کار و اعلام آمادگی"
      headerAction={
        invite ? (
          <span className={INVITE_STATUS_META[invite.status].badgeClass}>
            {INVITE_STATUS_META[invite.status].label}
          </span>
        ) : undefined
      }
    >
      <div>
        <Link to="/jobs/search" className="btn-ghost btn-sm">
          <ArrowRight size={16} />
          <span>بازگشت به جستجو</span>
        </Link>
      </div>

      {error && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}

      {isLoading || !invite ? (
        <div className="loading-card">
          <div className="spinner" aria-hidden="true" />
          <p>در حال بارگذاری جزئیات کار...</p>
        </div>
      ) : (
        <div className="form-stack">
          {invite.status === 'pending' && (
            <div className="dev-code-box" style={{ marginBottom: 0 }}>
              <div className="dev-code-body">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
                  <Clock size={16} />
                  <span>زمان باقی‌مانده برای پاسخ:</span>
                </span>
                <strong dir="ltr" style={{ fontSize: '1.1rem' }}>
                  {formatCountdownMmSs(remaining)}
                </strong>
              </div>
            </div>
          )}

          {invite.status === 'accepted' && (
            <div className="alert alert-success" style={{ marginBottom: 0 }}>
              اعلام آمادگی شما ثبت شد. منتظر انتخاب نهایی کارفرما بمانید.
            </div>
          )}

          {invite.status === 'selected' && (
            <div
              className="alert alert-success"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '0.75rem',
                flexWrap: 'wrap',
                marginBottom: 0,
              }}
            >
              <span>تبریک! کارفرما شما را برای این کار انتخاب کرده است.</span>
              {invite.room_id && (
                <Link to={`/rooms/${invite.room_id}`} className="btn-primary btn-sm">
                  <MessageSquare size={15} />
                  <span>ورود به اتاق کار</span>
                </Link>
              )}
            </div>
          )}

          <div className="section-box">
            <h2 className="section-title">شرح کار</h2>
            <p style={{ marginTop: 0 }}>{invite.job.description}</p>

            <div className="item-card-meta">
              <span>دسته‌بندی: {invite.job.category.name}</span>
              <span>نحوه کار: {getWorkModeLabel(invite.job.work_mode)}</span>
              <span>نیروی مورد نیاز: {invite.job.workers_needed} نفر</span>
              {invite.job.is_urgent && <span className="pill pill-danger">فوری</span>}
              {invite.job.start_at && (
                <span>شروع: {new Date(invite.job.start_at).toLocaleString('fa-IR')}</span>
              )}
            </div>

            <JobLocationBanner
              address={invite.job.address}
              lat={invite.job.lat}
              lng={invite.job.lng}
            />

            {Object.keys(invite.job.metrics || {}).length > 0 && (
              <div className="dashboard-summary" style={{ marginTop: '0.75rem', marginBottom: 0 }}>
                {Object.entries(invite.job.metrics).map(([key, value]) => (
                  <div key={key} className="summary-row">
                    <span className="summary-label">{key}</span>
                    <strong>{String(value)}</strong>
                  </div>
                ))}
              </div>
            )}

            {invite.job.media.length > 0 && (
              <div className="media-grid">
                {invite.job.media.map((m) => (
                  <div key={m.id} className="media-card">
                    {m.kind === 'image' ? (
                      <a href={m.url} target="_blank" rel="noreferrer">
                        <img src={m.url} alt="تصویر درخواست" className="media-thumb" />
                      </a>
                    ) : (
                      <video src={m.url} controls className="media-thumb" />
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {invite.status === 'pending' && (
            <div className="step-actions">
              <button
                type="button"
                className="btn-primary"
                style={{ flex: 1 }}
                disabled={isActing || remaining === 0}
                onClick={() => void handleAccept()}
              >
                <Check size={17} />
                <span>قبول</span>
              </button>

              <button
                type="button"
                className="btn-secondary"
                style={{ flex: 1 }}
                disabled={isActing}
                onClick={() => void handleReject()}
              >
                <X size={17} />
                <span>رد</span>
              </button>
            </div>
          )}

          <button
            type="button"
            className="btn-secondary btn-full"
            onClick={() => setShareModalOpen(true)}
          >
            <Users size={16} />
            <span>ارسال پیشنهاد همکاری / معرفی این کار به همکار</span>
          </button>
        </div>
      )}

      {invite && (
        <SendColleagueOfferModal
          open={shareModalOpen}
          onClose={() => setShareModalOpen(false)}
          jobRequestId={invite.job.id}
          defaultTitle={`${invite.job.category.name} (#${invite.job.id})`}
        />
      )}
    </AppShell>
  );
}
