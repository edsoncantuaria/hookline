import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { useI18n } from "../lib/i18n";

interface Connector {
  type: string;
  name: string;
  description: string;
  notSupported: string[];
}

export function ConnectorsPage() {
  const { t } = useI18n();
  const [rows, setRows] = useState<Connector[]>([]);
  useEffect(() => {
    void api<{ data: Connector[] }>("/api/panel/connectors").then((d) => setRows(d.data));
  }, []);
  return (
    <>
      <div className="topbar">
        <div>
          <h1>{t("connectors.title")}</h1>
          <p className="muted" style={{ marginTop: 4, fontSize: 13 }}>
            {t("connectors.subtitle")}
          </p>
        </div>
      </div>
      <div className="content">
        <div className="grid-3">
          {rows.map((c) => (
            <div key={c.type} className="panel card stack" style={{ gap: 10 }}>
              <div className="row" style={{ justifyContent: "space-between" }}>
                <h3>{c.name}</h3>
                <span className="badge mono">{c.type}</span>
              </div>
              <p>{c.description}</p>
              <div>
                <div className="label-caps" style={{ marginBottom: 6 }}>
                  {t("connectors.notSupported")}
                </div>
                <ul style={{ paddingLeft: 16, listStyle: "disc", color: "var(--muted)", fontSize: 13 }}>
                  {c.notSupported.map((n) => (
                    <li key={n} style={{ marginBottom: 4 }}>
                      {n}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
