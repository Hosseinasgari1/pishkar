import { useCallback, useEffect, useState } from 'react';
import {
  ArrowRight,
  BadgeCheck,
  CheckCircle2,
  Eye,
  Layers,
  MessageSquare,
  RefreshCw,
  XCircle,
} from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { extractApiErrorMessage } from '../api/client';
import { jobsApi } from '../api/jobsApi';
import { EmployerJobRequest } from '../api/types';
import { AppShell } from '../components/AppShell';
import { JobLocationBanner } from '../components/JobLocationBanner';
import { getWorkModeLabel, REQUEST_STATUS_META } from '../components/jobLabels';

export function EmployerRequestDetailPage() {
  const { id } = useParams<{ id: string }>();
  const requestId = Number(id);

  const [jobRequest, setJobRequest] = useState<EmployerJobRequest | null>(null);
  const [selectedWorkerIds, setSelectedWorkerIds] = useState<number[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isActing, setIsActing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchDetail = useCallback(async () => {
    if (!requestId) return;
    try {
      const data = await jobsApi.getRequestDetail(requestId);
      setJobRequest(data);
      // Clean out worker IDs that are no longer in candidates
      setSelectedWorkerIds((prev) =>
        prev.filter((wid) => data.candidates.some((c) => c.worker_id === wid))
      );
    } catch (err) {
      setError(extractApiErrorMessage(err, 'دریافت جزئیات درخواست با خطا مواجه شد.'));
    } finally {
      setIsLoading(false);
    }
  }, [requestId]);

  useEffect(() => {
    void fetchDetail();
  }, [fetchDetail]);

  useEffect(() => {
    if (!jobRequest || jobRequest.status !== 'searching') {
      return;
    }
    const timer = window.setInterval(() => {
      void fetchDetail();
    }, 5000);
    return () => window.clearInterval(timer);
  }, [jobRequest, fetchDetail]);

  function toggleCandidate(workerId: number) {
    if (!jobRequest) return;
    setError(null);
    setSelectedWorkerIds((prev) => {
      if (prev.includes(workerId)) {
        return prev.filter((item) => item !== workerId);
      }
      if (prev.length >= jobRequest.workers_needed) {
        setError(`حداکثر می‌توانید ${jobRequest.workers_needed} نفر را انتخاب کنید.`);
        return prev;
      }
      return [...prev, workerId];
    });
  }

  async function handleSelect() {
    if (!jobRequest || selectedWorkerIds.length === 0 || isActing) return;
    setIsActing(true);
    setError(null);
    try {
      const updated = await jobsApi.selectWorkers(jobRequest.id, selectedWorkerIds);
      setJobRequest(updated);
      setSelectedWorkerIds([]);
    } catch (err) {
      setError(extractApiErrorMessage(err, 'ثبت انتخاب با خطا مواجه شد.'));
    } finally {
      setIsActing(false);
    }
  }

  async function handleRejectAll() {
    if (!jobRequest || isActing) return;
    setIsActing(true);
    setError(null);
    try {
      const updated = await jobsApi.rejectAllCandidates(jobRequest.id);
      setJobRequest(updated);
      setSelectedWorkerIds([]);
    } catch (err) {
      setError(extractApiErrorMessage(err, 'ارسال به نیروهای بعدی با خطا مواجه شد.'));
    } finally {
      setIsActing(false);
    }
  }

  async function handleStartSearch() {
    if (!jobRequest || isActing) return;
    setIsActing(true);
    setError(null);
    try {
      const updated = await jobsApi.startSearch(jobRequest.id);
      setJobRequest(updated);
    } catch (err) {
      setError(extractApiErrorMessage(err, 'شروع جستجو با خطا مواجه شد.'));
    } finally {
      setIsActing(false);
    }
  }

  async function handleCancel() {
    if (!jobRequest || isActing) return;
    setIsActing(true);
    setError(null);
    try {
      const updated = await jobsApi.cancelRequest(jobRequest.id);
      setJobRequest(updated);
    } catch (err) {
      setError(extractApiErrorMessage(err, 'لغو درخواست با خطا مواجه شد.'));
    } finally {
      setIsActing(false);
    }
  }

  return (
    <AppShell
      title={jobRequest ? `درخواست #${jobRequest.id} — ${jobRequest.category.name}` : 'جزئیات درخواست'}
      subtitle="پیگیری زنده وضعیت جستجو و انتخاب نیروی کار"
      headerAction={
        jobRequest ? (
          <span className={REQUEST_STATUS_META[jobRequest.status].badgeClass}>
            {REQUEST_STATUS_META[jobRequest.status].label}
          </span>
        ) : undefined
      }
    >
      <div>
        <Link to="/rooms?tab=requests" className="btn-ghost btn-sm">
          <ArrowRight size={16} />
          <span>بازگشت به پیام‌رسان</span>
        </Link>
      </div>

      {error && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}

      {isLoading || !jobRequest ? (
        <div className="loading-card">
          <div className="spinner" aria-hidden="true" />
          <p>در حال بارگذاری جزئیات...</p>
        </div>
      ) : (
        <div className="form-stack">
          {jobRequest.status === 'searching' && (
            <div className="searching-banner" role="status">
              <div className="spinner" style={{ margin: 0, width: 24, height: 24, flexShrink: 0 }} />
              <div>
                <strong>در حال یافتن بهترین نیروها...</strong>
                <div className="field-hint">
                  نتایج به‌صورت خودکار هر ۵ ثانیه به‌روزرسانی می‌شوند (دور {jobRequest.current_round}).
                </div>
              </div>
            </div>
          )}

          {jobRequest.status === 'matched' && (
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
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <CheckCircle2 size={18} />
                <span>
                  {jobRequest.workshop_id
                    ? 'کارگاه و اتاق‌های کار برای نیروهای انتخاب‌شده آماده شد.'
                    : 'اتاق کار شما برای هماهنگی و گفتگو با نیروی منتخب ساخته شد.'}
                </span>
              </div>
              {jobRequest.workshop_id ? (
                <Link to={`/workshops/${jobRequest.workshop_id}`} className="btn-primary btn-sm">
                  <Layers size={15} />
                  <span>ورود به کارگاه</span>
                </Link>
              ) : jobRequest.room_id ? (
                <Link to={`/rooms/${jobRequest.room_id}`} className="btn-primary btn-sm">
                  <MessageSquare size={15} />
                  <span>ورود به اتاق کار</span>
                </Link>
              ) : null}
            </div>
          )}

          <div className="section-box">
            <h2 className="section-title">جزئیات درخواست</h2>
            {jobRequest.target_worker && (
              <div className="direct-order-detail-pill">
                <Link to={`/workers/${jobRequest.target_worker.id}?request=${jobRequest.id}`}>
                  سفارش مستقیم به: <strong>{jobRequest.target_worker.full_name}</strong>
                </Link>
              </div>
            )}
            <p style={{ marginTop: 0 }}>{jobRequest.description}</p>

            <div className="item-card-meta" style={{ marginBottom: '0.5rem' }}>
              <span>نحوه کار: {getWorkModeLabel(jobRequest.work_mode)}</span>
              <span>تعداد نیرو: {jobRequest.workers_needed} نفر</span>
              {jobRequest.is_urgent && <span className="pill pill-danger">فوری</span>}
              {jobRequest.start_at && (
                <span>شروع: {new Date(jobRequest.start_at).toLocaleString('fa-IR')}</span>
              )}
            </div>

            <JobLocationBanner
              address={jobRequest.address}
              lat={jobRequest.lat}
              lng={jobRequest.lng}
            />

            {Object.keys(jobRequest.metrics || {}).length > 0 && (
              <div className="dashboard-summary" style={{ marginTop: '0.75rem', marginBottom: 0 }}>
                {Object.entries(jobRequest.metrics).map(([key, value]) => (
                  <div key={key} className="summary-row">
                    <span className="summary-label">{key}</span>
                    <strong>{String(value)}</strong>
                  </div>
                ))}
              </div>
            )}

            {jobRequest.media.length > 0 && (
              <div className="media-grid">
                {jobRequest.media.map((m) => (
                  <div key={m.id} className="media-card">
                    {m.kind === 'image' ? (
                      <a href={m.url} target="_blank" rel="noreferrer">
                        <img src={m.url} alt="ضمیمه درخواست" className="media-thumb" />
                      </a>
                    ) : (
                      <video src={m.url} controls className="media-thumb" />
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {jobRequest.candidates.length > 0 && (
            <div className="section-box">
              <h2 className="section-title">
                {jobRequest.status === 'matched'
                  ? 'نیروهای انتخاب‌شده'
                  : `نامزدهای پذیرنده (${jobRequest.candidates.length} نفر)`}
              </h2>

              <div className="list-stack">
                {jobRequest.candidates.map((cand) => {
                  const isChecked = selectedWorkerIds.includes(cand.worker_id);
                  return (
                    <label
                      key={cand.invite_id}
                      className={`candidate-card ${isChecked ? 'is-selected' : ''}`}
                    >
                      <div className="candidate-header">
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                          {jobRequest.status === 'searching' && (
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => toggleCandidate(cand.worker_id)}
                            />
                          )}
                          {cand.avatar && (
                            <img src={cand.avatar} alt={cand.full_name} className="avatar-sm" />
                          )}
                          <div>
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                              <strong>{cand.full_name}</strong>
                              {cand.is_verified && (
                                <BadgeCheck
                                  size={16}
                                  style={{ color: 'var(--primary)' }}
                                  aria-label="هویت تاییدشده"
                                />
                              )}
                            </div>
                            {cand.headline && (
                              <div className="field-hint" style={{ fontWeight: 600 }}>
                                {cand.headline}
                              </div>
                            )}
                            {cand.city && <div className="field-hint">شهر: {cand.city}</div>}
                          </div>
                        </div>
                        <span className="pill">دور {cand.round}</span>
                      </div>

                      {cand.bio && <p className="item-card-desc">{cand.bio}</p>}

                      <div className="chip-list">
                        {cand.work_modes.includes('onsite') && (
                          <span className="pill">حضوری</span>
                        )}
                        {cand.work_modes.includes('remote') && (
                          <span className="pill">غیرحضوری</span>
                        )}
                        {cand.skills.map((skill) => (
                          <span key={skill.id} className="pill pill-muted">
                            {skill.name}
                          </span>
                        ))}
                      </div>

                      <div className="candidate-card-footer">
                        <div className="candidate-meta-summary">
                          {typeof cand.credentials_count === 'number' && (
                            <span>
                              {cand.credentials_count.toLocaleString('fa-IR')} سابقه و مدرک
                            </span>
                          )}
                          {typeof cand.portfolio_count === 'number' && (
                            <span>• {cand.portfolio_count.toLocaleString('fa-IR')} نمونه کار</span>
                          )}
                        </div>

                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                          <Link
                            to={`/workers/${cand.worker_id}?request=${jobRequest.id}`}
                            className="candidate-profile-link"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <Eye size={14} />
                            <span>مشاهده پروفایل کامل</span>
                          </Link>
                          {cand.room_id && (
                            <Link
                              to={`/rooms/${cand.room_id}`}
                              className="btn-primary btn-sm"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <MessageSquare size={14} />
                              <span>اتاق کار</span>
                            </Link>
                          )}
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>

              {jobRequest.status === 'searching' && (
                <div className="step-actions" style={{ marginTop: '1rem' }}>
                  <button
                    type="button"
                    className="btn-primary"
                    style={{ flex: 1 }}
                    disabled={selectedWorkerIds.length === 0 || isActing}
                    onClick={() => void handleSelect()}
                  >
                    {isActing ? 'در حال ثبت...' : `انتخاب (${selectedWorkerIds.length} نفر)`}
                  </button>

                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={isActing}
                    onClick={() => void handleRejectAll()}
                  >
                    <RefreshCw size={15} />
                    <span>هیچکدام (جستجوی نیروهای بعدی)</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {jobRequest.status === 'draft' && (
            <button
              type="button"
              className="btn-primary btn-full"
              disabled={isActing}
              onClick={() => void handleStartSearch()}
            >
              شروع جستجو
            </button>
          )}

          {(jobRequest.status === 'draft' || jobRequest.status === 'searching') && (
            <button
              type="button"
              className="btn-ghost btn-full"
              style={{ color: 'var(--danger)' }}
              disabled={isActing}
              onClick={() => void handleCancel()}
            >
              <XCircle size={16} />
              <span>لغو درخواست</span>
            </button>
          )}
        </div>
      )}
    </AppShell>
  );
}
