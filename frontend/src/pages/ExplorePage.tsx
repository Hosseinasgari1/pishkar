import { useCallback, useEffect, useState } from 'react';
import {
  BadgeCheck,
  Briefcase,
  Compass,
  Flame,
  MapPin,
  Search,
  ShoppingBag,
  Sparkles,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { extractApiErrorMessage } from '../api/client';
import { profileApi } from '../api/profileApi';
import {
  ExploreJobItem,
  ExploreTab,
  FeedShowcaseItem,
  PublicCreatorSummary,
  UnifiedExploreResponse,
} from '../api/types';
import { AppShell } from '../components/AppShell';

const TAB_OPTIONS: { id: ExploreTab; label: string }[] = [
  { id: 'all', label: 'همه' },
  { id: 'portfolio', label: 'نمونه‌کارها' },
  { id: 'products', label: 'فروشگاه' },
  { id: 'jobs', label: 'میکروتسک‌ها' },
  { id: 'creators', label: 'متخصصین' },
];

function formatToman(amount: number | null): string {
  if (typeof amount !== 'number') return 'توافقی';
  return `${amount.toLocaleString('fa-IR')} تومان`;
}

export function ExplorePage() {
  const [queryInput, setQueryInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [activeTab, setActiveTab] = useState<ExploreTab>('all');
  const [data, setData] = useState<UnifiedExploreResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [followBusyIds, setFollowBusyIds] = useState<Record<number, boolean>>({});
  const [colleagueBusyIds, setColleagueBusyIds] = useState<Record<number, boolean>>({});
  const [selectedPost, setSelectedPost] = useState<FeedShowcaseItem | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(queryInput.trim());
    }, 280);
    return () => window.clearTimeout(timer);
  }, [queryInput]);

  const loadExplore = useCallback(async (q: string, tab: ExploreTab) => {
    try {
      setLoading(true);
      setError(null);
      const res = await profileApi.getUnifiedExplore(q, tab);
      setData(res);
    } catch (err) {
      setError(extractApiErrorMessage(err, 'بارگذاری اکسپلور ناموفق بود.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadExplore(debouncedQuery, activeTab);
  }, [debouncedQuery, activeTab, loadExplore]);

  const handleToggleFollow = async (creator: PublicCreatorSummary) => {
    if (followBusyIds[creator.id]) return;
    const nextState = !creator.is_following;
    try {
      setFollowBusyIds((prev) => ({ ...prev, [creator.id]: true }));
      const res = await profileApi.toggleFollowWorker(creator.id, nextState);
      setData((prev) => {
        if (!prev) return prev;
        const patchCreator = (c: PublicCreatorSummary) =>
          c.id === creator.id ? { ...c, is_following: res.is_following } : c;
        const patchItem = (item: FeedShowcaseItem) =>
          item.author.id === creator.id
            ? { ...item, author: patchCreator(item.author) }
            : item;
        return {
          ...prev,
          creators: prev.creators.map(patchCreator),
          portfolio_items: prev.portfolio_items.map(patchItem),
          products: prev.products.map(patchItem),
        };
      });
      setSelectedPost((prev) =>
        prev && prev.author.id === creator.id
          ? { ...prev, author: { ...prev.author, is_following: res.is_following } }
          : prev
      );
    } catch (err) {
      setError(extractApiErrorMessage(err, 'خطا در تغییر وضعیت دنبال‌کردن.'));
    } finally {
      setFollowBusyIds((prev) => ({ ...prev, [creator.id]: false }));
    }
  };

  const handleColleagueAction = async (creator: PublicCreatorSummary) => {
    if (colleagueBusyIds[creator.id]) return;
    const status = creator.colleague_status || 'none';
    try {
      setColleagueBusyIds((prev) => ({ ...prev, [creator.id]: true }));
      const res =
        status === 'none' || status === 'pending_incoming'
          ? await profileApi.sendColleagueRequest(creator.id)
          : await profileApi.removeColleague(creator.id);
      setData((prev) =>
        prev
          ? {
              ...prev,
              creators: prev.creators.map((c) =>
                c.id === creator.id ? { ...c, colleague_status: res.colleague_status } : c
              ),
            }
          : prev
      );
    } catch (err) {
      setError(extractApiErrorMessage(err, 'تغییر وضعیت همکاری ناموفق بود.'));
    } finally {
      setColleagueBusyIds((prev) => ({ ...prev, [creator.id]: false }));
    }
  };

  const portfolioItems = data?.portfolio_items ?? [];
  const products = data?.products ?? [];
  const jobs = data?.jobs ?? [];
  const creators = data?.creators ?? [];
  const isEmpty =
    !loading &&
    portfolioItems.length === 0 &&
    products.length === 0 &&
    jobs.length === 0 &&
    creators.length === 0;

  return (
    <AppShell hideTopBar hidePageHeader>
      <div className="explore-shell">
        <header className="explore-sticky-header">
          <form
            className="explore-search-bar"
            onSubmit={(e) => {
              e.preventDefault();
              setDebouncedQuery(queryInput.trim());
            }}
          >
            <Search size={18} className="explore-search-icon" />
            <input
              type="search"
              value={queryInput}
              onChange={(e) => setQueryInput(e.target.value)}
              placeholder="جستجوی نمونه‌کار، محصول، میکروتسک یا متخصص..."
              className="explore-search-input"
              aria-label="جستجو در اکسپلور"
            />
            {queryInput && (
              <button
                type="button"
                className="explore-search-clear"
                onClick={() => {
                  setQueryInput('');
                  setDebouncedQuery('');
                }}
                aria-label="پاک کردن جستجو"
              >
                <X size={15} />
              </button>
            )}
          </form>

          <div className="explore-tabs-row" role="tablist" aria-label="فیلتر اکسپلور">
            {TAB_OPTIONS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                className={`explore-tab-chip ${activeTab === tab.id ? 'is-active' : ''}`}
                onClick={() => setActiveTab(tab.id)}
              >
                {tab.label}
              </button>
            ))}
            <Link to="/jobs/inbox" className="explore-tab-chip is-inbox-link">
              <Briefcase size={13} />
              <span>دعوت‌نامه‌های من</span>
            </Link>
          </div>
        </header>

        {data && error && error.trim() && <div className="alert-error">{error}</div>}

        {loading && !data ? (
          <div className="feed-loading-box">
            <div className="spinner" aria-hidden="true" />
            <p>در حال بارگذاری اکسپلور...</p>
          </div>
        ) : !data && error ? (
          <div className="feed-empty-card">
            <Compass size={30} />
            <strong>{error}</strong>
            <p>لطفاً اتصال اینترنت را بررسی کرده و دوباره تلاش کنید.</p>
            <button
              type="button"
              className="btn-primary btn-sm"
              onClick={() => void loadExplore(debouncedQuery, activeTab)}
            >
              تلاش مجدد
            </button>
          </div>
        ) : isEmpty ? (
          <div className="feed-empty-card">
            <Compass size={30} />
            <strong>موردی یافت نشد</strong>
            <p>عبارت جستجو را تغییر دهید یا تب «همه» را انتخاب کنید.</p>
          </div>
        ) : (
          <div className="explore-sections">
            {(activeTab === 'all' || activeTab === 'portfolio') && portfolioItems.length > 0 && (
              <section className="explore-section">
                <div className="explore-section-head">
                  <h2>
                    <Sparkles size={16} />
                    <span>نمونه‌کارهای کاربران</span>
                  </h2>
                  {activeTab === 'all' && (
                    <button
                      type="button"
                      className="explore-more-btn"
                      onClick={() => setActiveTab('portfolio')}
                    >
                      مشاهده همه
                    </button>
                  )}
                </div>
                <div className="explore-mosaic-grid">
                  {portfolioItems.map((item) => (
                    <button
                      key={`port-${item.id}`}
                      type="button"
                      className="explore-mosaic-tile"
                      onClick={() => setSelectedPost(item)}
                    >
                      {item.video ? (
                        <video src={item.video} muted playsInline style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                      ) : (
                        item.image && <img src={item.image} alt={item.title} loading="lazy" />
                      )}
                      <div className="explore-mosaic-overlay">
                        <span className="explore-mosaic-title">{item.title}</span>
                        <span className="explore-mosaic-author">{item.author.full_name}</span>
                      </div>
                    </button>
                  ))}
                </div>
              </section>
            )}

            {(activeTab === 'all' || activeTab === 'jobs') && jobs.length > 0 && (
              <section className="explore-section">
                <div className="explore-section-head">
                  <h2>
                    <Briefcase size={16} />
                    <span>میکروتسک‌های جدید</span>
                  </h2>
                  <Link to="/jobs/search" className="explore-more-btn">
                    لیست کامل آگهی‌ها
                  </Link>
                </div>
                <div className="explore-jobs-grid">
                  {jobs.map((job: ExploreJobItem) => (
                    <Link
                      key={`job-${job.id}`}
                      to={`/jobs/explore/${job.id}`}
                      className="explore-job-card"
                    >
                      <div className="explore-job-badges">
                        <span className="feed-skill-pill">{job.category.name}</span>
                        {job.is_skill_match && (
                          <span className="feed-match-pill">مرتبط با شما</span>
                        )}
                        {job.is_urgent && (
                          <span className="feed-urgent-pill">
                            <Flame size={12} /> فوری
                          </span>
                        )}
                      </div>
                      <p className="explore-job-desc">{job.description}</p>
                      <div className="explore-job-footer">
                        <span>
                          <MapPin size={12} /> {job.address || 'حضوری / غیرحضوری'}
                        </span>
                        <span>{job.workers_needed.toLocaleString('fa-IR')} نیرو</span>
                      </div>
                    </Link>
                  ))}
                </div>
              </section>
            )}

            {(activeTab === 'all' || activeTab === 'products') && products.length > 0 && (
              <section className="explore-section">
                <div className="explore-section-head">
                  <h2>
                    <ShoppingBag size={16} />
                    <span>محصولات فروشگاهی</span>
                  </h2>
                  {activeTab === 'all' && (
                    <button
                      type="button"
                      className="explore-more-btn"
                      onClick={() => setActiveTab('products')}
                    >
                      مشاهده همه
                    </button>
                  )}
                </div>
                <div className="explore-products-grid">
                  {products.map((product) => (
                    <article key={`prod-${product.id}`} className="explore-product-card">
                      <button
                        type="button"
                        className="explore-product-thumb"
                        onClick={() => setSelectedPost(product)}
                      >
                        {product.image && <img src={product.image} alt={product.title} loading="lazy" />}
                      </button>
                      <div className="explore-product-body">
                        <h3>{product.title}</h3>
                        <strong className="explore-product-price">
                          {formatToman(product.price)}
                        </strong>
                        <Link
                          to={`/workers/${product.author.id}`}
                          className="explore-product-seller"
                        >
                          {product.author.full_name}
                        </Link>
                      </div>
                    </article>
                  ))}
                </div>
              </section>
            )}

            {(activeTab === 'all' || activeTab === 'creators') && creators.length > 0 && (
              <section className="explore-section">
                <div className="explore-section-head">
                  <h2>
                    <Users size={16} />
                    <span>متخصصین و کارفرمایان</span>
                  </h2>
                </div>
                <div className="explore-creators-grid">
                  {creators.map((creator) => (
                    <div key={`cr-${creator.id}`} className="explore-creator-card">
                      <Link to={`/workers/${creator.id}`} className="explore-creator-main">
                        <div className="explore-creator-avatar">
                          {creator.avatar ? (
                            <img src={creator.avatar} alt={creator.full_name} />
                          ) : (
                            <span>{creator.full_name.slice(0, 1)}</span>
                          )}
                        </div>
                        <div className="explore-creator-meta">
                          <div className="explore-creator-name-row">
                            <strong>{creator.full_name}</strong>
                            {creator.is_verified && (
                              <BadgeCheck size={14} className="verified-icon-inline" />
                            )}
                          </div>
                          <span>{creator.headline}</span>
                          {creator.skills.length > 0 && (
                            <div className="explore-creator-skills">
                              {creator.skills.slice(0, 2).map((s) => (
                                <small key={s.id}>{s.name}</small>
                              ))}
                            </div>
                          )}
                        </div>
                      </Link>
                      <div className="explore-creator-cta-col">
                        <button
                          type="button"
                          className={`feed-follow-btn ${creator.is_following ? 'is-following' : ''}`}
                          onClick={() => void handleToggleFollow(creator)}
                          disabled={Boolean(followBusyIds[creator.id])}
                        >
                          {creator.is_following ? (
                            <>
                              <UserCheck size={14} />
                              <span>دنبال شده</span>
                            </>
                          ) : (
                            <>
                              <UserPlus size={14} />
                              <span>دنبال کردن</span>
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          className={`profile-colleague-mini-btn ${
                            creator.colleague_status === 'accepted' ? 'is-accepted' : ''
                          }`}
                          onClick={() => void handleColleagueAction(creator)}
                          disabled={Boolean(colleagueBusyIds[creator.id])}
                        >
                          <Users size={13} />
                          <span>
                            {creator.colleague_status === 'accepted'
                              ? 'همکار'
                              : creator.colleague_status === 'pending_outgoing'
                                ? 'ارسال شد'
                                : creator.colleague_status === 'pending_incoming'
                                  ? 'پذیرش'
                                  : 'همکاری'}
                          </span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}
      </div>

      {selectedPost && (
        <div
          className="showcase-lightbox-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={() => setSelectedPost(null)}
        >
          <div className="feed-post-modal" onClick={(e) => e.stopPropagation()}>
            <div className="feed-post-modal-head">
              <Link to={`/workers/${selectedPost.author.id}`} className="feed-post-author">
                <div className="feed-post-avatar">
                  {selectedPost.author.avatar ? (
                    <img src={selectedPost.author.avatar} alt={selectedPost.author.full_name} />
                  ) : (
                    <span>{selectedPost.author.full_name.slice(0, 1)}</span>
                  )}
                </div>
                <div>
                  <strong>{selectedPost.author.full_name}</strong>
                  <span>{selectedPost.author.headline}</span>
                </div>
              </Link>
              <button
                type="button"
                className="icon-close-btn"
                onClick={() => setSelectedPost(null)}
                aria-label="بستن"
              >
                <X size={18} />
              </button>
            </div>
            {selectedPost.video ? (
              <video src={selectedPost.video} controls className="feed-post-modal-img" />
            ) : (
              selectedPost.image && (
                <img
                  src={selectedPost.image}
                  alt={selectedPost.title}
                  className="feed-post-modal-img"
                />
              )
            )}
            <div className="feed-post-modal-body">
              <h3>{selectedPost.title}</h3>
              {selectedPost.kind === 'product' && (
                <p className="explore-product-price">{formatToman(selectedPost.price)}</p>
              )}
              <div className="feed-post-modal-actions">
                <Link to={`/workers/${selectedPost.author.id}`} className="btn-primary">
                  مشاهده پروفایل کامل
                </Link>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => void handleToggleFollow(selectedPost.author)}
                  disabled={Boolean(followBusyIds[selectedPost.author.id])}
                >
                  {selectedPost.author.is_following ? 'لغو دنبال کردن' : 'دنبال کردن'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
