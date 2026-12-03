/**
 * The site's public origin — what QR codes and shareable links are built from.
 *
 * The hall QR and the per-team deep links must lead to the PUBLIC address
 * (the customer's tunnel domain), not to whatever `window.location` happens
 * to be on the host's laptop (localhost:8080). `VITE_PUBLIC_URL` overrides at
 * build time (compose.prod.yaml passes it through); in dev builds the local
 * origin is the right answer.
 */
export function publicUrl(): string {
  const configured = import.meta.env.VITE_PUBLIC_URL
  if (configured) return String(configured).replace(/\/$/, '')
  if (import.meta.env.DEV) return window.location.origin
  return 'https://world-arena.a.2na.am'
}

/** The deep link a team's QR carries: the welcome page with the code prefilled. */
export function teamJoinUrl(joinCode: string): string {
  return `${publicUrl()}/?code=${encodeURIComponent(joinCode)}`
}
