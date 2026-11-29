import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BadgeCheck,
  Briefcase,
  Camera,
  ChevronRight,
  Download,
  Eye,
  Image as ImageIcon,
  LogOut,
  MapPin,
  MoreVertical,
  Pencil,
  Plus,
  ShoppingBag,
  Star,
  Trash2,
  User as UserIcon,
  X,
} from 'lucide-react';
import { useForm } from 'react-hook-form';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { extractApiErrorMessage } from '../api/client';
import { profileApi } from '../api/profileApi';
import {
  GeoLocation,
  PortfolioItem,
  ProfilePayload,
  SkillCategoryTree,
  WorkMode,
} from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { usePwaInstall } from '../auth/usePwaInstall';
import { AppShell } from '../components/AppShell';
import { LocationPickerCard } from '../components/IranMapPicker';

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

function formatToman(amount: number): string {
  return `${amount.toLocaleString('fa-IR')} تومان`;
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

  // Main showcase state
  const [activeShowcaseTab, setActiveShowcaseTab] = useState<'portfolio' | 'product'>('portfolio');
  const [menuOpen, setMenuOpen] = useState(false);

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

  const menuRef = useRef<HTMLDivElement | null>(null);
  const quickCoverInputRef = useRef<HTMLInputElement | null>(null);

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

  useEffect(() => {
    if (!menuOpen) return undefined;
    function handleOutsideClick(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [menuOpen]);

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

  const portfolioItems = useMemo(
    () => (profile?.portfolio_items || []).filter((item) => item.kind === 'portfolio'),
    [profile]
  );

  const productItems = useMemo(
    () => (profile?.portfolio_items || []).filter((item) => item.kind === 'product'),
    [profile]
  );

  const visibleItems: PortfolioItem[] =
    activeShowcaseTab === 'portfolio' ? portfolioItems : productItems;

  const openEditModal = (tab: 'basic' | 'worker' = 'basic') => {
    setSaveError(null);
    setSaveSuccess(null);
    setEditTab(tab);
    setEditOpen(true);
    setMenuOpen(false);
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
    setMenuOpen(false);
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

    const normalizedNc = normalizeDigits(values.national_code || '');
    if (!isValidNationalCode(normalizedNc)) {
      setSaveError('کد ملی باید ۱۰ رقم معتبر باشد.');
      return;
    }

    try {
      const updated = await profileApi.updateProfile({
        full_name: values.full_name.trim(),
        national_code: normalizedNc,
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
      setSaveSuccess('مهارت‌ها و موقعیت نیروی کار با موفقیت ذخیره شد.');
    } catch (err) {
      setSaveError(extractApiErrorMessage(err, 'خطا در ذخیره اطلاعات نیروی کار.'));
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
      setActiveShowcaseTab(newItemKind);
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

  const workModeSummary = useMemo(() => {
    const modes = profile?.worker_profile?.work_modes || [];
    if (modes.includes('onsite') && modes.includes('remote')) return 'حضوری و آنلاین';
    if (modes.includes('onsite')) return 'حضوری در محل';
    if (modes.includes('remote')) return 'آنلاین / دورکاری';
    return '';
  }, [profile]);

  const locationSummary = [profile?.city?.trim(), workModeSummary].filter(Boolean).join('، ');

  const skillsBadgeText = useMemo(() => {
    const skills = profile?.worker_profile?.skills || [];
    if (skills.length === 0) {
      return profile?.is_completed ? 'هویت تاییدشده' : 'پروفایل در انتظار تکمیل';
    }
    if (skills.length === 1) return skills[0].name;
    return `${skills[0].name} (+${skills.length - 1})`;
  }, [profile]);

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
      <div className="profile-showcase">
        {/* Top Cover Banner */}
        <div className="profile-cover-wrap">
          {profile?.cover_image ? (
            <img src={profile.cover_image} alt="تصویر کاور پروفایل" className="profile-cover-img" />
          ) : (
            <div className="profile-cover-fallback" />
          )}

          <div className="profile-cover-scrim" />

          <div className="profile-cover-nav">
            <button
              type="button"
              className="profile-glass-icon-btn"
              onClick={() => navigate(-1)}
              aria-label="بازگشت"
              title="بازگشت"
            >
              <ChevronRight size={20} />
            </button>

            <div className="profile-menu-anchor" ref={menuRef}>
              <button
                type="button"
                className="profile-glass-icon-btn"
                onClick={() => setMenuOpen((prev) => !prev)}
                aria-label="منوی پروفایل"
                title="گزینه‌های پروفایل"
              >
                <MoreVertical size={20} />
              </button>

              {menuOpen && (
                <div className="profile-dropdown-menu" role="menu">
                  <button
                    type="button"
                    className="profile-dropdown-item"
                    onClick={() => openEditModal('basic')}
                  >
                    <Pencil size={15} />
                    <span>ویرایش پروفایل و کاور</span>
                  </button>
                  <button
                    type="button"
                    className="profile-dropdown-item"
                    onClick={() => openEditModal('worker')}
                  >
                    <Briefcase size={15} />
                    <span>مهارت‌ها و موقعیت نیروی کار</span>
                  </button>
                  <button
                    type="button"
                    className="profile-dropdown-item"
                    onClick={() => openAddItemModal(activeShowcaseTab)}
                  >
                    <Plus size={15} />
                    <span>
                      {activeShowcaseTab === 'portfolio' ? 'افزودن نمونه کار' : 'افزودن محصول'}
                    </span>
                  </button>
                  {canInstall && !isInstalled && (
                    <button
                      type="button"
                      className="profile-dropdown-item"
                      onClick={() => {
                        setMenuOpen(false);
                        void triggerInstall();
                      }}
                    >
                      <Download size={15} />
                      <span>نصب اپلیکیشن</span>
                    </button>
                  )}
                  <button
                    type="button"
                    className="profile-dropdown-item is-danger"
                    onClick={() => void handleLogout()}
                  >
                    <LogOut size={15} />
                    <span>خروج از حساب</span>
                  </button>
                </div>
              )}
            </div>
          </div>

          <button
            type="button"
            className="profile-cover-change-chip"
            onClick={() => quickCoverInputRef.current?.click()}
            title="تغییر تصویر کاور"
          >
            <Camera size={14} />
            <span>تغییر کاور</span>
          </button>
          <input
            ref={quickCoverInputRef}
            type="file"
            accept="image/*"
            className="sr-only"
            onChange={(e) => void handleQuickCoverUpload(e)}
          />
        </div>

        {/* Profile Identity Header */}
        <div className="profile-header-card">
          <div className="profile-top-row">
            <div className="profile-avatar-shell">
              <div className="profile-avatar-circle">
                {profile?.avatar ? (
                  <img src={profile.avatar} alt={displayName} />
                ) : (
                  <UserIcon size={40} className="profile-avatar-placeholder" />
                )}
              </div>
              {(profile?.is_phone_verified ?? user?.is_phone_verified) && (
                <span className="profile-avatar-verified" title="شماره موبایل تاییدشده">
                  <BadgeCheck size={16} />
                </span>
              )}
            </div>

            <div className="profile-header-cta-group">
              <button
                type="button"
                className="profile-edit-pill-btn"
                onClick={() => openEditModal('basic')}
              >
                <Pencil size={14} />
                <span>ویرایش پروفایل</span>
              </button>
            </div>
          </div>

          <div className="profile-identity-block">
            <div className="profile-name-row">
              <h1 className="profile-display-name">{displayName}</h1>
              {(profile?.is_completed || user?.is_phone_verified) && (
                <span className="profile-verified-shield" title="حساب تاییدشده">
                  <BadgeCheck size={19} />
                </span>
              )}
            </div>
            <p className="profile-headline-text">{displayHeadline}</p>
          </div>

          {profile?.bio?.trim() ? (
            <p className="profile-bio-centered">{profile.bio.trim()}</p>
          ) : (
            <button
              type="button"
              className="profile-bio-placeholder-btn"
              onClick={() => openEditModal('basic')}
            >
              توضیحات یا معرفی کوتاهی برای پروفایل خود بنویسید...
            </button>
          )}

          <div className="profile-meta-pills">
            <button
              type="button"
              className="profile-meta-pill"
              onClick={() => openEditModal('worker')}
            >
              <Star size={14} className="profile-star-icon" />
              <span>{skillsBadgeText}</span>
            </button>

            <button
              type="button"
              className="profile-meta-pill"
              onClick={() => openEditModal(profile?.city ? 'basic' : 'worker')}
            >
              <MapPin size={14} className="profile-pin-icon" />
              <span>{locationSummary || 'ثبت شهر و موقعیت'}</span>
            </button>
          </div>

          {!profile?.worker_completed && (
            <div className="profile-worker-nudge">
              <span>برای دریافت پیشنهادهای کاری متناسب، مهارت‌ها و محدوده کاری خود را کامل کنید.</span>
              <button
                type="button"
                className="profile-worker-nudge-btn"
                onClick={() => openEditModal('worker')}
              >
                تکمیل اطلاعات نیروی کار
              </button>
            </div>
          )}

          {loadError && <div className="alert-error">{loadError}</div>}
        </div>

        {/* Underline Tabs */}
        <div className="profile-tabs-bar" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={activeShowcaseTab === 'portfolio'}
            className={`profile-tab-btn ${activeShowcaseTab === 'portfolio' ? 'is-active' : ''}`}
            onClick={() => setActiveShowcaseTab('portfolio')}
          >
            <ImageIcon size={17} />
            <span>نمونه کارها ({portfolioItems.length})</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeShowcaseTab === 'product'}
            className={`profile-tab-btn ${activeShowcaseTab === 'product' ? 'is-active' : ''}`}
            onClick={() => setActiveShowcaseTab('product')}
          >
            <ShoppingBag size={17} />
            <span>محصولات فروشگاهی ({productItems.length})</span>
          </button>
        </div>

        {/* Portfolio / Storefront Grid */}
        <div className="profile-grid-section">
          <div className="profile-grid-toolbar">
            <span className="profile-grid-count">
              {activeShowcaseTab === 'portfolio'
                ? `${portfolioItems.length} نمونه کار ثبت‌شده`
                : `${productItems.length} محصول ثبت‌شده`}
            </span>
            <button
              type="button"
              className="profile-add-item-btn"
              onClick={() => openAddItemModal(activeShowcaseTab)}
            >
              <Plus size={15} />
              <span>
                {activeShowcaseTab === 'portfolio' ? 'افزودن نمونه کار' : 'افزودن محصول'}
              </span>
            </button>
          </div>

          {visibleItems.length === 0 ? (
            <div className="profile-empty-showcase">
              <div className="profile-empty-icon">
                {activeShowcaseTab === 'portfolio' ? (
                  <ImageIcon size={28} />
                ) : (
                  <ShoppingBag size={28} />
                )}
              </div>
              <p>
                {activeShowcaseTab === 'portfolio'
                  ? 'هنوز نمونه کاری ثبت نکرده‌اید.'
                  : 'هنوز محصولی برای فروش ثبت نکرده‌اید.'}
              </p>
              <button
                type="button"
                className="btn-primary btn-sm"
                onClick={() => openAddItemModal(activeShowcaseTab)}
              >
                <Plus size={15} />
                <span>
                  {activeShowcaseTab === 'portfolio'
                    ? 'افزودن اولین نمونه کار'
                    : 'افزودن اولین محصول'}
                </span>
              </button>
            </div>
          ) : (
            <div className="portfolio-grid">
              {visibleItems.map((item) => (
                <article key={item.id} className="portfolio-card">
                  <div className="portfolio-card-media">
                    <img src={item.image} alt={item.title} loading="lazy" />

                    <span className="portfolio-view-badge">
                      <Eye size={13} />
                      <span>{item.views_count}</span>
                    </span>

                    <button
                      type="button"
                      className="portfolio-delete-btn"
                      onClick={() => void onDeletePortfolioItem(item.id)}
                      disabled={deletingItemId === item.id}
                      aria-label={`حذف ${item.title}`}
                      title="حذف"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>

                  <div className="portfolio-card-body">
                    <h3 className="portfolio-card-title">{item.title}</h3>
                    {item.kind === 'product' && item.price !== null && (
                      <div className="portfolio-card-price">{formatToman(item.price)}</div>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      </div>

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
                <p className="sheet-modal-subtitle">مشخصات فردی، کاور و مهارت‌های نیروی کار</p>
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
                      کد ملی *
                    </label>
                    <input
                      id="prof-national-code"
                      dir="ltr"
                      maxLength={10}
                      className="input"
                      placeholder="10 رقم"
                      {...register('national_code', { required: 'کد ملی الزامی است.' })}
                    />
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
    </AppShell>
  );
}
