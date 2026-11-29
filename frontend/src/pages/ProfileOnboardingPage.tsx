import { useEffect, useState } from 'react';
import { IdCard, UserCheck } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { useNavigate } from 'react-router-dom';
import { extractApiErrorMessage } from '../api/client';
import { profileApi } from '../api/profileApi';
import { useAuth } from '../auth/AuthContext';
import { AuthLayout } from '../components/AuthLayout';
import { normalizeIranianNationalCodeClient } from '../components/validation';

interface IdentityFormValues {
  full_name: string;
  national_code: string;
}

export function ProfileOnboardingPage() {
  const { refreshUser } = useAuth();
  const navigate = useNavigate();

  const [isLoadingData, setIsLoadingData] = useState(true);
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<IdentityFormValues>({
    mode: 'onTouched',
    defaultValues: {
      full_name: '',
      national_code: '',
    },
  });

  useEffect(() => {
    let active = true;

    profileApi
      .getProfile()
      .then((profile) => {
        if (!active) return;
        reset({
          full_name: profile.full_name || '',
          national_code: profile.national_code || '',
        });
      })
      .catch((err) => {
        if (active) {
          setServerError(extractApiErrorMessage(err, 'بارگذاری اطلاعات با خطا مواجه شد.'));
        }
      })
      .finally(() => {
        if (active) setIsLoadingData(false);
      });

    return () => {
      active = false;
    };
  }, [reset]);

  async function onSubmit(values: IdentityFormValues) {
    setServerError(null);
    const normalizedCode = normalizeIranianNationalCodeClient(values.national_code);
    if (!normalizedCode) {
      setServerError('کد ملی ۱۰ رقمی معتبر نیست.');
      return;
    }

    try {
      await profileApi.updateProfile({
        full_name: values.full_name.trim(),
        national_code: normalizedCode,
      });
      await refreshUser();
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setServerError(extractApiErrorMessage(err, 'ذخیره اطلاعات هویتی با خطا مواجه شد.'));
    }
  }

  return (
    <AuthLayout
      step={2}
      title="تکمیل مشخصات فردی"
      subtitle="شماره موبایل شما تایید شد. برای ورود به برنامه، نام و نام خانوادگی و کد ملی خود را وارد کنید."
    >
      {serverError && (
        <div className="alert alert-error" role="alert">
          {serverError}
        </div>
      )}

      {isLoadingData ? (
        <div className="loading-card">
          <div className="spinner" aria-hidden="true" />
          <p>در حال آماده‌سازی...</p>
        </div>
      ) : (
        <form className="form-stack" onSubmit={handleSubmit(onSubmit)} noValidate>
          <div className="field">
            <label
              className="field-label"
              htmlFor="onboarding-fullname"
              style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
            >
              <UserCheck size={15} color="var(--primary)" />
              <span>نام و نام خانوادگی *</span>
            </label>
            <input
              id="onboarding-fullname"
              type="text"
              placeholder="مثلاً علی رضایی"
              className={`input ${errors.full_name ? 'input--error' : ''}`}
              {...register('full_name', {
                required: 'وارد کردن نام و نام خانوادگی الزامی است.',
                validate: (val) => val.trim().length >= 3 || 'نام و نام خانوادگی معتبر نیست.',
              })}
            />
            {errors.full_name && <span className="field-error">{errors.full_name.message}</span>}
          </div>

          <div className="field">
            <label
              className="field-label"
              htmlFor="onboarding-national-code"
              style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
            >
              <IdCard size={15} color="var(--primary)" />
              <span>کد ملی (۱۰ رقمی) *</span>
            </label>
            <input
              id="onboarding-national-code"
              type="text"
              inputMode="numeric"
              maxLength={10}
              placeholder="مثلاً 0084575948"
              className={`input input-ltr ${errors.national_code ? 'input--error' : ''}`}
              {...register('national_code', {
                required: 'وارد کردن کد ملی الزامی است.',
                validate: (val) =>
                  normalizeIranianNationalCodeClient(val) !== null ||
                  'کد ملی باید ۱۰ رقم معتبر ایرانی باشد.',
              })}
            />
            {errors.national_code && (
              <span className="field-error">{errors.national_code.message}</span>
            )}
          </div>

          <p className="field-hint" style={{ margin: 0 }}>
            سایر اطلاعات (شهر، تصویر پروفایل و تخصص‌های نیروی کار) پس از ورود در بخش پروفایل قابل تکمیل است.
          </p>

          <button type="submit" className="btn-primary btn-full" disabled={isSubmitting}>
            {isSubmitting ? 'در حال ثبت...' : 'تایید و ورود به برنامه'}
          </button>
        </form>
      )}
    </AuthLayout>
  );
}
