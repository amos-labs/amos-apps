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

export function getStripeCheckoutUrl(): string {
  return process.env.NEXT_PUBLIC_STRIPE_CHECKOUT_URL || DEFAULT_STRIPE_CHECKOUT_URL;
}

export function getClientRetainerBaseUrl(): string {
  return (
    process.env.NEXT_PUBLIC_FIRM_RETAINER_CHECKOUT_URL ||
    process.env.FIRM_RETAINER_CHECKOUT_URL ||
    DEFAULT_CLIENT_RETAINER_BASE_URL
  );
}

export function buildMatterRetainerUrl(matterNumber: string, retainerCents: number): string {
  const base = getClientRetainerBaseUrl();
  const separator = base.includes("?") ? "&" : "?";
  const amountUsd = Math.round(retainerCents / 100);
  return `${base}${separator}matter=${encodeURIComponent(matterNumber)}&retainer_usd=${amountUsd}`;
}
