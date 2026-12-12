import React from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { User } from '../api/types';
import { useAuth } from './AuthContext';

export type RouteStage =
  | 'guest'
  | 'verify'
  | 'complete_registration'
  | 'profile'
  | 'authenticated'
  | 'staff';

export function getNextRequiredRoute(
  user: User | null,
  pendingPhone: string | null,
  registrationToken?: string | null
): string {
  if (!user) {
    if (registrationToken) return '/register/identity';
    return pendingPhone ? '/verify' : '/login';
  }
  if (!user.is_phone_verified) {
    return '/verify';
  }
  if (!user.profile_completed) {
    return '/onboarding/profile';
  }
  return '/dashboard';
}

export function ProtectedRoute({
  stage,
  children,
}: {
  stage: RouteStage;
  children: React.ReactElement;
}) {
  const { user, isBootstrapping, pendingPhone, registrationToken } = useAuth();
  const location = useLocation();

  if (isBootstrapping) {
    return (
      <div className="page-shell">
        <div className="auth-card loading-card">
          <div className="spinner" aria-hidden="true" />
          <p>در حال بررسی وضعیت نشست کاربری...</p>
        </div>
      </div>
    );
  }

  if (stage === 'guest') {
    if (user) {
      return <Navigate to={getNextRequiredRoute(user, pendingPhone, registrationToken)} replace />;
    }
    return children;
  }

  if (stage === 'verify') {
    if (user) {
      if (!user.is_phone_verified) {
        return children;
      }
      return <Navigate to={getNextRequiredRoute(user, pendingPhone, registrationToken)} replace />;
    }
    if (registrationToken) {
      return <Navigate to="/register/identity" replace />;
    }
    if (!pendingPhone) {
      return <Navigate to="/login" replace />;
    }
    return children;
  }

  if (stage === 'complete_registration') {
    if (user) {
      return <Navigate to={getNextRequiredRoute(user, pendingPhone, registrationToken)} replace />;
    }
    if (!registrationToken) {
      return <Navigate to={pendingPhone ? '/verify' : '/register'} replace />;
    }
    return children;
  }

  if (!user) {
    if (stage === 'staff') {
      const next = encodeURIComponent(`${location.pathname}${location.search}`);
      return <Navigate to={`/login?next=${next}`} replace />;
    }
    return <Navigate to={getNextRequiredRoute(null, pendingPhone, registrationToken)} replace />;
  }

  if (!user.is_phone_verified) {
    return <Navigate to="/verify" replace />;
  }

  if (stage === 'staff') {
    if (!user.is_staff && !user.is_superuser) {
      return (
        <div className="page-shell">
          <div className="auth-card loading-card">
            <h2>عدم دسترسی به بخش توسعه</h2>
            <p>صفحه <code>/develop</code> فقط برای مدیران سیستم (staff / superuser) فعال است.</p>
            <Link to="/dashboard" className="btn-primary">
              بازگشت به داشبورد
            </Link>
          </div>
        </div>
      );
    }
    return children;
  }

  if (stage === 'profile') {
    if (user.profile_completed) {
      return <Navigate to="/dashboard" replace />;
    }
    return children;
  }

  if (stage === 'authenticated') {
    if (!user.profile_completed) {
      return <Navigate to="/onboarding/profile" replace />;
    }
    return children;
  }

  return children;
}
