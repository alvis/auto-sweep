/** identifies a checkout at the instant of discovery */
export interface Checkout {
  readonly root: string;
  readonly path: string;
  readonly tip: string;
  readonly protection?:
    | 'staged'
    | 'hidden'
    | 'untracked'
    | 'locked'
    | 'dirty'
    | 'busy'
    | 'changed'
    | 'stale'
    | 'broken';
  readonly workspace?: string;
  readonly branch?: string;
}
