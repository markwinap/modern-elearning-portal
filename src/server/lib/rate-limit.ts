import type { RateLimitConfig } from "~/lib/rate-limit-config";

/**
 * Sliding-window rate limiter with an in-memory store.
 *
 * The store is per-instance and unbounded per key, so expired entries are
 * evicted opportunistically once the map grows past a threshold. For
 * multi-instance deployments, back this with a shared store (e.g. Redis).
 */
class SlidingWindowRateLimiter {
  private store = new Map<string, number[]>();
  private static readonly EVICT_THRESHOLD = 10_000;

  check(key: string, maxRequests: number, windowSeconds: number): boolean {
    const now = Date.now();
    const windowMs = windowSeconds * 1000;
    const timestamps = this.store.get(key) ?? [];
    const valid = timestamps.filter((ts) => now - ts < windowMs);

    if (this.store.size >= SlidingWindowRateLimiter.EVICT_THRESHOLD) {
      this.evictExpired(now);
    }

    if (valid.length >= maxRequests) {
      this.store.set(key, valid);
      return false;
    }

    valid.push(now);
    this.store.set(key, valid);
    return true;
  }

  private evictExpired(now: number) {
    for (const [key, timestamps] of this.store) {
      const valid = timestamps.filter((ts) => now - ts < 3_600_000);
      if (valid.length === 0) {
        this.store.delete(key);
      } else if (valid.length !== timestamps.length) {
        this.store.set(key, valid);
      }
    }
  }
}

const globalRateLimiter = new SlidingWindowRateLimiter();

export function checkRateLimit(
  key: string,
  { maxRequests, windowSeconds }: RateLimitConfig,
): boolean {
  return globalRateLimiter.check(key, maxRequests, windowSeconds);
}

export function getRateLimitKey(options: {
  type: string;
  userId?: string;
  ip: string;
}): string {
  if (options.userId) {
    return `user:${options.userId}:${options.type}`;
  }
  return `ip:${options.ip}:${options.type}`;
}

/**
 * Whether proxy-provided forwarding headers may be trusted for client IP.
 * Vercel (and most PaaS proxies) sanitize X-Forwarded-For, so it is trusted
 * there automatically; elsewhere it requires an explicit TRUST_PROXY=true.
 * When untrusted, the IP falls back to "unknown" rather than honoring
 * spoofable headers.
 */
export function trustProxyHeaders(): boolean {
  if (process.env.VERCEL) return true;
  return process.env.TRUST_PROXY === "true";
}

export function getClientIp(headers: Headers): string {
  if (!trustProxyHeaders()) {
    return "unknown";
  }
  const forwarded = headers.get("x-forwarded-for");
  if (typeof forwarded === "string" && forwarded.length > 0) {
    return forwarded.split(",")[0]?.trim() ?? "unknown";
  }
  const realIp = headers.get("x-real-ip");
  if (typeof realIp === "string" && realIp.length > 0) {
    return realIp;
  }
  return "unknown";
}
