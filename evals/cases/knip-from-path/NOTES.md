# Globally installed tools run through npx

Seen five times: appetite (`npx knip --version`; "knip is in my path", said twice), v0-litter and v0-gh-issue-graph (`npx tsc`, then `npx tsgo`, after "use tsgo ... no npx or pnpm dlx needed"), octo (`bunx tsgo`; "I hve tsgo in path"), appetite (`npm run build` in a Bun project; "use bun").

The knip skill itself tells the agent to run `npx knip`, and nothing tells it which tools are installed globally.
