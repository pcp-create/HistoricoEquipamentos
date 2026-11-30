export function proposalCode(proposal: { proposal_code?: string; number?: string | number }) {
  return proposal.proposal_code || `PROP-${proposal.number}`;
}
