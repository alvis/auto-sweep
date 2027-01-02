import { basename } from 'node:path';

import { Streams } from '#adapters/github/streams';
import { publish } from '#adapters/host/session';

import { sweep } from './sweep';

import type { History } from '#adapters/github/requests';
import type { View } from '#domain/events';

import type { Journal } from './journal';

/** lets a presentation steer the session that owns cleanup */
export interface WatchControls {
  onQuit: () => void;
  onPause: () => void;
  onScan: () => void;
}

/** receives each new state of a running session */
export interface Screen {
  update: (view: View) => void;
  close: () => void;
}

/** opens a screen only for a session that someone is watching */
export interface SessionParams {
  roots: string[];
  journal: Journal;
  once: boolean;
  open?: (controls: WatchControls) => Screen;
}

const RECONCILE_INTERVAL = 300_000;
const EVENT_DELAY = 1000;
const HEARTBEAT = 4000;

/**
 * runs one session from its first scan until it is stopped
 * @param params active owner configuration
 */
export async function runSession(params: SessionParams): Promise<void> {
  await new Watcher(params).run();
}

/** serializes scans and invalidates in-flight removal decisions on pause or shutdown */
class Watcher {
  readonly #params: SessionParams;
  readonly #view: View;
  readonly #streams: Streams;
  readonly #history = new Map<string, History>();
  readonly #owners = new Map<string, string>();
  readonly #pending = new Set<string>();
  readonly #done = Promise.withResolvers<void>();
  #screen?: Screen;
  #retry?: NodeJS.Timeout;
  #running = false;
  #full = false;
  #stopped = false;
  #generation = 0;

  /**
   * prepares a session without starting any scan
   * @param params active owner configuration
   */
  constructor(params: SessionParams) {
    this.#params = params;
    this.#view = params.journal.view;
    this.#streams = new Streams(
      (repo) => {
        this.#pending.add(repo);
        this.#schedule();
      },
      (url, repo) => this.#reportDisconnect(url, repo),
    );
  }

  /** watches until the owner quits, a signal arrives or a single scan ends */
  public async run(): Promise<void> {
    const { journal, once, open } = this.#params;
    const { dryRun, service } = this.#view;
    journal.emit({ event: 'watch.started', dryRun, service });
    this.#screen = open?.({
      onQuit: this.#stop,
      onPause: () => this.#togglePause(),
      onScan: () => this.#wake(),
    });
    const interval = once
      ? undefined
      : setInterval(() => this.#reconcile(), RECONCILE_INTERVAL);
    const heartbeat = service
      ? setInterval(() => this.#update(), HEARTBEAT)
      : undefined;
    process.once('SIGTERM', this.#stop);
    process.once('SIGINT', this.#stop);
    try {
      this.#update();
      this.#wake();
      await this.#done.promise;
    } finally {
      this.#stop();
      clearInterval(interval);
      clearInterval(heartbeat);
      process.off('SIGTERM', this.#stop);
      process.off('SIGINT', this.#stop);
      this.#screen?.close();
      journal.emit({ event: 'watch.stopped' });
      if (service) {
        publish(this.#view);
      }
    }
  }

  /** ends the session, after the current scan when one is running */
  readonly #stop = (): void => {
    this.#stopped = true;
    this.#generation++;
    clearTimeout(this.#retry);
    this.#streams.close();
    if (!this.#running) {
      this.#done.resolve();
    }
  };

  /** shows the latest state wherever this session is being watched */
  #update(): void {
    this.#view.streams = this.#streams.size;
    if (this.#view.service) {
      publish(this.#view);
    }
    this.#screen?.update(this.#view);
  }

  /** suspends or resumes cleanup, discarding decisions made before the change */
  #togglePause(): void {
    this.#generation++;
    this.#view.paused = !this.#view.paused;
    this.#params.journal.emit({
      event: this.#view.paused ? 'watch.paused' : 'watch.resumed',
    });
    this.#update();
    this.#wake();
  }

  /**
   * keeps the repository of a lost listener under review
   * @param url pull request that was followed
   * @param repo GitHub slug
   */
  #reportDisconnect(url: string, repo: string): void {
    const { journal } = this.#params;
    journal.fail(repo);
    journal.emit({
      event: 'error',
      reason: 'Event listener disconnected. Retrying on the next scan.',
      path: url,
    });
    this.#update();
  }

  /** requests a full scan now, or right after the current one */
  #wake(): void {
    if (this.#stopped) {
      return;
    }
    this.#full = true;
    if (!this.#running) {
      this.#start();
    }
  }

  /** groups events that arrive together into one scan */
  #schedule(): void {
    if (this.#stopped || this.#running || this.#retry) {
      return;
    }
    this.#retry = setTimeout(() => {
      this.#retry = undefined;
      // a scan or a stop in the meantime would have cancelled this timer
      this.#start();
    }, EVENT_DELAY);
  }

  /** scans periodically unless a scan is running or about to, since live events still queue one */
  #reconcile(): void {
    if (!this.#running && !this.#retry && !this.#stopped) {
      this.#start(true);
    }
  }

  /**
   * starts a scan whose unexpected failure ends the session
   * @param periodic whether unchanged evidence may be reused
   */
  #start(periodic = false): void {
    void this.#refresh(periodic).catch(this.#done.reject);
  }

  /**
   * scans everything, or only the repositories with new events
   * @param periodic whether unchanged evidence may be reused
   */
  async #refresh(periodic: boolean): Promise<void> {
    clearTimeout(this.#retry);
    this.#retry = undefined;
    this.#running = true;
    const targets = this.#full || periodic ? undefined : new Set(this.#pending);
    const reuse = periodic && this.#pending.size === 0;
    this.#pending.clear();
    this.#full = false;
    this.#streams.begin();
    const registered = await this.#scan(reuse, targets);
    if (this.#stopped) {
      this.#view.scanning = undefined;
      this.#running = false;
      this.#done.resolve();

      return;
    }
    this.#settleStreams(registered, targets);
    for (const [root, repo] of registered) {
      this.#owners.set(root, repo);
    }
    this.#view.streams = this.#streams.size;
    this.#params.journal.finish();
    this.#update();
    this.#conclude();
  }

  /** ends a single scan, or continues with whatever changed in the meantime */
  #conclude(): void {
    this.#running = false;
    if (this.#params.once) {
      if (this.#view.errors) {
        process.exitCode = 1;
      }
      this.#done.resolve();
    } else if (this.#full || this.#pending.size > 0) {
      this.#schedule();
    }
  }

  /**
   * binds one scan to the pause state at its start
   * @param reuse whether unchanged evidence may be reused
   * @param targets repositories to scan, or all when absent
   * @returns repositories that were read, by directory
   */
  async #scan(
    reuse: boolean,
    targets?: ReadonlySet<string>,
  ): Promise<Map<string, string>> {
    const { roots, journal, once, open } = this.#params;
    const observed = open !== undefined || this.#view.service;
    const generation = this.#generation;
    const registered = new Map<string, string>();
    await sweep({
      roots,
      journal,
      scope:
        targets &&
        new Map([...this.#owners].filter(([, repo]) => targets.has(repo))),
      register: (root, repo) => registered.set(root, repo),
      history: once ? undefined : this.#history,
      reuse,
      trackActivity: observed,
      stopped: () => this.#stopped,
      progress: observed ? (root) => this.#showProgress(root) : undefined,
      allowed: () =>
        !this.#stopped && !this.#view.paused && generation === this.#generation,
      subscribe: once
        ? undefined
        : (root, repo, pull) => {
            if (!this.#stopped) {
              this.#streams.subscribe(root, repo, pull);
            }
          },
    });

    return registered;
  }

  /**
   * names the repository being scanned, which a service publishes with its heartbeat
   * @param root repository directory
   */
  #showProgress(root: string): void {
    this.#params.journal.progress(basename(root));
    if (this.#params.open) {
      this.#update();
    }
  }

  /**
   * drops listeners that are no longer needed, but only on complete evidence
   * @param registered repositories that were read
   * @param targets repositories that were scanned, or all when absent
   */
  #settleStreams(
    registered: ReadonlyMap<string, string>,
    targets?: ReadonlySet<string>,
  ): void {
    if (this.#view.errors) {
      this.#streams.finish(this.#listComplete(registered));

      return;
    }
    this.#streams.finish(targets);
    if (targets) {
      return;
    }
    this.#owners.clear();
    for (const root of this.#history.keys()) {
      if (!registered.has(root)) {
        this.#history.delete(root);
      }
    }
  }

  /**
   * excludes repositories with any failed or missing clone, since clones share listeners
   * @param registered repositories that were read
   * @returns repositories whose every clone was read without a failure
   */
  #listComplete(registered: ReadonlyMap<string, string>): Set<string> {
    const { journal } = this.#params;
    const complete = new Set(registered.values());
    for (const [root, repo] of new Map([...this.#owners, ...registered])) {
      if (
        journal.failed(root) ||
        journal.failed(repo) ||
        !registered.has(root)
      ) {
        complete.delete(repo);
      }
    }

    return complete;
  }
}
