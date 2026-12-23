/**
 * Links that open the playground with a given program: playground.html#code=...
 * The program is UTF-8, base64url-encoded, so it survives any URL.
 */
export const SHARE_PREFIX = 'code=';

export function encodeShared(code: string): string {
  let binary = '';
  for (const byte of new TextEncoder().encode(code)) binary += String.fromCharCode(byte);
  return SHARE_PREFIX + btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** The program in a location hash (without the #), or null when the hash holds none. */
export function decodeShared(hash: string): string | null {
  if (!hash.startsWith(SHARE_PREFIX)) return null;
  try {
    const binary = atob(hash.slice(SHARE_PREFIX.length).replace(/-/g, '+').replace(/_/g, '/'));
    return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(binary, (c) => c.charCodeAt(0)));
  } catch {
    return null;
  }
}
