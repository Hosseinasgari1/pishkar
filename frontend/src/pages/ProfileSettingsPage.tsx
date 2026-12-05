import React, { useEffect, useRef, useState } from 'react';
import {
  Award,
  BadgeCheck,
  Briefcase,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  LogOut,
  Phone,
  ShieldCheck,
  User as UserIcon,
  Wallet,
} from 'lucide-react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { extractApiErrorMessage } from '../api/client';
import { profileApi } from '../api/profileApi';
import { GeoLocation, ProfilePayload, SkillCategoryTree, WorkMode } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { usePwaInstall } from '../auth/usePwaInstall';
import { AppShell } from '../components/AppShell';
import { LocationPickerCard } from '../components/IranMapPicker';
import { normalizeIranianNationalCodeClient } from '../components/validation';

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

function formatMemberSince(isoDate?: string | null): string {
  if (!isoDate) return '';
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('fa-IR', { year: 'numeric', month: 'long' });
}

function formatRoleLabel(role?: string | null): string {
  if (role === 'worker') return 'نیروی کار';
  if (role === 'employer') return 'کارفرما';
  if (role === 'dual') return 'نیروی کار و کارفرما';
  return 'عضو پیشکار';
}

export function ProfileSettingsPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user, refreshUser, logout } = useAuth();
  const { canInstall, isInstalled, triggerInstall } = usePwaInstall();
  const editorRef = useRef<HTMLDivElement | null>(null);

  const [profile, setProfile] = useState<ProfilePayload | null>(null);
  const [skillsTree, setSkillsTree] = useState<SkillCategoryTree[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const initialSection = searchParams.get('section') === 'worker' ? 'worker' : 'basic';
  const [activeSection, setActiveSection] = useState<'basic' | 'worker'>(initialSection);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);
  const [savingWorker, setSavingWorker] = useState(false);

  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [removeAvatarFlag, setRemoveAvatarFlag] = useState(false);

  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [coverPreview, setCoverPreview] = useState<string | null>(null);
  const [removeCoverFlag, setRemoveCoverFlag] = useState(false);

  const [selectedSkillIds, setSelectedSkillIds] = useState<number[]>([]);
  const [selectedWorkModes, setSelectedWorkModes] = useState<WorkMode[]>([]);
  const [locationValue, setLocationValue] = useState<GeoLocation | null>(null);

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
    const requested = searchParams.get('section');
    if (requested === 'worker' || requested === 'basic') {
      setActiveSection(requested);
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
        setLoadError(extractApiErrorMessage(err, 'خطا در بارگذاری تنظیمات حساب.'));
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

  const switchSection = (section: 'basic' | 'worker') => {
    setActiveSection(section);
    setSaveError(null);
    setSaveSuccess(null);
    const next = new URLSearchParams(searchParams);
    next.set('section', section);
    setSearchParams(next, { replace: true });
    editorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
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
    const normalizedNc = normalizeIranianNationalCodeClient(values.national_code || '');
    if (!isLegal && !normalizedNc) {
      setSaveError('کد ملی باید ۱۰ رقم معتبر باشد.');
      return;
    }

    try {
      const updated = await profileApi.updateProfile({
        full_name: values.full_name.trim(),
        ...(isLegal ? {} : { national_code: normalizedNc! }),
        headline: values.headline.trim(),
        city: values.city.trim(),
        bio: values.bio.trim(),
        company_name: values.company_name.trim(),
        ...(avatarFile ? { avatar: avatarFile } : removeAvatarFlag ? { remove_avatar: true } : {}),
        ...(coverFile ? { cover_image: coverFile } : removeCoverFlag ? { remove_cover: true } : {}),
      });
      syncProfileState(updated);
      await refreshUser();
      setSaveSuccess('اطلاعات پروفایل و تصاویر با موفقیت ذخیره شد.');
    } catch (err) {
      setSaveError(extractApiErrorMessage(err, 'خطا در ذخیره پروفایل.'));
    }
  };

  const onSaveWorker = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaveError(null);
    setSaveSuccess(null);

    if (selectedSkillIds.length === 0) {
      setSaveError('حداقل یک مهارت تخصصی برای فعالیت به عنوان نیروی کار انتخاب کنید.');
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
      setSaveSuccess('مهارت‌ها، نحوه همکاری و موقعیت مکانی با موفقیت ذخیره شد.');
    } catch (err) {
      setSaveError(extractApiErrorMessage(err, 'خطا در ذخیره اطلاعات نیروی کار.'));
    } finally {
      setSavingWorker(false);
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

  const memberSinceText = formatMemberSince(profile?.member_since);
  const targetUserId = profile?.id ?? user?.id;
  const isPhoneVerified = Boolean(profile?.is_phone_verified ?? user?.is_phone_verified);

  return (
    <AppShell hideTopBar hidePageHeader>
      <div className="settings-page">
        <header className="settings-sticky-bar">
          <button
            type="button"
            className="settings-back-btn"
            onClick={() => navigate('/profile')}
            aria-label="بازگشت به پروفایل"
          >
            <ChevronRight size={20} />
            <span>بازگشت به پروفایل</span>
          </button>
          <h1 className="settings-page-title">تنظیمات و ویرایش حساب</h1>
        </header>

        {loadError && <div className="alert-error">{loadError}</div>}

        {loading ? (
          <div className="profile-showcase-loading">
            <div className="spinner" />
            <p>در حال بارگذاری تنظیمات حساب...</p>
          </div>
        ) : (
          <>
            {/* Account Summary & Verification Status */}
            <section className="settings-account-card">
              <div className="settings-account-top">
                <div className="settings-account-avatar">
                  {avatarPreview ? (
                    <img src={avatarPreview} alt={displayName} />
                  ) : (
                    <UserIcon size={26} />
                  )}
                </div>
                <div className="settings-account-meta">
                  <div className="settings-account-name-row">
                    <strong>{displayName}</strong>
                    {isPhoneVerified && (
                      <span className="profile-verified-shield" title="تاییدشده">
                        <BadgeCheck size={17} />
                      </span>
                    )}
                  </div>
                  <span className="settings-account-role">
                    {formatRoleLabel(profile?.role || user?.role)}
                  </span>
                </div>
              </div>

              <div className="settings-status-pills">
                {user?.phone && (
                  <span className="settings-status-pill" dir="ltr">
                    <Phone size={13} />
                    <span>{user.phone}</span>
                  </span>
                )}
                {isPhoneVerified && profile?.is_completed && (
                  <span className="settings-status-pill is-verified">
                    <CheckCircle2 size={13} />
                    <span>هویت تاییدشده</span>
                  </span>
                )}
                {profile?.worker_completed && (
                  <span className="settings-status-pill is-available">
                    <ShieldCheck size={13} />
                    <span>آماده دریافت سفارش</span>
                  </span>
                )}
                {memberSinceText && (
                  <span className="settings-status-pill">
                    <Calendar size={13} />
                    <span>عضو از {memberSinceText}</span>
                  </span>
                )}
              </div>
            </section>

            {/* Quick Account & Tools List (Snapp / Instagram style) */}
            <section className="settings-menu-card" aria-label="امکانات حساب کاربری">
              <h2 className="settings-group-heading">مدیریت حساب و ابزارها</h2>
              <div className="settings-menu-list">
                {targetUserId && (
                  <Link to={`/workers/${targetUserId}`} className="settings-menu-row">
                    <span className="settings-menu-row-main">
                      <span className="settings-menu-icon is-blue">
                        <Eye size={17} />
                      </span>
                      <span>
                        <strong>پیش‌نمایش پروفایل از دید کارفرما</strong>
                        <small>نمایش صفحه عمومی شما بدون شماره تماس</small>
                      </span>
                    </span>
                    <ChevronLeft size={17} className="settings-menu-chevron" />
                  </Link>
                )}

                <Link to="/wallet" className="settings-menu-row">
                  <span className="settings-menu-row-main">
                    <span className="settings-menu-icon is-emerald">
                      <Wallet size={17} />
                    </span>
                    <span>
                      <strong>کیف پول و امور مالی</strong>
                      <small>موجودی امانی، برداشت وجه و تراکنش‌ها</small>
                    </span>
                  </span>
                  <ChevronLeft size={17} className="settings-menu-chevron" />
                </Link>

                <Link to="/jobs/my" className="settings-menu-row">
                  <span className="settings-menu-row-main">
                    <span className="settings-menu-icon is-amber">
                      <Briefcase size={17} />
                    </span>
                    <span>
                      <strong>کارها و درخواست‌های من</strong>
                      <small>مدیریت سفارش‌های ثبت‌شده و همکاری‌ها</small>
                    </span>
                  </span>
                  <ChevronLeft size={17} className="settings-menu-chevron" />
                </Link>

                {canInstall && !isInstalled && (
                  <button
                    type="button"
                    className="settings-menu-row"
                    onClick={() => void triggerInstall()}
                  >
                    <span className="settings-menu-row-main">
                      <span className="settings-menu-icon is-indigo">
                        <Download size={17} />
                      </span>
                      <span>
                        <strong>نصب اپلیکیشن پیشکار</strong>
                        <small>دسترسی سریع از صفحه اصلی گوشی</small>
                      </span>
                    </span>
                    <ChevronLeft size={17} className="settings-menu-chevron" />
                  </button>
                )}
              </div>
            </section>

            {/* Full Profile & Worker Editor */}
            <section className="settings-editor-card" ref={editorRef}>
              <div className="tabs" style={{ marginBottom: '0.9rem' }}>
                <button
                  type="button"
                  className={`tab-btn ${activeSection === 'basic' ? 'is-active' : ''}`}
                  onClick={() => switchSection('basic')}
                >
                  اطلاعات کاربری، آواتار و کاور
                </button>
                <button
                  type="button"
                  className={`tab-btn ${activeSection === 'worker' ? 'is-active' : ''}`}
                  onClick={() => switchSection('worker')}
                >
                  تخصص‌ها و محدوده فعالیت
                </button>
              </div>

              {saveError && <div className="alert-error">{saveError}</div>}
              {saveSuccess && <div className="alert-success">{saveSuccess}</div>}

              {activeSection === 'basic' ? (
                <form className="form-stack" onSubmit={handleSubmit(onSaveBasic)} noValidate>
                  <div className="edit-media-row">
                    <div className="edit-cover-box">
                      <label className="field-label" htmlFor="settings-cover">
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
                        <label htmlFor="settings-cover" className="btn-secondary btn-sm">
                          انتخاب کاور
                        </label>
                        <input
                          id="settings-cover"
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
                      <label className="field-label" htmlFor="settings-avatar">
                        تصویر پروفایل
                      </label>
                      <div className="edit-avatar-preview">
                        {avatarPreview ? (
                          <img src={avatarPreview} alt="پیش‌نمایش آواتار" />
                        ) : (
                          <UserIcon size={28} />
                        )}
                      </div>
                      <div className="edit-media-actions">
                        <label htmlFor="settings-avatar" className="btn-secondary btn-sm">
                          انتخاب عکس
                        </label>
                        <input
                          id="settings-avatar"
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
                    <label className="field-label" htmlFor="settings-fullname">
                      نام و نام خانوادگی *
                    </label>
                    <input
                      id="settings-fullname"
                      className="input"
                      {...register('full_name', { required: 'نام و نام خانوادگی الزامی است.' })}
                    />
                    {errors.full_name && (
                      <span className="field-error">{errors.full_name.message}</span>
                    )}
                  </div>

                  <div className="field">
                    <label className="field-label" htmlFor="settings-headline">
                      عنوان شغلی (اختیاری)
                    </label>
                    <input
                      id="settings-headline"
                      className="input"
                      placeholder="مثلاً: برق‌کار حرفه‌ای ساختمان"
                      {...register('headline')}
                    />
                  </div>

                  <div className="form-grid-2">
                    <div className="field">
                      <label className="field-label" htmlFor="settings-national-code">
                        {profile?.person_type === 'legal' ? 'شناسه ملی شرکت' : 'کد ملی *'}
                      </label>
                      {profile?.person_type === 'legal' ? (
                        <input
                          id="settings-national-code"
                          dir="ltr"
                          readOnly
                          value={profile.legal_national_id || ''}
                          className="input"
                          style={{ background: '#f8fafc', color: '#475569' }}
                        />
                      ) : (
                        <input
                          id="settings-national-code"
                          dir="ltr"
                          maxLength={10}
                          className="input"
                          placeholder="10 رقم"
                          {...register('national_code', { required: 'کد ملی الزامی است.' })}
                        />
                      )}
                    </div>

                    <div className="field">
                      <label className="field-label" htmlFor="settings-city">
                        شهر
                      </label>
                      <input id="settings-city" className="input" {...register('city')} />
                    </div>
                  </div>

                  <div className="field">
                    <label className="field-label" htmlFor="settings-company">
                      نام کسب‌وکار یا شرکت (اختیاری)
                    </label>
                    <input id="settings-company" className="input" {...register('company_name')} />
                  </div>

                  <div className="field">
                    <label className="field-label" htmlFor="settings-bio">
                      معرفی کوتاه (بیوگرافی)
                    </label>
                    <textarea
                      id="settings-bio"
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
                    <h3 className="section-title">
                      <Award size={15} /> مهارت‌ها و دسته‌بندی تخصصی *
                    </h3>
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
            </section>

            {/* Sign out */}
            <button
              type="button"
              className="settings-logout-btn"
              onClick={() => void handleLogout()}
            >
              <LogOut size={17} />
              <span>خروج از حساب کاربری</span>
            </button>
          </>
        )}
      </div>
    </AppShell>
  );
}
