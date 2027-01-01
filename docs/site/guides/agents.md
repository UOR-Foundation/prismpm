---
title: Use with agents
description: Start an app from one sentence to your coding agent, and give an agent a finished app as a tool.
available_in: "1.0-beta"
---
These steps use the [prism-code 0.12.0 workflow](/docs/get-started/introduction) with Node.js 22 or later. For an older template, follow its pinned SDK and acceptance commands instead. The planned integrations below require separate releases.

A coding agent can build a Prism app for you, and it can use a finished one as a tool. In both cases the app is checked before it answers. Everything in the first two sections works in the published `prism-code`.

## Let an agent build the app

Paste this into any coding agent that can run commands:

```text
Set up a Prism app for me: run npx prism-code@latest init my-app, read my-app/.agents/skills/prism/SKILL.md and follow it from inside my-app. You are done when verify exits 0. The app I want: <say it in one sentence>.
```

`init` writes the starting model and the Prism skill into the folder. The skill tells the agent how to write the model, which check to run after every edit, and how to report the result. `npx prism-code@<version> guide` prints the longer guides, with no network.

Three things to know:

- `check --json` gives one report: `ok`, and for each problem a code, a file, a line and often what to do. An agent reads that, not the text on the screen.
- Proved means Lean's kernel proved the theorems the model states. Whether they are the right rules is for you to judge.
- `verify` checks the finished app again. Exit code 0 is the only pass.

## Give an agent a finished app

`--mcp` serves an app as one tool over the Model Context Protocol (MCP), which most agents speak. It is new in `prism-code` 0.12.0. For a client that reads a JSON configuration, with the version your `prism.project` names:

```json
{
  "mcpServers": {
    "my-app": {
      "command": "npx",
      "args": ["-y", "prism-code@<version>", "run", "/full/path/to/app.holo", "--mcp"]
    }
  }
}
```

The holo is checked before the tool starts, and a holo changed by even one byte is refused. The tool takes one request as text and returns the app's answer. Its description carries examples from the model, so the agent sees what a request looks like before it asks.

## Planned

`asTool()`, which hands a holo to the Vercel AI SDK, and the separate `@prism-code/mcp` package are planned for 1.0-beta. Neither is on npm, so code that imports them fails today.

## Next steps

- [Write the model](/docs/guides/write-the-model)
- [Verify and inspect](/docs/guides/verify-and-inspect)
- [Audit a holo](/docs/guides/audit)
