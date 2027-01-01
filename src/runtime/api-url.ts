const LOOPBACK = /^(?:localhost|127\.\d+\.\d+\.\d+|\[::1\])$/u;

/**
 * Where a test suite sends requests meant for GitHub, without a trailing slash.
 * Returns null unless it is a plain http or https URL.
 */
export function parseApiUrl(input: string): string | null {
  if (input.length > 512 || !URL.canParse(input)) {
    return null;
  }
  const url = new URL(input);
  return (url.protocol === "https:" || url.protocol === "http:") &&
    url.username === "" &&
    url.password === "" &&
    url.search === "" &&
    url.hash === ""
    ? `${url.origin}${url.pathname.replace(/\/+$/u, "")}`
    : null;
}

/** The part of the path GitHub would see, or null for an unrelated URL. */
export function pathBelowApiUrl(url: URL, apiUrl: string): string | null {
  const base = new URL(apiUrl);
  const prefix = base.pathname === "/" ? "" : base.pathname;
  const sameHost =
    url.origin === base.origin ||
    // Test servers often listen on a random port.
    (base.port === "" &&
      LOOPBACK.test(base.hostname) &&
      url.protocol === base.protocol &&
      url.hostname === base.hostname);
  return sameHost && url.pathname.startsWith(`${prefix}/`)
    ? url.pathname.slice(prefix.length)
    : null;
}

/** The `--api-url` that would count a request, or null for GitHub's own hosts. */
export function suggestApiUrl(url: URL): string | null {
  if (
    (url.protocol !== "https:" && url.protocol !== "http:") ||
    /(?:^|\.)(?:github|githubusercontent)\.com$/u.test(url.hostname)
  ) {
    return null;
  }
  const origin = LOOPBACK.test(url.hostname)
    ? `${url.protocol}//${url.hostname}`
    : url.origin;
  return url.pathname.startsWith("/api/v3/") ? `${origin}/api/v3` : origin;
}
