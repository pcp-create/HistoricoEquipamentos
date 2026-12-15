export type EquipmentActivity = 'active' | 'inactive' | 'all';

type CustomerLink = {active?: boolean | null; inactivation?: unknown};
type EquipmentWithClients<T extends CustomerLink> = {inactivation?: unknown; clients?: T[]};

/** A machine can remain active while an older customer relationship is inactive. */
export function equipmentForActivity<T extends CustomerLink, E extends EquipmentWithClients<T>>(
  equipment: E,
  activity: EquipmentActivity,
): (E & {clients: T[]}) | null {
  const clients = equipment.clients || [];
  if (activity === 'all') return {...equipment, clients};
  const inactive = (client: T) => client.active === false || !!client.inactivation;
  if (activity === 'active') {
    if (equipment.inactivation) return null;
    const visible = clients.filter(client => !inactive(client));
    return clients.length && !visible.length ? null : {...equipment, clients: visible};
  }
  const visible = clients.filter(inactive);
  if (!equipment.inactivation && !visible.length) return null;
  return {...equipment, clients: visible.length ? visible : clients};
}
