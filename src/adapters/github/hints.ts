import { run } from '../host/process';

/** a change hint is never sufficient evidence for deletion */
export interface Hint {
  base: string;
  fingerprint: string;
}

const BATCH_SIZE = 10;
const FIELDS = `fragment Hint on Repository {
 defaultBranchRef{name target{oid}} pushedAt
 pullRequests(first:1,orderBy:{field:UPDATED_AT,direction:DESC}){totalCount nodes{number updatedAt}}
}`;

/**
 * groups repository probes into small GraphQL requests with explicit response keys
 * @param root working directory for the GitHub CLI
 * @param repos known repository slugs
 * @returns valid hints only, allowing REST fallback for missing data
 */
export async function readHints(
  root: string,
  repos: Iterable<string>,
): Promise<Map<string, Hint>> {
  const names = [...new Set(repos)];
  const hints = new Map<string, Hint>();
  for (let start = 0; start < names.length; start += BATCH_SIZE) {
    const batch = names.slice(start, start + BATCH_SIZE);
    const fields = batch.map((slug, index) => {
      const [owner, name] = slug.split('/', 2);

      return `r${index}:repository(owner:${JSON.stringify(owner)},name:${JSON.stringify(name)}){...Hint}`;
    });
    try {
      const raw = await run(
        root,
        'gh',
        'api',
        '--hostname',
        'github.com',
        'graphql',
        '-f',
        `query=query { ${fields.join(' ')} } ${FIELDS}`,
        '--jq',
        '.data | map_values([.defaultBranchRef.name,.defaultBranchRef.target.oid,.pushedAt,.pullRequests.totalCount,.pullRequests.nodes])',
      );
      const records: Record<string, unknown> = JSON.parse(raw);
      for (const [index, slug] of batch.entries()) {
        const record = records['r' + index];
        if (!Array.isArray(record)) {
          continue;
        }
        const [base, oid, pushed, count, nodes]: unknown[] = record;
        if (
          typeof base === 'string' &&
          base &&
          typeof oid === 'string' &&
          oid &&
          typeof pushed === 'string' &&
          typeof count === 'number' &&
          Array.isArray(nodes) &&
          (!count || nodes.length > 0)
        ) {
          hints.set(slug, { base, fingerprint: JSON.stringify(record) });
        }
      }
    } catch {
      // A restricted or unavailable repository must not prevent checking other batches.
    }
  }

  return hints;
}
