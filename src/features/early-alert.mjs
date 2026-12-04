// This is one student's feature. Edit this file on your personal branch.
import {rank} from '../bandit.mjs';

// Monday: adapt this title and question for a researcher prioritizing early warnings.
// Both are visible in the app's workshop section. Ask your partner what they mean.
export const title = 'My early warning';
export const question = 'Which early-warning setting would you like to try?';

// Tuesday: the activity log under Room settings and activity shows these messages
// with your alias and the time. Keep every message generic: never name the option a user picked.
// You can add one more, such as suggest: (Suggest for me) or clear: (saving No starting preference),
// and test it.
export const activity = {
  save: 'Saved a starting choice on a workshop alert card.',
  rate: 'Rated a suggestion on a workshop alert card.',
};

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

// Wednesday: a scoring weight this card owns. Your saved starting choice gets this bonus.
const SAVED_CHOICE_BONUS = 0.25;

export function scoreChoices(eligible, project) {
  const options = eligible.map(option => ({
    ...option,
    prior: (option.prior ?? 0) + (option.id === project.choice ? SAVED_CHOICE_BONUS : 0),
  }));
  // Wednesday: replace the empty history with this personal card's ratings.
  return rank(options, {});
}
