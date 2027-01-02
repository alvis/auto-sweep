/** names each view by the key that opens it */
export type Page = '1' | '2' | '3';

/** lists the views in the order of their tabs */
export const PAGES: ReadonlyArray<{ page: Page; label: string }> = [
  { page: '1', label: 'Checkouts' },
  { page: '2', label: 'Activity' },
  { page: '3', label: 'Service' },
];
