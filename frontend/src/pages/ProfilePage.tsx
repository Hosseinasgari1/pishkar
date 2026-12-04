import React, { useEffect, useState } from 'react';
import {
  Camera,
  User as UserIcon,
  X,
} from 'lucide-react';
import { useForm } from 'react-hook-form';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { extractApiErrorMessage } from '../api/client';
import { profileApi } from '../api/profileApi';
import {
  GeoLocation,
  ProfilePayload,
  SkillCategoryTree,
  WorkMode,
  WorkerCredentialKind,
} from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { usePwaInstall } from '../auth/usePwaInstall';
import { AppShell } from '../components/AppShell';
import { LocationPickerCard } from '../components/IranMapPicker';
import { WorkerShowcase } from '../components/WorkerShowcase';

interface BasicFormValues {
  full_name: string;
  national_code: string;
  headline: string;
  city: string;
  bio: string;
  company_name: string;
}

const WORK_MODE_OPTIONS: { value: WorkMode; label: string }[] = [
  { value: 'onsite', label: 'حضوری' },
  { value: 'remote', label: 'غیرحضوری' },
];

const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';

function normalizeDigits(value: string): string {
  return value
    .trim()
    .split('')
    .map((ch) => {
      const pIdx = PERSIAN_DIGITS.indexOf(ch);
      if (pIdx !== -1) return String(pIdx);
      const aIdx = ARABIC_DIGITS.indexOf(ch);
      if (aIdx !== -1) return String(aIdx);
      return ch;
    })
    .join('');
}

function isValidNationalCode(raw: string): boolean {
  const code = normalizeDigits(raw);
  if (!/^\d{10}$/.test(code)) return false;
  if (new Set(code).size === 1) return false;
  const check = Number(code[9]);
  let total = 0;
  for (let i = 0; i < 9; i += 1) {
    total += Number(code[i]) * (10 - i);
  }
  const rem = total % 11;
  return rem < 2 ? check === rem : check === 11 - rem;
}

export function ProfilePage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user, refreshUser, logout } = useAuth();
  const { canInstall, isInstalled, triggerInstall } = usePwaInstall();

  const [profile, setProfile] = useState<ProfilePayload | null>(null);
  const [skillsTree, setSkillsTree] = useState<SkillCategoryTree[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Edit profile modal state
  const [editOpen, setEditOpen] = useState(() => searchParams.get('tab') === 'worker');
  const [editTab, setEditTab] = useState<'basic' | 'worker'>(
    searchParams.get('tab') === 'worker' ? 'worker' : 'basic'
  );
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);
  const [savingWorker, setSavingWorker] = useState(false);

  // Avatar & cover drafts
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [removeAvatarFlag, setRemoveAvatarFlag] = useState(false);

  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [coverPreview, setCoverPreview] = useState<string | null>(null);
  const [removeCoverFlag, setRemoveCoverFlag] = useState(false);

  // Worker settings draft
  const [selectedSkillIds, setSelectedSkillIds] = useState<number[]>([]);
  const [selectedWorkModes, setSelectedWorkModes] = useState<WorkMode[]>([]);
  const [locationValue, setLocationValue] = useState<GeoLocation | null>(null);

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

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<BasicFormValues>({
    defaultValues: {
      full_name: '',
      national_code: '',
      headline: '',
      city: '',
      bio: '',
      company_name: '',
    },
  });

  useEffect(() => {
    const requestedTab = searchParams.get('tab');
    if (requestedTab === 'worker') {
      setEditTab('worker');
      setEditOpen(true);
    } else if (requestedTab === 'edit') {
      setEditTab('basic');
      setEditOpen(true);
    }
  }, [searchParams]);

  const syncProfileState = (prof: ProfilePayload) => {
    setProfile(prof);
    reset({
      full_name: prof.full_name || '',
      national_code: prof.national_code || '',
      headline: prof.headline || '',
      city: prof.city || '',
      bio: prof.bio || '',
      company_name: prof.employer_profile?.company_name || '',
    });
    setAvatarPreview(prof.avatar);
    setAvatarFile(null);
    setRemoveAvatarFlag(false);
    setCoverPreview(prof.cover_image);
    setCoverFile(null);
    setRemoveCoverFlag(false);

    if (prof.worker_profile) {
      setSelectedSkillIds(prof.worker_profile.skill_ids || []);
      setSelectedWorkModes(prof.worker_profile.work_modes || []);
      setLocationValue(prof.worker_profile.location || null);
    } else {
      setSelectedSkillIds([]);
      setSelectedWorkModes([]);
      setLocationValue(null);
    }
  };

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        setLoading(true);
        const [prof, skills] = await Promise.all([profileApi.getProfile(), profileApi.getSkills()]);
        if (!active) return;
        syncProfileState(prof);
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const openEditModal = (tab: 'basic' | 'worker' = 'basic') => {
    setSaveError(null);
    setSaveSuccess(null);
    setEditTab(tab);
    setEditOpen(true);
  };

  const closeEditModal = () => {
    setEditOpen(false);
    if (searchParams.has('tab')) {
      const next = new URLSearchParams(searchParams);
      next.delete('tab');
      setSearchParams(next, { replace: true });
    }
  };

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

  const handleAvatarChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] || null;
    if (!file) return;
    setAvatarFile(file);
    setRemoveAvatarFlag(false);
    setAvatarPreview(URL.createObjectURL(file));
  };

  const handleCoverChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] || null;
    if (!file) return;
    setCoverFile(file);
    setRemoveCoverFlag(false);
    setCoverPreview(URL.createObjectURL(file));
  };

  const handleQuickCoverUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] || null;
    if (!file) return;
    try {
      const updated = await profileApi.updateProfile({ cover_image: file });
      syncProfileState(updated);
      await refreshUser();
    } catch (err) {
      setLoadError(extractApiErrorMessage(err, 'خطا در به‌روزرسانی تصویر کاور.'));
    } finally {
      e.target.value = '';
    }
  };

  const toggleSkill = (skillId: number) => {
    setSelectedSkillIds((prev) =>
      prev.includes(skillId) ? prev.filter((id) => id !== skillId) : [...prev, skillId]
    );
  };

  const toggleWorkMode = (mode: WorkMode) => {
    setSelectedWorkModes((prev) =>
      prev.includes(mode) ? prev.filter((m) => m !== mode) : [...prev, mode]
    );
  };

  const onSaveBasic = async (values: BasicFormValues) => {
    setSaveError(null);
    setSaveSuccess(null);

    if (!values.full_name.trim()) {
      setSaveError('نام و نام خانوادگی الزامی است.');
      return;
    }

    const isLegal = profile?.person_type === 'legal';
    const normalizedNc = normalizeDigits(values.national_code || '');
    if (!isLegal && !isValidNationalCode(normalizedNc)) {
      setSaveError('کد ملی باید ۱۰ رقم معتبر باشد.');
      return;
    }

    try {
      const updated = await profileApi.updateProfile({
        full_name: values.full_name.trim(),
        ...(isLegal ? {} : { national_code: normalizedNc }),
        headline: values.headline.trim(),
        city: values.city.trim(),
        bio: values.bio.trim(),
        company_name: values.company_name.trim(),
        ...(avatarFile ? { avatar: avatarFile } : removeAvatarFlag ? { remove_avatar: true } : {}),
        ...(coverFile ? { cover_image: coverFile } : removeCoverFlag ? { remove_cover: true } : {}),
      });
      syncProfileState(updated);
      await refreshUser();
      setSaveSuccess('تغییرات پروفایل با موفقیت ذخیره شد.');
    } catch (err) {
      setSaveError(extractApiErrorMessage(err, 'خطا در ذخیره پروفایل.'));
    }
  };

  const onSaveWorker = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaveError(null);
    setSaveSuccess(null);

    if (selectedSkillIds.length === 0) {
      setSaveError('حداقل یک مهارت تخصصی انتخاب کنید.');
      return;
    }
    if (selectedWorkModes.length === 0) {
      setSaveError('حداقل یک نوع انجام کار (حضوری یا غیرحضوری) را انتخاب کنید.');
      return;
    }

    setSavingWorker(true);
    try {
      const updated = await profileApi.updateProfile({
        skill_ids: selectedSkillIds,
        work_modes: selectedWorkModes,
        location: locationValue,
      });
      syncProfileState(updated);
      await refreshUser();
      setSaveSuccess('مهارت‌ها و موقعیت مکانی با موفقیت ذخیره شد.');
    } catch (err) {
      setSaveError(extractApiErrorMessage(err, 'خطا در ذخیره مهارت‌ها و موقعیت مکانی.'));
    } finally {
      setSavingWorker(false);
    }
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
      const digits = normalizeDigits(newItemPrice).replace(/[^\d]/g, '');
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

  const displayHeadline =
    profile?.headline?.trim() ||
    (profile?.worker_profile?.skills?.[0]?.name
      ? `متخصص ${profile.worker_profile.skills[0].name}`
      : profile?.employer_profile?.company_name
        ? profile.employer_profile.company_name
        : 'کاربر پیشکار');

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
        headline={displayHeadline}
        avatar={profile?.avatar || null}
        coverImage={profile?.cover_image || null}
        bio={profile?.bio || ''}
        city={profile?.city || ''}
        isPhoneVerified={Boolean(profile?.is_phone_verified ?? user?.is_phone_verified)}
        isCompleted={Boolean(profile?.is_completed)}
        workerCompleted={Boolean(profile?.worker_completed)}
        memberSince={profile?.member_since}
        skills={profile?.worker_profile?.skills || []}
        skillsTree={skillsTree}
        workModes={profile?.worker_profile?.work_modes || []}
        hasLocation={Boolean(
          profile?.worker_profile?.has_location || profile?.worker_profile?.location
        )}
        portfolioItems={profile?.portfolio_items || []}
        credentials={profile?.credentials || []}
        stats={profile?.stats}
        followersCount={profile?.followers_count}
        loadError={loadError}
        onBack={() => navigate(-1)}
        onQuickCoverUpload={(e) => void handleQuickCoverUpload(e)}
        onOpenEdit={openEditModal}
        onOpenAddItem={openAddItemModal}
        onDeletePortfolioItem={(id) => void onDeletePortfolioItem(id)}
        deletingItemId={deletingItemId}
        onOpenAddCredential={openAddCredentialModal}
        onDeleteCredential={(id) => void onDeleteCredential(id)}
        deletingCredentialId={deletingCredId}
        canInstall={canInstall}
        isInstalled={isInstalled}
        onTriggerInstall={() => void triggerInstall()}
        onLogout={() => void handleLogout()}
      />

      {/* Edit Profile & Worker Settings Modal */}
      {editOpen && (
        <div className="sheet-backdrop" onClick={closeEditModal} role="presentation">
          <div
            className="sheet-modal"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="ویرایش پروفایل"
          >
            <div className="sheet-modal-header">
              <div>
                <h2 className="sheet-modal-title">تنظیمات و ویرایش پروفایل</h2>
                <p className="sheet-modal-subtitle">مشخصات فردی، کاور، مهارت‌ها و موقعیت مکانی</p>
              </div>
              <button
                type="button"
                className="sheet-close-btn"
                onClick={closeEditModal}
                aria-label="بستن"
              >
                <X size={20} />
              </button>
            </div>

            <div className="tabs" style={{ marginBottom: '0.85rem' }}>
              <button
                type="button"
                className={`tab-btn ${editTab === 'basic' ? 'is-active' : ''}`}
                onClick={() => {
                  setEditTab('basic');
                  setSaveError(null);
                  setSaveSuccess(null);
                }}
              >
                اطلاعات پایه و کاور
              </button>
              <button
                type="button"
                className={`tab-btn ${editTab === 'worker' ? 'is-active' : ''}`}
                onClick={() => {
                  setEditTab('worker');
                  setSaveError(null);
                  setSaveSuccess(null);
                }}
              >
                مهارت‌ها و موقعیت مکانی
              </button>
            </div>

            {saveError && <div className="alert-error">{saveError}</div>}
            {saveSuccess && <div className="alert-success">{saveSuccess}</div>}

            {editTab === 'basic' ? (
              <form className="form-stack" onSubmit={handleSubmit(onSaveBasic)} noValidate>
                <div className="edit-media-row">
                  <div className="edit-cover-box">
                    <label className="field-label" htmlFor="prof-cover">
                      تصویر کاور
                    </label>
                    <div className="edit-cover-preview">
                      {coverPreview ? (
                        <img src={coverPreview} alt="پیش‌نمایش کاور" />
                      ) : (
                        <span>بدون کاور</span>
                      )}
                    </div>
                    <div className="edit-media-actions">
                      <label htmlFor="prof-cover" className="btn-secondary btn-sm">
                        انتخاب کاور
                      </label>
                      <input
                        id="prof-cover"
                        type="file"
                        accept="image/*"
                        className="sr-only"
                        onChange={handleCoverChange}
                      />
                      {coverPreview && (
                        <button
                          type="button"
                          className="btn-ghost-danger btn-sm"
                          onClick={() => {
                            setCoverFile(null);
                            setCoverPreview(null);
                            setRemoveCoverFlag(true);
                          }}
                        >
                          حذف
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="edit-avatar-box">
                    <label className="field-label" htmlFor="prof-avatar">
                      تصویر آواتار
                    </label>
                    <div className="edit-avatar-preview">
                      {avatarPreview ? (
                        <img src={avatarPreview} alt="پیش‌نمایش آواتار" />
                      ) : (
                        <UserIcon size={28} />
                      )}
                    </div>
                    <div className="edit-media-actions">
                      <label htmlFor="prof-avatar" className="btn-secondary btn-sm">
                        انتخاب عکس
                      </label>
                      <input
                        id="prof-avatar"
                        type="file"
                        accept="image/*"
                        className="sr-only"
                        onChange={handleAvatarChange}
                      />
                      {avatarPreview && (
                        <button
                          type="button"
                          className="btn-ghost-danger btn-sm"
                          onClick={() => {
                            setAvatarFile(null);
                            setAvatarPreview(null);
                            setRemoveAvatarFlag(true);
                          }}
                        >
                          حذف
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                <div className="field">
                  <label className="field-label" htmlFor="prof-fullname">
                    نام و نام خانوادگی *
                  </label>
                  <input
                    id="prof-fullname"
                    className="input"
                    {...register('full_name', { required: 'نام و نام خانوادگی الزامی است.' })}
                  />
                  {errors.full_name && (
                    <span className="field-error">{errors.full_name.message}</span>
                  )}
                </div>

                <div className="field">
                  <label className="field-label" htmlFor="prof-headline">
                    عنوان تخصصی (زیر نام پروفایل)
                  </label>
                  <input
                    id="prof-headline"
                    className="input"
                    placeholder="مثلاً: برق‌کار حرفه‌ای ساختمان"
                    {...register('headline')}
                  />
                </div>

                <div className="form-grid-2">
                  <div className="field">
                    <label className="field-label" htmlFor="prof-national-code">
                      {profile?.person_type === 'legal' ? 'شناسه ملی شرکت' : 'کد ملی *'}
                    </label>
                    {profile?.person_type === 'legal' ? (
                      <input
                        id="prof-national-code"
                        dir="ltr"
                        readOnly
                        value={profile.legal_national_id || ''}
                        className="input"
                        style={{ background: '#f8fafc', color: '#475569' }}
                      />
                    ) : (
                      <input
                        id="prof-national-code"
                        dir="ltr"
                        maxLength={10}
                        className="input"
                        placeholder="10 رقم"
                        {...register('national_code', { required: 'کد ملی الزامی است.' })}
                      />
                    )}
                  </div>

                  <div className="field">
                    <label className="field-label" htmlFor="prof-city">
                      شهر
                    </label>
                    <input id="prof-city" className="input" {...register('city')} />
                  </div>
                </div>

                <div className="field">
                  <label className="field-label" htmlFor="prof-company">
                    نام کسب‌وکار یا شرکت (اختیاری)
                  </label>
                  <input id="prof-company" className="input" {...register('company_name')} />
                </div>

                <div className="field">
                  <label className="field-label" htmlFor="prof-bio">
                    معرفی کوتاه (بیوگرافی)
                  </label>
                  <textarea
                    id="prof-bio"
                    rows={3}
                    className="textarea"
                    placeholder="سابقه کاری، کیفیت خدمات و توضیح کوتاه درباره فعالیت خود..."
                    {...register('bio')}
                  />
                </div>

                <button type="submit" className="btn-primary btn-full" disabled={isSubmitting}>
                  {isSubmitting ? 'در حال ذخیره...' : 'ذخیره اطلاعات پروفایل'}
                </button>
              </form>
            ) : (
              <form className="form-stack" onSubmit={(e) => void onSaveWorker(e)} noValidate>
                <div className="section-box">
                  <h3 className="section-title">مهارت‌ها و دسته‌بندی تخصصی *</h3>
                  {skillsTree.map((category) => (
                    <div key={category.id} className="skill-group">
                      <div className="skill-group-title">{category.name}</div>
                      <div className="chip-list">
                        {(category.children.length > 0 ? category.children : [category]).map(
                          (skill) => {
                            const checked = selectedSkillIds.includes(skill.id);
                            return (
                              <label
                                key={skill.id}
                                className={`chip-option ${checked ? 'is-checked' : ''}`}
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleSkill(skill.id)}
                                />
                                <span>{skill.name}</span>
                              </label>
                            );
                          }
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="section-box">
                  <h3 className="section-title">نحوه انجام کار *</h3>
                  <div className="checkbox-row">
                    {WORK_MODE_OPTIONS.map((mode) => (
                      <label key={mode.value} className="check-item">
                        <input
                          type="checkbox"
                          checked={selectedWorkModes.includes(mode.value)}
                          onChange={() => toggleWorkMode(mode.value)}
                        />
                        <span>{mode.label}</span>
                      </label>
                    ))}
                  </div>
                </div>

                <LocationPickerCard
                  title="موقعیت مکانی روی نقشه (اختیاری)"
                  lat={locationValue ? String(locationValue.lat) : ''}
                  lng={locationValue ? String(locationValue.lng) : ''}
                  showAddressInput={false}
                  onLocationChange={({ lat, lng }) => {
                    const parsedLat = Number.parseFloat(lat);
                    const parsedLng = Number.parseFloat(lng);
                    if (Number.isFinite(parsedLat) && Number.isFinite(parsedLng)) {
                      setLocationValue({ lat: parsedLat, lng: parsedLng });
                    } else {
                      setLocationValue(null);
                    }
                  }}
                />

                <button type="submit" className="btn-primary btn-full" disabled={savingWorker}>
                  {savingWorker ? 'در حال ذخیره...' : 'ذخیره مهارت‌ها و موقعیت'}
                </button>
              </form>
            )}
          </div>
        </div>
      )}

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
