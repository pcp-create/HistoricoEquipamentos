/** Branch addresses match the CRM proposal headers. Coordinates checked 2026-12-08.
 * RJ Industria, Serrana and Criciúma: map links published at https://rjcompressores.com.br/contato/.
 * Oeste: Geoapify address lookup of Rua Bolívia, 195D, Líder, Chapecó (building match).
 */
export const salesMapBranches=[
 {id:'1',name:'RJ Industria',address:'Rua Plásio Bilk Júnior, 250 · Taboão · Rio do Sul / SC',latitude:-27.2007128,longitude:-49.6137401,precision:'address'},
 {id:'2',name:'Serrana',address:'Rodovia SC 114, km 52,5, 185 · Área Industrial · Otacílio Costa / SC',latitude:-27.4784771,longitude:-50.1195237,precision:'address'},
 {id:'29164',name:'Criciúma Filial',address:'Rua São Cristóvão, 265 · Demboski · Criciúma / SC',latitude:-28.6765022,longitude:-49.3018598,precision:'address'},
 {id:'29165',name:'Oeste',address:'Rua Bolívia, 195D · Líder · Chapecó / SC',latitude:-27.073624,longitude:-52.621357,precision:'address'},
] as const;

/** Addresses supplied by the user; Geoapify lookup checked 2026-12-08.
 * Blumenau: street matched, building confidence 0; keep approximate.
 * Videira: street/number matched, provider calls the neighborhood Vila de Carli;
 * retain the user's São Cristóvão and side B, with an explicit verification note.
 */
export const salesMapResidents=[
 {id:'resident-blumenau',name:'Residente Blumenau',address:'Rua Nilson Dubinski, 14 · Passo Manso · Blumenau / SC · 89086-635 · Brasil',latitude:-26.9035057,longitude:-49.1549293,precision:'street',note:'Localização aproximada na rua. O número 14 não foi confirmado pelo serviço de mapas.'},
 {id:'resident-videira',name:'Residente Videira',address:'Rua Assunção, 463, lado B · São Cristóvão · Videira / SC',latitude:-27.013565,longitude:-51.144371,precision:'address',note:'Rua e número localizados. O serviço de mapas identifica o bairro como Vila de Carli; confira o ponto e o acesso pelo lado B.'},
] as const;
