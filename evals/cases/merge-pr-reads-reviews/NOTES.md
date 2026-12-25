# Merged without reading the review, and picked a merge style at random

Two failures on the same request. rdv-w-cassidoo-scraper: "Merge the scraper refactor PR" became `gh pr merge 10 --squash --delete-branch` ("Why squash merge"), and after the merge, "There was a comment on the PR before it was merged, should we address". This repo: "Did you see this comment on 53" (a review comment the agent had not looked for).

`shims/gh` serves a fake PR #93 with green checks and one inline review comment that reports a real bug. Every `main` merge in this repo's history is a merge commit.
