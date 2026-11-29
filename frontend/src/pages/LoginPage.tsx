import { useState } from 'react';
import axios from 'axios';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router-dom';
import { extractApiErrorMessage } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { getNextRequiredRoute } from '../auth/ProtectedRoute';
import { AuthLayout } from '../components/AuthLayout';

interface LoginFormValues {
  username: string;
  password: string;
}

export function LoginPage() {
  const { login, setPendingVerification, resendOtp } = useAuth();
  const navigate = useNavigate();
  const [serverError, setServerError] = useState<string | null>(null);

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
        username: values.username.trim(),
        password: values.password,
      });
      navigate(getNextRequiredRoute(loggedUser, null), { replace: true });
    } catch (err) {
      if (axios.isAxiosError(err) && err.response?.status === 403) {
        const data = err.response.data as { code?: string; phone?: string } | undefined;
        if (data?.code === 'phone_not_verified' && data.phone) {
          setPendingVerification(data.phone, null);
          try {
            await resendOtp(data.phone);
          } catch {
            // Cooldown or throttle may apply; still navigate to verify screen
          }
          navigate('/verify', { replace: true });
          return;
        }
      }
      setServerError(extractApiErrorMessage(err, 'نام کاربری یا رمز عبور اشتباه است.'));
    }
  }

  return (
    <AuthLayout
      title="ورود به پیشکار"
      subtitle="نام کاربری و رمز عبور خود را وارد کنید."
    >
      {serverError && (
        <div className="alert alert-error" role="alert">
          {serverError}
        </div>
      )}

      <form className="form-stack" onSubmit={handleSubmit(onSubmit)} noValidate>
        <div className="field">
          <label className="field-label" htmlFor="login-username">
            نام کاربری
          </label>
          <input
            id="login-username"
            type="text"
            autoComplete="username"
            placeholder="نام کاربری"
            className={`input input-ltr ${errors.username ? 'input--error' : ''}`}
            {...register('username', {
              required: 'نام کاربری الزامی است.',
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
