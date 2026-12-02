/** Presentation only: keep stored names and account identifiers unchanged. */
export function personName(value: string | null | undefined): string {
  const name = (value || '').trim().replace(/\s+/g, ' ');
  if (!name || name.includes('@') || name.toLocaleLowerCase('pt-BR') === 'não informado') return name;
  return name.toLocaleLowerCase('pt-BR').split(' ').map((word, index) => {
    if (index > 0 && ['da', 'das', 'de', 'do', 'dos', 'e'].includes(word)) return word;
    return word.replace(/(^|[-’'])\p{L}/gu, letter => letter.toLocaleUpperCase('pt-BR'));
  }).join(' ');
}
