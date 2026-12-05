import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useI18n } from "../lib/i18n";

type DemoState = "sending" | "retrying" | "delivered";

export function OfferPage() {
  const { t, lang, setLang } = useI18n();
  const [state, setState] = useState<DemoState>("sending");
  const [tick, setTick] = useState(5);

  useEffect(() => {
    if (state === "sending") {
      const id = window.setTimeout(() => { setState("retrying"); setTick(5); }, 1200);
      return () => window.clearTimeout(id);
    }
    if (state === "retrying") {
      if (tick <= 0) { setState("delivered"); return; }
      const id = window.setTimeout(() => setTick((v) => v - 1), 1000);
      return () => window.clearTimeout(id);
    }
    if (state === "delivered") {
      const id = window.setTimeout(() => { setState("sending"); setTick(5); }, 2600);
      return () => window.clearTimeout(id);
    }
  }, [state, tick]);

  const statusLabel = state === "sending" ? "POST /webhooks 500" : state === "retrying" ? `retry in ${tick}s` : "POST /webhooks 200 delivered";
  const statusClass = state === "delivered" ? "ok" : state === "retrying" ? "warn" : "danger";

  return (
    <div className="offer">
      <div className="offer-wrap">
        <header className="offer-top">
          <div className="offer-brand">
            <img src="/favicon.svg" alt="" width="28" height="28" />
            <span>Hookline</span>
          </div>
          <nav className="offer-nav" aria-label="Offer">
            <a href="#spec">{t("offer.spec")}</a>
            <a href="#demo">{t("offer.demo")}</a>
            <Link to="/login">{t("auth.signIn")}</Link>
            <select aria-label={t("settings.language")} value={lang} onChange={(e) => setLang(e.target.value as "en" | "pt-BR" | "es")} style={{ width: "auto", minHeight: 32, padding: "4px 8px", background: "#F7F5EF", border: "1px solid #CFCBC0", borderRadius: 4 }}>
              <option value="en">EN</option>
              <option value="pt-BR">PT-BR</option>
              <option value="es">ES</option>
            </select>
          </nav>
        </header>

        <section className="offer-hero">
          <div>
            <p className="offer-kicker">{t("offer.kicker")}</p>
            <h1>{t("offer.headline")}</h1>
            <p className="offer-lead">{t("offer.lead")}</p>
            <div className="offer-cta">
              <Link className="offer-btn offer-btn-primary" to="/register">{t("offer.ctaDemo")}</Link>
              <a className="offer-btn" href="https://github.com" onClick={(e) => e.preventDefault()}>{t("offer.ctaDocs")}</a>
            </div>
          </div>
          <div className="demo-box" id="demo">
            <div className="label-caps" style={{ color: "#565B63", marginBottom: 10 }}>{t("offer.demo")}</div>
            <svg viewBox="0 0 520 120" role="img" aria-label="Event flow from source to destination" style={{ width: "100%", height: "auto", display: "block" }}>
              <defs>
                <style>{`.c{fill:none;stroke:#565B63;stroke-width:1.5}.t{font:12px 'JetBrains Mono',monospace;fill:#16181B}.s{font:11px 'JetBrains Mono',monospace;fill:#565B63}`}</style>
              </defs>
              <rect x="10" y="35" width="120" height="50" rx="4" className="c" />
              <text x="70" y="58" textAnchor="middle" className="t">app</text>
              <text x="70" y="74" textAnchor="middle" className="s">invoice.paid</text>
              <path d="M130 60 C 190 60, 190 60, 250 60" className="c" />
              <circle cx={state === "sending" ? 170 : state === "retrying" ? 210 : 250} cy="60" r="5" fill={state === "delivered" ? "#0B7A55" : state === "retrying" ? "#8F5A00" : "#B42318"} />
              <rect x="250" y="20" width="120" height="80" rx="4" className="c" />
              <text x="310" y="48" textAnchor="middle" className="t">hookline</text>
              <text x="310" y="66" textAnchor="middle" className="s">sign + retry</text>
              <text x="310" y="84" textAnchor="middle" className="s">log</text>
              <path d="M370 60 C 420 60, 430 60, 470 60" className="c" />
              <rect x="420" y="35" width="90" height="50" rx="4" className="c" />
              <text x="465" y="58" textAnchor="middle" className="t">endpoint</text>
              <text x="465" y="74" textAnchor="middle" className="s">200 / 500</text>
            </svg>
            <div className={`demo-status ${statusClass}`} aria-live="polite">{statusLabel}</div>
            <p className="muted" style={{ marginTop: 12, fontSize: 13, color: "#565B63" }}>{t("offer.demoText")}</p>
          </div>
        </section>

        <section className="offer-section">
          <div className="offer-grid">
            <div className="offer-card">
              <h3>{t("offer.forWho")}</h3>
              <p>{t("offer.forWhoText")}</p>
            </div>
            <div className="offer-card">
              <h3>{t("offer.not")}</h3>
              <p>{t("offer.notText")}</p>
            </div>
            <div className="offer-card">
              <h3>SDKs</h3>
              <p>TypeScript and Python SDKs to send events and verify signatures. Examples included in the repository.</p>
            </div>
          </div>
        </section>

        <section className="offer-section" id="spec">
          <h2>{t("offer.spec")}</h2>
          <div className="offer-spec">
            <div className="offer-spec-row"><div className="offer-spec-key">Signature</div><div>Standard Webhooks headers (webhook-id, webhook-timestamp, webhook-signature), HMAC-SHA256, 5 min tolerance, secret rotation.</div></div>
            <div className="offer-spec-row"><div className="offer-spec-key">Retry</div><div>8 attempts, exponential schedule with jitter, 15s timeout, no redirects, manual replay, recover by date.</div></div>
            <div className="offer-spec-row"><div className="offer-spec-key">Safety</div><div>SSRF protection (private/loopback/link-local/metadata blocked), payload limit 256 KB, response captured up to 2 KB.</div></div>
            <div className="offer-spec-row"><div className="offer-spec-key">Idempotency</div><div>Idempotency-Key per application, 24h window, same key returns same message.</div></div>
            <div className="offer-spec-row"><div className="offer-spec-key">Connectors</div><div>WhatsApp, Pix, Mercado Pago, Stripe, Google Sheets, n8n, email, Bling. Typed contracts, dry-run, fixture execution in tests.</div></div>
            <div className="offer-spec-row"><div className="offer-spec-key">API</div><div>REST /v1 with Bearer keys, OpenAPI 3.1, scoped keys, org isolation.</div></div>
          </div>
        </section>

        <footer className="offer-footer">
          <span>Hookline</span>
          <span>{t("offer.footer")}</span>
        </footer>
      </div>
    </div>
  );
}
