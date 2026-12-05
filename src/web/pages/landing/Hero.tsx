import { Link } from "react-router-dom";
import { useI18n } from "../../lib/i18n.js";
import { site } from "../../site/config.js";
import { Counter } from "./Motion.js";

export function Hero() {
  const { t } = useI18n();
  return (
    <section className="landing-hero" aria-labelledby="landing-title">
      <div className="landing-hero-copy">
        <p className="landing-kicker">{t("landing.hero.kicker")}</p>
        <h1 id="landing-title">{t("landing.hero.title")}</h1>
        <p className="landing-lead">{t("landing.hero.lead")}</p>
        <div className="landing-cta">
          <Link className="landing-btn landing-btn-primary" to={site.demoPath}>
            {t("landing.hero.ctaPrimary")}
          </Link>
          <a className="landing-btn" href={site.contactUrl} rel="noreferrer">
            {t("landing.hero.ctaSecondary")}
          </a>
        </div>
        <p className="landing-note">{t("landing.hero.note")}</p>
      </div>

      <div className="landing-hero-visual" aria-hidden="true">
        <div className="signal-panel">
          <div className="signal-head">
            <span className="signal-dot" />
            <span className="signal-dot" />
            <span className="signal-dot" />
            <span className="signal-title">POST /v1/messages</span>
          </div>
          <svg className="signal-svg" viewBox="0 0 520 200">
            <path className="signal-rail" d="M40 70 H480 M40 130 H480" />
            <path className="signal-path" d="M40 70 C130 70 140 130 230 130 S350 70 480 70" />
            <circle className="signal-dot-run" cx="40" cy="70" r="5" />
          </svg>
          <div className="signal-grid">
            <div>
              <span className="signal-key">webhook-signature</span>
              <span className="signal-val">v1,58Qz…V1w=</span>
            </div>
            <div>
              <span className="signal-key">webhook-timestamp</span>
              <span className="signal-val">1700000000</span>
            </div>
            <div>
              <span className="signal-key">response</span>
              <span className="signal-val signal-ok">200 OK · 42 ms</span>
            </div>
          </div>
        </div>
      </div>

      <div className="landing-stats">
        <Counter target={8} label={t("landing.stats.connectors")} />
        <Counter target={8} label={t("landing.stats.attempts")} />
        <Counter target={256} suffix=" KB" label={t("landing.stats.payload")} />
        <Counter target={5} suffix=" min" label={t("landing.stats.tolerance")} />
      </div>
    </section>
  );
}
