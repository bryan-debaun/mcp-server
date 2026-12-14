# 0011 - Catalog & Library domain model: one module per media kind

Date: 2026-12-12

## Status

Accepted (#226, PR #237, merged 2026-12-12). Part of the Catalog & Library epic (bryan-debaun/workspace#36).

## Context

### Adding a media kind is expensive, and the copies drift

Movies, video games and content creators arrived together in `975a3c5`: 32 files, +1,414 lines. Each kind costs about 20 files, six of them shared files that every kind edits:

- `MODEL_NAMES` in `src/db/index.ts` (the no-database stub list);
- the registrations in `src/tools/db/index.ts`;
- `ENTITY_BY_SEGMENT` in `src/http/middleware/audit.ts`;
- `src/http/routes/index.ts`, from #222;
- the regenerated spec and tool schemas;
- the Bruno collection.

The per-kind tool code is about 75% identical. What differs is the field lists. The copying has already drifted:

- **Movie and video-game ratings can't be set.** Both tables have had `rating`, `review` and `ratedAt` since `93c4e6c`, and the responses return them, but no tool or route accepts them (#227).
- **Nothing bounds a rating.** The tool schemas say "1-10 scale" in a description. The two book tools check the range by hand in their handlers. Nothing else checks it, and the database has no `CHECK`.
- **The same shape exists three times.** `Author`, `ContentCreator` and the `BookAuthor` join are people-who-make-things tables with near-identical columns (`name`, `bio`/`description`, `website`).

### Ratings have been modelled twice already

1. **February 2026: a separate `Rating` table.** It started with a `bookId` foreign key (`20260201151656`). When movies and games arrived it was made polymorphic (`entity_type`, `entity_id`, in `20260211120000`), and the `bookId` foreign key was dropped. A polymorphic reference can't carry a foreign key, so nothing stopped a rating pointing at a row that didn't exist.
2. **`20260220133827_embed_ratings_in_entities`: a copy of `rating`/`review`/`ratedAt` on each kind's table.** That fixed the integrity problem but brought back the copying: the columns were added to all three tables, but only the book tools were given inputs for them (#227).

The model below is the option neither attempt tried: **one table, with a real foreign key**.

### What a review needs to be

Writing my thoughts and a rating should work the same way for **everything worth having an opinion on**: any media kind, and creators too (an author, a YouTuber). Today only books can be reviewed, movies and games have unreachable columns, and creators have nothing. A rating also isn't a single fixed fact. A re-read, a rewatch or a "halfway through, here's where I am" note is a new opinion, and overwriting the old one throws away the history that makes it interesting.

### The code depends on the database client directly

53 `src` files (59 call sites) import the concrete `prisma` client. Without a database, a mutable stub returns empty reads, so "no data" and "no database" look the same. `routes/books.ts` and the website's `3bb42a6` both work around that.

### What is not in scope

- Bets, articles, the résumé, résumé requests and profiles keep their current _schema_. They are named below only so that nothing drags them into the catalog machinery. (Amended: Betting and Publishing do take the layering, without the factory. See the amendment at the end.)
- The GitHub Issues/Projects tools are integration code, not domain code. They are untouched.

## Decision

### Bounded contexts

| Context        | Owns                                                                            | Notes                                                                                                                                                                                        |
| -------------- | ------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Catalog**    | Works (books, movies, video games, future kinds) and the creators who make them | Facts about the world. True whoever is reading.                                                                                                                                              |
| **Library**    | My status with a work, and my reviews of works and creators                     | Facts about me. References works and creators by id and nothing more.                                                                                                                        |
| **Betting**    | Bets and their legs                                                             | Schema unchanged. Gets the domain layer and a repository port, but not the factory (amendment, #242). A future kind (see the sports-games walk-through) may be _referenced_ by a bet, by id. |
| **Publishing** | Articles, the résumé, résumé download requests                                  | Schema unchanged. Gets the domain layer and repository ports, but not the factory (amendment, #243).                                                                                         |
| **Identity**   | Profiles, issuers, admin flag                                                   | Unchanged (#151 settled its shape).                                                                                                                                                          |

The Catalog/Library split is the one this ADR acts on.

- **Separate today:** "Dune, 1965, ISBN …" is a catalog fact. "I'm halfway through it and it's a 9" is a library fact.
- **Mixed today:** both live in the same row.
- **The cost of mixing them:** the rating columns had to be copied into every kind, and a kind that forgot them (#227) silently lost the feature.

### Aggregates

- **Each work kind is an aggregate root**: `Book`, `Movie`, `VideoGame`. The root is the shared `Work` row plus its kind's detail row, which are always written together.
- **`Creator` is its own root**, referenced from works by id, never embedded. A book's authors are a list of `Contribution`s, not nested creators.
- **`LibraryEntry` is a root that holds a `WorkId`.** It records where I am with a work: its `status`. Nothing else, for now.
- **`Review` is a root, and there can be many per subject.** A review is a dated opinion: a rating, some thoughts, or both. Its subject is either a work or a creator (`ReviewSubject`). The rating rules live in it, once, for every kind and for creators.
    - **The current rating is the latest review's rating.** The API's `rating`, `review` and `ratedAt` fields on a book, movie or game keep their meaning: they show the most recent review.
    - **An update through those fields edits the latest review**, or creates one if there is none, so the existing tools and routes behave as they do today. _Adding_ a review, which is what keeps history, is a new operation (see the issue list).
- **`Bet` is a root, with its legs as value objects.** This records what the code already does. Nothing changes.

**The API resources span roots, and that is accepted.** The HTTP "book" is a view over `Work`, `Book`, its `Contribution`s, the `LibraryEntry` and the latest `Review`. Creating a book with a status and a rating writes three aggregates. Those writes happen in **one database transaction inside the kind's repository adapter**. The domain model doesn't pretend they are one aggregate. The compromise is confined to the adapter that serves the combined resource.

### Value objects

They live in `src/domain/`, are plain TypeScript, and validate in their constructors.

- **`Rating`**: an integer score from 1 to 10. The date belongs to the `Review` that carries it (`reviewedAt`), which is what the API's `ratedAt` reports.
    - **Where the bound is enforced:** in the value object, in the Zod schemas (which read their bounds from the domain constants rather than restating them), and in the database by a `CHECK`.
    - **A review needs a rating or some text, not necessarily both.** Today's API accepts a review without a score, and the migration must not drop those.
- **`ReviewSubject`**: `{ kind: 'work', workId } | { kind: 'creator', creatorId }`. These are subject _types_, not media kinds: every media kind is a work, so a new kind is reviewable with no change here.
- **`ItemStatus`**: `NOT_STARTED | IN_PROGRESS | COMPLETED`, as in ADR 0004. A kind may supply its own _labels_ (a film is "Watched", not "Completed"). The values are shared.
- **`ExternalId(scheme, value)`**: covers `isbn`, `imdbId`, `iasn` and `igdbId`. Each scheme validates its own format, such as the ISBN check digit. The columns stay on the detail tables, on purpose (see below).
- **`ReleaseDate`**: a calendar date with no time of day or zone. Today these are `timestamp` columns named `publishedAt`/`releasedAt`. The target column is `Work.releasedOn DATE`, and the API keeps its current field names and ISO strings.
- **`Platform`**: `PlayStation | Xbox | PC`. A game can be on several, so the target is a set (see the schema).

### Normalised target schema (3NF)

```text
Work            (id, kind, title, description, releasedOn, createdAt, updatedAt)
                 UNIQUE (id, kind)

Book            (id, workId, kind = 'BOOK',       isbn UNIQUE)
Movie           (id, workId, kind = 'MOVIE',      iasn UNIQUE, imdbId UNIQUE)
VideoGame       (id, workId, kind = 'VIDEO_GAME', igdbId UNIQUE)
VideoGamePlatform (videoGameId, platform)          PK (videoGameId, platform)
                 -- each detail table: workId UNIQUE NOT NULL,
                 -- FK (workId, kind) → Work (id, kind), CHECK on its own kind

LibraryEntry    (workId PK → Work, status, updatedAt)

Review          (id, workId → Work NULL, creatorId → Creator NULL,
                 rating NULL CHECK (rating BETWEEN 1 AND 10), body NULL,
                 reviewedAt, createdAt, updatedAt)
                 CHECK (num_nonnulls(workId, creatorId) = 1)
                 CHECK (rating IS NOT NULL OR body IS NOT NULL)
                 INDEX (workId, reviewedAt DESC), INDEX (creatorId, reviewedAt DESC)

Creator         (id, name, bio, website, createdAt, updatedAt)
CreatorRole     (creatorId, role)                  PK (creatorId, role)
Contribution    (workId, creatorId, role)          PK (workId, creatorId, role)
```

The decisions inside that sketch:

- **The existing `Book`, `Movie` and `VideoGame` tables become the detail tables.** They gain a `workId` column, and their shared columns move up to `Work`. They are not recreated.
    - The expand migration (#232) is mostly `ALTER TABLE … ADD COLUMN` plus a backfill, not a copy into new tables.
    - The contract migration (#233) drops the moved columns.
- **Public ids don't change.** The website has published `/books/{id}` and `/authors/{id}` URLs.
    - **Works:** the API keeps addressing a book by `Book.id`. `Work.id` is internal: three sequences can't be merged into one without renumbering, and nothing outside the server needs it. Exposing `Work.id` would be a later, deliberate contract change, for example to give `/api/library` one id space.
    - **Creators:** the backfill creates a `Creator` for each `Author` **with the same id**, then moves the sequence past the highest one. Content creators get new ids, and `Creator.legacyContentCreatorId` keeps `/api/content-creators/{id}` resolving until #233. No website URL uses those ids, but the published client does, so dropping that column is a reviewed contract change.
- **The kind on each detail row is checked by the database.** The composite foreign key `(workId, kind)` plus a `CHECK` on the detail table's `kind` (the exclusive-subtype pattern) means a `Work` marked `MOVIE` can't acquire a `Book` row.
    - **Not enforced:** that a `Work` has _at least one_ detail row. That would need a deferred trigger. The repository writes both in one transaction, and a test asserts no orphan `Work` exists.
- **One library entry per work.** The system is single-user (`20260219163147_simplify_single_user`), so `LibraryEntry` is keyed by `workId` alone. Going multi-user would add `profileId` and widen the key to `(profileId, workId)`. That is a known, contained change, not a goal.
    - **Today:** every create through the current API also creates the work's entry, so responses keep returning a `status`.
    - **Later:** a work with no entry is allowed by the model ("in the catalog, not in my library").
- **A review points at exactly one subject, through a real foreign key.** `Review` has a nullable `workId` and a nullable `creatorId`, and a `CHECK` that exactly one is set (the "exclusive arc" pattern).
    - Both references are real foreign keys with `ON DELETE CASCADE`. That is what the polymorphic `Rating` couldn't do.
    - **What a new subject type costs:** one column and one term in the `CHECK`. That cost is acceptable because subject types are rare. **Media kinds don't count as subject types**: every kind is a `Work`, so a new kind is reviewable with no migration of `Review` at all.
    - **When to switch to a shared supertype table:** if a third reviewable thing appears that is neither a work nor a creator, such as a sports game's `Team` or `Venue`, a shared `Subject(id)` table that `Work`, `Creator` and the newcomer each reference is the next step. It isn't worth a join on every read while there are only two.
    - **Backfill:** one `Review` for each existing row that has a rating or review text, with `reviewedAt = ratedAt`, falling back to `updatedAt`.
- **Creator roles replace three tables.**
    - `CreatorRole` records what a creator _is_, so `/api/authors` keeps listing authors who have no books yet. It is a table rather than a column because one person can be both an author and a content creator.
    - `Contribution` records what a creator did _on a work_, and replaces `BookAuthor`.
    - The role values start as `AUTHOR` and `CONTENT_CREATOR`. A kind adds its own (`DIRECTOR`, `DEVELOPER`) in its migration.
    - The backfill does not merge people who exist as both an `Author` and a `ContentCreator`. That is a manual clean-up if it matters.
- **`Platform` becomes a set.** `VideoGamePlatform` replaces the single `platform` column. During expand, the API keeps returning `platform` (the first one). Adding a `platforms` array is additive. Removing `platform` happens in #233, through the deprecation path.
- **The per-kind external ids stay on the detail tables, on purpose.** A shared `ExternalId(workId, scheme, value)` table would be more uniform, but it would lose `isbn UNIQUE` and `imdbId UNIQUE` as plain column constraints, and it would turn "find the book with this ISBN", the enrichment path the website uses, into a join. The `ExternalId` _value object_ is shared, but the storage isn't.
- **Before the rating `CHECK` is added**, #232 queries production for out-of-range ratings. If there are any, the backfill fails loudly instead of clamping them.

### Layering

ostinato sets the precedent: a `domain/` layer that imports nothing, plus ports and adapters. This server takes the lighter half of that.

```text
src/domain/                 pure: value objects, Work/Creator/LibraryEntry/Review, repository ports
src/kinds/<kind>/           one folder per media kind:
    domain.ts                 the kind's detail fields and invariants (pure)
    definition.ts             its Zod schemas and resource metadata
    prisma-repository.ts      the Prisma adapter for its port
    memory-repository.ts      the in-memory adapter, used by tests
    index.ts                  the kind object the registry receives
src/kinds/index.ts          the registry: an array of kinds
```

- **`src/domain/**` and every `src/kinds/*/domain.ts` import nothing outside the domain.** No Zod, no Prisma, no Express, no logger. This is **enforced by lint**: the same Biome `noRestrictedImports` override mechanism #225 used, scoped to those paths. Convention alone isn't enough.
- **Repository ports per aggregate**: a repository per work kind (`BookRepository` and so on, from one generic interface), plus `CreatorRepository`, `LibraryRepository` and `ReviewRepository`.
    - **Prisma stays inside the adapters.** Prisma types don't cross the port.
    - **The in-memory adapters** are what tool and route tests run against, so most tests need no database.
- **A missing database is a state, not an empty result.** The ports return an explicit "unavailable" failure. The routes map it to `503`. The `MODEL_NAMES` stub list goes away as each kind moves.
- **Taken from ostinato:**
    - the pure domain;
    - ports and adapters;
    - in-memory adapters for tests;
    - lint-enforced import rules.
- **Left behind:**
    - the IoC container: the composition root is `src/kinds/index.ts` plus module imports;
    - one service class per use case: a catalog API is CRUD plus a few invariants, which live in the value objects and the factory's handlers;
    - the transactional outbox: there are no domain events anyone consumes;
    - the package split: one deployable, one package.

    Any of these can be adopted later, if the server grows a use case that needs it.

### Open/closed: what adding a kind means

A new kind is **one `src/kinds/<kind>/` folder and one line in `src/kinds/index.ts`**, plus its schema and migration. No other existing file changes.

The `defineResourceKind()` factory (#229) turns a kind's definition into all of the following. Each item is a place that is hand-edited today.

- the five MCP tools, with input and output schemas (#206);
- the REST routes, through #222's `defineRoute`;
- the OpenAPI paths and components;
- the audit-log entity mapping: `ENTITY_BY_SEGMENT` is derived from the registry;
- the Bruno requests, generated from the spec (#231);
- the RLS policies, through one helper call in the migration (#231).

The checklist for a new kind is therefore about six files:

1. the Prisma models;
2. the migration (detail table, `WorkKind` value, role values, RLS helper call);
3. the kind folder;
4. the registry line;
5. tests;
6. seed data.

**The domain does not list the kinds.** `WorkKind` is a branded string in `src/domain/`, not a closed union, and the set of valid kinds is whatever the registry holds. If the union lived in the domain, every new kind would edit it, which is the exact coupling this decision removes. The database enum _does_ list them, and that is fine: the migration is already one of the six files.

### Extensibility test: sports games

Sports games are **not planned**. Walking a deliberately awkward kind through the design shows where it bends. A "sports game" here is a match: _Chiefs vs Bills, 21 January 2027, at Arrowhead_.

- **The work.** `Work(kind = 'SPORTS_GAME', title = 'Chiefs vs Bills', releasedOn = the match date)`. Its detail row is `SportsGame(id, workId, leagueId, venueId, homeTeamId, awayTeamId, homeScore, awayScore)`.
- **New entities: Team, League and Venue.** They are reference data owned by the sports-game kind. The kind's folder holds their tables, their small repositories and, if wanted, their routes.
    - **The lesson:** the factory needs an escape hatch so a kind can contribute **additional resources** besides its own CRUD. Otherwise Team/League/Venue would end up hand-wired into shared files. #229 should include it, even if the first kinds don't use it.
- **New value objects: `Matchup` and `Score`.**
    - `Matchup(home, away)` holds the invariant `home ≠ away`.
    - `Score(home, away)` holds non-negative integers, and is present only once the match is final.
    - Both live in the kind's `domain.ts`. The shared domain doesn't grow.
- **The library just works.** Status attaches through `LibraryEntry`, and reviews through `Review.workId`, with no change. Only the status labels differ: "Attending", "Watched".
    - This is the payoff of the Catalog/Library split. Before it, this kind would have needed a fourth copy of the rating columns.
    - **The one strain:** reviewing a _team_ or a _venue_, rather than the match, would make them a third subject type. That is the trigger for the shared `Subject` table described in the schema decisions.
- **Creators mostly don't apply.** Teams aren't creators, so the kind has no contributions. A kind with zero contributions has to be allowed, and it is.
- **Cross-context references stay ids.** A `Bet` might one day point at a `SportsGame`'s `Work`. That would be a nullable id on `Bet`, owned by Betting. Neither context would import the other's model.
- **Count:** the six-file checklist holds, with the kind folder simply larger. No shared file changes beyond the registry line.

## Options considered

1. **Keep the current per-kind tables, and generate the per-kind code from a definition.**
    - _For:_ the factory (#229) alone removes most of the copying, and needs no migration.
    - _Against:_ the rating columns stay copied into every kind, and the creator tables stay triplicated.
    - _Status:_ adopted as the _first step_, not the end state. #228–#230 deliver it before any schema change.
2. **A single table with a JSONB `details` column** (`Work(id, kind, title, …, details jsonb)`).
    - _For:_ the cheapest kind to add: no migration.
    - _Against:_ it gives up foreign keys, `UNIQUE` on `isbn`/`imdbId`, and database types for every kind-specific field. Their validation would move entirely into application code.
    - _Rejected:_ this is a deliberate step away from normalisation, made to save one migration file per kind.
3. **Go back to a polymorphic `Rating(entity_type, entity_id)`.**
    - _Rejected:_ already tried and abandoned (see Context). The polymorphic reference can't have a foreign key. `Review`'s exclusive arc gets the same "one place for ratings" benefit _with_ real foreign keys.
4. **Replace Prisma with Drizzle while restructuring.**
    - _Deferred, not decided:_ once the ports exist, a switch only touches the adapters, so the choice doesn't need making now, and making it now would double the size of this epic. ostinato uses Drizzle, which is not by itself a reason.
5. **One rating and review per work, held on `LibraryEntry`** (this ADR's first draft).
    - _For:_ the simplest shape, and exactly what the API shows today.
    - _Against:_ it can't review a creator, and each re-read or rewatch overwrites the previous opinion.
    - _Rejected:_ `Review` costs one table, and the API keeps its current fields by showing the latest review.
6. **A shared `Subject` supertype now**, which `Work` and `Creator` both reference, with `Review.subjectId` as a single foreign key.
    - _For:_ any number of reviewable types with one column.
    - _Against:_ a supertype row and a join for every work and creator, to support two subject types.
    - _Deferred:_ adopted if a third subject type arrives (see the schema decisions).
7. **Full ostinato layering** (IoC container, one service per use case, outbox, package split).
    - _Rejected for this server:_ each piece answers a problem this server doesn't have yet (see Layering).

## Consequences

- **A new media kind:** about six files, no shared-file edits, and nothing to forget. A rating can't go missing from a new kind (#227's bug), because ratings no longer live on the kind.
- **Rating bounds:** enforced in three layers from one set of constants.
- **Reviews:** any work of any kind, and any creator, can be reviewed. Every opinion is kept with its date, and the latest is what the API shows as the current rating. A new media kind is reviewable on arrival.
- **Tests:** they run against in-memory repositories, so the tool and route suites stop needing a database, or the stub, for catalog work.
- **A missing database:** reported as unavailable, never as an empty list.
- **Schema change in two halves:**
    - **expand (#232):** additive, with dual writes and an empty oasdiff changelog;
    - **contract (#233):** waits for the website's generic library UI (bryandebaun.dev#170), and goes through the deprecation path with a versioned client release.
- **Reads join more tables.** A book is `Work ⋈ Book ⋈ LibraryEntry`, plus contributions and its latest review. At this data size that costs nothing measurable. It is noted so nobody is surprised by the query plans.
- **The factory is now load-bearing.** Kinds that don't fit it need the "additional resources" escape hatch, or a deliberate decision to stay hand-written, as Bets, Articles and the résumé do.

## Effect on the epic's issues

These are the places where this decision refines what the issues already say:

- **#228:** the ports go in `src/domain/`, and the lint rule enforcing "imports nothing" is part of that issue's work.
- **#229:**
    - the factory includes the "additional resources" escape hatch;
    - `ENTITY_BY_SEGMENT` is derived from the registry;
    - `WorkKind` is a branded string, not a union.
- **#232:**
    - the existing `Book`/`Movie`/`VideoGame` tables gain `workId` and become the detail tables; they are not recreated;
    - `CreatorRole` and `Creator.legacyContentCreatorId` are added;
    - `VideoGamePlatform` is added, and `platform` stays in the API during expand;
    - the out-of-range rating check runs before the `CHECK` is added;
    - `Review` is added and backfilled from the per-kind `rating`/`review`/`ratedAt` columns.
- **#238 (new):** the review operations themselves: add, list, edit and delete reviews for any work or creator, through the MCP tools and generated routes (`/api/books/{id}/reviews`, `/api/authors/{id}/reviews` and so on). It follows #232, since there is nowhere to keep more than one review before that.
- **#233:** it also drops `Creator.legacyContentCreatorId`, the singular `platform` and the per-kind rating columns, through the deprecation path.

ADR 0010's context is corrected by #227's finding: it says ratings worked on movies and games, and they don't. See the correction note added to that ADR.

## Amendment (2026-12-12): Betting and Publishing take the layering, not the factory

The decision above applied the layering only to Catalog and Library, and left the other contexts "unchanged". #228 put Books behind a repository port, and that showed the payoff comes from the **layering**: a pure domain, ports with Prisma and in-memory adapters, use cases shared by the tools and the routes, an injected clock, and domain errors mapped by class. The factory is a separate thing, a convenience for catalog-style create/read/update/delete.

Betting and Publishing have more real rules than any catalog kind:

- **Betting:** settlement and payout, the status transitions (today a settled bet can be settled again), and closing-line value.
- **Publishing:**
    - the résumé-request quota (3 per trailing 30 days);
    - the 72-hour download window and the 3-download cap;
    - expiry computed when a request is read;
    - the draft → published rule for articles.

These are the rules most worth testing without a database. Being time-dependent, they're also the ones the injected clock exists for.

**Decision:**

- **Betting (#242) and Publishing (#243) get the same layering as Books:**
    - their aggregates and rules in `src/domain/<context>/`, under the same import rule;
    - repository ports, with Prisma and in-memory adapters held to shared contract tests;
    - use cases shared by tools and routes.
- **They do not use `defineResourceKind()`.** Their operations aren't uniform CRUD (settling a bet, approving a request, publishing an article), and forcing them into the factory would mean special cases or an "additional resources" hatch for nearly everything.
- **Each context's move happens in the same PR as its controller's Zod-route migration (#219)**, so no controller is rewritten twice.
- **Their schemas don't change.** The public contract doesn't either: oasdiff stays empty, unless a rule such as bet transitions deliberately changes a response.
- **Identity (profiles) and the Spotify integration stay as they are.** Profiles carry little logic, and Spotify is an external API that already sits behind its own adapter.
