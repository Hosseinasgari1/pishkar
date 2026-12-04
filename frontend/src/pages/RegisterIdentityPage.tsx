import { useState } from 'react';
import { Building2, IdCard, Lock, ShieldCheck, User as UserIcon } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router-dom';
import { extractApiErrorMessage } from '../api/client';
import { PersonType } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { getNextRequiredRoute } from '../auth/ProtectedRoute';
import { AuthLayout } from '../components/AuthLayout';
import {
  normalizeIranianLegalIdClient,
  normalizeIranianNationalCodeClient,
} from '../components/validation';

interface IdentityStepFormValues {
  national_id: string;
  password: string;
  confirmPassword: string;
}

export function RegisterIdentityPage() {
  const { pendingPhone, completeRegistration, setPendingVerification } = useAuth();
  const navigate = useNavigate();

  const [personType, setPersonType] = useState<PersonType>('natural');
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    watch,
    clearErrors,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<IdentityStepFormValues>({
    mode: 'onTouched',
  });

  const passwordValue = watch('password');
  const isLegal = personType === 'legal';

  function handleSwitchPersonType(nextType: PersonType) {
    if (nextType === personType) return;
    setPersonType(nextType);
    setValue('national_id', '');
    clearErrors('national_id');
    setServerError(null);
  }

  async function onSubmit(values: IdentityStepFormValues) {
    setServerError(null);

    const normalizedId = isLegal
      ? normalizeIranianLegalIdClient(values.national_id)
      : normalizeIranianNationalCodeClient(values.national_id);

    if (!normalizedId) {
      setServerError(
        isLegal ? 'شناسه ملی شرکت باید ۱۱ رقم معتبر باشد.' : 'کد ملی باید ۱۰ رقم معتبر ایرانی باشد.'
      );
      return;
    }

    try {
      const createdUser = await completeRegistration({
        person_type: personType,
        national_id: normalizedId,
        password: values.password,
      });
      navigate(getNextRequiredRoute(createdUser, null, null), { replace: true });
    } catch (err) {
      setServerError(extractApiErrorMessage(err, 'تکمیل ثبت‌نام با خطا مواجه شد.'));
    }
  }

  return (
    <AuthLayout
      step={2}
      title="احراز هویت و رمز عبور"
      subtitle={
        pendingPhone
          ? `شماره ${pendingPhone} تایید شد. نوع شخص، شناسه ملی و رمز عبور خود را ثبت کنید.`
          : 'نوع شخص، کد/شناسه ملی و رمز عبور خود را ثبت کنید.'
      }
    >
      {serverError && (
        <div className="alert alert-error" role="alert">
          {serverError}
        </div>
      )}

      <form className="form-stack" onSubmit={handleSubmit(onSubmit)} noValidate>
        <div className="field">
          <span className="field-label">نوع شخصیت *</span>
          <div className="segmented-control" role="radiogroup" aria-label="نوع شخصیت">
            <button
              type="button"
              role="radio"
              aria-checked={!isLegal}
              className={`segmented-btn ${!isLegal ? 'is-active' : ''}`}
              onClick={() => handleSwitchPersonType('natural')}
            >
              <UserIcon size={16} />
              <span>شخص حقیقی</span>
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={isLegal}
              className={`segmented-btn ${isLegal ? 'is-active' : ''}`}
              onClick={() => handleSwitchPersonType('legal')}
            >
              <Building2 size={16} />
              <span>شخص حقوقی (شرکت)</span>
            </button>
          </div>
        </div>

        <div className="field">
          <label
            className="field-label"
            htmlFor="register-national-id"
            style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
          >
            <IdCard size={15} color="var(--primary)" />
            <span>{isLegal ? 'شناسه ملی شرکت (۱۱ رقمی) *' : 'کد ملی (۱۰ رقمی) *'}</span>
          </label>
          <input
            id="register-national-id"
            type="text"
            inputMode="numeric"
            maxLength={isLegal ? 11 : 10}
            placeholder={isLegal ? 'مثلاً 10100360794' : 'مثلاً 0084575948'}
            className={`input input-ltr ${errors.national_id ? 'input--error' : ''}`}
            {...register('national_id', {
              required: isLegal ? 'وارد کردن شناسه ملی شرکت الزامی است.' : 'وارد کردن کد ملی الزامی است.',
              validate: (val) =>
                isLegal
                  ? normalizeIranianLegalIdClient(val) !== null ||
                    'شناسه ملی شرکت باید ۱۱ رقم معتبر باشد.'
                  : normalizeIranianNationalCodeClient(val) !== null ||
                    'کد ملی باید ۱۰ رقم معتبر ایرانی باشد.',
            })}
          />
          {errors.national_id && (
            <span className="field-error">{errors.national_id.message}</span>
          )}
          <span className="field-hint">
            <ShieldCheck size={13} style={{ verticalAlign: 'middle', marginLeft: '0.25rem' }} />
            نام کاربری شما برای ورود، همین {isLegal ? 'شناسه ملی شرکت' : 'کد ملی'} خواهد بود و
            مالکیت شماره موبایل در سامانه ملی بررسی می‌شود.
          </span>
        </div>

        <div className="field">
          <label
            className="field-label"
            htmlFor="register-password"
            style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
          >
            <Lock size={15} color="var(--primary)" />
            <span>رمز عبور *</span>
          </label>
          <input
            id="register-password"
            type="password"
            autoComplete="new-password"
            placeholder="حداقل ۸ کاراکتر"
            className={`input input-ltr ${errors.password ? 'input--error' : ''}`}
            {...register('password', {
              required: 'رمز عبور الزامی است.',
              minLength: { value: 8, message: 'رمز عبور باید حداقل ۸ کاراکتر باشد.' },
            })}
          />
          {errors.password && <span className="field-error">{errors.password.message}</span>}
        </div>

        <div className="field">
          <label className="field-label" htmlFor="register-confirm-password">
            تکرار رمز عبور *
          </label>
          <input
            id="register-confirm-password"
            type="password"
            autoComplete="new-password"
            placeholder="تکرار رمز عبور"
            className={`input input-ltr ${errors.confirmPassword ? 'input--error' : ''}`}
            {...register('confirmPassword', {
              required: 'تکرار رمز عبور الزامی است.',
              validate: (val) => val === passwordValue || 'رمز عبور و تکرار آن یکسان نیستند.',
            })}
          />
          {errors.confirmPassword && (
            <span className="field-error">{errors.confirmPassword.message}</span>
          )}
        </div>

        <button type="submit" className="btn-primary btn-full" disabled={isSubmitting}>
          {isSubmitting ? 'در حال بررسی در سامانه ملی و ثبت‌نام...' : 'تکمیل ثبت‌نام و ورود'}
        </button>
      </form>

      <div className="form-footer">
        <Link
          to="/register"
          onClick={() => {
            setPendingVerification(null, null, null);
          }}
        >
          شروع مجدد با شماره موبایل دیگر
        </Link>
      </div>
    </AuthLayout>
  );
}
