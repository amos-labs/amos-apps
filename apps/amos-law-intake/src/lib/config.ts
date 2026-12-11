export const APP_SLUG = "amos-law-intake";
export const APP_NAME = "Law Firm Intake & Matter Desk";
export const APP_VERSION = "1.0.0";
export const PRODUCT_SHAPE = "standalone-app";
export const ECOSYSTEM = "amos";

/** SaaS subscription checkout link for law firms deploying AMOS Law Firm Intake & Matter Desk. */
export const DEFAULT_STRIPE_CHECKOUT_URL =
  "https://buy.stripe.com/28EaEXfyI7BN0dJ1jX5os00";

/**
 * Default prospective-client IOLTA trust retainer portal base path when a firm has not yet
 * configured its own Stripe Connect Express retainer link (`NEXT_PUBLIC_FIRM_RETAINER_CHECKOUT_URL`).
 * Never reuses the firm's AMOS SaaS subscription checkout link for client retainer collection.
 */
export const DEFAULT_CLIENT_RETAINER_BASE_URL = "/intake?retainer=1";

/** True when a configured checkout URL is safe to embed in outbound links. */
export function isSafeCheckoutUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  // Allow same-origin relative paths (e.g. "/intake?retainer=1").
  if (trimmed.startsWith("/")) {
    // Reject protocol-relative URLs ("//host/...") which navigate off-origin.
    return !trimmed.startsWith("//");
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function getStripeCheckoutUrl(): string {
  const configured = process.env.NEXT_PUBLIC_STRIPE_CHECKOUT_URL?.trim();
  return configured && isSafeCheckoutUrl(configured)
    ? configured
    : DEFAULT_STRIPE_CHECKOUT_URL;
}

export function getClientRetainerBaseUrl(): string {
  const configured =
    process.env.NEXT_PUBLIC_FIRM_RETAINER_CHECKOUT_URL?.trim() ||
    process.env.FIRM_RETAINER_CHECKOUT_URL?.trim();
  return configured && isSafeCheckoutUrl(configured)
    ? configured
    : DEFAULT_CLIENT_RETAINER_BASE_URL;
}

export function buildMatterRetainerUrl(matterNumber: string, retainerCents: number): string {
  if (!Number.isFinite(retainerCents) || retainerCents <= 0) {
    throw new Error(
      `buildMatterRetainerUrl requires a positive, finite retainer amount (got ${retainerCents})`
    );
  }
  const base = getClientRetainerBaseUrl();
  const separator = base.includes("?") ? "&" : "?";
  const amountUsd = Math.round(retainerCents / 100);
  return `${base}${separator}matter=${encodeURIComponent(matterNumber)}&retainer_usd=${amountUsd}`;
}
