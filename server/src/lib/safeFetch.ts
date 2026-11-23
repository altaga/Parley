import dns from 'node:dns/promises';
import net from 'node:net';

export class SsrfBlockedError extends Error {
  readonly code = 'SSRF_BLOCKED';
  constructor(message: string) {
    super(message);
    this.name = 'SsrfBlockedError';
  }
}

export interface SafeFetchOptions extends Omit<RequestInit, 'redirect' | 'signal'> {
  readonly allowedHosts: ReadonlySet<string>;
  readonly timeoutMs?: number;
  readonly allowHttpForTests?: boolean;
  readonly lookupFn?: (hostname: string) => Promise<ReadonlyArray<{ address: string; family: number }>>;
}

function parseIpv4ToInt(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const octet = Number(part);
    if (octet < 0 || octet > 255) return null;
    value = (value << 8) | octet;
  }
  return value >>> 0;
}

function isIpv4InCidr(ipInt: number, baseIp: string, prefixBits: number): boolean {
  const baseInt = parseIpv4ToInt(baseIp);
  if (baseInt === null) return false;
  const mask = prefixBits === 0 ? 0 : (0xffffffff << (32 - prefixBits)) >>> 0;
  return (ipInt & mask) === (baseInt & mask);
}

/**
 * Returns true if an IPv4 or IPv6 literal is loopback, private, link-local,
 * carrier-grade NAT, metadata, multicast, or unspecified.
 */
export function isRestrictedIp(rawAddress: string): boolean {
  const zoneIdx = rawAddress.indexOf('%');
  const address = (zoneIdx >= 0 ? rawAddress.slice(0, zoneIdx) : rawAddress).toLowerCase();

  if (net.isIPv4(address)) {
    const ipInt = parseIpv4ToInt(address);
    if (ipInt === null) return true;
    return (
      isIpv4InCidr(ipInt, '0.0.0.0', 8) ||
      isIpv4InCidr(ipInt, '10.0.0.0', 8) ||
      isIpv4InCidr(ipInt, '100.64.0.0', 10) ||
      isIpv4InCidr(ipInt, '127.0.0.0', 8) ||
      isIpv4InCidr(ipInt, '169.254.0.0', 16) ||
      isIpv4InCidr(ipInt, '172.16.0.0', 12) ||
      isIpv4InCidr(ipInt, '192.0.0.0', 24) ||
      isIpv4InCidr(ipInt, '192.0.2.0', 24) ||
      isIpv4InCidr(ipInt, '192.168.0.0', 16) ||
      isIpv4InCidr(ipInt, '198.18.0.0', 15) ||
      isIpv4InCidr(ipInt, '198.51.100.0', 24) ||
      isIpv4InCidr(ipInt, '203.0.113.0', 24) ||
      isIpv4InCidr(ipInt, '224.0.0.0', 4) ||
      isIpv4InCidr(ipInt, '240.0.0.0', 4)
    );
  }

  if (net.isIPv6(address)) {
    if (address === '::' || address === '::1') return true;

    if (address.startsWith('::ffff:')) {
      const tail = address.slice('::ffff:'.length);
      if (net.isIPv4(tail)) {
        return isRestrictedIp(tail);
      }
      const hexMatch = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(tail);
      if (hexMatch) {
        const hi = Number.parseInt(hexMatch[1], 16);
        const lo = Number.parseInt(hexMatch[2], 16);
        const ipv4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
        return isRestrictedIp(ipv4);
      }
      return true;
    }

    const firstHextet = address.split(':')[0] || '0';
    const firstVal = Number.parseInt(firstHextet, 16);
    if (Number.isNaN(firstVal)) return true;
    if ((firstVal & 0xfe00) === 0xfc00) return true;
    if ((firstVal & 0xffc0) === 0xfe80) return true;
    if ((firstVal & 0xff00) === 0xff00) return true;
    return false;
  }

  return true;
}

async function defaultLookup(hostname: string): Promise<ReadonlyArray<{ address: string; family: number }>> {
  return dns.lookup(hostname, { all: true, verbatim: true });
}

/**
 * SSRF-hardened outbound fetch helper for server-side upstream calls.
 * Enforces HTTPS, exact hostname allowlists, DNS checks outside restricted CIDRs,
 * explicit timeouts, and disabled redirects.
 */
export async function safeFetch(target: string | URL, options: SafeFetchOptions): Promise<globalThis.Response> {
  let url: URL;
  try {
    url = target instanceof URL ? new URL(target.toString()) : new URL(target);
  } catch {
    throw new SsrfBlockedError('Invalid upstream URL.');
  }

  const allowedProtocol = options.allowHttpForTests
    ? url.protocol === 'https:' || url.protocol === 'http:'
    : url.protocol === 'https:';
  if (!allowedProtocol) {
    throw new SsrfBlockedError(`Disallowed upstream protocol: ${url.protocol}`);
  }

  if (url.username || url.password) {
    throw new SsrfBlockedError('Credentials in upstream URL are disallowed.');
  }

  const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!hostname || !options.allowedHosts.has(hostname)) {
    throw new SsrfBlockedError(`Upstream host is not in allowlist: ${hostname || '(empty)'}`);
  }

  if (net.isIP(hostname)) {
    if (isRestrictedIp(hostname)) {
      throw new SsrfBlockedError(`Direct IP target is restricted: ${hostname}`);
    }
  } else {
    const lookup = options.lookupFn ?? defaultLookup;
    const records = await lookup(hostname);
    if (!records || records.length === 0) {
      throw new SsrfBlockedError(`DNS resolution returned no addresses for ${hostname}`);
    }
    for (const record of records) {
      if (isRestrictedIp(record.address)) {
        throw new SsrfBlockedError(`Resolved IP for ${hostname} is restricted.`);
      }
    }
  }

  const {
    allowedHosts: _allowedHosts,
    timeoutMs = 10_000,
    allowHttpForTests: _allowHttpForTests,
    lookupFn: _lookupFn,
    ...fetchInit
  } = options;

  return fetch(url.toString(), {
    ...fetchInit,
    redirect: 'error',
    signal: AbortSignal.timeout(timeoutMs),
  });
}
