# kidsComms public assets

Everything in `frontend/public/` is served to anyone on the internet, whether or
not a page links to it. Only put a file here if we hold the right to publish it.

Movies and library books are **not** stored here. They come from the KidSpace
API (movies stream through Mux; books live in Supabase Storage) and are imported
with the seed scripts from owner-approved entries only:

```bash
cd backend
python scripts/seed_kidspace_media.py --from-draft --approved-only
python scripts/seed_kidspace_books.py --from-draft --approved-only
```

The candidate list, licence checks and approval steps are in
`docs/content/KIDS_LIBRARY_DRAFT.md`. Read its "Content rules used" section
before proposing anything new.

## What is here

| Path | Used by | Status |
|---|---|---|
| `placeholders/book.svg`, `placeholders/film.svg` | Fallback cover and poster (`BOOK_COVER_PLACEHOLDER`, `VIDEO_POSTER_PLACEHOLDER` in `frontend/lib/theater-content.ts`) | Ours |
| `covers/luna-midnight-cover.jpg`, `posters/featuredartistpromo.png` | "The Adventures of Luna and Midnight: The Starry Key" by Ayaana S. Clark | **Needs a signed licence** (see below) |
| `posters/authors/alicefayes.jpg`, `ayaanasclark.jpg`, `trevorsmith.jpg` | Featured authors on `app/my-circle/child/library/page.tsx` | **Needs signed releases** (see below) |
| `posters/4D7C4F13-….png`, `91AC0B05-….png`, `C7668A38-….png` | "CommonGround Originals, coming soon" on the child dashboard | Provenance to confirm (tool terms must allow commercial use) |
| `posters/videogame-posters/IMG_2307.jpg`–`IMG_2309.jpg` | Arcade page | Provenance to confirm |

## Needs signed releases before launch

These stay in place on the owner's instruction, but must not ship publicly
without paperwork on file:

- **Ayaana S. Clark**: photo and likeness release for `posters/authors/ayaanasclark.jpg`,
  and a written licence for the book "The Adventures of Luna and Midnight: The
  Starry Key" (`covers/luna-midnight-cover.jpg`, `posters/featuredartistpromo.png`).
  If the author is a minor, a parent or guardian must also sign.
- **Alice Fayes**: photo and likeness release for `posters/authors/alicefayes.jpg`.
- **Trevor Smith**: photo and likeness release for `posters/authors/trevorsmith.jpg`.

If a release can't be obtained, replace the photo with the person's initials and
remove the book.

The Luna and Midnight PDF was never in this folder, so the book is not listed in
the Watch Together storybooks. Add it to `theater-content.ts` once the PDF and
the licence are both in hand.

## Removed

Removed in the November 2026 licence clean-up (see the audit in
`docs/content/KIDS_LIBRARY_DRAFT.md`): the Mario and "Sonic" movie posters, the
`design-inspo/` screenshots (Disney/Pixar stills), the four Starfall readers,
the Backpack Bears plant book and the six cover images that didn't match their
books. Betty Boop, Popeye, Tom Sawyer and The Jungle Book were dropped from the
seed scripts; `backend/scripts/content/remove_unlicensed_media.py` hides them in
databases seeded earlier.

## Adding an asset

1. Confirm the licence allows use in a free or paid app (public domain, CC0,
   CC BY, CC BY-SA). No NC or ND licences, no fan art, no studio posters, no
   screenshots of other products.
2. Record the source, licence and credit wording in the library draft.
3. Use flat images that match `frontend/DESIGN.md`. If you don't have a real
   cover, use the placeholders above.
4. Grep for the path after adding or removing a file so nothing 404s.
