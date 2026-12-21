# 2026-12-22 — CI: tests split in three, Lint and Types keep a cache

Owner, 21 Dec 2026 ("the time GitHub takes to get green on every small change"). Branch `ci/faster-checks`. No SQL, no app code.

- Measured on the #1343 run (21 Dec): Tests 225s (179s of it the tests), Lint 206s (146s), Types 115s (62s). Each job also spent about 45s on checkout, Node setup and `npm ci`. The wait was the slowest job, Tests.
- `.github/workflows/ci.yml` now runs the tests as three shards (`Tests 1/3`, `2/3`, `3/3`) using Node's `--test-shard` through `npm run test:file`. Locally the three shards of a six-file sample ran 39 + 43 + 37 = 119 tests, the same as the whole sample.
- The shards use the same file patterns as the `test` script in `package.json`. If that script's patterns change, change them in `ci.yml` too (a comment there says so).
- Lint runs with `--cache --cache-strategy content` and Types with its incremental `tsconfig.tsbuildinfo`; both files are saved with `actions/cache`, and a pull request starts from the newest cache (main's). `.eslintcache` is in `.gitignore`.
- The required check is still `verify` (needs all five jobs, fails when any fails). Branch rules need no change.
- Expected: about 4 minutes down to about 2. Not yet measured; see the memory note for the real numbers once the PR has run twice.
