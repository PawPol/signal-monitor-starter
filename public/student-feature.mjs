// The browser displays whichever workshop file your team selected.
// Edit your own file in src/features to change its question, storage and learning.
const root = document.getElementById('student-feature');
if (root) mountWorkshop(root);

function mountWorkshop(root) {
  root.innerHTML = `
    <details class="panel student-build">
      <summary><strong>Student workshop</strong> · My signal projects</summary>
      <p>Choose the feature you own. Each card starts with a suggestion. Build its save action on Tuesday and connect ratings on Wednesday.</p>
      <label for="student-project">My feature</label>
      <select id="student-project"></select>
      <h3 id="student-title"></h3>
      <label for="student-choice" id="student-question"></label>
      <select id="student-choice"></select>
      <button type="button" id="student-save">Save my choice</button>
      <button type="button" id="student-suggest">Suggest for me</button>
      <p id="student-result"></p>
      <div id="student-votes" hidden>
        <button type="button" id="student-up">Useful</button>
        <button type="button" id="student-down">Not useful</button>
      </div>
      <p role="status" id="student-status"></p>
    </details>`;
  const picker = root.querySelector('#student-project');
  const field = root.querySelector('#student-choice');
  const status = root.querySelector('#student-status');
  const buttons = [...root.querySelectorAll('button')];
  let send;
  let cards = [];
  let current;
  let identity;
  let lastChoices;
  let lastSaved;
  let busy = false;

  function updateButtons() {
    for (const button of buttons) button.disabled = busy;
    root.querySelector('#student-suggest').disabled = busy || !current?.options.length;
    picker.disabled = busy;
  }

  function renderCard() {
    const card = cards.find(card => card.id === picker.value);
    if (!card) return;
    const changedCard = current?.id !== card.id;
    current = card;
    root.querySelector('#student-title').textContent = card.title;
    root.querySelector('#student-question').textContent = card.question;
    const optionsKey = JSON.stringify(card.options);
    if (optionsKey !== lastChoices || changedCard) {
      const draft = field.value;
      field.replaceChildren(new Option('No starting preference', ''));
      for (const option of card.options) field.add(new Option(option.label, option.id));
      field.value = !changedCard && card.options.some(option => option.id === draft) ? draft : card.choice;
      lastChoices = optionsKey;
    }
    if (card.choice !== lastSaved || changedCard) field.value = card.choice;
    if (field.selectedIndex === -1) field.value = '';
    if (changedCard) status.textContent = '';
    lastSaved = card.choice;
    const offer = card.offer;
    root.querySelector('#student-result').textContent = offer
      ? `Your suggestion: ${offer.label}. Learned adjustment: ${Number.isFinite(offer.learned) ? offer.learned.toFixed(2) : 'not reported'}. Recorded ratings: ${card.count}.`
      : 'Ask for a suggestion to see which option the card would try first.';
    root.querySelector('#student-votes').hidden = !offer;
    root.querySelector('#student-up').setAttribute('aria-pressed', String(offer?.reward === 1));
    root.querySelector('#student-down').setAttribute('aria-pressed', String(offer?.reward === -1));
    updateButtons();
  }

  async function run(action, input, message) {
    if (!send || !current || busy) return;
    const started = identity;
    const feature = current.id;
    busy = true;
    updateButtons();
    try {
      await send(action, {...input, feature});
      if (identity === started && current?.id === feature) status.textContent = message;
    } catch (error) {
      if (identity === started && current?.id === feature) {
        status.textContent = error.message || 'Try the action again.';
      }
    } finally {
      busy = false;
      updateButtons();
    }
  }

  picker.addEventListener('change', renderCard);
  root.querySelector('#student-save').addEventListener('click', () =>
    run('student.save', {choice: field.value}, 'Starting choice saved.'));
  root.querySelector('#student-suggest').addEventListener('click', () =>
    run('student.suggest', {}, 'A suggestion is ready.'));
  for (const [id, reward] of [['student-up', 1], ['student-down', -1]]) {
    root.querySelector('#' + id).addEventListener('click', () => {
      if (current?.offer) run('student.rate', {decisionId: current.offer.decisionId, reward}, 'Rating saved. Ask for another suggestion to see what this card learned.');
    });
  }

  function reset() {
    cards = [];
    send = current = identity = lastChoices = lastSaved = undefined;
    picker.replaceChildren();
    field.replaceChildren();
    status.textContent = '';
    root.querySelector('#student-title').textContent = '';
    root.querySelector('#student-question').textContent = '';
    root.querySelector('#student-result').textContent = '';
    root.querySelector('#student-votes').hidden = true;
    root.querySelector('details').open = false;
  }

  window.addEventListener('classroom:view', event => {
    const {view, user, act} = event.detail;
    if (!view?.student?.cards?.length) return;
    const who = JSON.stringify([user?.room, user?.alias]);
    if (who !== identity) reset();
    identity = who;
    send = act;
    const menu = view.student.cards.map(card => [card.id, card.title]);
    const previousMenu = cards.map(card => [card.id, card.title]);
    cards = view.student.cards;
    if (JSON.stringify(menu) !== JSON.stringify(previousMenu)) {
      const previousId = picker.value;
      picker.replaceChildren(...menu.map(([id, title]) => new Option(title, id)));
      picker.value = cards.some(card => card.id === previousId) ? previousId : cards[0].id;
    }
    renderCard();
  });
  window.addEventListener('classroom:signout', reset);
}
