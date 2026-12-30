# create-prism-code

Starts a Prism app:

```
npm create prism-code@latest my-app
```

It runs `prism-code init` and nothing else, so it writes the same files as

```
npx prism-code@latest init my-app
```

Everything is written inside `my-app`. Pass options after `--`:
`npm create prism-code@latest my-app -- --name fee-tier`.
