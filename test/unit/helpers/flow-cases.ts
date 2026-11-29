import { afterEach, describe, expect, it, jest } from '@jest/globals';
import fs from 'fs';
import path from 'path';
import { fakeSite, type FakeRequest, type FakeSiteOptions, type Outcome, type Route } from './fake-site';
import { expectGolden, loadProvider, recording } from './flows';

/**
 * Flow tests for a registry provider, built on fake-site.ts and flows.ts. Each run of a flow is on a
 * fresh provider (fresh module caches), and the flow is checked for:
 * - its output, against the golden file recorded from the published bundle;
 * - its round trips (critical path) and request count, pinned for the published bundle and this build;
 * - its outputs when each of the published bundle's requests fails in turn, and when every request
 *   fails, against the published outcomes (`<flow>.failures.json`);
 * - its output in shuffled settle orders;
 * - each request it makes, against those the published bundle made (method, URL, headers), recorded
 *   as `<flow>.requests.json`: a run may make the requests the published bundle made in the same
 *   run and, when a request fails, those of the clean run (already in flight at the failure).
 */

const GOLDEN_DIR = path.join(__dirname, '../fixtures/flows');

/** `published` while recording the goldens from the published bundle, `build` otherwise. */
export const pinned = <T>([published, build]: readonly [T, T]): T => (recording ? published : build);

export interface FlowCase {
  /** Calls made one after another on one provider instance; the flow stops at the first that fails */
  steps: ((provider: any) => Promise<unknown>)[];
  /** The rounds each step waits for: [published bundle, this build] */
  rounds: readonly [number[], number[]];
  /** How many requests the flow makes: [published bundle, this build] */
  requests: readonly [number, number];
  /** Extra checks on the requests of the clean run */
  check?: (requests: string[]) => void;
}

interface FlowRun {
  outcome: Outcome<unknown>;
  rounds: number[];
  log: FakeRequest[];
  unmatched: FakeRequest[];
}

export interface FlowOptions {
  /** Run on Jest's fake timers, advanced when the flow waits on one (e.g. a retry's sleep) */
  fakeTimers?: boolean;
}

async function runFlow(
  id: string,
  routes: () => Route[],
  flow: FlowCase,
  site: FakeSiteOptions,
  { fakeTimers = false }: FlowOptions
): Promise<FlowRun> {
  if (fakeTimers) jest.useFakeTimers();
  try {
    const fake = fakeSite(routes(), site);
    const provider = await loadProvider(id, fake);
    const values: unknown[] = [];
    const rounds: number[] = [];
    let error: unknown;
    let maxInFlight = 0;
    for (const step of flow.steps) {
      const outcome = await fake.drive(() => step(provider), { fakeTimers });
      rounds.push(outcome.rounds);
      maxInFlight = Math.max(maxInFlight, outcome.maxInFlight);
      if (outcome.error !== undefined) {
        error = outcome.error;
        break;
      }
      values.push(outcome.value);
    }
    const value = flow.steps.length === 1 ? values[0] : values;
    const total = rounds.reduce((sum, n) => sum + n, 0);
    return {
      outcome: error === undefined ? { value, rounds: total, maxInFlight } : { error, rounds: total, maxInFlight },
      rounds,
      log: fake.log,
      unmatched: fake.unmatched,
    };
  } finally {
    if (fakeTimers) jest.useRealTimers();
  }
}

/** An outcome as goldens compare it (as flows.ts does): the value as JSON, or the error's message. */
const comparable = (outcome: Outcome<unknown>) =>
  outcome.error === undefined
    ? { value: JSON.parse(JSON.stringify(outcome.value ?? null)) }
    : { error: outcome.error instanceof Error ? outcome.error.message : String(outcome.error) };

const lineOf = (request: FakeRequest) => `${request.method} ${request.url}`;

/**
 * The requests the published bundle made in a flow, as `METHOD url` lines: in the clean run, and in
 * each run where requests failed (by the line that failed); `headers` has each line's headers.
 */
interface RecordedRequests {
  headers: Record<string, Record<string, string>>;
  clean: string[];
  failures: Record<string, string[]>;
}

const requestsFile = (id: string, flow: string) => path.join(GOLDEN_DIR, id, `${flow}.requests.json`);

/** Adds `log` to `recorded`'s headers (a line sent with other headers than before is an error). */
function recordHeaders(recorded: RecordedRequests, log: FakeRequest[]): string[] {
  for (const request of log) {
    const line = lineOf(request);
    if (recorded.headers[line]) expect(request.headers).toEqual(recorded.headers[line]);
    else recorded.headers[line] = request.headers;
  }
  return log.map(lineOf);
}

function recordRequests(id: string, flow: string, requests: RecordedRequests): void {
  const file = requestsFile(id, flow);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(requests, null, 2) + '\n');
}

function recordedRequests(id: string, flow: string): RecordedRequests {
  const file = requestsFile(id, flow);
  if (!fs.existsSync(file))
    throw new Error(`No recorded requests ${path.relative(process.cwd(), file)}; record them first`);
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

/** Every request in `log` is one of the `allowed` lines, sent with the headers the published bundle sent. */
function expectPublished(log: FakeRequest[], recorded: RecordedRequests, allowed: string[]): void {
  for (const request of log) {
    expect(allowed).toContain(lineOf(request));
    expect([lineOf(request), request.headers]).toEqual([lineOf(request), recorded.headers[lineOf(request)]]);
  }
}

const SAME_AS_CLEAN = 'the output of the clean run';

/**
 * Defines the tests of `flows`, run against provider `id` on a site answering from `routes` (called
 * for each run, so routes may keep state, e.g. fail once).
 */
export function describeFlows(
  id: string,
  routes: () => Route[],
  flows: Record<string, FlowCase>,
  options: FlowOptions = {}
) {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  for (const [name, flow] of Object.entries(flows)) {
    describe(name, () => {
      it('gives the published output, in the pinned rounds, with requests the published bundle made', async () => {
        const run = await runFlow(id, routes, flow, {}, options);

        expectGolden(id, name, run.outcome);
        expect(run.unmatched).toEqual([]);
        // Recorded by the next test while recording.
        if (!recording) {
          const recorded = recordedRequests(id, name);
          expectPublished(run.log, recorded, recorded.clean);
        }
        expect(run.rounds).toEqual(pinned(flow.rounds));
        expect(run.log.length).toBe(pinned(flow.requests));
        flow.check?.(run.log.map(lineOf));
      });

      it('fails as the published bundle does when one request, or every request, fails', async () => {
        // Each request of the published bundle's clean run is made to fail in turn.
        const cleanRun = await runFlow(id, routes, flow, {}, options);
        const clean = comparable(cleanRun.outcome);
        const recorded: RecordedRequests = recording
          ? { headers: {}, clean: [], failures: {} }
          : recordedRequests(id, name);
        if (recording) recorded.clean = recordHeaders(recorded, cleanRun.log);
        const failures: Record<string, unknown> = {};
        for (const line of [...new Set(recorded.clean), '*']) {
          const fail = (request: FakeRequest) => line === '*' || lineOf(request) === line;
          const run = await runFlow(id, routes, flow, { fail }, options);
          if (recording) recorded.failures[line] = recordHeaders(recorded, run.log);
          else expectPublished(run.log, recorded, [...recorded.clean, ...(recorded.failures[line] ?? [])]);
          const outcome = comparable(run.outcome);
          // (The clean run's output is pinned by the test above.)
          failures[line] = JSON.stringify(outcome) === JSON.stringify(clean) ? SAME_AS_CLEAN : outcome;
        }
        if (recording) recordRequests(id, name, recorded);
        expectGolden(id, `${name}.failures`, { value: failures, rounds: 0, maxInFlight: 0 });
      });

      it.each([1, 2, 3])('gives the same output when each round settles in shuffled order (seed %i)', async (seed) => {
        const run = await runFlow(id, routes, flow, { shuffleSeed: seed }, options);

        expectGolden(id, name, run.outcome);
        expect(run.rounds).toEqual(pinned(flow.rounds));
      });
    });
  }
}
