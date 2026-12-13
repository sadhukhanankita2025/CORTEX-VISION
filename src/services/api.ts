const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000';
let csrfToken: string | null = null;

export class ApiError extends Error {
  constructor(message: string, public readonly status: number) {
    super(message);
    this.name = 'ApiError';
  }
}

export const setCsrfToken = (token: string | null) => {
  csrfToken = token;
};

export async function apiRequest<T>(
  path: string,
  init: RequestInit = {}
): Promise<T> {
  const headers = new Headers(init.headers);
  const method = (init.method || 'GET').toUpperCase();
  if (init.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method) && csrfToken) {
    headers.set('X-CSRF-Token', csrfToken);
  }

  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      ...init,
      method,
      headers,
      credentials: 'include',
    });
  } catch {
    throw new Error('Unable to connect to the authentication service. Please try again.');
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }
  if (!response.ok) {
    const message = typeof payload === 'object' && payload !== null && 'error' in payload
      ? payload.error
      : null;
    if (response.status === 401 && path !== '/api/auth/login') {
      window.dispatchEvent(new Event('cortex:unauthorized'));
    }
    throw new ApiError(
      typeof message === 'string' ? message : `Request failed with status ${response.status}.`,
      response.status
    );
  }
  return payload as T;
}
