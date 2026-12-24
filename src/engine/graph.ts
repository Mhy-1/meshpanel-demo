/** The system on the panel: seven services and the seven calls between them. */

export type ServiceId = 'gateway' | 'checkout' | 'catalogue' | 'search' | 'stock' | 'payments' | 'cache';

export type LinkId =
  | 'gateway-checkout'
  | 'gateway-catalogue'
  | 'gateway-search'
  | 'checkout-stock'
  | 'checkout-payments'
  | 'catalogue-cache'
  | 'search-cache';

/** What a visitor of the shop wants. Each kind needs one service behind the gateway. */
export type Kind = 'buy' | 'browse' | 'search';

export interface Service {
  id: ServiceId;
  /** Requests it can work on at once. A worker stays taken while its request waits for another service. */
  workers: number;
  /** Its own work, in milliseconds, before a spread of about a third either way. */
  work: number;
}

export interface Link {
  id: LinkId;
  from: ServiceId;
  to: ServiceId;
  /**
   * What the caller does without an answer.
   * `later` still answers and writes the call down to send once the service is back.
   * `plain` answers with something simpler, after `cost` milliseconds of its own work.
   * `none` means the request fails.
   */
  fallback: { kind: 'later' | 'plain'; cost: number } | { kind: 'none' };
  /** Whether asking twice is safe. Placing an order through the gateway is not. */
  retry: boolean;
}

export const services: readonly Service[] = [
  { id: 'gateway', workers: 12, work: 12 },
  { id: 'checkout', workers: 4, work: 45 },
  { id: 'catalogue', workers: 8, work: 50 },
  { id: 'search', workers: 8, work: 70 },
  { id: 'stock', workers: 8, work: 35 },
  { id: 'payments', workers: 8, work: 160 },
  { id: 'cache', workers: 12, work: 6 },
];

export const links: readonly Link[] = [
  { id: 'gateway-checkout', from: 'gateway', to: 'checkout', fallback: { kind: 'none' }, retry: false },
  { id: 'gateway-catalogue', from: 'gateway', to: 'catalogue', fallback: { kind: 'plain', cost: 15 }, retry: false },
  { id: 'gateway-search', from: 'gateway', to: 'search', fallback: { kind: 'plain', cost: 15 }, retry: false },
  { id: 'checkout-stock', from: 'checkout', to: 'stock', fallback: { kind: 'later', cost: 5 }, retry: true },
  { id: 'checkout-payments', from: 'checkout', to: 'payments', fallback: { kind: 'later', cost: 5 }, retry: true },
  { id: 'catalogue-cache', from: 'catalogue', to: 'cache', fallback: { kind: 'plain', cost: 160 }, retry: true },
  { id: 'search-cache', from: 'search', to: 'cache', fallback: { kind: 'plain', cost: 160 }, retry: true },
];

export const frontOf: Record<Kind, 'checkout' | 'catalogue' | 'search'> = {
  buy: 'checkout',
  browse: 'catalogue',
  search: 'search',
};

export const serviceOf = Object.fromEntries(services.map((one) => [one.id, one])) as Record<ServiceId, Service>;
export const linkOf = Object.fromEntries(links.map((one) => [one.id, one])) as Record<LinkId, Link>;

/** The calls a service makes for one request, in order. */
export const callsOf = Object.fromEntries(
  services.map(({ id }) => [id, links.filter((link) => link.from === id)]),
) as unknown as Record<ServiceId, readonly Link[]>;
