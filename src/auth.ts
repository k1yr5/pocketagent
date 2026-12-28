import crypto from 'node:crypto';

/**
 * Constant-time token comparison. Both sides are hashed first so differing
 * lengths neither throw nor leak length through timing.
 */
export function timingSafeTokenEqual(provided: string | null | undefined, expected: string | null | undefined): boolean {
  if (typeof provided !== 'string' || typeof expected !== 'string') return false;
  if (provided === '' || expected === '') return false;
  const a = crypto.createHash('sha256').update(provided, 'utf8').digest();
  const b = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(a, b);
}

export function generateToken(bytes = 24): string {
  if (!Number.isInteger(bytes) || bytes <= 0) {
    throw new RangeError('token byte length must be a positive integer');
  }
  return crypto.randomBytes(bytes).toString('base64url');
}

/** Extracts a bearer token from `Authorization: Bearer …` or `?token=…`. */
export function extractToken(
  headers: { authorization?: string | string[] | undefined },
  url: URL,
): string | null {
  const header = headers.authorization;
  if (typeof header === 'string') {
    const match = /^Bearer\s+(.+)$/i.exec(header.trim());
    const bearer = match?.[1]?.trim();
    if (bearer) return bearer;
  }
  const queryToken = url.searchParams.get('token');
  if (queryToken) return queryToken;
  return null;
}

/** Masks a token for logs / non-secret displays. */
export function maskToken(token: string): string {
  if (token.length <= 8) return '••••';
  return `${token.slice(0, 4)}…${token.slice(-4)}`;
}
