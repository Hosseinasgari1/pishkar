import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { extractApiErrorMessage } from '../api/client';
import { profileApi } from '../api/profileApi';
import { ProfilePayload, SkillCategoryTree } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { AppShell } from '../components/AppShell';
import { ShowcaseContentTab, WorkerShowcase } from '../components/WorkerShowcase';

function resolveInitialTab(param: string | null): ShowcaseContentTab {
  if (param === 'product') return 'product';
  return 'work_cases';
}

export function ProfilePage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user, logout } = useAuth();

  const [profile, setProfile] = useState<ProfilePayload | null>(null);
  const [skillsTree, setSkillsTree] = useState<SkillCategoryTree[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [deletingItemId, setDeletingItemId] = useState<number | null>(null);
  const [deletingCredId, setDeletingCredId] = useState<number | null>(null);

  const requestedTab = searchParams.get('tab');

  // Backward-compatible redirect for links like /profile?tab=worker or ?tab=edit
  useEffect(() => {
    if (requestedTab === 'worker') {
      navigate('/profile/settings?section=skills', { replace: true });
    } else if (requestedTab === 'edit') {
      navigate('/profile/settings?section=basic', { replace: true });
    }
  }, [navigate, requestedTab]);

  const refreshProfileCounts = async () => {
    try {
      const prof = await profileApi.getProfile();
      setProfile(prof);
    } catch {
      // ignore transient error
    }
  };

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        setLoading(true);
        const [prof, skills] = await Promise.all([profileApi.getProfile(), profileApi.getSkills()]);
        if (!active) return;
        setProfile(prof);
        setSkillsTree(skills);
      } catch (err) {
        if (!active) return;
        setLoadError(extractApiErrorMessage(err, 'خطا در بارگذاری اطلاعات پروفایل.'));
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, []);

  const onDeletePortfolioItem = async (id: number) => {
    setDeletingItemId(id);
    try {
      await profileApi.deletePortfolioItem(id);
      setProfile((prev) =>
        prev
          ? {
              ...prev,
              portfolio_items: prev.portfolio_items.filter((item) => item.id !== id),
            }
          : prev
      );
    } catch (err) {
      setLoadError(extractApiErrorMessage(err, 'حذف آیتم انجام نشد.'));
    } finally {
      setDeletingItemId(null);
    }
  };

  const onDeleteCredential = async (id: number) => {
    setDeletingCredId(id);
    try {
      await profileApi.deleteCredential(id);
      setProfile((prev) =>
        prev
          ? {
              ...prev,
              credentials: (prev.credentials || []).filter((c) => c.id !== id),
            }
          : prev
      );
    } catch (err) {
      setLoadError(extractApiErrorMessage(err, 'حذف سابقه انجام نشد.'));
    } finally {
      setDeletingCredId(null);
    }
  };

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  const displayName =
    profile?.full_name?.trim() ||
    (user?.first_name || user?.last_name
      ? `${user?.first_name || ''} ${user?.last_name || ''}`.trim()
      : '') ||
    user?.username ||
    'کاربر پیشکار';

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

  return (
    <AppShell hideTopBar hidePageHeader flush>
      <WorkerShowcase
        mode="self"
        displayName={displayName}
        avatar={profile?.avatar || null}
        coverImage={profile?.cover_image || null}
        bio={profile?.bio || ''}
        isPhoneVerified={Boolean(profile?.is_phone_verified ?? user?.is_phone_verified)}
        isCompleted={Boolean(profile?.is_completed)}
        workerCompleted={Boolean(profile?.worker_completed)}
        skills={profile?.worker_profile?.skills || []}
        skillsTree={skillsTree}
        portfolioItems={profile?.portfolio_items || []}
        credentials={profile?.credentials || []}
        followersCount={profile?.followers_count || 0}
        followingCount={profile?.following_count || 0}
        colleaguesCount={profile?.colleagues_count || 0}
        onRefreshNetwork={() => void refreshProfileCounts()}
        loadError={loadError}
        initialContentTab={resolveInitialTab(requestedTab)}
        onBack={() => navigate(-1)}
        onOpenSettings={() => navigate('/profile/settings')}
        onOpenEdit={(tab) =>
          navigate(`/profile/settings?section=${tab === 'worker' ? 'skills' : 'basic'}`)
        }
        onCreateContent={() => navigate('/profile/content/new')}
        onDeletePortfolioItem={(id) => void onDeletePortfolioItem(id)}
        deletingItemId={deletingItemId}
        onDeleteCredential={(id) => void onDeleteCredential(id)}
        deletingCredentialId={deletingCredId}
        onLogout={() => void handleLogout()}
      />
    </AppShell>
  );
}
