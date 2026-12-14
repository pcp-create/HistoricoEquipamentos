/** Shared preflight for terminal processes, before generating a PDF or sending. */
export function proposalDeliveryBlocker(proposal: {status?: string; opportunity_status?: string; opportunity_number?: string | number}) {
  if (["cancelled", "lost"].includes(proposal.opportunity_status || "")) {
    const reference = proposal.opportunity_number ? ` OP-${proposal.opportunity_number}` : "";
    const state = proposal.opportunity_status === "cancelled" ? "cancelada" : "perdida";
    return `A oportunidade${reference} está ${state}. Reabra a oportunidade no CRM antes de enviar a proposta ao cliente.`;
  }
  if (["cancelled", "lost"].includes(proposal.status || ""))
    return "Esta proposta está cancelada ou perdida e não pode ser enviada ao cliente.";
  return "";
}
