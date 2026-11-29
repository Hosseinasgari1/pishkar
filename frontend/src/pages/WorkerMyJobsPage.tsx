import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { extractApiErrorMessage } from '../api/client';
import { jobsApi } from '../api/jobsApi';
import { WorkerInvite } from '../api/types';
import { AppShell } from '../components/AppShell';
import { getWorkModeLabel, INVITE_STATUS_META } from '../components/jobLabels';

type FilterKind = 'all' | 'accepted' | 'selected' | 'past';

export function WorkerMyJobsPage() {
  const [history, setHistory] = useState<WorkerInvite[]>([]);
  const [filter, setFilter] = useState<FilterKind>('all');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadJobs = useCallback(async () => {
    try {
      const data = await jobsApi.getInvites();
      setHistory(data.history);
    } catch (err) {
      setError(extractApiErrorMessage(err, 'دریافت لیست کارها با خطا مواجه شد.'));
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadJobs();
    const timer = window.setInterval(() => {
      void loadJobs();
    }, 5000);
    return () => window.clearInterval(timer);
  }, [loadJobs]);

  const filtered = useMemo(() => {
    if (filter === 'accepted') {
      return history.filter((item) => item.status === 'accepted');
    }
    if (filter === 'selected') {
      return history.filter((item) => item.status === 'selected');
    }
    if (filter === 'past') {
      return history.filter((item) =>
        ['rejected', 'expired', 'not_selected'].includes(item.status)
      );
    }
    return history;
  }, [history, filter]);

  return (
    <AppShell
      title="کارهای من"
      subtitle="وضعیت کارهای پذیرفته‌شده، انتخاب‌شده و سوابق پیشین"
      headerAction={
        <Link to="/jobs/inbox" className="btn-secondary btn-sm">
          صندوق دعوت‌ها
        </Link>
      }
    >
      <div className="filter-tabs" role="tablist" aria-label="فیلتر وضعیت کارها">
        <button
          type="button"
          className={`filter-tab ${filter === 'all' ? 'is-active' : ''}`}
          onClick={() => setFilter('all')}
        >
          همه ({history.length})
        </button>
        <button
          type="button"
          className={`filter-tab ${filter === 'accepted' ? 'is-active' : ''}`}
          onClick={() => setFilter('accepted')}
        >
          در انتظار انتخاب
        </button>
        <button
          type="button"
          className={`filter-tab ${filter === 'selected' ? 'is-active' : ''}`}
          onClick={() => setFilter('selected')}
        >
          انتخاب‌شده
        </button>
        <button
          type="button"
          className={`filter-tab ${filter === 'past' ? 'is-active' : ''}`}
          onClick={() => setFilter('past')}
        >
          گذشته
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
          <p>در حال بارگذاری کارهای شما...</p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="panel-card" style={{ textAlign: 'center', padding: '2rem 1rem' }}>
          <p style={{ marginTop: 0, color: 'var(--text-muted)' }}>
            موردی در این بخش ثبت نشده است.
          </p>
          <Link to="/jobs/inbox" className="btn-primary btn-sm">
            مشاهده صندوق کارها
          </Link>
        </div>
      ) : (
        <div className="list-stack">
          {filtered.map((inv) => {
            const meta = INVITE_STATUS_META[inv.status];
            return (
              <Link key={inv.id} to={`/jobs/${inv.id}`} className="item-card">
                <div className="item-card-header">
                  <strong>
                    کار #{inv.job.id} — {inv.job.category.name}
                  </strong>
                  <span className={meta.badgeClass}>{meta.label}</span>
                </div>
                <p className="item-card-desc">
                  {inv.job.description.length > 130
                    ? `${inv.job.description.slice(0, 130)}...`
                    : inv.job.description}
                </p>
                <div className="item-card-meta">
                  <span>نحوه کار: {getWorkModeLabel(inv.job.work_mode)}</span>
                  <span>راند {inv.round}</span>
                  <span>مشاهده جزئیات ←</span>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </AppShell>
  );
}
