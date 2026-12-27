# Prism

[![PrismPM: from model to application, by the UOR Foundation](https://raw.githubusercontent.com/UOR-Foundation/prismpm/main/assets/readme-banner.webp)](https://github.com/UOR-Foundation/prismpm)

**Vision: software you can trust without trusting whoever wrote it.**

AI now writes much of our software, and nobody can read all of it. With Prism you state what an app must do, a proof checker tests those claims before the app runs, and one file carries the app with its proof, so anyone can check it again.

This page is the one entry point to the product, the roadmap and how we work. The live items are on the [Prism board](https://github.com/orgs/UOR-Foundation/projects/12), which shows the same text.

## Start here

| I am | Do this |
|---|---|
| **A developer** | Run `npx prism-code@latest init` (Node.js 22 or later). This is the **SDK**, through its command line |
| **Working in an AI assistant** | Add `https://prism.uor.foundation/mcp`. This is the **MCP** server |
| **A contributor** | Take an item from [Open to claim](https://github.com/orgs/UOR-Foundation/projects/12/views/6) |
| **A product manager** | Read the product definition, then the roadmap and schedule |
| **An AI agent** | Follow the four lines below |

**For agents.** People and agents follow the same rules.

1. **Read this page as plain text, no login needed:** `https://raw.githubusercontent.com/UOR-Foundation/prismpm/main/ROADMAP.md`
2. **Find work, no login needed:** `https://api.github.com/repos/UOR-Foundation/prismpm/issues?labels=help%20wanted&state=open`
3. **Read every item:** `gh project item-list 12 --owner UOR-Foundation --limit 200 --format json`
4. **Before you change code:** read [AGENTS.md](https://github.com/UOR-Foundation/prismpm/blob/main/AGENTS.md).

## Product definition

| | |
|---|---|
| **Problem** | A passing build does not show which behaviour was checked. Design, code and tests drift apart |
| **Users** | Developers who ship what AI helped write, and anyone who must decide whether to run it |
| **Promise** | Every claim in the model is checked before the app runs, and anyone can repeat the check without our server |
| **Product** | One product, two ways in: the **SDK** on your computer and the **MCP** server in your assistant |
| **Built on** | [LexLean](https://github.com/UOR-Foundation/LexLean), the language of the model, and the Lean proof checker |

**In scope:** describe, build, check, run and share an app.

**Out of scope:** a claim nobody wrote, and the page drawn around the app. A proof does not cover them.

**What you still trust:** the Lean proof checker, LexLean, the compiler and the runtime. Not the author of the app, and not us.

### How we measure success

| Measure | Target | Today |
|---|---|---|
| **A newcomer builds a first proved app** with only an assistant | v0.6 | Not watched yet. On 26 December 2026 an agent that already knew Prism met 5 of 5 conditions with the SDK and 1 of 5 with the MCP. They are the five results in the user journey below |
| **Time to a first passed check** | Under two minutes, v0.5 | Tested automatically. Not watched with a newcomer yet |
| **Outside projects** that built and checked an app | Three, v0.9 | Counting starts when the beta opens, on 23 April |

## User journey

One journey, whichever way in you choose.

| Step | You | Prism | Gets better in |
|---|---|---|---|
| **1. Connect** | Run one command, or paste one address | Shows you or your assistant how to build | v0.6, v0.7 |
| **2. Build** | Say what the app must do, in plain words | Turns it into a model with examples | v0.5, v0.6, v0.8 |
| **3. Verify** | Ask for a check | Proves what holds, refuses what does not, and says why | v0.5, v0.6, v0.9 |
| **4. Run** | Open the app | Runs only what passed | v0.5, v0.6, v0.8 |
| **5. Ship** | Share one link or one file | Lets anyone repeat the check | v0.7, v1.0 |

```gherkin
Feature: The Prism journey
  Scenario: From plain words to an app that others can check
    Given I have never used Prism
    When I ask for a temperature converter, in plain words
    Then I install nothing else and work around nothing
    And the app is built from Prism's own instructions
    And a wrong formula is refused before anything runs
    And I get a page that gives the right answer
    And someone else can repeat the check without our server
```

## Roadmap and schedule

Each release makes one promise, and ships when its exit criterion is met.

| Release | The user gains | Exit criterion | Stability |
|---|---|---|---|
| **v0.5 Trust** | A pass means what it says | `prism-code` 0.12.0 is on npm, and SDK 0.5.0 is out or its hold is decided | Experimental |
| **v0.6 First proved app** | A first working app from plain words | We watch newcomers do it with only an assistant. The SDK alone is enough to ship | Experimental |
| **v0.7 Keep and share** | Work is kept, and an app goes online in one command | Someone else checks a shared app on another machine | Experimental |
| **v0.8 Full apps** | Text, links, images, and answers that stream | A profile page and a streaming app both pass their checks | Experimental |
| **v0.9 Public beta** | Everything planned for 1.0, documented | Three outside projects built and checked an app, over at least a month | Beta |
| **v1.0 Stable** | A version to depend on | Three release candidates, a week or more apart, then 1.0 on npm and crates.io | Stable |

| Release | Sprints | Starts | Feature freeze | Target |
|---|---|---|---|---|
| **v0.5** | 1 to 2 | 28 Dec 2026 | 15 Jan 2027 | **22 Jan 2027** |
| **v0.6** | 3 to 4 | 25 Jan | 12 Feb | **19 Feb** |
| **v0.7** | 5 to 6 | 22 Feb | 12 Mar | **19 Mar** |
| **v0.8** | 7 to 8 | 22 Mar | 9 Apr | **16 Apr** |
| **v0.9** | 9 to 11 | 19 Apr | 23 Apr | **28 May** |
| **v1.0** | 12 to 13 | 31 May | 28 May | **25 Jun** |

After the feature freeze, only fixes and documentation go in. The public beta opens at the v0.9 freeze, on 23 April, so that outside projects use the same product for more than a month. v1.0 adds nothing new to v0.9.

**If time runs short,** P1 items move to the next release. P0 items do not, so then the date moves.

These are targets, not promises. The next release is planned in detail and later ones in outline. **Later** holds good ideas without a date.

### Who leads what

One lead per release, one owner per item. **Open** means nobody has taken it yet, and you can.

| Release | Lead | Working on it now |
|---|---|---|
| **v0.5** | [@trinityinvestor](https://github.com/trinityinvestor) | @trinityinvestor on most SDK items, [@Knapp-Kevin](https://github.com/Knapp-Kevin) on the SDK release ([194](https://github.com/UOR-Foundation/prismpm/issues/194)), [@afflom](https://github.com/afflom) on reviews |
| **v0.6** | **Open** | @trinityinvestor on the browser editor and prover ([997](https://github.com/UOR-Foundation/prismpm/issues/997), [964](https://github.com/UOR-Foundation/prismpm/issues/964)) |
| **v0.7** to **v1.0** | **Open** | Nobody yet |

- **A lead** keeps one release moving: its goal, its dates, and what moves to the next release. A lead does not assign work to others.
- **An owner** builds one item and decides how. The live names are under Assignees on the [board](https://github.com/orgs/UOR-Foundation/projects/12/views/2).
- **To lead a release,** [open an issue](https://github.com/UOR-Foundation/prismpm/issues/new/choose) that says which one. **To hand over,** say so there and name who follows, if you know.

We check this table at every sprint planning. The habit comes from [Ethereum](https://eips.ethereum.org/EIPS/eip-1), [Rust](https://goals.rust-lang.org/2026/goals.html) and [Kubernetes](https://github.com/kubernetes/sig-release/tree/master/release-team), which name one person for each piece of work and show what still needs one.

### Risks we watch

| Risk | What we do |
|---|---|
| **Most releases have no lead, and most items no owner** | Both are open to take. An item without an owner has not started |
| **The MCP plan is not agreed with its maintainers yet** | MCP items never hold a release |
| **One code owner for the whole repository** | Reviews from others are welcome, and so are new maintainers |

## Release journeys

What a user can do after each release, written as tests in [Gherkin](https://cucumber.io/docs/gherkin/reference/).

### v0.5 Trust

```gherkin
Feature: A pass means what it says
  Scenario: A wrong example is refused
    Given an app with one example that its model does not meet
    When I run "prism-code check"
    Then the check fails and names the example

  Scenario: A changed app is refused
    Given a proved app that was changed afterwards
    When anyone verifies it
    Then it is refused and does not run
```

### v0.6 First proved app

```gherkin
Feature: A first proved app from plain words
  Scenario: A newcomer succeeds with only an assistant
    Given I have never used Prism
    When I describe a small app to my assistant
    Then I get a working app that passed its check

  Scenario: A wrong formula is caught on the way
    Given the assistant writes a formula that breaks an example
    When Prism checks it
    Then the formula is refused, with the reason
    And nothing runs until it is corrected
```

### v0.7 Keep and share

```gherkin
Feature: Keep work and share it
  Scenario: An app goes online
    Given an app that passed its check
    When I run one command
    Then the app is online and I have a link to share

  Scenario: Someone else checks it
    Given a link to a shared app
    When another person checks it on another machine
    Then they get the same result without trusting me

  Scenario: Work is still there
    Given I signed in from my assistant and built an app
    When I come back later
    Then I can continue where I stopped
```

### v0.8 Full apps

```gherkin
Feature: Apps people recognise as complete
  Scenario: A profile page
    Given a model with text, links and an image
    When I build it
    Then the page shows all three and passes its check

  Scenario: An answer that streams
    Given an app whose answer takes time
    When I ask it a question
    Then I see the answer while it is being made
```

### v0.9 Public beta

```gherkin
Feature: Others succeed without our help
  Scenario: An outside project builds an app
    Given a team that has only the public documentation
    When they follow it
    Then they build and check an app of their own

  Scenario: A change is never silent
    Given a feature marked Beta
    When a release changes it
    Then the changelog says so
```

### v1.0 Stable

```gherkin
Feature: A version to depend on
  Scenario: An update does not break an app
    Given an app that uses only Stable features of 1.0
    When I update to a later 1.x
    Then the app still works

  Scenario: Nothing disappears without notice
    Given a Stable feature that will be removed
    When it is marked Deprecated
    Then I have at least twelve months and a migration guide
```

## How we work

Two-week sprints, about one release a month, everything in writing on GitHub.

### Development lifecycle

| Stage | On the board | Moves on when |
|---|---|---|
| **1. Triage** | A new issue | It has a priority, and a release or Later |
| **2. Ready** | Todo | **Definition of Ready:** size, dates and a test for "done" |
| **3. Build** | In Progress | It has one owner, and a small pull request that says `Closes` and the issue number |
| **4. Review** | In Review | Every check passes. Reviews are welcome |
| **5. Done** | Done | **Definition of Done:** merged, checked and closed |
| **6. Release** | Status update | Users can install it, and the changelog says what changed |

**Priority:** P0 blocks the release. P1 should be in. Stretch, only if there is time.

### Cadence

| When | What |
|---|---|
| **Every second Monday** | Sprint planning: one goal, new requests triaged |
| **Every second Friday** | Sprint review: show what works, post a status update |
| **Before each release** | Feature freeze |
| **After each release** | Retrospective: compare results with the plan, then correct the plan |

**Now:** Sprint 1, 28 December to 8 January. Goal: anyone who installs Prism gets a version they can trust.

### Decisions

- **How an item is built:** its owner decides.
- **A change to this plan:** open an issue. **Lazy consensus:** it stays open for at least 72 hours, and silence is agreement.
- **A new command or a changed interface:** write a [design proposal](https://github.com/UOR-Foundation/prismpm/issues/new?template=design_proposal.md) first.
- **No agreement:** a maintainer decides, and owners settle disputes, as the [governance](https://github.com/UOR-Foundation/.github/blob/main/governance/GOVERNANCE.md) says.

SDK and MCP do not wait for each other. An MCP item that is not ready moves to the next release.

## Contribute

1. **Pick** an item from [Open to claim](https://github.com/orgs/UOR-Foundation/projects/12/views/6).
2. **Claim** it with a comment on its issue. A maintainer puts your name on it, and then it is yours.
3. **Build** it in a small pull request.
4. **Keep it moving.** If you stop, say so. After two weeks without news, we ask, and then the item is free again.

| For | Go to |
|---|---|
| **Contributing** | [Contributing guide](https://github.com/UOR-Foundation/prismpm/blob/main/CONTRIBUTING.md) |
| **Features** | [Request one](https://github.com/UOR-Foundation/prismpm/issues/new?template=feature_request.yml), or give a thumbs up to [one that exists](https://github.com/UOR-Foundation/prismpm/issues?q=is%3Aissue+is%3Aopen+label%3Akind%2Ffeature). They are ranked by thumbs up |
| **Bugs** | [Open an issue](https://github.com/UOR-Foundation/prismpm/issues/new/choose) with what you ran and what you saw |
| **Security** | [Report it privately](https://github.com/UOR-Foundation/prismpm/security/advisories/new), never in an issue. [Policy and response times](https://github.com/UOR-Foundation/prismpm/blob/main/SECURITY.md) |
| **Governance** | [Who decides what](https://github.com/UOR-Foundation/.github/blob/main/governance/GOVERNANCE.md) and [maintainers](https://github.com/UOR-Foundation/.github/blob/main/MAINTAINERS.md) |
| **Conduct** | [Code of conduct](https://github.com/UOR-Foundation/.github/blob/main/CODE_OF_CONDUCT.md) |
| **Releases** | [Release policy](https://github.com/UOR-Foundation/prismpm/blob/main/RELEASES.md), [stability levels](https://github.com/UOR-Foundation/prismpm/blob/main/STABILITY.md) and [changelog](https://github.com/UOR-Foundation/prismpm/blob/main/CHANGELOG.md) |
| **Discussion** | [Foundation discussions](https://github.com/orgs/UOR-Foundation/discussions) |
| **LexLean** | [Its own board](https://github.com/orgs/UOR-Foundation/projects/9) |

**Names and versions.** The SDK has two packages: `prismpm`, whose version names each release here, and `prism-code`, the command line, with its own version. So v0.5 ships `prismpm` 0.5.0 and `prism-code` 0.12.0. The MCP server has its own version too.
