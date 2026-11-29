import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router-dom';
import { extractApiErrorMessage } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { AuthLayout } from '../components/AuthLayout';
import { normalizeIranianPhoneClient } from '../components/validation';

interface RegisterFormValues {
  username: string;
  phone: string;
  password: string;
  confirmPassword: string;
}

export function RegisterPage() {
  const { register: registerAccount } = useAuth();
  const navigate = useNavigate();
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<RegisterFormValues>({
    mode: 'onTouched',
  });

  const passwordValue = watch('password');

  async function onSubmit(values: RegisterFormValues) {
    setServerError(null);
    const normalizedPhone = normalizeIranianPhoneClient(values.phone);
    if (!normalizedPhone) {
      setServerError('شماره موبایل معتبر نیست.');
      return;
    }

    try {
      await registerAccount({
        username: values.username.trim(),
        password: values.password,
        phone: normalizedPhone,
      });
      navigate('/verify', { replace: true });
    } catch (err) {
      setServerError(extractApiErrorMessage(err, 'خطا در ثبت‌نام. لطفاً دوباره تلاش کنید.'));
    }
  }

  return (
    <AuthLayout
      title="ایجاد حساب کاربری"
      subtitle="برای شروع، اطلاعات حساب و شماره موبایل خود را وارد کنید."
    >
      {serverError && (
        <div className="alert alert-error" role="alert">
          {serverError}
        </div>
      )}

      <form className="form-stack" onSubmit={handleSubmit(onSubmit)} noValidate>
        <div className="field">
          <label className="field-label" htmlFor="register-username">
            نام کاربری
          </label>
          <input
            id="register-username"
            type="text"
            autoComplete="username"
            placeholder="مثلاً ali_rezaei"
            className={`input input-ltr ${errors.username ? 'input--error' : ''}`}
            {...register('username', {
              required: 'نام کاربری الزامی است.',
              minLength: { value: 3, message: 'نام کاربری باید حداقل ۳ کاراکتر باشد.' },
              pattern: {
                value: /^[A-Za-z0-9_.-]+$/,
                message: 'فقط حروف انگلیسی، اعداد، نقطه، خط تیره و زیرخط مجاز است.',
              },
            })}
          />
          {errors.username && <span className="field-error">{errors.username.message}</span>}
        </div>

        <div className="field">
          <label className="field-label" htmlFor="register-phone">
            شماره موبایل
          </label>
          <input
            id="register-phone"
            type="tel"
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

        <div className="field">
          <label className="field-label" htmlFor="register-password">
            رمز عبور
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
            تکرار رمز عبور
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
          {isSubmitting ? 'در حال ثبت‌نام...' : 'ثبت‌نام و دریافت کد تایید'}
        </button>
      </form>

      <div className="form-footer">
        قبلاً ثبت‌نام کرده‌اید؟ <Link to="/login">ورود به حساب</Link>
      </div>
    </AuthLayout>
  );
}
