export function normalizeInviteEmail(email: string): string {
  return email.trim().toLowerCase().slice(0, 160);
}

export function isValidInviteEmail(email: string): boolean {
  const clean = normalizeInviteEmail(email);
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(clean) && clean.length <= 160;
}

/**
 * Computes a deterministic Firestore-safe document ID (64 lowercase hex chars)
 * from a normalized lowercase email so raw emails are never used in document paths.
 */
export async function computeBossInviteId(email: string): Promise<string> {
  const clean = normalizeInviteEmail(email);
  const bytes = new TextEncoder().encode(clean);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}
