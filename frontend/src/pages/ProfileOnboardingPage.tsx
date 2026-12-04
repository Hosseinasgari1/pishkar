import { useEffect, useState } from 'react';
import { Building2, IdCard, UserCheck } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { useNavigate } from 'react-router-dom';
import { extractApiErrorMessage } from '../api/client';
import { profileApi } from '../api/profileApi';
import { PersonType } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { AuthLayout } from '../components/AuthLayout';
import {
  normalizeIranianLegalIdClient,
  normalizeIranianNationalCodeClient,
} from '../components/validation';

interface IdentityFormValues {
  full_name: string;
  national_code: string;
}

export function ProfileOnboardingPage() {
  const { refreshUser } = useAuth();
  const navigate = useNavigate();

  const [isLoadingData, setIsLoadingData] = useState(true);
  const [personType, setPersonType] = useState<PersonType>('natural');
  const [verifiedId, setVerifiedId] = useState<string | null>(null);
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
        const pType: PersonType = profile.person_type === 'legal' ? 'legal' : 'natural';
        setPersonType(pType);
        const existingId =
          pType === 'legal' ? profile.legal_national_id || null : profile.national_code || null;
        setVerifiedId(existingId);
        reset({
          full_name: profile.full_name || '',
          national_code: existingId || '',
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

  const isLegal = personType === 'legal';

  async function onSubmit(values: IdentityFormValues) {
    setServerError(null);

    if (verifiedId) {
      try {
        await profileApi.updateProfile({
          full_name: values.full_name.trim(),
          ...(isLegal ? { company_name: values.full_name.trim() } : {}),
        });
        await refreshUser();
        navigate('/dashboard', { replace: true });
      } catch (err) {
        setServerError(extractApiErrorMessage(err, 'ذخیره مشخصات با خطا مواجه شد.'));
      }
      return;
    }

    const normalizedCode = isLegal
      ? normalizeIranianLegalIdClient(values.national_code)
      : normalizeIranianNationalCodeClient(values.national_code);
    if (!normalizedCode) {
      setServerError(isLegal ? 'شناسه ملی شرکت معتبر نیست.' : 'کد ملی ۱۰ رقمی معتبر نیست.');
      return;
    }

    try {
      await profileApi.updateProfile({
        full_name: values.full_name.trim(),
        ...(isLegal
          ? { legal_national_id: normalizedCode, company_name: values.full_name.trim() }
          : { national_code: normalizedCode }),
      });
      await refreshUser();
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setServerError(extractApiErrorMessage(err, 'ذخیره اطلاعات هویتی با خطا مواجه شد.'));
    }
  }

  return (
    <AuthLayout
      step={3}
      title={isLegal ? 'تکمیل نام شرکت / مجموعه' : 'تکمیل نام و نام خانوادگی'}
      subtitle={
        isLegal
          ? 'شناسه ملی شرکت شما تایید شد. نام رسمی شرکت یا مجموعه را برای نمایش در پروفایل وارد کنید.'
          : 'کد ملی شما تایید شد. برای ورود به برنامه، نام و نام خانوادگی خود را وارد کنید.'
      }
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
              {isLegal ? (
                <Building2 size={15} color="var(--primary)" />
              ) : (
                <UserCheck size={15} color="var(--primary)" />
              )}
              <span>{isLegal ? 'نام شرکت یا مجموعه *' : 'نام و نام خانوادگی *'}</span>
            </label>
            <input
              id="onboarding-fullname"
              type="text"
              placeholder={isLegal ? 'مثلاً شرکت فنی مهندسی پیشکار' : 'مثلاً علی رضایی'}
              className={`input ${errors.full_name ? 'input--error' : ''}`}
              {...register('full_name', {
                required: isLegal
                  ? 'وارد کردن نام شرکت الزامی است.'
                  : 'وارد کردن نام و نام خانوادگی الزامی است.',
                validate: (val) => val.trim().length >= 3 || 'نام واردشده کوتاه‌تر از حد مجاز است.',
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
              <span>
                {isLegal
                  ? 'شناسه ملی شرکت (تاییدشده)'
                  : verifiedId
                    ? 'کد ملی (تاییدشده)'
                    : 'کد ملی (۱۰ رقمی) *'}
              </span>
            </label>
            {verifiedId ? (
              <input
                id="onboarding-national-code"
                type="text"
                dir="ltr"
                value={verifiedId}
                readOnly
                className="input input-ltr"
                style={{ background: '#f8fafc', color: '#475569' }}
              />
            ) : (
              <>
                <input
                  id="onboarding-national-code"
                  type="text"
                  inputMode="numeric"
                  maxLength={isLegal ? 11 : 10}
                  placeholder={isLegal ? 'مثلاً 10100360794' : 'مثلاً 0084575948'}
                  className={`input input-ltr ${errors.national_code ? 'input--error' : ''}`}
                  {...register('national_code', {
                    required: isLegal
                      ? 'وارد کردن شناسه ملی شرکت الزامی است.'
                      : 'وارد کردن کد ملی الزامی است.',
                    validate: (val) =>
                      isLegal
                        ? normalizeIranianLegalIdClient(val) !== null ||
                          'شناسه ملی شرکت باید ۱۱ رقم معتبر باشد.'
                        : normalizeIranianNationalCodeClient(val) !== null ||
                          'کد ملی باید ۱۰ رقم معتبر ایرانی باشد.',
                  })}
                />
                {errors.national_code && (
                  <span className="field-error">{errors.national_code.message}</span>
                )}
              </>
            )}
          </div>

          <p className="field-hint" style={{ margin: 0 }}>
            سایر اطلاعات (شهر، تصویر پروفایل و تخصص‌ها) پس از ورود در بخش پروفایل قابل تکمیل است.
          </p>

          <button type="submit" className="btn-primary btn-full" disabled={isSubmitting}>
            {isSubmitting ? 'در حال ثبت...' : 'تایید و ورود به برنامه'}
          </button>
        </form>
      )}
    </AuthLayout>
  );
}
