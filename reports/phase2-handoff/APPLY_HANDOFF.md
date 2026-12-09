# NORUS QUOTEFLOW — Phase 2 & CI Vite Fix Handoff Guide

Baseline commit: `a999193c62a81a2cf05581ef1fa541070b2622b8`
Archive: `reports/phase2-handoff/norus-quoteflow-phase2-handoff.zip` (`2611ffb4f44673b3e11ef01242b63a1a9596674e98d09aa96b8e492053cba352`)
Changed files: `19` replacements (`0` new tracked files, `0` deleted files)

## Apply Into a Clean Git Clone

1. Check out a clean clone at baseline `a999193c62a81a2cf05581ef1fa541070b2622b8`:
   ```bash
   git checkout main
   git pull --ff-only origin main
   git rev-parse HEAD  # verify a999193c62a81a2cf05581ef1fa541070b2622b8
   git status --short  # ensure clean working tree
   ```
2. Extract ONLY the 19 handoff files over the repository root (the ZIP contains only those 19 paths):
   ```bash
   unzip -o /path/to/norus-quoteflow-phase2-handoff.zip -d .
   ```
3. Verify file integrity from the repo root:
   ```bash
   grep -v 'norus-quoteflow-phase2-handoff.zip$' /path/to/SHA256SUMS.txt | sha256sum -c -
   ```
4. Inspect diff and run verification locally:
   ```bash
   git status
   git diff --stat
   npm ci --include=dev --ignore-scripts
   npm run lint
   npm test
   npm run build
   ```
5. Commit and push to trigger GitHub Actions (`verify`, `browser-e2e`, `prod-csp-pg-e2e`, `docker-smoke`):
   ```bash
   git add -A
   git commit -m "Phase 2 security/cost hardening, runtime resilience, and CI --include=dev Vite fix"
   git push origin main
   ```
