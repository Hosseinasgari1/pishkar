import React from 'react';
import { Navigate } from 'react-router-dom';
import { User } from '../api/types';
import { useAuth } from './AuthContext';

export type RouteStage = 'guest' | 'verify' | 'profile' | 'authenticated';

export function getNextRequiredRoute(user: User | null, pendingPhone: string | null): string {
  if (!user) {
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
  const { user, isBootstrapping, pendingPhone } = useAuth();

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
      return <Navigate to={getNextRequiredRoute(user, pendingPhone)} replace />;
    }
    return children;
  }

  if (stage === 'verify') {
    if (user) {
      if (!user.is_phone_verified) {
        return children;
      }
      return <Navigate to={getNextRequiredRoute(user, pendingPhone)} replace />;
    }
    if (!pendingPhone) {
      return <Navigate to="/login" replace />;
    }
    return children;
  }

  if (!user) {
    return <Navigate to={pendingPhone ? '/verify' : '/login'} replace />;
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
