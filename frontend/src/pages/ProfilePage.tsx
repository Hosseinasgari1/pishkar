import React, { useEffect, useState } from 'react';
import { Camera, X } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { extractApiErrorMessage } from '../api/client';
import { profileApi } from '../api/profileApi';
import { ProfilePayload, SkillCategoryTree } from '../api/types';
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

  // Backward-compatible redirect for links like /profile?tab=worker or ?tab=edit
  useEffect(() => {
    const requestedTab = searchParams.get('tab');
    if (requestedTab === 'worker') {
      navigate('/profile/settings?section=skills', { replace: true });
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
        loadError={loadError}
        onBack={() => navigate(-1)}
        onOpenSettings={() => navigate('/profile/settings')}
        onOpenEdit={(tab) =>
          navigate(`/profile/settings?section=${tab === 'worker' ? 'skills' : 'basic'}`)
        }
        onOpenAddItem={openAddItemModal}
        onDeletePortfolioItem={(id) => void onDeletePortfolioItem(id)}
        deletingItemId={deletingItemId}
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
    </AppShell>
  );
}
