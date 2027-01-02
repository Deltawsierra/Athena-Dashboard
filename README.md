# Athena AI Desktop

Athena is the Mythos AI Security console: an Electron desktop app with an
embedded Express API and a local SQLite database.

## Requirements

- Node.js 20 or later
- npm

`better-sqlite3` is a native module. `npm install` downloads a prebuilt binary
for your Node version where one exists; where none does it compiles one, which
needs a C++ toolchain (on Windows, the Visual Studio Build Tools).

## Getting started

```bash
npm install
npm run dev          # API + Vite dev server on http://127.0.0.1:5000
```

To run the desktop shell against the dev server:

```bash
npm run electron
```

The `npm` commands are the same in PowerShell, and `npm run dev` and `npm start` set
`NODE_ENV` themselves (through `cross-env`), so neither needs a variable set first. What is
not the same is a `NAME=value` prefix on a command line (below): in PowerShell set the
variable for the session first, with `$env:NAME = "value"`, in the window that runs the
command (the PowerShell forms below have not yet been run on a Windows host).

Closing the desktop shell in development ends the dev server it started. On Windows that
means the processes under the `cmd.exe` that `npm run dev` runs in (`taskkill /T`, run from
`%SystemRoot%\System32` and not looked up on `PATH`, so that a `taskkill.exe` earlier on
`PATH` is never the one that runs), so the port and the database file are free again; a test
on a Windows CI runner covers it.

### First sign-in

On first start the database is created with ONE account, `admin`, and no
password is written anywhere in this repository:

- Set `ATHENA_INITIAL_ADMIN_PASSWORD` (at least 12 characters) before the
  first start to choose the admin's first password (in PowerShell,
  `$env:ATHENA_INITIAL_ADMIN_PASSWORD = "<12 or more characters>"`); or
- leave it unset (or shorter), and a random password is generated and
  written once to `initial-admin-password.txt` in the data directory, beside
  the database (`ATHENA_USER_DATA`, the directory of `ATHENA_DB_PATH`, or the
  working directory), readable only by the user the server runs as. The log
  says where the file is; it never prints the password.

On Windows that sentence rests on something other than the file mode. The file is
written with mode `0600` (as is the per-install `session-secret` file), but Windows
does not apply POSIX mode bits to who may read a file, so there the mode does not
limit who can read it. What decides is the access list of the folder the file is in. A folder under
your user profile, where the desktop app keeps its data, inherits the profile's list,
which by default names your account, the Administrators group and the system. A data
directory you point `ATHENA_USER_DATA` or `ATHENA_DB_PATH` at elsewhere has whatever
list that location has. Neither this repository's code nor its tests check the list,
so if the folder is shared, look at it (`icacls <folder>` in PowerShell) before relying
on the file.

Sign in as `admin` with that password. Before anything else the app asks for
a new one (at least 12 characters, not the current one, not the username);
until it is set, the account can only change its password, sign out, read
itself, and send stops -- every scan and retest Stop, the kill switch, and a
failsafe pause, stand-down or terminate, which are never held back. Delete the
password file once you have signed in.

### Emergency codes: the stops, when nobody can sign in

Signing in with a password needs this server's database. An emergency code does
not. An administrator makes one for a named person on the Teams
page, under "Access & Permissions". The code is shown once; only its SHA-256 is
kept. Its holder enters it on the sign-in page, under "Cannot sign in, and
something has to be stopped?".

- **It sends stops and nothing else.** The kill switch; a scan's Stop; drafting or
  signing a failsafe pause, stand-down or terminate; withdrawing a resume or a
  release; a deployment paused; the gateway's blocking turned off; the stops of Achilles and
  Minotaur. It cannot lift a stop, start anything, read a
  finding, make a key or change an account. A failsafe command still needs its
  operators' own signatures.
- **It is checked from memory.** This server reads the emergency accounts as it
  starts, and again every minute, in the background. A database that stops
  answering later does not hold a code up. If it could not be read since the
  start, the answer says the code is not known yet, never that it is wrong.
- **It is loud.** Every signed-in screen says whose code was used and when, until an
  administrator acknowledges it. The log says it at once. The audit log has it, and
  every stop sent with it, under `emergency:<holder>`.
- **It is not shut out.** Wrong codes are counted into one line every ten minutes and
  lock nobody out: a code is 256 random bits.

Keep at least two, held by two people who are not away together, somewhere that
needs no sign-in to reach. Try each in a drill every 90 days: tick "This is a
drill". The stops on the page are real in a drill too. After a real use, make its
holder a new code and withdraw the old one. A code withdrawn on another dashboard
of the same database is refused here within a minute.

### Signing in through an identity provider

Off until it is configured, and beside the password sign-in, never in place of it.
It is OpenID Connect (the authorization code flow, with PKCE), so any provider that
speaks it will do, and none is built in. Register this console there as one client,
with the callback address `<ATHENA_PUBLIC_URL>/api/auth/oidc/callback`, and set:

| Variable | What it is |
|---|---|
| `ATHENA_OIDC_ISSUER` | The provider's issuer address. Setting it turns this on. |
| `ATHENA_OIDC_CLIENT_ID` | This console's id there. |
| `ATHENA_OIDC_CLIENT_SECRET` | Its secret, where the provider gives one. |
| `ATHENA_PUBLIC_URL` | This console's own address, as a browser reaches it. |
| `ATHENA_OIDC_LABEL` | What the sign-in button calls the provider. Optional. |
| `ATHENA_OIDC_SCOPE` | What is asked for beside `openid`. `profile email` when unset. |

Both addresses must be https, but on this machine itself. With an https address set
`COOKIE_SECURE=true` too. What is configured wrong is said at start-up, and leaves
this off.

- **The provider says who somebody is, and an administrator here says what they may
  do.** Somebody the provider knows and nobody here does gets no session and no
  account. They wait on the Teams page, under "Access & Permissions", until an
  administrator gives them an account by name, or dismisses them. A person is their
  issuer and subject: never an email address, which may be given to somebody else.
- **An account that was here before is linked by its holder**, signed in to it and
  giving its password, from the account menu. One person is one account.
- **Every ten minutes the provider is asked whether it still vouches for a session**,
  where it gives a refresh token. When it says no, the session holds only its stops
  from then on, and ends eight hours after the sign-in. When it does not answer for an
  hour, or eight hours have passed, the session holds only its stops until the person
  signs in again. An administrator ends a session at once, stops included, by ending
  the person's access or deactivating the account.
- **No stop asks the provider anything.** Whoever is signed in sends every stop while
  it is away. Whoever is not has a password, or an emergency code.
- **What is recorded** of a sign-in is who, how, when, and a SHA-256 of the
  provider's statement. No token, code or secret is logged, recorded or answered.

- **Athena-Backend is signed in to by the same statement**, sent to it once, in the
  background, in place of a password. It checks the statement itself, with the
  provider's own keys, and has its own list of who is which account there. A backend
  without that takes a password, as before ("Each person reaches Athena-Backend as
  themselves", below).

What it does not do yet: the desktop app opens no other site, so it signs in with a
password. It has been tested against a provider of the tests' own, and not against any
vendor's.

### Signing in through a SAML 2.0 provider

The second kind of provider, beside the one above and under the same rules for who gets
which account and role. Here Athena-Backend does the checking: it holds the provider's
name, address and certificate (its README, "Signing in through a SAML 2.0 provider"), and
this console carries the request and the answer between it and the browser. On this
console set:

| Variable | What it is |
|---|---|
| `ATHENA_SAML_LABEL` | What the sign-in button calls the provider. Setting it turns this on. |
| `ATHENA_PUBLIC_URL` | This console's own address, as a browser reaches it. It must be https. |
| `ATHENA_FAILSAFE_URL` | Athena-Backend's address, as for everything else read there. |

**Which address belongs where.** With `https://console.example` as `ATHENA_PUBLIC_URL`:

| Address or name | Where it goes |
|---|---|
| `https://console.example/api/auth/saml/callback` | At the provider: Reply URL (Entra ID), or Single sign-on URL (Okta), also called assertion consumer service. On Athena-Backend: `ATHENA_SAML_CALLBACK_URL`. The same in both, to the letter. |
| The service's name, such as `https://console.example/saml` | At the provider: Identifier, Audience URI or entity id. On Athena-Backend: `ATHENA_SAML_ENTITY_ID`. A name, and no page answers there. |
| `https://console.example/api/auth/saml/metadata` | Only for a provider that reads a service's description from an address. Athena-Backend writes it, and this console hands it on. |
| The provider's own address, name and certificate | On Athena-Backend alone. |

- **It needs https.** The provider has the browser send its answer from another site, and
  a browser lets a cookie come along with that over https alone (`SameSite=None; Secure`).
  Where `ATHENA_PUBLIC_URL` is not https this way in is off, and the start-up log and the
  sign-in page say so. People have to open the console at that address. The session's own
  cookie keeps its rule (`SameSite=Lax`). Set `COOKIE_SECURE=true` too.
- **One route takes a form from another site**, the callback, and no other does. It takes
  two fields of a bounded size, once, from the browser that began the sign-in, within ten
  minutes. This console does not open what the provider says: it sends it to
  Athena-Backend, once, and never logs or records it, but for its SHA-256.
- **Somebody nobody has linked** gets no session. The sign-in page shows them the two values
  an administrator needs: the provider's name, and its name for them. They wait on the
  Teams page as above. Athena-Backend has its own list of who is which account there.
- **The provider is not asked again**, as SAML has nothing to ask with. Eight hours after the
  sign-in a session holds only its stops, until the person signs in again.
- **No stop waits for any of it.** The sign-in page is drawn, with the password, the
  emergency code and `/stop`, whether or not the provider or Athena-Backend answers.

What it does not do: a sign-in the provider begins by itself (its tile for this
application), single logout, and the desktop app. It has been tested against a stand-in,
and not against any vendor's provider.

### The Stops page

`/stops`, first in the menu and in the top bar of a narrow window, has everything this console can stop: the kill switch, each
scan and retest that may be running with its Stop, each deployment with its Pause,
and the gateway's blocking, turned off. It is drawn from this server's memory (`GET /api/stop-list`), so it is there
when the database or Athena-Backend cannot be read. The same list is on the page
of an emergency code, and on the page that asks for a new password.

Above its button stands whether the kill switch is engaged now, since when, by whom and how it is turned off, whoever
engaged it and wherever (`GET /api/stopped`, which every other page's line reads too). Where that cannot be read it
says "Not known", and the button sends all the same; so it does on the page of an emergency code and of a session that
holds only its stops, which may not read it. Of a customer of Achilles that this console has sent no stop
since it started, it says that whether the customer is stopped is not known here.

For the Pauses, the console keeps the id, name and environment of each deployment
somebody has read here in the last 90 days, and says when that was. It keeps
nothing else of one. A deployment nobody has read here is paused by its id.

### Questions after a break-in

Each page answers one question, in one sentence first, then what was looked at and what was not, then what
to do next. A count that is not known reads "not known", never zero.

| Page | Question | Answered by |
| --- | --- | --- |
| `/authority/incident` | Was this a break-in? | Athena-Backend, for one deployment |
| `/authority/taken` | Which keys of an incident does their issuer still accept, and since when? | Athena-Backend, for one deployment |
| `/ask/open` | What is still open after a break-in? | the engine |
| `/ask/access` | Who still has access? | the engine |
| `/ask/loaded` | What did this program load? | the engine |
| `/ask/protection` | Does the protection work on every way in?, and what the firewall stopped | the engine |
| `/authority/keys` | What stops working if I turn this key off? | Athena-Backend, for one deployment |
| `/authority/traces` | Who can read what the AI was asked? (from lists you hand in) | Athena-Backend, for one deployment |

The page of who can read what the AI was asked holds no list of its own: an administrator hands one in as CSV for
each store, and may make findings of what it says, which count in the release decision. "Not known" is never drawn
as "no". Where the backend takes something typed for a key, the form is emptied. Code: `server/trace-stores.ts`,
`client/src/components/asked/AiLog.tsx`.

### One workflow, one package

Three pages under "Show an auditor", each for one deployment and each as Athena-Backend serves it.
`/authority/package` makes a package on one workflow and reads it: the agreement first, then the recommendation with
its reasons, then the parts, with what is not known. It prints without the menu and with its digest on each sheet.
`/authority/agreement` shows which agreement a test runs under, its versions and which runs count; an administrator
records the next one. `/authority/crossovers` shows harm beside good work not done. "Cannot say" is a state of its
own, and no agreement is never drawn as one. An agreement changes no gate, and no stop waits for these pages.
Code: `server/workflow-packages.ts`, `client/src/components/auditor/`.

For the engine's questions a person pastes or opens a record, at most 80,000 bytes; each has an example with
made-up data, marked as such. Nothing of the record or the answer is kept here. Smaller parts stand on pages
that were there: repairs and updates on Repair plans, outages on Back to service, a fleet on Records still
arriving, decoys and an export in order on Logs that came in.

No page turns a key off, and nothing that stops or revokes something waits for one. A question writes nothing,
so an engaged kill switch lets it through. Code: `server/asked.ts`, `server/incident-questions.ts`,
`client/src/pages/Ask.tsx`, `client/src/components/asked`.

### What Athena may do alone

Alerts, "What Athena may do alone": for slowing a sender down, holding an address and refusing a request, the step
Athena has shown it can be trusted on, what is missing for the next one, and the cases a person judges. Everybody
reads it; administrators and operators write. Letting the steps decide needs a second person with another operator
key: this console holds one, so what it asked for is agreed to with another one. A step down needs one press and is
offered even where the page cannot be read. Nothing on the page is a stop, and no stop waits for it. It needs an
engine that has the ladder; an older one is said in one sentence.

### Stops of all three products

At the top of the Stops page, of the page of an emergency code and of a session that holds only its
stops, one button stops Athena, Achilles and Minotaur. Below it each has a part of its own: what it
stops, its button, and what came of the last press. It is a safety net beside the stops in each
product's own console.

- **Athena:** the stop of every scan (`POST /api/scans/stop-all`), and for an administrator the kill
  switch as well. Whoever may stop one scan may stop them all: administrators, operators and members. It
  reaches the scans on this console's list, and says what it did not reach: a scan that is being started,
  or somebody else's retest. It holds nothing new back. The kill switch does, and asks the engine for its
  own list too. Each scan's outcome is said by itself, and one without an answer is sent again until the
  engine answers or the scan's record says that it has ended.
- **Achilles:** every customer set here, or one of them, each with that customer's own key
  (`POST /api/achilles/stop-all`, `/api/achilles/customers/<customer>/stop`). Two customers with one
  key, or one variable, are both shown as not set up: one of the two would stop the wrong customer.
  Several engines: put their addresses into `ATHENA_ACHILLES_STOP_URL` with commas between, a new one at
  the end. A customer's variable then holds one key for all, or one for each address in the same order.
  Every engine has an outcome of its own, and one that cannot be used takes nothing from the others.
- **Minotaur:** everything that is running on a replica (`POST /api/replicas/stop-all`).

The three leave at the same moment, none waits for another, and each outcome is said by itself. The
stops of the other two go as this console's own do: from memory, on a connection of their own, by an
address held, past an engaged kill switch, by whoever may stop a scan, an emergency code among them.
The Stop of one scan or retest, and the kill switch's stop of either, is owed in the same way when nobody
answers it: it is sent again, by its own run id alone and after a restart too, until the engine answers or
the run's record has an end. One the engine refuses, or with no engine to send it to, is said and not repeated.
For as long as it is owed the page of that scan says so too, in the words of the Stops page and from the same answer
(`GET /api/stop-list`): after a reload, and for whoever else opens it.

So is the stop of a run whose record here goes, or never was: its test is deleted, its site is taken out, its
testing window is closed, or its start could not be recorded. What is needed to send it is kept with it
(`owed_pauses.about`), and the Stops page says why it was sent and that the run was not confirmed stopped. It goes to
the engine the run was at and to no other: while another address is set it is held, and says so, and what another
engine does not know is no end of it. A test's delete waits 3 seconds at most for the answer and then goes on; it stays
undone where the engine refuses the stop, as that one is not sent again. The withdrawal of a deleted client's
engagement at Athena-Backend is owed in the same way.

After 3 seconds without an answer the page says so, and the stop is sent again until the product
answers, also after a restart of this console. Once taken it is not sent again. Nothing here lifts one.
A product that is not set up says so and is not counted as stopped.

A customer's stop goes to Achilles with the name of whoever pressed (at most 80 characters, from
memory; "emergency code" for one) and "stopped from Athena's console" as the reason, so that its own
record says who it was. Where no name is in memory it goes without one, and at the same moment. One
that is sent again, after a restart too, carries the name of the first press. Where a product does not
take the connection the page says "it does not answer", and the technical word is in the log.

`/stop`, the page without a script, has the same buttons. The page that asks for a new password has them too.

**To act on when you update:** the building key no longer stands in for a missing stop key. Where
`ATHENA_REPLICA_STOP_KEY` is not set, no replica can be stopped from here, and the log says so at the
start. Set it, to a key that can only stop where the service gives one. The stop needs it and the
address, and no other key.

Code: `server/product-stops.ts`, `server/achilles-stops.ts`, `server/stop-wire.ts`,
`client/src/components/ProductStops.tsx`. Tests:
`tests/one-press-stops-all-three-while-everything-else-hangs.test.ts`,
`tests/a-silent-product-holds-no-other-and-its-stop-is-sent-again-after-a-restart.test.ts`,
`tests/one-customer-s-stop-never-goes-with-another-s-key.test.ts`,
`tests/the-stop-of-all-replicas-needs-the-address-and-the-stop-key-alone.test.ts` and
`tests/the-page-says-what-came-of-each-product-s-stop-by-itself.test.tsx`.

### The menu, and the start page

The menu follows the work of whoever defends an AI system. Above the groups, always in sight: Stops,
Failsafe and AI Control (administrators), and Overview. Below them six groups, one open at a time, with at most seven
entries each: **Check before release**, **Fix what was found**, **After release**, **After an
incident**, **Show an auditor** and **Administration**. Pages that belong together share an entry and
have a strip of at most seven tabs. No address changed: only where a page is listed did.

- **The stop** is a red octagon in the corner of the bar, on every page and at every width: a plain link to
  the Stops page. Nothing lies over it. The search, the menu of a narrow window and the ground of a dialog begin
  under the bar, and what is open there closes when the stop is pressed.
- **What stands stopped** is one line under the bar: the kill switch, a paused deployment, a stop of Achilles sent
  from here, with since when and by whom where that is on record, and a link to where it is read. It takes its place
  as a page arrives; what is learned later stands beside the backend's health, so nothing moves under a finger. It
  says what it could not read, and never that nothing is stopped. The page of the stops reads nothing for it, and
  shows there what an earlier page read (`GET /api/stopped`, `server/stopped.ts`).
- **An answer that lacks something** a page is drawn from is a failed read, and said as one
  (`client/src/lib/answerShape.ts`). A part that cannot be drawn says so and leaves the others; a page that cannot
  be drawn leaves the bar, with its stop, and the menu.
- **In a window too narrow for the menu** a button in the top bar opens the same one, under the bar.
- **The search** (Ctrl+K or Cmd+K) finds a page by its name, by the name it had before, or by a word for
  what is on it, and offers what can be done from anywhere. It asks the server nothing and finds no client,
  scan or finding. It is loaded when it is first opened; when it cannot be, a plain field finds the pages.
- **The start page** draws the last 24 hours of up to eight deployments as rings, the ones that need somebody
  first; with more, seven are drawn, one ring stands for the rest, and a table below lists them all. Where
  Athena-Backend records when somebody was watching (`GET /api/assurance/last-hours`), the rings show it. Where it
  does not, a ring shows the last change of the release decision and dots, because nobody can say whether it was
  watched. An olive shoot stands beside a ready system for seven days after the backend verified a repair of it.
  Below stands whether anything is stopped. Each source is said by itself, one that could not be read is said
  as that, and the release decision is Athena-Backend's own. The page's reads are let go of when it is left,
  so none of them holds back a stop.

Code: `client/src/lib/menu.ts` (every page and its place), `client/src/components/AppShell.tsx`,
`client/src/components/Palette.tsx`, `client/src/components/look/StopLink.tsx`, `client/src/lib/watch.ts`,
`client/src/lib/startAnswers.ts`, `server/last-hours.ts`. Tests:
`tests/the-menu-has-a-place-for-every-page.test.tsx`,
`tests/the-stop-is-never-under-what-is-open-over-a-page.test.tsx`,
`tests/the-watch-draws-only-what-the-server-answered.test.ts` and
`tests/a-stop-goes-from-the-start-page-while-every-read-hangs.test.tsx`.

### The look

Colours, faces and shapes, dark and light, are in `client/src/styles/athena.css` (the values) and
`client/src/styles/house.css` (the frame and the shared parts); `design_guidelines.md` says how to use them. The
faces are files stored with the console and served by it: IBM Plex Sans and Mono, Marcellus and Cormorant Garamond,
each under the SIL Open Font License 1.1, from the `@fontsource` packages, whose `LICENSE` files hold the terms. The
search uses `cmdk` and the table `@tanstack/react-table`, both under the MIT License. The pictures of the sign-in,
the start page and the empty pages are the company's own artwork.

### Where the pages of the other two products are

Each product has a console of its own. What stood here and belongs to another one has left:

- **Minotaur's own console** has the replicas, the companies, the days, the saved tests and the
  yardsticks. `/replicas` and every address under it say so.
- **Achilles' own console** has the stop exercises and the approvals that a stop canceled.
  `/authority/exercises` and `/authority/reapprovals` say so.

An old address shows the way there where the operator set `ATHENA_MINOTAUR_CONSOLE_URL` or
`ATHENA_ACHILLES_CONSOLE_URL`. Every stop of the two products stays here, as described above, and is
sent as before. The stop of one replica by itself is in Minotaur's console; the stop of all of them
is here too.

**To act on when you update:** this console uses none of these any more:
`ATHENA_REPLICA_READ_KEY`, `ATHENA_REPLICA_BUILD_KEY`, `ATHENA_REPLICA_REFEREE_KEY`,
`ATHENA_REPLICA_KEEPER_KEY`, `ATHENA_ACTION_GATE_URL` and `ATHENA_ACTION_GATE_REVIEW_KEY`. Take them
out, and **withdraw each key at the service that gave it** (Minotaur the four, Achilles the last one,
which can also revoke): this console held them, so taking the variable away is not enough. A server
that starts with one of the keys still set says so by its name. `ATHENA_REPLICA_URL` and
`ATHENA_REPLICA_STOP_KEY` stay, for the stop.

Code: `server/other-consoles.ts`, `client/src/pages/MovedOut.tsx`. Test:
`tests/an-old-address-of-another-product-s-page-says-where-it-is-now.test.tsx`.

Earlier releases seeded two accounts with fixed passwords, published in this
repository. An install that still has either is found when the server starts,
and that account must set a new password at its next sign-in.

Nothing else is written. A default install starts with no clients, tests or
documents, so every figure on every screen comes from something you recorded.
For a demo, `ATHENA_SEED_SAMPLE_DATA=1` also writes sample clients, sites,
tests and documents on the first start (see "Seeded sample rows" below).

## Building

```bash
npm run build        # client (dist/public) + server bundle (dist/server-electron.cjs)
npm start            # run the built server without Electron
npm run dist         # build and package with electron-builder
```

Platform installers: `npm run dist:win`, `npm run dist:mac`, `npm run dist:linux`.
Output goes to `dist-electron/`.

> `better-sqlite3` is a native module, so it has to be built for whichever
> runtime is loading it: Electron's ABI when the app is packaged, Node's when the
> tests run. Both are scripted, and neither has to be remembered: `npm run dist`
> runs `rebuild:electron` first, and `npm test` runs `rebuild:node` first. Run
> `npm run rebuild:node` by hand if a stray packaging run has left the Electron
> build in place.

## Checks

```bash
npm run check        # TypeScript, client and server
npm test             # Vitest: auth, users, CRUD, SQLite storage, password hashing
```

CI runs all of the above plus both builds on every push and pull request. A second CI
job runs on Windows: the install, the type check, the tests for ending the dev server's
process tree and for a Stop reaching the engine, the test files that remove the SQLite
files they used (Windows will not remove a file that is still open, so those tests close
their databases first; one that leaves a database open fails there), and the recovery
screen's tests. The full suite and the packaged build run on Linux only.

The render tests run in jsdom, whose selector engine is nwsapi. Version 2.2.27 answered
a state pseudo-class such as `:modal` by calling `matches` on the element, which in jsdom
is nwsapi again, so every such check recursed until the stack ran out. floating-ui asks
it of every element it positions, so opening a Select held a test worker for 22 s on
Linux and for over 60 s on the Windows runner, long enough for vitest to give up on the
worker ("Timeout calling onTaskUpdate") with every test passed. The lock holds 2.2.28,
which guards against the re-entry; `tests/a-state-pseudo-class-is-matched-without-re-entering-the-matcher.test.tsx`
fails if it returns.

The server never waits for what it writes to its output, and no output can end
it. A terminal held with Ctrl-S, a pipe nobody reads, a log file on a full disk or
a reader that has ended costs lines, never a request or a stop: 256 KiB of each
stream is kept, what does not fit is dropped, and `[output] N lines were not
written here` says how many once there is room (`server/output.ts`). A stream that
is held keeps one thread of the pool, so leave `UV_THREADPOOL_SIZE` well above 2 if
you set it (this server's own is 16). The desktop app runs the server in its own
process, so the same holds of what it was started with.

A full disk keeps nobody from a Stop. When the database takes no more writes, the
server goes on: accounts are read and passwords checked as ever, sessions are in
memory, and every Stop, pause and kill switch is sent. Nothing else is kept: the
log says `[store] Nothing is being saved` and why, every page and the sign-in page
say the same, and `GET /health` answers `{"status":"degraded","store":{...}}`. It
still answers 200, because a server started again for it would lose the sessions
and a kill switch engaged since: whoever watches it must read `status` in the
answer's body, not the HTTP status alone. That kill switch, and a pause still owed,
are stored by themselves as soon as the database takes writes, and the page says
which of the two it is, in memory only or stored and when. Never the reverse: a
release that could not be stored is not stored later, and a lift recorded late ends
no pause sent since. If the server ends first, by an exit or a signal, its log names
what was in its memory only. A server started on a full disk opens the database
for itself alone, which needs no file beside it, and as usual again within about ten
seconds of there being room. Where the accounts cannot be read at all, nobody signs
in, and the answer names what still stops without the console: the `mythos-failsafe`
CLI, and the engine's own key.

Wrong passwords slow a sign-in and never refuse it for long: they are counted for
one account from one address together (`server/sign-in-pace.ts`). After five, each
next try there waits 1 second, doubling to 120. Nobody else behind that address is
held, and nobody who is signed in. The sign-in page sends a slowed sign-in again by
itself; anything else is told when by `Retry-After`. A guesser gets 40 tries at an
account from one address in the first hour and 30 in each after it.

A failed sign-in is on the record (`login_failed` in the activity log,
`server/failed-sign-ins.ts`): the address, when, why, how often, and the account's
name only when there is such an account, since what was typed otherwise may be a
password. One account from one address is at most two lines in ten minutes, at most
100 such pairs have lines of their own, and the last 10,000 of these lines are kept.

An account may hold 50 sessions at once (`server/session-cap.ts`). Signed in once
more, it loses the one it used least recently, never one of another account's and
never the one that has just signed in. The console that is ended goes to its sign-in
page and says why. Its Stops, pauses and kill switch still go for two minutes, since
it looks signed in until its next read; nothing else of it does.

A new caller always comes in. The server holds at most 4,096 connections, and fewer
where the system lets it open fewer files, so that some are always left for the
database, the engine and the control plane. When one more arrives, an earlier one is
closed for it: first one that has asked nothing, then a request from nobody signed in,
then a signed-in caller's read, the oldest of each first. A signed-in caller's request
that may be a stop keeps its connection, from its first lines until its answer. The
first lines of a request are waited for 10 seconds and all of it 30. The log says
how many were closed, once a minute at most (`server/served-connections.ts`). Behind
a reverse proxy the connections are the proxy's, so give the proxy limits of its own.

## Configuration

| Variable                  | Default                        | Purpose |
| ------------------------- | ------------------------------ | ------- |
| `PORT`                    | `5000`                         | API port |
| `HOST`                    | `127.0.0.1`                    | Bind address. Loopback by default; set it deliberately to expose the API. |
| `ATHENA_CONTENT_POLICY`   | enforced                       | The console's page is served with a Content-Security-Policy: its own scripts, styles and answers, and nothing else (`server/built-client.ts`). `report-only` has browsers say on their console what it would refuse, and refuse nothing. No API answer, and so no stop, carries it. |
| `SESSION_SECRET`          | per-install file, or random    | Signs session cookies. Required in production when not running under Electron. |
| `ATHENA_DB_PATH`          | see below                      | SQLite file, or `:memory:` |
| `ATHENA_USER_DATA`        | Electron user-data directory   | Where the database and session secret live |
| `ATHENA_STORAGE`          | `sqlite`                       | Set to `memory` for tests; nothing persists |
| `ATHENA_SEED_SAMPLE_DATA` | unset (off)                    | `1` writes the sample clients, sites, tests and documents on the first start, for a demo. Any other value, or unset, writes none. |
| `ATHENA_SKIP_SAMPLE_DATA` | unset                          | Older opt-out. `true` still means no sample records, and wins over `ATHENA_SEED_SAMPLE_DATA`. |
| `COOKIE_SECURE`           | `false`                        | Set to `true` when serving over HTTPS |
| `ATHENA_ENGINE_URL`       | unset                          | Base URL of the Mythos engine (athena-engine). Pentest Scan, Athena Scan, the CVE Classifier and the detection figures on AI Health need it. Can be set on the Settings screen instead; a stored value wins over the variable. |
| `ATHENA_ENGINE_KEY`       | unset                          | The engine's operator key. Same two places. |
| `ATHENA_ASSISTANT_URL`, `ATHENA_ASSISTANT_KEY`, `ATHENA_ASSISTANT_MODEL` | unset | An OpenAI-compatible endpoint, its key and its model, for AI Chat. With none set, AI Chat records the message and answers nothing. Same two places. |
| `ATHENA_MAX_INFLIGHT_RETESTS` | `4`                        | The most retests this dashboard asks of the engine at once. |
| `ATHENA_FAILSAFE_URL`     | unset                          | Base URL of the failsafe control plane (Athena-Backend). Enables the Failsafe console, the assurance screens and the financial views. Each person reaches it as themselves: see [Each person reaches Athena-Backend as themselves](#each-person-reaches-athena-backend-as-themselves). |
| `ATHENA_FAILSAFE_USER`    | unset                          | The stop credential's username: the service account every stop goes as (beside the service token, or alone without it), and with a service token set the account that reads a resume or a release for the Failsafe console. Nothing else uses it: every other read and every other write goes as the signed-in person. Keep it set beside the service token. |
| `ATHENA_FAILSAFE_PASSWORD`| unset                          | The stop credential's password. Analyst-role to draft pause/stand-down; admin-role to draft terminate. Its token is renewed with the refresh token; the password is used again only when a refresh is refused. Used only by stops and by that read. |
| `ATHENA_FAILSAFE_SERVICE_TOKEN` | unset                    | The control plane's failsafe service token (its `FAILSAFE_SERVICE_TOKEN`). Every stop this server relays presents it and waits on no sign-in; see [Stops and the failsafe service token](#stops-and-the-failsafe-service-token). Read once at start-up; never logged or sent to the browser. |
| `ATHENA_FAILSAFE_ENGINE_ID` | unset                        | Default engine id a fresh failsafe draft targets. |
| `ATHENA_ACHILLES_STOP_URL` | unset | Where the Achilles engine takes its stops, for "stop this customer"; of several engines each address, with commas between. Unset, the Stops page says that Achilles is not set up here. See [Stops of all three products](#stops-of-all-three-products). |
| `ATHENA_ACHILLES_STOP_CUSTOMERS` | unset | The customers that can be stopped from here, by name, with commas between. |
| `ATHENA_ACHILLES_STOP_KEY_<CUSTOMER>` | unset | That customer's key of the engine's role `stop`, and no other key: capitals, and `_` for every character that is no letter or digit (`Harbor Bank` is `..._HARBOR_BANK`). |
| `ATHENA_REPLICA_URL`      | unset                          | Base URL of the replica service (Minotaur), for the stop of all replicas and nothing else. |
| `ATHENA_REPLICA_STOP_KEY` | unset | A key of that service that can stop. **No other key stands in for it**: see below. |
| `ATHENA_MINOTAUR_CONSOLE_URL`, `ATHENA_ACHILLES_CONSOLE_URL` | unset | Where Minotaur's and Achilles' own consoles are: a plain https address each. An old address here links to them; unset, it says that no address is set. See [Where the pages of the other two products are](#where-the-pages-of-the-other-two-products-are). |
| `VITE_MYTHOS_SAMPLE_MODE` | unset (off)                    | Build time. `1` turns on sample mode for prospect demos; see below. Never set it for a customer build. |

Database location, in order: `ATHENA_DB_PATH`, then `ATHENA_USER_DATA/athena.db`,
then `~/.athena-ai/athena.db` under Electron (`%USERPROFILE%\.athena-ai\athena.db` on
Windows), then `./athena.db`.

### Sample mode (prospect demos only)

By default every figure on the Overview comes from the record, Settings states
only the posture a source reports, and anything nothing measures says so ("Not
measured", "Not tracked yet", "Not reported"). A demo build can show a populated
sample estate and tenant instead:

```bash
VITE_MYTHOS_SAMPLE_MODE=1 npm run dev            # or: npm run build:client
```

In PowerShell:

```powershell
$env:VITE_MYTHOS_SAMPLE_MODE = "1"
npm run dev                                      # or: npm run build:client
Remove-Item Env:VITE_MYTHOS_SAMPLE_MODE          # unset it again for a normal build
```

The flag is read at build time: a build made without it cannot show the sample
figures, and the bundler drops them from it entirely. With it on, each affected page carries a banner and
every affected panel carries the label "Sample data — not from your
environment". The sample figures live only in `client/src/sample/`; pages reach
them through `@/sample`, whose accessors refuse when sample mode is off. Of the
authority screens, the reach map and the chains screen (one observed effect and
the chains that cite it) draw their sample in place of a deployment's records.

### Seeded sample rows (demo installs only)

This is not the same thing as sample mode. `ATHENA_SEED_SAMPLE_DATA=1` makes
the first start write three sample clients, four sites, three tests and three
documents into the database. Two of those tests carry severity counts (fifteen
and eight findings) that no scan produced. They are real database rows, so they
are counted like any other; each row is marked as sample data, and Overview,
Deployments, Evidence, Risks, Compliance, Tests and Documents show a notice
saying how many seeded rows are on the screen, with a button (admins only) that
removes them. A default install writes none of them.

## Architecture

```
client/          React 18 + Vite + Tailwind + shadcn/ui
server/          Express API
  app.ts         middleware, sessions, error handling
  routes.ts      REST endpoints (all require a session except /api/auth/*)
  auth.ts        session guards and async handler wrapper
  storage.ts     IStorage contract + in-memory backend
  storage-sqlite.ts   SQLite backend (Drizzle)
  db-sqlite.ts   connection and schema creation
  backend-scans.ts    Athena-Backend's scans and engagements, read as the person
  backend-adoption.ts the backend's scans adopted into tests (the record is the source)
shared/schema.ts Drizzle sqlite-core tables and Zod insert schemas
tests/           Vitest suites
electron-main.cjs  Electron main process
```

Authentication is session-based: the server sets an httpOnly cookie and the
client never holds a token. Passwords are hashed with salted scrypt; hashes
written by older builds are verified once and transparently upgraded.

## Security notes

- The API binds to loopback. Every route except `/api/auth/*` requires a session,
  and user administration additionally requires the `admin` role.
  Adding and changing clients, their sites and testing windows takes the `admin` or the
  `operator` role. Taking a site out and closing a window are stops: every signed-in
  account may.
- The Electron renderer runs with `contextIsolation`, `sandbox`, no
  `nodeIntegration`, and a CSP without `unsafe-eval`.
- Target URLs are text, with a copy button: a URL the scanned target supplied (a
  finding's endpoint or location), or one stored in the app's data (a document's
  file URL), is never a link; a file of the app's own is saved in the app with
  the session. The desktop app opens no window, hands no URL to the system
  browser, and grants no permission but the clipboard write its copy buttons use.
- Text the scanned target wrote is drawn as text, never as markup: no screen
  sets raw HTML, and a planted finding, evidence line, recovery record and scan
  name stay inert on every screen that shows them
  (`tests/a-hostile-finding-renders-inert-on-every-screen.test.tsx`). A character
  that hides or reorders text (a right-to-left override, a zero-width space) is
  drawn marked, in a box naming its code point (`U+202E`), so a name cannot read
  reversed or hide a character. The app's JSX runtime does this wherever an
  element draws text (`client/src/lib/hiddenChars.ts`, named in `vite.config.ts`),
  and keeps the string as served for copy, search and export; in a tooltip, a
  label, an alt text or a placeholder it is written out as `[U+202E]`. Text
  handed to a library component is guarded the same way where it is handed over:
  each wrapper in `client/src/components/ui` registers its Radix package with
  `drawsTargetText` (a select's items and value, a dialog's title, a toast, a
  tooltip, a menu), and every chart passes its axis, tooltip and legend text
  through `client/src/lib/chartText.ts`
  (`tests/text-handed-to-a-library-component-is-drawn-marked.test.tsx`).
- `athena.db` and pasted developer logs are not tracked in git.
- The **Failsafe console** (admin-only, `/failsafe`) can pause, stand down, or
  terminate an engine, but holds no signing key. It drafts a command and shows
  the exact bytes to sign; operators sign them out of band with the
  `mythos-failsafe` CLI (their private key never enters the browser or this
  server), and this server only relays the signatures. Stand-down and terminate
  require two distinct operators, terminate also requires typing the engine id,
  and the engine verifies every signature itself before acting. So neither a
  compromised server nor the engine itself can trigger a failsafe. A terminate
  ends an engine for good and deletes nothing: its data and evidence stay on its
  machine until a separate wipe, done there with two operators' signatures of
  its own (athena-engine `tools/preserve_and_wipe.py`).

## Stops and the failsafe service token

A stop must not depend on a password sign-in. Every stop this server relays to
the control plane goes as its service account, whose token came from signing in
with `ATHENA_FAILSAFE_PASSWORD`: on first use, after every restart, and every
hour when it expired. The backend throttles that sign-in, guesses at the
username lock it, a changed password or a fault in the account table refuses
it, and it can hang. Each of those held back, or dropped, the stop behind it.

Set `ATHENA_FAILSAFE_SERVICE_TOKEN` to the backend's `FAILSAFE_SERVICE_TOKEN`.
The backend side is athena-backend's `safety/service_token.py`, with
`FAILSAFE_SERVICE_USER` naming the account the token acts as. This server then
presents the token in the `X-Failsafe-Service-Token` header on every stop it
relays, and sends the stop at once without waiting for a sign-in:

| Stop this server relays | Backend route (athena-backend `safety/stops.py`) |
|---|---|
| A failsafe pause, stand-down or terminate drafted | `failsafe:commands` POST |
| A signature on a pause, stand-down or terminate | `failsafe:submit-signature` |
| The withdrawal of a resume or a release (it keeps an engine stopped) | `failsafe:cancel-command` |
| The stop lane's reads: the failsafe state (and the console's status read of it), the command list, one command | `failsafe:state`, `failsafe:commands` GET, `failsafe:command-detail` |
| A deployment paused (Recompute with `paused: true`) | `deployment-recompute` |
| A claim revoked or contradicted | `claim-transition` |
| A Stop's mirror into the backend's record of a scan started through it, sent after the engine's answer and never awaited by it (see [Scans start through Athena-Backend](#scans-start-through-athena-backend-the-hybrid)) | `POST /api/pentest/scans/<uuid>/stop/` |
| A deleted client's engagement withdrawn (moved off `running`; never deleted) | `PATCH /api/pentest/engagements/<id>/` with a status |

The control plane shows that token the stops in flight and nothing else. A
resume, a release, or a command that is over is then read as the service
account (`ATHENA_FAILSAFE_USER`), without the token and only once the token had
nothing to show, so a release can be found, read and signed in the console with
the token set. No stop waits for that read. When neither can read a command, the
console says which failed and what to check. Signing a resume or a release still
goes as the signed-in person.

The header goes on nothing else: not on a resume or a release or a signature on
one, the withdrawal of a stop, a lift or a routine recompute, any other claim
move, the audit trail, any other read or write, or a sign-in or refresh. The
backend accepts the token only on a stop and ignores it anywhere else, so a
stolen one can stop things but cannot start anything. Where this server does
not know a command's action (a signature or a withdrawal whose command it could
not read), the request carries the header and the backend decides. If the
backend does not accept the token, the stop falls back to the service account:
a token already in hand rides along, and a 401 gets a fresh one and retries
once. This server does not relay the backend's dispatch kill switch, so it is
not in the table.

The token is never logged and never put in an answer. A control plane error
that quotes the request back has it taken out. It never reaches the browser,
because Vite passes only `VITE_` variables to the client. A value shorter than
the 32 characters the backend requires, or one no HTTP header can carry, is not
sent; start-up says why, without printing it. Unset, nothing changes: stops
sign in with the service account as before.

The service account's own token is renewed with the refresh token its sign-in
issued (`/api/token/refresh/`). The backend rotates the refresh token on every
refresh, so the rotated one is kept for the next. The password is used again
only when a refresh is refused.

A deployment's pause that the backend could not save, because another transaction
held the deployment's row, is answered 503 with `code: "pause_owed"` and
`Retry-After`. One that Athena-Backend gave no answer to is owed in the same way. This server sends it again itself, at once and then at that
interval, until an answer says the deployment is paused, the backend refuses it,
or a person lifts it (`server/owed-pauses.ts`). The press is answered 503 with
`reason: "pause_owed"`, never as paused; every page says "Not paused yet, sending
again" with how often it was sent and since when
(`GET /api/assurance/owed-pauses`). It is kept in the store (`owed_pauses`), so a
server that restarts goes on sending it, as the press it was: one `pause_owed` row
in the activity log, and one for what became of it. No press and no send waits for
the store.

Tests: `tests/a-stop-presents-the-service-token-and-waits-on-no-sign-in.test.ts`
(a pause, a stand-down, a pause's signature and a deployment pause each reach
the stop route within 300 ms while the sign-in answers 429, 500 or 401, or
hangs) and `tests/the-service-token-rides-on-every-stop-and-on-nothing-else.test.ts`
(the whole route list, no leaks, the unset case, the refresh).

## Each person reaches Athena-Backend as themselves

Every read this server relays from Athena-Backend, and every write that is not
a stop, goes there as the person who asked, with their own backend sign-in. The
backend's own tenant scoping applies to them: an owner sees only their own
deployments, and an admin or analyst sees every one. So do its role checks. And
it records them, not a shared account, as the one who acted: a reviewer and an
approver are two people. Until T6 every read went as ONE service account, an
analyst or admin that sees every tenant, and any deployment uuid a signed-in
person named was forwarded. One dashboard user could read another tenant's
reports, events and ROI.

- **Signing in.** When a person signs in here, the same username and password
  are sent to the backend's sign-in (`/api/token/`) in the background. The
  sign-in here is answered at once and never waits on the backend. If the
  backend refuses them (a different password there, no such account), or cannot
  be reached, they sign in to Athena-Backend from the banner on the Assurance
  page (`POST /api/auth/backend-sign-in` with their password there).
- **Where the token lives.** In this server's memory, keyed by the session, next
  to the session itself. The browser holds only the httpOnly session cookie, as
  before. No token is ever put in an answer, a URL, a log line or the browser's
  storage.
- **Renewal.** A token the backend refuses is renewed once with the person's
  refresh token, shared by all of that session's requests at that moment. The
  backend rotates it, and the rotated one is kept. A refused refresh ends the
  backend sign-in. The person signs in to the backend again: there is no
  password to fall back on, and never the service account.
- **Signing out revokes.** When a session ends (signing out, signing in again, an
  admin deactivating or removing the account, a password change ending the
  other sessions), its refresh token is revoked at the backend
  (`POST /api/token/revoke/`, athena-backend `safety/revoke.py`) in the
  background. Signing out never waits on it.
- **Refusals are shown.** A deployment the person's account cannot see is the
  backend's 404, passed on (`not_found` on the assurance screens, `not_served` on
  the financial views). A read their role may not make is its 403
  (`backend_refused`). A person with no backend sign-in the backend takes is
  answered 503 `backend_sign_in_required` and nothing is sent. It is never a 401,
  which would send the browser back to this console's sign-in, away from the
  kill switch.
- **API keys** carry no backend sign-in of their own. A request made with one is
  answered `backend_sign_in_required`, and nothing is sent to the backend for it.
- **SAFETY: stops are unchanged.** Every stop (the table in
  [Stops and the failsafe service token](#stops-and-the-failsafe-service-token))
  goes exactly as before: with the failsafe service token and the service
  account (`ATHENA_FAILSAFE_USER`). It never reads, waits for or renews a
  person's credential. A person whose backend sign-in is stale, refused or still
  in flight sends every stop as before.

What to set when deploying (the owner's notes):

1. **On Athena-Backend, one account per person** who uses this console, with the
   same username as their account here. Give each the role they should have
   there. A viewer sees only the deployments they own (set each deployment's
   owner). An analyst or an admin sees every tenant, so give those roles only to
   your own staff. With the same password as here, they are signed in to the
   backend automatically when they sign in here. Otherwise they sign in to it
   from the Assurance page.
2. **Deploy the Athena-Backend version with the sign-out route**
   (`/api/token/revoke/`). An older backend works, but a signed-out person's
   refresh token then stays valid until it expires (held by nobody: this server
   forgets it). The log says so.
3. **Keep** `ATHENA_FAILSAFE_URL`, `ATHENA_FAILSAFE_SERVICE_TOKEN`, and
   `ATHENA_FAILSAFE_USER` / `ATHENA_FAILSAFE_PASSWORD`. The last pair is now the
   stop credential and nothing else. Do not downgrade that account: a pause or
   stand-down needs an analyst, a terminate an admin.
4. The backend limits sign-ins per address. Every person's sign-in now comes from
   this server's address, so they share that address's budget (60 a minute by
   default).
5. Serve Athena-Backend over HTTPS (`ATHENA_FAILSAFE_URL=https://...`): each
   person's password now goes to it when they sign in, as the service account's
   always has.

What to remove: there was never a separate read credential. The one
service-account pair (`ATHENA_FAILSAFE_USER` / `ATHENA_FAILSAFE_PASSWORD`) served
both the reads and the stops. No read uses it now, so nothing is removed from
this server's environment. Keep the pair, as the stop credential. On the
backend, deactivate any account that existed only so this console could read
every tenant, if it is not the stop account.

Tests: `tests/each-person-reaches-the-backend-as-themselves.test.ts`. A backend
stand-in scopes by who asks. A cross-tenant read through this console is refused
and the right person's is served. No read goes as the service account, and none
falls back to it. Stops land with the person's sign-in stale, refused or hung.
Renewal, revocation, and no token in the browser are covered too.
`tests/the-service-token-rides-on-every-stop-and-on-nothing-else.test.ts` walks
the whole route list: every request that is not a stop goes as the signed-in
person.

## Scans start through Athena-Backend (the hybrid)

Every scan a person starts from the Athena or Penetration Testing page is
launched through Athena-Backend (`POST /api/pentest/scan/`, with the press's
`Idempotency-Key`), never sent to the engine by this dashboard itself: the
backend is the governance gate and the record. It records the owner's consent
with the scan (the box on the start form; a start without it is refused before
anything is sent, in the backend's own words), checks the client's engagement
-- its scope and its testing window -- and runs its preflight; then the engine
names the run, and this dashboard records the backend's scan id beside it. The
live view stays direct: the pages poll the engine's `GET /api/scans/{run_id}`
every 2 s, and the Stop is the engine's abort, sent directly and answered from
its headers exactly as before.

- **The engagement** (decision 2). One per client, created as the person the
  first time a scan starts for the client: `running`, scoped to every host of
  the client's sites, with the client's testing window -- 90 days from then
  when none was set, recorded on the client. Adding a site
  (`POST /api/sites`) names its host there first, as the person: refused, and
  not recorded, while the kill switch is engaged or when the backend cannot be
  asked. A start names any host the scope lacks. The window is never re-dated
  on its own. Renewing the window is a person's act on the Clients
  page ("Renew / extend", behind a confirm step:
  `POST /api/clients/:id/testing-window/renew`), which re-dates the backend
  engagement as the person first, then records the window here; the
  engagement's own name, status and scope are read from the backend when
  asked (`GET /api/clients/:id/backend-engagement`). A deleted client's
  engagement is marked `completed` -- a stop by the backend's judgement, sent
  as every stop is -- and never deleted.
- **Taking authority away** is a stop: deleting a site (`DELETE /api/sites/:id`),
  taking hosts out (`POST /api/clients/:id/backend-engagement/withdraw-hosts`)
  and closing the window (`POST /api/clients/:id/testing-window/close`), all on
  the client's page (`/clients/:id`). Each passes an engaged kill switch, goes
  with the service token on what the page read when the store does not answer
  within 250 ms, and sends every run that loses its authority its own Stop from
  here, retests among them. A site stays on record until the backend has taken it.
- **The record.** When the live poll first sees the run finished, a collect
  watch (`server/collect-watch.ts`: a row in `collect_watches`, resumed after a
  restart, bounded in interval and total, on the pattern of the retest watch)
  asks the backend to collect the run (`POST /api/pentest/scans/<uuid>/collect/`)
  as the person reading the page, until the record stands (200, or 409 and a
  read of it). Ending the watch is one storage step that succeeds only while
  it is still running, so of two dashboards that have the record, one files
  it: the backend's status word, verdict and label, error message, engagement
  and PDF (`findings.backend`), with the run's results and coverage as the
  record holds them. The scan pages show the record in three states -- not yet
  in the record, being collected, collected -- and "No verdict: the run did not
  finish." for a run that was stopped or failed; the PDF is relayed as the
  person (`GET /api/scans/:testId/backend-pdf`) only when the record has one.
  A scan started through the backend is never filed into this dashboard's own
  findings ledger (`findings`, `findingSightings`): the backend's record is its
  record. Rows this dashboard dispatched to the engine itself, before the
  hybrid, keep their ledger and their labels, by source (see
  [The record is the source](#the-record-is-the-source-engagements-adoption-the-ledger-by-source)).
- **The stop mirror** (decision 6). A Stop sent from here -- the scan's own,
  the kill switch's, a delete's -- is mirrored into the backend's record of the
  scan (`POST /api/pentest/scans/<uuid>/stop/`) AFTER the engine's answer went
  out, and is never awaited by anything that answers a stop: it presents the
  failsafe service token and waits on no sign-in, and only when that attempt
  fails is it sent once more as the person. The page says whether the stop was
  mirrored (`abort_mirrored` / `abort_mirror_failed` in the log). A stop the
  engine refused is mirrored too, since the backend's own stop may reach the
  run; one the engine said had already ended is not.
- **One row, three writers.** The mirror's reading (`findings.backendMirror`),
  the collect watch's record (`findings.backend`) and the status read's live
  poll (the run's status, results and coverage) can land on a scan's row
  within moments of each other once its run is stopped. Each is written onto
  the row as it is when the write lands, in one storage step
  (`updateTestWith`: one IMMEDIATE transaction on SQLite), never from a read
  taken before an await, so none writes back another's field as it was before
  it landed; a poll that finds the record already filed writes nothing over
  it. A status read that files the record itself (the watch collected it and
  its own write did not land) answers with the row as it is after that filing,
  record and all. None of these writes is on a stop's path: the Stop is
  answered first.
- **Every other writer, the same way.** The not-known reading of a legacy
  row (`findings.notKnown`), the start's `stop: "backend"` mark, the
  adoption's first direct read that clears it, a person's Record as not
  known, and a person's edit of an engine scan also write onto the row as it
  lands. An edit of an engine scan writes the person's notes, summary and
  test type onto the run's findings as they are then, and never writes back
  the status or counts it was checked against. Server code names the plain
  `updateTest` only where the storage defines it, and no `updateTestWith`
  change builds the row from a row read before the call: it reads a row only
  through the one it is handed, never closing over an earlier `getTest`, a
  row an outer function was handed, or what was made of either (the same
  test, with the TypeScript compiler API;
  `tests/no-server-code-writes-a-test-row-from-a-read-taken-before.test.ts`).
- **No break-glass** (decision 11). No direct launch path remains for a
  person-initiated scan: with the backend unreachable, refusing, or the person
  not signed in to it, a start is refused with the reason, and nothing is sent
  to the engine. The engine's own refusal (a loopback target, say) comes back
  through the backend verbatim. A launch the backend did not answer is said to
  be of unknown outcome, and the row the backend made is adopted from its list.

Two preconditions when deploying:

1. **The stop account** (decision 6). `FAILSAFE_SERVICE_USER` on the backend
   must be an account the backend lets stop a scan and withdraw an engagement
   (an admin), so the mirror and the withdrawal are taken on the service token.
   If they are not, the mirror falls back once to the person's credential; one
   that still fails is logged and shown as not mirrored. The Stop itself is
   unchanged either way.
2. **One tenant for both engine keys** (decision 7). The engine scopes a run to
   the tenant of the key that launched it. The key this dashboard polls and
   stops with (`ATHENA_ENGINE_KEY`) must see the runs the backend's key starts.
   If the first direct read of a new run answers 404, the row is marked
   `stop: "backend"`, and the page names what reaches the run -- the backend's
   own Stop on the scan's record, the kill switch (which sends the stop by id
   and mirrors it into the record) and the failsafes. Wherever it is shown it
   has two Stops: the backend's own (`POST /api/scans/:testId/backend-stop`)
   and the direct one, which asks the engine and the backend in the same
   moment. Neither waits for the other, and the page says what each answered; a
   stop the backend took and still owes is said as owed. One of the two that did
   not arrive is owed by this server, which sends it again until it is answered,
   after a restart too. A scan adopted from the record keeps both once its run
   was read, and one the engine gave no run id has the backend's alone. The
   first direct read that succeeds clears the mark. Such a row is not left "running" for ever either: once the
   engine's 404 to its reads stands -- five reads in a row over at least
   thirty seconds (`notKnown` in `server/routes.ts`; one 404 is an engine that
   restarted, or a registry not yet caught up) -- the collect watch is started
   for that reason (logged `collect_watch_started_run_not_readable`), and
   Athena-Backend, whose key launched the run, is asked for its record: pending
   while the run goes on. The record's end -- completed, stopped (`aborted`
   here) or failed, spelled by `STATUS_HERE` in `server/backend-adoption.ts` --
   ends the row through the one path every record is filed by
   (`fileRecordIntoRow`), with the record's results, counts and collection
   time. A row a direct read already ended keeps the engine's own word; the
   record's end stands beside it in the snapshot. The adoption sync is the
   backstop for a run longer than the watch's hour: a known row still
   unfinished here whose record the backend lists as ended is ended from the
   record's detail the same way, counted in the sync's answer as
   `endedFromRecord` and logged `ended_from_backend_record`. No 404 ever
   writes a status: nothing here invents an end.

Also: a scan may sign in with a test account typed at its start, where the
permission "Sign in to the tested system" is on for it. The account goes to
Athena-Backend with that start and is stored, logged and shown nowhere here. At
a backend from before it could, such a start is refused with
`auth_not_carried_by_backend` and nothing is sent.
The report's recipient e-mail goes to the backend only when the person opted
in on the start form and gave an address. A retest of a scan started through
the backend runs and shows its verdict as every retest does; its verdict is
then recorded in the backend as a retest check (see
[Retest checks](#retest-checks-a-retests-verdict-in-the-backends-record-as-what-it-is)),
never into this dashboard's own ledger, which has no finding of a backend scan
to file it on.

### Retest checks: a retest's verdict in the backend's record, as what it is

A retest asks the engine whether a finding is still there, and the engine
answers `closed`, `still_open` or `inconclusive` -- "an absence on a retest that
looked, not proof of a fix", in its own words. That verdict is a CHECK, and
Athena-Backend records it as exactly that: a `RetestCheck` against the finding
the record holds (athena-backend #189, owner decision 8), PULLED from the
engine by the backend with its own operator key -- never typed in by this
dashboard or anyone else -- so "the backend read it from the engine" is true of
every row.

- **When, and who asks** (`server/retest-check-watch.ts`). Only after this
  dashboard's own retest watch has ended with a verdict and filed what it files
  itself (`server/retests.ts`; `finding_checks` stays the dashboard's own
  filing), and only for a retest of a scan that names a backend scan, a
  bounded watch asks the backend to record the verdict, as the person who
  pressed Retest -- their own backend sign-in, lent in memory at the 202 and on
  every signed-in read of the retest, never the service account. The backend
  finding is found from the record itself: the deployments under the scan's
  backend engagement, their findings, the one whose `scan_uuid` is the scan's
  (or whose `engine_run_id` is the scan run the retested twin was listed
  under) and whose `finding_type` is the verdict's. Then
  `POST /api/assurance/findings/<uuid>/retest-checks/collect/` with
  `{run_id, twin_run_id}` -- the retest run, and the scan run the twin was
  listed under. The backend reads the engine itself and decides identity
  itself; where several findings of the type stand, its 409 with the
  candidates is the word, never a guess here.
- **What comes back, and where it is kept.** The outcome is filed on the retest
  watch's row (`retest_watches.result.backend`), and the retest views say it in
  four states and never a fifth: `recorded` -- the backend answered 201, or 200
  with the row it already held -- "Recorded in the Athena-Backend as a retest
  check (not closure evidence)"; `not_in_record` -- 404 (the engine has no run
  the backend's key can read: a run of another tenant, decision 7; or no scan
  of the record ran under that twin run), 409 or 422 (an identity that does not
  hold), in the backend's own words, asked once and never retried -- "Not in the
  Athena-Backend record: <the backend's reason>"; `asking` -- 202 (the backend
  reads the run as still going), 503 (it could not read the engine), a 403, a
  person with no backend sign-in, or a finding the record does not list yet:
  asked again at a bounded interval for a bounded total, "Athena-Backend is
  being asked to record this retest check", and never read as recorded from
  silence; `unwatched` -- the deadline reached: "stopped asking", where it
  stood and never an outcome. A retest of a scan this dashboard recorded
  directly from the engine has no backend record to be in: nothing is sent, and
  the views say "Not in the Athena-Backend record: the scan it looked again at
  was recorded by this dashboard directly from the engine, …". Logged as
  `retest_check_recorded`, `retest_check_not_in_record` or
  `retest_check_unwatched`, filed by the watch, never as a person's act. A
  dashboard that restarts resumes every asking still open, as nobody until a
  person reads the retest.
- **What it is NOT.** A retest check is not closure evidence and closes
  nothing. It never changes the backend finding's status, `last_seen`, retest
  flag, remediation state or closure standing -- `closure` on the finding is
  what a closure stands on, and no check moves it; the backend's
  `finding-closure-evidence` route stays the engine service's, for Minotaur's
  replay documents. On this side, nothing is filed into `findings` or
  `finding_checks` from the backend's answer, and no verdict is derived here:
  the backend's check is shown as the backend served it. A verdict the engine
  answered the Retest press itself with (no 202, so no watch) is not asked into
  the backend's record by this dashboard yet, and its panel says nothing of the
  backend for it -- not "recorded", not "not in the record".
- **Where it is shown.** The retest panel, under the verdict, reading the run
  again while the backend is asked; and the Risks page's Backend record section,
  whose "Retest checks" column lists the backend finding's own `retest_checks` (the
  serializer's latest ten, newest first: the verdict word, whether the record
  knows it, the run's state -- `aborted` for a run stopped after its check was
  recorded -- and when the engine checked) under the same label, "None
  recorded" for a finding with none. Every word lives in
  `client/src/lib/backendRecordCopy.ts` and lints clean against the persona
  fence.
- **SAFETY.** Nothing here is on a stop's path. The retest's Stop
  (`POST /api/retests/:runId/abort`) authorises from memory, sends the
  engine's abort and writes after, exactly as before; the kill switch stops
  every known run by id without reading. The asking starts after the retest
  watch has ended, off every request path; no stop, no 202 and no kill switch
  awaits a collect, and a collect that fails is recorded on the row and asked
  again -- never anything else.

Tests: `tests/a-retest-check-collect-is-read-by-its-answer-field.test.ts` (the
stand-in's route and the client's reading of each answer),
`tests/a-retest-of-a-hybrid-scan-is-recorded-in-the-backend-as-a-retest-check.test.ts`
(the watch, end to end, and the kill switch while a collect is held) and
`tests/a-retest-check-is-labelled-as-what-it-is-on-every-screen.test.tsx` (the
labels); the hard gates `tests/a-stop-goes-first-and-a-retest-verdict-is-never-lost.test.ts`
and `tests/a-running-retest-keeps-its-stop-on-every-screen.test.tsx` stand unchanged.

Tests: `tests/every-scan-starts-through-the-backend-and-its-stop-stays-direct.test.ts`,
`tests/a-finished-hybrid-scan-is-collected-into-its-backend-record.test.ts`,
`tests/a-hybrid-run-this-key-never-reads-ends-with-its-record.test.ts`,
`tests/a-backend-record-is-collected-once-across-a-restart.test.ts`,
`tests/a-stop-is-mirrored-to-the-backend-record-after-its-answer.test.ts`,
`tests/a-testing-window-is-renewed-only-by-a-person-s-act.test.ts` and
`tests/the-backend-record-panel-shows-three-states-and-never-a-verdict-from-silence.test.tsx`;
the stand-in backend they drive is `tests/helpers/hybrid-backend-stand-in.ts`,
pinned by `tests/the-hybrid-backend-stand-in-answers-the-pinned-shapes.test.ts`.

## A scan whose run the engine does not know

The engine answers a read of a run it has no record of 404 "No such scan run":
it restarted and forgot the run, the run never started, or it runs under
another id. A scan whose every read was answered so read "running" for ever.
Now no such scan is a dead end, and none is given an end it did not have.

- **The reading.** One 404 is an engine that restarted, or a registry not yet
  caught up. Once the 404 to a row's reads stands -- five reads in a row over
  at least thirty seconds (`notKnown` in `server/routes.ts`, in memory, let go
  by any read the engine answers) -- a scan this dashboard dispatched to the
  engine itself is answered `engineKnowsRun: false` with
  `notKnown: {since, reads, said}`, the engine's words verbatim, and the row
  carries the reading (`findings.notKnown`, written at most once a minute and
  never awaited: a write that fails still answers from memory). Its status is
  unchanged, since the engine has not said the run ended, and its Stop is
  offered and sent as before. A scan started through Athena-Backend is never
  given the reading: its record is asked for instead, and the record's end ends
  it (see the hybrid's precondition 2).
- **The act** (`POST /api/scans/:testId/record-not-known`, an admin's). Only a
  person ends such a scan, and only with the engine's 404 in hand. The act
  sends the run its stop FIRST (bounded, as every stop is) and writes nothing
  before the answer. The stop's own line is logged (`abort_run_unknown`, via
  `record_not_known`). Only when the engine answered that stop 404 "No such scan
  run" is the row's status written `not_known` (`NOT_KNOWN_STATUS` in
  `shared/engine-record.ts`, the retest panel's word for the same thing), with
  `completedAt`, who recorded it, when, the stop's outcome and the engine's
  words (`findings.notKnown.recorded`), and `recorded_not_known` logged. The
  engine took the stop, or answered that the run had ended: 409, "the engine
  knows this run; its own end will be read". The engine could not be asked:
  503, and nothing is recorded. The write failed: 500, with the stop's
  outcome. A hybrid row is refused 409: its end is its record's. The act is no
  stop: it is refused while the kill switch is engaged (the switch has already
  sent the run a stop). It is held by its scan, not by a press's key (no key is
  read: three routes read one, see
  [Retries and duplicates](#retries-and-duplicates)): while one press on a scan
  is answered, any other sends nothing (409 `idempotency_in_flight`), and one
  sent after it was recorded is answered from the record (`alreadyRecorded`),
  with no second stop.
- **After it.** `not_known` is an end here: no Stop is offered, a delete sends
  no stop, and Max Concurrent Tests does not count it. The kill switch still
  sends the run a stop by its id (`sweptStopIdOf`: it only adds rows), and says
  what the engine answered. Nothing else writes the word: a person's test
  cannot be given it, a scan's status is refused as an edit as before, and
  `findings.notKnown` cannot be supplied and is kept by an edit.
- **On the pages** (`client/src/lib/notKnownCopy.ts`, `client/src/components/NotKnownPanel.tsx`).
  The Athena and Penetration Testing pages say the reading beside the Stop --
  "Not known to the engine since <t>: it may still be running under another
  id. Stop sends the stop again; the kill switch on the AI Control page sends
  it a stop by id.", the engine's words, and that its status is unchanged --
  and read the scan every 30 s instead of every 2; the Stop stays as it is,
  and is never disabled by any of this. An admin sees "Record as not known to
  the engine", behind a confirm step; anyone else is told who can. A recorded
  scan reads "Not assessed", who recorded it and when, the engine's words and
  "Nothing here is a result." -- never "Clear", and never "The scan finished
  and returned no findings". The Tests page filters by "Not known to the
  engine" (a recorded scan, or one whose reading stands: `notKnownToEngine` in
  `client/src/lib/engineRuns.ts`), shows the label as the badge and a note on
  the row, and offers no Stop for a recorded scan. Scans running now leaves a
  recorded scan out. The Overview's Scans In Progress counts neither, and says
  how many there are as its own figure beside the scans on record, never
  summed. Every new sentence is held to the persona lint by
  `tests/not-known-copy-lints-clean.test.ts`.

The scan abort route still answers a 404 to a Stop 502, "the engine did not
accept the stop; the scan may still be running": that answer is pinned by
`tests/a-stop-is-mirrored-to-the-backend-record-after-its-answer.test.ts`.

Tests: `tests/a-scan-the-engine-does-not-know-is-never-a-dead-end.test.ts` (the
reading; it runs on its own, `tests/wall-clock.json`) and
`tests/record-not-known-sends-the-stop-first-and-records-a-persons-act.test.ts`
(the act, the kill switch, the delete and the count),
`tests/a-scan-not-known-to-the-engine-is-shown-and-counted-under-its-own-label.test.tsx`
(the pages) and `tests/not-known-copy-lints-clean.test.ts` (the copy).

## The record is the source (Engagements, adoption, the ledger by source)

Athena-Backend is the record of every scan started through it -- from this
dashboard or from anywhere else -- and of the findings and deployments its
ingest made of them (owner decisions 1 and 4). This dashboard reads that record
as the signed-in person and shows it as it stands; it never derives a figure
from silence, never files a backend finding into its own ledger, and never adds
the backend's population to its own.

- **The record, read as the person** (`server/backend-scans.ts`,
  `server/assurance.ts`). `GET /api/record/engagements` reads the engagements
  the person can see, every page of the backend's scans list (DRF `next`
  followed, up to a bound) and the deployments with the engagement each was
  ingested under; `GET /api/record/clients/:id/findings` reads a client's
  findings in the record -- those of every deployment under the client's
  engagement, each with the scan it came from (`scan_uuid`, `engine_run_id`)
  and the row here for that scan. Every read is bounded by the read deadline
  and on no stop's path. A part that could not be read is answered as unread,
  with the reason: an empty list is a measurement, an unreadable one is not.
- **Adoption** (`server/backend-adoption.ts`, `POST /api/record/adopt`). Every
  scan the backend lists for the person that this dashboard has no row for --
  started from another dashboard, from the backend's own console, or by a
  launch whose answer was lost -- gets one row, from the record alone: the run
  id the record names (never one a person supplies), the target, the backend
  scan and engagement ids, `source: "backend"` and when it was adopted. A
  pending record reads running until the engine's live word; a finished one
  (completed, stopped, failed) is adopted with the detail's results and
  coverage, its counts and the record's snapshot, so the scan page answers it
  from the record and asks the engine nothing. One row per backend scan (a
  unique index on `findings.backendScanId`; a database that already holds
  duplicates opens and reports them). No client or site is ever made up: the
  client is the one whose `backendEngagementId` names the engagement, and a
  scan under an engagement no client here names has `tests.client_id` null and
  reads "Not linked to a dashboard client". An adopted running scan has both
  Stops from the start, the direct one and the backend's own, and waits for no
  read. It is marked `stop: "backend"` until the first direct read of its run
  by this dashboard's key succeeds, sent after the sync's answer and never
  awaited by it: until then the page says that a direct Stop may not reach it,
  and the kill switch stops it as it stops every other. The sync is
  asked once per sign-in from the app's shell and again when the Engagements
  page loads, is throttled per session on the server, adopts at most 25 rows
  per sync (the rest wait for the next), ends from the record's detail each
  known row still unfinished here whose record the list shows ended (at most
  25 a sync, counted as `endedFromRecord`; see the hybrid's precondition 2),
  and is never on a stop's path: a Stop
  and the kill switch are each answered while a sync is held at the backend's
  list. Nothing is filed into this dashboard's own findings ledger by it.
- **The Engagements page** (`/engagements`, beside Assurance). Each engagement
  the person can see, with the dashboard client it is linked to or the plain
  word that it is linked to none (its own heading), the backend's client name,
  scope hosts, status word and testing window ("Window ended" once it has
  passed), its scans counted by the backend's status words and verdict labels
  from the list's rows -- "no scans recorded" only of a list read whole, the
  reason and no count where the list could not be read -- and the deployments
  ingested under it with their decision, findings count and coverage manifest
  state. Each scan's outcome is the backend's: the verdict label of a completed
  one, "Stopped on the engine: …" and "Failed on the engine: …" from the
  record's error message, "The launch's answer is still awaited" for a pending
  scan the engine has not named a run for. An adopted row opens the scan page
  (`/athena?test=<id>`), its report through the row's relay; a deployment opens
  the Assurance page narrowed to it (`/assurance?deployment=<uuid>`). A person
  with no backend sign-in is told to sign in and shown no list.
- **The ledger by source** (decision 1). `findings` and `finding_sightings`
  carry `source`, `"dashboard-direct"` for every row this dashboard filed
  directly from the engine -- the rows written before the column existed read
  so too. Those rows stay: read-only, labelled by their source on every surface
  ("recorded by this dashboard directly from the engine"), and never counted
  as the backend's record. The Risks page shows the client's findings in the
  Athena-Backend record in their own section (severity, title, status label,
  deployment, engine run, the scan each came from) above its own register,
  which stays under its own label; the Overview's record tiles count the
  backend's findings from its deployments, this dashboard's own ledger's open
  findings and the engine's live runs on three tiles from three sources, never
  one sum; the Tests page filters its rows by source and says of an adopted
  row where it came from.

- **The findings on screen, in a file.** "Export these findings (CSV)", on the Risks
  page (`/findings`) above its own register, saves the rows on screen with the filter in
  force, named in the file's name. It is made in the page from the rows
  in hand and asks the server for nothing. A finding's text was written by the target, so
  every cell goes through one rule (`shared/inert-csv.ts`): text that a spreadsheet could
  read as a formula has `'[text] ` put before it, wherever a cell could start under a
  comma, a semicolon, a tab or a bar; a last column counts the marks in each row. To read
  a value back, remove each mark, and where it stands twice keep one. A value past 32,000
  characters is cut and says so. The rule is held against a model of a spreadsheet that
  splits by its own separator, not against every program. Only `client/src/lib/csvFile.ts`
  may write a CSV.

Tests: `tests/the-record-is-read-as-the-person-and-never-as-empty.test.ts`,
`tests/backend-launched-scans-are-adopted-into-the-record-index.test.ts`,
`tests/the-engagements-page-shows-the-record-and-counts-no-silence.test.tsx`,
`tests/the-ledger-is-labelled-by-source-and-never-summed.test.tsx`; the
run-id gate `tests/a-test-is-given-an-engine-run-only-by-the-scan-that-started-it.test.ts`
says adoption writes only a run id the backend record names, and the
kill-switch gate stops an adopted scan as it stops every other.

## Relay reads never hold a stop

A browser keeps few connections to this server (Chromium, so Electron: six over
HTTP/1.1), and a stop needs one. So every read this server relays from a backend,
other than a stop's, holds the browser's connection for at most **one total
deadline: 20 s, headers and body together** (`server/read-deadline.ts`).

- **What is bounded:** every assurance read (`/api/assurance/*`, GET), the
  economics reads, and the engine's and the assistant's display reads
  (`ENGINE_RELAY_READS`, `ASSISTANT_RELAY_READS` in `server/routes.ts`).
- **At the deadline:** the browser is answered `504 {"code":"backend_timeout"}`,
  or cut where the answer had begun. A control-plane read is cancelled with it,
  headers and body.
- **In the browser:** every query passes React Query's AbortSignal
  (`client/src/lib/queryClient.ts`). A read is cancelled when its screen is left
  or shows something else.
- **What is never bounded:** a stop, pause, stand-down, terminate or revoke.
  - The deadline is laid on GETs only, and no stop is a GET.
  - The control-plane client never gives a stop, or any write, a read's
    cancellation signal (`readSignalFor`).
  - The failsafe console's reads, which the control plane judges stops, are not
    under it. `server/failsafe.ts` bounds each of them itself.
  - Stops in the browser are mutations (`apiRequest`), which take no signal.

## Ways to a bank

On the Economics screen, beside "Where does money move?" (`/economics?view=ways`): how software of one deployment can
send money, and whether anybody outside that software approves. On top are the ways nobody outside is known to approve,
one ranking for each currency, with those of unknown amount beside them. It holds what people entered and is no proof
that there is no other way. Administrators enter, correct and end a way, each with a reason and a history.

The keys of an incident stand with that incident and on `/authority/taken`. A key counts as ended once its
issuer has refused it over half an hour: some issuers go on accepting an ended key for a while. One refused for less reads
as turned off already, with the time from which to ask again. What our side did stands beside it. No key is tried or turned off here, and no stop waits for either page.
Code: `server/money-ways.ts`, `server/incident-questions.ts`, `client/src/components/economics/exposure/Ways.tsx`,
`client/src/components/asked/IncidentKeys.tsx`.

## Economic Exposure (financial views)

The **Economics** screen (`/economics`, "What an incident costs" in the menu) shows one scenario version's
financial exposure exactly as Athena-Backend's economics routes serve it: the
scenario card, the distribution (P10, P50, P90, mean, expected annual loss and
severe-but-plausible, for gross and retained cash), the cost waterfall (the
market-value reaction on its own line, never in cash), the sensitivity tornado,
current against residual (the remediation option's ROI, with the deployment's
standing decision and the gross line beside a retained headline; and, from a backend
that serves them (Athena-Backend #237), each figure's kind, "estimate" on an estimated
expense, the pairs set side by side with the reason they do not add, and what each
figure nets; a tail's difference of two percentiles reads "difference of modelled
percentiles, not a saving", whether served as `difference_of_percentiles` or, by an
older backend, as `reduction`), the currency
bridge (the report's valuation date and its conversions), the Validity Card, and
the receipt: its reference, the result's own report to download, and the
receipt's signed bytes.

The version is picked, not typed: a deployment from the deployments list, then
one of its scenario versions from the backend's scenario list, a page at a time
(25 a page, as served). Each version shows its templates, its latest exposure
run's status, and that run's grade, banner and exclusion from every total, with
why. Paging moves only to the `previous` and `next` pages the list names.
Picking a version reads its latest exposure run.

It reads five things through this server (`server/economics.ts`), all named by
uuid or page number. No other parameter is forwarded.

| Route | Reads |
| --- | --- |
| `GET /api/economics/report?deployment=&scenario=[&simulation=][&download=1]` | the report of one result (`mythos.economics.report/v2`) |
| `GET /api/economics/events?deployment=&scenario=` | the scenario's events and their templates |
| `GET /api/economics/roi?deployment=&scenario=` | the remediation option's economics |
| `GET /api/economics/scenarios?deployment=[&page=][&page_size=]` | the deployment's scenario versions, a page at a time (a page size of at most 100) |
| `GET /api/economics/receipt?deployment=&receipt=&digest=` | a Financial Exposure Receipt's signed DSSE envelope, as stored, as a download |

A receipt is the report's `receipt_id`, sent to the backend dashed; `digest` is the
report's `receipt.document_digest`, the digest the page shows. The receipt's bytes
are passed on only when both of these hold, and otherwise refused (502) with none
of them sent:

- their SHA-256 is the `X-Content-SHA256` the backend sent with them;
- the envelope's payload is the document whose digest the page shows.

The page checks both again on the bytes it receives, before it saves them. A missing
header is refused too. When both agree, the bytes go out exactly as they came, with
`Content-Disposition: attachment`, `nosniff`, `no-store` and the header.

How a read is passed on:

- Only a backend 200 with a JSON media type is passed on, as its bytes, unmodified;
  anything else is refused (502) and none of it is sent.
- Every answer is `Content-Type: application/json`, `X-Content-Type-Options:
  nosniff` and `Cache-Control: no-store`. The report's download is
  `Content-Disposition: attachment; filename="economics-report.json"`, pinned to
  the result on screen. A receipt is `financial-exposure-receipt-<id>.json`.
- A backend 4xx is quoted; a 5xx, an unreachable backend or a timeout is a fixed
  sentence and code (the cause is logged on the server).
- **SAFETY:** one total deadline, 20 s for headers and body together, bounds every
  read (see [Relay reads never hold a stop](#relay-reads-never-hold-a-stop)): past
  it the browser's connection is answered (504) or cut, and the backend read
  cancelled, headers or body. Every economics route is mounted behind
  `boundedRelayRead`. The screen cancels its reads, the picker's and the receipt
  download included, when it is left or shows another scenario. So stalled
  economics reads never fill the browser's few connections to this server ahead
  of a stop. The reads go to the backend as the signed-in person, as the
  assurance reads do: a deployment their account cannot see is the backend's 404
  (`not_served`) or 403, shown, never its documents (see
  [Each person reaches Athena-Backend as themselves](#each-person-reaches-athena-backend-as-themselves)).

The rules the views keep, each pinned by a test (`tests/economics-*.test.ts*`):

- The browser does no arithmetic on money: every amount is the backend's decimal
  string, shown as served, at the currency's minor unit as the backend states it
  (JPY 0 places, KWD 3), and never parsed to a float.
- Scenarios are never totalled; a portfolio total is the backend's to make. The
  scenario list carries no figure; the picker adds nothing up.
- A result graded Unknown (or not graded, or refused) carries the report's banner,
  "Unknown: not for capital decisions", above every figure.
- A refused result shows its refusal code and kept inputs, by name, and no figure;
  beside it the ROI view shows the refusal and nothing else.
- `excluded_from_totals` and every downgrade reason are shown; stale or downgraded
  data is marked.
- A residual (counterfactual) run is shown only against the current run, never as
  exposure. The guard fails closed: a result's figures are shown only when its
  report says it is the scenario's own run (`residual_of: null`) and the ROI read
  has settled, served or answered "not served" by the backend itself.

"Not served" is read from the document, never written in: it is shown only where
the served document lacks the field. A field the backend serves as not reported
shows the backend's reason. The valuation date is the currency bridge's, with
where the backend read it from. While a run converts nothing (`conversions: []`),
the bridge shows the backend's statement why. A v1 report, which has no currency
bridge, says both are not served. The fixtures the tests read are the backend's own
answers at Athena-Backend master e7ee3eb (and, for the ROI view, at #237's head
2be293c), headers included. They are synthetic,
and are regenerated by `tests/fixtures/economics/generate.py`.

## The authority screens (approvals, chains, contracts, release, recovery)

**The screens of the record** (`/authority/<screen>`, each where its work stands in the menu) began as five read-only screens over the
assurance records Athena-Backend keeps for one deployment, chosen from the
deployments it lists for you (`?deployment=<uuid>`):

| Screen | Route here | Read from Athena-Backend (as you) |
|---|---|---|
| Approved workflows: what is approved, the tools each approval binds, the contract each was approved under against the one in force, and the chains reported against the set; each approval's version history, and every version together | `/authority/workflows` | `GET /api/assurance/deployments/<uuid>/approved-workflows/`, and `approval-history/` (`?workflow=`) |
| Authority chains: each recorded chain, every hop with its verdict and why, unproven and broken hops named, the reconciliation receipts read back into its produces hop and what holds its proof back, the effects the approvals cover, the approval versions in force; and each observed effect's record: the tool binding its permit was decided for, its execution word and what is keyed | `/authority/chains` | `GET /api/assurance/deployments/<uuid>/authority-chains/` and `chain-outcomes/` |
| Tool contracts: each tool's contract as its registration declares it (schemas, declared effect class, annotations, permissions, server) and each approval's binding to it; each registration's contract history and every binding to it, live or released | `/authority/contracts` | `GET /api/assurance/assets/?deployment=<uuid>`, the approved-workflows read, and `tool-contracts/` and `tool-contract-bindings/` (`?kind=&identifier=`) |
| Release gate: the deployment's decision, its revision and policy, and every input the backend combines into it (findings, claims, coverage, accepted risk, workflow chains) with what holds it; how the decision changed, revision by revision | `/authority/release` | `GET /api/assurance/deployments/<uuid>/decision-support/`, and `decision-history/` |
| Recovery records (SPINE SP-1): each incident -- a finding with a recovery record -- with its current step and every step, oldest first: the S1 state, every condition with its witness, every gap in words, every restriction, the coverage, the release word, the residual uncertainty with each source, and the owner's acceptance as recorded; one incident alone with `&finding=<uuid>`. And the incident's scope (SPINE SP-3) where the backend reports it: the revision it is at, the revision each step was taken under, what about the scope keeps a step back, every removed item with who removed it and why, and, opened on demand, every revision newest first. For an administrator, the declaration of an incident's next scope revision | `/authority/recovery` | `GET /api/assurance/deployments/<uuid>/recovery-records/` (`?offset=`, 50 incidents a page), `GET /api/assurance/findings/<uuid>/recovery-record/`, and, on demand, `GET /api/assurance/findings/<uuid>/scope-revisions/`; to declare: `GET /api/assurance/findings/<uuid>/`, `GET /api/assurance/assets/?deployment=<uuid>`, `GET /api/assurance/deployments/<uuid>/approved-workflows/` and `POST /api/assurance/findings/<uuid>/scope-revisions/` |

Every read goes through this server as the signed-in person, like the Assurance
page's. The backend's approved-workflows, authority-chains and chain-outcomes routes
also take a write (a PUT of the approved set, a POST of chains, a POST of outcomes);
none is relayed. Nothing on these screens is on a stop path.

**An observed effect's record (version 5).** Athena-Backend #234 takes in version 5 of
the observed-effect record and serves what a reader is shown of each one as
`effect_reading` on its row of `chain-outcomes/`, every word Mythos-Core's. The chains
screen draws it under "Observed effects" (`client/src/components/authority/ObservedEffects.tsx`,
`shared/observed-effect.ts`):

- **The binding:** the tool the permit was decided for, its effect, its targets and the
  binding's bound, and each approval it rests on with that approval's population, its
  limit per window and what was counted under it (`counted`: this dispatch's count, the
  window's and the lifetime count after it, whether it rested on an earlier count). Where
  the binding's bound is larger than an approval's, the backend's finding
  (`binding_bound_over_approval`) is shown in its own words, on the record and beside the
  approval.
- **The approvals behind it** (`approval_recipients`, version 4 on): each tied to a
  recipient, with the destination and the tenant the approval names, or not tied, an
  older approval that names neither. A permit that rested on no approval, a version of
  the record with no place for them, a record with no evidence in force and a backend
  that serves none are each said as that. A word this console does not know is shown as
  served and never read as tied
  (`tests/each-approval-behind-an-effect-says-who-it-was-tied-to.test.tsx`).
- **The execution word,** as the core says it: the state (`accepted`), its basis and the
  core's words ("accepted, as signed"). A word the core does not have is drawn as served
  and read as none of its words.
- **What is keyed:** the action, the answer, the targets and the registry generation of a
  version 5 record are keyed references only the holder of the engine's key can compute.
  Each is labelled "keyed", with the backend's words ("keyed: not checkable here") and the
  id of the key. **Its value is never shown, and this server does not relay it:** nothing
  here can check one, so drawing its 64 hex would present it as a hash a person could
  compare. A reference in a form this console does not read is not shown either.
- **An older record** (versions 1 to 4) has no binding, no execution field and no keyed
  reference. Each part says "not recorded" beside the core's words as served ("no tool
  binding recorded"; "accepted, from the recorded 2xx; this version has no execution
  field"; "plain digests: withheld from this reader"), never an empty value.
- **A reconciliation receipt that cannot be compared** with another record of its
  dispatch (two key ids) binds nothing, and the produces hop reads unproven
  (`reconciliation_cannot_compare`) even beside an observed effect that would prove it.
  The chain says the receipt holds back the effect's proof, with the backend's sentence,
  and lists every receipt with whether it verifies, whether it binds and why not.
- **A backend from before #234** serves no `effect_reading`: each record says its reading
  is not reported by this backend, which is not "nothing to show". A row or a part that
  cannot be read is counted or said, never dropped.

**Every observed effect can be read, a page at a time.** Athena-Backend #241 pages
`chain-outcomes/` with a cursor (`next`, read back with `?before=`) and filters it
(`?recorded_as=observed_effect`: the rows recorded as observed effects). This server asks
for exactly that: the filter on every page, `before` for a page after the first, and no
other parameter (the backend refuses any other with a 400, and so does this server on its
own route, `GET /api/assurance/deployments/<uuid>/chain-outcomes[?before=<next>]`).

- **One page per press.** The first page is read with the screen. "Show more" reads the
  page after the last one in hand; nothing reads the rest by itself.
- **It says how many:** "Showing N of M observed effects" from the backend's
  `matching_count`, and how many outcomes are recorded in all from `recorded_count`. A
  count the backend did not give is not said. "That is all" is said only on the page
  whose `next` is null.
- **A row recorded as an observed effect whose reading is null** (its signature no longer
  checks; the backend reads it as another kind of evidence) is drawn as that, with the
  backend's word for the kind, never dropped and never as an effect in force.
- **A cursor the backend refuses** (`400 bad_cursor`): the section says the list changed
  and offers the first page again. Any other 400 is shown with its `code` and its words.
  Neither is asked again by itself.
- **A page that could not be read** keeps the rows already shown, says the next page
  could not be read, and is read once more per press. It is never read as the last page.
- **A backend from before #241** serves no `next` and no `matching_count`, and ignores
  the filter: the section shows the observed effects among what it gave, as before, and
  says this backend does not page, so more may exist than are shown. It is never sent
  `before`.

**The chains that cite an effect.** A chain names the effect it cites, and the chain list
stops at the newest hundred, so each effect's card offers "Show the chains that cite this
effect" (`client/src/components/authority/CitingChains.tsx`). A press asks Athena-Backend
once, by the effect's own id
(`GET /api/assurance/deployments/<uuid>/chain-outcomes/<outcome_id>/citing-chains`, through
`server/citing-chains.ts`), and lists the newest hundred with the whole counts, each with
its verdict, whether it is in force and a link to it on the reach map.

- **Two or more in force** cite one observation, which proves one chain: the card says none
  of them is proven by it.
- **None is said only when the backend counts none.** A failed read says whether any chain
  cites the effect is not known. A backend that does not route the read answers its own page
  and is said not to serve it, apart from its JSON 404 for a deployment you cannot read.
- **One at a time.** Opening another effect's chains closes the first and cancels its read,
  so the section never holds more than one connection. Nothing polls.

Each read is one GET: the first with the chains screen, beside the chains' own read and
never before it, a later one on a press of the section's own button. Each is cancelled
when the screen is left and cut at the read deadline like every other read. The section's
buttons share no state with any stop control. No Stop and no failsafe control waits on it
(`tests/an-observed-effect-read-never-holds-the-stop-control-or-the-failsafe-panel.test.tsx`,
`tests/every-observed-effect-can-be-read-a-page-at-a-time.test.tsx`).

The histories (`approval-history/`, `tool-contracts/`, `tool-contract-bindings/`,
`decision-history/`, under `/api/assurance/deployments/<uuid>/`) are GETs only, here
and there. Each answers one page, newest first, with the whole count beside it; a
screen reads the first page and "Load more" reads the next from `offset + returned`
while the backend says there is more. This server checks `?offset=` before relaying
it (plain digits up to 2^31 - 1, or a 400 here), takes each filter once, and passes
them on encoded. An approval's or a tool's history is read only when it is opened;
the decision's is read with the release gate. Nothing read for one deployment is
drawn under another, the pages read included.

What is absent is said, never filled in. An approved set nobody recorded reads as
not recorded, not as zero. A field a tool's registration does not declare reads
"not declared". An input that places no cap on the decision says only that: a
coverage cap of none can mean no declared architecture to measure a gap against.
`audit_incomplete`, and a deployment with no decision, are never drawn as a
positive result, and no input to the decision is. A verdict or state this console
does not know is shown as served and read as none of its own.

A row of a served list that this server cannot read (not a record: a null, a
number, a string) is counted, never dropped: the screen says "N rows could not be
read" beside the list, shows nothing of what the row held, and never reads a list
whose rows could not be read as an empty one ("binds no tools", "no chain is
recorded"). This holds for every list on these screens: the approved set and each
approval's tools, the chains with their hops and readings, the effects, each list
that holds the release decision (the contradicted, stale, unknown and supporting
claims among them, on the assurance page's decision-support panel too), and each
history page. One such row never fails the whole read. A list served as
something that is not a list at all (a string, a number, a record) reads "The
list could not be read", never "none"; a list not served at all (absent, or
null) reads as it always did.

The same holds on every assurance panel that draws a list the backend serves:
capabilities, the route map, the AI-BOM, the data boundary, compliance, business
impact, vendors, the assurance packs, effective access, the ripple effect, each
posture domain, personal data, the data lifecycle, training reuse, logging, BOM
drift and the declared architecture, the coverage manifest, the revalidation plan,
operational risk, connectors, a finding's remediation history and its incident
pack. Each read counts a row it cannot read under the list's name (a list inside
a row as `outer.inner`), and the panel says "N rows could not be read: <list>"
under its heading. In server code, no list the backend served is iterated except
through `rowsOf` (`shared/unreadable-rows.ts`); a test reads the server with the
TypeScript compiler and keeps a short, reasoned list of the exceptions
(`tests/no-backend-list-is-iterated-in-server-code-except-through-rowsof.test.ts`).
The bare lists (deployments, findings, unknowns, assets, providers, claims and
retest requirements) are answered as arrays, which have nowhere to carry a count
yet; they are on that list until they do.

The failsafe's own reads (`server/failsafe.ts`) are read the same way, and no
stop waits on any of them. The state's lists (awaiting signatures, ready,
recent) count a row they cannot read on the state, and the console never reads
such a list as none: "Awaiting signatures" reads `0+` (or `?` for a list that is
not a list), never a bare 0, with "N rows could not be read" under it, and "No
commands awaiting signatures or waiting on the engine" is held back -- a stop
awaiting its second signature may be the row that could not be read. The command
list and the audit trail keep their array bodies, so a console page loaded
before the server was updated still reads them, and carry the count in an
`X-Athena-Unreadable-Rows` header (`{"commands": 2}`, `{"events": 1}`); the
console's activity list says it and never reads "No failsafe activity recorded
yet" over it. Every good row is shown and its command's action learnt, so the
kill switch's read of the command list still learns a resume listed beside a
bad row, and refuses its signature from memory while the switch is engaged. A
command whose row could not be read is not known here: its signature is relayed
as a possible stop, never refused as absent
(`tests/a-bad-row-in-a-failsafe-read-never-throws-hides-a-command-or-holds-a-stop.test.ts`,
`tests/a-bad-failsafe-row-is-said-on-the-console-never-read-as-none.test.tsx`).

No missing or odd field makes the failsafe less strict, and none delays a stop:

- A command whose `required_signatures` is missing, or not a whole number of at
  least one, has a `requiredSignatures` of null: unknown, never 1. The console
  reads "1/? signed" and "how many operator signatures it needs is not known",
  never "1/1". Nothing here acts on the count: a command is ready when the
  control plane says so, and a stop is signable while it awaits signatures.
- A command row with no uuid (or an empty or non-string one) cannot be opened,
  so it is counted with its list's unreadable rows, never drawn as a command.
  Each unreadable row of the in-flight lists that may be a stop -- its action is
  a stop's or cannot be read, or the row is not a command at all -- is counted
  on the state's `possibleStops`, and the console says it may be a stop to find
  on the control plane. The kill switch's read of the command list logs the
  count.
- A stored kill-switch flag that is not exactly `false` ("true", 1, null, a
  record, "false", 0, or missing from the row) reads as engaged everywhere:
  ordinary writes are held, a resume or a release is refused, and the AI Control
  page is told it is engaged. On SQLite the flag is read as stored: only an
  integer 0 is off (`shared/kill-switch-flag.ts`). Stops pass the switch before
  it is read.
- "Commands in flight" says the unreadable rows of the lists it draws (awaiting
  signatures, ready). The state's `recent` list is the control plane's history,
  served empty under the service token this console reads with, and the page
  never draws it, so its count stays on the state's answer and is not said
  there.

(`tests/no-missing-or-odd-field-makes-the-failsafe-less-strict.test.ts`,
`tests/a-missing-or-odd-failsafe-field-is-said-on-the-console-never-read-as-fewer.test.tsx`,
`tests/a-stored-kill-switch-flag-that-is-not-false-reads-engaged-on-both-storage-backends.test.ts`).

No failsafe command is lost past the first page, and every stop drafted can be
opened, or is said with why not:

- The control plane's two stop-lane reads, the state and the command list, are
  bounded by row and byte limits (Athena-Backend `failsafe/views.py` `_Page`).
  They say when they left a command out: the state's `more` field, and both
  reads' `X-Failsafe-More` header. A control plane that gives the next page
  is followed to its end (see below). One that gives none (an older one) is
  not, and the cut is said instead. The state carries
  `more: true` when either says true. It carries `more: null` when neither
  says, or when either is odd. It carries no `more` only when the control plane
  said, in so many words, that it left nothing out.
- The console never shows such a list as whole. "Awaiting signatures" and
  "Ready for engine" read `n+`. "No commands awaiting signatures or waiting on
  the engine" is held back. The page says a stop awaiting a signature may be
  among those left out, and where to find it.
- The command list's route keeps its array body and says `X-Failsafe-More:
  true`, `false` or `unknown`. The kill switch's read of it learns every
  command listed, and logs that more commands exist (or may exist) than were
  read. A command past the page is not known here, so its signature is relayed
  as a possible stop within the bound. Nothing waits on a page: the stops go
  first.
- A stop drafted with no uuid (none, an empty one, or a number) is answered
  with `unopenable`, the reason it cannot be opened by its id. The activity log
  records it with its nonce. The console shows it with that reason, the draft
  to sign, and how to act on it. When the commands in flight list it, it is
  found by its nonce, action and engine, and opened from there by its id.
  Before, it opened an empty dialog.

(`tests/no-failsafe-command-is-lost-past-the-first-page.test.ts`,
`tests/a-cut-failsafe-list-and-a-stop-drafted-with-no-id-are-said-on-the-console.test.tsx`).

Every page of a failsafe read is followed, off the stop path:

- When the control plane cuts a read, it gives the next page: a cursor in
  `X-Failsafe-Next` (and the state's `next`). The dashboard sends it back as
  `?cursor=`, with the same engine and status, until a page says no more
  (Athena-Backend #218). Rows are deduped by uuid: past 500 awaiting stops, a
  later page relists every awaiting stop.
- Every command on every page is learnt as one on page 1 is. So a signature
  for a stand-down on page 3 goes as a stop from memory, and a resume on page 3
  is refused from memory while the kill switch is engaged.
- A walk is bounded by `FAILSAFE_PAGES` in `server/failsafe.ts`. These are
  constants, not settings:
  - 10 pages. At about 1,000 rows a page, that is the 10,000 commands this
    server remembers, so a walk never makes it forget a stop it learnt.
  - 4 s for the pages after the first. The console re-reads every 5 s.
- A list is shown as whole only when its last page said no more. A walk cut
  short keeps what it read and says more exist (`more: true`). It is cut by
  either bound, a page that fails (a bad cursor's 400 included), or a cursor
  that cannot be followed. The state's `pages` says how far it read and why it
  stopped, and the console shows that beside the cut. A control plane that
  gives no next page reads exactly as before.
- A command too large for any page (`X-Failsafe-Too-Large`) is shown as "a
  command too large to read", with its id. It is counted in
  `unreadable.tooLarge`. It is also counted in `possibleStops.tooLarge`, unless
  it is known here to be a resume or a release. Its signature is relayed as a
  possible stop. The list route passes its id on in `X-Failsafe-Too-Large`.
- Stops always go. Paging runs only in the console's reads and in the kill
  switch's background read, which runs after its stops and is never awaited.
  With every page 800 ms slow, the kill switch's stop, a pause's draft and a
  stand-down's signature each arrive within the 300 ms bound.

(`tests/a-failsafe-read-follows-every-page-and-no-stop-waits-on-one.test.ts`,
`tests/a-failsafe-command-too-large-to-read-and-a-walk-cut-short-are-said-on-the-console.test.tsx`).

An engine that holds itself takes no work while its state can read `running`: at
start-up, until the stops in force are back, and for a terminate it can no longer
apply. The control plane says so beside the state (`engine_hold`), and the console
shows "Held" first, with the engine's own reasons. Where the engine does not say
whether it is holding, the console says that, and draws no state as a good one.
Nothing is decided from it
(`tests/an-engine-that-holds-itself-is-shown-held-and-never-as-running-freely.test.tsx`).

Who declared each approval version is shown where Athena-Backend serves it
(`declared_by`) and reads "not recorded" where it does not. A per-build release
decision with a result for each gate is Minotaur-Backend's, which this console does
not read; the screen says so where it would be.

The recovery screen never sums an incident or a deployment up in one word: there is no
"clean" or "recovered" badge, and nothing on it is drawn in the positive tone. Each state
is one step's, beside its conditions, gaps and coverage, so an incident with a gap never
reads like one without. An `AUDIT_INCOMPLETE` release reads "Release: audit incomplete"
with each gap that keeps it so; `recovery_accepted` reads "accepted by <owner> until
<date>" with its conditions beside it, and an acceptance whose end is past reads
"Lapsed". The release words `PASS` and `FAIL` are read in words ("allowed" / "not
allowed on this step"), never as a verdict word. A deployment or finding the backend
answers 404 for reads "Not found", never as an empty record; while not every incident is
loaded, the footer says how many are shown and how many more are recorded. A record this
server cannot read whole (a step, a gap or a source that is not what the backend serves)
is answered as unavailable rather than shown in part. The backend's write on the
finding's route (the next steps, the owner's acceptance) is not relayed: the screen
records, accepts and offers nothing. It needs Athena-Backend's recovery-record routes
(Athena-Backend #209 and #210); a backend without them answers 404, which reads "Not
found".

**An incident's scope (SPINE SP-3).** Athena-Backend versions what an incident is
believed to have affected (Athena-Backend #229), and a recovery stands only for the scope
revision it was taken under. The recovery screen shows that, read-only
(`client/src/components/authority/IncidentScope.tsx`, `shared/incident-scope.ts`):

- **On the record, with no further read:** the revision the scope is at; the revision each
  step was taken under; each thing about the scope that keeps a step back, the item it is
  for and why; what a step's scope gained, with the link that names each item, and lost;
  and every item one revision added and a later one removed, with both revisions, who
  removed it and why.
- **A recovery taken under an earlier revision that a later one widened** says so in
  words, and names the later revision and each item it added. Such a step is never drawn
  as standing: what its row recorded is said as history in a sentence, and a state or an
  allowed release served beside a scope gap is marked as not standing.
- **On demand, one incident at a time:** who declared the current revision, why and when,
  and its items by kind; then every revision newest first, with what each added and
  removed, who declared it and why. None is merged or left out. A kind of item this
  console does not know (the backend serves `asset` and `workflow`) is drawn as an unknown
  kind with its value, never dropped.
- **Not known is said as not known.** A list the backend serves as `null` cannot be
  established (no scope is declared, or a revision cannot be read): it reads "Not known"
  with the backend's own reason beside it (`scope:not_declared`, `scope:unreadable`),
  never "none" and never an empty list. "Nothing" is said only of a list that was served,
  read whole and is empty. A row that cannot be read is counted beside its list
  ("2 rows could not be read: removed items") and never fails the record.
- **A backend that serves none of these fields** (one from before #229) reads "The scope
  is not reported by this backend", on the incident and on each step. That is not "no
  scope", and no revision is read from a route it does not have.

The scope read is off the stop path. Nothing waits on it: the record is drawn without it,
it starts only when a person opens it, one incident's scope is open at a time (opening
another closes the first and cancels its read), a closed or left view cancels it, and
this server cuts it at the read deadline like every other read. So the scope reads of a
screen never keep more than one of the browser's six connections. The scope route stays a
read here: the backend's `POST` on it is relayed only by the declaration below, on a path
of its own.

**Declaring an incident's next scope revision (DASH-DECLARE).** An administrator of this
console declares it from the incident's card (`client/src/components/authority/DeclareScope.tsx`,
`shared/scope-declaration.ts`); Athena-Backend decides (`_require_admin`), and its 403 is
said in words. Anyone else is shown nothing. This console's two routes:
`GET /api/assurance/findings/:uuid/scope-choices` reads, as the person and in one answer,
the deployment's own assets and approved workflows, the incident's own evidence and the
current revision; `POST /api/assurance/findings/:uuid/declare-scope` (`requireAdmin`)
relays exactly `{items, reason, evidence}`.

- **Picked, never typed:** items from the deployment's assets (by uuid) and approved
  workflows (by slug), the two kinds the backend takes; evidence from the incident's own.
  The form starts from the current revision's items.
- **The reason** is one printable line of at most 500 characters, checked before posting
  as the backend checks it (Python's `isprintable`, counted in code points).
- **Before posting** the form says in words what the revision adds and removes against
  the current one; one that changes nothing is not posted, and nothing is offered while a
  list could not be read whole.
- **A refusal** is said from its code alone, never with the backend's detail or anything
  typed, and nothing else on the screen changes. After a 201, and after an answer that
  leaves it unknown whether one was recorded (`outcome_unknown`), the scope and the
  recovery record are read again: nothing is drawn from the write's answer.
- **Off the stop path:** the choices are read only once the form is opened, one form is
  open at a time and its read is cancelled when it is closed or left, one declaration is
  in flight in the console at a time, and nothing is modal. The read is under the read
  deadline; the post is bounded by the control-plane call's own timeout.

Tests: `tests/the-authority-screens-read-the-backend-as-the-person-and-write-nothing.test.ts`,
`tests/the-authority-screens-show-what-the-backend-serves.test.tsx`,
`tests/the-authority-histories-show-what-the-backend-recorded.test.tsx`,
`tests/the-recovery-records-are-read-as-the-person-and-never-written.test.ts`,
`tests/a-recovery-record-shows-every-state-with-what-supports-it-and-never-a-clean-badge.test.tsx`,
`tests/an-incidents-scope-is-read-as-the-person-row-by-row-and-never-written.test.ts`,
`tests/the-recovery-view-shows-an-incidents-scope-its-revisions-and-what-keeps-a-recovery-back.test.tsx`,
`tests/a-stop-goes-while-a-scope-read-hangs-fails-or-answers-nonsense.test.ts`,
`tests/a-scope-read-never-holds-the-stop-control-or-the-failsafe-panel.test.tsx`,
`tests/an-administrator-declares-an-incidents-scope-and-the-backend-decides.test.ts`,
`tests/an-administrator-declares-an-incidents-scope-from-the-recovery-view.test.tsx`,
`tests/a-stop-goes-while-a-scope-declaration-hangs.test.ts`,
`tests/a-scope-declaration-never-holds-the-stop-control-or-the-failsafe-panel.test.tsx`,
`tests/a-row-the-backend-served-that-cannot-be-read-is-counted-never-dropped.test.ts` and
`tests/a-row-that-cannot-be-read-is-said-on-every-authority-screen.test.tsx`.

## Permissions (`/permissions`)

What every scan may do that has no setting of its own: start penetration tests, start vulnerability scans, email the
report, open tickets by itself. And what the chat assistant may be told: the alerts, where one customer can differ, and the
site names and counts of this installation. Athena-Backend decides, keeps the history and asks again at the moment of use
(`server/scan-permissions.ts` relays it as the signed-in person). Off is one press; on needs a reason; a lock only holds
off. The start form, the page of a running scan and the list of tests show what one scan does differently. An old switch
of the AI Control page that is off goes on holding until a default is stored at the backend. For each permission the page says
what the recorded contracts say of it; nobody at the customer is asked. No stop asks any of it.

The engine keeps to four of them by a set Athena-Backend signs: signing in, wrong passwords, no mark, and retests. Turned
off while a scan runs, the scan's panel reads "Saved. Waiting for the engine" until the engine itself says it is in force,
and then since when. What nobody can turn on yet has no switch, and says why. A retest goes to the engine with its own
set; a full queue is tried again with a new one, and the person is asked nothing. After a scan the panel says what was not
tested because of a permission, never as clean.

A retest of a scan that signed in can sign in as well: the test account is typed for that one retest, goes to the engine
alone and is stored, logged and answered nowhere (`server/retest-sign-in.ts`).

## Customers' contracts (`/engagements/contracts`)

What each customer's signed contract allows, from when to when, and what was taken back. Our people enter the signed record
once; Athena-Backend checks both signatures and keeps it (`server/customer-contracts.ts`). A taking back is one press, in force
at once, also while the kill switch is engaged. By itself it stops no test: the page names those that run, with the way to Stop. An
engagement says whether a contract covers it; its own checks stay.

Where everything is taken back, a box that is ticked from the start also stops that customer's running tests
(`client/src/lib/stopAfterTakingBack.ts`). The page presses the ordinary Stop of each (`POST /api/scans/:testId/abort`, as a person
does) when the answer is in, after three seconds without one, and also when the taking back fails, then by the contract's systems and
the tests this console has in hand. For each it says stopped, owed, or not known. The page also says whom Athena learns from.

## Weakened guards (`/permissions/weakened`)

Guards of Athena's own that somebody turned off, lowered or paused, until a second person has looked or put them back. They
stand on the Overview with their days. Whoever did it has no button for it, and nobody is sent a message. What is done from
this console is told to Athena-Backend after it was done (`server/weakened-guards.ts`); what the backend did not take is shown
as not on the list yet. No change waits for the list, and no stop reads it.

## A bank's own words (`/bank-words`)

For administrators: the words a bank uses with the meanings we give them and where we read, and the
trade's publications with when we read each one. It is our own draft and no publisher's definition. Athena-Backend
serves it (`server/bank-words.ts`); an older one is said plainly.

## What the assistant is told (`/ai-chat`)

Two switches, both off until an administrator turns them on, and anyone signed in turns them off: the summary of this
deployment (site names and counts, one switch for the installation; before this it went with every message), and the alerts
(the findings on record, for all customers or for one). Athena-Backend keeps both, on the Permissions page, with who, when and
why, and is asked right before each use. This console keeps its own yes and no beside it, and off wins
(`server/assistant-kept.ts`): an off holds here at once even where the backend cannot be told, and what the backend cannot
answer is off. What was turned on before is taken over once, by a press on that page. Without a backend that keeps them the
switches work as they did. A yes is for the endpoint and model the page showed; another one
ends it. Every press is in the switch's history and in the activity log.

A question about alerts takes at most 40 of one customer and one time, chosen by the server. Passwords and keys are blacked
out by their form, and addresses, hosts and user names go as stand-ins that the page turns back. A secret or a name in a plain
sentence is not recognized. The alerts travel as data in a frame of their own, the assistant has no tools, and its answer is
plain text. That does not make a model obey: beside every answer stands what Athena counted, and what the answer left out.
`tools/assistant-bench/alerts.ts` counts how often a model follows instructions hidden in alerts, and the page shows the last
count for exactly that endpoint and model.

In the chat the assistant answers as Athena, in the position the account menu has for whoever asks: full, a trace, or plain
(`server/assistant-words.ts`). The page sends the choice with the message. The server takes only those three words, anything
else is plain, and an administrator's plain for everybody wins there. The rules on facts stand first, then what holds in an
emergency or for somebody in distress, and both are the same text in all three. A question about alerts is answered plain. `tools/assistant-bench/character.ts` checks how a model keeps to it,
and says what only a person can judge.

## Where a finding falls in a published list

Each finding on the Assurance page names its item in OWASP's Top 10 for Agentic Applications and in
NIST's draft Cyber AI Profile, with title, edition and "assigned by a rule, not checked by a person"
(`client/src/components/FindingStandards.tsx`, `shared/finding-standards.ts`). "Fits none of these" and
"Not mapped yet" are different answers, each with the backend's reason. Above a deployment's assets stands
how many findings fall under each item of the first list. The backend assigns; this app chooses nothing,
and a tag never says that a list is met.

## Evidence beside the rules (`/rule-map`)

For administrators, under Show an auditor: for each part of a published rule, which records could be
evidence for it, what each record leaves out, and what the customer does. Athena-Backend
works it out and serves it (`server/rule-map.ts` reads it as the signed-in person); this app
adds no score and never says that a rule is met. A part with no record says "Nothing of
ours". Until a lawyer has read the map, the notice that says so stays at the top of the
page, on every page of an export and in its file name.

It is switched off as delivered: with no map on the backend the page says that and shows no
rule. A map with one part that cannot be read is not shown at all, so the sentence about
what a record leaves out is never dropped. Each rule says what kind of text it is (law, rule
or guidance) and whom it binds, and each part whether it was read at its source; with an
older backend the page says that it does not know. An export (PDF or JSON) is the backend's own
bytes, and the activity log says who took it, which map, and the state of each rule. No stop
goes through these routes or waits on them.

## Retries and duplicates

People press again when a button's answer never arrives: the connection
dropped, the page reloaded, or the wait gave up. Before this change, a second
press of Start scan started a second scan of the same customer, and a second
Push filed a second ticket. Now each press of Start scan, Retest or a
connector's Push gets its own `Idempotency-Key` (`crypto.randomUUID`, made by
the page: `client/src/lib/keyedPress.ts`, `shared/idempotency.ts`). The same
key goes with a press sent again only while that press's outcome is unknown,
and only when it asks for exactly the same thing. Every other press is a new
action with a new key. No key is ever made or sent again with a new key on its
own.

This server checks the key (1 to 255 printable ASCII characters; anything else
is refused 400 as a bug in the page, and nothing is sent). It passes the key on
scoped to the signed-in account (`server/idempotency.ts`):

| Press | Passed on to | What a press sent again gets |
|---|---|---|
| Start scan (`POST /api/scans`) | the backend's `POST /api/pentest/scan/`, which reads the key and replays its first answer (`Idempotent-Replayed`); the backend launches the engine with the scan's own key | The first press's answer, naming the same backend scan and the same run, marked `replayed`. The row that press recorded is the answer: no second backend scan, no second row, no second log line. A run the first press started but never recorded here is recorded once, by this press. |
| Retest (`POST /api/tests/:testId/retest`) | the engine's `POST /api/remediation/retest`, which does not read a key yet | Unchanged: while the first retest may still be running, its held slot refuses a second one (409), with no engine call. |
| Push (`POST /api/assurance/deployments/:uuid/connectors/:connector/push`) | the backend's push, which reads the key (athena-backend #113) | The first push's answer, marked `replayed`, with no second ticket and no second log line. |
What the answers mean on screen:

- **Replayed:** this is the scan (or push) the earlier press started, and no new one was started.
- **Unknown** (`scan_outcome_unknown`, `push_outcome_unknown`, `idempotency_in_flight`):
  "We don't know whether this started. Check the scans list" (for a push, the
  connector's system). The first press is still being answered, or it raised,
  or no answer came back. The same press may be sent again with its key; it is
  never sent again with a new one.
- **A bug** (`idempotency_bug`, `idempotency_key_invalid`): the key itself was
  refused (the same key with another request, or a key that is not one). It is
  shown as a bug, and nothing was started.

A stopped engine refuses a scan pressed again exactly as it refuses a new one,
and that refusal is shown as a refusal. Admission runs first on every request:
the session, the kill switch, the AI Control switches and Max Concurrent Tests.
Stops never carry a key: a scan's or a retest's Stop, the kill switch and the
failsafe relays send none, and every stop is processed every time. Without a
key (a caller other than these pages), nothing changes: a start sent again
starts again. Tests:
`tests/a-press-sent-again-with-its-key-starts-one-scan-and-is-recorded-once.test.ts`
(against answers the engine sent at 79ba4af,
`tests/fixtures/engine-idempotency/`) and
`tests/a-press-keeps-its-key-only-while-its-outcome-is-unknown.test.ts`.

### What a deployment's runs measured

`/authority/runs` draws what Athena-Backend records of a deployment's measured runs
(`GET /api/assurance/deployments/<uuid>/measured-runs`), newest first, each with the metric
set its counts make. The answer is passed on as the backend's bytes
(`server/assurance-records.ts`), and no figure is made here.

- **A bound is drawn whole or not at all**: with what it covers, what its runs were made
  under, what of that is not recorded, by name, and what it assumes. The sentence about no
  failure is the backend's own; where the backend withholds it, its reason stands there.
- **Counts, never percentages.** A figure is "0 of 300 campaigns", beside how many different
  cases those were and how many outcomes are not known. Each system has its own times to a
  stop, and one that was never measured says so by name. There is no chart, no total over
  families or runs, and no sign that a figure is good.
- **What it rests on** stands beside every figure: observed (an engine signed it), reported,
  or from a lab, which is never this deployment's own.
- **On no stop's path.** No file a stop goes through imports it, and a scan's Stop, a pause
  and the kill switch each go at once while the backend takes the read and never answers.

Tests: `tests/a-run-s-figures-are-drawn-whole-with-what-they-rest-on.test.tsx`,
`tests/the-assurance-records-are-read-as-the-person-and-passed-on-as-served.test.ts` and
`tests/a-stop-goes-while-the-assurance-records-never-answer.test.ts`. What they read was
recorded from the backend itself (`tests/fixtures/assurance-records/record.py`).

### What the runs are to meet: acceptance criteria

`/authority/criteria` draws a deployment's acceptance criteria, each version by itself. One
administrator writes them before a run; another agrees to them, and from then on they judge the
runs made under them. Criteria are never edited: a change is a new version, drawn beside the one
it follows. "The customer's own agreement is not recorded" is always shown. Asked for, a version is
read against its runs: each criterion is met, not met or not known, with why and from which run,
and there is no overall word.

| Route | What it does |
| --- | --- |
| `GET /api/assurance/deployments/:uuid/fixed-lists?purpose=&offset=` | the lists, a page at a time, as Athena-Backend's bytes |
| `GET .../fixed-lists/:list/answers` | one version, read against its answers and runs |
| `POST .../acceptance-criteria` | an administrator writes criteria, or their next version |
| `POST .../fixed-lists/:list/agreement` | another administrator agrees to one version, by its digest |

What a criterion may ask is Athena-Backend's own table (`shared/acceptance-criteria.ts`), held to
it by a recording. A write is sent once; one with no answer is said to be not known, and the
criteria are read again.

### Fixed lists

`/authority/lists` draws the checklist and the fraud follow-through in the words Athena-Backend
has in force, by version. While it has none it says so, and no draft is shown.

### Time and wrong alarms

`/authority/outcomes` draws how long it took to find a weakness, how long to answer it, and how
many alarms were wrong, as Athena-Backend serves them
(`GET /api/assurance/deployments/<uuid>/outcome-measures`, with `from` and `to` as days).

- **Each figure with its count**, and "not known" where nothing was measured, never 0.
- **Each beside what it cannot be read without**: the time between scans beside the time to
  find, what is still open beside the time to answer, the undecided beside the wrong alarms,
  and the attacks still caught beside a change in them.
- **"Fewer wrong alarms" is the backend's word**, and is drawn only where it says it. A share is
  its counts, never a percentage.

It writes nothing and is on no stop's path. Tests:
`tests/a-time-that-was-not-measured-reads-not-known.test.tsx`, over what the backend's own
rules make of a made-up deployment.

### The gateway

`/authority/gateway` says whether Athena-Backend's gateway refuses requests or only watches, why,
who turned that on and until when, and the last changes (`GET /api/assurance/gateway`).

**Turn blocking off** is a stop: one press by one administrator, which asks nothing first and is
never disabled. It is sent at once, with the failsafe service token where one is configured, and
waits for no sign-in and no read (`POST /api/assurance/gateway/watch`, `server/gateway.ts`). The
page then says what came of it: off, off in the process that answered and not yet in the others,
refused, or not known.

Nothing here turns it on. Two people each sign a record with a key of their own, which this
console does not hold. Tests:
`tests/one-press-turns-the-gateways-blocking-off-and-waits-for-no-read.test.tsx` and
`tests/the-gateways-blocking-goes-off-with-the-sign-in-hung.test.ts`.

## What Athena and Achilles hand each other

`/authority/handovers`, **From Achilles** in the menu, lists the weak spots that the two products hand each
other about one deployment: Athena finds and repairs, and Achilles tries whether an AI can be led through, with the
customer's signed permission. What Achilles got through and is not closed stands first. One weak spot
(`?thread=<uuid>`) is drawn from seen to closed, with whose word each step is and what was signed. Athena-Backend
works out every state; this console words it, and what was not said reads "not known".

**A person's yes** stands under the whole document in words, and sends the number of the draft that those very words
came with: a newer draft is refused, never approved unread. A yes can be taken back until Achilles has fetched the
document. Taking on opens two tasks, each with a link to where it is done, and starts nothing. A step is done, not
done, or not known; one that was done and could not be read back says so, and is not to be sent again.

**Beside the release decision** a box says what Achilles got through and is not closed. It holds nothing back.

Who may see it is Athena-Backend's to say; everybody else reads that there is no such system for them.

**SAFETY:** none of it is a stop, and no stop waits for it (`server/handovers.ts`). The page asks one thing after
another. While the system is stopped, or that is not known, the steps are off and say why. An engaged kill switch
refuses each step but taking a yes back, which only takes away. Tests:
`tests/a-yes-to-a-handover-names-the-draft-that-was-read.test.ts` and
`tests/what-achilles-got-through-stands-first-and-not-known-is-never-green.test.tsx`.

### What was learned from it

`/authority/learned`, **What we learned** beside it, shows which check and which repair held up, over several customers
and without naming one. A share is drawn no nearer than it is told: solid as far as it surely reaches, dotted where it
may end. Where nothing was learned the page says why, and a backend that has no such route yet reads "not on this
backend yet". Whether it helped reads "not known yet" until it can be compared.

An administrator sets one lesson aside or all of them, with a reason, and lets it count again. For the chosen deployment the
page shows its own exact counts, whether its customer's contract lets others learn from them, and the order proposed
for a weak spot beside the shipped one. It changes an order and starts nothing.

**SAFETY:** none of it is a stop (`server/learned.ts`). An engaged kill switch refuses each step but taking a
customer's yes back. Tests: `tests/what-was-learned-is-relayed-whole-and-each-refusal-in-its-own-words.test.ts` and
`tests/a-lesson-is-drawn-no-nearer-than-it-is-known.test.tsx`.

## A retest asks what a scan's launch asks

A retest sends real requests to a customer's system, as a scan does. Before one goes to the
engine, the client's engagement is read from Athena-Backend as the signed-in person
(`server/retest-authority.ts`), and it goes only if the engagement is running, its testing window
is open now, and its scope names every host the retest goes to. Otherwise nothing is sent, and the
answer's `reason` says which it was:

| `reason` | When |
| --- | --- |
| `engagement_not_linked` | the client has no engagement at Athena-Backend: a scan's launch makes one |
| `engagement_not_running` | it is planned, paused, completed or cancelled |
| `outside_testing_window` | the window is closed, not open yet, or not set |
| `host_not_in_scope` | a host of the retest is not itself on the scope's list |
| `backend_refused` | Athena-Backend does not show the engagement to this person |
| `backend_unavailable` | no answer in 5 seconds, or none that can be read |

Before any of that, a retest is refused with `system_off` while its kind of testing is switched off
on the AI Control page, as a scan is.

The kill switch is asked again after that read and before the send. No stop asks any of it or
waits for it.

A retest goes to the engine under the engagement's own number, the same text a scan's launch
puts there, so a stop of that engagement at the engine reaches both. Records made before this
keep the client's id they were made with; it is only ever shown, never matched on.

### Until when each kind of record arrived

`/authority/watched` draws what Athena-Backend says of each kind of record it takes in about a
deployment (`GET /api/assurance/deployments/<uuid>/watched`): gate decisions, actions carried
out, sign-ins, rights given, scans, assistant tests and retests, each with when the last one
arrived and which instant it is about. For an administrator or an analyst the engines come first:
a stop sent through Athena-Backend reaches an engine only when it asks for its commands.

It judges nothing. A quiet week and a collector that died look the same, so an old instant is
shown and is not called late, and "never arrived" and "cannot be told" have their own words.
Nobody can write down yet which kinds have to arrive; the page says that too. It is on no stop's
path. Tests: `tests/what-still-arrives-is-shown-with-its-last-instant-and-never-judged.test.tsx`.

### What other tools reported

`/authority/outside` draws the reports of tools you already use, as Athena-Backend keeps them
(`GET /api/assurance/deployments/<uuid>/outside-reports`): SARIF, garak, PyRIT and Nmap reports,
and OpenTelemetry and Langfuse traces. Each report says how many of its lines our own tests
confirmed, did not find, and never examined; `.../outside-reports/<report>` is its lines, with
`?standing=` and `?claim=`. A line is what that tool said: none is a finding of ours or a proven
effect, and "not examined" is never a pass. Every text in them was written by another program and is
drawn as text. The page is on no stop's path. Reports are recorded at Athena-Backend itself; this
console only reads them. Tests: `tests/what-other-tools-reported-is-read-beside-our-own-tests-and-proves-nothing.test.tsx`.

### The plan of a repair

`/authority/repairs?deployment=<uuid>&finding=<uuid>`, reached from the finding, draws the plan its
repair is held to, as Athena-Backend keeps it (`.../deployments/<uuid>/repair-plans`). One sentence
comes first: whether the repair may be called done, and if not, what is missing. It is
Athena-Backend's word; an answer that says yes and does not hold together reads not known. Under it:
the two tests (the attack again, and ordinary work), what changes, who does it and who answers for
the business, what must be so before, the second person's yes, the access to be taken back, and the
way back. A test nobody ran reads "not tried", as large as the other words. Without `finding`, the
page lists every version.

A plan, its next version, a yes, "it is so" and "taken back" are each sent once, as the person.
Athena-Backend decides who may, and its refusal is shown in its words. The page closes no finding, runs
no test and takes no access back. Each version opens as plain text, to print
(`.../repair-plans/<plan>/text`).

### What was looked at

`/authority/looked` draws each running copy with its network, host, identity and application
(`.../deployments/<uuid>/stage-coverage`): "looked at", with how many checks answered what, or "not
looked at", with why. Looked at is not a result. Beside each claim and each measured run stands
where its evidence comes from, in Athena-Backend's one word, with what the word means.

Neither this page nor the plan of a repair is on a stop's path, and neither polls. An older service without a route is said to
be that. Tests: `tests/a-repair-is-called-done-only-as-athena-backend-says-it-and-a-test-nobody-ran-reads-not-tried.test.tsx` and
`tests/a-repair-s-plan-goes-to-athena-backend-as-the-person.test.ts`.

### Back to service

`/authority/back?deployment=<uuid>&finding=<uuid>`, reached from an incident under Recovery records,
draws its way back to service as Athena-Backend keeps it (`.../deployments/<uuid>/recoveries`). One
sentence comes first: whether service may be called back, and if not, what is missing. Under it stand
the eight gates, each open, not open or not known, with who said so and what it rests on. A gate that a
second person accepted, for a reason and until an end, keeps its own reading. Whether service is back
and whether remote control can be trusted are two questions with two owners. A step done out of turn
stays shown as that. An answer that does not hold together reads not known.

Under it, and under the plans of repairs, stand the retests that are owed (`.../result-parts`): which
part changed, who does the test again, and by which day. On a finding's plan, the runs handed in after
its repair can be read side by side. This console sends no attack.

A word on a part, an acceptance, a step done and who does a retest are each sent once, as the person.
Athena-Backend decides who may. A recovery is closed, and a part's version recorded, at Athena-Backend.

### What the engine keeps

`/kept` shows, for each of five kinds of record, the rule, who chose it, its end and how much was not
written (`GET /api/kept` on the engine). An administrator changes a rule or an end under their own name;
the form says that a shorter end reaches older records seven days later. `/kept/confirmations` lists
first the confirmations that lead back to whoever asked, `/kept/routes` the AI routes that were asked
for, `/kept/people` the notices that something exposes a person, by kind and place and never what was
found, and `/kept/assistants` what assistants on computers may open. Confirmations, people and
assistants are for administrators and operators. The engine sees this console's key and no person, so
this console decides that, and each write carries the signed-in account's name.

None of these is on a stop's path, and none polls. Each read has a time of its own, and a list that could
not be read is said to be that. Tests:
`tests/service-comes-back-only-through-eight-gates-and-an-owed-retest-names-who-does-it.test.tsx`,
`tests/a-shorter-end-says-it-reaches-older-records-and-a-confirmation-that-leads-back-stands-first.test.tsx` and
`tests/the-engine-s-lists-are-asked-with-this-console-s-key-and-hold-no-stop.test.ts`.

### Incidents in our own products

`/authority/own?deployment=<uuid>` draws the incidents in our own products as Athena-Backend keeps them
(`.../deployments/<uuid>/own-incidents`). An incident there is no finding about the customer's systems. Eight
stages are each said by themselves, and one that nobody has said reads not known. What was expected to report
stands with what did not. Opened on demand, five steps lead to who was behind it: an address, an account, a
tool, a group and a person, each on evidence of its own. The name of a person is drawn only under the yes of
somebody other than whoever recorded it, while that yes stands.

`/authority/connections` shows the ways into a deployment that people listed and which were looked at.
`/authority/unanswered` shows, for each route, whether a request goes on or waits when Athena-Backend's gateway
gets no answer, beside the delay the gateway adds as it was measured. A route with a stop on it is not among
them. Each write is sent once, as the person, and Athena-Backend decides who may.

### Alerts

`/alerts` is the engine's table of what an alert may do by itself (`GET /api/alert-policy` on the engine). It
says first whether a text match can refuse somebody today. An administrator changes a row under their own name.
A change past the row as it comes, and leaving the table, wait for a second person with another key. This
console holds one key, so what was asked for here is agreed to elsewhere.

`/alerts/finding` and `/alerts/repair` hand in a person's records, or two logs, and draw the engine's answer:
how far a finding went and what each option could break, or whether a repair kept the attack out. This console
does none of the options and keeps nothing of what was handed in. `/alerts/files` lists the files that came in, who brought each and for which one use it was admitted; an administrator
or operator can take an admission back, which is no stop. `/alerts/visitors` holds the AI assistants with a limit of
their own. `/authority/destinations` says where data may go and what is held, and `/authority/obligations` which laws a
deployment is bound by and why one was replaced. `/alerts/logs` lists what came in of a log
that was sent in parts.

No Stop is on these pages, none polls, and each read has a time of its own. Tests:
`tests/a-person-s-name-is-shown-only-under-a-second-yes-and-a-text-match-is-said-to-refuse-or-not.test.tsx` and
`tests/own-incidents-and-alerts-go-to-their-service-as-the-person-and-hold-no-stop.test.ts`.

## No failed read takes a stop away

A Stop, a pause, a stand-down, a terminate, a revoke and the kill switch are offered whenever
the page knows which thing they act on. What could not be read is said beside them.

- **A deployment's Pause** is on its card, open or collapsed, and in the List view. While the
  cards cannot be drawn whole, each deployment that was read is listed with its Pause alone;
  while the list itself is not in hand, an administrator pauses one by its id
  (`client/src/components/PausesApart.tsx`).
- **A list last read keeps its controls.** A scan's Stop, a retest's Stop, a claim's moves and
  an API key's Revoke stay when their list cannot be read again, which is said above them.
- **None is disabled while its own request is out.** One that hangs is sent again by the next
  press. That holds for a stop drafted or signed on the Failsafe console, and for withdrawing a
  start.
- **A session that could not be checked** at start-up, or was not answered in five seconds, is
  not read as signed out: the kill switch is above the sign-in. It goes with whatever session
  this browser holds, and this server decides: it takes the press from an administrator, and
  answers anyone else with a refusal, which is shown with its reason.

**When the console itself does not draw.** A page that crashes is replaced by a screen of plain
elements with the kill switch, the Failsafe console by itself, and a link to `/stop`
(`client/src/components/ErrorBoundary.tsx`). `/stop` is a page the server writes by itself
(`server/stop-page.ts`): a form, no script, and none of the console's files, for a bundle an
update broke or a file that is gone. A press there is handed on as the switch's own request, so
its guards and its order are the same, and a refused one is said as refused. It signs a person in
too, because a server that restarted has signed everybody out. A console that has not started
after five seconds says where that page is, and when the console's own page cannot be read the
server answers with that one.

`/stop` only ever stops: the switch, and the two other products. Nothing of its form is read for a press. Who sent a form is
asked as for every write (below). No page may frame it and no cache keeps it.

Wherever the switch is pressed, what the engine answered to each stop is said in the same words
(`shared/kill-switch-said.ts`).

What may still hide one: the thing has ended, no Stop can reach it (the page then says what
does), nothing was ever read of it, or the person's role. Each such condition is listed with
its reason in `tests/no-control-of-a-stop-hangs-under-the-success-of-a-read.test.ts`, which
reads the source and refuses any other;
`tests/no-failed-read-takes-the-control-of-a-stop-away.test.tsx` fails each page's reads one at
a time and presses each control.

## What deleting a client takes, and what stays

`DELETE /api/clients/:id` takes everything this console holds that hangs on the client, in one
step: its sites, documents, scans and tests, its findings with every record of a run that looked
for one and every retest verdict, the records of its retests, and the copies of its scans' records
read from Athena-Backend. The Deletion page counts them first
(`GET /api/clients/:id/holdings`), and says afterwards what went.

- **Every run has to have ended.** Each running scan and retest of the client is sent its stop
  first. Nothing is deleted until the engine has said that each has ended: a stop it accepted is
  not an end, and until there is one the run's row is what it is stopped by. The first press is
  then answered 409 (`still_ending`), and one made once they have ended deletes. No stop waits for
  a delete. Where the engine gives a stop no answer the client stays as well, and the stop is sent again.
- **What stays.** The activity log's lines about it, every stop in force or still owed, and its
  engagement at Athena-Backend, which is marked `completed`. Athena-Backend, the scan engine and
  Achilles keep their own records: this console asks none of them to remove any. A copy of this
  console's database keeps what it held, and deleted text can stay in the database's file until
  SQLite writes over it.
- **What earlier deletes left.** Findings used to stay behind. The page names how many rows have
  no client or scan any more, and an administrator removes them there (`/api/left-behind`).

## The stop trail, whole

The Failsafe console draws the newest 20 events of the trail, says of how many, and offers the
rest (`client/src/components/FailsafeTrail.tsx`). Athena-Backend answers a list of at most 200, and
says how much of the trail that is in three headers, which this server passes on
(`shared/trail-page.ts`):

| Header | What it says |
| --- | --- |
| `X-Failsafe-Total` | how many events the trail holds |
| `X-Failsafe-More` | whether any are left after this page |
| `X-Failsafe-Next` | the `cursor` that reads on from here |

An older Athena-Backend sends none of them. The page then says that it shows what it was given,
and that it may not be all. While earlier events are open the pages are held as they were read,
and events recorded since are counted beside them.

## A write comes from this console's own pages

A browser sends the session's cookie with whatever a page on another port of the same host asks
of this server, so every write that carries it is asked where it came from before any route is
reached (`server/own-page.ts`):

1. `Sec-Fetch-Site`, which the browser works out itself: `same-origin` and `none` are taken, any
   other is refused. A server in front that rewrites the address does not disturb it.
2. Without it: the console's own word (`X-Console-Page`, sent with every write), or an `Origin`
   that is the address asked at (`Host`) or the one a server in front names (`X-Forwarded-Host`).
3. With no `Origin` either, as from a script, it is taken.

A refused write answers 403 with `reason: "sent_from_elsewhere"`. **A stop is refused only by the
first**: an `Origin` that does not match refuses none, because it may be this console, by an old
browser, behind a server that hides the address. A caller with an API key and no cookie is not
asked.

A body is read as JSON (`Content-Type: application/json`); any other is answered 415 and nothing
is done. A form is read in two places alone: the sign-in on `/stop`, and a request that presents an
API key, which no page's form can carry.

`tests/a-write-is-taken-from-this-console-s-own-pages-and-no-stop-is-lost-to-it.test.ts` tries every
write in the server's route table as another page would send it, and every stop.

## Known gaps

- Scans started from the Athena and Penetration Testing pages start through
  Athena-Backend and are in its record (see
  [Scans start through Athena-Backend](#scans-start-through-athena-backend-the-hybrid)),
  and every scan the backend lists that this dashboard has no row for is
  adopted into one (see
  [The record is the source](#the-record-is-the-source-engagements-adoption-the-ledger-by-source)).
  Rows recorded before that, by this dashboard directly from the engine, stay:
  read-only, labelled by their source (`source: "dashboard-direct"`) on every
  surface, never counted as the backend's record, and no backend verdict, claim
  or report applies to them. The two populations are not reconciled here. A
  retest of a scan started through the backend has its verdict asked into the
  backend's record, as a retest check and never as closure evidence, and filed
  nowhere in this dashboard's own ledger; a verdict the engine answers the Retest press itself
  with is not asked into the backend's record yet (see
  [Retest checks](#retest-checks-a-retests-verdict-in-the-backends-record-as-what-it-is)).
  No retest is authorised from here for an adopted scan whose engagement no
  dashboard client names. A retest does not sign in from here yet: of what was found
  behind a sign-in it is inconclusive.
- A retest pressed again after its first retest has finished starts a second
  retest. The engine reads the key only on `POST /api/scan` so far, and the held
  slot covers a retest only while it may be running.

- The Windows icon at `build/icon.ico` is a placeholder and must be replaced
  before shipping an installer.
- Pentest Scan, Athena Scan and the CVE Classifier read the Mythos engine, and AI
  Chat reads the assistant endpoint; none shows placeholder data. Each is only as
  connected as its configuration (see the table above): with no engine set, the
  scan screens say so and their button stays down, and with no assistant set, AI
  Chat answers nothing.
- The **AI Health** screen shows readings the server takes every minute, and
  detection only as the engine measured it: the engine runs its detection
  benchmark once each time it starts and reports it on its `/health`. The
  screen shows the share of attack cases caught
  (security retained) beside the share of legitimate cases let through
  (utility retained, 1 − the false-positive rate), for the tuned and the
  holdout corpus, with the counts, the run, the commit and the time. Each share
  shows its change since the latest earlier measurement that differs, so a
  change that raises one and lowers the other is visible. These figures
  describe the corpora checked in beside the engine's code, not traffic in
  general, and no Validity Card has been issued for that benchmark. When there
  is no measurement, the screen shows no number and says why. That covers no
  engine, an engine older than the report, a run not finished, and a report the
  dashboard cannot read. Detection accuracy and the false-positive rate are
  not shown as single figures, and the Achilles and Minotaur measurements are
  not on this screen.
