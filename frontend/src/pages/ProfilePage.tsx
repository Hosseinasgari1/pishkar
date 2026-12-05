import React, { useEffect, useState } from 'react';
import { Camera, X } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { extractApiErrorMessage } from '../api/client';
import { profileApi } from '../api/profileApi';
import { ProfilePayload, SkillCategoryTree, WorkerCredentialKind } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { AppShell } from '../components/AppShell';
import { WorkerShowcase } from '../components/WorkerShowcase';
import { toAsciiDigits } from '../components/validation';

export function ProfilePage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user } = useAuth();

  const [profile, setProfile] = useState<ProfilePayload | null>(null);
  const [skillsTree, setSkillsTree] = useState<SkillCategoryTree[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Add portfolio/product modal state
  const [addItemOpen, setAddItemOpen] = useState(false);
  const [newItemKind, setNewItemKind] = useState<'portfolio' | 'product'>('portfolio');
  const [newItemTitle, setNewItemTitle] = useState('');
  const [newItemPrice, setNewItemPrice] = useState('');
  const [newItemFile, setNewItemFile] = useState<File | null>(null);
  const [newItemPreview, setNewItemPreview] = useState<string | null>(null);
  const [creatingItem, setCreatingItem] = useState(false);
  const [itemError, setItemError] = useState<string | null>(null);
  const [deletingItemId, setDeletingItemId] = useState<number | null>(null);

  // Add credential (work history / certificate) modal state
  const [addCredentialOpen, setAddCredentialOpen] = useState(false);
  const [newCredKind, setNewCredKind] = useState<WorkerCredentialKind>('experience');
  const [newCredTitle, setNewCredTitle] = useState('');
  const [newCredOrg, setNewCredOrg] = useState('');
  const [newCredPeriod, setNewCredPeriod] = useState('');
  const [newCredDesc, setNewCredDesc] = useState('');
  const [newCredFile, setNewCredFile] = useState<File | null>(null);
  const [newCredPreview, setNewCredPreview] = useState<string | null>(null);
  const [creatingCred, setCreatingCred] = useState(false);
  const [credError, setCredError] = useState<string | null>(null);
  const [deletingCredId, setDeletingCredId] = useState<number | null>(null);

  // Backward-compatible redirect for links like /profile?tab=worker or ?tab=edit
  useEffect(() => {
    const requestedTab = searchParams.get('tab');
    if (requestedTab === 'worker') {
      navigate('/profile/settings?section=worker', { replace: true });
    } else if (requestedTab === 'edit') {
      navigate('/profile/settings?section=basic', { replace: true });
    }
  }, [navigate, searchParams]);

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

  const openAddItemModal = (kind: 'portfolio' | 'product') => {
    setNewItemKind(kind);
    setNewItemTitle('');
    setNewItemPrice('');
    setNewItemFile(null);
    setNewItemPreview(null);
    setItemError(null);
    setAddItemOpen(true);
  };

  const openAddCredentialModal = (kind: WorkerCredentialKind) => {
    setNewCredKind(kind);
    setNewCredTitle('');
    setNewCredOrg('');
    setNewCredPeriod('');
    setNewCredDesc('');
    setNewCredFile(null);
    setNewCredPreview(null);
    setCredError(null);
    setAddCredentialOpen(true);
  };

  const onCreatePortfolioItem = async (e: React.FormEvent) => {
    e.preventDefault();
    setItemError(null);

    if (!newItemTitle.trim()) {
      setItemError('عنوان را وارد کنید.');
      return;
    }
    if (!newItemFile) {
      setItemError('لطفاً یک تصویر انتخاب کنید.');
      return;
    }

    let parsedPrice: number | null = null;
    if (newItemKind === 'product' && newItemPrice.trim()) {
      const digits = toAsciiDigits(newItemPrice).replace(/[^\d]/g, '');
      if (!digits) {
        setItemError('مبلغ وارد شده معتبر نیست.');
        return;
      }
      parsedPrice = Number(digits);
    }

    setCreatingItem(true);
    try {
      const created = await profileApi.createPortfolioItem({
        kind: newItemKind,
        title: newItemTitle.trim(),
        image: newItemFile,
        price: parsedPrice,
      });
      setProfile((prev) =>
        prev ? { ...prev, portfolio_items: [created, ...(prev.portfolio_items || [])] } : prev
      );
      setAddItemOpen(false);
    } catch (err) {
      setItemError(extractApiErrorMessage(err, 'خطا در ثبت آیتم جدید.'));
    } finally {
      setCreatingItem(false);
    }
  };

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

  const onCreateCredential = async (e: React.FormEvent) => {
    e.preventDefault();
    setCredError(null);

    if (!newCredTitle.trim()) {
      setCredError('عنوان سابقه یا مدرک را وارد کنید.');
      return;
    }

    setCreatingCred(true);
    try {
      const created = await profileApi.createCredential({
        kind: newCredKind,
        title: newCredTitle.trim(),
        organization: newCredOrg.trim(),
        period: newCredPeriod.trim(),
        description: newCredDesc.trim(),
        document_image: newCredFile,
      });
      setProfile((prev) =>
        prev ? { ...prev, credentials: [created, ...(prev.credentials || [])] } : prev
      );
      setAddCredentialOpen(false);
    } catch (err) {
      setCredError(extractApiErrorMessage(err, 'خطا در ثبت سابقه یا مدرک.'));
    } finally {
      setCreatingCred(false);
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
      setLoadError(extractApiErrorMessage(err, 'حذف سابقه یا مدرک انجام نشد.'));
    } finally {
      setDeletingCredId(null);
    }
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
        city={profile?.city || ''}
        isPhoneVerified={Boolean(profile?.is_phone_verified ?? user?.is_phone_verified)}
        isCompleted={Boolean(profile?.is_completed)}
        workerCompleted={Boolean(profile?.worker_completed)}
        skills={profile?.worker_profile?.skills || []}
        skillsTree={skillsTree}
        workModes={profile?.worker_profile?.work_modes || []}
        hasLocation={Boolean(
          profile?.worker_profile?.has_location || profile?.worker_profile?.location
        )}
        portfolioItems={profile?.portfolio_items || []}
        credentials={profile?.credentials || []}
        loadError={loadError}
        onBack={() => navigate(-1)}
        onOpenSettings={() => navigate('/profile/settings')}
        onOpenEdit={(tab) => navigate(`/profile/settings?section=${tab}`)}
        onOpenAddItem={openAddItemModal}
        onDeletePortfolioItem={(id) => void onDeletePortfolioItem(id)}
        deletingItemId={deletingItemId}
        onOpenAddCredential={openAddCredentialModal}
        onDeleteCredential={(id) => void onDeleteCredential(id)}
        deletingCredentialId={deletingCredId}
      />

      {/* Add Portfolio / Product Modal */}
      {addItemOpen && (
        <div
          className="sheet-backdrop"
          onClick={() => setAddItemOpen(false)}
          role="presentation"
        >
          <div
            className="sheet-modal sheet-modal--compact"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="افزودن آیتم"
          >
            <div className="sheet-modal-header">
              <div>
                <h2 className="sheet-modal-title">
                  {newItemKind === 'portfolio' ? 'افزودن نمونه کار جدید' : 'افزودن محصول فروشگاهی'}
                </h2>
                <p className="sheet-modal-subtitle">تصویر و عنوان در ویترین پروفایل نمایش داده می‌شود</p>
              </div>
              <button
                type="button"
                className="sheet-close-btn"
                onClick={() => setAddItemOpen(false)}
                aria-label="بستن"
              >
                <X size={20} />
              </button>
            </div>

            <form className="form-stack" onSubmit={(e) => void onCreatePortfolioItem(e)} noValidate>
              <div className="tabs">
                <button
                  type="button"
                  className={`tab-btn ${newItemKind === 'portfolio' ? 'is-active' : ''}`}
                  onClick={() => setNewItemKind('portfolio')}
                >
                  نمونه کار
                </button>
                <button
                  type="button"
                  className={`tab-btn ${newItemKind === 'product' ? 'is-active' : ''}`}
                  onClick={() => setNewItemKind('product')}
                >
                  محصول فروشگاهی
                </button>
              </div>

              {itemError && <div className="alert-error">{itemError}</div>}

              <div className="field">
                <label className="field-label" htmlFor="item-title">
                  عنوان *
                </label>
                <input
                  id="item-title"
                  className="input"
                  placeholder={
                    newItemKind === 'portfolio'
                      ? 'مثلاً: نصب تابلو برق صنعتی'
                      : 'مثلاً: کلید هوشمند لمسی'
                  }
                  value={newItemTitle}
                  onChange={(e) => setNewItemTitle(e.target.value)}
                />
              </div>

              {newItemKind === 'product' && (
                <div className="field">
                  <label className="field-label" htmlFor="item-price">
                    قیمت (تومان - اختیاری)
                  </label>
                  <input
                    id="item-price"
                    dir="ltr"
                    className="input"
                    placeholder="مثلاً: 1500000"
                    value={newItemPrice}
                    onChange={(e) => setNewItemPrice(e.target.value)}
                  />
                </div>
              )}

              <div className="field">
                <label className="field-label" htmlFor="item-image">
                  تصویر *
                </label>
                <label htmlFor="item-image" className="item-upload-dropzone">
                  {newItemPreview ? (
                    <img src={newItemPreview} alt="پیش‌نمایش تصویر" className="item-upload-preview" />
                  ) : (
                    <div className="item-upload-empty">
                      <Camera size={24} />
                      <span>انتخاب تصویر از گالری</span>
                    </div>
                  )}
                </label>
                <input
                  id="item-image"
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  onChange={(e) => {
                    const file = e.target.files?.[0] || null;
                    setNewItemFile(file);
                    setNewItemPreview(file ? URL.createObjectURL(file) : null);
                  }}
                />
              </div>

              <button type="submit" className="btn-primary btn-full" disabled={creatingItem}>
                {creatingItem ? 'در حال ثبت...' : 'ثبت در پروفایل'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Add Credential (Work History / Certificate) Modal */}
      {addCredentialOpen && (
        <div
          className="sheet-backdrop"
          onClick={() => setAddCredentialOpen(false)}
          role="presentation"
        >
          <div
            className="sheet-modal sheet-modal--compact"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="افزودن سابقه یا مدرک"
          >
            <div className="sheet-modal-header">
              <div>
                <h2 className="sheet-modal-title">
                  {newCredKind === 'experience' ? 'افزودن سابقه کاری' : 'افزودن مدرک یا گواهینامه'}
                </h2>
                <p className="sheet-modal-subtitle">
                  در ویترین پروفایل کاربری شما نمایش داده می‌شود
                </p>
              </div>
              <button
                type="button"
                className="sheet-close-btn"
                onClick={() => setAddCredentialOpen(false)}
                aria-label="بستن"
              >
                <X size={20} />
              </button>
            </div>

            <form className="form-stack" onSubmit={(e) => void onCreateCredential(e)} noValidate>
              <div className="tabs">
                <button
                  type="button"
                  className={`tab-btn ${newCredKind === 'experience' ? 'is-active' : ''}`}
                  onClick={() => setNewCredKind('experience')}
                >
                  سابقه کار
                </button>
                <button
                  type="button"
                  className={`tab-btn ${newCredKind === 'certificate' ? 'is-active' : ''}`}
                  onClick={() => setNewCredKind('certificate')}
                >
                  مدرک / گواهینامه
                </button>
              </div>

              {credError && <div className="alert-error">{credError}</div>}

              <div className="field">
                <label className="field-label" htmlFor="cred-title">
                  {newCredKind === 'experience' ? 'عنوان شغلی / پروژه *' : 'عنوان مدرک یا دوره *'}
                </label>
                <input
                  id="cred-title"
                  className="input"
                  placeholder={
                    newCredKind === 'experience'
                      ? 'مثلاً: تکنسین ارشد تاسیسات ساختمانی'
                      : 'مثلاً: گواهینامه فنی و حرفه‌ای برق درجه ۱'
                  }
                  value={newCredTitle}
                  onChange={(e) => setNewCredTitle(e.target.value)}
                />
              </div>

              <div className="field">
                <label className="field-label" htmlFor="cred-org">
                  {newCredKind === 'experience'
                    ? 'نام شرکت یا مجموعه (اختیاری)'
                    : 'مرجع صادرکننده (اختیاری)'}
                </label>
                <input
                  id="cred-org"
                  className="input"
                  placeholder={
                    newCredKind === 'experience'
                      ? 'مثلاً: شرکت مهندسی سازه‌گستر'
                      : 'مثلاً: سازمان آموزش فنی و حرفه‌ای'
                  }
                  value={newCredOrg}
                  onChange={(e) => setNewCredOrg(e.target.value)}
                />
              </div>

              <div className="field">
                <label className="field-label" htmlFor="cred-period">
                  {newCredKind === 'experience' ? 'بازه زمانی (اختیاری)' : 'سال یا تاریخ صدور (اختیاری)'}
                </label>
                <input
                  id="cred-period"
                  className="input"
                  placeholder={newCredKind === 'experience' ? 'مثلاً: ۱۳۹۹ تا ۱۴۰۳' : 'مثلاً: ۱۴۰۲'}
                  value={newCredPeriod}
                  onChange={(e) => setNewCredPeriod(e.target.value)}
                />
              </div>

              <div className="field">
                <label className="field-label" htmlFor="cred-desc">
                  توضیحات تکمیلی (اختیاری)
                </label>
                <textarea
                  id="cred-desc"
                  className="input textarea"
                  rows={3}
                  placeholder="خلاصه‌ای از مسئولیت‌ها، دستاوردها یا مهارت‌های مرتبط..."
                  value={newCredDesc}
                  onChange={(e) => setNewCredDesc(e.target.value)}
                />
              </div>

              <div className="field">
                <label className="field-label" htmlFor="cred-image">
                  تصویر مدرک یا گواهی (اختیاری)
                </label>
                <label htmlFor="cred-image" className="item-upload-dropzone">
                  {newCredPreview ? (
                    <img src={newCredPreview} alt="پیش‌نمایش مدرک" className="item-upload-preview" />
                  ) : (
                    <div className="item-upload-empty">
                      <Camera size={24} />
                      <span>انتخاب تصویر مدرک یا گواهی</span>
                    </div>
                  )}
                </label>
                <input
                  id="cred-image"
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  onChange={(e) => {
                    const file = e.target.files?.[0] || null;
                    setNewCredFile(file);
                    setNewCredPreview(file ? URL.createObjectURL(file) : null);
                  }}
                />
              </div>

              <button type="submit" className="btn-primary btn-full" disabled={creatingCred}>
                {creatingCred ? 'در حال ثبت...' : 'ذخیره در پروفایل'}
              </button>
            </form>
          </div>
        </div>
      )}
    </AppShell>
  );
}
