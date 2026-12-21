const std = (short: string) => `0000${short}-0000-1000-8000-00805f9b34fb`;

export const FTMS = {
  service: std('1826'),
  feature: std('2acc'),
  bikeData: std('2ad2'),
  powerRange: std('2ad8'),
  controlPoint: std('2ad9'),
  status: std('2ada'),
};
export const HEART_RATE = { service: std('180d'), measurement: std('2a37') };
export const ZWIFT = {
  service: std('fc82'),
  legacyService: '00000001-19ca-4651-86e5-fa29dcdd09d1',
  async: '00000002-19ca-4651-86e5-fa29dcdd09d1',
  syncRx: '00000003-19ca-4651-86e5-fa29dcdd09d1',
  syncTx: '00000004-19ca-4651-86e5-fa29dcdd09d1',
  companyId: 0x094a,
  clickRight: 0x0a,
  clickLeft: 0x0b,
};
export const DEVICE_INFO = { service: std('180a'), firmware: std('2a26'), model: std('2a24') };
export const BATTERY = { service: std('180f'), level: std('2a19') };
