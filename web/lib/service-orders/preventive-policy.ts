/** Shared validation for the attendance-type preventive parameters. */
export function preventivePolicy(body: any) {
  if (typeof body.creates_maintenance_plan !== "boolean")
    throw Error("Informe Sim ou Não para criação do plano de manutenção.");
  const raw = body.maintenance_interval_hours;
  const hours = raw == null || raw === "" ? null : Number(raw);
  if (
    hours !== null &&
    (!["string", "number"].includes(typeof raw) ||
      !Number.isFinite(hours) ||
      hours < 0.001 ||
      hours > 1000000)
  )
    throw Error(
      "Informe um intervalo em horas maior que zero e até 1.000.000.",
    );
  if (body.creates_maintenance_plan && hours === null)
    throw Error(
      "Informe o intervalo em horas para criar o plano de manutenção.",
    );
  return {
    creates_maintenance_plan: body.creates_maintenance_plan,
    maintenance_interval_hours: hours,
  };
}
