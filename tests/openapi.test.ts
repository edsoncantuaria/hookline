import { describe, it, expect } from "vitest";
import { buildOpenApiSpec } from "../src/server/openapi.js";

describe("OpenAPI spec", () => {
  it("is a valid 3.1 document with required paths", () => {
    const spec = buildOpenApiSpec("http://127.0.0.1:3000") as unknown as {
      openapi: string;
      info: { title: string };
      servers: Array<{ url: string }>;
      components: { securitySchemes: { bearerAuth: { type: string } } };
      paths: Record<
        string,
        Record<string, { responses?: Record<string, unknown>; requestBody?: { required?: boolean } }>
      >;
    };
    expect(spec.openapi).toBe("3.1.0");
    expect(spec.info.title).toBe("Hookline API");
    expect(spec.servers[0]!.url).toBe("http://127.0.0.1:3000");
    expect(spec.components.securitySchemes.bearerAuth.type).toBe("http");

    const paths = Object.keys(spec.paths);
    for (const required of [
      "/v1/messages",
      "/v1/messages/{uid}",
      "/v1/messages/{uid}/attempts",
      "/v1/endpoints",
      "/v1/endpoints/{uid}",
      "/v1/deliveries/{id}/replay",
      "/v1/recover",
      "/v1/applications",
    ]) {
      expect(paths).toContain(required);
    }

    // basic shape checks
    expect(spec.paths["/v1/messages"]!.post!.responses!["201"]).toBeTruthy();
    expect(spec.paths["/v1/messages"]!.get!.responses!["200"]).toBeTruthy();
    expect(spec.paths["/v1/endpoints"]!.post!.requestBody!.required).toBe(true);
  });
});
