import { useEffect, useState } from "react";
import { useI18n } from "../lib/i18n";
import { useAuth } from "../lib/auth";

export function SettingsPage() {
  const { t, lang, setLang } = useI18n();
  const { organization } = useAuth();
  const [theme, setTheme] = useState<"dark" | "light">(
    () => (localStorage.getItem("hookline.theme") as "dark" | "light") || "dark",
  );
  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem("hookline.theme", theme);
  }, [theme]);
  return (
    <>
      <div className="topbar">
        <div>
          <h1>{t("settings.title")}</h1>
          <p className="muted" style={{ marginTop: 4, fontSize: 13 }}>
            {t("settings.subtitle")}
          </p>
        </div>
      </div>
      <div className="content stack">
        <div className="panel card" style={{ maxWidth: 560 }}>
          <div className="input-row">
            <label>{t("settings.org")}</label>
            <div className="mono">
              {organization?.name} ({organization?.slug})
            </div>
          </div>
          <div className="input-row">
            <label htmlFor="theme">{t("settings.theme")}</label>
            <select id="theme" value={theme} onChange={(e) => setTheme(e.target.value as "dark" | "light")}>
              <option value="dark">{t("settings.dark")}</option>
              <option value="light">{t("settings.light")}</option>
            </select>
          </div>
          <div className="input-row">
            <label htmlFor="lang">{t("settings.language")}</label>
            <select id="lang" value={lang} onChange={(e) => setLang(e.target.value as "en" | "pt-BR" | "es")}>
              <option value="en">English</option>
              <option value="pt-BR">Portugues (BR)</option>
              <option value="es">Espanol</option>
            </select>
          </div>
        </div>
      </div>
    </>
  );
}
