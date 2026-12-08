import { useCallback, useEffect, useState } from 'react';
import {
  BadgeCheck,
  Briefcase,
  Compass,
  Flame,
  MapPin,
  ShoppingBag,
  Sparkles,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { extractApiErrorMessage } from '../api/client';
import { profileApi } from '../api/profileApi';
import {
  ExploreJobItem,
  FeedShowcaseItem,
  HomeFeedResponse,
  PublicCreatorSummary,
} from '../api/types';
import { AppShell } from '../components/AppShell';

function formatToman(amount: number | null): string {
  if (typeof amount !== 'number') return 'توافقی';
  return `${amount.toLocaleString('fa-IR')} تومان`;
}

function formatPostDate(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toLocaleDateString('fa-IR', { month: 'long', day: 'numeric' });
}

export function DashboardPage() {
  const [feed, setFeed] = useState<HomeFeedResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [followBusyIds, setFollowBusyIds] = useState<Record<number, boolean>>({});

  const loadFeed = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const data = await profileApi.getHomeFeed();
      setFeed(data);
    } catch (err) {
      setError(extractApiErrorMessage(err, 'بارگذاری فید خانه ناموفق بود.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadFeed();
  }, [loadFeed]);

  const handleToggleFollow = async (creator: PublicCreatorSummary) => {
    if (followBusyIds[creator.id]) return;
    try {
      setFollowBusyIds((prev) => ({ ...prev, [creator.id]: true }));
      const res = await profileApi.toggleFollowWorker(creator.id, !creator.is_following);
      // Reload feed when following changes so stories & posts update immediately
      if (res.is_following) {
        await loadFeed();
      } else {
        setFeed((prev) =>
          prev
            ? {
                ...prev,
                stories: prev.stories.filter((s) => s.id !== creator.id),
                posts: prev.posts.filter((p) => p.author.id !== creator.id),
              }
            : prev
        );
      }
    } catch (err) {
      setError(extractApiErrorMessage(err, 'تغییر وضعیت دنبال‌کردن ناموفق بود.'));
    } finally {
      setFollowBusyIds((prev) => ({ ...prev, [creator.id]: false }));
    }
  };

  const stories = feed?.stories ?? [];
  const suggestedCreators = feed?.suggested_creators ?? [];
  const primaryPosts = feed?.posts ?? [];
  const discoverPosts = feed?.discover_posts ?? [];
  const activePosts = primaryPosts.length > 0 ? primaryPosts : discoverPosts;
  const isShowingDiscover = primaryPosts.length === 0 && discoverPosts.length > 0;
  const relatedProducts = feed?.related_products ?? [];
  const relatedJobs = feed?.related_jobs ?? [];

  const renderProductsCarousel = () =>
    relatedProducts.length > 0 ? (
      <section className="feed-carousel-section" aria-label="محصولات مرتبط">
        <div className="feed-carousel-head">
          <h2>
            <ShoppingBag size={16} />
            <span>محصولات فروشگاهی مرتبط با سوابق شما</span>
          </h2>
          <Link to="/explore" className="feed-carousel-link">
            همه محصولات
          </Link>
        </div>
        <div className="feed-hscroll">
          {relatedProducts.map((product) => (
            <Link
              key={`hprod-${product.id}`}
              to={`/workers/${product.author.id}`}
              className="feed-hprod-card"
            >
              <div className="feed-hprod-thumb">
                {product.image && <img src={product.image} alt={product.title} loading="lazy" />}
              </div>
              <div className="feed-hprod-body">
                <strong>{product.title}</strong>
                <span className="feed-hprod-price">{formatToman(product.price)}</span>
                <small>{product.author.full_name}</small>
              </div>
            </Link>
          ))}
        </div>
      </section>
    ) : null;

  const renderJobsCarousel = () =>
    relatedJobs.length > 0 ? (
      <section className="feed-carousel-section" aria-label="میکروتسک‌های مرتبط">
        <div className="feed-carousel-head">
          <h2>
            <Briefcase size={16} />
            <span>میکروتسک‌های مرتبط با تخصص و سابقه شما</span>
          </h2>
          <Link to="/jobs/search" className="feed-carousel-link">
            مشاهده همه
          </Link>
        </div>
        <div className="feed-hscroll">
          {relatedJobs.map((job: ExploreJobItem) => (
            <Link
              key={`hjob-${job.id}`}
              to={`/jobs/explore/${job.id}`}
              className="feed-hjob-card"
            >
              <div className="explore-job-badges">
                <span className="feed-skill-pill">{job.category.name}</span>
                {job.is_skill_match && <span className="feed-match-pill">پیشنهادی</span>}
                {job.is_urgent && (
                  <span className="feed-urgent-pill">
                    <Flame size={11} /> فوری
                  </span>
                )}
              </div>
              <p className="feed-hjob-desc">{job.description}</p>
              <div className="feed-hjob-meta">
                <span>
                  <MapPin size={12} /> {job.address || 'سراسر شهر'}
                </span>
                <strong>مشاهده و پذیرش</strong>
              </div>
            </Link>
          ))}
        </div>
      </section>
    ) : null;

  const renderPostCard = (post: FeedShowcaseItem) => (
    <article key={`post-${post.id}`} className="feed-post-card">
      <header className="feed-post-header">
        <Link to={`/workers/${post.author.id}`} className="feed-post-author">
          <div className="feed-post-avatar">
            {post.author.avatar ? (
              <img src={post.author.avatar} alt={post.author.full_name} />
            ) : (
              <span>{post.author.full_name.slice(0, 1)}</span>
            )}
          </div>
          <div>
            <div className="feed-post-author-row">
              <strong>{post.author.full_name}</strong>
              {post.author.is_verified && (
                <BadgeCheck size={14} className="verified-icon-inline" />
              )}
            </div>
            <span>{post.author.headline}</span>
          </div>
        </Link>

        {!post.author.is_following ? (
          <button
            type="button"
            className="feed-follow-btn"
            onClick={() => void handleToggleFollow(post.author)}
            disabled={Boolean(followBusyIds[post.author.id])}
          >
            <UserPlus size={14} />
            <span>دنبال کردن</span>
          </button>
        ) : (
          <Link to={`/workers/${post.author.id}`} className="feed-profile-chip">
            پروفایل
          </Link>
        )}
      </header>

      {post.video ? (
        <div className="feed-post-media">
          <video src={post.video} controls style={{ width: '100%', maxHeight: '360px', display: 'block' }} />
        </div>
      ) : (
        post.image && (
          <Link to={`/workers/${post.author.id}`} className="feed-post-media">
            <img src={post.image} alt={post.title} loading="lazy" />
          </Link>
        )
      )}

      <div className="feed-post-footer">
        <p className="feed-post-caption">
          <strong>{post.author.full_name}</strong> {post.title}
        </p>
        <div className="feed-post-meta-row">
          {post.author.skills.slice(0, 2).map((s) => (
            <span key={s.id} className="feed-post-tag">
              #{s.name}
            </span>
          ))}
          <span className="feed-post-date">{formatPostDate(post.created_at)}</span>
        </div>
      </div>
    </article>
  );

  return (
    <AppShell hidePageHeader>
      <div className="feed-shell">
        {error && <div className="alert-error">{error}</div>}

        {/* Instagram-style Stories Strip for Followed Users */}
        <section className="feed-stories-strip" aria-label="استوری دنبال‌شدگان">
          {stories.map((creator) => (
            <Link
              key={`story-${creator.id}`}
              to={`/workers/${creator.id}`}
              className="feed-story-item"
            >
              <div className="feed-story-ring">
                <div className="feed-story-avatar">
                  {creator.avatar ? (
                    <img src={creator.avatar} alt={creator.full_name} />
                  ) : (
                    <span>{creator.full_name.slice(0, 1)}</span>
                  )}
                </div>
              </div>
              <span className="feed-story-name">{creator.full_name}</span>
            </Link>
          ))}

          {suggestedCreators.slice(0, Math.max(0, 8 - stories.length)).map((creator) => (
            <div key={`sug-story-${creator.id}`} className="feed-story-item is-suggested">
              <Link to={`/workers/${creator.id}`} className="feed-story-ring is-subtle">
                <div className="feed-story-avatar">
                  {creator.avatar ? (
                    <img src={creator.avatar} alt={creator.full_name} />
                  ) : (
                    <span>{creator.full_name.slice(0, 1)}</span>
                  )}
                </div>
              </Link>
              <button
                type="button"
                className="feed-story-follow-pill"
                onClick={() => void handleToggleFollow(creator)}
                disabled={Boolean(followBusyIds[creator.id])}
                title={`دنبال کردن ${creator.full_name}`}
              >
                {creator.is_following ? <UserCheck size={10} /> : <UserPlus size={10} />}
                <span>{creator.full_name.split(' ')[0]}</span>
              </button>
            </div>
          ))}

          {stories.length === 0 && suggestedCreators.length === 0 && !loading && (
            <Link to="/explore" className="feed-story-explore-cta">
              <Compass size={18} />
              <span>کشف متخصصین در اکسپلور</span>
            </Link>
          )}
        </section>

        {loading && !feed ? (
          <div className="feed-loading-box">
            <div className="spinner" aria-hidden="true" />
            <p>در حال بارگذاری فید شما...</p>
          </div>
        ) : (
          <div className="feed-stream">
            {isShowingDiscover && (
              <div className="feed-discover-banner">
                <Sparkles size={15} />
                <span>
                  برای دیدن نمونه‌کارهای اختصاصی در خانه، متخصصین مورد علاقه‌تان را از{' '}
                  <Link to="/explore">اکسپلور</Link> دنبال کنید.
                </span>
              </div>
            )}

            {activePosts.length === 0 && (
              <>
                {renderProductsCarousel()}
                {renderJobsCarousel()}
                <div className="feed-empty-card">
                  <Compass size={28} />
                  <strong>هنوز پستی در فید شما نیست</strong>
                  <p>کاربران را دنبال کنید تا نمونه‌کارها و استوری‌هایشان اینجا نمایش داده شود.</p>
                  <Link to="/explore" className="btn-primary">
                    ورود به اکسپلور
                  </Link>
                </div>
              </>
            )}

            {activePosts.map((post, idx) => (
              <div key={`slot-${post.id}`} className="feed-slot">
                {renderPostCard(post)}
                {idx === 0 && renderProductsCarousel()}
                {(idx === 1 || (activePosts.length === 1 && idx === 0)) && renderJobsCarousel()}
              </div>
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}
