# Hosting: decisions

## 1. The game is public, on GitHub Pages

- **Question:** the PRD asks for "one private web page", and the plan left the place for the owner to choose
- **Decision:** the owner chose a public page on GitHub Pages, from a public repository. The job `deploy` in `.github/workflows/check.yml` publishes it on each push to `main`
- **Why:** it is free, and the game is one file that needs no server. The job waits for every check, and publishes the same file that the Check run keeps as an artifact. A separate workflow would have had to build it again
- **To change it:** delete the job `deploy`, and turn off Pages in the repository's settings. Any place that serves one HTML file will do instead. Progress belongs to the address, so players who move need their save code
- **Owner should look:** yes, check 11 in `docs/OWNER_CHECKS.md`

## Not done, or could not be checked here

- The first deployment. It needs the repository to be public and Pages to be switched on

## Now refused as `unsupported`

Nothing
