/** Navigation grouping only: operational permissions keep their existing IDs. */
export const relocatedModules: Record<string, string> = {
  visitas: 'crm',
  'gestao-visitas': 'crm',
  almoxarifado: 'suprimentos',
  oficina: 'assistencia-tecnica',
};

export function navigationModule(module: string) {
  return relocatedModules[module] || module;
}

export const relocatedModuleLinks: Record<string, [string, string][]> = {
  crm: [['Visitas', '/visitas'], ['Gestão de Visitas', '/visitas/gestao']],
  suprimentos: [['Almoxarifado', '/almoxarifado']],
  'assistencia-tecnica': [['Gestão de Oficina', '/oficina']],
};
