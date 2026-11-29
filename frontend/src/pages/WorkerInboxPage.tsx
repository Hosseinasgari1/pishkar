import { useCallback, useEffect, useState } from 'react';
import { Clock } from 'lucide-react';
import { Link } from 'react-router-dom';
import { extractApiErrorMessage } from '../api/client';
import { jobsApi } from '../api/jobsApi';
import { WorkerInboxResponse } from '../api/types';
import { AppShell } from '../components/AppShell';
import {
  formatCountdownMmSs,
  formatRemainingSeconds,
  getWorkModeLabel,
  INVITE_STATUS_META,
} from '../components/jobLabels';

export function WorkerInboxPage() {
  const [inbox, setInbox] = useState<WorkerInboxResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const fetchInbox = useCallback(async () => {
    try {
      const data = await jobsApi.getInvites();
      setInbox(data);
    } catch (err) {
      setError(extractApiErrorMessage(err, 'دریافت صندوق کارها با خطا مواجه شد.'));
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchInbox();
    const pollTimer = window.setInterval(() => {
      void fetchInbox();
    }, 5000);
    return () => window.clearInterval(pollTimer);
  }, [fetchInbox]);

  useEffect(() => {
    const tick = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(tick);
  }, []);

  return (
    <AppShell
      title="صندوق کارها"
      subtitle="دعوت‌های کاری جدید آماده پاسخ‌گویی (به‌روزرسانی هر ۵ ثانیه)"
      headerAction={
        inbox ? (
          <span className="pill">{inbox.pending_count} دعوت جدید</span>
        ) : undefined
      }
    >
      {error && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}

      {isLoading || !inbox ? (
        <div className="panel-card loading-card">
          <div className="spinner" aria-hidden="true" />
          <p>در حال دریافت دعوت‌ها...</p>
        </div>
      ) : (
        <div className="form-stack">
          <div className="panel-card">
            <h2 className="section-title">دعوت‌های جدید ({inbox.pending.length})</h2>
            {inbox.pending.length === 0 ? (
              <p className="field-hint" style={{ margin: 0 }}>
                در حال حاضر دعوت جدیدی برای پاسخ‌گویی ندارید. صندوق به‌صورت خودکار به‌روز می‌شود.
              </p>
            ) : (
              <div className="list-stack">
                {inbox.pending.map((inv) => {
                  const remaining = formatRemainingSeconds(inv.expires_at, nowMs);
                  return (
                    <Link key={inv.id} to={`/jobs/${inv.id}`} className="item-card">
                      <div className="item-card-header">
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                          <strong>{inv.job.category.name}</strong>
                          {inv.job.is_urgent && <span className="pill pill-danger">فوری</span>}
                        </div>
                        <span className="pill pill-warning" style={{ gap: '0.3rem' }}>
                          <Clock size={13} />
                          <span dir="ltr">{formatCountdownMmSs(remaining)}</span>
                        </span>
                      </div>

                      <p className="item-card-desc">
                        {inv.job.description.length > 130
                          ? `${inv.job.description.slice(0, 130)}...`
                          : inv.job.description}
                      </p>

                      <div className="item-card-meta">
                        <span>نحوه کار: {getWorkModeLabel(inv.job.work_mode)}</span>
                        <span>نیروی مورد نیاز: {inv.job.workers_needed} نفر</span>
                        <span>مشاهده و پاسخ ←</span>
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </div>

          {inbox.history.length > 0 && (
            <div className="panel-card">
              <div className="item-card-header">
                <h2 className="section-title" style={{ margin: 0 }}>
                  تاریخچه اخیر ({inbox.history.length})
                </h2>
                <Link to="/jobs/my" style={{ fontSize: '0.84rem' }}>
                  همه کارهای من
                </Link>
              </div>
              <div className="list-stack" style={{ marginTop: '0.75rem' }}>
                {inbox.history.slice(0, 3).map((inv) => {
                  const meta = INVITE_STATUS_META[inv.status];
                  return (
                    <Link key={inv.id} to={`/jobs/${inv.id}`} className="item-card">
                      <div className="item-card-header">
                        <strong>
                          درخواست #{inv.job.id} — {inv.job.category.name}
                        </strong>
                        <span className={meta.badgeClass}>{meta.label}</span>
                      </div>
                      <p className="item-card-desc">
                        {inv.job.description.length > 120
                          ? `${inv.job.description.slice(0, 120)}...`
                          : inv.job.description}
                      </p>
                    </Link>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </AppShell>
  );
}
