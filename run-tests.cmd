@echo off
pnpm.cmd vitest run packages/nexus-engine packages/nexus-utils/src/__tests__/line-offsets.test.ts packages/ai/__tests__/inline/rewrite-stream.test.ts > vitest-new.log 2>&1