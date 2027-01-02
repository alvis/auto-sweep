import { listen } from './events';
import { unchanged } from './requests';

import type { ChildProcess } from 'node:child_process';

import type { Pull } from '#domain/pull-requests';

interface Stream {
  child: ChildProcess;
  repo: string;
  pull: Pull;
}

/** keeps one listener per PR across full and scoped refreshes */
export class Streams {
  readonly #active = new Map<string, Stream>();
  readonly #wanted = new Set<string>();
  readonly #wake: (repo: string) => void;
  readonly #disconnect: (url: string, repo: string) => void;

  /**
   * binds callbacks to a single watch session
   * @param wake schedules an affected repository
   * @param disconnect reports unexpected failures
   */
  constructor(
    wake: (repo: string) => void,
    disconnect: (url: string, repo: string) => void,
  ) {
    this.#wake = wake;
    this.#disconnect = disconnect;
  }

  /** counts active GitHub listeners */
  public get size(): number {
    return this.#active.size;
  }

  /** collects subscriptions for the next reconciliation */
  public begin(): void {
    this.#wanted.clear();
  }

  /**
   * verifies each attachment independently of real change notifications
   * @param root working directory for GitHub CLI
   * @param repo repository slug
   * @param pull open request to follow
   */
  public subscribe(root: string, repo: string, pull: Pull): void {
    const url = `https://github.com/${repo}/pull/${pull.number}`;
    this.#wanted.add(url);
    const existing = this.#active.get(url);
    if (existing) {
      existing.pull = pull;

      return;
    }
    const wake = (): void => {
      if (this.#active.get(url) === stream) {
        this.#wake(repo);
      }
    };
    const attached = (): void => {
      const expected = stream.pull;
      void unchanged(root, repo, expected).then((same) => {
        if (!same) {
          wake();
        }
      }, wake);
    };
    const child = listen(url, wake, attached);
    const stream = { child, repo, pull };
    this.#active.set(url, stream);
    child.once('error', () => child.kill());
    child.once('close', () => {
      if (this.#active.get(url) !== stream) {
        return;
      }
      this.#active.delete(url);
      this.#disconnect(url, repo);
    });
  }

  /**
   * releases obsolete listeners only within the verified scope
   * @param scope affected repositories, or all on a complete scan
   */
  public finish(scope?: ReadonlySet<string>): void {
    for (const [url, { child, repo }] of this.#active) {
      if (this.#wanted.has(url) || (scope && !scope.has(repo))) {
        continue;
      }
      this.#active.delete(url);
      child.kill();
    }
  }

  /** detaches without scheduling additional refreshes */
  public close(): void {
    for (const { child } of this.#active.values()) {
      child.kill();
    }
    this.#active.clear();
  }
}
