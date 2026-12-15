# MCP Database Tools - Book Catalog

This document describes the MCP tools for managing the catalog: books, authors, movies, games, albums, artists and content creators, and their reviews.

## Database Schema

### Models

- **Work**: What every book, movie, game and album shares: title, description, release date. Each has a detail row (`Book`, `Movie`, `VideoGame`, `Album`) with only its own columns, such as `Book.isbn`; the API addresses a work by that row's id.
- **LibraryEntry**: A work's status (`NOT_STARTED`, `IN_PROGRESS`, `COMPLETED`).
- **Review**: Ratings (1-10) and review text, of a work or a creator. They accumulate; a work shows the newest rating and the newest text.
- **Creator** and **CreatorRole**: Authors, artists and content creators are creators with a role. An author's id is its creator's id.
- **Contribution**: Who made a work in which role. A book's authors are its `AUTHOR` contributions.

The old per-kind columns and the `Author`, `BookAuthor` and `ContentCreator` tables were dropped in #233.

### Relationships

- Books can have multiple authors
- Authors can have multiple books  
- Works and creators can be reviewed many times; reviews accumulate

## Paging

Every `list-*` tool takes `limit` (default 50) and `offset` (default 0) and returns its items under the kind's plural name with four paging fields: `count` is how many entries match the filter across every page, `total` is how many this page holds (not the number of matches; #275), and `limit` and `offset` echo the page asked for.

## Ratings and Reviews

A work or creator shows its newest review: `rating` (a whole number 1-10), `review` (text) and `ratedAt`. The create tools take `rating` and `review` as a first review. The update tools change the newest review (creating one if there is none), and `null` clears a value; to add a review alongside the old ones, use `add-review`. `minRating` (a whole number 1-10) filters on the newest rating. The full history is in the [review tools](#review-tools).

## Book Tools

### `list-books`

List books with optional filtering and pagination.

**Parameters:**

- `limit`, `offset` (number, optional): Pagination
- `search` (string, optional): Search in title and description
- `authorId` (number, optional): Filter by author ID
- `minRating` (number, optional): Minimum newest rating (1-10)
- `status` (string, optional): `NOT_STARTED`, `IN_PROGRESS` or `COMPLETED`
- `seriesId` (number, optional): Only this series' entries, in series order

**Returns:**

```json
{
  "books": [
    {
      "id": 7,
      "title": "The Way of Kings",
      "description": "First book in The Stormlight Archive series",
      "isbn": "9780765326355",
      "publishedAt": "2010-08-31T00:00:00.000Z",
      "status": "COMPLETED",
      "statusLabel": "Completed",
      "rating": 10,
      "review": "Epic fantasy masterpiece.",
      "ratedAt": "2026-02-10T16:56:47.587Z",
      "seriesId": 1,
      "seriesPosition": 1,
      "authors": [{ "id": 1, "name": "Brandon Sanderson" }],
      "createdAt": "2026-02-10T16:56:47.587Z",
      "updatedAt": "2026-02-10T16:56:47.587Z"
    }
  ],
  "total": 1,
  "count": 18,
  "limit": 50,
  "offset": 0
}
```

**Example Usage:**

- "List all books"
- "Show me books by Brandon Sanderson"
- "Find books rated 8 or higher"

### `get-book`

Get one book, with its authors.

**Parameters:**

- `id` (number, required): Book ID

**Returns:** a book, in the same shape as a `list-books` entry. Its reviews are in `list-reviews` (subject `book`).

### `create-book` (Admin Only)

Create a new book in the catalog.

**Parameters:**

- `title` (string, required): Book title
- `description` (string, optional): Book description
- `isbn` (string, optional): ISBN (must be unique)
- `publishedAt` (string, optional): Publication date (ISO 8601 format)
- `status` (string, optional): Reading status
- `rating`, `review` (optional): A first review
- `authorIds` (array of numbers, optional): Author IDs to link to this book
- `seriesId`, `seriesPosition` (number, optional): Its series and place in it

**Returns:** the created book (same shape as `get-book`)

**Example Usage:**

- "Create a book titled 'New Book' by author #1"

### `update-book` (Admin Only)

Update an existing book. Only the fields given change.

**Parameters:**

- `id` (number, required): Book ID
- The `create-book` fields, all optional. `authorIds` replaces the set; a null `seriesId` takes it out of its series.

**Returns:** the updated book (same shape as `get-book`)

**Example Usage:**

- "Update book #1 to add a new description"
- "Change the authors for book #2 to include author #3"

### `delete-book` (Admin Only)

Delete a book from the catalog. Also removes its author links and reviews (cascade delete).

**Parameters:**

- `id` (number, required): Book ID to delete

**Returns:** the deleted book, under the key `book`

**Example Usage:**

- "Delete book #4"

## Author Tools

### `list-authors`

List authors with optional search and pagination.

**Parameters:**

- `limit`, `offset` (number, optional): Pagination
- `search` (string, optional): Search in name and bio

**Returns:**

```json
{
  "authors": [
    {
      "id": 1,
      "name": "Brandon Sanderson",
      "bio": "American fantasy and science fiction writer",
      "website": "https://www.brandonsanderson.com",
      "books": [{ "id": 7, "title": "The Way of Kings" }],
      "bookCount": 1,
      "createdAt": "2026-02-10T16:56:47.587Z",
      "updatedAt": "2026-02-10T16:56:47.587Z"
    }
  ],
  "total": 1,
  "count": 3,
  "limit": 50,
  "offset": 0
}
```

### `get-author`

Get one author, with their books (`id` and `title`).

**Parameters:**

- `id` (number, required): Author ID

### `create-author` (Admin Only)

Create a new author.

**Parameters:**

- `name` (string, required): Author name
- `bio` (string, optional): Biography
- `website` (string, optional): Website URL

### `update-author` (Admin Only)

Update author details. Only the fields given change.

**Parameters:**

- `id` (number, required): Author ID
- `name`, `bio`, `website` (string, optional)

### `delete-author` (Admin Only)

Delete an author. Also removes its book contributions (books remain, just unlinked).

**Parameters:**

- `id` (number, required): Author ID

**Returns:** the deleted author, under the key `author`

## Review Tools

Reviews belong to a subject: `subject` names the kind (`book`, `author`, `movie`, `videogame`, `content-creator`, `series`, `album` or `artist`) and `id` the record. They accumulate; the subject shows the newest rating and the newest text.

### `list-reviews`

List a work's or a creator's reviews, newest first (public). Takes `subject`, `id`, and `limit`/`offset`.

### `add-review` (Admin Only)

Add a review: `subject`, `id`, and a `rating` (whole number 1-10), a text `body`, or both; `reviewedAt` dates it.

### `update-review` (Admin Only)

Edit a review by `reviewId`: `rating`, `body` or `reviewedAt`; only the fields given change. A review must keep a rating or some text.

### `delete-review` (Admin Only)

Delete a review by `reviewId`. An older rating or text may then show on the subject.

---

## Movie Tools

### `list-movies`

List movies with optional filtering and pagination.

**Parameters:**

- `limit` (number, optional): Maximum number of results (default: 50)
- `offset` (number, optional): Number of results to skip for pagination
- `search` (string, optional): Search in title and description
- `minRating` (number, optional): Minimum newest rating (1-10)
- `status` (string, optional): Filter by status

**Returns:**

```json
{ "movies": [ /* movie objects */ ], "total": 10 }
```

### `get-movie`

Get detailed information about a specific movie.

**Parameters:**

- `id` (number, required): Movie ID

### `create-movie` (Admin Only)

Create a new movie (IASN, IMDB ID supported).

**Parameters:**

- `title` (string, required)
- `description` (string, optional)
- `iasn` (string, optional, unique)
- `imdbId` (string, optional, unique)
- `tmdbId` (string of digits, optional, unique; `lookup-title` gives it)
- `releasedAt` (string, optional)
- `status`, `rating`, `review`, `seriesId`, `seriesPosition` (optional)

### `update-movie` (Admin Only)

Update an existing movie's details.

### `delete-movie` (Admin Only)

Delete a movie (admin only).

---

## VideoGame Tools

### `list-videogames`

List video games with optional filters (platform, search).

**Parameters:**

- `platform` (string, optional): Games on `PlayStation`, `Xbox` or `PC`, among their others
- `search` (string, optional)
- `limit`, `offset` (pagination)

### `get-videogame`, `create-videogame`, `update-videogame`, `delete-videogame`

CRUD tools for video games. A game has one or more `platforms` (PlayStation|Xbox|PC), returned in that order; `create-videogame` needs at least one, and `update-videogame` replaces the set. The singular `platform`, deprecated in client 1.15, was removed in 2.0 (#233, [api-deprecation.md](api-deprecation.md)); `list-videogames` still filters by one `platform`. Both support `igdbId`.

---

## Album and Artist Tools (#279)

### `list-albums`, `get-album`, `create-album`, `update-album`, `delete-album`

CRUD tools for albums (also EPs, singles, compilations and live records). An album has `title`, `albumType` (`ALBUM|EP|SINGLE|COMPILATION|LIVE`, default `ALBUM`), `status`, `description`, `releasedAt`, `spotifyId` (an id, `spotify:album:` URI or open.spotify.com link, stored as the id; unique), `coverUrl` (http or https), `upc` (the barcode: a UPC-A or EAN-13 with a valid check digit; unique), `musicbrainzId` (the MusicBrainz release group, a UUID; unique), the shared rating fields, and `artistIds` (the credited artists; replaces the set on update). `list-albums` filters by `artistId`, `albumType`, `status`, `minRating` and `search`.

`get-album` also returns the album's `tracks` (#284): `disc`, `position`, `number` (as printed), `title`, `lengthMs` and `isrc`, in disc then position order. Lists leave them out. They come from MusicBrainz, never from callers: when a create or update leaves an album with a new `musicbrainzId` (or one whose tracks were never fetched), the server fetches the release group's track list from one representative release (official, earliest, fewest discs) and stores it, filling `coverUrl` and `upc` too when they are empty. A typed cover or barcode wins. Clearing `musicbrainzId` clears the tracks. If MusicBrainz is down the save still succeeds, without tracks, and the next save tries again.

### `list-artists`, `get-artist`, `create-artist`, `update-artist`, `delete-artist`

CRUD tools for artists and bands: `name`, `bio`, `website` and `imageUrl` (http or https), and `spotifyId` (an id, URI or link; unique). An artist lists the albums crediting it. It is rated through the review tools (`add-review` with subject `artist`); its `rating`, `review` and `ratedAt` show the newest review. Deleting an artist keeps their albums, without them.

## Catalog Lookup Tools (#285)

Before adding a book, movie, game or album, find it in an open catalog. Nothing is saved; a draft's fields go into the kind's create tool. Both tools answer an error naming the catalog when it is down, or (TMDB, IGDB) not configured.

### `suggest-titles`

- `kind` (`book|movie|videogame|album`, required)
- `query` (string, required): a title or the start of one; under 2 characters gives nothing

Returns up to 8 `suggestions`, each with `lookupId`, `title`, `year`, `credit` (author, developer or artist; movies have none), `imageUrl` and `source` (`name`, `id`, `url`). Sources: Open Library (books), TMDB (movies), IGDB (games), MusicBrainz (albums). A book's `lookupId` is an ISBN, preferring an English-language edition.

### `lookup-title`

- `kind` (required)
- `id` (string, required): a suggestion's `lookupId`, or an ISBN-10/13 typed by hand. For an album, also a barcode (UPC or EAN) or a Spotify album id, URI or link: the barcode (Spotify's, for a link) is matched to its MusicBrainz release group, and the draft carries `upc` (and `spotifyId`). A barcode MusicBrainz doesn't know is not found.

Returns a draft: the create input's fields (title, description, dates, `isbn`/`tmdbId`/`imdbId`/`igdbId`, album type), credits by name (`authors`, `directors`, `developers`, `artists`) to match against the library, a cover or poster URL, and `source`. A book's `publishedAt` is its first publication year when Open Library knows it. A game's `platforms` keep only PlayStation, Xbox and PC. An album's cover is offered only when the Cover Art Archive has one.

TMDB's terms ask that its data be credited where it is shown: `source.name` and `source.url` are there for that.

## Content Creator Tools

### `list-content-creators`

List content creators with optional search and pagination.

### `get-content-creator`, `create-content-creator`, `update-content-creator`, `delete-content-creator`

CRUD tools for content creators, with `description` and `website` fields. A content creator is a `Creator` with the content-creator role, and its id is the creator's id since client 2.0 (#233); ids from before then no longer resolve.

## Access Control

- **Public read**: the list and get tools, and `list-reviews`
- **Admin**: every create, update and delete, including reviews

## Results

A tool that succeeds returns its value twice: as JSON text, and as `structuredContent` matching the tool's advertised `outputSchema` (#206). Every tool declares one except `prepare-bet-slip` and `lookup-title` (whose draft is a different object for each kind). The schemas are the REST contract's response schemas, open to added fields.

The odds tools (#293) use their routes' response schemas from `src/odds/definition.ts`. Each result is parsed through its schema before it's returned, so a field The Odds API adds is dropped rather than failing the call. `get-odds` always returns `{ count, events }`: with an `eventId`, that's a list of one.

`list-users` returns `{ users: [...] }` (structured content is an object), and `get-user` takes the profile's string `id` or an `email`.

## Error Handling

A tool that fails returns an error result (`isError: true`): the message as text (`Error: Book not found`), and a stable code in `_meta.error.code` for clients to branch on (#208). Never match on the message; it may be reworded. The code is not in `structuredContent`: SDK clients check that against the tool's output schema even on an error, and would reject it.

| Code | Meaning | REST status |
|------|---------|-------------|
| `VALIDATION` | The input breaks a rule | 400 |
| `NOT_FOUND` | No such record | 404 |
| `CONFLICT` | A unique value is taken | 400 |
| `INVALID_STATE` | The record's state forbids the action | 409 |
| `EXPIRED` | A time window has closed | 410 |
| `QUOTA_EXCEEDED` | A limit is used up | 429 |
| `SOURCE_UNAVAILABLE` | An outside service is down or not configured | 503 |
| `UNAVAILABLE` | The database is down or not configured | 503 |
| `INTERNAL` | Anything else: a bug | 500 |

A database that is down is an `UNAVAILABLE` error, never an empty list: "no books" and "no database" must not look the same.

## Database Seeding

The seed script creates local development data:

- Admin profiles (the owner's, and a test `admin@example.com`)
- 2 authors and 3 books, two of them with a first review
- A few sample movies, video games and content creators

Run: `pnpm run prisma:seed`
