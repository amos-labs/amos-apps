import type { ApprovalDecisionInput } from "@amos/app-sdk";

/**
 * Strict numeric boundary validation. `Number(x) <= 0` alone lets NaN and
 * Infinity slip through (`Number("abc") <= 0` is false), so every numeric
 * boundary check must first assert `Number.isFinite`.
 */
export function isValidPositiveHours(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value > 0 &&
    value <= 1000
  );
}

export function isValidNonNegativeAmount(value: unknown): value is number {
  // Finite, non-negative, and bounded to a sane 10-cent-precision ceiling so
  // absurd magnitudes like 1e21 are rejected at the boundary.
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= 0 &&
    value <= MAX_NON_NEGATIVE_AMOUNT
  );
}

const MAX_NON_NEGATIVE_AMOUNT = 1e15;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isValidEmail(value: unknown): value is string {
  return typeof value === "string" && EMAIL_PATTERN.test(value.trim());
}

/** Returns true when the value is a parseable ISO date (YYYY-MM-DD[...]). */
export function isParseableIsoDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}/.test(value.trim())) {
    return false;
  }
  const parsed = new Date(value.trim());
  return !Number.isNaN(parsed.getTime());
}

/**
 * Strict approval decision parsing via an explicit switch over known string
 * literals. Never uses plain-object prototype lookups and never defaults an
 * unknown/missing decision to "approved".
 */
export function parseApprovalDecision(
  raw: unknown
): ApprovalDecisionInput | null {
  if (typeof raw !== "string") return null;
  switch (raw) {
    case "approved":
    case "approve":
      return "approved";
    case "denied":
    case "deny":
      return "denied";
    case "approve_reminder":
      return "approved";
    case "reject_reminder":
    case "reject":
      return "denied";
    default:
      return null;
  }
}

/** Rejects null / non-object / array JSON payloads with HTTP 400 semantics. */
export function isPlainJsonObject(
  value: unknown
): value is Record<string, unknown> {
  return (
    typeof value === "object" && value !== null && !Array.isArray(value)
  );
}