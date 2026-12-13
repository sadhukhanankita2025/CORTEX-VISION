const configuredApiUrl = import.meta.env.VITE_API_URL?.trim().replace(/\/+$/, '');
const API_URL = configuredApiUrl || (import.meta.env.DEV ? 'http://localhost:5001' : '');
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

function getApiConfigurationError(): string | null {
  if (!API_URL) {
    return 'The backend API is not configured for this deployment. Set VITE_API_URL to the deployed backend URL.';
  }

  let apiUrl: URL;
  try {
    apiUrl = new URL(API_URL);
  } catch {
    return 'VITE_API_URL must be an absolute HTTP or HTTPS backend URL.';
  }

  if (apiUrl.protocol !== 'http:' && apiUrl.protocol !== 'https:') {
    return 'VITE_API_URL must use HTTP or HTTPS.';
  }

  if (
    import.meta.env.PROD &&
    (apiUrl.protocol !== 'https:' ||
      apiUrl.hostname === 'localhost' ||
      apiUrl.hostname === '127.0.0.1' ||
      apiUrl.hostname === '::1')
  ) {
    return 'Production requires VITE_API_URL to use the deployed backend HTTPS URL, not localhost.';
  }

  return null;
}

function getHttpErrorMessage(status: number, path: string): string {
  if (status === 401) {
    return path === '/api/auth/login'
      ? 'Invalid email or password.'
      : 'Your session is missing or expired. Please sign in again.';
  }
  if (status === 403) return 'This request was denied. Refresh your session and try again.';
  if (status === 404) return `The backend endpoint ${path} was not found (404). Check the API URL and backend routes.`;
  if (status >= 500) return `The backend could not complete this request (${status}). Please try again later.`;
  return `The request failed with status ${status}.`;
}

export async function apiRequest<T>(
  path: string,
  init: RequestInit = {}
): Promise<T> {
  const configurationError = getApiConfigurationError();
  if (configurationError) {
    throw new ApiError(configurationError, 0);
  }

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
    const apiOrigin = new URL(API_URL).origin;
    throw new ApiError(
      `Could not reach the backend at ${apiOrigin}. Check that it is running and allows requests from ${window.location.origin} (CORS).`,
      0
    );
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
      typeof message === 'string' ? message : getHttpErrorMessage(response.status, path),
      response.status
    );
  }
  return payload as T;
}
