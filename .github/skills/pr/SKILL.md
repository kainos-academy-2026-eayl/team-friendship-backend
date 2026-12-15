---

name: pr
description: 'Stage repository changes, commit them, push the current branch, and create a GitHub pull request.'
argument-hint: 'Optional PR title, description, or base branch'
---

# Create a pull request

When the user invokes `/pr`, complete the following steps in the current repository. Respect the user's supplied title, description, or base branch; otherwise use the repository's default branch as the PR base.
1. Inspect the current branch, Git status, existing staged and unstaged changes, untracked files, and configured remote. Review the changes to understand what will be committed and what the PR will contain.
2. Do not publish credentials, secret values, state files, or other sensitive material. Check the contents of files to be staged as well as the existing staged changes. Before any push, also inspect every outgoing commit for sensitive material, including content removed by later commits, even when the worktree is clean. If sensitive material or another publication risk is found, stop and tell the user without revealing it. Do not remove or unstage their changes automatically.
3. If the current branch is the base branch, detached, or otherwise unsuitable for a PR, stop and ask the user which branch to use. Do not create or switch branches without their agreement.
4. From the repository root, run `npm run lint:fix` before staging. This may modify files. If it fails, stop and report the error; do not commit or push.
5. From the repository root, run `git add .` to stage changes, including lint fixes and any previously staged changes. Inspect the staged diff and check again for sensitive material. If there are staged changes, commit them with a concise message describing the changes. Do not include a Copilot co-author trailer. If there are no staged changes, do not create an empty commit; continue only if the branch already contains commits to propose.
6. Verify that the push destination is the intended PR head branch, not the base branch. If the configured upstream targets the base or another unintended branch, stop and ask the user which remote branch to publish. Otherwise, push the current branch to that upstream, or set its upstream on `origin` under the current branch name if none exists. Do not force-push. If a push fails, report the error rather than rewriting history.
7. Check whether a pull request already exists for this branch. If it does, provide its link rather than creating a duplicate.
8. Otherwise, write a descriptive PR title and description based on the full branch diff against the base, not only the latest commit. Summarize the changes and state which checks were run or that they were not run. Do not include secrets in the description. Create the PR using the available authenticated GitHub integration or `gh pr create`, targeting the chosen base branch.
9. Report the PR link, commit message, and any checks not run. If a step fails or access is unavailable, state what succeeded and what remains; do not claim the PR was created.

Do not bypass permission prompts or assume that a user request grants credentials or permissions. Do not modify unrelated files, amend commits, or perform destructive Git operations.
