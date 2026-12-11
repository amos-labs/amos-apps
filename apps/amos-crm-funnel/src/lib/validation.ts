import type { ApprovalDecisionInput } from "@amos/app-sdk";

/**
 * Strict numeric boundary validation. `Number(x) <= 0` alone lets NaN and
 * Infinity slip through (`Number("abc") <= 0` is false), so every numeric
 * boundary check must first assert `Number.isFinite`.
 */
export function isValidNonNegativeFiniteNumber(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= 0
  );
}

/** Coerces unknown input to a finite, non-negative number, or null. */
export function parseNonNegativeFiniteNumber(
  value: unknown
): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) && value >= 0 ? value : null;
  }
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
  }
  return null;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isValidEmail(value: unknown): value is string {
  return typeof value === "string" && EMAIL_PATTERN.test(value.trim());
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