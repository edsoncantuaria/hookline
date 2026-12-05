import { describe, it, expect } from "vitest";
import { buildConnectorRequest, validateConnectorInput } from "../registry.js";
import { buildBlingOrderPayload } from "./connector.js";

const order = {
  numero: "1001",
  cliente: { nome: "Ana" },
  itens: [{ codigo: "P1", descricao: "Produto", quantidade: 1, valor: 10 }],
};

describe("bling connector", () => {
  it("builds the order payload", () => {
    const payload = buildBlingOrderPayload(order);
    expect(payload.numero).toBe("1001");
    expect(payload.itens[0]?.descricao).toBe("Produto");
  });

  it("builds a request to the sales orders endpoint", () => {
    const request = buildConnectorRequest(
      "bling",
      order,
      { accessToken: "tok" },
      { dryRun: false, now: new Date(), destinationUrl: "" },
    );
    expect(request.url).toBe("https://www.bling.com.br/Api/v3/pedidos/vendas");
    expect(request.headers.authorization).toBe("Bearer tok");
  });

  it("rejects an order without items", () => {
    expect(() => validateConnectorInput("bling", { numero: "1", cliente: { nome: "Ana" }, itens: [] })).toThrow();
  });
});
