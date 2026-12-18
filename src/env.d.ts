// eslint-disable-next-line @typescript-eslint/triple-slash-reference
/// <reference path="../.astro/types.d.ts" />
/// <reference types="astro/client" />
/// <reference types="vite/client" />
/// <reference types="../vendor/integration/types.d.ts" />

// Fontsource packages ship CSS only (no type declarations); declare them so
// side-effect imports type-check under TypeScript 6 strict (ts2882).
declare module '@fontsource-variable/*';
declare module '@fontsource/*';

// Cloudflare Workers runtime module (vars, secrets, and bindings), used by
// on-demand routes like src/pages/api/contact.ts. Minimal declaration so the
// base template doesn't need @cloudflare/workers-types; if a client site later
// runs `wrangler types`, replace this with the generated declarations.
declare module 'cloudflare:workers' {
  export const env: Record<string, unknown>;
}

// Build-time env vars (from .env). Runtime secrets on Cloudflare are read via
// `cloudflare:workers` instead — see src/pages/api/contact.ts.
interface ImportMetaEnv {
  readonly PUBLIC_TURNSTILE_SITE_KEY?: string;
  readonly TURNSTILE_SECRET_KEY?: string;
  readonly BREVO_API_KEY?: string;
  readonly BREVO_SENDER_EMAIL?: string;
  readonly BREVO_SENDER_NAME?: string;
  readonly CONTACT_TO_EMAIL?: string;
  readonly CONTACT_TO_NAME?: string;
}
interface ImportMeta {
  readonly env: ImportMetaEnv;
}

// This build's id, injected by `vite.define` in astro.config.ts. Undefined
// under vitest, which doesn't load the Astro config.
declare const __CI_BUILD_ID__: string | undefined;

// Auth: the logged-in editor (set by src/middleware.ts on server-rendered routes).
declare namespace App {
  interface Locals {
    user: import('~/lib/auth').User | null;
    /** The session lookup failed (database fault): not the same as signed out. */
    sessionError?: boolean;
    /** Context link for the front-end admin bar (see AdminBar.astro). */
    adminEdit?: { href: string; label: string };
  }
}
