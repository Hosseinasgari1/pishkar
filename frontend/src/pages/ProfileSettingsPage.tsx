import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  BadgeCheck,
  Briefcase,
  Building2,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  FileCheck2,
  GraduationCap,
  LogOut,
  MapPin,
  Pencil,
  Phone,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  User as UserIcon,
  UserCheck,
  Wallet,
  X,
} from 'lucide-react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { extractApiErrorMessage } from '../api/client';
import { profileApi } from '../api/profileApi';
import {
  CredentialMethodType,
  GeoLocation,
  ProfilePayload,
  SkillCategoryChild,
  SkillCategoryTree,
  SkillWorkMode,
} from '../api/types';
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

type SettingsView = 'menu' | 'basic' | 'skills';

const SKILL_WORK_MODE_LABELS: Record<SkillWorkMode, string> = {
  employer_location: 'در موقعیت کارفرما',
  worker_location: 'در موقعیت خودم',
  remote: 'دورکاری',
};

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

function resolveView(param: string | null): SettingsView {
  if (param === 'skills' || param === 'worker') return 'skills';
  if (param === 'basic' || param === 'edit') return 'basic';
  return 'menu';
}

export function ProfileSettingsPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user, refreshUser, logout } = useAuth();
  const { canInstall, isInstalled, triggerInstall } = usePwaInstall();

  const [profile, setProfile] = useState<ProfilePayload | null>(null);
  const [skillsTree, setSkillsTree] = useState<SkillCategoryTree[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [activeView, setActiveView] = useState<SettingsView>(() =>
    resolveView(searchParams.get('section'))
  );
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);
  const [savingWorker, setSavingWorker] = useState(false);

  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [removeAvatarFlag, setRemoveAvatarFlag] = useState(false);

  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [coverPreview, setCoverPreview] = useState<string | null>(null);
  const [removeCoverFlag, setRemoveCoverFlag] = useState(false);

  const [selectedSkill, setSelectedSkill] = useState<SkillCategoryChild | null>(null);
  const [skillSearch, setSkillSearch] = useState('');
  const [selectedWorkModes, setSelectedWorkModes] = useState<SkillWorkMode[]>([]);
  const [locationValue, setLocationValue] = useState<GeoLocation | null>(null);
  const [deletingSkillId, setDeletingSkillId] = useState<number | null>(null);

  // Credential (4 verification methods) modal state inside "تنظیمات مهارت‌ها"
  const [addCredOpen, setAddCredOpen] = useState(false);
  const [credSkillTarget, setCredSkillTarget] = useState<{ id: number; name: string } | null>(null);
  const [trackingCodes, setTrackingCodes] = useState<
    Record<'university_degree' | 'business_license' | 'technical_cert', string>
  >({
    university_degree: '',
    business_license: '',
    technical_cert: '',
  });
  const [endorserUsername, setEndorserUsername] = useState('');
  const [submittingMethod, setSubmittingMethod] = useState<CredentialMethodType | null>(null);
  const [credError, setCredError] = useState<string | null>(null);
  const [credSuccess, setCredSuccess] = useState<string | null>(null);
  const [deletingCredId, setDeletingCredId] = useState<number | null>(null);
  const [previewDoc, setPreviewDoc] = useState<{ title: string; image: string } | null>(null);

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
    setActiveView(resolveView(searchParams.get('section')));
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

  const openView = (view: SettingsView) => {
    setSaveError(null);
    setSaveSuccess(null);
    setActiveView(view);
    const next = new URLSearchParams(searchParams);
    if (view === 'menu') {
      next.delete('section');
    } else {
      next.set('section', view);
    }
    setSearchParams(next, { replace: true });
    window.scrollTo({ top: 0, behavior: 'smooth' });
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

  const registeredSkillIds = useMemo(() => {
    const ids = new Set<number>();
    for (const entry of profile?.worker_profile?.skill_settings || []) {
      ids.add(entry.skill_id);
    }
    for (const sk of profile?.worker_profile?.skills || []) {
      ids.add(sk.id);
    }
    return ids;
  }, [profile]);

  const availableSkillGroups = useMemo(
    () =>
      skillsTree
        .map((category) => {
          const items = (category.children.length > 0 ? category.children : [category]).filter(
            (skill) => !registeredSkillIds.has(skill.id)
          );
          return { id: category.id, name: category.name, items };
        })
        .filter((group) => group.items.length > 0),
    [skillsTree, registeredSkillIds]
  );

  const filteredSkillGroups = useMemo(() => {
    const normalizeFa = (val: string) =>
      val
        .replace(/ي/g, 'ی')
        .replace(/ك/g, 'ک')
        .replace(/[\u200c\s]+/g, ' ')
        .trim()
        .toLowerCase();

    const q = normalizeFa(skillSearch);
    if (!q) return availableSkillGroups;

    return availableSkillGroups
      .map((group) => {
        if (normalizeFa(group.name).includes(q)) return group;
        const matchedItems = group.items.filter((skill) => normalizeFa(skill.name).includes(q));
        return { ...group, items: matchedItems };
      })
      .filter((group) => group.items.length > 0);
  }, [availableSkillGroups, skillSearch]);

  useEffect(() => {
    if (selectedSkill && registeredSkillIds.has(selectedSkill.id)) {
      setSelectedSkill(null);
      setSelectedWorkModes([]);
      setLocationValue(null);
    }
  }, [selectedSkill, registeredSkillIds]);

  const selectSkill = (skill: SkillCategoryChild) => {
    setSelectedSkill(skill);
    setSelectedWorkModes([]);
    setLocationValue(null);
    setSaveError(null);
    setSaveSuccess(null);
  };

  const toggleWorkMode = (mode: SkillWorkMode) => {
    setSelectedWorkModes((prev) => {
      const next = prev.includes(mode) ? prev.filter((m) => m !== mode) : [...prev, mode];
      if (!next.includes('worker_location')) {
        setLocationValue(null);
      }
      return next;
    });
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

  const onSaveSkillsAndScope = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaveError(null);
    setSaveSuccess(null);

    if (!selectedSkill) {
      setSaveError('لطفاً یک مهارت را انتخاب کنید.');
      return;
    }
    if (selectedWorkModes.length === 0) {
      setSaveError('حداقل یک شیوه همکاری برای این مهارت انتخاب کنید.');
      return;
    }

    setSavingWorker(true);
    try {
      const updated = await profileApi.upsertWorkerSkill({
        skill_id: selectedSkill.id,
        work_modes: selectedWorkModes,
        location: selectedWorkModes.includes('worker_location') ? locationValue : null,
      });
      syncProfileState(updated);
      await refreshUser();
      // Reset to clean blank state so user can immediately configure & add another skill
      setSelectedSkill(null);
      setSkillSearch('');
      setSelectedWorkModes([]);
      setLocationValue(null);
      setSaveSuccess('مهارت با موفقیت ثبت و به پروفایل اضافه شد. می‌توانید مهارت جدیدی انتخاب کنید.');
    } catch (err) {
      setSaveError(extractApiErrorMessage(err, 'خطا در ثبت تنظیمات مهارت.'));
    } finally {
      setSavingWorker(false);
    }
  };

  const onDeleteWorkerSkill = async (skillId: number) => {
    setDeletingSkillId(skillId);
    setSaveError(null);
    setSaveSuccess(null);
    try {
      const updated = await profileApi.deleteWorkerSkill(skillId);
      syncProfileState(updated);
      await refreshUser();
    } catch (err) {
      setSaveError(extractApiErrorMessage(err, 'حذف مهارت انجام نشد.'));
    } finally {
      setDeletingSkillId(null);
    }
  };

  const openAddCredentialModal = (
    targetSkill: { id: number; name: string } | null = selectedSkill
      ? { id: selectedSkill.id, name: selectedSkill.name }
      : null
  ) => {
    setCredSkillTarget(targetSkill);
    setTrackingCodes({
      university_degree: '',
      business_license: '',
      technical_cert: '',
    });
    setEndorserUsername('');
    setCredError(null);
    setCredSuccess(null);
    setAddCredOpen(true);
  };

  const handleSubmitCredentialMethod = async (method: CredentialMethodType) => {
    setCredError(null);
    setCredSuccess(null);
    if (!credSkillTarget) {
      setCredError('ابتدا مهارت موردنظر را انتخاب کنید.');
      return;
    }

    if (method === 'peer_endorsement') {
      const cleanedUsername = endorserUsername.trim().replace(/^@+/, '');
      if (!cleanedUsername) {
        setCredError('نام کاربری نیروی کار تاییدکننده را وارد کنید.');
        return;
      }
      setSubmittingMethod(method);
      try {
        const created = await profileApi.createCredential({
          skill_id: credSkillTarget.id,
          kind: 'certificate',
          credential_type: 'peer_endorsement',
          endorser_username: cleanedUsername,
        });
        setProfile((prev) =>
          prev ? { ...prev, credentials: [created, ...(prev.credentials || [])] } : prev
        );
        setEndorserUsername('');
        setCredSuccess(
          `درخواست تایید مهارت «${credSkillTarget.name}» برای کاربر ${created.endorser_name || cleanedUsername} ارسال شد.`
        );
      } catch (err) {
        setCredError(extractApiErrorMessage(err, 'ارسال درخواست تایید مهارت ناموفق بود.'));
      } finally {
        setSubmittingMethod(null);
      }
      return;
    }

    const code = (trackingCodes[method] || '').trim();
    if (!code) {
      setCredError('کد پیگیری مدرک را وارد کنید.');
      return;
    }

    setSubmittingMethod(method);
    try {
      const created = await profileApi.createCredential({
        skill_id: credSkillTarget.id,
        kind: 'certificate',
        credential_type: method,
        tracking_code: code,
      });
      setProfile((prev) =>
        prev ? { ...prev, credentials: [created, ...(prev.credentials || [])] } : prev
      );
      setTrackingCodes((prev) => ({ ...prev, [method]: '' }));
      setCredSuccess(
        `مدرک «${created.credential_type_label || created.title}» با کد پیگیری ${code} برای مهارت «${credSkillTarget.name}» ثبت شد.`
      );
    } catch (err) {
      setCredError(extractApiErrorMessage(err, 'ثبت کد پیگیری مدرک ناموفق بود.'));
    } finally {
      setSubmittingMethod(null);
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
      setSaveError(extractApiErrorMessage(err, 'حذف مدرک انجام نشد.'));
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

  const memberSinceText = formatMemberSince(profile?.member_since);
  const targetUserId = profile?.id ?? user?.id;
  const isPhoneVerified = Boolean(profile?.is_phone_verified ?? user?.is_phone_verified);
  const credentials = profile?.credentials || [];

  const headerTitle =
    activeView === 'skills'
      ? 'تنظیمات مهارت‌ها'
      : activeView === 'basic'
        ? 'ویرایش پروفایل و کاور'
        : 'تنظیمات و حساب کاربری';

  return (
    <AppShell hideTopBar hidePageHeader>
      <div className="settings-page">
        <header className="settings-sticky-bar">
          <button
            type="button"
            className="settings-back-btn"
            onClick={() => (activeView === 'menu' ? navigate('/profile') : openView('menu'))}
          >
            <ChevronRight size={19} />
            <span>{activeView === 'menu' ? 'بازگشت به پروفایل' : 'تنظیمات'}</span>
          </button>
          <h1 className="settings-page-title">{headerTitle}</h1>
        </header>

        {loadError && <div className="alert-error">{loadError}</div>}

        {loading ? (
          <div className="profile-showcase-loading">
            <div className="spinner" />
            <p>در حال بارگذاری تنظیمات...</p>
          </div>
        ) : activeView === 'menu' ? (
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

            {/* Primary Snapp/Instagram Settings Menu */}
            <section className="settings-menu-card" aria-label="تنظیمات حساب کاربری">
              <h2 className="settings-group-heading">تنظیمات حساب و پروفایل</h2>
              <div className="settings-menu-list">
                <button
                  type="button"
                  className="settings-menu-row"
                  onClick={() => openView('skills')}
                >
                  <span className="settings-menu-row-main">
                    <span className="settings-menu-icon is-indigo">
                      <Sparkles size={17} />
                    </span>
                    <span>
                      <strong>تنظیمات مهارت‌ها</strong>
                      <small>
                        ثبت مهارت‌ها ({(profile?.worker_profile?.skill_ids?.length ?? 0).toLocaleString('fa-IR')})، محدوده کاری
                        و مدارک ({credentials.length.toLocaleString('fa-IR')})
                      </small>
                    </span>
                  </span>
                  <ChevronLeft size={17} className="settings-menu-chevron" />
                </button>

                <button
                  type="button"
                  className="settings-menu-row"
                  onClick={() => openView('basic')}
                >
                  <span className="settings-menu-row-main">
                    <span className="settings-menu-icon is-blue">
                      <Pencil size={17} />
                    </span>
                    <span>
                      <strong>ویرایش پروفایل و کاور</strong>
                      <small>نام، آواتار، تصویر کاور، شهر و بیوگرافی</small>
                    </span>
                  </span>
                  <ChevronLeft size={17} className="settings-menu-chevron" />
                </button>

                {targetUserId && (
                  <Link to={`/workers/${targetUserId}`} className="settings-menu-row">
                    <span className="settings-menu-row-main">
                      <span className="settings-menu-icon is-blue">
                        <Eye size={17} />
                      </span>
                      <span>
                        <strong>پیش‌نمایش پروفایل از دید کارفرما</strong>
                        <small>مشاهده نمای عمومی پروفایل شما</small>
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

            <button
              type="button"
              className="settings-logout-btn"
              onClick={() => void handleLogout()}
            >
              <LogOut size={17} />
              <span>خروج از حساب کاربری</span>
            </button>
          </>
        ) : activeView === 'skills' ? (
          <div className="settings-editor-stack">
            {saveError && <div className="alert-error">{saveError}</div>}
            {saveSuccess && <div className="alert-success">{saveSuccess}</div>}

            {/* Already Registered Skills in Profile */}
            {(profile?.worker_profile?.skill_settings?.length ||
              profile?.worker_profile?.skills?.length) ? (
              <section className="settings-editor-card">
                <h2 className="settings-group-heading">مهارت‌های ثبت‌شده در پروفایل</h2>
                <div className="registered-skills-list">
                  {profile?.worker_profile?.skill_settings &&
                    profile.worker_profile.skill_settings.length > 0
                    ? profile.worker_profile.skill_settings.map((entry) => {
                      const skillCerts = credentials.filter(
                        (c) => c.kind === 'certificate' && c.skill_id === entry.skill_id
                      );
                      return (
                        <div key={entry.skill_id} className="registered-skill-item-wrap">
                          <div className="registered-skill-item">
                            <div className="registered-skill-info">
                              <strong>{entry.skill_name}</strong>
                              <div className="registered-skill-badges">
                                {entry.work_modes.map((mode) => (
                                  <span key={mode} className="registered-mode-pill">
                                    {SKILL_WORK_MODE_LABELS[mode] || mode}
                                  </span>
                                ))}
                                {entry.location && (
                                  <span className="registered-mode-pill is-loc">
                                    <MapPin size={11} /> موقعیت ثبت‌شده
                                  </span>
                                )}
                                {skillCerts.length > 0 && (
                                  <span className="registered-mode-pill">
                                    <Award size={11} /> {skillCerts.length.toLocaleString('fa-IR')} مدرک
                                  </span>
                                )}
                              </div>
                            </div>
                            <div className="registered-skill-actions">
                              <button
                                type="button"
                                className="btn-ghost btn-sm"
                                onClick={() =>
                                  openAddCredentialModal({
                                    id: entry.skill_id,
                                    name: entry.skill_name,
                                  })
                                }
                                title={`افزودن مدرک برای ${entry.skill_name}`}
                              >
                                <Plus size={13} />
                                <span>افزودن مدرک</span>
                              </button>
                              <button
                                type="button"
                                className="credential-delete-btn"
                                onClick={() => void onDeleteWorkerSkill(entry.skill_id)}
                                disabled={deletingSkillId === entry.skill_id}
                                aria-label={`حذف ${entry.skill_name}`}
                                title="حذف مهارت"
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          </div>
                          {skillCerts.length > 0 && (
                            <div className="registered-skill-creds">
                              {skillCerts.map((cred) => (
                                <div key={cred.id} className="registered-skill-cred-chip">
                                  <span>
                                    {cred.credential_type_label || cred.title}
                                    {cred.tracking_code ? ` (${cred.tracking_code})` : ''}
                                    {cred.verification_status === 'pending'
                                      ? ' • در انتظار تایید'
                                      : cred.verification_status === 'rejected'
                                        ? ' • رد شده'
                                        : ''}
                                  </span>
                                  <button
                                    type="button"
                                    className="credential-delete-btn"
                                    onClick={() => void onDeleteCredential(cred.id)}
                                    disabled={deletingCredId === cred.id}
                                    aria-label={`حذف ${cred.title}`}
                                  >
                                    <X size={12} />
                                  </button>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })
                    : profile?.worker_profile?.skills.map((sk) => (
                      <div key={sk.id} className="registered-skill-item">
                        <div className="registered-skill-info">
                          <strong>{sk.name}</strong>
                        </div>
                        <button
                          type="button"
                          className="credential-delete-btn"
                          onClick={() => void onDeleteWorkerSkill(sk.id)}
                          disabled={deletingSkillId === sk.id}
                          aria-label={`حذف ${sk.name}`}
                          title="حذف مهارت"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    ))}
                </div>
              </section>
            ) : null}

            {/* Search box right above skill selector */}
            {availableSkillGroups.length > 0 && (
              <div className="explore-search-bar">
                <Search size={17} className="explore-search-icon" />
                <input
                  type="search"
                  value={skillSearch}
                  onChange={(e) => setSkillSearch(e.target.value)}
                  placeholder="جستجوی مهارت یا دسته‌بندی..."
                  className="explore-search-input"
                  aria-label="جستجوی مهارت"
                />
                {skillSearch && (
                  <button
                    type="button"
                    className="explore-search-clear"
                    onClick={() => setSkillSearch('')}
                    aria-label="پاک کردن جستجو"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
            )}

            {/* Add / Configure One Skill at a Time (Radio selection -> resets blank after save) */}
            <section className="settings-editor-card">
              <form className="form-stack" onSubmit={(e) => void onSaveSkillsAndScope(e)} noValidate>
                <div className="section-box">
                  <h2 className="section-title">
                    <Sparkles size={15} /> انتخاب و ثبت مهارت *
                  </h2>
                  {availableSkillGroups.length === 0 ? (
                    <p className="field-hint" style={{ margin: 0 }}>
                      تمام مهارت‌های موجود در پروفایل شما ثبت شده‌اند. با حذف هر مهارت از لیست بالا، دوباره برای انتخاب در این بخش نمایش داده می‌شود.
                    </p>
                  ) : filteredSkillGroups.length === 0 ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', alignItems: 'flex-start' }}>
                      <p className="field-hint" style={{ margin: 0 }}>
                        مهارتی با عبارت «{skillSearch.trim()}» پیدا نشد.
                      </p>
                      <button
                        type="button"
                        className="btn-secondary btn-sm"
                        onClick={() => setSkillSearch('')}
                      >
                        پاک کردن جستجو
                      </button>
                    </div>
                  ) : (
                    filteredSkillGroups.map((category) => (
                      <div key={category.id} className="skill-group">
                        <div className="skill-group-title">{category.name}</div>
                        <div className="chip-list">
                          {category.items.map((skill) => {
                            const selected = selectedSkill?.id === skill.id;
                            return (
                              <label
                                key={skill.id}
                                className={`chip-option ${selected ? 'is-checked' : ''}`}
                              >
                                <input
                                  type="radio"
                                  name="worker_skill_radio"
                                  checked={selected}
                                  onChange={() => selectSkill(skill)}
                                />
                                <span>{skill.name}</span>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    ))
                  )}
                </div>

                {selectedSkill && (
                  <div className="section-box">
                    <h2 className="section-title">
                      <MapPin size={15} /> شیوه همکاری برای «{selectedSkill.name}» *
                    </h2>
                    <div className="checkbox-row">
                      <label className="check-item">
                        <input
                          type="checkbox"
                          checked={selectedWorkModes.includes('employer_location')}
                          onChange={() => toggleWorkMode('employer_location')}
                        />
                        <span>در موقعیت کارفرما</span>
                      </label>

                      {Boolean(selectedSkill.supports_worker_location) && (
                        <label className="check-item">
                          <input
                            type="checkbox"
                            checked={selectedWorkModes.includes('worker_location')}
                            onChange={() => toggleWorkMode('worker_location')}
                          />
                          <span>در موقعیت خودم</span>
                        </label>
                      )}

                      {Boolean(selectedSkill.supports_remote) && (
                        <label className="check-item">
                          <input
                            type="checkbox"
                            checked={selectedWorkModes.includes('remote')}
                            onChange={() => toggleWorkMode('remote')}
                          />
                          <span>دورکاری</span>
                        </label>
                      )}
                    </div>
                  </div>
                )}

                {selectedSkill && (
                  <div className="section-box">
                    <div className="showcase-card-header" style={{ marginBottom: '0.65rem' }}>
                      <div className="showcase-card-title-wrap">
                        <span className="showcase-card-icon showcase-card-icon--indigo">
                          <Award size={16} />
                        </span>
                        <div>
                          <h2 className="showcase-card-title">
                            مدارک مربوط به «{selectedSkill.name}»
                          </h2>
                          <p className="showcase-card-subtitle">
                            مدارک و گواهینامه‌های معتبر مهارتی برای بررسی کارفرما
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        className="profile-add-item-btn"
                        onClick={() =>
                          openAddCredentialModal({
                            id: selectedSkill.id,
                            name: selectedSkill.name,
                          })
                        }
                      >
                        <Plus size={15} />
                        <span>افزودن مدارک مهارتی</span>
                      </button>
                    </div>

                    {(() => {
                      const skillCerts = credentials.filter(
                        (c) => c.kind === 'certificate' && c.skill_id === selectedSkill.id
                      );
                      if (skillCerts.length === 0) {
                        return (
                          <div className="showcase-credentials-empty">
                            <FileCheck2 size={24} />
                            <p>هنوز مدرکی برای «{selectedSkill.name}» ثبت نکرده‌اید.</p>
                          </div>
                        );
                      }
                      return (
                        <div className="credentials-grid">
                          {skillCerts.map((cred) => {
                            const statusCls =
                              cred.verification_status === 'pending'
                                ? 'is-pending'
                                : cred.verification_status === 'rejected'
                                  ? 'is-rejected'
                                  : 'is-verified';
                            const statusText =
                              cred.verification_status === 'pending'
                                ? 'در انتظار تایید'
                                : cred.verification_status === 'rejected'
                                  ? 'رد شده'
                                  : 'تایید شده';
                            return (
                              <article key={cred.id} className="credential-card is-cert">
                                <div className="credential-card-top">
                                  <span className="credential-kind-pill is-cert">
                                    <Award size={13} />
                                    <span>{cred.credential_type_label || 'مدرک مهارتی'}</span>
                                  </span>
                                  <div className="credential-card-actions">
                                    <span className={`cred-status-pill ${statusCls}`}>
                                      {statusText}
                                    </span>
                                    <button
                                      type="button"
                                      className="credential-delete-btn"
                                      onClick={() => void onDeleteCredential(cred.id)}
                                      disabled={deletingCredId === cred.id}
                                      aria-label={`حذف ${cred.title}`}
                                      title="حذف"
                                    >
                                      <Trash2 size={14} />
                                    </button>
                                  </div>
                                </div>

                                <h3 className="credential-title">
                                  {cred.credential_type_label || cred.title}
                                </h3>
                                {cred.tracking_code && (
                                  <div className="credential-org">
                                    <FileCheck2 size={13} />
                                    <span>کد پیگیری: {cred.tracking_code}</span>
                                  </div>
                                )}
                                {cred.endorser_name && (
                                  <div className="credential-org">
                                    <UserCheck size={13} />
                                    <span>تاییدکننده: {cred.endorser_name}</span>
                                  </div>
                                )}
                                {cred.document_image && (
                                  <button
                                    type="button"
                                    className="credential-doc-thumb-btn"
                                    onClick={() =>
                                      setPreviewDoc({
                                        title: cred.title,
                                        image: cred.document_image!,
                                      })
                                    }
                                  >
                                    <img src={cred.document_image} alt={cred.title} loading="lazy" />
                                    <span>مشاهده تصویر مدرک</span>
                                  </button>
                                )}
                              </article>
                            );
                          })}
                        </div>
                      );
                    })()}
                  </div>
                )}

                {selectedSkill && selectedWorkModes.includes('worker_location') && (
                  <LocationPickerCard
                    title="محدوده مکانی و موقعیت روی نقشه (اختیاری)"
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
                )}

                <button
                  type="submit"
                  className="btn-primary btn-full"
                  disabled={savingWorker || !selectedSkill}
                >
                  {savingWorker ? 'در حال ذخیره...' : 'ثبت و افزودن مهارت'}
                </button>
              </form>
            </section>
          </div>
        ) : (
          <section className="settings-editor-card">
            {saveError && <div className="alert-error">{saveError}</div>}
            {saveSuccess && <div className="alert-success">{saveSuccess}</div>}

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
          </section>
        )}
      </div>

      {/* Add Credential Modal inside "تنظیمات مهارت‌ها" */}
      {addCredOpen && (
        <div
          className="sheet-backdrop"
          onClick={() => setAddCredOpen(false)}
          role="presentation"
        >
          <div
            className="sheet-modal sheet-modal--compact"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="افزودن مدارک مهارتی"
          >
            <div className="sheet-modal-header">
              <div>
                <h2 className="sheet-modal-title">ثبت مدارک مهارتی (اختیاری)</h2>
                <p className="sheet-modal-subtitle">
                  {credSkillTarget
                    ? `مهارت «${credSkillTarget.name}» — افراد دارای مدرک در سیستم کاریابی اولویت بالاتری دارند.`
                    : 'افراد دارای مدرک تاییدشده در سیستم کاریابی اولویت بالاتری دارند.'}
                </p>
              </div>
              <button
                type="button"
                className="sheet-close-btn"
                onClick={() => setAddCredOpen(false)}
                aria-label="بستن"
              >
                <X size={20} />
              </button>
            </div>

            <div className="form-stack">
              {credError && <div className="alert-error">{credError}</div>}
              {credSuccess && <div className="alert-success">{credSuccess}</div>}

              <div className="cred-methods-grid">
                {/* 1. مدرک دانشگاهی (دیپلم به بالا) */}
                <div className="cred-method-card">
                  <div className="cred-method-head">
                    <span className="cred-method-icon">
                      <GraduationCap size={17} />
                    </span>
                    <div>
                      <strong>۱. مدرک دانشگاهی (دیپلم به بالا)</strong>
                      <small>کد پیگیری استعلام مدرک تحصیلی را وارد کنید</small>
                    </div>
                  </div>
                  <div className="cred-method-row">
                    <input
                      type="text"
                      dir="ltr"
                      className="input"
                      placeholder="کد پیگیری مدرک..."
                      value={trackingCodes.university_degree}
                      onChange={(e) =>
                        setTrackingCodes((prev) => ({ ...prev, university_degree: e.target.value }))
                      }
                    />
                    <button
                      type="button"
                      className="btn-primary btn-sm"
                      disabled={submittingMethod === 'university_degree'}
                      onClick={() => void handleSubmitCredentialMethod('university_degree')}
                    >
                      {submittingMethod === 'university_degree' ? 'در حال ثبت...' : 'ثبت'}
                    </button>
                  </div>
                </div>

                {/* 2. پروانه کسب */}
                <div className="cred-method-card">
                  <div className="cred-method-head">
                    <span className="cred-method-icon">
                      <Building2 size={17} />
                    </span>
                    <div>
                      <strong>۲. پروانه کسب</strong>
                      <small>کد پیگیری پروانه کسب را وارد کنید</small>
                    </div>
                  </div>
                  <div className="cred-method-row">
                    <input
                      type="text"
                      dir="ltr"
                      className="input"
                      placeholder="کد پیگیری پروانه کسب..."
                      value={trackingCodes.business_license}
                      onChange={(e) =>
                        setTrackingCodes((prev) => ({ ...prev, business_license: e.target.value }))
                      }
                    />
                    <button
                      type="button"
                      className="btn-primary btn-sm"
                      disabled={submittingMethod === 'business_license'}
                      onClick={() => void handleSubmitCredentialMethod('business_license')}
                    >
                      {submittingMethod === 'business_license' ? 'در حال ثبت...' : 'ثبت'}
                    </button>
                  </div>
                </div>

                {/* 3. گواهی فنی حرفه‌ای */}
                <div className="cred-method-card">
                  <div className="cred-method-head">
                    <span className="cred-method-icon">
                      <BadgeCheck size={17} />
                    </span>
                    <div>
                      <strong>۳. گواهی فنی حرفه‌ای</strong>
                      <small>کد پیگیری گواهینامه فنی و حرفه‌ای را وارد کنید</small>
                    </div>
                  </div>
                  <div className="cred-method-row">
                    <input
                      type="text"
                      dir="ltr"
                      className="input"
                      placeholder="کد پیگیری فنی حرفه‌ای..."
                      value={trackingCodes.technical_cert}
                      onChange={(e) =>
                        setTrackingCodes((prev) => ({ ...prev, technical_cert: e.target.value }))
                      }
                    />
                    <button
                      type="button"
                      className="btn-primary btn-sm"
                      disabled={submittingMethod === 'technical_cert'}
                      onClick={() => void handleSubmitCredentialMethod('technical_cert')}
                    >
                      {submittingMethod === 'technical_cert' ? 'در حال ثبت...' : 'ثبت'}
                    </button>
                  </div>
                </div>

                {/* 4. تایید توسط دیگران */}
                <div className="cred-method-card">
                  <div className="cred-method-head">
                    <span className="cred-method-icon is-peer">
                      <UserCheck size={17} />
                    </span>
                    <div>
                      <strong>۴. تایید توسط دیگران</strong>
                      <small>
                        نام کاربری متخصصی را وارد کنید که همین مهارت را به‌همراه مدرک تاییدشده ثبت کرده است
                      </small>
                    </div>
                  </div>
                  <div className="cred-method-row">
                    <input
                      type="text"
                      dir="ltr"
                      className="input"
                      placeholder="نام کاربری نیروی کار تاییدکننده..."
                      value={endorserUsername}
                      onChange={(e) => setEndorserUsername(e.target.value)}
                    />
                    <button
                      type="button"
                      className="btn-primary btn-sm"
                      disabled={submittingMethod === 'peer_endorsement'}
                      onClick={() => void handleSubmitCredentialMethod('peer_endorsement')}
                    >
                      {submittingMethod === 'peer_endorsement' ? 'ارسال...' : 'ارسال درخواست'}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {previewDoc && (
        <div
          className="lightbox-backdrop"
          onClick={() => setPreviewDoc(null)}
          role="presentation"
        >
          <div className="lightbox-card" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
            <button
              type="button"
              className="lightbox-close-btn"
              onClick={() => setPreviewDoc(null)}
              aria-label="بستن"
            >
              <X size={20} />
            </button>
            <img src={previewDoc.image} alt={previewDoc.title} className="lightbox-img" />
            <div className="lightbox-caption">
              <strong>{previewDoc.title}</strong>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
