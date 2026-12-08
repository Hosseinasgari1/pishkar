import React, { useEffect, useState } from 'react';
import {
  Camera,
  ChevronRight,
  FolderKanban,
  Globe,
  MapPin,
  ShieldCheck,
  ShoppingBag,
  UserCheck,
  X,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { extractApiErrorMessage } from '../api/client';
import { profileApi } from '../api/profileApi';
import { SkillCategoryTree, WorkCaseLocationMode } from '../api/types';
import { AppShell } from '../components/AppShell';
import { LocationPickerCard } from '../components/IranMapPicker';
import { toPersianDigits } from '../components/jalali';
import { toAsciiDigits } from '../components/validation';

type ContentCategory = 'work_case' | 'product';

export function CreateProfileContentPage() {
  const navigate = useNavigate();

  const [category, setCategory] = useState<ContentCategory>('work_case');
  const [skillsTree, setSkillsTree] = useState<SkillCategoryTree[]>([]);

  // Unified Work Case fields
  const [mediaFile, setMediaFile] = useState<File | null>(null);
  const [mediaPreview, setMediaPreview] = useState<string | null>(null);
  const [mediaIsVideo, setMediaIsVideo] = useState(false);
  const [caption, setCaption] = useState('');
  const [skillId, setSkillId] = useState<number | ''>('');
  const [progressPercent, setProgressPercent] = useState(100);
  const [workLocationMode, setWorkLocationMode] = useState<WorkCaseLocationMode>('remote');
  const [lat, setLat] = useState('');
  const [lng, setLng] = useState('');
  const [employerUsername, setEmployerUsername] = useState('');
  const [isPishkarProject, setIsPishkarProject] = useState(false);

  // Store product fields
  const [productTitle, setProductTitle] = useState('');
  const [productPrice, setProductPrice] = useState('');
  const [productDesc, setProductDesc] = useState('');
  const [productImage, setProductImage] = useState<File | null>(null);
  const [productPreview, setProductPreview] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    profileApi
      .getSkills()
      .then((tree) => {
        if (!active) return;
        setSkillsTree(tree);
      })
      .catch(() => {
        // Non-fatal; user can still submit without picking a skill
      });
    return () => {
      active = false;
    };
  }, []);

  const handleCategoryChange = (next: ContentCategory) => {
    setCategory(next);
    setError(null);
  };

  const handleWorkCaseMediaPick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] || null;
    e.target.value = '';
    if (!file) return;
    if (mediaPreview) URL.revokeObjectURL(mediaPreview);
    setMediaFile(file);
    setMediaIsVideo(file.type.startsWith('video/'));
    setMediaPreview(URL.createObjectURL(file));
  };

  const clearWorkCaseMedia = () => {
    if (mediaPreview) URL.revokeObjectURL(mediaPreview);
    setMediaFile(null);
    setMediaPreview(null);
    setMediaIsVideo(false);
  };

  const handleProductImagePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] || null;
    setProductImage(file);
    setProductPreview(file ? URL.createObjectURL(file) : null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (category === 'product') {
      if (!productTitle.trim()) {
        setError('نام محصول را وارد کنید.');
        return;
      }
      if (!productImage) {
        setError('لطفاً تصویر محصول را انتخاب کنید.');
        return;
      }
      let parsedPrice: number | null = null;
      if (productPrice.trim()) {
        const digits = toAsciiDigits(productPrice).replace(/[^\d]/g, '');
        if (!digits) {
          setError('مبلغ وارد شده معتبر نیست.');
          return;
        }
        parsedPrice = Number(digits);
      }

      setSubmitting(true);
      try {
        await profileApi.createPortfolioItem({
          kind: 'product',
          title: productTitle.trim(),
          description: productDesc.trim(),
          image: productImage,
          price: parsedPrice,
        });
        navigate('/profile?tab=product', { replace: true });
      } catch (err) {
        setError(extractApiErrorMessage(err, 'ثبت محصول با خطا مواجه شد.'));
      } finally {
        setSubmitting(false);
      }
      return;
    }

    // Unified Work Case submission
    if (!mediaFile && !caption.trim()) {
      setError('حداقل یک عکس/ویدیو یا توضیحات (کپشن) برای پرونده کاری وارد کنید.');
      return;
    }

    let parsedLat: number | null = null;
    let parsedLng: number | null = null;
    if (workLocationMode === 'map' && (lat.trim() || lng.trim())) {
      const nLat = Number.parseFloat(lat);
      const nLng = Number.parseFloat(lng);
      if (!Number.isFinite(nLat) || !Number.isFinite(nLng)) {
        setError('مختصات انتخاب‌شده روی نقشه معتبر نیست.');
        return;
      }
      parsedLat = nLat;
      parsedLng = nLng;
    }

    setSubmitting(true);
    try {
      await profileApi.createPortfolioItem({
        kind: 'portfolio',
        description: caption.trim(),
        ...(mediaFile && mediaIsVideo ? { video: mediaFile } : mediaFile ? { image: mediaFile } : {}),
        skill_id: skillId ? Number(skillId) : null,
        progress_percent: progressPercent,
        work_location_mode: workLocationMode,
        lat: workLocationMode === 'map' ? parsedLat : null,
        lng: workLocationMode === 'map' ? parsedLng : null,
        employer_username: employerUsername.trim(),
        is_pishkar_project: isPishkarProject,
      });
      navigate('/profile?tab=work_cases', { replace: true });
    } catch (err) {
      setError(extractApiErrorMessage(err, 'ثبت پرونده کار با خطا مواجه شد.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AppShell hideTopBar hidePageHeader>
      <div className="create-content-page">
        <header className="settings-sticky-bar">
          <button
            type="button"
            className="settings-back-btn"
            onClick={() => navigate('/profile')}
          >
            <ChevronRight size={19} />
            <span>بازگشت به پروفایل</span>
          </button>
          <h1 className="settings-page-title">افزودن محتوای پروفایل</h1>
        </header>

        {/* 2 Content Type Selector Cards */}
        <section className="settings-editor-card">
          <h2 className="settings-group-heading">نوع محتوا را انتخاب کنید</h2>
          <div className="content-kind-grid">
            <button
              type="button"
              className={`content-kind-card ${category === 'work_case' ? 'is-selected' : ''}`}
              onClick={() => handleCategoryChange('work_case')}
            >
              <FolderKanban size={22} />
              <strong>پرونده کاری</strong>
              <small>ثبت سابقه و نمونه کار انجام‌شده</small>
            </button>

            <button
              type="button"
              className={`content-kind-card ${category === 'product' ? 'is-selected' : ''}`}
              onClick={() => handleCategoryChange('product')}
            >
              <ShoppingBag size={22} />
              <strong>محصول فروشگاهی</strong>
              <small>کالا یا تجهیزات قابل فروش</small>
            </button>
          </div>
        </section>

        {/* Form Card */}
        <section className="settings-editor-card">
          <form className="form-stack" onSubmit={(e) => void handleSubmit(e)} noValidate>
            {error && <div className="alert-error">{error}</div>}

            {category === 'work_case' ? (
              <>
                {/* ۱: انتخاب فیلم یا عکس از گالری گوشی */}
                <div className="field">
                  <label className="field-label" htmlFor="workcase-media">
                    تصویر یا ویدیوی کار (از گالری)
                  </label>
                  <div className="workcase-media-box">
                    <label htmlFor="workcase-media" className="item-upload-dropzone">
                      {mediaPreview ? (
                        mediaIsVideo ? (
                          <video
                            src={mediaPreview}
                            controls
                            className="item-upload-preview"
                            onClick={(ev) => ev.preventDefault()}
                          />
                        ) : (
                          <img
                            src={mediaPreview}
                            alt="پیش‌نمایش پرونده کاری"
                            className="item-upload-preview"
                          />
                        )
                      ) : (
                        <div className="item-upload-empty">
                          <Camera size={24} />
                          <span>انتخاب فیلم یا عکس از گالری گوشی</span>
                        </div>
                      )}
                    </label>
                    {mediaPreview && (
                      <button
                        type="button"
                        className="workcase-media-clear-btn"
                        onClick={clearWorkCaseMedia}
                        aria-label="حذف فایل انتخاب‌شده"
                      >
                        <X size={15} />
                      </button>
                    )}
                  </div>
                  <input
                    id="workcase-media"
                    type="file"
                    accept="image/jpeg,image/png,image/webp,video/mp4,video/webm"
                    className="sr-only"
                    onChange={handleWorkCaseMediaPick}
                  />
                </div>

                {/* ۲: توضیحات (کپشن) */}
                <div className="field">
                  <label className="field-label" htmlFor="workcase-caption">
                    توضیحات (کپشن)
                  </label>
                  <textarea
                    id="workcase-caption"
                    rows={3}
                    className="input textarea"
                    placeholder="توضیحات، جزئیات اجرا و دستاوردهای این کار را بنویسید..."
                    value={caption}
                    onChange={(e) => setCaption(e.target.value)}
                  />
                </div>

                {/* ۳: دسته‌بندی مهارتی مربوط به کار */}
                <div className="field">
                  <label className="field-label" htmlFor="workcase-skill">
                    دسته‌بندی مهارتی مربوط به کار
                  </label>
                  <select
                    id="workcase-skill"
                    className="input"
                    value={skillId}
                    onChange={(e) => setSkillId(e.target.value ? Number(e.target.value) : '')}
                  >
                    <option value="">انتخاب مهارت مرتبط (اختیاری)</option>
                    {skillsTree.map((group) =>
                      group.children.length > 0 ? (
                        <optgroup key={group.id} label={group.name}>
                          {group.children.map((child) => (
                            <option key={child.id} value={child.id}>
                              {child.name}
                            </option>
                          ))}
                        </optgroup>
                      ) : (
                        <option key={group.id} value={group.id}>
                          {group.name}
                        </option>
                      )
                    )}
                  </select>
                </div>

                {/* ۴: وضعیت کار (Progress درصد پیشرفت) */}
                <div className="field">
                  <div className="workcase-progress-head">
                    <label className="field-label" htmlFor="workcase-progress">
                      وضعیت کار (درصد پیشرفت)
                    </label>
                    <strong className="workcase-progress-value">
                      {toPersianDigits(progressPercent)}٪
                    </strong>
                  </div>
                  <div className="workcase-progress-track" aria-hidden="true">
                    <div
                      className="workcase-progress-fill"
                      style={{ width: `${progressPercent}%` }}
                    />
                  </div>
                  <input
                    id="workcase-progress"
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={progressPercent}
                    onChange={(e) => setProgressPercent(Number(e.target.value))}
                    className="workcase-progress-slider"
                  />
                </div>

                {/* ۵: موقعیت کار (دورکاری یا انتخاب از روی نقشه) */}
                <div className="field">
                  <span className="field-label">موقعیت کار</span>
                  <div className="checkbox-row">
                    <button
                      type="button"
                      className={`chip-option ${workLocationMode === 'remote' ? 'is-checked' : ''}`}
                      onClick={() => {
                        setWorkLocationMode('remote');
                        setLat('');
                        setLng('');
                      }}
                    >
                      <Globe size={14} />
                      <span>دورکاری</span>
                    </button>

                    <button
                      type="button"
                      className={`chip-option ${workLocationMode === 'map' ? 'is-checked' : ''}`}
                      onClick={() => setWorkLocationMode('map')}
                    >
                      <MapPin size={14} />
                      <span>انتخاب از روی نقشه</span>
                    </button>
                  </div>
                </div>

                {workLocationMode === 'map' && (
                  <LocationPickerCard
                    title="موقعیت انجام کار روی نقشه"
                    lat={lat}
                    lng={lng}
                    showAddressInput={false}
                    onLocationChange={(next) => {
                      setLat(next.lat);
                      setLng(next.lng);
                    }}
                  />
                )}

                {/* ۶: کارفرما (آیدی کارفرما اختیاری -> نوتیف تایید برای کارفرما) */}
                <div className="field">
                  <label className="field-label" htmlFor="workcase-employer">
                    کارفرما (اختیاری)
                  </label>
                  <div className="workcase-employer-input-wrap">
                    <UserCheck size={16} className="workcase-employer-icon" />
                    <input
                      id="workcase-employer"
                      dir="ltr"
                      className="input"
                      placeholder="نام کاربری یا آیدی کارفرما (مثلاً: @username)"
                      value={employerUsername}
                      onChange={(e) => setEmployerUsername(e.target.value)}
                    />
                  </div>
                  <span className="field-hint">
                    در صورت وارد کردن آیدی کارفرما، اعلان تایید برای ایشان ارسال می‌شود تا کارفرما بودن این کار را تایید کند.
                  </span>
                </div>

                {/* ۷: چک‌باکس پروژه پیشکار */}
                <div className="field">
                  <label
                    className={`chip-option workcase-pishkar-check ${
                      isPishkarProject ? 'is-checked' : ''
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={isPishkarProject}
                      onChange={(e) => setIsPishkarProject(e.target.checked)}
                    />
                    <ShieldCheck size={16} />
                    <span>پروژه پیشکار (این کار از طریق پلتفرم پیشکار پیدا و انجام شده است)</span>
                  </label>
                </div>

                <button type="submit" className="btn-primary btn-full" disabled={submitting}>
                  <span>{submitting ? 'در حال ثبت...' : 'ثبت پرونده کار'}</span>
                </button>
              </>
            ) : (
              <>
                <div className="field">
                  <label className="field-label" htmlFor="content-title">
                    نام محصول *
                  </label>
                  <input
                    id="content-title"
                    className="input"
                    placeholder="مثلاً: کلید هوشمند لمسی وای‌فای"
                    value={productTitle}
                    onChange={(e) => setProductTitle(e.target.value)}
                  />
                </div>

                <div className="field">
                  <label className="field-label" htmlFor="content-price">
                    قیمت (تومان - اختیاری)
                  </label>
                  <input
                    id="content-price"
                    dir="ltr"
                    className="input"
                    placeholder="مثلاً: 1500000"
                    value={productPrice}
                    onChange={(e) => setProductPrice(e.target.value)}
                  />
                </div>

                <div className="field">
                  <label className="field-label" htmlFor="content-desc">
                    توضیحات (اختیاری)
                  </label>
                  <textarea
                    id="content-desc"
                    rows={3}
                    className="input textarea"
                    placeholder="توضیح کوتاه درباره ویژگی‌ها یا مشخصات محصول..."
                    value={productDesc}
                    onChange={(e) => setProductDesc(e.target.value)}
                  />
                </div>

                <div className="field">
                  <label className="field-label" htmlFor="content-image">
                    تصویر محصول *
                  </label>
                  <label htmlFor="content-image" className="item-upload-dropzone">
                    {productPreview ? (
                      <img src={productPreview} alt="پیش‌نمایش محصول" className="item-upload-preview" />
                    ) : (
                      <div className="item-upload-empty">
                        <Camera size={24} />
                        <span>انتخاب تصویر از گالری</span>
                      </div>
                    )}
                  </label>
                  <input
                    id="content-image"
                    type="file"
                    accept="image/*"
                    className="sr-only"
                    onChange={handleProductImagePick}
                  />
                </div>

                <button type="submit" className="btn-primary btn-full" disabled={submitting}>
                  <span>{submitting ? 'در حال انتشار...' : 'ثبت و انتشار محصول'}</span>
                </button>
              </>
            )}
          </form>
        </section>
      </div>
    </AppShell>
  );
}
