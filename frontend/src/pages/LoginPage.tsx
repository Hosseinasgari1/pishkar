import { useState } from 'react';
import axios from 'axios';
import { useForm } from 'react-hook-form';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { extractApiErrorMessage } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { getNextRequiredRoute } from '../auth/ProtectedRoute';
import { AuthLayout } from '../components/AuthLayout';
import { toAsciiDigits } from '../components/validation';

interface LoginFormValues {
  username: string;
  password: string;
}

export function LoginPage() {
  const { login, setPendingVerification, resendOtp } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [serverError, setServerError] = useState<string | null>(null);

  const rawNext = new URLSearchParams(location.search).get('next') || '';
  const safeNext = rawNext.startsWith('/') && !rawNext.startsWith('//') ? rawNext : '';

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    mode: 'onTouched',
  });

  async function onSubmit(values: LoginFormValues) {
    setServerError(null);
    try {
      const loggedUser = await login({
        username: toAsciiDigits(values.username).trim(),
        password: values.password,
      });
      if (safeNext && loggedUser.is_phone_verified) {
        if (safeNext.startsWith('/develop') && (loggedUser.is_staff || loggedUser.is_superuser)) {
          navigate(safeNext, { replace: true });
          return;
        }
        if (!safeNext.startsWith('/develop') && loggedUser.profile_completed) {
          navigate(safeNext, { replace: true });
          return;
        }
      }
      navigate(getNextRequiredRoute(loggedUser, null, null), { replace: true });
    } catch (err) {
      if (axios.isAxiosError(err) && err.response?.status === 403) {
        const data = err.response.data as { code?: string; phone?: string } | undefined;
        if (data?.code === 'phone_not_verified' && data.phone) {
          setPendingVerification(data.phone, null, null);
          try {
            await resendOtp(data.phone);
          } catch {
            // Cooldown or throttle may apply; still navigate to verify screen
          }
          navigate('/verify', { replace: true });
          return;
        }
      }
      setServerError(extractApiErrorMessage(err, 'کد/شناسه ملی یا رمز عبور اشتباه است.'));
    }
  }

  return (
    <AuthLayout
      title="ورود به پیشکار"
      subtitle="کد ملی (اشخاص حقیقی) یا شناسه ملی شرکت (اشخاص حقوقی) و رمز عبور خود را وارد کنید."
    >
      {serverError && (
        <div className="alert alert-error" role="alert">
          {serverError}
        </div>
      )}

      <form className="form-stack" onSubmit={handleSubmit(onSubmit)} noValidate>
        <div className="field">
          <label className="field-label" htmlFor="login-username">
            کد ملی / شناسه ملی شرکت
          </label>
          <input
            id="login-username"
            type="text"
            autoComplete="username"
            placeholder="کد ملی ۱۰ رقمی یا شناسه ملی ۱۱ رقمی"
            className={`input input-ltr ${errors.username ? 'input--error' : ''}`}
            {...register('username', {
              required: 'وارد کردن کد ملی یا شناسه ملی الزامی است.',
            })}
          />
          {errors.username && <span className="field-error">{errors.username.message}</span>}
        </div>

        <div className="field">
          <label className="field-label" htmlFor="login-password">
            رمز عبور
          </label>
          <input
            id="login-password"
            type="password"
            autoComplete="current-password"
            placeholder="رمز عبور"
            className={`input input-ltr ${errors.password ? 'input--error' : ''}`}
            {...register('password', {
              required: 'رمز عبور الزامی است.',
            })}
          />
          {errors.password && <span className="field-error">{errors.password.message}</span>}
        </div>

        <button type="submit" className="btn-primary btn-full" disabled={isSubmitting}>
          {isSubmitting ? 'در حال ورود...' : 'ورود به حساب'}
        </button>
      </form>

      <div className="form-footer">
        حساب کاربری ندارید؟ <Link to="/register">ثبت‌نام کنید</Link>
      </div>
    </AuthLayout>
  );
}
