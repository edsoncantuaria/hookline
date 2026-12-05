import { useCallback, useEffect, useState } from "react";
import { api } from "../lib/api";
import { useI18n } from "../lib/i18n";

interface Member {
  id: number;
  name: string;
  email: string;
  role: string;
  createdAt: string;
}

export function MembersPage() {
  const { t } = useI18n();
  const [rows, setRows] = useState<Member[]>([]);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState("dev");
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    const d = await api<{ data: Member[] }>("/api/panel/members");
    setRows(d.data);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await api("/api/panel/members", { method: "POST", body: JSON.stringify({ name, email, password, role }) });
      setName("");
      setEmail("");
      setPassword("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("common.error"));
    }
  }

  return (
    <>
      <div className="topbar">
        <div>
          <h1>{t("members.title")}</h1>
          <p className="muted" style={{ marginTop: 4, fontSize: 13 }}>
            {t("members.subtitle")}
          </p>
        </div>
      </div>
      <div className="content stack">
        {error && (
          <p className="error-text" role="alert">
            {error}
          </p>
        )}
        <div className="panel card">
          <h3 style={{ marginBottom: 12 }}>{t("members.new")}</h3>
          <form className="grid-2" onSubmit={add}>
            <div className="input-row">
              <label htmlFor="m-name">{t("members.name")}</label>
              <input id="m-name" value={name} onChange={(e) => setName(e.target.value)} required />
            </div>
            <div className="input-row">
              <label htmlFor="m-email">{t("members.email")}</label>
              <input id="m-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            </div>
            <div className="input-row">
              <label htmlFor="m-pass">{t("auth.password")}</label>
              <input
                id="m-pass"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={8}
              />
            </div>
            <div className="input-row">
              <label htmlFor="m-role">{t("members.role")}</label>
              <select id="m-role" value={role} onChange={(e) => setRole(e.target.value)}>
                <option value="dev">dev</option>
                <option value="owner">owner</option>
              </select>
            </div>
            <div>
              <button className="btn btn-primary" type="submit">
                {t("members.new")}
              </button>
            </div>
          </form>
        </div>
        <div className="panel table-wrap" tabIndex={0} role="region" aria-label={t("members.title")}>
          <table className="data-table">
            <thead>
              <tr>
                <th>{t("members.name")}</th>
                <th>{t("members.email")}</th>
                <th>{t("members.role")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={3} className="muted">
                    {t("members.empty")}
                  </td>
                </tr>
              ) : (
                rows.map((m) => (
                  <tr key={m.id}>
                    <td>{m.name}</td>
                    <td className="mono" style={{ fontSize: 12 }}>
                      {m.email}
                    </td>
                    <td>
                      <span className="badge">{m.role}</span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
