import type { AddressInfo } from "node:net";

export type PolicyRequest = Readonly<{
  method: string;
  url: string;
  host: string | undefined;
  origin: string | undefined;
  secFetchSite: string | undefined;
}>;

export type PolicyDecision =
  | Readonly<{ allowed: true }>
  | Readonly<{ allowed: false; reason: string }>;

const allow: PolicyDecision = { allowed: true };
const deny = (reason: string): PolicyDecision => ({ allowed: false, reason });

const ipv4Pattern = /^(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?:\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;
const hostnamePattern =
  /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/;
const bracketedIpv6Pattern = /^\[[0-9a-f:.]+\]$/;
const portPattern = /^(?:[1-9]\d{0,4})$/;

/**
 * Parses an RFC 3986 `host:port` authority with an explicit port. Returns the
 * lowercase canonical form, or undefined when the authority is malformed.
 */
export const parseAuthority = (authority: string): string | undefined => {
  const lowered = authority.toLowerCase();
  const separator = lowered.lastIndexOf(":");
  if (separator <= 0) {
    return undefined;
  }
  const hostname = lowered.slice(0, separator);
  const port = lowered.slice(separator + 1);
  if (!portPattern.test(port) || Number(port) > 65_535) {
    return undefined;
  }
  const validHost =
    ipv4Pattern.test(hostname) ||
    bracketedIpv6Pattern.test(hostname) ||
    (hostnamePattern.test(hostname) && !/^[\d.]+$/.test(hostname));
  return validHost ? `${hostname}:${port}` : undefined;
};

/** Builds the session authority from the socket the server actually bound. */
export const authorityFromAddress = (
  address: AddressInfo | string | null,
): string | undefined => {
  if (address === null || typeof address === "string") {
    return undefined;
  }
  const hostname = address.family === "IPv6" ? `[${address.address}]` : address.address;
  return parseAuthority(`${hostname}:${address.port}`);
};

export const isAllowedHost = (host: string | undefined, sessionAuthority: string): boolean =>
  host !== undefined && parseAuthority(host) === sessionAuthority;

export const isAllowedOrigin = (origin: string, sessionAuthority: string): boolean => {
  const prefix = "http://";
  if (!origin.toLowerCase().startsWith(prefix)) {
    return false;
  }
  return parseAuthority(origin.slice(prefix.length)) === sessionAuthority;
};

const isApiPath = (url: string): boolean => url === "/api" || url.startsWith("/api/") || url.startsWith("/api?");

const isSafeNavigation = (method: string): boolean => method === "GET" || method === "HEAD";

/**
 * Applies the Host, Origin, and Fetch Metadata policy from decision A3. The
 * session cookie is checked separately; both run before any route handler.
 */
export const evaluateRequestPolicy = (
  request: PolicyRequest,
  sessionAuthority: string | undefined,
): PolicyDecision => {
  if (sessionAuthority === undefined) {
    return deny("server is not bound");
  }
  if (!isAllowedHost(request.host, sessionAuthority)) {
    return deny("host");
  }
  if (!isApiPath(request.url) && isSafeNavigation(request.method)) {
    return allow;
  }
  if (request.origin !== undefined) {
    if (!isAllowedOrigin(request.origin, sessionAuthority)) {
      return deny("origin");
    }
    if (request.secFetchSite !== undefined && request.secFetchSite !== "same-origin") {
      return deny("fetch metadata");
    }
    return allow;
  }
  return request.secFetchSite === "same-origin" ? allow : deny("missing same-origin signal");
};
