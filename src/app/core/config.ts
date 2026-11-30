declare global {
  interface Window {
    __env?: { apiUrl?: string; googleClientId?: string };
  }
}

/**
 * URL del backend. Por defecto `/api` en el mismo origen (proxy de desarrollo o del servidor web):
 * así la cookie de sesión y el token CSRF viajan sin CORS de terceros.
 */
export const API_URL: string = (window.__env?.apiUrl ?? '/api').replace(/\/$/, '');

/** ID de cliente de Google de respaldo (env.js): el botón de Google se muestra aunque el servidor no responda. */
export const GOOGLE_CLIENT_ID_FALLBACK: string | null = window.__env?.googleClientId?.trim() || null;
