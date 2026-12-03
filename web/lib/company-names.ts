const names: Record<string, string> = {
  "1": "RJ Industria",
  "2": "Serrana",
  "27404": "Criciúma",
  "29164": "Criciúma",
  "29165": "Oeste",
};
export function companyName(value: unknown): string {
  const id = String(value ?? "").trim();
  return names[id] || (id ? `Empresa ${id}` : "Empresa não informada");
}
export function companyNamesInText(value: string): string {
  return value.replace(/\bempresa\s+(27404|29164|29165|1|2)\b/gi, (_, id: string) =>
    companyName(id),
  );
}

/** ERP identities remain distinct; only presentation and history filters group the branches. */
export const activeCompanyIds = ["1", "2", "29164", "29165"];
export function companyHistoryIds(value: string): number[] {
  return ["27404", "29164"].includes(value) ? [27404, 29164] : [Number(value)];
}
export function currentCompanyId(value: string): string {
  return value === "27404" ? "29164" : value;
}
/** Stable reporting key retains the historical Criciúma series. */
export function reportingCompanyId(value: number): number { return value === 29164 ? 27404 : value; }
