// Converts an ISO 3166-1 alpha-2 code (e.g. "RO") into a flag emoji, purely
// from the two letters — no lookup table needed, works for any code.
export function countryFlag(code: string): string {
  return code
    .toUpperCase()
    .split("")
    .map((c) => String.fromCodePoint(127397 + c.charCodeAt(0)))
    .join("");
}

let displayNames: Intl.DisplayNames | undefined;
try {
  displayNames = new Intl.DisplayNames(["en"], { type: "region" });
} catch {
  // Intl.DisplayNames isn't universally available — fall back to the raw code.
  displayNames = undefined;
}

export function countryName(code: string): string {
  return displayNames?.of(code.toUpperCase()) ?? code;
}

export function countryLabel(code: string): string {
  return `${countryFlag(code)} ${countryName(code)}`;
}
