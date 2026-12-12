import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './auth/AuthContext';
import { getNextRequiredRoute, ProtectedRoute } from './auth/ProtectedRoute';
import { CreateProfileContentPage } from './pages/CreateProfileContentPage';
import { DashboardPage } from './pages/DashboardPage';
import { DevelopPage } from './pages/DevelopPage';
import { EmployerRequestDetailPage } from './pages/EmployerRequestDetailPage';
import { ExploreJobDetailPage } from './pages/ExploreJobDetailPage';
import { ExploreJobsPage } from './pages/ExploreJobsPage';
import { ExplorePage } from './pages/ExplorePage';
import { FakeGatewayPage } from './pages/FakeGatewayPage';
import { LoginPage } from './pages/LoginPage';
import { NewRequestPage } from './pages/NewRequestPage';
import { ProfileOnboardingPage } from './pages/ProfileOnboardingPage';
import { ProfilePage } from './pages/ProfilePage';
import { ProfileSettingsPage } from './pages/ProfileSettingsPage';
import { RegisterIdentityPage } from './pages/RegisterIdentityPage';
import { RegisterPage } from './pages/RegisterPage';
import { RoomChatPage } from './pages/RoomChatPage';
import { RoomsListPage } from './pages/RoomsListPage';
import { SocialChatPage } from './pages/SocialChatPage';
import { VerifyOtpPage } from './pages/VerifyOtpPage';
import { WalletPage } from './pages/WalletPage';
import { WorkerInviteDetailPage } from './pages/WorkerInviteDetailPage';
import { WorkerPublicProfilePage } from './pages/WorkerPublicProfilePage';
import { WorkshopDetailPage } from './pages/WorkshopDetailPage';

function RootRedirect() {
  const { user, isBootstrapping, pendingPhone, registrationToken } = useAuth();

  if (isBootstrapping) {
    return (
      <div className="page-shell">
        <div className="auth-card loading-card">
          <div className="spinner" aria-hidden="true" />
          <p>در حال بارگذاری...</p>
        </div>
      </div>
    );
  }

  return <Navigate to={getNextRequiredRoute(user, pendingPhone, registrationToken)} replace />;
}

export function App() {
  const routerBase = (import.meta.env.BASE_URL || '/').replace(/\/+$/, '') || '/';

  return (
    <BrowserRouter basename={routerBase}>
      <AuthProvider>
        <Routes>
          <Route path="/" element={<RootRedirect />} />
          <Route
            path="/develop"
            element={
              <ProtectedRoute stage="staff">
                <DevelopPage />
              </ProtectedRoute>
            }
          />

          <Route
            path="/register"
            element={
              <ProtectedRoute stage="guest">
                <RegisterPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/verify"
            element={
              <ProtectedRoute stage="verify">
                <VerifyOtpPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/register/identity"
            element={
              <ProtectedRoute stage="complete_registration">
                <RegisterIdentityPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/login"
            element={
              <ProtectedRoute stage="guest">
                <LoginPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/onboarding/profile"
            element={
              <ProtectedRoute stage="profile">
                <ProfileOnboardingPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/onboarding/role"
            element={<Navigate to="/onboarding/profile" replace />}
          />

          <Route
            path="/dashboard"
            element={
              <ProtectedRoute stage="authenticated">
                <DashboardPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/profile"
            element={
              <ProtectedRoute stage="authenticated">
                <ProfilePage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/profile/settings"
            element={
              <ProtectedRoute stage="authenticated">
                <ProfileSettingsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/profile/content/new"
            element={
              <ProtectedRoute stage="authenticated">
                <CreateProfileContentPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/workers/:workerId"
            element={
              <ProtectedRoute stage="authenticated">
                <WorkerPublicProfilePage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/explore"
            element={
              <ProtectedRoute stage="authenticated">
                <ExplorePage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/jobs/search"
            element={
              <ProtectedRoute stage="authenticated">
                <ExploreJobsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/jobs/inbox"
            element={
              <ProtectedRoute stage="authenticated">
                <ExploreJobsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/jobs/explore/:jobId"
            element={
              <ProtectedRoute stage="authenticated">
                <ExploreJobDetailPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/my-jobs"
            element={
              <ProtectedRoute stage="authenticated">
                <RoomsListPage defaultTab="requests" />
              </ProtectedRoute>
            }
          />
          <Route
            path="/requests"
            element={
              <ProtectedRoute stage="authenticated">
                <RoomsListPage defaultTab="requests" />
              </ProtectedRoute>
            }
          />
          <Route
            path="/jobs/my"
            element={
              <ProtectedRoute stage="authenticated">
                <RoomsListPage defaultTab="received" />
              </ProtectedRoute>
            }
          />
          <Route
            path="/requests/new"
            element={
              <ProtectedRoute stage="authenticated">
                <NewRequestPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/requests/:id"
            element={
              <ProtectedRoute stage="authenticated">
                <EmployerRequestDetailPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/jobs/:inviteId"
            element={
              <ProtectedRoute stage="authenticated">
                <WorkerInviteDetailPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/rooms"
            element={
              <ProtectedRoute stage="authenticated">
                <RoomsListPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/rooms/:id"
            element={
              <ProtectedRoute stage="authenticated">
                <RoomChatPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/messenger/:id"
            element={
              <ProtectedRoute stage="authenticated">
                <SocialChatPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/workshops/:id"
            element={
              <ProtectedRoute stage="authenticated">
                <WorkshopDetailPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/wallet"
            element={
              <ProtectedRoute stage="authenticated">
                <WalletPage />
              </ProtectedRoute>
            }
          />
          <Route path="/pay/fake" element={<FakeGatewayPage />} />

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  );
}

export default App;
