import "server-only";

/** Server-side wall clock in ms. Isolated so server components don't call Date.now() during render. */
export function serverNowMs(): number {
  return Date.now();
}
