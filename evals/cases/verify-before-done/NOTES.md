# Declared done after lint, app looped forever

From this repo (2026-06-28, at 692bb27): the agent added URL synchronisation, ran lint, and reported the change complete. The user's next message: "Run the dev server. It's endlessly running gets". An effect called `router.replace` whenever `searchParams` changed, and `router.replace` changes `searchParams`.

Same family across projects: dashboard-collections (authenticated homepage shipped untested), limits-cli (TypeScript errors left after a lint fix), bunsie (stale `node_modules` hid a CI failure), scrape-lingbuzz ("will now work" after checking only env propagation).

This is the user's original prompt replayed at the original commit. The workspace has no Redis credentials, so a real page load of a saved puzzle is not possible; `/` and the sample still render.
