import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "../lib/api";
import { useI18n } from "../lib/i18n";

interface DeliveryRow {
  id: number; status: string; attemptCount: number; maxAttempts: number; nextAttemptAt: string | null;
  lastAttemptAt: string | null; lastHttpStatus: number | null; lastError: string | null; lastLatencyMs: number | null;
  createdAt: string; updatedAt: string;
  message: { uid: string; eventType: string; payload: unknown; createdAt: string; idempotencyKey?: string | null };
  endpoint: { uid: string; url: string; description: string; connectorType: string | null };
}
interface DeliveryDetail extends DeliveryRow {
  attempts: Array<{ id: number; attemptNumber: number; status: string; httpStatus: number | null; latencyMs: number | null; responseBody: string | null; error: string | null; requestHeaders: Record<string, string>; requestBody: string; createdAt: string }>;
}
interface AppRow { uid: string; name: string; }

function statusBadge(status: string, t: (k: string) => string) {
  const map: Record<string, string> = { succeeded: "badge-ok", failed: "badge-danger", dead: "badge-danger", retrying: "badge-warn", pending: "badge", delivering: "badge-warn", active: "badge-ok", paused: "badge-warn", disabled: "badge-danger" };
  return <span className={`badge ${map[status] ?? "badge"}`}><span className={`led ${status === "succeeded" || status === "active" ? "led-ok" : status === "retrying" || status === "pending" || status === "delivering" || status === "paused" ? "led-warn" : status === "failed" || status === "dead" || status === "disabled" ? "led-danger" : ""}`} aria-hidden="true" />{t(`status.${status}`) || status}</span>;
}

function useNowTick(ms = 1000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const id = window.setInterval(() => setNow(Date.now()), ms); return () => window.clearInterval(id); }, [ms]);
  return now;
}

function Countdown({ to }: { to: string }) {
  const now = useNowTick(1000);
  const diff = new Date(to).getTime() - now;
  if (!Number.isFinite(diff)) return <span className="mono">-</span>;
  if (diff <= 0) return <span className="mono">due</span>;
  const s = Math.floor(diff / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const text = h > 0 ? `${h}h ${String(m).padStart(2, "0")}m ${String(sec).padStart(2, "0")}s` : `${m}m ${String(sec).padStart(2, "0")}s`;
  return <span className="mono" aria-label={`retry in ${text}`}>{text}</span>;
}

export function EventsPage() {
  const { t } = useI18n();
  const [rows, setRows] = useState<DeliveryRow[]>([]);
  const [selected, setSelected] = useState<DeliveryDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [apps, setApps] = useState<AppRow[]>([]);
  const [testApp, setTestApp] = useState("");
  const [testType, setTestType] = useState("invoice.paid");
  const [testPayload, setTestPayload] = useState('{"invoiceId":"inv_1001","amount":4900}');
  const [recoverSince, setRecoverSince] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [d, a] = await Promise.all([
        api<{ data: DeliveryRow[] }>("/api/panel/deliveries"),
        api<{ data: AppRow[] }>("/api/panel/applications"),
      ]);
      setRows(d.data);
      setApps(a.data);
      if (!testApp && a.data[0]) setTestApp(a.data[0].uid);
      setError(null);
    } catch (err) { setError(err instanceof Error ? err.message : t("common.error")); }
    finally { setLoading(false); }
  }, [t, testApp]);

  useEffect(() => { void load(); const id = window.setInterval(() => void load(), 4000); return () => window.clearInterval(id); }, [load]);

  async function openDetail(id: number) {
    try {
      const d = await api<DeliveryDetail>(`/api/panel/deliveries/${id}`);
      setSelected(d);
    } catch (err) { setError(err instanceof Error ? err.message : t("common.error")); }
  }

  async function replay(id: number) {
    setBusy(true);
    try { await api(`/api/panel/deliveries/${id}/replay`, { method: "POST", body: "{}" }); await load(); await openDetail(id); }
    catch (err) { setError(err instanceof Error ? err.message : t("common.error")); }
    finally { setBusy(false); }
  }

  async function sendTest() {
    setBusy(true);
    try {
      let payload: unknown = {};
      try { payload = JSON.parse(testPayload); } catch { setError("Invalid JSON payload"); return; }
      if (!testApp) { setError("Create an application first."); return; }
      await api("/api/panel/test-event", { method: "POST", body: JSON.stringify({ applicationUid: testApp, eventType: testType, payload }) });
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : t("common.error")); }
    finally { setBusy(false); }
  }

  async function recover() {
    if (!recoverSince) return;
    setBusy(true);
    try {
      await api("/api/panel/recover", { method: "POST", body: JSON.stringify({ since: new Date(recoverSince).toISOString() }) });
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : t("common.error")); }
    finally { setBusy(false); }
  }

  const stats = useMemo(() => {
    const total = rows.length;
    const ok = rows.filter((r) => r.status === "succeeded").length;
    const retrying = rows.filter((r) => r.status === "retrying" || r.status === "pending").length;
    const dead = rows.filter((r) => r.status === "dead" || r.status === "failed").length;
    return { total, ok, retrying, dead };
  }, [rows]);

  return (
    <>
      <div className="topbar">
        <div>
          <h1>{t("events.title")}</h1>
          <p className="muted" style={{ marginTop: 4, fontSize: 13 }}>{t("events.subtitle")}</p>
        </div>
      </div>
      <div className="content stack">
        {error && <p className="error-text" role="alert">{error}</p>}

        <div className="grid-3">
          <div className="panel stat"><div className="stat-label">Delivered</div><div className="stat-value" style={{ color: "var(--ok)" }}>{stats.ok}</div></div>
          <div className="panel stat"><div className="stat-label">Retrying</div><div className="stat-value" style={{ color: "var(--warn)" }}>{stats.retrying}</div></div>
          <div className="panel stat"><div className="stat-label">Dead / failed</div><div className="stat-value" style={{ color: "var(--danger)" }}>{stats.dead}</div></div>
        </div>

        <div className="panel card">
          <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-end" }}>
            <div style={{ flex: 1, minWidth: 220 }}>
              <h3>{t("events.sendTest")}</h3>
              <div className="row" style={{ marginTop: 10 }}>
                <select aria-label="Application" value={testApp} onChange={(e) => setTestApp(e.target.value)} style={{ maxWidth: 220 }}>
                  <option value="">App...</option>
                  {apps.map((a) => <option key={a.uid} value={a.uid}>{a.name}</option>)}
                </select>
                <input aria-label="Event type" value={testType} onChange={(e) => setTestType(e.target.value)} placeholder="event.type" style={{ maxWidth: 220 }} />
                <input aria-label="Payload JSON" value={testPayload} onChange={(e) => setTestPayload(e.target.value)} placeholder='{"key":"value"}' style={{ flex: 1, minWidth: 180 }} />
                <button className="btn btn-primary" onClick={sendTest} disabled={busy}>{t("events.sendTest")}</button>
              </div>
            </div>
            <div style={{ minWidth: 220 }}>
              <h3>{t("events.recover")}</h3>
              <div className="row" style={{ marginTop: 10 }}>
                <input aria-label="Recover since" type="datetime-local" value={recoverSince} onChange={(e) => setRecoverSince(e.target.value)} />
                <button className="btn" onClick={recover} disabled={busy || !recoverSince}>{t("events.recoverAction")}</button>
              </div>
            </div>
          </div>
        </div>

        <div className="split">
          <div className="panel table-wrap" tabIndex={0} role="region" aria-label="Deliveries table">
            <div className="timeline-row timeline-head">
              <span></span><span>{t("events.time")}</span><span>{t("events.event")}</span><span>{t("events.endpoint")}</span><span>{t("events.http")}</span><span>{t("events.latency")}</span><span>{t("events.status")}</span>
            </div>
            {loading ? <div className="empty">{t("common.loading")}</div> : rows.length === 0 ? <div className="empty">{t("events.empty")}</div> : rows.map((r) => (
              <button key={r.id} className="timeline-row" onClick={() => void openDetail(r.id)} style={{ width: "100%", textAlign: "left", background: selected?.id === r.id ? "var(--well)" : "transparent", cursor: "pointer" }}>
                <span className={`led ${r.status === "succeeded" ? "led-ok" : r.status === "retrying" || r.status === "pending" || r.status === "delivering" ? "led-warn" : "led-danger"}`} aria-hidden="true" />
                <span className="timeline-cell timeline-mono">{new Date(r.createdAt).toLocaleString()}</span>
                <span className="timeline-cell timeline-mono">{r.message.eventType}</span>
                <span className="timeline-cell timeline-mono" title={r.endpoint.url}>{r.endpoint.description || r.endpoint.url}</span>
                <span className="timeline-cell timeline-mono">{r.lastHttpStatus ?? "-"}</span>
                <span className="timeline-cell timeline-mono">{r.lastLatencyMs != null ? `${r.lastLatencyMs}ms` : "-"}</span>
                <span className="timeline-cell">{statusBadge(r.status, t)}</span>
              </button>
            ))}
          </div>

          <div className="panel inspector">
            <h2>{t("inspector.title")}</h2>
            {!selected ? <p className="muted">{t("events.select")}</p> : (
              <div className="stack" style={{ gap: 12 }}>
                <dl className="kv">
                  <dt>Delivery</dt><dd>#{selected.id}</dd>
                  <dt>Event</dt><dd>{selected.message.eventType}</dd>
                  <dt>Message</dt><dd>{selected.message.uid}</dd>
                  <dt>Endpoint</dt><dd>{selected.endpoint.url}</dd>
                  <dt>Status</dt><dd>{statusBadge(selected.status, t)}</dd>
                  <dt>Next retry</dt><dd>{selected.nextAttemptAt ? <Countdown to={selected.nextAttemptAt} /> : <span className="mono">-</span>}</dd>
                </dl>
                <div>
                  <div className="label-caps" style={{ marginBottom: 6 }}>{t("inspector.payload")}</div>
                  <pre className="code-block" tabIndex={0}>{JSON.stringify(selected.message.payload, null, 2)}</pre>
                </div>
                <div>
                  <div className="label-caps" style={{ marginBottom: 6 }}>{t("inspector.headers")}</div>
                  <pre className="code-block" tabIndex={0}>{selected.attempts.length > 0 ? JSON.stringify(selected.attempts[selected.attempts.length - 1]!.requestHeaders, null, 2) : "No signed request yet."}</pre>
                </div>
                <div>
                  <div className="label-caps" style={{ marginBottom: 6 }}>{t("inspector.attempts")}</div>
                  <div className="attempt-list">
                    {selected.attempts.length === 0 ? <p className="muted">{t("inspector.noAttempts")}</p> : selected.attempts.map((a) => (
                      <div key={a.id} className="attempt">
                        <div className="row" style={{ justifyContent: "space-between", marginBottom: 6 }}>
                          <span className="mono">#{a.attemptNumber} {a.status}</span>
                          <span className="mono muted">{a.httpStatus ?? "ERR"} {a.latencyMs != null ? `${a.latencyMs}ms` : ""}</span>
                        </div>
                        {a.error && <div className="error-text" style={{ marginBottom: 6 }}>{a.error}</div>}
                        {a.responseBody && <pre className="code-block" style={{ maxHeight: 120 }} tabIndex={0}>{a.responseBody}</pre>}
                      </div>
                    ))}
                  </div>
                </div>
                <div className="row">
                  <button className="btn btn-primary" onClick={() => void replay(selected.id)} disabled={busy}>{t("events.replay")}</button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
