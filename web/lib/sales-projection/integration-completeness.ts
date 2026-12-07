/** Both Criciúma establishments are required to preserve the historical totals. */
export const projectionCompanyIds = [1, 2, 27404, 29164, 29165];
export const projectionFactKinds = ['fContratos', 'fFaturamento', 'fDevolucoesCompra', 'fDevolucoesOutros'];
export function projectionIntegrationComplete(rows: {company_id: number | string; kind: string}[]) {
  const collected = new Set(rows.map(row => `${row.company_id}:${row.kind}`));
  return projectionCompanyIds.every(company => projectionFactKinds.every(kind => collected.has(`${company}:${kind}`)));
}
