const P: Record<string, string> = {
  ride: 'M5 17a4 4 0 1 0 0-.01M19 17a4 4 0 1 0 0-.01M5 17l4-8h6l4 8M9 9l4 8h-8M14 5h3',
  workouts: 'M4 20v-6h4v6M10 20V6h4v14M16 20v-9h4v9',
  history: 'M4 6h16M4 12h16M4 18h10',
  trends: 'M3 17l6-7 4 4 8-9M15 5h6v6',
  devices: 'M7 7l10 10-5 4V3l5 4L7 17',
  settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4v6M9 14v6',
  pause: 'M8 5v14M16 5v14', play: 'M8 5l11 7-11 7z', view: 'M4 8h12v9H4zM16 11l5-3v9l-5-3',
  ahead: 'M12 20V5M6 11l6-6 6 6',
  dash: 'M4.5 18a9 9 0 1 1 15 0M12 14l4-5M12 14h.01',
  left: 'M14 5l-7 7 7 7', right: 'M10 5l7 7-7 7',
  back: 'M15 5l-7 7 7 7', more: 'M12 5v14M5 12h14', less: 'M5 12h14', skip: 'M6 5l9 7-9 7zM18 5v14', lap: 'M6 21V4h11l-2 4 2 4H6',
};
export const Icon = ({ name, size = 22 }: { name: string; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={P[name]} /></svg>
);
