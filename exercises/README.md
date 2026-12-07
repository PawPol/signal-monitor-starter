# Build your workshop feature

Open **Student workshop** in your app. Each teammate picks one of these features. The three cards use different shortlists, keep separate histories and can coexist after your pull requests merge. The app’s main recommendation is a working example you can demonstrate on day one. You own the card you choose.

| Feature ID | Starting card | The file you change |
| --- | --- | --- |
| `first-choice` | My alert suggestion | `src/features/first-choice.mjs` |
| `early-alert` | My early warning | `src/features/early-alert.mjs` |
| `quiet-shift` | My quiet shift | `src/features/quiet-shift.mjs` |

## Monday · Make one change for your user

1. On a personal branch, open your feature file. Give its title or question words your user would recognize. If you own early warning, have a researcher compare Quick with Balanced. If you own quiet shift, compare Balanced with Steady. Keep the same readings for these checks.
2. Open your app, choose **Student workshop**, select your feature and click **Suggest for me**. Explain who can use this result and give an example.
3. Run `node exercises/check.mjs 1 FEATURE`, replacing `FEATURE` with your ID (such as `first-choice`). Ask a partner to review your diff and run your branch locally. Save the PR link and the test result.

## Tuesday · Save and share evidence

The app sends a chosen option ID to `student.save`. The service finds the signed-in user’s project for **this card**. Implement `saveChoice` to store the starting choice for this user. Empty means the user cleared it. Storage, the activity log under **Room activity** and the polling code are provided. The `activity` messages near the top of your feature file are what that log shows for your card. Keep them generic. To extend the activity log, add one more message there, such as `suggest:` for **Suggest for me**, with a test that fails first.

1. Pick a choice, click **Save my choice**, reload, then replace it and clear it. Sign into a second account (a private window works) and check that it has its own blank choice.
2. On two devices, or in a normal and a private window on one laptop, sign in with two aliases in the same room. Have one save and the other watch the activity log under **Room activity** update by itself. Only a generic action with the actor and time belongs in that log. To demonstrate a shared value too, use the separate **Save room choice** control. Your partner should see the new room choice itself appear without refreshing. Your personal card stays private. A hosted preview without a connected database supports a private demo. Use a database-backed deployment for the two-device check.
3. Run `node exercises/check.mjs 2 FEATURE`. The command includes Monday’s check. Add one test that fails before your change and passes after it. Have your partner repeat it on your branch.

## Wednesday · Connect feedback to recommendations

Your card can already display an eligible choice. Keep each rating attached to the exact decision shown. Implement `recordVote` with the shared bandit helper. In `scoreChoices`, connect the card’s saved observations to the existing ranking calculation.

- The helper signature is `observe(history, decisionId, arm, reward)`. Each displayed `offer` includes its decision ID and a frozen `arm`. The project has a private `observations` collection. Positive is +1 and negative is -1.
- Use two fresh accounts (a private window works for the second) and the same context, choices and starting preference. Ask for the same suggestion. Rate it positively in one account and negatively in the other, then ask again. Compare the decisions. If the winning option stays the same, inspect its learned adjustment.
- Try rating the same decision twice and correcting it. Record the number of distinct rated decisions. Use `node exercises/check.mjs 3 FEATURE` to check that the higher rating increases the same option’s learned adjustment under identical conditions.
- Have a classmate try the feature on your running branch or a preview link. Add a failing test for one improvement, make the change and rerun it. `SAVED_CHOICE_BONUS` in your feature file is one scoring weight you own. Keep the before-and-after evidence with your PR.

The daily checker uses disposable in-memory accounts. The managed-laptop deployment and activity checks are additional live tests. For Thursday, bring your personal PR, the demo URL, one repeatable test and the evidence for your feature.
