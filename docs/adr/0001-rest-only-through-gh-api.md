# REST only through gh api

Status: Accepted, amended by #395

Every GitHub call goes through `gh api repos/...`. Skills never use `gh issue`, `gh pr` or any other `gh` subcommand.

Why: Claude Code cloud sessions block GraphQL, which those subcommands use.

Exception: the `mockup` skill posts its images with `gh issue comment <n> --attach <file> --body-file <file>` (gh 2.99 or later), because the REST API has no way to upload an image to an Issue. `--attach` needs an OAuth login or a classic personal access token, so mockups are generated in local runs only; elsewhere the person uploads a mockup image instead. Every other call, including reading the comment back for its image URLs, stays on `gh api`.

Source: #1 D2 (https://github.com/juhyeonni/cc-plugins/issues/1#issuecomment-5971085521); exception: #395 D6 (https://github.com/juhyeonni/cc-plugins/issues/395#issuecomment-7619139150)
