import os from 'node:os';

export type AddressKind = 'tailscale' | 'lan' | 'other';

export interface NetworkAddress {
  address: string;
  iface: string;
  kind: AddressKind;
  url: string;
}

export interface AccessUrls {
  /** URL the server can use to reach itself locally (for health checks). */
  localUrl: string;
  /** Best URL to show in the QR code. */
  primaryUrl: string;
  /** All candidate URLs, token included, primary first. */
  urls: string[];
  phoneReachable: boolean;
  loopback: boolean;
  note?: string;
}

/**
 * Parses a dotted-quad IPv4 string into its four octets, or null when it is
 * malformed. Every octet must be a plain decimal number from 0 to 255: Number()
 * alone is too loose ("100.64.0." and "100.0x40.0.1" both look like valid
 * Tailscale addresses through it).
 */
function parseIpv4Octets(ip: string): number[] | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  const octets: number[] = [];
  for (const part of parts) {
    // `$` alone also matches before a trailing line terminator, so require the
    // true end of the string to reject values such as "100.64.0.1\n".
    if (!/^(?:0|[1-9][0-9]{0,2})$(?![\s\S])/.test(part)) return null;
    const value = Number(part);
    if (value > 255) return null;
    octets.push(value);
  }
  return octets;
}

export function isTailscaleIp(ip: string): boolean {
  const octets = parseIpv4Octets(ip);
  if (!octets) return false;
  const [a, b] = octets;
  return a === 100 && b! >= 64 && b! <= 127;
}

export function isPrivateLanIp(ip: string): boolean {
  const octets = parseIpv4Octets(ip);
  if (!octets) return false;
  const [a, b] = octets;
  if (a === 10) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b! >= 16 && b! <= 31) return true;
  return false;
}

/** Lowercase host without IPv6 brackets or a trailing DNS root dot. */
function normalizeHostLiteral(host: string): string {
  let h = host.trim().toLowerCase();
  if (h.startsWith('[') && h.endsWith(']')) h = h.slice(1, -1);
  if (h.endsWith('.') && !h.includes(':')) h = h.slice(0, -1);
  return h;
}

function isIpv4Loopback(ip: string): boolean {
  // Reuse the strict dotted-quad parser so leading-zero octets such as
  // "127.0.0.08" or "127.00.0.1" are rejected consistently with
  // isTailscaleIp / isPrivateLanIp instead of being taken as loopback.
  const octets = parseIpv4Octets(ip);
  return octets !== null && octets[0] === 127;
}

/** Canonical IPv6 literal as WHATWG URL serialises it (e.g. "::ffff:7f00:1"), or null when it is not one. */
function canonicalIpv6(host: string): string | null {
  if (!host.includes(':')) return null;
  try {
    // WHATWG URL parsing expands and canonicalises IPv6 literals, so ::1 and IPv4-mapped
    // addresses are recognised in every valid spelling, whichever zero run is compressed.
    return new URL(`http://[${host}]/`).hostname.slice(1, -1);
  } catch {
    return null;
  }
}

export function isLoopbackHost(host: string): boolean {
  const h = normalizeHostLiteral(host);
  if (h === 'localhost') return true;
  // IPv4 loopback is the whole 127.0.0.0/8 block, not just 127.0.0.1.
  if (isIpv4Loopback(h)) return true;
  // ::1 in any valid IPv6 spelling, plus IPv4-mapped loopback (dotted or hex form).
  // Canonicalising first turns every mapped spelling into "::ffff:XXXX:YYYY", so the
  // high 16 bits of the IPv4 address are always the first hextet after the prefix
  // (e.g. "::0:ffff:7f00:1" and "0::ffff:127.0.0.1" both mean 127.0.0.1).
  const v6 = canonicalIpv6(h);
  if (v6 === null) return false;
  if (v6 === '::1') return true;
  const mapped = /^::ffff:([0-9a-f]{1,4}):[0-9a-f]{1,4}$/.exec(v6);
  if (mapped === null) return false;
  const high = Number.parseInt(mapped[1]!, 16);
  return high >= 0x7f00 && high <= 0x7fff;
}

export function isWildcardHost(host: string): boolean {
  const h = normalizeHostLiteral(host);
  if (h === '' || h === '0.0.0.0') return true;
  if (!h.includes(':')) return false;
  try {
    // WHATWG URL canonicalises every IPv6 unspecified spelling (::, ::0, 0::,
    // uncompressed zero hextets) to [::], so none of them look like a real host.
    return new URL(`http://[${h}]/`).hostname === '[::]';
  } catch {
    return false;
  }
}

function formatHostForUrl(host: string): string {
  return host.includes(':') && !host.startsWith('[') ? `[${host}]` : host;
}

/** Enumerates non-internal IPv4 addresses, Tailscale first, then LAN, then other. */
export function listNetworkAddresses(port: number): NetworkAddress[] {
  const found: NetworkAddress[] = [];
  const seen = new Set<string>();
  const interfaces = os.networkInterfaces();
  for (const [iface, entries] of Object.entries(interfaces)) {
    for (const entry of entries ?? []) {
      const familyV4 = entry.family === 'IPv4' || (entry.family as unknown as number) === 4;
      if (!familyV4 || entry.internal) continue;
      if (entry.address.startsWith('169.254.')) continue;
      if (seen.has(entry.address)) continue;
      seen.add(entry.address);
      const kind: AddressKind = isTailscaleIp(entry.address)
        ? 'tailscale'
        : isPrivateLanIp(entry.address)
          ? 'lan'
          : 'other';
      found.push({
        address: entry.address,
        iface: iface ?? 'unknown',
        kind,
        url: `http://${entry.address}:${port}`,
      });
    }
  }
  const rank: Record<AddressKind, number> = { tailscale: 0, lan: 1, other: 2 };
  found.sort((a, b) => rank[a.kind] - rank[b.kind] || a.address.localeCompare(b.address));
  return found;
}

export function normalizePublicUrl(raw: string): string {
  let url = raw.trim();
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) url = `http://${url}`;
  return url.replace(/\/+$/, '');
}

export interface BuildAccessUrlsOptions {
  bindHost: string;
  port: number;
  token: string;
  publicUrl?: string;
}

export function buildAccessUrls(options: BuildAccessUrlsOptions): AccessUrls {
  const { bindHost, port, token } = options;
  const withToken = (base: string): string =>
    `${base.replace(/\/+$/, '')}/?token=${encodeURIComponent(token)}`;

  const wildcardBind = isWildcardHost(bindHost);
  const loopbackBind = isLoopbackHost(bindHost);
  // A server bound to a specific loopback address (127.0.0.2, ::1) only
  // answers on that address, so its local URL must use it instead of
  // 127.0.0.1. Plain localhost / 127.0.0.1 keep the friendly localhost base.
  const normalizedBind = normalizeHostLiteral(bindHost);
  const specificLoopback =
    loopbackBind && normalizedBind !== 'localhost' && normalizedBind !== '127.0.0.1'
      ? `http://${formatHostForUrl(normalizedBind)}:${port}`
      : null;
  const localBase =
    wildcardBind || loopbackBind
      ? (specificLoopback ?? `http://127.0.0.1:${port}`)
      : `http://${formatHostForUrl(bindHost)}:${port}`;

  if (options.publicUrl && options.publicUrl.trim() !== '') {
    const pub = normalizePublicUrl(options.publicUrl);
    const url = withToken(pub);
    return {
      localUrl: localBase,
      primaryUrl: url,
      urls: [url],
      phoneReachable: true,
      loopback: loopbackBind,
    };
  }

  let bases: string[] = [];
  let phoneReachable = false;

  if (wildcardBind) {
    const nets = listNetworkAddresses(port);
    bases = nets.map((n) => n.url);
    if (bases.length === 0) {
      bases = [`http://localhost:${port}`];
    } else {
      bases.push(`http://localhost:${port}`);
      phoneReachable = true;
    }
  } else if (loopbackBind) {
    bases = [specificLoopback ?? `http://localhost:${port}`];
    phoneReachable = false;
  } else {
    bases = [`http://${formatHostForUrl(bindHost)}:${port}`, `http://localhost:${port}`];
    phoneReachable = true;
  }

  const urls = Array.from(new Set(bases)).map(withToken);
  const primaryUrl = urls[0] ?? withToken(`http://localhost:${port}`);
  const result: AccessUrls = {
    localUrl: localBase,
    primaryUrl,
    urls,
    phoneReachable,
    loopback: loopbackBind,
  };
  if (!phoneReachable) {
    // Name the address the server actually listens on. Binding 127.0.0.2 or
    // ::1 means phones cannot reach that address, not 127.0.0.1.
    const shownHost =
      loopbackBind && normalizedBind !== 'localhost' ? formatHostForUrl(normalizedBind) : '127.0.0.1';
    result.note =
      `Phones cannot reach ${shownHost}. Re-run with --host (LAN) or --public-url https://… (Tailscale Serve).`;
  }
  return result;
}
