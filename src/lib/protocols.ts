import type { ProtocolId } from './trace';

export interface ProtocolInfo {
  id: ProtocolId;
  name: string;
  color: string;
  key: string;
}

export const PROTOCOLS: ProtocolInfo[] = [
  { id: 'shortest_hop', name: 'Shortest-hop', color: '#4C93C6', key: 'q' },
  { id: 'mte', name: 'MTE', color: '#474BA0', key: 'w' },
  { id: 'aodv', name: 'AODV', color: '#E59400', key: 'e' },
  { id: 'gear_lite', name: 'GEAR', color: '#00803F', key: 'r' },
  { id: 'arpees', name: 'ARPEES', color: '#B0449A', key: 't' },
];
