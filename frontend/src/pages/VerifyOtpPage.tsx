import { useEffect, useState } from 'react';
import axios from 'axios';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router-dom';
import { extractApiErrorMessage } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { getNextRequiredRoute } from '../auth/ProtectedRoute';
import { AuthLayout } from '../components/AuthLayout';
import { DevCodeBox } from '../components/DevCodeBox';
import { toAsciiDigits } from '../components/validation';

interface VerifyFormValues {
  code: string;
}

export function VerifyOtpPage() {
  const { user, pendingPhone, devCode, verifyOtp, resendOtp, setPendingVerification } = useAuth();
  const navigate = useNavigate();

  const targetPhone = pendingPhone || user?.phone || '';
  const [countdown, setCountdown] = useState(60);
  const [isResending, setIsResending] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<VerifyFormValues>({
    mode: 'onTouched',
  });

  useEffect(() => {
    if (countdown <= 0) {
      return;
    }
    const timer = window.setInterval(() => {
      setCountdown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [countdown]);

  async function onSubmit(values: VerifyFormValues) {
    if (!targetPhone) {
      setServerError('شماره موبایل یافت نشد. لطفاً دوباره ثبت‌نام یا ورود کنید.');
      return;
    }

    setServerError(null);
    setStatusMessage(null);
    const cleanedCode = toAsciiDigits(values.code).trim();

    try {
      const result = await verifyOtp({ phone: targetPhone, code: cleanedCode });
      if (result.nextStep === 'complete_registration') {
        navigate('/register/identity', { replace: true });
        return;
      }
      navigate(getNextRequiredRoute(result.user, null, null), { replace: true });
    } catch (err) {
      setServerError(extractApiErrorMessage(err, 'کد تایید نامعتبر یا منقضی است.'));
    }
  }

  async function handleResend() {
    if (!targetPhone || countdown > 0 || isResending) {
      return;
    }

    setIsResending(true);
    setServerError(null);
    setStatusMessage(null);

    try {
      const response = await resendOtp(targetPhone);
      setCountdown(response.resend_after || 60);
      setStatusMessage('کد تایید جدید ارسال شد.');
    } catch (err) {
      if (axios.isAxiosError(err)) {
        const retryAfter = (err.response?.data as { retry_after?: number } | undefined)
          ?.retry_after;
        if (typeof retryAfter === 'number' && retryAfter > 0) {
          setCountdown(retryAfter);
        }
      }
      setServerError(extractApiErrorMessage(err, 'ارسال مجدد کد با خطا مواجه شد.'));
    } finally {
      setIsResending(false);
    }
  }

  return (
    <AuthLayout
      step={1}
      title="تایید شماره موبایل"
      subtitle={`کد ۶ رقمی ارسال‌شده به شماره ${targetPhone} را وارد کنید.`}
    >
      <DevCodeBox
        code={devCode}
        onUseCode={(code) => setValue('code', code, { shouldValidate: true })}
      />

      {serverError && (
        <div className="alert alert-error" role="alert">
          {serverError}
        </div>
      )}

      {statusMessage && (
        <div className="alert alert-success" role="status">
          {statusMessage}
        </div>
      )}

      <form className="form-stack" onSubmit={handleSubmit(onSubmit)} noValidate>
        <div className="field">
          <label className="field-label" htmlFor="verify-code">
            کد تایید ۶ رقمی
          </label>
          <input
            id="verify-code"
            type="text"
            inputMode="numeric"
            maxLength={6}
            placeholder="------"
            className={`input otp-input ${errors.code ? 'input--error' : ''}`}
            {...register('code', {
              required: 'وارد کردن کد تایید الزامی است.',
              validate: (val) =>
                /^\d{6}$/.test(toAsciiDigits(val).trim()) || 'کد تایید باید دقیقاً ۶ رقم باشد.',
            })}
          />
          {errors.code && <span className="field-error">{errors.code.message}</span>}
        </div>

        <button type="submit" className="btn-primary btn-full" disabled={isSubmitting}>
          {isSubmitting ? 'در حال بررسی...' : 'تایید شماره موبایل'}
        </button>

        <button
          type="button"
          className="btn-secondary btn-full"
          disabled={countdown > 0 || isResending}
          onClick={() => void handleResend()}
        >
          {isResending
            ? 'در حال ارسال مجدد...'
            : countdown > 0
              ? `ارسال مجدد کد تا ${countdown} ثانیه دیگر`
              : 'ارسال مجدد کد تایید'}
        </button>
      </form>

      <div className="form-footer">
        <Link
          to="/register"
          onClick={() => {
            setPendingVerification(null, null, null);
          }}
        >
          تغییر شماره موبایل یا بازگشت به ثبت‌نام
        </Link>
      </div>
    </AuthLayout>
  );
}
