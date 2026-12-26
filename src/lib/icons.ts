const DRAWINGS = {
  nodes: '<path d="M7.6 8.2 10.4 15.6M16.4 8.2 13.6 15.6M9 6h6"/><circle cx="6.5" cy="6" r="2.5"/><circle cx="17.5" cy="6" r="2.5"/><circle cx="12" cy="18" r="2.5"/>',
  battery: '<rect x="2.5" y="7" width="16" height="10" rx="2"/><path d="M21.5 10.5v3M6.5 10.5v3M10.5 10.5v3"/>',
  dice: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8.5 8.5h.01M15.5 8.5h.01M12 12h.01M8.5 15.5h.01M15.5 15.5h.01"/>',
  start: '<path d="M6.5 5.5v13M18 5.5v13L9.5 12z"/>',
  half: '<rect x="2.5" y="7" width="16" height="10" rx="2"/><path d="M21.5 10.5v3"/><path d="M5.5 10h5v4h-5z" fill="currentColor" stroke="none"/>',
  turn: '<path d="M3 17h4L16 7h5M18 4l3 3-3 3M3 7h4l2.6 2.9M13.4 14.1 16 17h5M18 14l3 3-3 3"/>',
  compare: '<path d="M5.5 19v-6M12 19V5M18.5 19V9.5"/>',
  death: '<circle cx="12" cy="12" r="8.5"/><path d="m8.7 8.7 6.6 6.6M15.3 8.7l-6.6 6.6"/>',
  table: '<rect x="3.5" y="5" width="17" height="14" rx="1.5"/><path d="M3.5 10h17M3.5 14.5h17M10 5v14"/>',
  arrow: '<path d="M2.5 12h18M14.5 6l6 6-6 6"/>',
  split: '<circle cx="4.5" cy="12" r="2.8"/><circle cx="19.5" cy="12" r="2.8"/><path d="M7.5 12h2M14.5 12h2M12 5v2.5M8.6 6.2l1.2 2M15.4 6.2l-1.2 2M12 19v-2.5M8.6 17.8l1.2-2M15.4 17.8l-1.2-2"/>',
};

export type IconName = keyof typeof DRAWINGS;

export function icon(name: IconName): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = DRAWINGS[name];
  return svg;
}
