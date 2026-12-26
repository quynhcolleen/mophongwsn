const STOPS = ['#A50026', '#D73027', '#F46D43', '#FDAE61', '#FEE08B', '#FFFFBF', '#D9EF8B', '#A6D96A', '#66BD63', '#1A9850', '#006837'];

export const CHARGE_GRADIENT = `linear-gradient(to right, ${STOPS.join(', ')})`;

export function chargeColor(level: number): string {
  const at = Math.min(Math.max(level, 0), 1) * (STOPS.length - 1);
  const low = Math.min(Math.floor(at), STOPS.length - 2);
  const channel = (start: number) => {
    const [a, b] = [STOPS[low], STOPS[low + 1]].map((color) => parseInt(color.slice(start, start + 2), 16));
    return Math.round(a + (b - a) * (at - low)).toString(16).padStart(2, '0');
  };
  return `#${channel(1)}${channel(3)}${channel(5)}`;
}
