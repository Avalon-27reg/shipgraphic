infographic sequence-pyramid-simple
data
  title Software Verification & Release Confidence Pyramid
  desc Layered quality gates ordered from narrowest scope at top to broadest foundation
  items
    - label Live Canary & Synthetic Smoke Probes
      desc 5 critical production user journeys monitored every 60 seconds post-deploy
    - label Full-Stack Browser & Tarball E2E Tests
      desc 25 headless workflows exercising real packaged artifacts in clean environments
    - label Service & Database Integration Suites
      desc 140 contract checks covering migrations, locks, retries, and error boundaries
    - label Deterministic Unit & Property Tests
      desc 900 sub-second pure domain assertions validating parsers, math, and edge cases
