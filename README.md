# Last Look

**One last look at a finished website before you publish it.**

You built a site, maybe with AI, and it looks great. Then you find out it went live with a secret key in the code, your home address inside a photo, or a Buy button that only takes practice money.

Last Look reads the folder you're about to publish and tells you, in plain words, what to fix first.

```
$ node last-look.mjs bakery-site

Last Look: 4 files

FIX THESE

  Words you said are private (1)
    app.js: "// Dana Reyes has the spare key"

  Photos and videos that say where they were taken (1)
    kitchen.jpg: holds the spot where it was taken

  Practice payment links (1)
    order.html: a Stripe practice payment link, so nobody can really pay you

HAVE A LOOK (these don't stop you)

  Phone numbers and email addresses people will see (1)
    (423) 555-0142: index.html and 1 more

  Links that may go nowhere (1)
    order.html: menu.html isn't in this folder

DON'T PUBLISH YET: 3 to fix
```

(The bakery is made up.)

It only reads. It never changes a file, never goes online, and never prints a key it finds.

## Use it

You need [Node](https://nodejs.org) 18.17 or newer. Run this on your finished folder, often called `dist`, `build`, `out` or `public`:

```
npx github:Hidden-Octopus/last-look dist
```

Or save `last-look.mjs` next to your project and run it yourself. The whole tool is that one file, with nothing else to install:

```
node last-look.mjs dist
```

It ends with **OK TO PUBLISH** or **DON'T PUBLISH YET**.

Building with an AI helper? Tell it: "Before you publish, run `node last-look.mjs dist` and fix what it finds."

## What it looks for

**These stop you**

- Secret keys: Stripe, Square, OpenAI, Anthropic, AWS, GitHub, Google sign-in, Supabase, Slack, SendGrid, Resend, private keys and database passwords
- Names, addresses or any words you said are private, code notes included
- Photos and videos that carry the spot where they were taken
- Practice payment links and keys from Stripe, Square and PayPal
- Files that should stay home: `.env`, old copies, databases, logs, design files, your AI's instructions
- Words you meant to fill in, like "Lorem ipsum" or "[your phone number]"
- Words that must be there but aren't

**These are worth a look, but don't stop you**

- Every phone number and email address people will see
- Notes left in the code
- Big promises, like "100% secure"
- Links that may go nowhere

It opens zip files too, because your visitors can.

## Your own rules

Put a file called `last-look.json` in the folder you run it from. Keep it out of the folder you publish, because it lists the very words you want kept private.

```json
{
  "private": ["Dana Reyes", "14 Orchard Lane"],
  "mustSay": [
    { "file": "index.html", "text": "Closed Mondays" }
  ],
  "skip": ["demo/"],
  "okay": [
    { "check": "contact", "text": "hello@", "why": "our public email address" }
  ]
}
```

- `private`: words that must never appear.
- `mustSay`: words a page has to have.
- `skip`: folders to leave out.
- `okay`: things you've checked and are happy with. Each one needs a `why`, so you'll remember later. The `check` is one of `keys`, `private`, `photo`, `pay`, `leftover`, `placeholder`, `must`, `contact`, `notes`, `promise`, `links` or `maybe`.

If your project is public, don't upload `last-look.json` with it.

## Run it every time

Last Look ends with exit code 0 when it's okay to publish, 1 when it isn't, and 2 when it couldn't check. That lets it stop a publish by itself. In `package.json`:

```json
"scripts": {
  "check": "node last-look.mjs dist"
}
```

Or on GitHub, as a step after your build:

```yaml
- name: Last Look
  run: node last-look.mjs dist
```

Add `--json` if another program will read the answer.

## What it can't do

- It isn't a guarantee. It knows the common shapes of keys, not all of them.
- It reads finished files. If your pages are put together on a server when someone visits, it can't see those.
- It reads words, not pictures, so a name inside a photo gets past it.
- Phone numbers are found in the US and Canada style.
- It can't tell if a promise is true, or if your site follows a law.

If it finds a real key, deleting it from the page isn't enough. Turn the key off where you got it, then make a new one.

## Who made it

[Hidden Octopus](https://hiddenoctopus.io). We made it because we needed it before publishing our own site. It's free to use and change under the [MIT license](LICENSE).
