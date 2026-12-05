import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { useI18n } from "../lib/i18n";
import { useEffect, useState } from "react";

function applyTheme(theme: "dark" | "light") {
  document.documentElement.setAttribute("data-theme", theme);
  localStorage.setItem("hookline.theme", theme);
}

export function PanelLayout() {
  const { organization, logout } = useAuth();
  const { t, lang, setLang } = useI18n();
  const nav = useNavigate();
  const [theme, setTheme] = useState<"dark" | "light">(
    () => (localStorage.getItem("hookline.theme") as "dark" | "light") || "dark",
  );

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  async function onLogout() {
    await logout();
    nav("/login");
  }

  const linkClass = ({ isActive }: { isActive: boolean }) => `rail-link${isActive ? " active" : ""}`;

  return (
    <div className="app-shell">
      <aside className="rail">
        <div className="rail-brand">
          <img src="/favicon.svg" alt="" width="28" height="28" />
          <div>
            <div className="rail-brand-name">{t("app.title")}</div>
            <div className="mono muted" style={{ fontSize: 11 }}>
              {organization?.name ?? ""}
            </div>
          </div>
        </div>
        <nav className="rail-nav" aria-label="Main">
          <NavLink to="/app" end className={linkClass}>
            {t("nav.events")}
          </NavLink>
          <NavLink to="/app/endpoints" className={linkClass}>
            {t("nav.endpoints")}
          </NavLink>
          <NavLink to="/app/connectors" className={linkClass}>
            {t("nav.connectors")}
          </NavLink>
          <NavLink to="/app/keys" className={linkClass}>
            {t("nav.keys")}
          </NavLink>
          <NavLink to="/app/members" className={linkClass}>
            {t("nav.members")}
          </NavLink>
          <NavLink to="/app/settings" className={linkClass}>
            {t("nav.settings")}
          </NavLink>
        </nav>
        <div className="rail-footer">
          <div className="row" style={{ gap: 6 }}>
            <button className="btn btn-sm" onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>
              {theme === "dark" ? t("settings.light") : t("settings.dark")}
            </button>
            <label style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
              <span style={{ position: "absolute", left: -9999 }}>Language</span>
              <select
                value={lang}
                onChange={(e) => setLang(e.target.value as "en" | "pt-BR" | "es")}
                style={{ width: "auto", minHeight: 32, padding: "4px 8px" }}
              >
                <option value="en">EN</option>
                <option value="pt-BR">PT-BR</option>
                <option value="es">ES</option>
              </select>
            </label>
          </div>
          <button className="btn btn-sm" onClick={onLogout}>
            {t("nav.signOut")}
          </button>
        </div>
      </aside>
      <main className="main" id="conteudo">
        <Outlet />
      </main>
    </div>
  );
}
