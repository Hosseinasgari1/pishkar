import React, { useMemo, useState } from 'react';
import {
  Award,
  BadgeCheck,
  Briefcase,
  Building2,
  CheckCircle2,
  ChevronRight,
  Eye,
  FolderKanban,
  Hammer,
  Home,
  Laptop,
  LogOut,
  Menu,
  Pencil,
  Plus,
  ShoppingBag,
  Sparkles,
  Trash2,
  User as UserIcon,
  UserCheck,
  UserPlus,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import {
  ColleagueStatus,
  PortfolioItem,
  SkillCategoryChild,
  SkillCategoryTree,
  WorkerCredential,
} from '../api/types';
import {
  NetworkModalTab,
  ProfileNetworkModal,
  SendColleagueOfferModal,
} from './ProfileNetworkModal';

export interface WorkerShowcaseProps {
  mode: 'self' | 'public';
  workerId?: number;
  displayName: string;
  avatar: string | null;
  coverImage: string | null;
  bio: string;
  isPhoneVerified: boolean;
  isCompleted?: boolean;
  workerCompleted: boolean;
  skills: SkillCategoryChild[];
  skillsTree?: SkillCategoryTree[];
  portfolioItems: PortfolioItem[];
  credentials: WorkerCredential[];
  followersCount?: number;
  followingCount?: number;
  colleaguesCount?: number;
  isFollowing?: boolean;
  followBusy?: boolean;
  onToggleFollow?: () => void;
  colleagueStatus?: ColleagueStatus;
  colleagueBusy?: boolean;
  onColleagueAction?: () => void;
  onRefreshNetwork?: () => void;
  onOrderWork?: () => void;
  loadError?: string | null;
  publicContextBanner?: React.ReactNode;
  onBack: () => void;
  // Self-mode actions
  initialContentTab?: 'product' | 'work_cases';
  onOpenSettings?: () => void;
  onOpenEdit?: (tab: 'basic' | 'worker') => void;
  onCreateContent?: () => void;
  onDeletePortfolioItem?: (id: number) => void;
  deletingItemId?: number | null;
  onDeleteCredential?: (id: number) => void;
  deletingCredentialId?: number | null;
  onLogout?: () => void;
}

export type ShowcaseContentTab = 'product' | 'work_cases';

interface SkillGroup {
  categoryName: string;
  items: SkillCategoryChild[];
}

function formatToman(amount: number): string {
  return `${amount.toLocaleString('fa-IR')} تومان`;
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

function AvailabilityWifiIcon({ available }: { available: boolean }) {
  const title = available ? 'آماده دریافت سفارش' : 'آماده دریافت سفارش نیست';
  return (
    <span
      className={`profile-wifi-status ${available ? 'is-online' : 'is-offline'}`}
      title={title}
      aria-label={title}
    >
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        <path
          d="M2 8.82a15 15 0 0 1 20 0"
          className="wifi-wave"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M5 12.859a10 10 0 0 1 14 0"
          className="wifi-wave"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M8.5 16.429a5 5 0 0 1 7 0"
          className="wifi-wave"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="12" cy="20" r="1.4" className="wifi-dot" />
      </svg>
    </span>
  );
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
  workerId,
  displayName,
  avatar,
  coverImage,
  bio,
  isPhoneVerified,
  workerCompleted,
  skills,
  skillsTree = [],
  portfolioItems,
  credentials,
  followersCount = 0,
  followingCount = 0,
  colleaguesCount = 0,
  isFollowing,
  followBusy,
  onToggleFollow,
  colleagueStatus = 'none',
  colleagueBusy,
  onColleagueAction,
  onRefreshNetwork,
  onOrderWork,
  loadError,
  publicContextBanner,
  onBack,
  initialContentTab = 'work_cases',
  onOpenSettings,
  onOpenEdit,
  onCreateContent,
  onDeletePortfolioItem,
  deletingItemId,
  onDeleteCredential,
  deletingCredentialId,
  onLogout,
}: WorkerShowcaseProps) {
  const isSelf = mode === 'self';
  const [activeShowcaseTab, setActiveShowcaseTab] = useState<ShowcaseContentTab>(initialContentTab);
  const [networkTabOpen, setNetworkTabOpen] = useState<NetworkModalTab | null>(null);
  const [offerModalOpen, setOfferModalOpen] = useState(false);
  const [lightboxItem, setLightboxItem] = useState<{
    title: string;
    image?: string | null;
    video?: string | null;
    subtitle?: string;
    description?: string;
  } | null>(null);

  React.useEffect(() => {
    setActiveShowcaseTab(initialContentTab);
  }, [initialContentTab]);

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

  const portfolioList = useMemo(
    () => portfolioItems.filter((item) => item.kind === 'portfolio'),
    [portfolioItems]
  );
  const productList = useMemo(
    () => portfolioItems.filter((item) => item.kind === 'product'),
    [portfolioItems]
  );
  const experienceList = useMemo(
    () => credentials.filter((c) => c.kind === 'experience'),
    [credentials]
  );
  const certificateList = useMemo(
    () =>
      credentials.filter(
        (c) =>
          c.kind === 'certificate' &&
          (!c.verification_status || c.verification_status === 'verified')
      ),
    [credentials]
  );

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
          {!isSelf ? (
            <button
              type="button"
              className="profile-glass-icon-btn"
              onClick={onBack}
              aria-label="بازگشت"
              title="بازگشت"
            >
              <ChevronRight size={20} />
            </button>
          ) : (
            <span aria-hidden="true" />
          )}

          {isSelf ? (
            <div className="profile-cover-nav-group">
              {onLogout && (
                <button
                  type="button"
                  className="profile-glass-pill-btn is-danger"
                  onClick={onLogout}
                  aria-label="خروج از حساب کاربری"
                  title="خروج از حساب کاربری"
                >
                  <LogOut size={15} />
                  <span>خروج</span>
                </button>
              )}
              <button
                type="button"
                className="profile-glass-icon-btn"
                onClick={() => (onOpenSettings ? onOpenSettings() : onOpenEdit?.('basic'))}
                aria-label="تنظیمات و منوی کاربری"
                title="تنظیمات حساب و پروفایل"
              >
                <Menu size={20} />
              </button>
            </div>
          ) : (
            <span className="showcase-public-badge">
              <Sparkles size={14} />
              <span>پروفایل تخصصی</span>
            </span>
          )}
        </div>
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

          {!isSelf && (
            <div className="profile-header-cta-group">
              {onOrderWork && (
                <button
                  type="button"
                  className="profile-order-pill-btn"
                  onClick={onOrderWork}
                >
                  <Briefcase size={14} />
                  <span>سفارش کار</span>
                </button>
              )}
              {onToggleFollow && (
                <button
                  type="button"
                  className={isFollowing ? 'showcase-ghost-pill-btn' : 'profile-edit-pill-btn'}
                  onClick={onToggleFollow}
                  disabled={followBusy}
                  title="با دنبال کردن، محتواهای جدید این پروفایل در دسترس شما قرار می‌گیرد"
                >
                  {isFollowing ? <UserCheck size={14} /> : <UserPlus size={14} />}
                  <span>{followBusy ? '...' : isFollowing ? 'دنبال شده' : 'دنبال کردن'}</span>
                </button>
              )}
              {onColleagueAction && (
                <button
                  type="button"
                  className={
                    colleagueStatus === 'accepted'
                      ? 'profile-colleague-pill-btn is-accepted'
                      : colleagueStatus === 'pending_incoming'
                        ? 'profile-colleague-pill-btn is-incoming'
                        : 'profile-colleague-pill-btn'
                  }
                  onClick={onColleagueAction}
                  disabled={colleagueBusy}
                  title="ارتباط تخصصی همکار برای پیشنهادات همکاری در کارها و پروژه‌های مشترک"
                >
                  <Users size={14} />
                  <span>
                    {colleagueBusy
                      ? '...'
                      : colleagueStatus === 'accepted'
                        ? 'همکار'
                        : colleagueStatus === 'pending_outgoing'
                          ? 'درخواست همکاری ارسال شد'
                          : colleagueStatus === 'pending_incoming'
                            ? 'پذیرش همکاری'
                            : 'همکاری'}
                  </span>
                </button>
              )}
              {colleagueStatus === 'accepted' && workerId && (
                <button
                  type="button"
                  className="profile-edit-pill-btn"
                  onClick={() => setOfferModalOpen(true)}
                >
                  <Briefcase size={14} />
                  <span>پیشنهاد همکاری / کار</span>
                </button>
              )}
              <button type="button" className="showcase-ghost-pill-btn" onClick={onBack}>
                <ChevronRight size={14} />
                <span>بازگشت</span>
              </button>
            </div>
          )}
        </div>

        {publicContextBanner}

        <div className="profile-identity-block">
          <div className="profile-name-row">
            <h1 className="profile-display-name">{displayName}</h1>
            <AvailabilityWifiIcon available={workerCompleted} />
          </div>
          <div className="profile-network-bar" aria-label="شبکه ارتباطی و همکاران">
            <button
              type="button"
              className="profile-network-pill is-colleague"
              onClick={() => setNetworkTabOpen('colleagues')}
            >
              <Users size={13} />
              <strong>{colleaguesCount.toLocaleString('fa-IR')}</strong>
              <span>همکار</span>
            </button>
            <button
              type="button"
              className="profile-network-pill"
              onClick={() => setNetworkTabOpen('followers')}
            >
              <UserCheck size={13} />
              <strong>{followersCount.toLocaleString('fa-IR')}</strong>
              <span>دنبال‌کننده</span>
            </button>
            <button
              type="button"
              className="profile-network-pill"
              onClick={() => setNetworkTabOpen('following')}
            >
              <UserPlus size={13} />
              <strong>{followingCount.toLocaleString('fa-IR')}</strong>
              <span>دنبال‌شده</span>
            </button>
          </div>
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
              برای نمایش در جستجو و دریافت درخواست‌ها، مهارت‌ها و نحوه همکاری خود را کامل کنید.
            </span>
            <button
              type="button"
              className="profile-worker-nudge-btn"
              onClick={() => onOpenEdit('worker')}
            >
              تکمیل مهارت‌ها و همکاری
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
              <div className="skill-group-stack">
                {skillGroups.map((group) => (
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
            )}
          </section>
        </div>

        {/* Public view only: show registered certificates if any exist (experiences live inside Work Cases tab) */}
        {!isSelf && certificateList.length > 0 && (
          <section className="showcase-credentials-section">
            <div className="showcase-card-header">
              <div className="showcase-card-title-wrap">
                <span className="showcase-card-icon showcase-card-icon--indigo">
                  <Award size={16} />
                </span>
                <div>
                  <h2 className="showcase-card-title">مدارک و گواهینامه‌ها</h2>
                  <p className="showcase-card-subtitle">مستندات معتبر و مجوزهای تخصصی</p>
                </div>
              </div>
            </div>

            <div className="credentials-grid">
              {certificateList.map((cred) => (
                <article key={cred.id} className="credential-card is-cert">
                  <div className="credential-card-top">
                    <span className="credential-kind-pill is-cert">
                      <Award size={13} />
                      <span>{cred.credential_type_label || 'مدرک / گواهینامه'}</span>
                    </span>

                    <div className="credential-card-actions">
                      {cred.verification_status === 'verified' && (
                        <span className="registered-mode-pill is-verified">احرازشده</span>
                      )}
                      {cred.period && <span className="credential-period">{cred.period}</span>}
                    </div>
                  </div>

                  <h3 className="credential-title">{cred.credential_type_label || cred.title}</h3>
                  {cred.skill_name && (
                    <div className="credential-org">
                      <Sparkles size={13} />
                      <span>مهارت: {cred.skill_name}</span>
                    </div>
                  )}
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
                          description: cred.description || undefined,
                        })
                      }
                    >
                      <img src={cred.document_image} alt={cred.title} loading="lazy" />
                      <span>مشاهده تصویر مدرک</span>
                    </button>
                  )}
                </article>
              ))}
            </div>
          </section>
        )}
      </div>

      {/* Two Content Tabs (no item counts on labels) */}
      <div className="profile-tabs-bar" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={activeShowcaseTab === 'work_cases'}
          className={`profile-tab-btn ${activeShowcaseTab === 'work_cases' ? 'is-active' : ''}`}
          onClick={() => setActiveShowcaseTab('work_cases')}
        >
          <FolderKanban size={17} />
          <span>پرونده‌های کاری</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeShowcaseTab === 'product'}
          className={`profile-tab-btn ${activeShowcaseTab === 'product' ? 'is-active' : ''}`}
          onClick={() => setActiveShowcaseTab('product')}
        >
          <ShoppingBag size={17} />
          <span>محصولات فروشگاهی</span>
        </button>
      </div>

      {/* Content Tab Body */}
      <div className="profile-grid-section">
        {activeShowcaseTab === 'work_cases' && (
          portfolioList.length === 0 && experienceList.length === 0 ? (
            <div className="profile-empty-minimal">
              <FolderKanban size={24} />
              <span>هنوز پرونده کاری ثبت نشده است.</span>
            </div>
          ) : (
            <div className="work-cases-stack">
              {portfolioList.length > 0 && (
                <div className="portfolio-grid">
                  {portfolioList.map((item) => {
                    const progress =
                      typeof item.progress_percent === 'number' ? item.progress_percent : 100;
                    const locationLabel =
                      item.work_location_mode === 'remote'
                        ? 'دورکاری'
                        : item.work_location_mode === 'map'
                          ? 'ثبت‌شده روی نقشه'
                          : null;
                    return (
                      <article key={item.id} className="portfolio-card">
                        {(item.image || item.video) && (
                          <div className="portfolio-card-media">
                            {item.video ? (
                              <video
                                src={item.video}
                                controls
                                className="portfolio-card-clickable-img"
                              />
                            ) : (
                              item.image && (
                                <img
                                  src={item.image}
                                  alt={item.title}
                                  loading="lazy"
                                  className="portfolio-card-clickable-img"
                                  onClick={() =>
                                    setLightboxItem({
                                      title: item.title,
                                      image: item.image,
                                      video: item.video,
                                      description: item.description || undefined,
                                    })
                                  }
                                />
                              )
                            )}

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
                        )}

                        <div className="portfolio-card-body">
                          <div className="workcase-card-badges">
                            {item.skill_name && (
                              <span className="registered-mode-pill">{item.skill_name}</span>
                            )}
                            {item.is_pishkar_project && (
                              <span className="registered-mode-pill is-verified">پروژه پیشکار</span>
                            )}
                            {locationLabel && (
                              <span className="registered-mode-pill">{locationLabel}</span>
                            )}
                            {item.employer_confirmation_status === 'verified' && (
                              <span className="registered-mode-pill is-verified">
                                تایید کارفرما: {item.employer_name || 'تاییدشده'}
                              </span>
                            )}
                            {isSelf && item.employer_confirmation_status === 'pending' && (
                              <span className="cred-status-pill is-pending">
                                در انتظار تایید کارفرما
                              </span>
                            )}
                            {isSelf && !item.image && !item.video && onDeletePortfolioItem && (
                              <button
                                type="button"
                                className="credential-delete-btn"
                                onClick={() => onDeletePortfolioItem(item.id)}
                                disabled={deletingItemId === item.id}
                                aria-label={`حذف ${item.title}`}
                                title="حذف"
                              >
                                <Trash2 size={14} />
                              </button>
                            )}
                          </div>

                          {item.description ? (
                            <p className="portfolio-card-desc" style={{ WebkitLineClamp: 3 }}>
                              {item.description}
                            </p>
                          ) : (
                            <h3 className="portfolio-card-title">{item.title}</h3>
                          )}

                          <div className="workcase-card-progress">
                            <div className="workcase-card-progress-meta">
                              <span>وضعیت پیشرفت</span>
                              <strong>{progress.toLocaleString('fa-IR')}٪</strong>
                            </div>
                            <div className="workcase-progress-track">
                              <div
                                className="workcase-progress-fill"
                                style={{ width: `${progress}%` }}
                              />
                            </div>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}

              {experienceList.length > 0 && (
                <div className="credentials-grid">
                  {experienceList.map((cred) => (
                    <article key={`exp-${cred.id}`} className="credential-card is-exp">
                      <div className="credential-card-top">
                        <span className="credential-kind-pill is-exp">
                          <Briefcase size={13} />
                          <span>سابقه کار</span>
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
                              description: cred.description || undefined,
                            })
                          }
                        >
                          <img src={cred.document_image} alt={cred.title} loading="lazy" />
                          <span>مشاهده تصویر مستند</span>
                        </button>
                      )}
                    </article>
                  ))}
                </div>
              )}
            </div>
          )
        )}

        {activeShowcaseTab === 'product' && (
          productList.length === 0 ? (
            <div className="profile-empty-minimal">
              <ShoppingBag size={24} />
              <span>هنوز محصول فروشگاهی ثبت نشده است.</span>
            </div>
          ) : (
            <div className="portfolio-grid">
              {productList.map((item) => (
                <article key={item.id} className="portfolio-card">
                  <div className="portfolio-card-media">
                    {item.image && (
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
                              item.price !== null ? formatToman(item.price) : undefined,
                            description: item.description || undefined,
                          })
                        }
                      />
                    )}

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
                    {item.price !== null && (
                      <div className="portfolio-card-price">{formatToman(item.price)}</div>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )
        )}
      </div>

      {/* Floating Action Button for Creating Profile Content */}
      {isSelf && onCreateContent && (
        <button
          type="button"
          className="profile-fab-btn"
          onClick={onCreateContent}
          aria-label="افزودن پرونده کاری یا محصول"
          title="افزودن پرونده کاری یا محصول"
        >
          <Plus size={24} />
        </button>
      )}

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
            {lightboxItem.video ? (
              <video src={lightboxItem.video} controls className="lightbox-img" />
            ) : (
              lightboxItem.image && (
                <img src={lightboxItem.image} alt={lightboxItem.title} className="lightbox-img" />
              )
            )}
            <div className="lightbox-caption">
              <strong>{lightboxItem.title}</strong>
              {lightboxItem.subtitle && <span>{lightboxItem.subtitle}</span>}
              {lightboxItem.description && (
                <p className="lightbox-description">{lightboxItem.description}</p>
              )}
            </div>
          </div>
        </div>
      )}

      <ProfileNetworkModal
        open={networkTabOpen !== null}
        onClose={() => setNetworkTabOpen(null)}
        isSelf={isSelf}
        workerId={workerId}
        initialTab={networkTabOpen || 'colleagues'}
        onCountsChanged={onRefreshNetwork}
      />

      {!isSelf && workerId && (
        <SendColleagueOfferModal
          open={offerModalOpen}
          onClose={() => setOfferModalOpen(false)}
          presetRecipient={{ id: workerId, full_name: displayName }}
        />
      )}
    </div>
  );
}
