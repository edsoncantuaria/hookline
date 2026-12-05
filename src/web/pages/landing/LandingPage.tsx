import { Link } from "react-router-dom";
import { useI18n } from "../../lib/i18n.js";
import { site } from "../../site/config.js";
import { Hero } from "./Hero.js";
import { Demo, Faq, FinalCta, NotFor, Plans, Problem, Proof, Solution } from "./Sections.js";

export function LandingPage() {
  const { t, lang, setLang } = useI18n();
  return (
    <div className="landing">
      <header className="landing-top">
        <Link className="landing-brand" to="/">
          <img src="/favicon.svg" alt="" width="26" height="26" />
          <span>Hookline</span>
        </Link>
        <nav className="landing-nav" aria-label={t("landing.nav.product")}>
          <a href="#product">{t("landing.nav.product")}</a>
          <a href="#proof">{t("landing.nav.proof")}</a>
          <a href="#plans">{t("landing.nav.plans")}</a>
          <a href="#faq">{t("landing.nav.faq")}</a>
        </nav>
        <div className="landing-actions">
          <label className="landing-lang">
            <span className="visually-hidden">{t("settings.language")}</span>
            <select
              aria-label={t("settings.language")}
              value={lang}
              onChange={(event) => setLang(event.target.value as "en" | "pt-BR" | "es")}
            >
              <option value="en">EN</option>
              <option value="pt-BR">PT-BR</option>
              <option value="es">ES</option>
            </select>
          </label>
          <Link className="landing-link" to="/login">
            {t("auth.signIn")}
          </Link>
          <Link className="landing-btn landing-btn-primary" to={site.demoPath}>
            {t("landing.hero.ctaPrimary")}
          </Link>
        </div>
      </header>

      <main id="conteudo">
        <Hero />
        <Problem />
        <Solution />
        <Demo />
        <Proof />
        <NotFor />
        <Plans />
        <Faq />
        <FinalCta />
      </main>

      <footer className="landing-footer">
        <div>
          <strong>Hookline</strong>
          <p>{t("landing.footer.tagline")}</p>
        </div>
        <div className="landing-footer-links">
          <a href={site.contactUrl} rel="noreferrer">
            {t("landing.footer.contact")}
          </a>
          <Link to="/privacy">{t("landing.footer.privacy")}</Link>
          <Link to="/login">{t("auth.signIn")}</Link>
        </div>
        <p className="landing-footer-meta">
          © {new Date().getFullYear()} {t("landing.footer.builtBy")}
        </p>
      </footer>
    </div>
  );
}
