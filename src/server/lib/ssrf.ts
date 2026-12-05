import dns from "node:dns/promises";
import net from "node:net";

export interface SsrfPolicy {
  allowPrivateNetworks: boolean;
  allowHttp: boolean;
}

export interface LookupResult {
  address: string;
  family: number;
}

export type DnsLookup = (hostname: string) => Promise<LookupResult[]>;

const defaultLookup: DnsLookup = async (hostname) => {
  const results = await dns.lookup(hostname, { all: true, verbatim: true });
  return results.map((r) => ({ address: r.address, family: r.family }));
};

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split(".").map((n) => Number(n));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b] = parts as [number, number, number, number];
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 127) return true; // loopback
  if (a === 100 && b >= 64 && b <= 127) return true; // carrier-grade NAT
  if (a === 169 && b === 254) return true; // link-local / metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 192 && b === 0 && (parts[2] === 0 || parts[2] === 2)) return true; // 192.0.0.0/24, 192.0.2.0/24
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmarking
  if (a === 198 && b === 51) return true; // documentation
  if (a === 203 && b === 0) return true; // documentation
  if (a >= 224) return true; // multicast/reserved
  if (a === 255) return true;
  return false;
}

function isPrivateIpv6(ip: string): boolean {
  const normalized = ip.toLowerCase();
  if (normalized === "::" || normalized === "::1") return true; // unspecified/loopback
  if (normalized.startsWith("fe80:")) return true; // link-local
  if (normalized.startsWith("fc") || normalized.startsWith("fd")) return true; // ULA fc00::/7
  if (normalized.startsWith("ff")) return true; // multicast
  if (normalized.startsWith("::ffff:")) {
    // IPv4-mapped
    const mapped = normalized.slice("::ffff:".length);
    if (net.isIP(mapped) === 4) return isPrivateIpv4(mapped);
    // dotted-quad hex form not expected from node, but be safe
    return true;
  }
  // 100::/64 discard prefix
  if (normalized.startsWith("100:") || normalized.startsWith("0100:")) return true;
  // 2001:db8::/32 documentation
  if (normalized.startsWith("2001:db8:")) return true;
  return false;
}

export function isPrivateIp(ip: string): boolean {
  const family = net.isIP(ip);
  if (family === 4) return isPrivateIpv4(ip);
  if (family === 6) return isPrivateIpv6(ip);
  return true;
}

export function isLocalhostHost(hostname: string): boolean {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1";
}

export function assertSafeUrl(rawUrl: string, policy: SsrfPolicy): URL {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error("Invalid URL");
  }
  if (url.username || url.password) throw new Error("URL must not contain credentials");
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error("Only http/https URLs are allowed");
  }
  if (url.protocol === "http:") {
    const allowHttp = policy.allowHttp && (policy.allowPrivateNetworks || isLocalhostHost(url.hostname));
    if (!allowHttp) throw new Error("Only https URLs are allowed");
  }
  if (!url.hostname) throw new Error("URL hostname is required");
  // Block literal private IPs early
  const literalIp = net.isIP(url.hostname);
  if (literalIp && isPrivateIp(url.hostname) && !policy.allowPrivateNetworks) {
    throw new Error("Destination resolves to a blocked network");
  }
  if (isLocalhostHost(url.hostname) && !policy.allowPrivateNetworks) {
    throw new Error("Destination resolves to a blocked network");
  }
  return url;
}

export async function resolveAndValidateUrl(
  rawUrl: string,
  policy: SsrfPolicy,
  lookup: DnsLookup = defaultLookup,
): Promise<{ url: URL; addresses: string[] }> {
  const url = assertSafeUrl(rawUrl, policy);
  const hostname = url.hostname;

  // literal IP
  if (net.isIP(hostname)) {
    if (!policy.allowPrivateNetworks && isPrivateIp(hostname)) {
      throw new Error("Destination resolves to a blocked network");
    }
    return { url, addresses: [hostname] };
  }

  if (policy.allowPrivateNetworks && isLocalhostHost(hostname)) {
    return { url, addresses: [hostname] };
  }

  let results: LookupResult[];
  try {
    results = await lookup(hostname);
  } catch {
    throw new Error("DNS resolution failed");
  }
  if (results.length === 0) throw new Error("DNS resolution returned no addresses");

  for (const r of results) {
    if (!policy.allowPrivateNetworks && isPrivateIp(r.address)) {
      throw new Error("Destination resolves to a blocked network");
    }
  }
  return { url, addresses: results.map((r) => r.address) };
}
