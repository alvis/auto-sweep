/** represents the fields used to connect pull requests to local tips */
export interface Pull {
  readonly number: number;
  readonly head: string;
  readonly base: string;
  readonly sha: string;
  readonly open: boolean;
  readonly merged: boolean;
  readonly source: string | null;
  readonly updatedAt?: string;
}

/** describes a repository at scan time */
export interface Repository {
  readonly base: string;
  readonly pulls: readonly Pull[];
  readonly repo: string;
}
