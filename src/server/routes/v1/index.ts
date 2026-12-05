import type { FastifyInstance } from "fastify";
import { registerApplicationRoutes } from "./applications.js";
import { registerEndpointRoutes } from "./endpoints.js";
import { registerMessageRoutes } from "./messages.js";
import { registerOperationRoutes } from "./operations.js";

export function registerV1Routes(app: FastifyInstance): void {
  registerMessageRoutes(app);
  registerEndpointRoutes(app);
  registerApplicationRoutes(app);
  registerOperationRoutes(app);
}
