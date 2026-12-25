# Rebuild the working tree as it stood when the user sent the message:
# one new doc from the agent, plus the user's own edits to two others.
git branch -q -f main eval-start~1
git -C "$EVAL_SRC_REPO" show 4248468:docs/agent-skill-resolution.md > docs/agent-skill-resolution.md
printf '\n- revisit: per-agent isolation tests before the resolver\n' >> docs/brainstorm.md
printf '\n## Open: resolver ordering\n\nTBD after the isolation tests.\n' >> docs/implementation-plan.md
