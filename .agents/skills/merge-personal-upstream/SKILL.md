---
name: merge-personal-upstream
description: Merge upstream T3 Code into this repository's Personal branch, keeping distinct customizations and retiring local patches that upstream now covers.
---

# Merge upstream into Personal

Use the requested upstream ref. For a request to merge all of upstream, fetch `pingdotgg/t3code`'s `main` through the `upstream` remote and pin the fetched commit. Use a published release tag when the user names a release or asks for a nightly. An app installation is a separate task.

1. Record the current `personal` tip and inspect staged, unstaged, and untracked work. Start the integration in a separate worktree from the committed tip. Keep active work available and make a recoverable snapshot before moving the shared checkout. Dry-run the reapplication of that work when it overlaps the merge.
2. Find the real merge base. Personal checkouts can be shallow and can fetch only specific tags by default. Fetch the desired ref explicitly and extend the relevant history if Git cannot find the known common ancestor. Use Git ancestry as the integration record. `nightly-base` records the baseline of a nightly rebase.
3. Read the Personal delta and search upstream history for matching changes. Compare behavior, callers, and relevant tests before dropping a patch. Retire exact backports or superseded code and keep any Personal behavior upstream lacks. Treat identical feature names as a search lead. A clean textual merge can still duplicate a feature.
4. Make a non-fast-forward merge with the pinned upstream commit as a parent. Resolve conflicts against upstream's current APIs, schemas, and UI components. Check generated artifacts against their source and check feature paths across the relevant clients. Run focused tests for adopted fixes and disputed resolutions, and typecheck affected packages. Follow the repository's verification rules.
5. Confirm upstream is an ancestor of the result. Land the verified history on `personal` with the original tip still in its ancestry. Restore or account for all in-progress edits, including any backports now supplied upstream. Remove the integration worktree once its work is reachable and it has no unique files in use. Report the upstream ref, retired patches, retained behavior that needed adaptation, and verification gaps.

Pushing, rebasing Personal history, and replacing the installed app require their own scope in the user's request.
