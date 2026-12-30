# Migration history

`mnist.bundle` is the complete Git history of
the standalone `UOR-Foundation/mnist` repository as it stood on 2026-12-22. That
repository was archived on 2026-12-29 and is now read-only at
[The-UOR-Foundation-Archive/mnist](https://github.com/The-UOR-Foundation-Archive/mnist). The example itself lives in [`examples/mnist`](../examples/mnist).

## What the bundle holds

- Every branch (17), and the head of every pull request (14, as
  `refs/pull/<number>/head`). The source repository had no tags or releases.
  GitHub's synthetic `refs/pull/<number>/merge` refs are not included.
- 31 refs and 57 commits. `mnist.refs` lists each ref with its commit.
- `refs/heads/main` is `92f1396424957903c7f75d511f471000f0467c8f`.
- SHA-256 of `mnist.bundle`:
  `cabe5ff083b681fa870af5cc1c4b74bf2b46396c581ddd1279ae1d5bb415602c`
  (7,130,511 bytes).

## Where `examples/mnist` came from

The import is the tree of `refs/heads/consolidation/mnist-sdk-194` at
`d1bf800e65235a10a21dc617e5816ec8d755b35d`, byte for byte (104 files). That
commit is `main` plus the LexLean 0.4.4 migration of pull request 26 and one
dependency-pin commit; it was never merged to the source `main`. Later commits
in this repository changed the example, starting with the rebinding to the
LexLean v0.4.4 release commit; `git log -- examples/mnist` shows them.

Issues, pull request discussion and workflow runs are not Git objects and are
not in the bundle. Open issues moved to this repository; the rest stays readable
in the archived repository.

## Check and restore

```sh
sha256sum migration-history/mnist.bundle
git init --bare mnist.git
git -C mnist.git bundle verify ../migration-history/mnist.bundle
git -C mnist.git fetch ../migration-history/mnist.bundle '+refs/*:refs/*'
git -C mnist.git fsck --full
git -C mnist.git for-each-ref --format='%(objectname) %(refname)' | sort -k2 | diff - migration-history/mnist.refs
```

The last command prints nothing when every ref was restored.
