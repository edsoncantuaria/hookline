import { useCallback, useEffect, useState } from "react";
import { api } from "../lib/api";
import { useI18n } from "../lib/i18n";

interface KeyRow {
  id: number;
  name: string;
  prefix: string;
  scopes: string[];
  revokedAt: string | null;
  createdAt: string;
}

export function KeysPage() {
  const { t, lang } = useI18n();
  const [rows, setRows] = useState<KeyRow[]>([]);
  const [name, setName] = useState("");
  const [token, setToken] = useState<string | null>(null);
  const load = useCallback(async () => {
    const d = await api<{ data: KeyRow[] }>("/api/panel/keys");
    setRows(d.data);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    const res = await api<{ token: string }>("/api/panel/keys", {
      method: "POST",
      body: JSON.stringify({ name, scopes: ["ingest", "read"] }),
    });
    setToken(res.token);
    setName("");
    await load();
  }
  async function revoke(id: number) {
    await api(`/api/panel/keys/${id}/revoke`, { method: "POST", body: "{}" });
    await load();
  }

  return (
    <>
      <div className="topbar">
        <div>
          <h1>{t("keys.title")}</h1>
          <p className="muted" style={{ marginTop: 4, fontSize: 13 }}>
            {t("keys.subtitle")}
          </p>
        </div>
      </div>
      <div className="content stack">
        {token && (
          <div className="panel card">
            <div className="label-caps" style={{ marginBottom: 8 }}>
              {t("keys.tokenOnce")}
            </div>
            <pre className="code-block">{token}</pre>
          </div>
        )}
        <div className="panel card">
          <form className="row" onSubmit={create} style={{ alignItems: "flex-end" }}>
            <div className="input-row" style={{ marginBottom: 0, flex: 1 }}>
              <label htmlFor="key-name">{t("keys.name")}</label>
              <input id="key-name" value={name} onChange={(e) => setName(e.target.value)} required />
            </div>
            <button className="btn btn-primary" type="submit">
              {t("keys.new")}
            </button>
          </form>
        </div>
        <div className="panel table-wrap" tabIndex={0} role="region" aria-label={t("keys.title")}>
          <table className="data-table">
            <thead>
              <tr>
                <th>{t("keys.name")}</th>
                <th>{t("keys.prefix")}</th>
                <th>{t("keys.scopes")}</th>
                <th>{t("keys.created")}</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="muted">
                    {t("keys.empty")}
                  </td>
                </tr>
              ) : (
                rows.map((k) => (
                  <tr key={k.id}>
                    <td>{k.name}</td>
                    <td className="mono">{k.prefix}...</td>
                    <td className="mono" style={{ fontSize: 12 }}>
                      {k.scopes.join(", ")}
                    </td>
                    <td className="mono" style={{ fontSize: 12 }}>
                      {new Intl.DateTimeFormat(lang, { dateStyle: "short", timeStyle: "medium" }).format(
                        new Date(k.createdAt),
                      )}
                    </td>
                    <td>
                      {!k.revokedAt ? (
                        <button className="btn btn-sm btn-danger" onClick={() => void revoke(k.id)}>
                          {t("keys.revoke")}
                        </button>
                      ) : (
                        <span className="badge badge-danger">{t("keys.revoked")}</span>
                      )}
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
