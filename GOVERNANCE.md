# Governance

This document describes how decisions are made in the Buddy project. Day-to-day rules for running the repository are in [MAINTAINING.md](MAINTAINING.md).

## Current model

Buddy is a single-maintainer project. [@kavin6063](https://github.com/kavin6063) created it and is its sole maintainer, acting as "benevolent dictator for life" (BDFL): responsible for the project's direction, reviews, releases and security, and holding the final say on decisions.

## Making decisions

- **Open discussion.** Decisions are made in the open, in an issue, a pull request or a [Discussion](https://github.com/kavin6063/buddy-companion/discussions). A proposal is accepted when the maintainer agrees in the thread (or, with several maintainers, when no maintainer objects within a week; see below). Silence is not acceptance.
- **Larger changes** (new features with a design choice, new dependencies, anything that touches privacy, data storage or migrations) start as an issue or a Discussion before the code.
- **Final say.** When there is no consensus, the maintainer decides and explains the reasoning in the thread.
- **Fixed principles.** Some things are not up for a vote: Buddy stays local-first, with no telemetry, and any network feature is opt-in. See [MAINTAINING.md](MAINTAINING.md#1-principles).

## Adding maintainers

A contributor can become a maintainer after sustained, high-quality contributions (code, reviews, triage or docs) and a nomination by an existing maintainer, as described in [MAINTAINING.md](MAINTAINING.md#becoming-a-maintainer). The maintainer(s) agree, the new maintainer is added to `.github/CODEOWNERS` in a pull request, and receives repository access. Maintainers who are inactive for a long time, or who choose to step down, are thanked and moved to emeritus status.

## If more maintainers join

With two or more maintainers, the model changes to a small maintainer team:

- Decisions are made by lazy consensus among the maintainers; if that fails, by a simple majority vote, with the project founder breaking ties.
- Branch protection on `main` is raised to require at least one approving review from another maintainer.
- Security reports, releases and Code of Conduct enforcement are shared, and any maintainer can act on them.

## Conflict resolution

1. Disagreements are first discussed in the relevant issue, PR or Discussion, focused on the technical merits.
2. If that doesn't settle it, the maintainer (or the maintainer team, as above) makes a decision and records the reasoning.
3. Conduct problems are handled under the [Code of Conduct](CODE_OF_CONDUCT.md), not through this process.

## Changing this document

Changes to this document are made through a pull request, open for comment for at least a week before merging (unless they only fix wording or links).
