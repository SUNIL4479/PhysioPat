export class ApiError extends Error {
  status: number;
  details?: unknown;
  constructor(status: number, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

let inMemoryAccessToken: string | null = null;
let inMemoryRefreshToken: string | null = null;
let onTokensUpdated: ((access: string | null, refresh: string | null) => void) | null = null;

export function setAuthTokens(access: string | null, refresh: string | null) {
  inMemoryAccessToken = access;
  inMemoryRefreshToken = refresh;
}

export function registerTokenListener(cb: (access: string | null, refresh: string | null) => void) {
  onTokensUpdated = cb;
}

async function tryRefreshToken(): Promise<string | null> {
  if (!inMemoryRefreshToken) return null;
  const res = await fetch('/api/v1/auth/refresh', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refreshToken: inMemoryRefreshToken }),
  });
  if (!res.ok) {
    inMemoryAccessToken = null;
    inMemoryRefreshToken = null;
    onTokensUpdated?.(null, null);
    return null;
  }
  const data = (await res.json()) as { accessToken: string; refreshToken: string };
  inMemoryAccessToken = data.accessToken;
  inMemoryRefreshToken = data.refreshToken;
  onTokensUpdated?.(data.accessToken, data.refreshToken);
  return data.accessToken;
}

export async function apiRequest<T = unknown>(
  path: string,
  options: RequestInit = {},
  retryOn401 = true
): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (inMemoryAccessToken) {
    headers.set('Authorization', `Bearer ${inMemoryAccessToken}`);
  }

  const res = await fetch(`/api/v1${path}`, {
    ...options,
    headers,
  });

  if (res.status === 401 && retryOn401 && inMemoryRefreshToken && !path.startsWith('/auth/')) {
    const newAccess = await tryRefreshToken();
    if (newAccess) {
      return apiRequest<T>(path, options, false);
    }
  }

  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    json = {};
  }

  if (!res.ok) {
    throw new ApiError(res.status, String(json.error || `Request failed (${res.status})`), json.details);
  }
  return json as T;
}
