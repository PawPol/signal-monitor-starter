# Signal Monitor

Build a research application for someone watching a changing measurement. Choose a signal and the kind of change that matters, see the readings and detection statistics, and rate the alert setting the app proposes.

## Open this starter from Slack

1. Sign in to GitHub with your own school-approved account and accept your invitation to the source repository. If GitHub shows a 404, check which account is signed in and ask the Guide to verify access.
2. One teammate opens **Fork → Create fork**. Choose that partner’s account as the owner. Share the resulting **group repository** URL with the group and invite every teammate through **Settings → Collaborators**. Each teammate accepts with their own account.
3. The fork owner imports the **group fork** into Vercel as a new project. Use the repository root and the **Other** framework preset. The repository supplies its deployment settings. Deploy and open the resulting **live app URL** from a second laptop. Monday’s hosted preview can run a private demo before a database is attached.
4. Each student clones the group fork, creates an individual branch such as `day-1/fern-first-change`, and asks Claude Code for one visible change. In the pull request, check that the **base repository is the group's fork** and the **base branch is main**. A teammate checks the preview and reviews the change before it is merged.

Record three links in your Build Log: the group fork, the deployed website, and **your** pull request. A pull request may have its own Vercel preview URL. Your Guide can help if the preview requests access.

## Run on your own laptop

Install Node.js 24 LTS, open the folder containing this README in Terminal, then run:

```sh
npm ci
npm start
```

Open the local address printed in Terminal, normally `http://127.0.0.1:3000`. Stop the server with **Ctrl+C**. The local server uses SQLite and creates `.classroom/data.sqlite` automatically. The sample activity and local account features can also run offline with just Node 24 and `npm start`. Installation is needed for the optional Neon driver. Run `npm test` for the supplied checks.

## Try the complete example

1. Click **Try private demo**. Start with the piecewise-linear trend recording. Inspect the chart, predict one change, then choose **Compare with reference changes**. The three waves control when the trend changes slope.
2. Select the bounded, time-varying AR(1) recording. Its dependence changes even when its long-run mean stays the same. On the default example the true change occurs at reading 110, the estimate is 111, and the detector first reports it at 126.
3. Save a monitoring question. Click **Suggest an alert setting**, then **Useful** or **Not useful**. This teaches the app which settings suit your research goal. Use the independent reference times to evaluate detection. Try recording your own numeric readings or measuring browser timing while the page is open.

## Tuesday on two laptops

In your group's Vercel project, open **Storage** and connect a Neon Postgres database. In project environment settings verify the server-side variable is named `DATABASE_URL` and is assigned to the environments you will test. Redeploy after connecting it. Use the same deployment URL on both laptops for this exercise.

1. Partner A selects **Create account**, uses a fictional alias and classroom-only password, and leaves the room-code box empty to create a room. Share the generated code privately with teammates.
2. Partner B creates **their own** account on the same deployment using the same room code. Both open the shared room panel. The group can choose Early warning, Balanced or Fewer interruptions.
3. A changes the room choice and clicks **Save room choice**. B watches the current value update without refreshing, then checks the separate room activity list for the alias, action and time. Reverse roles and record three changes. Refresh and confirm the latest value still appears.
4. Save an individual preference and sign in as a different learner. Individual inputs stay private. Room members can see the shared choice and general activity descriptions.

**Private demo** uses this browser tab. It is enough for Monday’s preview. For Tuesday’s partner test use two accounts in the connected room. Each local development server has its own SQLite file.

## Build your feature across the week

Pick a different feature for each teammate. This track has three starting points: `first-choice`, `early-alert`, `quiet-shift`. The feature files are in `src/features/`. Use one personal branch and pull request per day. Keep your own Build Log and demo the feature you changed.

| Day | Your work | Evidence to keep |
| --- | --- | --- |
| Monday | Name your user. Make one visible, useful change to the feature they will use. | Your preview, commit, and reviewed pull request. |
| Tuesday | Make your user’s choice survive reload. Check with a second alias and demonstrate the room activity. | A three-step test a partner can repeat and the observed result. |
| Wednesday | Connect feedback to the next suggestion in your feature. Hold the inputs fixed, try opposite ratings, and have a classmate test without coaching. | Before/after evidence and the improvement you made. |
| Thursday | Demo your feature, adapt it to the new request, and explain one decision and one test. | Your merged pull request, final release tag, live link, and a short run/launch note. |

Follow the [individual workshop instructions](exercises/README.md) and [database walkthrough](docs/storage.md). Use `node exercises/check.mjs 1 first-choice` for the first feature checkpoint. Substitute your feature ID and day number (1–3). A fresh starter intentionally leaves these checkpoints open. The working example above lets you study the full interaction before building your feature.

## Where the pieces live

| File | Role |
| --- | --- |
| `public/index.html`, `public/track.mjs`, `public/track.css` | The track’s page, user interactions and appearance. |
| `src/features/`, `public/student-feature.mjs` | Individual feature exercises and their interface. |
| `src/track.mjs`, `src/bandit.mjs` | Track decisions and the contextual recommendation model. |
| `src/service.mjs`, `src/storage.mjs` | Account sessions, room membership, saved records and action history. |
| `server.mjs`, `api/classroom.mjs`, `vercel.json` | The local web server and the deployed API. |

`src/signals.mjs` generates signals and evaluates causal detections against independent reference times. `data/preview-noise.json` makes the default studies reproducible. Every team can fork and run this repository by itself.

[GitHub fork instructions](https://docs.github.com/en/get-started/start-your-journey/fork-a-repo) · [Vercel Git deployment](https://vercel.com/docs/git) · [Connect Neon to Vercel](https://neon.com/docs/guides/vercel-overview)
