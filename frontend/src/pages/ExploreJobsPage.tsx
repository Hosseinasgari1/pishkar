import { useCallback, useEffect, useState } from 'react';
import { Clock, Search, Sparkles, Wrench } from 'lucide-react';
import { Link } from 'react-router-dom';
import { extractApiErrorMessage } from '../api/client';
import { jobsApi } from '../api/jobsApi';
import { ExploreJobItem, JobCategory, WorkerInvite } from '../api/types';
import { AppShell } from '../components/AppShell';
import {
  formatCountdownMmSs,
  formatRemainingSeconds,
  getWorkModeLabel,
  INVITE_STATUS_META,
} from '../components/jobLabels';

export function ExploreJobsPage() {
  const [searchText, setSearchText] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<number | ''>('');
  const [workModeFilter, setWorkModeFilter] = useState('');
  const [urgentOnly, setUrgentOnly] = useState(false);
  const [matchedOnly, setMatchedOnly] = useState(false);

  const [categories, setCategories] = useState<JobCategory[]>([]);
  const [pendingInvites, setPendingInvites] = useState<WorkerInvite[]>([]);
  const [exploreJobs, setExploreJobs] = useState<ExploreJobItem[]>([]);
  const [workerCompleted, setWorkerCompleted] = useState(true);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    jobsApi.getCategories().then(setCategories).catch(() => {});
  }, []);

  const fetchAll = useCallback(async () => {
    try {
      const [exploreRes, inboxRes] = await Promise.all([
        jobsApi.exploreJobs({
          q: searchText,
          category: selectedCategory,
          work_mode: workModeFilter,
          urgent: urgentOnly,
          matched_only: matchedOnly,
        }),
        jobsApi.getInvites(),
      ]);
      setWorkerCompleted(exploreRes.worker_profile_completed);
      setExploreJobs(exploreRes.results);
      setPendingInvites(inboxRes.pending);
      setError(null);
    } catch (err) {
      setError(extractApiErrorMessage(err, 'بارگذاری لیست کارها با خطا مواجه شد.'));
    } finally {
      setIsLoading(false);
    }
  }, [searchText, selectedCategory, workModeFilter, urgentOnly, matchedOnly]);

  useEffect(() => {
    void fetchAll();
    const timer = window.setInterval(() => {
      void fetchAll();
    }, 5000);
    return () => window.clearInterval(timer);
  }, [fetchAll]);

  useEffect(() => {
    if (pendingInvites.length === 0) return;
    const tick = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(tick);
  }, [pendingInvites.length]);

  return (
    <AppShell
      title="جستجو و یافتن کار"
      subtitle="دعوت‌های مستقیم شما و آگهی‌های فعال کارفرمایان"
    >
      {!workerCompleted && (
        <div className="callout-banner">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
            <span className="callout-icon">
              <Wrench size={20} />
            </span>
            <div>
              <strong>پروفایل نیروی کار شما هنوز تکمیل نشده است</strong>
              <div className="field-hint">
                برای اعلام آمادگی و دریافت دعوت‌های مستقیم، مهارت‌ها و نحوه همکاری خود را ثبت کنید.
              </div>
            </div>
          </div>
          <Link to="/profile?tab=worker" className="btn-primary btn-sm">
            تکمیل مهارت‌ها
          </Link>
        </div>
      )}

      {pendingInvites.length > 0 && (
        <div className="panel-card panel-card--highlight">
          <div className="item-card-header" style={{ marginBottom: '0.6rem' }}>
            <h2 className="section-title" style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
              <Sparkles size={17} color="var(--primary)" />
              <span>دعوت‌های مستقیم برای شما ({pendingInvites.length})</span>
            </h2>
          </div>

          <div className="list-stack">
            {pendingInvites.map((inv) => {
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
                    {inv.job.description.length > 120
                      ? `${inv.job.description.slice(0, 120)}...`
                      : inv.job.description}
                  </p>
                  <div className="item-card-meta">
                    <span>{getWorkModeLabel(inv.job.work_mode)}</span>
                    <span>نیروی مورد نیاز: {inv.job.workers_needed} نفر</span>
                    <span style={{ color: 'var(--primary)', fontWeight: 600 }}>پاسخ به دعوت ←</span>
                  </div>
                </Link>
              );
            })}
          </div>
        </div>
      )}

      <div className="panel-card">
        <div className="search-bar-wrap">
          <Search size={18} className="search-bar-icon" />
          <input
            type="search"
            className="input search-bar-input"
            placeholder="جستجو در عنوان و شرح کارها..."
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
          />
        </div>

        <div className="filter-tabs" style={{ marginTop: '0.75rem' }}>
          <select
            className="filter-select"
            value={selectedCategory}
            onChange={(e) =>
              setSelectedCategory(e.target.value ? Number(e.target.value) : '')
            }
          >
            <option value="">همه دسته‌ها</option>
            {categories.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.name}
              </option>
            ))}
          </select>

          <select
            className="filter-select"
            value={workModeFilter}
            onChange={(e) => setWorkModeFilter(e.target.value)}
          >
            <option value="">همه روش‌های کار</option>
            <option value="remote">دورکاری</option>
            <option value="worker_comes">نیروی کار می‌آید</option>
            <option value="employer_goes">کارفرما می‌رود</option>
            <option value="both">هر دو حالت حضوری</option>
          </select>

          <button
            type="button"
            className={`filter-tab ${urgentOnly ? 'is-active' : ''}`}
            onClick={() => setUrgentOnly((prev) => !prev)}
          >
            فوری فقط
          </button>

          {workerCompleted && (
            <button
              type="button"
              className={`filter-tab ${matchedOnly ? 'is-active' : ''}`}
              onClick={() => setMatchedOnly((prev) => !prev)}
            >
              متناسب با مهارت من
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}

      {isLoading ? (
        <div className="panel-card loading-card">
          <div className="spinner" aria-hidden="true" />
          <p>در حال جستجوی کارهای فعال...</p>
        </div>
      ) : exploreJobs.length === 0 ? (
        <div className="panel-card" style={{ textAlign: 'center', padding: '2.2rem 1rem' }}>
          <p style={{ margin: 0, color: 'var(--text-muted)' }}>
            در حال حاضر کار فعالی با فیلترهای انتخابی یافت نشد. لیست به‌صورت خودکار به‌روز می‌شود.
          </p>
        </div>
      ) : (
        <div className="list-stack">
          {exploreJobs.map((job) => {
            const inviteMeta = job.my_invite_status
              ? INVITE_STATUS_META[job.my_invite_status]
              : null;
            const targetUrl = job.my_invite_id
              ? `/jobs/${job.my_invite_id}`
              : `/jobs/explore/${job.id}`;

            return (
              <Link key={job.id} to={targetUrl} className="item-card">
                <div className="item-card-header">
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                    <strong>
                      کار #{job.id} — {job.category.name}
                    </strong>
                    {job.is_skill_match && <span className="pill">هم‌خوان با مهارت شما</span>}
                    {job.is_urgent && <span className="pill pill-danger">فوری</span>}
                  </div>
                  {inviteMeta && <span className={inviteMeta.badgeClass}>{inviteMeta.label}</span>}
                </div>

                <p className="item-card-desc">
                  {job.description.length > 150
                    ? `${job.description.slice(0, 150)}...`
                    : job.description}
                </p>

                <div className="item-card-meta">
                  <span>{getWorkModeLabel(job.work_mode)}</span>
                  <span>نیروی مورد نیاز: {job.workers_needed} نفر</span>
                  {job.media.length > 0 && <span>{job.media.length} فایل ضمیمه</span>}
                  <span style={{ color: 'var(--primary)', fontWeight: 600 }}>
                    مشاهده جزئیات ←
                  </span>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </AppShell>
  );
}
