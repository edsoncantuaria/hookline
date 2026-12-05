import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useI18n } from "../lib/i18n";

export function RegisterPage() {
  const { refresh } = useAuth();
  const { t } = useI18n();
  const nav = useNavigate();
  const [name, setName] = useState("");
  const [organizationName, setOrganizationName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await api("/api/auth/register", {
        method: "POST",
        body: JSON.stringify({ name, organizationName, email, password }),
      });
      await refresh();
      nav("/app");
    } catch (err) {
      setError(err instanceof Error ? err.message : t("common.error"));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="auth-shell">
      <div className="panel auth-card">
        <div className="auth-brand">
          <img src="/favicon.svg" alt="" width="28" height="28" />
          <span className="label-caps">{t("app.title")}</span>
        </div>
        <h1>{t("auth.signUp")}</h1>
        <p className="muted" style={{ marginBottom: 20 }}>
          {t("app.subtitle")}
        </p>
        <form onSubmit={onSubmit}>
          <div className="input-row">
            <label htmlFor="name">{t("auth.name")}</label>
            <input id="name" value={name} onChange={(e) => setName(e.target.value)} required />
          </div>
          <div className="input-row">
            <label htmlFor="org">{t("auth.orgName")}</label>
            <input id="org" value={organizationName} onChange={(e) => setOrganizationName(e.target.value)} required />
          </div>
          <div className="input-row">
            <label htmlFor="email">{t("auth.email")}</label>
            <input
              id="email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              autoComplete="email"
            />
          </div>
          <div className="input-row">
            <label htmlFor="password">{t("auth.password")}</label>
            <input
              id="password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              minLength={8}
              autoComplete="new-password"
            />
          </div>
          {error && (
            <p className="error-text" role="alert" style={{ marginBottom: 12 }}>
              {error}
            </p>
          )}
          <button className="btn btn-primary" type="submit" disabled={loading} style={{ width: "100%" }}>
            {loading ? t("common.loading") : t("auth.signUp")}
          </button>
        </form>
        <p style={{ marginTop: 16, fontSize: 13 }}>
          <Link to="/login" className="muted">
            {t("auth.haveAccount")} {t("auth.signIn")}
          </Link>
        </p>
      </div>
    </div>
  );
}
