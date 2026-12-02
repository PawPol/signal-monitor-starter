// This is one student's feature. Edit this file on your personal branch.
import {rank} from '../bandit.mjs';

// Monday: adapt this title and question for a researcher prioritizing early warnings.
// Both are visible in the app's workshop section. Ask your partner what they mean.
export const title = 'My early warning';
export const question = 'Which early-warning setting would you like to try?';

export function eligibleOptions(options) {
  return options.filter(option => ['quick', 'balanced'].includes(option.id));
}

export function saveChoice(project, choice) {
  // Tuesday: keep the validated option ID (or the empty string) in this
  // learner's feature. The service writes that user's project to the database.
  throw new Error('Saving this card is your Tuesday exercise.');
}

export function recordVote(project, offer, reward) {
  // Wednesday: use observe from bandit.mjs to credit the frozen option
  // under its displayed decision ID. Correcting a rating must count once.
  throw new Error('Rating this card is your Wednesday exercise.');
}

export function scoreChoices(eligible, project) {
  const options = eligible.map(option => ({
    ...option,
    prior: (option.prior ?? 0) + (option.id === project.choice ? 0.25 : 0),
  }));
  // Wednesday: replace the empty history with this personal card's ratings.
  return rank(options, {});
}
