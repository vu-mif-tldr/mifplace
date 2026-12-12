import {
  AuthErrorResponseSchema,
  AuthUserResponseSchema,
  type AuthErrorCode,
  type AuthUser,
} from '@mifplace/shared';

// Clerk session integration for API requests and backend user resolution (GET /api/auth/me).

export type TokenGetter = () => Promise<string | null>;

// What the page knows about the visitor from the backend:
// - AuthUser: signed in and allowed to use the canvas
// - 'anonymous': not signed in (401)
// - { denied }: signed into Clerk, but refused by backend policy (e.g. banned, email_not_allowed)
export type Session = AuthUser | 'anonymous' | { denied: AuthErrorCode };

let tokenGetter: TokenGetter | null = null;

// Registers Clerk's getToken() so API calls automatically attach Authorization: Bearer <token>.
export function setTokenGetter(getter: TokenGetter | null): void {
  tokenGetter = getter;
}

export async function getAuthToken(): Promise<string | null> {
  if (!tokenGetter) return null;
  return tokenGetter();
}

// Fetch wrapper that attaches a Clerk Bearer token when a token getter is active.
export async function authFetch(input: string, init?: RequestInit): Promise<Response> {
  const token = await getAuthToken();
  if (!token) {
    return init === undefined ? fetch(input) : fetch(input, init);
  }
  const headers = new Headers(init?.headers);
  headers.set('Authorization', `Bearer ${token}`);
  return fetch(input, { ...init, headers });
}

// Who is signed in according to the backend. Throws when the server cannot be asked:
// the page then offers to try again.
export async function getSession(): Promise<Session> {
  const response = await authFetch('/api/auth/me');
  if (response.status === 401) return 'anonymous';
  if (response.status === 403) {
    const body = AuthErrorResponseSchema.safeParse(await response.json().catch(() => undefined));
    return { denied: body.success && body.data.code ? body.data.code : 'forbidden' };
  }
  if (!response.ok) throw new Error('Could not load the session');
  const body = AuthUserResponseSchema.safeParse(await response.json());
  if (!body.success) throw new Error('The session from the server is invalid');
  return body.data.user;
}
