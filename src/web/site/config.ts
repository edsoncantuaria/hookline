export interface Plan {
  id: string;
  nameKey: string;
  audienceKey: string;
  featureKeys: string[];
  highlighted?: boolean;
}

export interface SiteConfig {
  contactUrl: string;
  demoPath: string;
  plans: Plan[];
}

const sharedFeatures = [
  "landing.plan.feature.signature",
  "landing.plan.feature.retries",
  "landing.plan.feature.logs",
  "landing.plan.feature.sdks",
  "landing.plan.feature.connectors",
  "landing.plan.feature.selfHost",
];

export const site: SiteConfig = {
  contactUrl: "https://edsondev.com.br",
  demoPath: "/register",
  plans: [
    {
      id: "starter",
      nameKey: "landing.plan.starter.name",
      audienceKey: "landing.plan.starter.audience",
      featureKeys: sharedFeatures.slice(0, 4),
    },
    {
      id: "studio",
      nameKey: "landing.plan.studio.name",
      audienceKey: "landing.plan.studio.audience",
      featureKeys: sharedFeatures,
      highlighted: true,
    },
    {
      id: "self-hosted",
      nameKey: "landing.plan.selfHosted.name",
      audienceKey: "landing.plan.selfHosted.audience",
      featureKeys: sharedFeatures,
    },
  ],
};
