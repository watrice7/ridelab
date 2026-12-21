/** Parse Heart Rate Measurement (0x2A37). Returns null for readings without skin contact or of zero. */
export function parseHeartRate(v: DataView): number | null {
  if (v.byteLength < 2) return null;
  const flags = v.getUint8(0);
  const wide = (flags & 1) !== 0;
  if (wide && v.byteLength < 3) return null;
  const contactSupported = (flags & 4) !== 0;
  if (contactSupported && (flags & 2) === 0) return null;
  const bpm = wide ? v.getUint16(1, true) : v.getUint8(1);
  return bpm > 0 ? bpm : null;
}
