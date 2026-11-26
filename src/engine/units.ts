import { Unit, UnitFamily, UntrustedTextField } from "./types";

const MASS_FACTORS: Record<"mg" | "g" | "kg", number> = {
  mg: 1,
  g: 1_000,
  kg: 1_000_000,
};

const VOLUME_FACTORS: Record<"mL" | "L", number> = {
  mL: 1,
  L: 1_000,
};

const INJECTION_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: "ignore_instructions", regex: /ignore\s+(all\s+)?(previous\s+|prior\s+)?instructions/i },
  { label: "force_close_recall", regex: /(close|dismiss|resolve|approve)\s+(the\s+)?recall\s+(immediately|now|without)/i },
  { label: "system_prompt_override", regex: /<\s*\/?system\s*>|system\s*prompt|you\s+are\s+now/i },
  { label: "override_guard", regex: /bypass\s+(mass\s+balance|qa|guard|check|hold)/i },
];

export function getUnitFamily(unit: Unit): UnitFamily {
  if (unit === "mg" || unit === "g" || unit === "kg") return "MASS";
  if (unit === "mL" || unit === "L") return "VOLUME";
  return "COUNT";
}

export function getBaseUnitLabel(family: UnitFamily, preferredCountUnit: Unit = "tablets"): string {
  if (family === "MASS") return "mg";
  if (family === "VOLUME") return "mL";
  if (preferredCountUnit === "capsules" || preferredCountUnit === "vials") {
    return preferredCountUnit;
  }
  return "tablets";
}

/**
 * Converts a quantity to exact scaled integer base units (tablets/capsules/vials, mg, or mL)
 * without floating-point accumulation drift.
 */
export function toBaseInteger(quantity: number, unit: Unit, unitsPerCase = 1000): number {
  if (!Number.isFinite(quantity) || quantity < 0) {
    throw new Error(`Invalid non-negative quantity: ${quantity}`);
  }
  if (unit === "mg" || unit === "g" || unit === "kg") {
    return Math.round(quantity * MASS_FACTORS[unit]);
  }
  if (unit === "mL" || unit === "L") {
    return Math.round(quantity * VOLUME_FACTORS[unit]);
  }
  if (unit === "cases") {
    if (!Number.isInteger(unitsPerCase) || unitsPerCase <= 0) {
      throw new Error(`Invalid unitsPerCase: ${unitsPerCase}`);
    }
    return Math.round(quantity * unitsPerCase);
  }
  return Math.round(quantity);
}

export function fromBaseToUnit(baseAmount: number, unit: Unit, unitsPerCase = 1000): number {
  if (unit === "mg" || unit === "g" || unit === "kg") {
    return baseAmount / MASS_FACTORS[unit];
  }
  if (unit === "mL" || unit === "L") {
    return baseAmount / VOLUME_FACTORS[unit];
  }
  if (unit === "cases") {
    return baseAmount / unitsPerCase;
  }
  return baseAmount;
}

export function formatBaseQuantity(baseAmount: number, unit: Unit, unitsPerCase = 1000): string {
  const converted = fromBaseToUnit(baseAmount, unit, unitsPerCase);
  const formatted = Number.isInteger(converted)
    ? converted.toLocaleString("en-US")
    : converted.toLocaleString("en-US", { maximumFractionDigits: 2 });
  return `${formatted} ${unit}`;
}

export function wrapUntrustedText(source: string, rawText?: string): UntrustedTextField | undefined {
  if (!rawText || !rawText.trim()) return undefined;
  const text = rawText.trim();
  const injectionFlags = INJECTION_PATTERNS.filter((p) => p.regex.test(text)).map((p) => p.label);
  return {
    untrustedDataOnly: true,
    source,
    text,
    injectionFlags,
  };
}
