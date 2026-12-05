import { useI18n } from "../../lib/i18n.js";
import { site } from "../../site/config.js";
import { Reveal } from "./Motion.js";

export function Problem() {
  const { t } = useI18n();
  const pains: Array<[string, string]> = [
    ["landing.problem.p1.title", "landing.problem.p1.text"],
    ["landing.problem.p2.title", "landing.problem.p2.text"],
    ["landing.problem.p3.title", "landing.problem.p3.text"],
  ];
  return (
    <section className="landing-section" id="product" aria-labelledby="problem-title">
      <Reveal>
        <h2 id="problem-title">{t("landing.problem.title")}</h2>
        <p className="landing-section-lead">{t("landing.problem.lead")}</p>
      </Reveal>
      <div className="landing-cards">
        {pains.map(([title, text], index) => (
          <Reveal key={title} className="landing-card">
            <span className="card-index">0{index + 1}</span>
            <h3>{t(title)}</h3>
            <p>{t(text)}</p>
          </Reveal>
        ))}
      </div>
    </section>
  );
}

export function Solution() {
  const { t } = useI18n();
  const steps: Array<[string, string, string]> = [
    ["landing.solution.s1.title", "landing.solution.s1.text", "webhook-id"],
    ["landing.solution.s2.title", "landing.solution.s2.text", "retry 1..8"],
    ["landing.solution.s3.title", "landing.solution.s3.text", "attempts"],
  ];
  return (
    <section className="landing-section landing-solution" aria-labelledby="solution-title">
      <Reveal>
        <h2 id="solution-title">{t("landing.solution.title")}</h2>
      </Reveal>
      <div className="solution-track">
        {steps.map(([title, text, label], index) => (
          <Reveal key={title} className="solution-step">
            <div className="solution-node">{index + 1}</div>
            <h3>{t(title)}</h3>
            <p>{t(text)}</p>
            <code>{label}</code>
          </Reveal>
        ))}
      </div>
    </section>
  );
}

export function Demo() {
  const { t } = useI18n();
  return (
    <section className="landing-section" id="demo" aria-labelledby="demo-title">
      <Reveal>
        <h2 id="demo-title">{t("landing.demo.title")}</h2>
        <p className="landing-section-lead">{t("landing.demo.lead")}</p>
        <div className="demo-grid">
          <div className="demo-column">
            <span className="demo-label">{t("landing.demo.event")}</span>
            <pre>{`{
  "event": "order.paid",
  "id": "ord_1",
  "amount": "49.90"
}`}</pre>
          </div>
          <div className="demo-column">
            <span className="demo-label">{t("landing.demo.signed")}</span>
            <pre>{`webhook-id: msg_test_001
webhook-timestamp: 1700000000
webhook-signature: v1,58Qz…V1w=
content-type: application/json`}</pre>
          </div>
          <div className="demo-column">
            <span className="demo-label">{t("landing.demo.answer")}</span>
            <pre>{`HTTP/1.1 200 OK
content-type: application/json
latency: 42 ms

{"ok":true}`}</pre>
          </div>
        </div>
        <p className="landing-note">{t("landing.demo.sample")}</p>
      </Reveal>
    </section>
  );
}

const PROOF_KEYS = [1, 2, 3, 4, 5, 6] as const;

export function Proof() {
  const { t } = useI18n();
  return (
    <section className="landing-section" id="proof" aria-labelledby="proof-title">
      <Reveal>
        <h2 id="proof-title">{t("landing.proof.title")}</h2>
        <p className="landing-section-lead">{t("landing.proof.lead")}</p>
      </Reveal>
      <div className="landing-cards landing-cards-3">
        {PROOF_KEYS.map((key) => (
          <Reveal key={key} className="landing-card proof-card">
            <span className="card-index">{String(key).padStart(2, "0")}</span>
            <h3>{t(`landing.proof.f${key}.title`)}</h3>
            <p>{t(`landing.proof.f${key}.text`)}</p>
          </Reveal>
        ))}
      </div>
    </section>
  );
}

export function NotFor() {
  const { t } = useI18n();
  return (
    <section className="landing-section landing-not" aria-labelledby="not-title">
      <Reveal>
        <h2 id="not-title">{t("landing.not.title")}</h2>
        <p className="landing-section-lead">{t("landing.not.lead")}</p>
        <ul>
          {[1, 2, 3, 4].map((item) => (
            <li key={item}>{t(`landing.not.i${item}`)}</li>
          ))}
        </ul>
      </Reveal>
    </section>
  );
}

export function Plans() {
  const { t } = useI18n();
  return (
    <section className="landing-section" id="plans" aria-labelledby="plans-title">
      <Reveal>
        <h2 id="plans-title">{t("landing.plans.title")}</h2>
        <p className="landing-section-lead">{t("landing.plans.lead")}</p>
      </Reveal>
      <div className="landing-plans">
        {site.plans.map((plan) => (
          <Reveal key={plan.id} className={`landing-plan ${plan.highlighted ? "is-highlighted" : ""}`.trim()}>
            <h3>{t(plan.nameKey)}</h3>
            <p className="plan-audience">{t(plan.audienceKey)}</p>
            <p className="plan-price">{t("landing.plans.price")}</p>
            <ul>
              {plan.featureKeys.map((feature) => (
                <li key={feature}>{t(feature)}</li>
              ))}
            </ul>
            <a className="landing-btn landing-btn-primary" href={site.contactUrl} rel="noreferrer">
              {t("landing.plans.cta")}
            </a>
          </Reveal>
        ))}
      </div>
    </section>
  );
}

export function Faq() {
  const { t } = useI18n();
  return (
    <section className="landing-section landing-faq" id="faq" aria-labelledby="faq-title">
      <Reveal>
        <h2 id="faq-title">{t("landing.faq.title")}</h2>
      </Reveal>
      <div className="faq-list">
        {[1, 2, 3, 4, 5].map((item) => (
          <details key={item} className="faq-item">
            <summary>{t(`landing.faq.q${item}`)}</summary>
            <p>{t(`landing.faq.a${item}`)}</p>
          </details>
        ))}
      </div>
    </section>
  );
}

export function FinalCta() {
  const { t } = useI18n();
  return (
    <section className="landing-final" aria-labelledby="final-title">
      <Reveal>
        <h2 id="final-title">{t("landing.final.title")}</h2>
        <p>{t("landing.final.lead")}</p>
        <a className="landing-btn landing-btn-primary" href={site.demoPath}>
          {t("landing.final.cta")}
        </a>
      </Reveal>
    </section>
  );
}
