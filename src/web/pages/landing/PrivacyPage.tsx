import { Link } from "react-router-dom";
import { useI18n } from "../../lib/i18n.js";

export function PrivacyPage() {
  const { t } = useI18n();
  return (
    <div className="landing">
      <main id="conteudo" className="landing-section privacy-page">
        <h1>{t("privacy.title")}</h1>
        <p>{t("privacy.intro")}</p>
        <h2>{t("privacy.dataTitle")}</h2>
        <p>{t("privacy.data")}</p>
        <h2>{t("privacy.cookiesTitle")}</h2>
        <p>{t("privacy.cookies")}</p>
        <p>{t("privacy.contact")}</p>
        <p>
          <Link className="landing-link" to="/">
            {t("privacy.back")}
          </Link>
        </p>
      </main>
    </div>
  );
}
