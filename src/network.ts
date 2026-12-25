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

export function isTailscaleIp(ip: string): boolean {
  const parts = ip.split('.').map((n) => Number(n));
  return parts.length === 4 && parts[0] === 100 && (parts[1] ?? -1) >= 64 && (parts[1] ?? 999) <= 127;
}

export function isPrivateLanIp(ip: string): boolean {
  const parts = ip.split('.').map((n) => Number(n));
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) return false;
  const [a, b] = parts;
  if (a === 10) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && (b ?? 0) >= 16 && (b ?? 0) <= 31) return true;
  return false;
}

export function isLoopbackHost(host: string): boolean {
  const h = host.trim().toLowerCase();
  return h === '127.0.0.1' || h === 'localhost' || h === '::1' || h === '::ffff:127.0.0.1';
}

export function isWildcardHost(host: string): boolean {
  const h = host.trim();
  return h === '0.0.0.0' || h === '::' || h === '';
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

  const localBase =
    isWildcardHost(bindHost) || isLoopbackHost(bindHost)
      ? `http://127.0.0.1:${port}`
      : `http://${formatHostForUrl(bindHost)}:${port}`;

  if (options.publicUrl && options.publicUrl.trim() !== '') {
    const pub = normalizePublicUrl(options.publicUrl);
    const url = withToken(pub);
    return {
      localUrl: localBase,
      primaryUrl: url,
      urls: [url],
      phoneReachable: true,
      loopback: isLoopbackHost(bindHost),
    };
  }

  let bases: string[] = [];
  let phoneReachable = false;

  if (isWildcardHost(bindHost)) {
    const nets = listNetworkAddresses(port);
    bases = nets.map((n) => n.url);
    if (bases.length === 0) {
      bases = [`http://localhost:${port}`];
    } else {
      bases.push(`http://localhost:${port}`);
      phoneReachable = true;
    }
  } else if (isLoopbackHost(bindHost)) {
    bases = [`http://localhost:${port}`];
    phoneReachable = false;
  } else {
    bases = [`http://${formatHostForUrl(bindHost)}:${port}`, `http://localhost:${port}`];
    phoneReachable = !isLoopbackHost(bindHost);
  }

  const urls = Array.from(new Set(bases)).map(withToken);
  const primaryUrl = urls[0] ?? withToken(`http://localhost:${port}`);
  const result: AccessUrls = {
    localUrl: localBase,
    primaryUrl,
    urls,
    phoneReachable,
    loopback: isLoopbackHost(bindHost),
  };
  if (!phoneReachable) {
    result.note =
      'Phones cannot reach 127.0.0.1. Re-run with --host (LAN) or --public-url https://… (Tailscale Serve).';
  }
  return result;
}
