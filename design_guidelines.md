# The look of Athena's console

The watch at night over a city of marble: midnight blue and moonlight in the dark, marble in the light, one thin line
of gold. The two themes are drawn and measured alike.

## What never changes

1. **The stop** (`components/look/StopLink.tsx`): top right, 24 px from the edge and 12 px on a phone, 12 px from the
   top, 104 by 40 px (96 on a phone). A plain link with one word. Nothing lies over it and nothing moves near it. What is
   laid over a page begins under the bar (`--bar`) and closes when the stop is pressed.
2. **Its red is its own.** `variant="destructive"` is for a button that stops something. A button that deletes or takes
   away is `variant="removes"`. What went wrong is `text-bad`, a line or a small sign, never a filled block.
3. **No view transition** (`startViewTransition`): while one runs, a browser takes no press.

## Colours

The values are in `client/src/styles/athena.css`; a page names a class (`text-muted-foreground`, `bg-card`, `border-input`),
never a value. Tailwind's `amber`, `emerald`, `red` and the like are the one colour their state has here.

| State | Class | Sign (`<State kind>`) |
|---|---|---|
| fine | `ok` | circle with a check |
| look at this | `look` | triangle |
| bad | `bad` | filled diamond with a cross |
| not known | `unk` | dashed circle with a question mark |
| stopped or paused | `held` | octagon with a bar, in the colour of the text |

The sign comes first, then the word, then the colour. Gold (`gold`) is a line of at most two pixels, a medallion or a
rim: never a state, never an area, never a line in a chart. A chart takes `chart-1` to `chart-5` in that order.

## Faces

IBM Plex Sans for everything, IBM Plex Mono for codes, Marcellus for the name, page titles and section titles
(`page-title`, `section-title`, never under 20 px), Cormorant Garamond for the headline of the sign-in and the one
sentence of the myth (`myth`). Nothing is set smaller than 12 px, and nothing in spaced capitals but the name.

## Parts

| For | Take |
|---|---|
| the top of a page | `PageHeader`: medallion, name, one sentence |
| a surface | `GlassCard`: 10 px corners at the top, 28 px at the bottom |
| a table | `components/table/DataTable.tsx`: sorted, found in, two heights, CSV, print, a row opens beside it |
| a page with nothing on it yet | `components/look/EmptyPage.tsx`: never for a list that could not be read or was narrowed to nothing |
| a strip of tabs | `<nav className="tabs">` |
| a chart | loaded later with `components/Later.tsx`; never a page that sends a stop |

## Pictures and ornaments

A picture stands on the sign-in, above the start page and on an empty page, never on a page where somebody works, and no
word stands on one. An ornament means nothing and never looks like data. AVIF with a WebP copy, in `attached_assets/look`.
The artwork is hidden from a screen reader and not printed.

## Motion

One entrance a page, at most a second, and none where the system asks for less. No loop. No number counts up.
