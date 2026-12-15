# Writing tools

Claude reads a private manuscript repository and proposes edits to it. The
author writes on `main`; proposals go to one other branch, `claude/suggestions`,
and reach `main` only when the author merges them.

| Tool | What it does |
|---|---|
| `list-writing-files` | The Markdown files on `main` |
| `read-writing-file` | One file on `main` |
| `search-writing` | A word or phrase across every Markdown file on `main` |
| `propose-writing-edit` | Merges `main` into `claude/suggestions`, then commits one find and replace there, with the reason as the commit message |
| `list-writing-proposals` | What `claude/suggestions` has that `main` doesn't |

## Setup

1. The repository needs both branches: `main` and `claude/suggestions`.
2. Create a [fine-grained personal access token](https://github.com/settings/personal-access-tokens/new):
   - **Repository access:** only the manuscript repository.
   - **Permissions:** Contents, read and write. Nothing else (Metadata, read-only, is added by itself).
3. Set both variables in Doppler (`prd`, and `dev` for local runs), make sure
   they reach the Render service, and redeploy:
   - `MANUSCRIPT_REPO`: the repository, as `owner/name`
   - `MANUSCRIPT_GITHUB_TOKEN`: the token

   Never put the token in this repository. There is no test copy of the
   manuscript: a local server with the `dev` values proposes to the real one.

   The branch names are not configuration. They are constants in
   `src/domain/writing/manuscript.ts`, so no setting can point a write at `main`.
4. Check that `writing` is `true` under `capabilities` in `/healthz?deep=1`.

In production the tools stay off unless `MCP_API_KEY` is set too: without it
`/mcp` is open to anyone, manuscript included.

## Reviewing proposals

Open a pull request from `claude/suggestions` into `main`, or read the
comparison `list-writing-proposals` links to.

- **Accept:** merge with a **merge commit**, not a squash or a rebase. The other
  two leave the branches with separate copies of the same change, which can
  conflict later. Keep the branch; don't let GitHub delete it.
- **Accept some:** revert the unwanted commits on `claude/suggestions`, then merge.
- **Discard everything:** reset the branch to `main`, from a clone:

  ```powershell
  git fetch origin
  git push --force origin origin/main:refs/heads/claude/suggestions
  ```

## What keeps `main` safe

- No tool takes a branch. Every request is also checked just before it is sent
  (`refuseOtherWrites` in `src/writing/github.ts`), and only two writes pass: a
  commit to `claude/suggestions` and a merge into it.
- Branch protection on `main` is the second line of defence, against the token
  being used by anything else: a fine-grained token can't be limited to a
  branch. **GitHub offers it on private repositories only with a paid plan.** On
  a free plan the settings page accepts a rule and doesn't enforce it. To check:

  ```powershell
  gh api repos/<owner>/<name>/branches/main --jq .protected
  ```

## When something fails

| Error | Cause |
|---|---|
| "Writing is not configured on this server" | A variable is unset, or `MCP_API_KEY` is |
| "GitHub refused the writing token" | Expired, missing Contents write, or rate limited. Fine-grained tokens expire: make a new one |
| "missing or not open to the token" | The token doesn't cover the repository, or `claude/suggestions` was deleted. Recreate it with the command under "Discard everything" |
| "Earlier proposals … conflict with newer text" | The author changed a passage that a pending proposal changes too. Merge or discard the proposals |
