// PRISM logo: a triangle (prism) of three bands, light to dark. One source for the app header,
// the auth/legal pages and the favicon (src/app/icon.svg uses the same shapes).
export const LOGO_BANDS = [
  { points: '60,22 73,46 47,46', fill: '#9dc8f7' },
  { points: '47,46 73,46 86,69 34,69', fill: '#2370cd' },
  { points: '34,69 86,69 100,94 20,94', fill: '#0e3d7e' },
] as const;

export function BrandMark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 120 120" aria-hidden="true" className="shrink-0">
      <rect x="2" y="2" width="116" height="116" rx="27" fill="#fff" stroke="#e4e4e7" strokeWidth="4" />
      {LOGO_BANDS.map((b) => (
        <polygon key={b.fill} points={b.points} fill={b.fill} />
      ))}
    </svg>
  );
}
