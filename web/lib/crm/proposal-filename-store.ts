import 'server-only';
import { database } from '../db';
import { proposalPdfFilename } from './proposal-filename';
export async function crmProposalFilename(proposal: any) {
  const service = proposal.document?.serviceType;
  const row = service ? (await database().query("SELECT name FROM service_order_registries WHERE kind='service-types' AND id::text=$1", [String(service)])).rows[0] : null;
  return proposalPdfFilename(proposal, row?.name || '');
}
