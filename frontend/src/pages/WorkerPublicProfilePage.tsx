import { useEffect, useState } from 'react';
import { Briefcase } from 'lucide-react';
import { Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { extractApiErrorMessage } from '../api/client';
import { profileApi } from '../api/profileApi';
import { PublicWorkerProfile, SkillCategoryTree } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { AppShell } from '../components/AppShell';
import { WorkerShowcase } from '../components/WorkerShowcase';

export function WorkerPublicProfilePage() {
  const { workerId } = useParams<{ workerId: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user } = useAuth();

  const numericId = Number(workerId);
  const fromRequestId = searchParams.get('request');
  const isOwnProfile = Boolean(user?.id && numericId && user.id === numericId);

  const [worker, setWorker] = useState<PublicWorkerProfile | null>(null);
  const [skillsTree, setSkillsTree] = useState<SkillCategoryTree[]>([]);
  const [loading, setLoading] = useState(true);
  const [followBusy, setFollowBusy] = useState(false);
  const [colleagueBusy, setColleagueBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOwnProfile) return;
    let active = true;
    async function load() {
      if (!numericId || Number.isNaN(numericId)) {
        setError('شناسه کاربر نامعتبر است.');
        setLoading(false);
        return;
      }

      try {
        setLoading(true);
        const [prof, skills] = await Promise.all([
          profileApi.getPublicWorkerProfile(numericId),
          profileApi.getSkills(),
        ]);
        if (!active) return;
        setWorker(prof);
        setSkillsTree(skills);
      } catch (err) {
        if (!active) return;
        setError(extractApiErrorMessage(err, 'دریافت پروفایل با خطا مواجه شد.'));
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [numericId, isOwnProfile]);

  if (isOwnProfile) {
    return <Navigate to="/profile" replace />;
  }

  const handleToggleFollow = async () => {
    if (!worker || followBusy) return;
    try {
      setFollowBusy(true);
      const res = await profileApi.toggleFollowWorker(worker.id, !worker.is_following);
      setWorker((prev) =>
        prev
          ? {
            ...prev,
            is_following: res.is_following,
            followers_count: res.followers_count,
          }
          : prev
      );
    } catch (err) {
      setError(extractApiErrorMessage(err, 'تغییر وضعیت دنبال‌کردن ناموفق بود.'));
    } finally {
      setFollowBusy(false);
    }
  };

  const handleColleagueAction = async () => {
    if (!worker || colleagueBusy) return;
    try {
      setColleagueBusy(true);
      const res =
        worker.colleague_status === 'none' || worker.colleague_status === 'pending_incoming'
          ? await profileApi.sendColleagueRequest(worker.id)
          : await profileApi.removeColleague(worker.id);
      setWorker((prev) =>
        prev
          ? {
              ...prev,
              colleague_status: res.colleague_status,
              colleague_request_id: res.colleague_request_id,
              colleagues_count: res.colleagues_count,
            }
          : prev
      );
    } catch (err) {
      setError(extractApiErrorMessage(err, 'تغییر وضعیت همکاری ناموفق بود.'));
    } finally {
      setColleagueBusy(false);
    }
  };

  const refreshWorker = async () => {
    if (!numericId || Number.isNaN(numericId)) return;
    try {
      const prof = await profileApi.getPublicWorkerProfile(numericId);
      setWorker(prof);
    } catch {
      // ignore transient error
    }
  };

  const handleBack = () => {
    if (fromRequestId) {
      navigate(`/requests/${fromRequestId}`);
    } else {
      navigate(-1);
    }
  };

  const handleOrderWork = () => {
    if (!worker) return;
    navigate(`/requests/new?target_worker=${worker.id}`, {
      state: { targetWorker: worker },
    });
  };

  if (loading) {
    return (
      <AppShell hideTopBar hidePageHeader flush>
        <div className="profile-showcase-loading">
          <div className="spinner" />
          <p>در حال بارگذاری پروفایل...</p>
        </div>
      </AppShell>
    );
  }

  if (error || !worker) {
    return (
      <AppShell title="پروفایل" subtitle="مشاهده مشخصات کاربری">
        <div className="section-box" style={{ textAlign: 'center' }}>
          <div className="alert-error">{error || 'پروفایل یافت نشد.'}</div>
          <button
            type="button"
            className="btn-secondary"
            style={{ marginTop: '0.75rem' }}
            onClick={handleBack}
          >
            بازگشت
          </button>
        </div>
      </AppShell>
    );
  }

  const contextBanner = fromRequestId ? (
    <div className="public-context-banner">
      <Briefcase size={15} />
      <span>
        نمایش کامل سوابق، مدارک و نمونه‌کارهای این پروفایل برای بررسی در درخواست شما (شماره تماس
        پس از انتخاب نهایی نمایش داده می‌شود).
      </span>
    </div>
  ) : null;

  return (
    <AppShell hideTopBar hidePageHeader flush>
      <WorkerShowcase
        mode="public"
        workerId={worker.id}
        displayName={worker.full_name || 'کاربر پیشکار'}
        avatar={worker.avatar}
        coverImage={worker.cover_image}
        bio={worker.bio || ''}
        isPhoneVerified={worker.is_phone_verified}
        isCompleted={worker.is_completed}
        workerCompleted={worker.worker_completed}
        skills={worker.worker_profile.skills || []}
        skillsTree={skillsTree}
        portfolioItems={worker.portfolio_items || []}
        credentials={worker.credentials || []}
        followersCount={worker.followers_count || 0}
        followingCount={worker.following_count || 0}
        colleaguesCount={worker.colleagues_count || 0}
        isFollowing={worker.is_following}
        followBusy={followBusy}
        onToggleFollow={handleToggleFollow}
        colleagueStatus={worker.colleague_status}
        colleagueBusy={colleagueBusy}
        onColleagueAction={handleColleagueAction}
        onRefreshNetwork={() => void refreshWorker()}
        onOrderWork={handleOrderWork}
        publicContextBanner={contextBanner}
        onBack={handleBack}
      />
    </AppShell>
  );
}
