import { useState } from 'react';
import { Phone } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router-dom';
import { extractApiErrorMessage } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { AuthLayout } from '../components/AuthLayout';
import { normalizeIranianPhoneClient } from '../components/validation';

interface RegisterFormValues {
  phone: string;
}

export function RegisterPage() {
  const { register: registerAccount } = useAuth();
  const navigate = useNavigate();
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<RegisterFormValues>({
    mode: 'onTouched',
  });

  async function onSubmit(values: RegisterFormValues) {
    setServerError(null);
    const normalizedPhone = normalizeIranianPhoneClient(values.phone);
    if (!normalizedPhone) {
      setServerError('شماره موبایل معتبر نیست.');
      return;
    }

    try {
      await registerAccount({ phone: normalizedPhone });
      navigate('/verify', { replace: true });
    } catch (err) {
      setServerError(extractApiErrorMessage(err, 'خطا در ارسال کد تایید. لطفاً دوباره تلاش کنید.'));
    }
  }

  return (
    <AuthLayout
      step={1}
      title="ثبت‌نام در پیشکار"
      subtitle="شماره موبایل خود را وارد کنید تا کد تایید پیامک شود. نام کاربری شما کد یا شناسه ملی خواهد بود."
    >
      {serverError && (
        <div className="alert alert-error" role="alert">
          {serverError}
        </div>
      )}

      <form className="form-stack" onSubmit={handleSubmit(onSubmit)} noValidate>
        <div className="field">
          <label
            className="field-label"
            htmlFor="register-phone"
            style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
          >
            <Phone size={15} color="var(--primary)" />
            <span>شماره موبایل *</span>
          </label>
          <input
            id="register-phone"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            placeholder="09123456789"
            className={`input input-ltr ${errors.phone ? 'input--error' : ''}`}
            {...register('phone', {
              required: 'شماره موبایل الزامی است.',
              validate: (val) =>
                normalizeIranianPhoneClient(val) !== null ||
                'شماره موبایل باید با فرمت ایرانی 09xxxxxxxxx باشد.',
            })}
          />
          {errors.phone && <span className="field-error">{errors.phone.message}</span>}
        </div>

        <p className="field-hint" style={{ margin: 0 }}>
          توجه: شماره موبایل واردشده باید در سامانه ملی به نام کد ملی (حقیقی) یا شناسه ملی شرکت
          (حقوقی) شما ثبت شده باشد.
        </p>

        <button type="submit" className="btn-primary btn-full" disabled={isSubmitting}>
          {isSubmitting ? 'در حال ارسال کد تایید...' : 'دریافت کد تایید'}
        </button>
      </form>

      <div className="form-footer">
        قبلاً ثبت‌نام کرده‌اید؟ <Link to="/login">ورود به حساب</Link>
      </div>
    </AuthLayout>
  );
}
