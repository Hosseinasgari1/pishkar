import { useCallback, useEffect, useMemo, useState } from 'react';
import { Briefcase, ClipboardList, PlusCircle } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { extractApiErrorMessage } from '../api/client';
import { jobsApi } from '../api/jobsApi';
import { EmployerJobRequest, WorkerInboxResponse } from '../api/types';
import { AppShell } from '../components/AppShell';
import {
  getWorkModeLabel,
  INVITE_STATUS_META,
  REQUEST_STATUS_META,
} from '../components/jobLabels';

type MainTab = 'employer' | 'worker';
type WorkerFilter = 'all' | 'pending' | 'accepted' | 'selected' | 'past';

export function MyJobsHubPage({ defaultTab = 'employer' }: { defaultTab?: MainTab }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTab = (searchParams.get('tab') as MainTab) || defaultTab;
  const [activeTab, setActiveTab] = useState<MainTab>(
    initialTab === 'worker' ? 'worker' : 'employer'
  );
  const [workerFilter, setWorkerFilter] = useState<WorkerFilter>('all');

  const [requests, setRequests] = useState<EmployerJobRequest[]>([]);
  const [inbox, setInbox] = useState<WorkerInboxResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const [reqs, invs] = await Promise.all([
        jobsApi.listRequests(),
        jobsApi.getInvites(),
      ]);
      setRequests(reqs);
      setInbox(invs);
      setError(null);
    } catch (err) {
      setError(extractApiErrorMessage(err, 'بارگذاری اطلاعات کارها با خطا مواجه شد.'));
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
    const timer = window.setInterval(() => {
      void loadAll();
    }, 5000);
    return () => window.clearInterval(timer);
  }, [loadAll]);

  function switchTab(tab: MainTab) {
    setActiveTab(tab);
    setSearchParams({ tab }, { replace: true });
  }

  const allWorkerInvites = useMemo(() => {
    if (!inbox) return [];
    return [...inbox.pending, ...inbox.history];
  }, [inbox]);

  const filteredWorkerInvites = useMemo(() => {
    if (workerFilter === 'pending') {
      return allWorkerInvites.filter((i) => i.status === 'pending');
    }
    if (workerFilter === 'accepted') {
      return allWorkerInvites.filter((i) => i.status === 'accepted');
    }
    if (workerFilter === 'selected') {
      return allWorkerInvites.filter((i) => i.status === 'selected');
    }
    if (workerFilter === 'past') {
      return allWorkerInvites.filter((i) =>
        ['rejected', 'expired', 'not_selected'].includes(i.status)
      );
    }
    return allWorkerInvites;
  }, [allWorkerInvites, workerFilter]);

  return (
    <AppShell
      title="کارهای من"
      subtitle="مدیریت درخواست‌های ثبت‌شده و کارهایی که پذیرفته‌اید"
      headerAction={
        <Link to="/requests/new" className="btn-primary btn-sm">
          <PlusCircle size={15} />
          <span>ثبت کار</span>
        </Link>
      }
    >
      <div className="segmented-control" role="tablist" aria-label="بخش کارهای من">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'employer'}
          className={`segmented-btn ${activeTab === 'employer' ? 'is-active' : ''}`}
          onClick={() => switchTab('employer')}
        >
          <ClipboardList size={16} />
          <span>درخواست‌های من ({requests.length})</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'worker'}
          className={`segmented-btn ${activeTab === 'worker' ? 'is-active' : ''}`}
          onClick={() => switchTab('worker')}
        >
          <Briefcase size={16} />
          <span>کارهای دریافتی من ({allWorkerInvites.length})</span>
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
          <p>در حال دریافت لیست...</p>
        </div>
      ) : activeTab === 'employer' ? (
        requests.length === 0 ? (
          <div className="panel-card" style={{ textAlign: 'center', padding: '2.2rem 1rem' }}>
            <p style={{ marginTop: 0, color: 'var(--text-muted)' }}>
              هنوز درخواست کاری ثبت نکرده‌اید.
            </p>
            <Link to="/requests/new" className="btn-primary">
              ثبت اولین درخواست کار
            </Link>
          </div>
        ) : (
          <div className="list-stack">
            {requests.map((req) => {
              const statusMeta = REQUEST_STATUS_META[req.status];
              return (
                <Link key={req.id} to={`/requests/${req.id}`} className="item-card">
                  <div className="item-card-header">
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                      <strong>
                        درخواست #{req.id} — {req.category.name}
                      </strong>
                      {req.is_urgent && <span className="pill pill-danger">فوری</span>}
                    </div>
                    <span className={statusMeta.badgeClass}>{statusMeta.label}</span>
                  </div>

                  <p className="item-card-desc">
                    {req.description.length > 140
                      ? `${req.description.slice(0, 140)}...`
                      : req.description}
                  </p>

                  <div className="item-card-meta">
                    <span>{getWorkModeLabel(req.work_mode)}</span>
                    <span>نیروی مورد نیاز: {req.workers_needed} نفر</span>
                    <span>پذیرفته‌شده: {req.accepted_count} نفر</span>
                  </div>
                </Link>
              );
            })}
          </div>
        )
      ) : (
        <>
          <div className="filter-tabs">
            <button
              type="button"
              className={`filter-tab ${workerFilter === 'all' ? 'is-active' : ''}`}
              onClick={() => setWorkerFilter('all')}
            >
              همه ({allWorkerInvites.length})
            </button>
            <button
              type="button"
              className={`filter-tab ${workerFilter === 'pending' ? 'is-active' : ''}`}
              onClick={() => setWorkerFilter('pending')}
            >
              دعوت جدید
            </button>
            <button
              type="button"
              className={`filter-tab ${workerFilter === 'accepted' ? 'is-active' : ''}`}
              onClick={() => setWorkerFilter('accepted')}
            >
              در انتظار انتخاب
            </button>
            <button
              type="button"
              className={`filter-tab ${workerFilter === 'selected' ? 'is-active' : ''}`}
              onClick={() => setWorkerFilter('selected')}
            >
              انتخاب‌شده
            </button>
            <button
              type="button"
              className={`filter-tab ${workerFilter === 'past' ? 'is-active' : ''}`}
              onClick={() => setWorkerFilter('past')}
            >
              گذشته
            </button>
          </div>

          {filteredWorkerInvites.length === 0 ? (
            <div className="panel-card" style={{ textAlign: 'center', padding: '2.2rem 1rem' }}>
              <p style={{ marginTop: 0, color: 'var(--text-muted)' }}>
                کاری در این بخش وجود ندارد.
              </p>
              <Link to="/jobs/search" className="btn-primary btn-sm">
                رفتن به جستجوی کار
              </Link>
            </div>
          ) : (
            <div className="list-stack">
              {filteredWorkerInvites.map((inv) => {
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
                      <span>{getWorkModeLabel(inv.job.work_mode)}</span>
                      <span>راند {inv.round}</span>
                      <span style={{ color: 'var(--primary)', fontWeight: 600 }}>مشاهده ←</span>
                    </div>
                  </Link>
                );
              })}
            </div>
          )}
        </>
      )}
    </AppShell>
  );
}
