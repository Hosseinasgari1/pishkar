import React from 'react';
import { Navigate } from 'react-router-dom';
import { User } from '../api/types';
import { useAuth } from './AuthContext';

export type RouteStage = 'guest' | 'verify' | 'complete_registration' | 'profile' | 'authenticated';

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
    return <Navigate to={getNextRequiredRoute(null, pendingPhone, registrationToken)} replace />;
  }

  if (!user.is_phone_verified) {
    return <Navigate to="/verify" replace />;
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
