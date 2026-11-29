import { useState } from 'react';
import { Briefcase, Wrench } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { extractApiErrorMessage } from '../api/client';
import { UserRole } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { AuthLayout } from '../components/AuthLayout';

export function RoleOnboardingPage() {
  const { selectRole } = useAuth();
  const navigate = useNavigate();

  const [selectedRole, setSelectedRole] = useState<UserRole | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleConfirm() {
    if (!selectedRole || isSubmitting) {
      return;
    }

    setIsSubmitting(true);
    setError(null);
    try {
      await selectRole(selectedRole);
      navigate('/onboarding/profile', { replace: true });
    } catch (err) {
      setError(extractApiErrorMessage(err, 'ثبت نقش کاربری با خطا مواجه شد.'));
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <AuthLayout
      wide
      step={2}
      title="نقش خود را انتخاب کنید"
      subtitle="این انتخاب فقط یک بار انجام می‌شود و مسیر تجربه شما در پیشکار را مشخص می‌کند."
    >
      {error && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}

      <div className="role-grid">
        <button
          type="button"
          className={`role-card ${selectedRole === 'employer' ? 'is-selected' : ''}`}
          onClick={() => setSelectedRole('employer')}
        >
          <span className="role-card-icon">
            <Briefcase size={24} />
          </span>
          <span className="role-card-title">کارفرما</span>
          <span className="role-card-desc">
            درخواست کار ثبت کنید، وضعیت انجام کار را دنبال کنید و به نیروی متخصص متصل شوید.
          </span>
        </button>

        <button
          type="button"
          className={`role-card ${selectedRole === 'worker' ? 'is-selected' : ''}`}
          onClick={() => setSelectedRole('worker')}
        >
          <span className="role-card-icon">
            <Wrench size={24} />
          </span>
          <span className="role-card-title">نیروی کار</span>
          <span className="role-card-desc">
            مهارت‌ها و نحوه همکاری (حضوری یا دورکاری) خود را ثبت کنید و درخواست‌های مرتبط بگیرید.
          </span>
        </button>
      </div>

      <button
        type="button"
        className="btn-primary btn-full"
        disabled={!selectedRole || isSubmitting}
        onClick={() => void handleConfirm()}
      >
        {isSubmitting ? 'در حال ثبت نقش...' : 'ادامه و تکمیل پروفایل'}
      </button>
    </AuthLayout>
  );
}
