import type { Payload, Row, View, WatchEvent } from '#domain/events';

const HISTORY_LIMIT = 100;

/** tracks state transitions independently of the presentation channel */
export class Journal {
  public readonly view: View;
  readonly #write: (record: WatchEvent) => void;
  readonly #previous = new Map<string, Row>();
  public readonly activityByPath = new Map<string, number>();
  readonly #seen = new Set<string>();
  readonly #failures = new Map<string, number>();
  #removed = 0;
  #sequence = 0;
  #scanStart = 0;
  #scope?: ReadonlySet<string>;

  /**
   * starts a new session with no inherited inventory
   * @param mode immutable launch options
   * @param write output sink
   */
  constructor(
    mode: Pick<View, 'dryRun' | 'service'>,
    write: (record: WatchEvent) => void,
  ) {
    this.view = {
      ...mode,
      paused: false,
      rows: [],
      activity: [],
      repos: 0,
      streams: 0,
      errors: 0,
    };
    this.#write = write;
  }

  /**
   * publishes an event with a machine-readable timestamp
   * @param payload event-specific fields
   */
  public emit(payload: Payload): void {
    const record: WatchEvent = {
      ...payload,
      v: 1,
      sequence: ++this.#sequence,
      at: new Date().toISOString(),
    };
    this.view.activity.unshift(record);
    const { activity } = this.view;
    if (activity.length > HISTORY_LIMIT) {
      const expired = activity[HISTORY_LIMIT]!;
      if (expired.event !== 'error' || expired.sequence <= this.#scanStart) {
        activity.splice(HISTORY_LIMIT, 1);
      }
    }
    this.#write(record);
  }

  /**
   * records a failure until the affected repository is checked again
   * @param owner repository root, discovery folder or listener repository
   */
  public fail(owner: string): void {
    this.#failures.set(owner, (this.#failures.get(owner) ?? 0) + 1);
    this.view.errors++;
  }

  /**
   * checks whether evidence for this root is incomplete
   * @param root local repository directory
   * @returns whether any step failed for this root
   */
  public failed(root: string): boolean {
    return this.#failures.has(root);
  }

  /**
   * keeps unrelated evidence intact during a stream-triggered refresh
   * @param scope repository names to refresh, or all repositories when absent
   * @param roots local directories included in this refresh
   */
  public begin(
    scope?: ReadonlySet<string>,
    roots: Iterable<string> = [],
  ): void {
    this.#scope = scope;
    this.#scanStart = this.#sequence;
    this.view.activity.splice(HISTORY_LIMIT);
    this.#seen.clear();
    this.#removed = 0;
    if (!scope) {
      this.#failures.clear();
      this.view.errors = 0;
      this.view.repos = 0;
    } else {
      for (const owner of [...scope, ...roots]) {
        this.view.errors -= this.#failures.get(owner) ?? 0;
        this.#failures.delete(owner);
      }
      for (const row of this.view.rows) {
        if (!scope.has(row.repo) && !row.stale) {
          this.#seen.add(row.path);
        }
      }
    }
  }

  /**
   * reports changes only and removes swept rows from the live inventory
   * @param row latest checkout evidence
   */
  public observe(row: Row): void {
    this.#seen.add(row.path);
    if (row.status === 'REMOVED') {
      this.#removed++;
      this.#previous.delete(row.path);
      this.activityByPath.delete(row.path);
      this.emit({ event: 'checkout.removed', ...row });
    } else if (
      JSON.stringify(row) !== JSON.stringify(this.#previous.get(row.path))
    ) {
      this.#previous.set(row.path, row);
      this.emit({
        event:
          row.status === 'PREVIEW' ? 'checkout.would_remove' : 'checkout.kept',
        ...row,
      });
    }
  }

  /**
   * shows completed repositories while the initial inventory is still loading
   * @param name repository directory currently under inspection
   */
  public progress(name: string): void {
    this.view.scanning = name;
    if (!this.view.scanned) {
      this.refreshRows();
    }
  }

  /** retains unseen rows on incomplete scans instead of reporting false removals */
  public finish(): void {
    const { errors, repos, streams } = this.view;
    if (!errors && !this.#scope) {
      for (const path of this.#previous.keys()) {
        if (this.#seen.has(path)) {
          continue;
        }

        this.#previous.delete(path);
        this.activityByPath.delete(path);
        this.emit({ event: 'checkout.gone', path });
      }
    }
    this.view.scanning = undefined;
    this.refreshRows();
    this.view.scanned = new Date().toISOString();
    this.emit({
      event: 'scan.finished',
      repos,
      streams,
      remaining: this.view.rows.length,
      errors,
      removed: this.#removed,
    });
  }

  /** projects checkout evidence without emitting extra machine events */
  private refreshRows(): void {
    this.view.rows = [...this.#previous.values()].map((row) => ({
      ...row,
      updatedAt: this.activityByPath.get(row.path),
      stale: !this.#seen.has(row.path),
    }));
  }
}
