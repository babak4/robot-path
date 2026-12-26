# Browser tests: decisions

## 1. The browser tests take less time, and still test the same things

- **Question:** `npm run test:e2e` took 6.5 minutes on the owner's Mac, and a Check run took 36 minutes on GitHub
- **Decision:** the tests that solve each step move the page's clock on, and put the save in place before the page loads. On GitHub, each browser has its own job
- **Why:** more than half of the time went on watching Ferro walk. The tests of 1.1 and of the editors still watch a run at its real speed. No test was removed. More workers were tried: 8 on the Mac's 8 cores were slower than 4, and a Firefox test failed
- **To change it:** `openWith` and "is solved by its solution" in `tests/e2e/every-step.spec.ts`, and the job `e2e` in `.github/workflows/check.yml`
- **Owner should look:** no

## Not done, or could not be checked here

- The mistakes still run in all three browsers. The interpreter finds the errors, and is the same code in each, so running them only in Chromium would save more time, but would check the editors less in the other two

## Now refused as `unsupported`

Nothing
