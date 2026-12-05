import { useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../lib/api";
import { useI18n } from "../lib/i18n";

export function ForgotPasswordPage() {
  const { t } = useI18n();
  const [email, setEmail] = useState("");
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await api("/api/auth/forgot-password", { method: "POST", body: JSON.stringify({ email }) });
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
          <p className="success-text" style={{ marginTop: 16 }}>
            {t("auth.checkEmail")}
          </p>
        ) : (
          <form onSubmit={onSubmit} style={{ marginTop: 16 }}>
            <div className="input-row">
              <label htmlFor="email">{t("auth.email")}</label>
              <input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            </div>
            {error && (
              <p className="error-text" role="alert" style={{ marginBottom: 12 }}>
                {error}
              </p>
            )}
            <button className="btn btn-primary" type="submit" disabled={loading} style={{ width: "100%" }}>
              {loading ? t("common.loading") : t("auth.sendReset")}
            </button>
          </form>
        )}
        <p style={{ marginTop: 16, fontSize: 13 }}>
          <Link to="/login" className="muted">
            {t("auth.signIn")}
          </Link>
        </p>
      </div>
    </div>
  );
}
