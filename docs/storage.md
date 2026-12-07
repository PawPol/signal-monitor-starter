# Follow a save from one window to another

For a two-window test, open the same live link on two laptops, or in a normal and a private window on one laptop. Connect Neon to that project, enable the variable for the deployment environment, and redeploy. Each partner registers a fictional alias in the same room and chooses a classroom-only password. For a local rehearsal on one computer, open the same localhost address in two separate browser profiles.

1. In the first window, save a new **shared room choice**. The screen sends a JSON request to `POST /api/classroom` with the action `room.pick`, the selected preset, and a new request ID.
2. The server reads the cookie to identify the member and room. It checks the preset against `src/room.mjs`. One database transaction writes the choice, records the action with its author and time, and remembers the request ID.
3. Leave the second window open. Its next account refresh reads the shared choice and history. The room shows the new value. Each member's research brief, measurements, and feedback remain private. A different room has an independent board.
4. Reload the first window. A successful save comes back from the database. In Neon's table view, open `sprint_room_picks` to see the saved preset and `sprint_activity` to see its room event. Make one more change. One row holds the current choice while the activity records each accepted change. Use fictional values for the exercise.

## Where the data lives

| Environment | What happens |
| --- | --- |
| Local, started with `npm start` | SQLite stores the classroom in `.classroom/data.sqlite` by default. The file persists after a restart. Use `CLASSROOM_DB` to choose a different file. No cloud account or database key is needed. |
| Hosted on Vercel with no `DATABASE_URL` | Private preview works immediately. The browser keeps its own practice state and the function computes each result. Shared accounts, room data and cross-device updates become available after the database is connected. |
| Vercel or local with `DATABASE_URL` | After `npm ci`, the official Neon driver sends parameterized queries to Postgres over HTTPS. First shared use creates the app tables. Select a development branch/database for preview work and set its connection URL in the appropriate Vercel environments. Redeploy after changing environment variables. |
| Private demo on any environment | Practice requests do not create an account, session cookie or shared database row. Restarting the demo clears its state. |

Keep `DATABASE_URL` in the hosting environment or your untracked local environment. A server started directly from Terminal inherits exported variables. To use a local `.env` file, run `node --env-file=.env server.mjs`. The browser receives only the public files and its own app response.

## Reading the implementation

- `api/classroom.mjs` is the HTTP entry point. `server.mjs` serves the same handler locally.
- `src/service.mjs` signs members in, validates room actions and calls the selected track. Room codes accept 4–32 letters, digits or hyphens and are case-insensitive. Choose a random code and give it to teammates privately. Registering into a known code joins that room. A new code starts a separate room. Aliases accept 2–24 letters, digits, underscores or hyphens. Passwords accept 8–128 characters. One alias can exist independently in multiple rooms.
- `src/storage.mjs` stores salted password hashes and private project state in `sprint_members`. `sprint_sessions` stores hashed seven-day session tokens. `sprint_room_picks` stores each room's current public choice and author. `sprint_activity` records generic shared messages. `sprint_receipts` prevents a retried personal save from running twice.
- The API returns the most recent 60 activity rows oldest-to-newest, and the panel lists them newest first. Each row has an author alias, an action, and a UTC timestamp. The shared choice survives beyond those 60 displayed actions. Choices from the private app card travel with their owner's state.
- `test/service.test.mjs` exercises two members, an unrelated room, concurrent saves, replayed requests, the hosted preview and a real SQLite restart. Run `npm test` to run the rest of the project tests alongside it.
