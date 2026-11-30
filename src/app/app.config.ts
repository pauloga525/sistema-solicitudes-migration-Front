import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { ApplicationConfig, LOCALE_ID, inject, provideAppInitializer, provideBrowserGlobalErrorListeners } from '@angular/core';
import { NavigationError, provideRouter, withComponentInputBinding, withInMemoryScrolling, withNavigationErrorHandler } from '@angular/router';
import { registerLocaleData } from '@angular/common';
import localeEsEc from '@angular/common/locales/es-EC';
import { routes } from './app.routes';
import { authInterceptor } from './core/interceptors/auth.interceptor';
import { SessionService } from './core/auth/session.service';

registerLocaleData(localeEsEc);

/**
 * Después de publicar una versión nueva, una pestaña abierta con la versión anterior pide archivos (chunk-XXXX.js)
 * que ya no existen y falla con "Failed to fetch dynamically imported module". En ese caso se recarga la página
 * una vez hacia la misma dirección, con lo que el navegador toma la versión nueva.
 */
const CHUNK_ERROR = /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|ChunkLoadError|Loading chunk/i;
function reloadOnStaleChunk(e: NavigationError): void {
  if (!CHUNK_ERROR.test(String((e.error as Error | undefined)?.message ?? e.error))) return;
  const key = 'uets-chunk-reload';
  let last = 0;
  try { last = Number(sessionStorage.getItem(key) || 0); sessionStorage.setItem(key, String(Date.now())); } catch { /* sin almacenamiento */ }
  if (Date.now() - last < 30_000) return; // ya se recargó hace poco: no entrar en un ciclo
  location.assign(e.url || location.href);
}

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    // scrollPositionRestoration 'top' reemplaza al componente ScrollToTop del original.
    provideRouter(routes, withComponentInputBinding(), withInMemoryScrolling({ scrollPositionRestoration: 'top' }),
      withNavigationErrorHandler(reloadOnStaleChunk)),
    provideHttpClient(withInterceptors([authInterceptor])),
    { provide: LOCALE_ID, useValue: 'es-EC' },
    // Antes de la primera navegación se pregunta al servidor quién es el usuario (cookie HttpOnly).
    provideAppInitializer(() => inject(SessionService).load()),
  ],
};
