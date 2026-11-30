import { proposalCode } from './proposal-code';

export function proposalPdfFilename(proposal: any, serviceType: string) {
  const clean = (value: unknown, fallback: string) => String(value || fallback).normalize('NFC')
    .replace(/[<>:"/\\|?*\x00-\x1f\x7f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '') || fallback;
  const parts = [proposalCode(proposal), clean(serviceType, 'Atendimento não informado'),
    clean(proposal.names?.customer || proposal.customer_name, 'Cliente não informado'),
    clean(proposal.names?.equipment, 'Sem equipamento')];
  // Keep the same valid attachment name across mail clients and file systems.
  while (parts.join('_').length > 216 || new TextEncoder().encode(parts.join('_') + '.pdf').length > 240) {
    const longest = [1, 2, 3].sort((a, b) => parts[b].length - parts[a].length)[0];
    parts[longest] = Array.from(parts[longest]).slice(0, -1).join('').trimEnd();
  }
  return parts.join('_') + '.pdf';
}
export function proposalPdfDisposition(filename: string) {
  return `inline; filename="proposta.pdf"; filename*=UTF-8''${encodeURIComponent(filename).replace(/['()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase())}`;
}
