import React from 'react';
import { LogOut, ShieldCheck } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';

interface AuthLayoutProps {
  title: string;
  subtitle?: string;
  wide?: boolean;
  step?: 1 | 2 | 3;
  children: React.ReactNode;
}

const STEPS = [
  { num: 1, label: 'تایید موبایل' },
  { num: 2, label: 'احراز هویت و رمز' },
  { num: 3, label: 'تکمیل پروفایل' },
] as const;

export function AuthLayout({ title, subtitle, wide = false, step, children }: AuthLayoutProps) {
  const { user, logout } = useAuth();

  return (
    <div className="page-shell">
      <div className={`auth-card ${wide ? 'auth-card--wide' : ''}`}>
        <div className="brand-bar">
          <div className="brand-title">
            <span className="brand-badge">
              <ShieldCheck size={20} />
            </span>
            <div>
              <span className="brand-name">پیشکار</span>
              <span className="brand-tag">ثبت درخواست کار و دریافت پروژه</span>
            </div>
          </div>

          {user && (
            <button
              type="button"
              className="btn-ghost btn-sm"
              onClick={() => void logout()}
              title="خروج از حساب"
            >
              <LogOut size={16} />
              <span>خروج</span>
            </button>
          )}
        </div>

        {step && (
          <nav
            className="stepper"
            style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}
            aria-label="مراحل راه‌اندازی حساب"
          >
            {STEPS.map((item) => {
              const isDone = item.num < step;
              const isActive = item.num === step;
              return (
                <div
                  key={item.num}
                  className={`stepper-item ${isActive ? 'is-active' : ''} ${
                    isDone ? 'is-done' : ''
                  }`}
                >
                  <span className="stepper-num">{item.num}</span>
                  <span className="stepper-label">{item.label}</span>
                </div>
              );
            })}
          </nav>
        )}

        <header className="card-header">
          <h1>{title}</h1>
          {subtitle && <p className="card-subtitle">{subtitle}</p>}
        </header>

        {children}
      </div>
    </div>
  );
}
