import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "../lib/api";
import { useI18n } from "../lib/i18n";

export function ResetPasswordPage() {
  const { t } = useI18n();
  const [params] = useSearchParams();
  const token = params.get("token") ?? "";
  const [password, setPassword] = useState("");
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await api("/api/auth/reset-password", { method: "POST", body: JSON.stringify({ token, password }) });
      setDone(true);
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
        <h1>{t("auth.reset")}</h1>
        {done ? (
          <div style={{ marginTop: 16 }}>
            <p className="success-text">{t("auth.resetDone")}</p>
            <p style={{ marginTop: 16 }}>
              <Link to="/login" className="btn btn-primary">
                {t("auth.signIn")}
              </Link>
            </p>
          </div>
        ) : (
          <form onSubmit={onSubmit} style={{ marginTop: 16 }}>
            <div className="input-row">
              <label htmlFor="password">{t("auth.newPassword")}</label>
              <input
                id="password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={8}
              />
            </div>
            {error && (
              <p className="error-text" role="alert" style={{ marginBottom: 12 }}>
                {error}
              </p>
            )}
            <button className="btn btn-primary" type="submit" disabled={loading || !token} style={{ width: "100%" }}>
              {loading ? t("common.loading") : t("auth.reset")}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
