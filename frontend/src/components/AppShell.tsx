import React, { useEffect, useState } from 'react';
import {
  Compass,
  Download,
  Home,
  MessageSquare,
  Plus,
  ShieldCheck,
  User as UserIcon,
  Wallet,
} from 'lucide-react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { chatApi } from '../api/chatApi';
import { createReconnectingWebSocket } from '../api/chatWs';
import { jobsApi } from '../api/jobsApi';
import { profileApi } from '../api/profileApi';
import { useAuth } from '../auth/AuthContext';
import { usePwaInstall } from '../auth/usePwaInstall';

interface AppShellProps {
  title?: string;
  subtitle?: string;
  headerAction?: React.ReactNode;
  hideTopBar?: boolean;
  hideTopBarActions?: boolean;
  hidePageHeader?: boolean;
  flush?: boolean;
  children: React.ReactNode;
}

export function AppShell({
  title,
  subtitle,
  headerAction,
  hideTopBar = false,
  hideTopBarActions = false,
  hidePageHeader = false,
  flush = false,
  children,
}: AppShellProps) {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const { canInstall, triggerInstall } = usePwaInstall();

  const [workerPendingCount, setWorkerPendingCount] = useState(0);
  const [employerActionCount, setEmployerActionCount] = useState(0);
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const [verificationPendingCount, setVerificationPendingCount] = useState(0);

  useEffect(() => {
    let active = true;

    async function refreshBadges() {
      try {
        const [
          inbox,
          list,
          unread,
          verifications,
          workCases,
          colleagueReqs,
          colleagueOffers,
          companyInvites,
        ] = await Promise.all([
          jobsApi.getInvites(),
          jobsApi.listRequests(),
          chatApi.getUnreadCount().catch(() => ({ unread_count: 0 })),
          profileApi.getIncomingVerifications().catch(() => ({ pending_count: 0, results: [] })),
          profileApi
            .getIncomingWorkCaseConfirmations()
            .catch(() => ({ pending_count: 0, results: [] })),
          profileApi.getColleagueRequests().catch(() => ({ pending_count: 0, results: [] })),
          profileApi.getColleagueOffers().catch(() => ({ pending_count: 0, results: [] })),
          chatApi
            .listVirtualCompanyInvitations()
            .catch(() => ({ pending_count: 0, results: [] })),
        ]);
        if (!active) return;
        setWorkerPendingCount(inbox.pending_count);
        setEmployerActionCount(
          list.filter((item) => item.status === 'searching' && item.accepted_count > 0).length
        );
        setUnreadChatCount(unread.unread_count);
        setVerificationPendingCount(
          (verifications.pending_count || 0) +
            (workCases.pending_count || 0) +
            (colleagueReqs.pending_count || 0) +
            (colleagueOffers.pending_count || 0) +
            (companyInvites.pending_count || 0)
        );
      } catch {
        // Silent fallback on transient network issues
      }
    }

    void refreshBadges();
    const timer = window.setInterval(() => {
      void refreshBadges();
    }, 5000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    const client = createReconnectingWebSocket('/ws/me/', {
      onMessage: (data) => {
        if (data.type === 'unread.update' && typeof data.unread_count === 'number') {
          setUnreadChatCount(data.unread_count);
        }
      },
    });
    return () => client.close();
  }, []);

  const isRoomsActive =
    pathname === '/rooms' ||
    pathname.startsWith('/rooms/') ||
    pathname.startsWith('/messenger/') ||
    pathname.startsWith('/workshops/') ||
    pathname === '/my-jobs' ||
    pathname === '/requests' ||
    pathname === '/jobs/my' ||
    (pathname.startsWith('/requests/') && pathname !== '/requests/new') ||
    (pathname.startsWith('/jobs/') &&
      pathname !== '/jobs/search' &&
      pathname !== '/jobs/inbox' &&
      !pathname.startsWith('/jobs/explore/'));

  const isExploreActive =
    pathname === '/explore' ||
    pathname === '/jobs/search' ||
    pathname === '/jobs/inbox' ||
    pathname.startsWith('/jobs/explore/');

  const messengerBadgeCount =
    unreadChatCount + employerActionCount + workerPendingCount + verificationPendingCount;

  return (
    <div className="pwa-layout">
      {!hideTopBar && (
        <header className="pwa-topbar">
          <div className="pwa-topbar-inner">
            <Link to="/dashboard" className="pwa-brand">
              <span className="brand-badge brand-badge--gradient">
                <ShieldCheck size={20} />
              </span>
              <div>
                <span className="brand-name">پیشکار</span>
                <span className="brand-tag">کارفرما و نیروی کار در یک حساب</span>
              </div>
            </Link>

            {!hideTopBarActions && (
              <div className="pwa-topbar-actions">
                <Link to="/wallet" className="topbar-user-pill" title="کیف پول امانی">
                  <Wallet size={15} />
                  <span>کیف پول</span>
                </Link>
                <Link to="/rooms" className="topbar-user-pill" title="پیام‌ها و اتاق‌های کار">
                  <MessageSquare size={15} />
                  <span>پیام‌ها</span>
                  {unreadChatCount > 0 && (
                    <span className="topbar-unread-badge">{unreadChatCount}</span>
                  )}
                </Link>
                {canInstall && (
                  <button
                    type="button"
                    className="btn-secondary btn-sm"
                    onClick={() => void triggerInstall()}
                  >
                    <Download size={15} />
                    <span>نصب اپ</span>
                  </button>
                )}
                <Link to="/profile" className="topbar-user-pill" title="پروفایل کاربری">
                  <UserIcon size={15} />
                  <span>{user?.username}</span>
                </Link>
              </div>
            )}
          </div>
        </header>
      )}

      <main className={`pwa-main ${flush ? 'pwa-main--flush' : ''}`}>
        {!hidePageHeader && (title || subtitle || headerAction) && (
          <div className="pwa-page-header">
            <div>
              {title && <h1 className="pwa-page-title">{title}</h1>}
              {subtitle && <p className="pwa-page-subtitle">{subtitle}</p>}
            </div>
            {headerAction && <div>{headerAction}</div>}
          </div>
        )}

        <div className="pwa-content">{children}</div>
      </main>

      <nav className="bottom-nav" aria-label="ناوبری پایین صفحه">
        <div className="bottom-nav-inner bottom-nav-inner--5">
          <NavLink
            to="/dashboard"
            className={({ isActive }) => `bottom-tab ${isActive ? 'is-active' : ''}`}
          >
            <span className="bottom-tab-icon">
              <Home size={19} />
            </span>
            <span className="bottom-tab-label">خانه</span>
          </NavLink>

          <Link
            to="/explore"
            className={`bottom-tab ${isExploreActive ? 'is-active' : ''}`}
          >
            <span className="bottom-tab-icon">
              <Compass size={19} />
              {workerPendingCount > 0 && (
                <span className="bottom-tab-badge">{workerPendingCount}</span>
              )}
            </span>
            <span className="bottom-tab-label">اکسپلور</span>
          </Link>

          <NavLink
            to="/requests/new"
            aria-label="ثبت کار"
            title="ثبت کار"
            className={({ isActive }) =>
              `bottom-tab bottom-tab--center-cta ${isActive ? 'is-active' : ''}`
            }
          >
            <span className="bottom-cta-circle">
              <Plus size={22} strokeWidth={2.5} />
            </span>
          </NavLink>

          <Link
            to="/rooms"
            className={`bottom-tab ${isRoomsActive ? 'is-active' : ''}`}
          >
            <span className="bottom-tab-icon">
              <MessageSquare size={19} />
              {messengerBadgeCount > 0 && (
                <span className="bottom-tab-badge">{messengerBadgeCount}</span>
              )}
            </span>
            <span className="bottom-tab-label">پیام‌ها</span>
          </Link>

          <NavLink
            to="/profile"
            className={({ isActive }) => `bottom-tab ${isActive ? 'is-active' : ''}`}
          >
            <span className="bottom-tab-icon">
              <UserIcon size={19} />
            </span>
            <span className="bottom-tab-label">پروفایل</span>
          </NavLink>
        </div>
      </nav>
    </div>
  );
}
