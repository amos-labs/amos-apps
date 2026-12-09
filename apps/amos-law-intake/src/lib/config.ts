export const APP_SLUG = "amos-law-intake";
export const APP_NAME = "Law Firm Intake & Matter Desk";
export const APP_VERSION = "1.0.0";
export const PRODUCT_SHAPE = "standalone-app";
export const ECOSYSTEM = "amos";

export const DEFAULT_STRIPE_CHECKOUT_URL =
  "https://marketplace.amoslabs.com/apps/law-firm-matter-kit";

export function getStripeCheckoutUrl(): string {
  return process.env.NEXT_PUBLIC_STRIPE_CHECKOUT_URL || DEFAULT_STRIPE_CHECKOUT_URL;
}

export function buildMatterRetainerUrl(matterNumber: string, retainerCents: number): string {
  const base = getStripeCheckoutUrl();
  const separator = base.includes("?") ? "&" : "?";
  const amountUsd = Math.round(retainerCents / 100);
  return `${base}${separator}matter=${encodeURIComponent(matterNumber)}&retainer_usd=${amountUsd}`;
}
