import React, { useMemo, useState } from 'react';
import {
  Award,
  BadgeCheck,
  Briefcase,
  Building2,
  Calendar,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Download,
  Eye,
  FileCheck2,
  Globe,
  Hammer,
  Home,
  Image as ImageIcon,
  Laptop,
  LogOut,
  MapPin,
  MoreVertical,
  Pencil,
  Plus,
  ShoppingBag,
  Sparkles,
  Trash2,
  User as UserIcon,
  UserCheck,
  UserPlus,
  Wrench,
  X,
} from 'lucide-react';
import {
  PortfolioItem,
  ProfileStats,
  SkillCategoryChild,
  SkillCategoryTree,
  WorkMode,
  WorkerCredential,
  WorkerCredentialKind,
} from '../api/types';

export interface WorkerShowcaseProps {
  mode: 'self' | 'public';
  displayName: string;
  headline: string;
  avatar: string | null;
  coverImage: string | null;
  bio: string;
  city: string;
  isPhoneVerified: boolean;
  isCompleted: boolean;
  workerCompleted: boolean;
  memberSince?: string | null;
  skills: SkillCategoryChild[];
  skillsTree?: SkillCategoryTree[];
  workModes: WorkMode[];
  hasLocation: boolean;
  portfolioItems: PortfolioItem[];
  credentials: WorkerCredential[];
  stats?: ProfileStats;
  followersCount?: number;
  isFollowing?: boolean;
  followBusy?: boolean;
  onToggleFollow?: () => void;
  loadError?: string | null;
  publicContextBanner?: React.ReactNode;
  onBack: () => void;
  // Self-mode actions
  onQuickCoverUpload?: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onOpenEdit?: (tab: 'basic' | 'worker') => void;
  onOpenAddItem?: (kind: 'portfolio' | 'product') => void;
  onDeletePortfolioItem?: (id: number) => void;
  deletingItemId?: number | null;
  onOpenAddCredential?: (kind: WorkerCredentialKind) => void;
  onDeleteCredential?: (id: number) => void;
  deletingCredentialId?: number | null;
  onPreviewPublic?: () => void;
  canInstall?: boolean;
  isInstalled?: boolean;
  onTriggerInstall?: () => void;
  onLogout?: () => void;
}

interface SkillGroup {
  categoryName: string;
  items: SkillCategoryChild[];
}

function formatToman(amount: number): string {
  return `${amount.toLocaleString('fa-IR')} تومان`;
}

function formatMemberSince(isoDate?: string | null): string {
  if (!isoDate) return '';
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('fa-IR', { year: 'numeric', month: 'long' });
}

function renderCategoryIcon(categoryName: string) {
  if (categoryName.includes('فنی') || categoryName.includes('تاسیسات')) {
    return <Wrench size={15} />;
  }
  if (categoryName.includes('ساختمان') || categoryName.includes('دکوراسیون')) {
    return <Hammer size={15} />;
  }
  if (categoryName.includes('منزل') || categoryName.includes('حمل')) {
    return <Home size={15} />;
  }
  if (categoryName.includes('دیجیتال') || categoryName.includes('نرم')) {
    return <Laptop size={15} />;
  }
  return <Sparkles size={15} />;
}

function categoryToneClass(categoryName: string): string {
  if (categoryName.includes('فنی') || categoryName.includes('تاسیسات')) return 'is-amber';
  if (categoryName.includes('ساختمان') || categoryName.includes('دکوراسیون')) return 'is-blue';
  if (categoryName.includes('منزل') || categoryName.includes('حمل')) return 'is-emerald';
  if (categoryName.includes('دیجیتال') || categoryName.includes('نرم')) return 'is-indigo';
  return 'is-slate';
}

export function WorkerShowcase({
  mode,
  displayName,
  headline,
  avatar,
  coverImage,
  bio,
  city,
  isPhoneVerified,
  isCompleted,
  workerCompleted,
  memberSince,
  skills,
  skillsTree = [],
  workModes,
  hasLocation,
  portfolioItems,
  credentials,
  stats,
  followersCount,
  isFollowing,
  followBusy,
  onToggleFollow,
  loadError,
  publicContextBanner,
  onBack,
  onQuickCoverUpload,
  onOpenEdit,
  onOpenAddItem,
  onDeletePortfolioItem,
  deletingItemId,
  onOpenAddCredential,
  onDeleteCredential,
  deletingCredentialId,
  onPreviewPublic,
  canInstall,
  isInstalled,
  onTriggerInstall,
  onLogout,
}: WorkerShowcaseProps) {
  const isSelf = mode === 'self';
  const [menuOpen, setMenuOpen] = useState(false);
  const [activeShowcaseTab, setActiveShowcaseTab] = useState<'portfolio' | 'product'>('portfolio');
  const [skillsExpanded, setSkillsExpanded] = useState(false);
  const [lightboxItem, setLightboxItem] = useState<{
    title: string;
    image: string;
    subtitle?: string;
  } | null>(null);

  const quickCoverInputRef = React.useRef<HTMLInputElement | null>(null);
  const menuRef = React.useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    if (!menuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [menuOpen]);

  const skillGroups = useMemo<SkillGroup[]>(() => {
    const parentNameById = new Map<number, string>();
    for (const root of skillsTree) {
      parentNameById.set(root.id, root.name);
      for (const child of root.children) {
        if (child.parent !== null) {
          parentNameById.set(child.parent, root.name);
        }
      }
    }

    const grouped = new Map<string, SkillCategoryChild[]>();
    for (const skill of skills) {
      const catName =
        skill.parent_name ||
        (skill.parent !== null ? parentNameById.get(skill.parent) : undefined) ||
        'سایر مهارت‌ها';
      const bucket = grouped.get(catName) || [];
      bucket.push(skill);
      grouped.set(catName, bucket);
    }

    return Array.from(grouped.entries()).map(([categoryName, items]) => ({
      categoryName,
      items,
    }));
  }, [skills, skillsTree]);

  const visibleSkillGroups = useMemo(() => {
    if (skillsExpanded || skillGroups.length <= 3) return skillGroups;
    return skillGroups.slice(0, 3);
  }, [skillGroups, skillsExpanded]);

  const portfolioList = useMemo(
    () => portfolioItems.filter((item) => item.kind === 'portfolio'),
    [portfolioItems]
  );
  const productList = useMemo(
    () => portfolioItems.filter((item) => item.kind === 'product'),
    [portfolioItems]
  );
  const visibleGalleryItems = activeShowcaseTab === 'portfolio' ? portfolioList : productList;

  const experienceList = useMemo(
    () => credentials.filter((c) => c.kind === 'experience'),
    [credentials]
  );
  const certificateList = useMemo(
    () => credentials.filter((c) => c.kind === 'certificate'),
    [credentials]
  );

  const hasOnsite = workModes.includes('onsite');
  const hasRemote = workModes.includes('remote');
  const memberSinceText = formatMemberSince(memberSince);

  const totalViews =
    stats?.total_views ?? portfolioItems.reduce((acc, item) => acc + item.views_count, 0);
  const completedJobsCount = stats?.completed_jobs_count ?? 0;

  return (
    <div className="profile-showcase">
      {/* Top Cover Banner */}
      <div className="profile-cover-wrap">
        {coverImage ? (
          <img src={coverImage} alt="تصویر کاور پروفایل" className="profile-cover-img" />
        ) : (
          <div className="profile-cover-fallback" />
        )}
        <div className="profile-cover-scrim" />

        <div className="profile-cover-nav">
          <button
            type="button"
            className="profile-glass-icon-btn"
            onClick={onBack}
            aria-label="بازگشت"
            title="بازگشت"
          >
            <ChevronRight size={20} />
          </button>

          {isSelf ? (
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
                  {onOpenEdit && (
                    <>
                      <button
                        type="button"
                        className="profile-dropdown-item"
                        onClick={() => {
                          setMenuOpen(false);
                          onOpenEdit('basic');
                        }}
                      >
                        <Pencil size={15} />
                        <span>ویرایش پروفایل و کاور</span>
                      </button>
                      <button
                        type="button"
                        className="profile-dropdown-item"
                        onClick={() => {
                          setMenuOpen(false);
                          onOpenEdit('worker');
                        }}
                      >
                        <Briefcase size={15} />
                        <span>مهارت‌ها و موقعیت نیروی کار</span>
                      </button>
                    </>
                  )}
                  {onOpenAddCredential && (
                    <button
                      type="button"
                      className="profile-dropdown-item"
                      onClick={() => {
                        setMenuOpen(false);
                        onOpenAddCredential('experience');
                      }}
                    >
                      <Award size={15} />
                      <span>افزودن سابقه کار یا مدرک</span>
                    </button>
                  )}
                  {onOpenAddItem && (
                    <button
                      type="button"
                      className="profile-dropdown-item"
                      onClick={() => {
                        setMenuOpen(false);
                        onOpenAddItem(activeShowcaseTab);
                      }}
                    >
                      <Plus size={15} />
                      <span>
                        {activeShowcaseTab === 'portfolio' ? 'افزودن نمونه کار' : 'افزودن محصول'}
                      </span>
                    </button>
                  )}
                  {onPreviewPublic && (
                    <button
                      type="button"
                      className="profile-dropdown-item"
                      onClick={() => {
                        setMenuOpen(false);
                        onPreviewPublic();
                      }}
                    >
                      <Eye size={15} />
                      <span>پیش‌نمایش از دید کارفرما</span>
                    </button>
                  )}
                  {canInstall && !isInstalled && onTriggerInstall && (
                    <button
                      type="button"
                      className="profile-dropdown-item"
                      onClick={() => {
                        setMenuOpen(false);
                        onTriggerInstall();
                      }}
                    >
                      <Download size={15} />
                      <span>نصب اپلیکیشن</span>
                    </button>
                  )}
                  {onLogout && (
                    <button
                      type="button"
                      className="profile-dropdown-item is-danger"
                      onClick={() => {
                        setMenuOpen(false);
                        onLogout();
                      }}
                    >
                      <LogOut size={15} />
                      <span>خروج از حساب</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          ) : (
            <span className="showcase-public-badge">
              <Sparkles size={14} />
              <span>ویترین نیروی کار</span>
            </span>
          )}
        </div>

        {isSelf && onQuickCoverUpload && (
          <>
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
              onChange={onQuickCoverUpload}
            />
          </>
        )}
      </div>

      {/* Hero Identity & Trust Bar */}
      <div className="profile-header-card">
        <div className="profile-top-row">
          <div className="profile-avatar-shell">
            <div className="profile-avatar-circle">
              {avatar ? (
                <img src={avatar} alt={displayName} />
              ) : (
                <UserIcon size={40} className="profile-avatar-placeholder" />
              )}
            </div>
            {isPhoneVerified && (
              <span className="profile-avatar-verified" title="شماره موبایل تاییدشده">
                <BadgeCheck size={16} />
              </span>
            )}
          </div>

          <div className="profile-header-cta-group">
            {isSelf ? (
              <>
                {onPreviewPublic && (
                  <button
                    type="button"
                    className="showcase-ghost-pill-btn"
                    onClick={onPreviewPublic}
                    title="مشاهده پروفایل از دید کارفرما"
                  >
                    <Eye size={14} />
                    <span>نمای کارفرما</span>
                  </button>
                )}
                {onOpenEdit && (
                  <button
                    type="button"
                    className="profile-edit-pill-btn"
                    onClick={() => onOpenEdit('basic')}
                  >
                    <Pencil size={14} />
                    <span>ویرایش پروفایل</span>
                  </button>
                )}
              </>
            ) : (
              <>
                {onToggleFollow && (
                  <button
                    type="button"
                    className={isFollowing ? 'showcase-ghost-pill-btn' : 'profile-edit-pill-btn'}
                    onClick={onToggleFollow}
                    disabled={followBusy}
                  >
                    {isFollowing ? <UserCheck size={14} /> : <UserPlus size={14} />}
                    <span>{followBusy ? '...' : isFollowing ? 'دنبال شده' : 'دنبال کردن'}</span>
                  </button>
                )}
                <button type="button" className="showcase-ghost-pill-btn" onClick={onBack}>
                  <ChevronRight size={14} />
                  <span>بازگشت</span>
                </button>
              </>
            )}
          </div>
        </div>

        {publicContextBanner}

        <div className="profile-identity-block">
          <div className="profile-name-row">
            <h1 className="profile-display-name">{displayName}</h1>
            {(isCompleted || isPhoneVerified) && (
              <span className="profile-verified-shield" title="هویت تاییدشده">
                <BadgeCheck size={19} />
              </span>
            )}
          </div>
          <p className="profile-headline-text">{headline}</p>
        </div>

        {/* Above-the-Fold Trust & Work-Mode Pills */}
        <div className="showcase-trust-strip">
          {workerCompleted && (
            <span className="trust-pill trust-pill--available">
              <span className="trust-pulse-dot" aria-hidden="true" />
              <span>آماده دریافت سفارش</span>
            </span>
          )}

          {hasOnsite && (
            <span className="trust-pill trust-pill--onsite">
              <MapPin size={13} />
              <span>حضوری در محل</span>
            </span>
          )}

          {hasRemote && (
            <span className="trust-pill trust-pill--remote">
              <Globe size={13} />
              <span>غیرحضوری / آنلاین</span>
            </span>
          )}

          {city.trim() && (
            <span className="trust-pill trust-pill--neutral">
              <Building2 size={13} />
              <span>{city.trim()}</span>
            </span>
          )}

          {isPhoneVerified && isCompleted && (
            <span className="trust-pill trust-pill--verified">
              <CheckCircle2 size={13} />
              <span>هویت تاییدشده</span>
            </span>
          )}

          {memberSinceText && (
            <span className="trust-pill trust-pill--neutral">
              <Calendar size={13} />
              <span>عضو از {memberSinceText}</span>
            </span>
          )}
        </div>

        {/* Quick Stats Snapshot */}
        <div className="showcase-stats-row">
          <div className="showcase-stat-box">
            <strong>{skills.length.toLocaleString('fa-IR')}</strong>
            <span>تخصص فعال</span>
          </div>
          <div className="showcase-stat-box">
            <strong>{credentials.length.toLocaleString('fa-IR')}</strong>
            <span>سابقه و مدرک</span>
          </div>
          <div className="showcase-stat-box">
            <strong>{portfolioList.length.toLocaleString('fa-IR')}</strong>
            <span>نمونه کار</span>
          </div>
          <div className="showcase-stat-box">
            <strong>
              {(completedJobsCount > 0 ? completedJobsCount : totalViews).toLocaleString('fa-IR')}
            </strong>
            <span>{completedJobsCount > 0 ? 'همکاری موفق' : 'بازدید ویترین'}</span>
          </div>
          {typeof followersCount === 'number' && (
            <div className="showcase-stat-box">
              <strong>{followersCount.toLocaleString('fa-IR')}</strong>
              <span>دنبال‌کننده</span>
            </div>
          )}
        </div>

        {/* Bio Block */}
        {bio.trim() ? (
          <div className="showcase-bio-card">
            <div className="showcase-bio-label">معرفی و درباره من</div>
            <p className="showcase-bio-text">{bio.trim()}</p>
          </div>
        ) : isSelf && onOpenEdit ? (
          <button
            type="button"
            className="profile-bio-placeholder-btn"
            onClick={() => onOpenEdit('basic')}
          >
            توضیحات یا معرفی کوتاهی برای پروفایل خود بنویسید...
          </button>
        ) : null}

        {isSelf && !workerCompleted && onOpenEdit && (
          <div className="profile-worker-nudge">
            <span>
              برای نمایش در جستجوی کارفرمایان، مهارت‌ها و نحوه همکاری خود را کامل کنید.
            </span>
            <button
              type="button"
              className="profile-worker-nudge-btn"
              onClick={() => onOpenEdit('worker')}
            >
              تکمیل اطلاعات نیروی کار
            </button>
          </div>
        )}

        {loadError && <div className="alert-error">{loadError}</div>}
      </div>

      {/* Bento Summary Section: Grouped Skills + Work Modes & Location */}
      <div className="showcase-bento-section">
        <div className="showcase-bento-grid">
          {/* Card 1: Categorized Skills */}
          <section className="showcase-bento-card showcase-bento-card--skills">
            <div className="showcase-card-header">
              <div className="showcase-card-title-wrap">
                <span className="showcase-card-icon">
                  <Sparkles size={16} />
                </span>
                <div>
                  <h2 className="showcase-card-title">تخصص‌ها و دسته‌بندی فعالیت</h2>
                  <p className="showcase-card-subtitle">
                    {skills.length > 0
                      ? `${skills.length.toLocaleString('fa-IR')} تخصص در ${skillGroups.length.toLocaleString('fa-IR')} حوزه`
                      : 'هنوز تخصصی ثبت نشده است'}
                  </p>
                </div>
              </div>
              {isSelf && onOpenEdit && (
                <button
                  type="button"
                  className="showcase-inline-action-btn"
                  onClick={() => onOpenEdit('worker')}
                >
                  <Pencil size={13} />
                  <span>ویرایش</span>
                </button>
              )}
            </div>

            {skillGroups.length === 0 ? (
              <div className="showcase-card-empty">
                <p>مهارت‌های تخصصی در این بخش با دسته‌بندی نمایش داده می‌شوند.</p>
                {isSelf && onOpenEdit && (
                  <button
                    type="button"
                    className="btn-secondary btn-sm"
                    onClick={() => onOpenEdit('worker')}
                  >
                    انتخاب مهارت‌ها
                  </button>
                )}
              </div>
            ) : (
              <>
                <div className="skill-group-stack">
                  {visibleSkillGroups.map((group) => (
                    <div
                      key={group.categoryName}
                      className={`skill-group-card ${categoryToneClass(group.categoryName)}`}
                    >
                      <div className="skill-group-header">
                        <span className="skill-group-title">
                          {renderCategoryIcon(group.categoryName)}
                          <span>{group.categoryName}</span>
                        </span>
                        <span className="skill-group-count">
                          {group.items.length.toLocaleString('fa-IR')} مورد
                        </span>
                      </div>
                      <div className="skill-group-pills">
                        {group.items.map((skill) => (
                          <span key={skill.id} className="skill-badge-pill">
                            <CheckCircle2 size={12} />
                            <span>{skill.name}</span>
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>

                {skillGroups.length > 3 && (
                  <button
                    type="button"
                    className="showcase-expand-btn"
                    onClick={() => setSkillsExpanded((prev) => !prev)}
                  >
                    {skillsExpanded ? (
                      <>
                        <ChevronUp size={15} />
                        <span>نمایش خلاصه</span>
                      </>
                    ) : (
                      <>
                        <ChevronDown size={15} />
                        <span>
                          نمایش همه حوزه‌ها (+{(skillGroups.length - 3).toLocaleString('fa-IR')})
                        </span>
                      </>
                    )}
                  </button>
                )}
              </>
            )}
          </section>

          {/* Card 2: Work Modes & Location Coverage */}
          <section className="showcase-bento-card showcase-bento-card--logistics">
            <div className="showcase-card-header">
              <div className="showcase-card-title-wrap">
                <span className="showcase-card-icon showcase-card-icon--teal">
                  <MapPin size={16} />
                </span>
                <div>
                  <h2 className="showcase-card-title">نحوه انجام کار و محدوده</h2>
                  <p className="showcase-card-subtitle">شرایط پذیرش سفارش و موقعیت</p>
                </div>
              </div>
              {isSelf && onOpenEdit && (
                <button
                  type="button"
                  className="showcase-inline-action-btn"
                  onClick={() => onOpenEdit('worker')}
                >
                  <Pencil size={13} />
                  <span>تنظیم</span>
                </button>
              )}
            </div>

            <div className="logistics-rows">
              <div className="logistics-row">
                <span className="logistics-label">شیوه همکاری</span>
                <div className="logistics-badges">
                  {hasOnsite && (
                    <span className="logistics-mode-chip is-onsite">
                      <MapPin size={13} />
                      <span>حضوری</span>
                    </span>
                  )}
                  {hasRemote && (
                    <span className="logistics-mode-chip is-remote">
                      <Globe size={13} />
                      <span>غیرحضوری</span>
                    </span>
                  )}
                  {!hasOnsite && !hasRemote && (
                    <span className="logistics-muted">تعیین نشده</span>
                  )}
                </div>
              </div>

              <div className="logistics-row">
                <span className="logistics-label">شهر پایه</span>
                <strong className="logistics-value">{city.trim() || 'ثبت نشده'}</strong>
              </div>

              <div className="logistics-row">
                <span className="logistics-label">موقعیت نقشه</span>
                <span className={`logistics-loc-badge ${hasLocation ? 'is-set' : ''}`}>
                  {hasLocation ? 'ثبت‌شده روی نقشه ✓' : 'ثبت نشده'}
                </span>
              </div>

              <div className="logistics-row">
                <span className="logistics-label">سوابق ثبت‌شده</span>
                <strong className="logistics-value">
                  {experienceList.length.toLocaleString('fa-IR')} سابقه،{' '}
                  {certificateList.length.toLocaleString('fa-IR')} مدرک
                </strong>
              </div>
            </div>
          </section>
        </div>

        {/* Dedicated Work History & Certificates Showcase */}
        <section className="showcase-credentials-section">
          <div className="showcase-card-header">
            <div className="showcase-card-title-wrap">
              <span className="showcase-card-icon showcase-card-icon--indigo">
                <Award size={16} />
              </span>
              <div>
                <h2 className="showcase-card-title">سوابق کاری، مدارک و گواهینامه‌ها</h2>
                <p className="showcase-card-subtitle">
                  پیشینه شغلی و مدارک معتبر برای ارزیابی کارفرما
                </p>
              </div>
            </div>

            {isSelf && onOpenAddCredential && (
              <button
                type="button"
                className="profile-add-item-btn"
                onClick={() => onOpenAddCredential('experience')}
              >
                <Plus size={15} />
                <span>افزودن سابقه یا مدرک</span>
              </button>
            )}
          </div>

          {credentials.length === 0 ? (
            <div className="showcase-credentials-empty">
              <FileCheck2 size={24} />
              <p>
                {isSelf
                  ? 'هنوز سابقه کاری یا مدرکی ثبت نکرده‌اید. افزودن سوابق شانس انتخاب‌شدن شما را چند برابر می‌کند.'
                  : 'این متخصص هنوز سابقه یا مدرکی در پروفایل خود ثبت نکرده است.'}
              </p>
              {isSelf && onOpenAddCredential && (
                <div className="showcase-empty-actions">
                  <button
                    type="button"
                    className="btn-secondary btn-sm"
                    onClick={() => onOpenAddCredential('experience')}
                  >
                    <Briefcase size={14} />
                    <span>ثبت سابقه کار</span>
                  </button>
                  <button
                    type="button"
                    className="btn-secondary btn-sm"
                    onClick={() => onOpenAddCredential('certificate')}
                  >
                    <Award size={14} />
                    <span>ثبت مدرک / گواهینامه</span>
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="credentials-grid">
              {credentials.map((cred) => {
                const isCert = cred.kind === 'certificate';
                return (
                  <article
                    key={cred.id}
                    className={`credential-card ${isCert ? 'is-cert' : 'is-exp'}`}
                  >
                    <div className="credential-card-top">
                      <span className={`credential-kind-pill ${isCert ? 'is-cert' : 'is-exp'}`}>
                        {isCert ? <Award size={13} /> : <Briefcase size={13} />}
                        <span>{isCert ? 'مدرک / گواهینامه' : 'سابقه کار'}</span>
                      </span>

                      <div className="credential-card-actions">
                        {cred.period && <span className="credential-period">{cred.period}</span>}
                        {isSelf && onDeleteCredential && (
                          <button
                            type="button"
                            className="credential-delete-btn"
                            onClick={() => onDeleteCredential(cred.id)}
                            disabled={deletingCredentialId === cred.id}
                            aria-label={`حذف ${cred.title}`}
                            title="حذف"
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>
                    </div>

                    <h3 className="credential-title">{cred.title}</h3>
                    {cred.organization && (
                      <div className="credential-org">
                        <Building2 size={13} />
                        <span>{cred.organization}</span>
                      </div>
                    )}
                    {cred.description && <p className="credential-desc">{cred.description}</p>}

                    {cred.document_image && (
                      <button
                        type="button"
                        className="credential-doc-thumb-btn"
                        onClick={() =>
                          setLightboxItem({
                            title: cred.title,
                            image: cred.document_image!,
                            subtitle: cred.organization || cred.period || undefined,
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
          )}
        </section>
      </div>

      {/* Portfolio & Products Underline Tabs */}
      <div className="profile-tabs-bar" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={activeShowcaseTab === 'portfolio'}
          className={`profile-tab-btn ${activeShowcaseTab === 'portfolio' ? 'is-active' : ''}`}
          onClick={() => setActiveShowcaseTab('portfolio')}
        >
          <ImageIcon size={17} />
          <span>نمونه کارها ({portfolioList.length})</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeShowcaseTab === 'product'}
          className={`profile-tab-btn ${activeShowcaseTab === 'product' ? 'is-active' : ''}`}
          onClick={() => setActiveShowcaseTab('product')}
        >
          <ShoppingBag size={17} />
          <span>محصولات فروشگاهی ({productList.length})</span>
        </button>
      </div>

      {/* Portfolio / Storefront Grid */}
      <div className="profile-grid-section">
        <div className="profile-grid-toolbar">
          <span className="profile-grid-count">
            {activeShowcaseTab === 'portfolio'
              ? `${portfolioList.length} نمونه کار ثبت‌شده`
              : `${productList.length} محصول ثبت‌شده`}
          </span>
          {isSelf && onOpenAddItem && (
            <button
              type="button"
              className="profile-add-item-btn"
              onClick={() => onOpenAddItem(activeShowcaseTab)}
            >
              <Plus size={15} />
              <span>
                {activeShowcaseTab === 'portfolio' ? 'افزودن نمونه کار' : 'افزودن محصول'}
              </span>
            </button>
          )}
        </div>

        {visibleGalleryItems.length === 0 ? (
          <div className="profile-empty-showcase">
            <div className="profile-empty-icon">
              {activeShowcaseTab === 'portfolio' ? (
                <ImageIcon size={28} />
              ) : (
                <ShoppingBag size={28} />
              )}
            </div>
            <p>
              {isSelf
                ? activeShowcaseTab === 'portfolio'
                  ? 'هنوز نمونه کاری ثبت نکرده‌اید.'
                  : 'هنوز محصولی برای فروش ثبت نکرده‌اید.'
                : activeShowcaseTab === 'portfolio'
                  ? 'هنوز نمونه کاری ثبت نشده است.'
                  : 'محصولی ثبت نشده است.'}
            </p>
            {isSelf && onOpenAddItem && (
              <button
                type="button"
                className="btn-primary btn-sm"
                onClick={() => onOpenAddItem(activeShowcaseTab)}
              >
                <Plus size={15} />
                <span>
                  {activeShowcaseTab === 'portfolio'
                    ? 'افزودن اولین نمونه کار'
                    : 'افزودن اولین محصول'}
                </span>
              </button>
            )}
          </div>
        ) : (
          <div className="portfolio-grid">
            {visibleGalleryItems.map((item) => (
              <article key={item.id} className="portfolio-card">
                <div className="portfolio-card-media">
                  <img
                    src={item.image}
                    alt={item.title}
                    loading="lazy"
                    className="portfolio-card-clickable-img"
                    onClick={() =>
                      setLightboxItem({
                        title: item.title,
                        image: item.image,
                        subtitle:
                          item.kind === 'product' && item.price !== null
                            ? formatToman(item.price)
                            : undefined,
                      })
                    }
                  />

                  <span className="portfolio-view-badge">
                    <Eye size={13} />
                    <span>{item.views_count}</span>
                  </span>

                  {isSelf && onDeletePortfolioItem && (
                    <button
                      type="button"
                      className="portfolio-delete-btn"
                      onClick={() => onDeletePortfolioItem(item.id)}
                      disabled={deletingItemId === item.id}
                      aria-label={`حذف ${item.title}`}
                      title="حذف"
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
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

      {/* Lightbox Image Preview Modal */}
      {lightboxItem && (
        <div
          className="lightbox-backdrop"
          onClick={() => setLightboxItem(null)}
          role="presentation"
        >
          <div
            className="lightbox-card"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label={lightboxItem.title}
          >
            <button
              type="button"
              className="lightbox-close-btn"
              onClick={() => setLightboxItem(null)}
              aria-label="بستن پیش‌نمایش"
            >
              <X size={20} />
            </button>
            <img src={lightboxItem.image} alt={lightboxItem.title} className="lightbox-img" />
            <div className="lightbox-caption">
              <strong>{lightboxItem.title}</strong>
              {lightboxItem.subtitle && <span>{lightboxItem.subtitle}</span>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
