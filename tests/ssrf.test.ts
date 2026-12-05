import { describe, it, expect } from "vitest";
import { isPrivateIp, resolveAndValidateUrl } from "../src/server/lib/ssrf.js";

describe("SSRF protection", () => {
  it("blocks private IPv4 ranges", () => {
    expect(isPrivateIp("127.0.0.1")).toBe(true);
    expect(isPrivateIp("10.0.0.1")).toBe(true);
    expect(isPrivateIp("172.16.0.1")).toBe(true);
    expect(isPrivateIp("172.31.255.255")).toBe(true);
    expect(isPrivateIp("192.168.1.1")).toBe(true);
    expect(isPrivateIp("169.254.169.254")).toBe(true);
    expect(isPrivateIp("8.8.8.8")).toBe(false);
  });

  it("blocks IPv6 loopback and ULA", () => {
    expect(isPrivateIp("::1")).toBe(true);
    expect(isPrivateIp("fd00::1")).toBe(true);
    expect(isPrivateIp("fc00::1")).toBe(true);
    expect(isPrivateIp("fe80::1")).toBe(true);
  });

  it("rejects URLs that resolve to private IPs (DNS rebinding simulated)", async () => {
    const lookup = async () => [{ address: "10.0.0.5", family: 4 }];
    await expect(
      resolveAndValidateUrl("https://example.com/hook", { allowPrivateNetworks: false, allowHttp: false }, lookup),
    ).rejects.toThrow(/blocked/i);
  });

  it("rejects DNS that resolves to metadata IP", async () => {
    const lookup = async () => [{ address: "169.254.169.254", family: 4 }];
    await expect(
      resolveAndValidateUrl("https://example.com/hook", { allowPrivateNetworks: false, allowHttp: false }, lookup),
    ).rejects.toThrow(/blocked/i);
  });

  it("rejects localhost and loopback literals in production policy", async () => {
    await expect(
      resolveAndValidateUrl("https://127.0.0.1/hook", { allowPrivateNetworks: false, allowHttp: false }),
    ).rejects.toThrow(/blocked/i);
    await expect(
      resolveAndValidateUrl("http://localhost/hook", { allowPrivateNetworks: false, allowHttp: false }),
    ).rejects.toThrow();
  });

  it("allows localhost only when private networks are explicitly allowed (dev flag)", async () => {
    const res = await resolveAndValidateUrl("http://127.0.0.1:9999/hook", {
      allowPrivateNetworks: true,
      allowHttp: true,
    });
    expect(res.url.hostname).toBe("127.0.0.1");
  });

  it("simulates DNS rebinding: first validation sees public, rebinding to private is blocked by resolver check", async () => {
    // Simulates an attacker-controlled DNS returning private address at resolution time.
    let calls = 0;
    const lookup = async () => {
      calls++;
      // Even if a previous observation was public, the resolver used at validation time returns private.
      return [{ address: calls === 1 ? "93.184.216.34" : "127.0.0.1", family: 4 }];
    };
    // First call resolves to public: allowed
    const ok = await resolveAndValidateUrl(
      "https://rebind.example/hook",
      { allowPrivateNetworks: false, allowHttp: false },
      lookup,
    );
    expect(ok.addresses[0]).toBe("93.184.216.34");
    // Second call (rebinding) resolves to private: blocked
    await expect(
      resolveAndValidateUrl("https://rebind.example/hook", { allowPrivateNetworks: false, allowHttp: false }, lookup),
    ).rejects.toThrow(/blocked/i);
  });

  it("rejects redirect targets to private IP by blocking private URLs directly", async () => {
    // Delivery does not follow redirects; additionally URL validation blocks private targets.
    await expect(
      resolveAndValidateUrl("https://169.254.169.254/latest/meta-data", {
        allowPrivateNetworks: false,
        allowHttp: false,
      }),
    ).rejects.toThrow(/blocked/i);
    // http to non-localhost is also blocked
    await expect(
      resolveAndValidateUrl("http://169.254.169.254/latest/meta-data", {
        allowPrivateNetworks: false,
        allowHttp: false,
      }),
    ).rejects.toThrow();
  });
});
