export function buildOpenApiSpec(baseUrl: string) {
  return {
    openapi: "3.1.0",
    info: {
      title: "Hookline API",
      version: "0.1.0",
      description: "Webhook delivery and connectors API.",
    },
    servers: [{ url: baseUrl }],
    components: {
      securitySchemes: {
        bearerAuth: { type: "http", scheme: "bearer" },
      },
    },
    security: [{ bearerAuth: [] }],
    paths: {
      "/v1/messages": {
        post: {
          summary: "Send a message (event)",
          parameters: [{ name: "Idempotency-Key", in: "header", required: false, schema: { type: "string" } }],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["application_uid", "event_type", "payload"],
                  properties: {
                    application_uid: { type: "string" },
                    event_type: { type: "string" },
                    payload: {},
                  },
                },
              },
            },
          },
          responses: { "201": { description: "Created" }, "200": { description: "Deduped" } },
        },
        get: { summary: "List messages", responses: { "200": { description: "OK" } } },
      },
      "/v1/messages/{uid}": {
        get: {
          summary: "Get a message",
          parameters: [{ name: "uid", in: "path", required: true, schema: { type: "string" } }],
          responses: { "200": { description: "OK" } },
        },
      },
      "/v1/messages/{uid}/attempts": {
        get: {
          summary: "List message attempts",
          parameters: [{ name: "uid", in: "path", required: true, schema: { type: "string" } }],
          responses: { "200": { description: "OK" } },
        },
      },
      "/v1/endpoints": {
        get: { summary: "List endpoints", responses: { "200": { description: "OK" } } },
        post: {
          summary: "Create endpoint",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["url"],
                  properties: {
                    url: { type: "string" },
                    description: { type: "string" },
                    event_types: { type: "array", items: { type: "string" } },
                    application_uid: { type: "string" },
                    connector_type: { type: "string" },
                    connector_config: {},
                  },
                },
              },
            },
          },
          responses: { "201": { description: "Created" } },
        },
      },
      "/v1/endpoints/{uid}": {
        get: {
          summary: "Get endpoint",
          parameters: [{ name: "uid", in: "path", required: true, schema: { type: "string" } }],
          responses: { "200": { description: "OK" } },
        },
        patch: {
          summary: "Update endpoint",
          parameters: [{ name: "uid", in: "path", required: true, schema: { type: "string" } }],
          responses: { "200": { description: "OK" } },
        },
        delete: {
          summary: "Disable endpoint",
          parameters: [{ name: "uid", in: "path", required: true, schema: { type: "string" } }],
          responses: { "204": { description: "Deleted" } },
        },
      },
      "/v1/deliveries/{id}/replay": {
        post: {
          summary: "Replay a delivery",
          parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
          responses: { "200": { description: "OK" } },
        },
      },
      "/v1/recover": {
        post: {
          summary: "Recover failed deliveries since date",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["since"],
                  properties: { since: { type: "string", format: "date-time" } },
                },
              },
            },
          },
          responses: { "200": { description: "OK" } },
        },
      },
      "/v1/applications": {
        get: { summary: "List applications", responses: { "200": { description: "OK" } } },
        post: { summary: "Create application", responses: { "201": { description: "Created" } } },
      },
      "/v1/connectors": {
        get: { summary: "List connectors", responses: { "200": { description: "OK" } } },
      },
    },
  } as const;
}
