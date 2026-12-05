import { useCallback, useEffect, useState } from "react";
import { api } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { Modal } from "../components/Modal";

interface Endpoint {
  uid: string;
  description: string;
  url: string;
  status: string;
  disabledReason: string | null;
  consecutiveFailures: number;
  eventTypes: string[];
  connectorType: string | null;
}

export function EndpointsPage() {
  const { t } = useI18n();
  const [rows, setRows] = useState<Endpoint[]>([]);
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState("http://127.0.0.1:9999/webhook");
  const [description, setDescription] = useState("");
  const [eventTypes, setEventTypes] = useState("*");
  const [secret, setSecret] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const d = await api<{ data: Endpoint[] }>("/api/panel/endpoints");
    setRows(d.data);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const res = await api<{ uid: string; secret: string }>("/api/panel/endpoints", {
        method: "POST",
        body: JSON.stringify({
          url,
          description,
          eventTypes: eventTypes
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
        }),
      });
      setSecret(res.secret);
      setOpen(false);
      setDescription("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("common.error"));
    }
  }

  async function toggle(ep: Endpoint) {
    await api(`/api/panel/endpoints/${ep.uid}`, {
      method: "PATCH",
      body: JSON.stringify({ status: ep.status === "active" ? "paused" : "active" }),
    });
    await load();
  }

  return (
    <>
      <div className="topbar">
        <div>
          <h1>{t("endpoints.title")}</h1>
          <p className="muted" style={{ marginTop: 4, fontSize: 13 }}>
            {t("endpoints.subtitle")}
          </p>
        </div>
        <button className="btn btn-primary" onClick={() => setOpen(true)}>
          {t("endpoints.new")}
        </button>
      </div>
      <div className="content stack">
        {error && (
          <p className="error-text" role="alert">
            {error}
          </p>
        )}
        {secret && (
          <div className="panel card">
            <div className="label-caps" style={{ marginBottom: 8 }}>
              {t("endpoints.secret")}
            </div>
            <pre className="code-block">{secret}</pre>
            <p className="muted" style={{ marginTop: 8, fontSize: 13 }}>
              Save this secret now. It is used to verify webhook signatures.
            </p>
          </div>
        )}
        <div className="panel table-wrap" tabIndex={0} role="region" aria-label={t("endpoints.title")}>
          <table className="data-table">
            <thead>
              <tr>
                <th>{t("endpoints.description")}</th>
                <th>{t("endpoints.url")}</th>
                <th>{t("endpoints.status")}</th>
                <th>{t("endpoints.events")}</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="muted">
                    {t("endpoints.empty")}
                  </td>
                </tr>
              ) : (
                rows.map((ep) => (
                  <tr key={ep.uid}>
                    <td>{ep.description || <span className="muted">-</span>}</td>
                    <td className="mono" style={{ fontSize: 12, wordBreak: "break-all" }}>
                      {ep.url}
                    </td>
                    <td>
                      <span
                        className={`badge ${ep.status === "active" ? "badge-ok" : ep.status === "paused" ? "badge-warn" : "badge-danger"}`}
                      >
                        {ep.status}
                      </span>
                    </td>
                    <td className="mono" style={{ fontSize: 12 }}>
                      {ep.eventTypes.join(", ")}
                    </td>
                    <td>
                      {ep.status !== "disabled" && (
                        <button className="btn btn-sm" onClick={() => void toggle(ep)}>
                          {ep.status === "active" ? t("endpoints.pause") : t("endpoints.activate")}
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
      <Modal
        open={open}
        title={t("endpoints.new")}
        onClose={() => setOpen(false)}
        actions={
          <>
            <button className="btn" onClick={() => setOpen(false)}>
              {t("common.cancel")}
            </button>
            <button className="btn btn-primary" form="ep-form" type="submit">
              {t("endpoints.create")}
            </button>
          </>
        }
      >
        <form id="ep-form" onSubmit={create}>
          <div className="input-row">
            <label htmlFor="ep-desc">{t("endpoints.description")}</label>
            <input id="ep-desc" value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>
          <div className="input-row">
            <label htmlFor="ep-url">{t("endpoints.url")}</label>
            <input id="ep-url" value={url} onChange={(e) => setUrl(e.target.value)} required />
          </div>
          <div className="input-row">
            <label htmlFor="ep-events">{t("endpoints.events")}</label>
            <input id="ep-events" value={eventTypes} onChange={(e) => setEventTypes(e.target.value)} placeholder="*" />
          </div>
        </form>
      </Modal>
    </>
  );
}
