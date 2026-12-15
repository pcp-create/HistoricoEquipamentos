/** Resolved on the server for both review screens and exported reports. */
export function reportLocation(operation: any, order: any): string | null {
  if (Object.prototype.hasOwnProperty.call(operation, 'reportLocation')) return operation.reportLocation;
  // Legacy callers can still display the delivery address for external services.
  const type = String(operation.document?.serviceType || order.tipo_nome || '').trim();
  return /^interno$/i.test(type) ? null : order.endereco_entrega_nome || null;
}
