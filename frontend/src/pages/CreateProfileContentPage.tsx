import React, { useState } from 'react';
import {
  Briefcase,
  Camera,
  ChevronRight,
  FileText,
  FolderKanban,
  ShoppingBag,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { extractApiErrorMessage } from '../api/client';
import { profileApi } from '../api/profileApi';
import { AppShell } from '../components/AppShell';
import { toAsciiDigits } from '../components/validation';

type ContentCategory = 'product' | 'work_case' | 'blog';
type WorkCaseKind = 'portfolio' | 'experience';

export function CreateProfileContentPage() {
  const navigate = useNavigate();

  const [category, setCategory] = useState<ContentCategory>('work_case');
  const [workCaseKind, setWorkCaseKind] = useState<WorkCaseKind>('portfolio');

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [price, setPrice] = useState('');
  const [organization, setOrganization] = useState('');
  const [period, setPeriod] = useState('');
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleCategoryChange = (next: ContentCategory) => {
    setCategory(next);
    setError(null);
  };

  const handleImagePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] || null;
    setImageFile(file);
    setImagePreview(file ? URL.createObjectURL(file) : null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!title.trim()) {
      setError('عنوان را وارد کنید.');
      return;
    }

    if (category === 'product') {
      if (!imageFile) {
        setError('لطفاً تصویر محصول را انتخاب کنید.');
        return;
      }
      let parsedPrice: number | null = null;
      if (price.trim()) {
        const digits = toAsciiDigits(price).replace(/[^\d]/g, '');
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
          title: title.trim(),
          description: description.trim(),
          image: imageFile,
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

    if (category === 'blog') {
      if (!description.trim()) {
        setError('متن مطلب را وارد کنید.');
        return;
      }
      setSubmitting(true);
      try {
        await profileApi.createPortfolioItem({
          kind: 'blog',
          title: title.trim(),
          description: description.trim(),
          image: imageFile,
        });
        navigate('/profile?tab=blog', { replace: true });
      } catch (err) {
        setError(extractApiErrorMessage(err, 'انتشار مطلب با خطا مواجه شد.'));
      } finally {
        setSubmitting(false);
      }
      return;
    }

    // Work Case -> portfolio sample or work experience
    if (workCaseKind === 'portfolio') {
      if (!imageFile) {
        setError('برای ثبت نمونه‌کار تصویری، انتخاب تصویر الزامی است.');
        return;
      }
      setSubmitting(true);
      try {
        await profileApi.createPortfolioItem({
          kind: 'portfolio',
          title: title.trim(),
          description: description.trim(),
          image: imageFile,
        });
        navigate('/profile?tab=work_cases', { replace: true });
      } catch (err) {
        setError(extractApiErrorMessage(err, 'ثبت نمونه‌کار با خطا مواجه شد.'));
      } finally {
        setSubmitting(false);
      }
      return;
    }

    setSubmitting(true);
    try {
      await profileApi.createCredential({
        kind: 'experience',
        title: title.trim(),
        organization: organization.trim(),
        period: period.trim(),
        description: description.trim(),
        document_image: imageFile,
      });
      navigate('/profile?tab=work_cases', { replace: true });
    } catch (err) {
      setError(extractApiErrorMessage(err, 'ثبت سابقه کاری با خطا مواجه شد.'));
    } finally {
      setSubmitting(false);
    }
  };

  const isExperience = category === 'work_case' && workCaseKind === 'experience';
  const isImageRequired =
    category === 'product' || (category === 'work_case' && workCaseKind === 'portfolio');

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

        {/* 3 Content Type Selector Cards */}
        <section className="settings-editor-card">
          <h2 className="settings-group-heading">نوع محتوا را انتخاب کنید</h2>
          <div className="content-kind-grid">
            <button
              type="button"
              className={`content-kind-card ${category === 'product' ? 'is-selected' : ''}`}
              onClick={() => handleCategoryChange('product')}
            >
              <ShoppingBag size={22} />
              <strong>محصول فروشگاهی</strong>
              <small>کالا یا تجهیزات قابل فروش</small>
            </button>

            <button
              type="button"
              className={`content-kind-card ${category === 'work_case' ? 'is-selected' : ''}`}
              onClick={() => handleCategoryChange('work_case')}
            >
              <FolderKanban size={22} />
              <strong>پرونده کاری</strong>
              <small>نمونه‌کار یا سابقه کاری</small>
            </button>

            <button
              type="button"
              className={`content-kind-card ${category === 'blog' ? 'is-selected' : ''}`}
              onClick={() => handleCategoryChange('blog')}
            >
              <FileText size={22} />
              <strong>مطلب (وبلاگ)</strong>
              <small>مقاله، تجربه یا آموزش</small>
            </button>
          </div>
        </section>

        {/* Dynamic Form */}
        <section className="settings-editor-card">
          <form className="form-stack" onSubmit={(e) => void handleSubmit(e)} noValidate>
            {category === 'work_case' && (
              <div className="tabs">
                <button
                  type="button"
                  className={`tab-btn ${workCaseKind === 'portfolio' ? 'is-active' : ''}`}
                  onClick={() => {
                    setWorkCaseKind('portfolio');
                    setError(null);
                  }}
                >
                  نمونه‌کار تصویری
                </button>
                <button
                  type="button"
                  className={`tab-btn ${workCaseKind === 'experience' ? 'is-active' : ''}`}
                  onClick={() => {
                    setWorkCaseKind('experience');
                    setError(null);
                  }}
                >
                  سابقه کاری
                </button>
              </div>
            )}

            {error && <div className="alert-error">{error}</div>}

            <div className="field">
              <label className="field-label" htmlFor="content-title">
                {category === 'product'
                  ? 'نام محصول *'
                  : category === 'blog'
                    ? 'عنوان مطلب *'
                    : isExperience
                      ? 'عنوان شغلی / پروژه *'
                      : 'عنوان نمونه‌کار *'}
              </label>
              <input
                id="content-title"
                className="input"
                placeholder={
                  category === 'product'
                    ? 'مثلاً: کلید هوشمند لمسی وای‌فای'
                    : category === 'blog'
                      ? 'مثلاً: ۵ نکته مهم در نگهداری تاسیسات ساختمان'
                      : isExperience
                        ? 'مثلاً: تکنسین ارشد تاسیسات برج سپهر'
                        : 'مثلاً: طراحی و اجرای تابلو برق سه فاز'
                }
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>

            {category === 'product' && (
              <div className="field">
                <label className="field-label" htmlFor="content-price">
                  قیمت (تومان - اختیاری)
                </label>
                <input
                  id="content-price"
                  dir="ltr"
                  className="input"
                  placeholder="مثلاً: 1500000"
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                />
              </div>
            )}

            {isExperience && (
              <div className="form-grid-2">
                <div className="field">
                  <label className="field-label" htmlFor="content-org">
                    کارفرما یا مجموعه (اختیاری)
                  </label>
                  <input
                    id="content-org"
                    className="input"
                    placeholder="مثلاً: شرکت سازه‌گستر"
                    value={organization}
                    onChange={(e) => setOrganization(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label className="field-label" htmlFor="content-period">
                    بازه زمانی (اختیاری)
                  </label>
                  <input
                    id="content-period"
                    className="input"
                    placeholder="مثلاً: ۱۴۰۱ تا ۱۴۰۳"
                    value={period}
                    onChange={(e) => setPeriod(e.target.value)}
                  />
                </div>
              </div>
            )}

            <div className="field">
              <label className="field-label" htmlFor="content-desc">
                {category === 'blog' ? 'متن مطلب *' : 'توضیحات (اختیاری)'}
              </label>
              <textarea
                id="content-desc"
                rows={category === 'blog' ? 6 : 3}
                className="input textarea"
                placeholder={
                  category === 'blog'
                    ? 'متن کامل مقاله، راهنما یا یادداشت تخصصی خود را بنویسید...'
                    : 'توضیح کوتاه درباره ویژگی‌ها یا جزئیات انجام کار...'
                }
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>

            <div className="field">
              <label className="field-label" htmlFor="content-image">
                {isImageRequired ? 'تصویر *' : 'تصویر شاخص (اختیاری)'}
              </label>
              <label htmlFor="content-image" className="item-upload-dropzone">
                {imagePreview ? (
                  <img src={imagePreview} alt="پیش‌نمایش تصویر" className="item-upload-preview" />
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
                onChange={handleImagePick}
              />
            </div>

            <button type="submit" className="btn-primary btn-full" disabled={submitting}>
              {isExperience && <Briefcase size={15} />}
              <span>{submitting ? 'در حال انتشار...' : 'ثبت و انتشار در پروفایل'}</span>
            </button>
          </form>
        </section>
      </div>
    </AppShell>
  );
}
