// Pair a short-lived completion token with the immediate React navigation.
// Reloads reset it; old result URLs and abandoned navigation cannot consume it.
let pendingInvite: { attemptId: string; token: string } | null = null;

export function markSupportInvite(attemptId: string): string {
  const token = crypto.randomUUID();
  pendingInvite = { attemptId, token };
  return token;
}

export function consumeSupportInvite(attemptId: string, token: unknown): boolean {
  const pending = pendingInvite;
  pendingInvite = null;
  return pending !== null && pending.attemptId === attemptId && pending.token === token;
}
