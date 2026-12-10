import { useCallback, useEffect, useState } from 'react';
import { ArrowRight, Check, CheckCircle2, Users, Wrench } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { extractApiErrorMessage } from '../api/client';
import { jobsApi } from '../api/jobsApi';
import { ExploreJobItem } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { AppShell } from '../components/AppShell';
import { JobLocationBanner } from '../components/JobLocationBanner';
import { SendColleagueOfferModal } from '../components/ProfileNetworkModal';
import { getWorkModeLabel, INVITE_STATUS_META } from '../components/jobLabels';

export function ExploreJobDetailPage() {
  const { jobId } = useParams<{ jobId: string }>();
  const id = Number(jobId);
  const { user } = useAuth();
  const navigate = useNavigate();

  const [job, setJob] = useState<ExploreJobItem | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isApplying, setIsApplying] = useState(false);
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadJob = useCallback(async () => {
    if (!id) return;
    try {
      const data = await jobsApi.getExploreJobDetail(id);
      setJob(data);
    } catch (err) {
      setError(extractApiErrorMessage(err, 'دریافت جزئیات کار با خطا مواجه شد.'));
    } finally {
      setIsLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void loadJob();
  }, [loadJob]);

  async function handleApply() {
    if (!job || isApplying) return;
    setIsApplying(true);
    setError(null);
    try {
      const invite = await jobsApi.applyToJob(job.id);
      navigate(`/jobs/${invite.id}`, { replace: true });
    } catch (err) {
      setError(extractApiErrorMessage(err, 'ثبت اعلام آمادگی با خطا مواجه شد.'));
    } finally {
      setIsApplying(false);
    }
  }

  return (
    <AppShell
      title={job ? `کار #${job.id} — ${job.category.name}` : 'جزئیات کار'}
      subtitle="مشاهده شرح درخواست و اعلام آمادگی برای انجام کار"
      headerAction={
        job?.my_invite_status ? (
          <span className={INVITE_STATUS_META[job.my_invite_status].badgeClass}>
            {INVITE_STATUS_META[job.my_invite_status].label}
          </span>
        ) : undefined
      }
    >
      <div>
        <Link to="/jobs/search" className="btn-ghost btn-sm">
          <ArrowRight size={16} />
          <span>بازگشت به جستجوی کار</span>
        </Link>
      </div>

      {!user?.worker_profile_completed && (
        <div className="callout-banner">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
            <Wrench size={18} />
            <span>برای اعلام آمادگی، ابتدا مهارت‌ها و نحوه همکاری خود را در پروفایل نیروی کار ثبت کنید.</span>
          </div>
          <Link to="/profile?tab=worker" className="btn-primary btn-sm">
            تکمیل مهارت‌ها
          </Link>
        </div>
      )}

      {error && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}

      {isLoading || !job ? (
        <div className="panel-card loading-card">
          <div className="spinner" aria-hidden="true" />
          <p>در حال بارگذاری جزئیات کار...</p>
        </div>
      ) : (
        <div className="form-stack">
          {job.my_invite_status === 'accepted' && (
            <div className="alert alert-success" style={{ marginBottom: 0, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <CheckCircle2 size={17} />
              <span>اعلام آمادگی شما ثبت شده است و کارفرما پروفایل شما را مشاهده می‌کند.</span>
            </div>
          )}

          <div className="panel-card">
            <h2 className="section-title">شرح کار</h2>
            <p style={{ marginTop: 0 }}>{job.description}</p>

            <div className="item-card-meta">
              <span>دسته‌بندی: {job.category.name}</span>
              <span>نحوه کار: {getWorkModeLabel(job.work_mode)}</span>
              <span>نیروی مورد نیاز: {job.workers_needed} نفر</span>
              {job.is_urgent && <span className="pill pill-danger">فوری</span>}
              {job.start_at && (
                <span>شروع: {new Date(job.start_at).toLocaleString('fa-IR')}</span>
              )}
            </div>

            <JobLocationBanner address={job.address} lat={job.lat} lng={job.lng} />

            {Object.keys(job.metrics || {}).length > 0 && (
              <div className="dashboard-summary" style={{ marginTop: '0.85rem', marginBottom: 0 }}>
                {Object.entries(job.metrics).map(([key, value]) => (
                  <div key={key} className="summary-row">
                    <span className="summary-label">{key}</span>
                    <strong>{String(value)}</strong>
                  </div>
                ))}
              </div>
            )}

            {job.media.length > 0 && (
              <div className="media-grid">
                {job.media.map((m) => (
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

          <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
            {job.my_invite_id ? (
              <Link to={`/jobs/${job.my_invite_id}`} className="btn-primary" style={{ flex: 1 }}>
                مشاهده وضعیت دعوت من
              </Link>
            ) : (
              <button
                type="button"
                className="btn-primary"
                style={{ flex: 1 }}
                disabled={isApplying || !user?.worker_profile_completed}
                onClick={() => void handleApply()}
              >
                <Check size={18} />
                <span>{isApplying ? 'در حال ثبت...' : 'اعلام آمادگی و قبول کار'}</span>
              </button>
            )}
            <button
              type="button"
              className="btn-secondary"
              onClick={() => setShareModalOpen(true)}
            >
              <Users size={16} />
              <span>معرفی / همکاری به همکار</span>
            </button>
          </div>
        </div>
      )}

      {job && (
        <SendColleagueOfferModal
          open={shareModalOpen}
          onClose={() => setShareModalOpen(false)}
          jobRequestId={job.id}
          defaultTitle={`${job.category.name} (#${job.id})`}
        />
      )}
    </AppShell>
  );
}
