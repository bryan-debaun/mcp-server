# MCP Database Tools - Book Catalog

This document describes the MCP tools for managing a book catalog database with authors, books, and ratings.

## Database Schema

### Models

- **Work**: What every book, movie, game and album shares: title, description, release date. Each has a detail row (`Book`, `Movie`, `VideoGame`, `Album`) with only its own columns, such as `Book.isbn`; the API addresses a work by that row's id.
- **LibraryEntry**: A work's status (`NOT_STARTED`, `IN_PROGRESS`, `COMPLETED`).
- **Review**: Ratings (1-10) and review text, of a work or a creator. They accumulate; a work shows the newest rating and the newest text.
- **Creator** and **CreatorRole**: Authors, artists and content creators are creators with a role. An author's id is its creator's id.
- **Contribution**: Who made a work in which role. A book's authors are its `AUTHOR` contributions.

The old per-kind columns and the `Author` and `BookAuthor` tables are no longer written (#233) and will be dropped.

### Relationships

- Books can have multiple authors
- Authors can have multiple books  
- Works and creators can be reviewed many times; reviews accumulate

## Book Tools

### `list-books`

List books with optional filtering and pagination.

**Parameters:**

- `limit` (number, optional): Maximum number of results (default: 50)
- `offset` (number, optional): Number of results to skip for pagination
- `search` (string, optional): Search in title, description, ISBN
- `authorId` (number, optional): Filter by author ID
- `minRating` (number, optional): Minimum average rating (1-10)

**Returns:**

```json
{
  "books": [
    {
      "id": 1,
      "title": "The Way of Kings",
      "description": "Epic fantasy novel...",
      "isbn": "978-0765326355",
      "publishedAt": "2010-08-31",
      "averageRating": 9.5,
      "ratingCount": 2,
      "authors": [
        {
          "id": 1,
          "name": "Brandon Sanderson"
        }
      ],
      "createdAt": "2026-02-01T...",
      "createdBy": 1
    }
  ],
  "total": 3
}
```

**Example Usage (Copilot Chat):**

- "List all books"
- "Show me books by Brandon Sanderson"
- "Find books with rating above 8"
- "Search for books about 'fantasy'"

### `get-book`

Get detailed information about a specific book including authors and ratings.

**Parameters:**

- `id` (number, required): Book ID

**Returns:**

```json
{
  "id": 1,
  "title": "The Way of Kings",
  "description": "Epic fantasy novel...",
  "isbn": "978-0765326355",
  "publishedAt": "2010-08-31",
  "authors": [
    {
      "id": 1,
      "name": "Brandon Sanderson",
      "bio": "American fantasy writer...",
      "website": "https://brandonsanderson.com"
    }
  ],
  "ratings": [
    {
      "id": 1,
      "rating": 10,
      "review": "Amazing book!",
      "userId": 1,
      "createdAt": "2026-02-01T..."
    }
  ],
  "averageRating": 9.5,
  "totalRatings": 2,
  "createdAt": "2026-02-01T...",
  "createdBy": 1
}
```

**Example Usage:**

- "Show me details for book #1"
- "What are the ratings for The Way of Kings?"

### `create-book` (Admin Only)

Create a new book in the catalog.

**Parameters:**

- `title` (string, required): Book title
- `description` (string, optional): Book description
- `isbn` (string, optional): ISBN number
- `publishedAt` (string, optional): Publication date (ISO 8601 format)
- `authorIds` (array of numbers, optional): Author IDs to link to this book
- `createdBy` (number, optional): User ID of creator

**Returns:**

```json
{
  "id": 4,
  "title": "New Book",
  "description": "A great book",
  "isbn": "978-1234567890",
  "publishedAt": "2024-01-01",
  "authors": [...],
  "createdAt": "2026-02-01T...",
  "createdBy": 1
}
```

**Example Usage:**

- "Create a book titled 'New Book' by author #1"

### `update-book` (Admin Only)

Update an existing book's details.

**Parameters:**

- `id` (number, required): Book ID
- `title` (string, optional): New title
- `description` (string, optional): New description
- `isbn` (string, optional): New ISBN
- `publishedAt` (string, optional): New publication date
- `authorIds` (array of numbers, optional): New list of author IDs (replaces existing)

**Returns:** Updated book object (same format as `get-book`)

**Example Usage:**

- "Update book #1 to add a new description"
- "Change the authors for book #2 to include author #3"

### `delete-book` (Admin Only)

Delete a book from the catalog. Also removes its author links and reviews (cascade delete).

**Parameters:**

- `id` (number, required): Book ID to delete

**Returns:**

```json
{
  "success": true,
  "message": "Book deleted successfully"
}
```

**Example Usage:**

- "Delete book #4"

## Author Tools

### `list-authors`

List authors with optional search and pagination.

**Parameters:**

- `limit` (number, optional): Maximum number of results (default: 50)
- `offset` (number, optional): Number of results to skip
- `search` (string, optional): Search in name, bio

**Returns:**

```json
{
  "authors": [
    {
      "id": 1,
      "name": "Brandon Sanderson",
      "bio": "American fantasy writer...",
      "website": "https://brandonsanderson.com",
      "bookCount": 2,
      "createdAt": "2026-02-01T...",
      "createdBy": 1
    }
  ],
  "total": 2
}
```

### `get-author`

Get detailed author information including all their books.

**Parameters:**

- `id` (number, required): Author ID

**Returns:**

```json
{
  "id": 1,
  "name": "Brandon Sanderson",
  "bio": "American fantasy writer...",
  "website": "https://brandonsanderson.com",
  "books": [
    {
      "id": 1,
      "title": "The Way of Kings",
      "publishedAt": "2010-08-31",
      "averageRating": 9.5
    }
  ],
  "createdAt": "2026-02-01T...",
  "createdBy": 1
}
```

### `create-author` (Admin Only)

Create a new author.

**Parameters:**

- `name` (string, required): Author name
- `bio` (string, optional): Biography
- `website` (string, optional): Website URL
- `createdBy` (number, optional): User ID of creator

### `update-author` (Admin Only)

Update author details.

**Parameters:**

- `id` (number, required): Author ID
- `name` (string, optional): New name
- `bio` (string, optional): New bio
- `website` (string, optional): New website

### `delete-author` (Admin Only)

Delete an author. Also removes its book contributions (books remain, just unlinked).

**Parameters:**

- `id` (number, required): Author ID

## Rating Tools

### `list-ratings`

List ratings with optional filtering.

---

## Movie Tools

### `list-movies`

List movies with optional filtering and pagination.

**Parameters:**

- `limit` (number, optional): Maximum number of results (default: 50)
- `offset` (number, optional): Number of results to skip for pagination
- `search` (string, optional): Search in title and description
- `minRating` (number, optional): Minimum average rating (1-10)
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
- `createdBy` (number, optional)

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

**Parameters:**

- `limit` (number, optional): Maximum results (default: 50)
- `offset` (number, optional): Pagination offset
- `bookId` (number, optional): Filter by book
- `userId` (number, optional): Filter by user

**Returns:**

```json
{
  "ratings": [
    {
      "id": 1,
      "rating": 10,
      "review": "Amazing book!",
      "bookId": 1,
      "bookTitle": "The Way of Kings",
      "userId": 1,
      "createdAt": "2026-02-01T..."
    }
  ],
  "total": 2
}
```

### `create-or-update-rating` (Authenticated Users)

Create a new rating or update an existing one for a book. Users can only have one rating per book (upsert).

**Parameters:**

- `bookId` (number, required): Book to rate
- `rating` (number, required): Rating value (1-10)
- `review` (string, optional): Review text
- `userId` (number, required): User creating the rating

**Returns:** Created/updated rating object

**Validation:**

- Rating must be between 1 and 10
- One rating per user per book

### `delete-rating` (Owner or Admin)

Delete a rating. Users can only delete their own ratings unless they're an admin.

**Parameters:**

- `id` (number, required): Rating ID

## Access Control

- **Public Read**: List and get operations for books, authors, and ratings
- **Authenticated Write**: Create/update/delete ratings (users can only modify their own)
- **Admin**: Full CRUD on books and authors, can delete any rating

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

The seed script creates initial data:

- Admin user (<brn.dbn@gmail.com>)
- 2 authors (Brandon Sanderson, Patrick Rothfuss)
- 3 books (The Way of Kings, The Name of the Wind, Mistborn: The Final Empire)
- 2 sample ratings

Run: `pnpm run prisma:seed`
