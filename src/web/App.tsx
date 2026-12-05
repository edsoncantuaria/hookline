import { Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider, useAuth } from "./lib/auth";
import { I18nProvider, useI18n } from "./lib/i18n";
import { LoginPage } from "./pages/LoginPage";
import { RegisterPage } from "./pages/RegisterPage";
import { ForgotPasswordPage } from "./pages/ForgotPasswordPage";
import { ResetPasswordPage } from "./pages/ResetPasswordPage";
import { PanelLayout } from "./pages/PanelLayout";
import { EventsPage } from "./pages/EventsPage";
import { EndpointsPage } from "./pages/EndpointsPage";
import { ConnectorsPage } from "./pages/ConnectorsPage";
import { KeysPage } from "./pages/KeysPage";
import { MembersPage } from "./pages/MembersPage";
import { SettingsPage } from "./pages/SettingsPage";
import { LandingPage } from "./pages/landing/LandingPage";
import { PrivacyPage } from "./pages/landing/PrivacyPage";

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  if (loading)
    return (
      <div className="auth-shell">
        <p className="muted">Loading...</p>
      </div>
    );
  if (!user) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

function SkipLink() {
  const { t } = useI18n();
  return (
    <a className="skip-link" href="#conteudo">
      {t("common.skip")}
    </a>
  );
}

export function App() {
  return (
    <I18nProvider>
      <AuthProvider>
        <SkipLink />
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/privacy" element={<PrivacyPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route
            path="/app"
            element={
              <ProtectedRoute>
                <PanelLayout />
              </ProtectedRoute>
            }
          >
            <Route index element={<EventsPage />} />
            <Route path="endpoints" element={<EndpointsPage />} />
            <Route path="connectors" element={<ConnectorsPage />} />
            <Route path="keys" element={<KeysPage />} />
            <Route path="members" element={<MembersPage />} />
            <Route path="settings" element={<SettingsPage />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AuthProvider>
    </I18nProvider>
  );
}
