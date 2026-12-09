const PRIMARY_DEVICE_KEY = 'chamaravpn_sim_device_primary';
const SECONDARY_DEVICE_KEY = 'chamaravpn_sim_device_secondary';
const ACTIVE_SLOT_KEY = 'chamaravpn_sim_device_slot';

export type DeviceSlot = 'primary' | 'secondary';

function randomHexSegment(length: number): string {
  const bytes = new Uint8Array(Math.ceil(length / 2));
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, length)
    .toUpperCase();
}

export function generateSimulatedDeviceId(prefix = 'DEV'): string {
  return `${prefix}-${randomHexSegment(4)}-${randomHexSegment(4)}-${randomHexSegment(4)}`;
}

export function getDeviceSlotIds(): { primary: string; secondary: string; activeSlot: DeviceSlot } {
  let primary = localStorage.getItem(PRIMARY_DEVICE_KEY);
  if (!primary) {
    primary = generateSimulatedDeviceId('DEV');
    localStorage.setItem(PRIMARY_DEVICE_KEY, primary);
  }

  let secondary = localStorage.getItem(SECONDARY_DEVICE_KEY);
  if (!secondary) {
    secondary = generateSimulatedDeviceId('ALT');
    localStorage.setItem(SECONDARY_DEVICE_KEY, secondary);
  }

  const slotRaw = localStorage.getItem(ACTIVE_SLOT_KEY);
  const activeSlot: DeviceSlot = slotRaw === 'secondary' ? 'secondary' : 'primary';

  return { primary, secondary, activeSlot };
}

export function setActiveDeviceSlot(slot: DeviceSlot): string {
  localStorage.setItem(ACTIVE_SLOT_KEY, slot);
  const ids = getDeviceSlotIds();
  return slot === 'secondary' ? ids.secondary : ids.primary;
}

export function regenerateDeviceSlot(slot: DeviceSlot): string {
  const nextId = generateSimulatedDeviceId(slot === 'secondary' ? 'ALT' : 'DEV');
  localStorage.setItem(slot === 'secondary' ? SECONDARY_DEVICE_KEY : PRIMARY_DEVICE_KEY, nextId);
  localStorage.setItem(ACTIVE_SLOT_KEY, slot);
  return nextId;
}
