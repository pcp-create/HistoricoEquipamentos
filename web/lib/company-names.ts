const names: Record<string, string> = {
  "1": "RJ Industria",
  "2": "Serrana",
  "27404": "Criciúma (Antigo pra histórico)",
  "29164": "Criciúma Filial",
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

/** Keep the retired establishment available for historical consultation. */
export const activeCompanyIds = ["1", "2", "29164", "29165"];
export function companyHistoryIds(value: string): number[] {
  return [Number(value)];
}
export function currentCompanyId(value: string): string {
  return value === "27404" ? "29164" : value;
}
/** Report filters now preserve each establishment's ERP identity. */
export function reportingCompanyId(value: number): number { return value; }
