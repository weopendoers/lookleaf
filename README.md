# Lookleaf

**A leaf for every look.**

A private outfit journal you can talk to.

by OpenDoers

[Open Lookleaf](https://lookleaf.weopendoers.org/) and choose **Try the demo** to look around without an account. It runs in the browser on phones and computers and can be added to the home screen.

- **Chat.** Take a photo and ask about what you are wearing, compare two outfits, or see yourself in something else.
- **Journal.** Keep the looks you like, by day, in a calendar or a list.
- **Trends.** Say in your own words what you want to follow, such as “loungewear to black tie”. AI rates the clothes, never your body, and your own rating always wins.

**Early version 0.1.** See the [last recorded deployment](WORK.md#release-record) for Google sign-in, verified checks and remaining device tests. Newer source changes can be ahead of the site.

## Where your data lives

- **Your journal** is encrypted in your browser with your password. Nobody can reset the password. Clearing the browser's data deletes a journal that is only there, so make a backup or connect Google Drive.
- **Google Drive** is optional. Lookleaf sees only files it made or you chose. Notes and chats are always encrypted there. Photos are ordinary pictures or encrypted, as you choose.
- **AI** is optional and uses your own OpenAI key, which OpenAI charges. A photo goes to OpenAI only for something you ask. In Chat you can cover your face first. Ratings in Trends send the photo as it was saved. Pictures made by AI are marked in Lookleaf and are no guide to fit.
- **OpenDoers** runs no server that stores looks, chats or keys. The [privacy page](https://lookleaf.weopendoers.org/privacy) has the details.

## Run and test

Use Node 24.13 or newer. The app needs no packages installed.

- `npm run verify` runs the unit tests, builds the app and verifies checksums.
- `npm start` builds and serves [the local app](http://127.0.0.1:47655/).
- For layout checks and large backups, follow the [browser testing guide](docs/release.md#browser-checks). On the owner’s Mac, use only the Codex / ChatGPT in-app browser.

## Read next

- [Product plan](docs/plan.md) — agreed scope, behavior and milestones
- [Data contract](docs/data.md) — what is stored, merging, deleting, limits
- [Design](docs/design.md) — the look, tokens and components
- [Architecture](docs/architecture.md) — modules, how screens work, where the parts meet
- [AI questions](docs/ai.md), [Trends](docs/trends.md), [AI pictures](docs/ai-pictures.md) — what is sent, checks, limits
- [AI costs](docs/ai-costs.md) — every recorded paid test run
- [Releasing](docs/release.md) — setup, release, checking a site, going back
- [Work record](WORK.md) — current state, owners and next step
- [Project guide](AGENTS.md) — rules for every contributor

In the OpenDoers workspace this repository belongs in `projects/lifestyle/lookleaf/apps/pwa`.

## License

The code and documentation are under the [MIT license](LICENSE). It does not cover the names and logos of Lookleaf and OpenDoers. Bodoni Moda, in `src/bodoni-moda.woff2` and `docs/brand/BodoniModa.ttf`, is under the [SIL Open Font License](src/bodoni-moda-ofl.txt). The people in the sample pictures are fictional and made by AI.
