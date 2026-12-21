import { leboncoinAdapter } from './leboncoin.js';
import { vintedAdapter } from './vinted.js';

const ADAPTERS = [leboncoinAdapter, vintedAdapter];

export function getActiveAdapter(hostname = location.hostname) {
  return ADAPTERS.find((a) => a.matchHost(hostname)) || null;
}