// Each deployment has its own accounts. A private preview stays in this tab.
const endpoint = '/api/classroom';

async function request(body, retry = true) {
  let response;
  try {
    response = await fetch(endpoint, {
      method: body ? 'POST' : 'GET',
      headers: body ? { 'Content-Type': 'application/json' } : {},
      credentials: 'same-origin',
      cache: 'no-store',
      body: body ? JSON.stringify(body) : undefined
    });
  } catch {
    // A repeated mutation uses its original id if the reply was lost.
    if (retry && body?.op === 'act' && body.requestId) return request(body, false);
    throw new Error('Connection interrupted. Check the connection and try again.');
  }
  let result;
  try { result = await response.json(); }
  catch { throw new Error('The app server is unavailable. Reopen the deployment or start the local server.'); }
  if (!response.ok) throw new Error(result.error || 'The request could not be completed.');
  return result;
}

function newRoom() {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return 'LAB-' + Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('').toUpperCase();
}

function displayTime(date) {
  const time = new Date(date);
  if (Number.isNaN(time.valueOf())) return 'Time unavailable';
  return new Intl.DateTimeFormat(undefined, {
    month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit'
  }).format(time);
}

function renderActivity(element, rows) {
  element.replaceChildren();
  if (!rows.length) {
    const empty = document.createElement('li');
    empty.textContent = 'Your room’s first saved action will appear here.';
    element.append(empty);
    return;
  }
  for (const item of rows.slice().reverse()) {
    const entry = document.createElement('li');
    const alias = document.createElement('strong');
    alias.textContent = item.alias;
    const action = document.createElement('span');
    action.textContent = item.action;
    const time = document.createElement('time');
    time.dateTime = item.at;
    time.textContent = displayTime(item.at);
    entry.append(alias, action, time);
    element.append(entry);
  }
}

export function boot({ render }) {
  const shell = document.querySelector('#classroom');
  const app = document.querySelector('#app');
  if (!shell || !app || typeof render !== 'function') {
    throw new Error('This page needs a classroom section, an app section and a render function.');
  }

  shell.innerHTML = `
    <section class="class-entry" aria-labelledby="class-intro">
      <div class="class-welcome">
        <div>
          <h2 id="class-intro">Open your workspace</h2>
          <p id="class-intro-copy">Checking the app connection…</p>
        </div>
        <div class="class-actions">
          <button type="button" id="class-demo" class="class-primary" disabled>Try private demo</button>
          <button type="button" id="class-open-register" aria-controls="class-form" hidden>Create account</button>
          <button type="button" id="class-open-login" aria-controls="class-form" hidden>Sign in</button>
          <button type="button" id="class-retry" hidden>Retry connection</button>
        </div>
      </div>
      <form id="class-form" hidden>
        <h3 id="class-form-title">Create a classroom account</h3>
        <div class="class-fields">
          <label>Classroom alias<input id="class-alias" name="alias" autocomplete="username" required
            minlength="2" maxlength="24" pattern="(?:[A-Za-z0-9_]|-){2,24}" placeholder="e.g. blue-lab"
            title="Use 2–24 letters, numbers, underscores or hyphens."></label>
          <label>Classroom password<input id="class-password" name="password" type="password" required
            minlength="8" maxlength="128" autocomplete="new-password" placeholder="At least 8 characters"></label>
          <label>Room code<input id="class-room" name="room" type="text" minlength="4" maxlength="32" pattern="(?:[A-Za-z0-9]|-){4,32}" title="Use 4–32 letters, numbers or hyphens."
            autocomplete="off" autocapitalize="characters" spellcheck="false" aria-describedby="class-room-hint"></label>
        </div>
        <p id="class-room-hint"></p>
        <div class="class-actions">
          <button type="submit" id="class-submit" class="class-primary">Create account</button>
          <button type="button" id="class-cancel">Cancel</button>
        </div>
      </form>
    </section>
    <section class="class-member" hidden aria-label="Classroom session">
      <div class="class-bar">
        <p id="class-session" tabindex="-1"></p>
        <div class="class-actions">
          <button type="button" id="class-copy-room" hidden>Copy room code</button>
          <button type="button" id="class-logout">Sign out</button>
        </div>
      </div>
      <details id="class-room-tools" hidden>
        <summary>Room options</summary>
        <form id="class-room-pick" hidden aria-labelledby="class-room-pick-title">
          <div>
            <h3 id="class-room-pick-title">Shared room choice</h3>
            <output id="class-room-current" aria-live="polite"></output>
          </div>
          <div class="class-room-controls">
            <label for="class-room-choice">Room choice</label>
            <select id="class-room-choice" required></select>
            <button id="class-save-room-choice" type="submit">Save room choice</button>
          </div>
        </form>
        <details id="class-activity" hidden>
          <summary>Room activity <span id="class-activity-count"></span></summary>
          <p>Shared actions from the latest 60 entries, newest first. Updates automatically.</p>
          <ol id="class-activity-list"></ol>
        </details>
      </details>
    </section>
    <p id="class-status" class="class-status" role="status" aria-live="polite"></p>`;

  const el = selector => shell.querySelector(selector);
  const entry = el('.class-entry');
  const member = el('.class-member');
  const form = el('#class-form');
  const demoButton = el('#class-demo');
  const registerButton = el('#class-open-register');
  const loginButton = el('#class-open-login');
  const retryButton = el('#class-retry');
  const submitButton = el('#class-submit');
  const signoutButton = el('#class-logout');
  const copyRoomButton = el('#class-copy-room');
  const roomTools = el('#class-room-tools');
  const activity = el('#class-activity');
  const pickForm = el('#class-room-pick');
  const pickSelect = el('#class-room-choice');
  const pickSubmit = el('#class-save-room-choice');
  const pickOutput = el('#class-room-current');
  const roomHeading = document.querySelector('meta[name="classroom-room-heading"]')?.content;
  if (roomHeading) el('#class-room-pick-title').textContent = roomHeading;
  let pickOptionsKey = '';
  let savedPickValue = '';
  let draftPick = false;
  let savingPick = false;
  const status = el('#class-status');
  const demoKey = 'classroom-practice:' + document.title;

  let hosting = '';
  let account = null;
  let demoState = null;
  let inDemo = false;
  let formMode = 'register';
  let generation = 0;
  let pending = Promise.resolve();
  let refreshPending = false;
  let viewKey = '';
  let activityKey = '';
  let activeActions = 0;
  let lastView;
  let authBusy = false;

  function message(text = '', error = false) {
    status.textContent = text;
    status.classList.toggle('class-error', error);
  }

  function storedDemo() {
    try { return JSON.parse(sessionStorage.getItem(demoKey)); }
    catch { return null; }
  }

  function rememberDemo(state) {
    try {
      if (state == null) sessionStorage.removeItem(demoKey);
      else sessionStorage.setItem(demoKey, JSON.stringify(state));
    } catch {
      if (state != null) message('Browser storage is full or unavailable. Keep this tab open to continue.');
    }
  }

  function syncControls() {
    demoButton.disabled = authBusy || !hosting;
    registerButton.disabled = authBusy;
    loginButton.disabled = authBusy;
    submitButton.disabled = authBusy;
    signoutButton.disabled = authBusy;
    retryButton.disabled = authBusy;
  }

  function signedOut() {
    const previous = account;
    account = null;
    inDemo = false;
    demoState = null;
    lastView = undefined;
    viewKey = '';
    activityKey = '';
    app.hidden = true;
    member.hidden = true;
    entry.hidden = false;
    form.hidden = true;
    roomTools.open = false;
    roomTools.hidden = true;
    activity.open = false;
    activity.hidden = true;
    pickForm.hidden = true;
    pickOptionsKey = '';
    savedPickValue = '';
    draftPick = false;
    renderActivity(el('#class-activity-list'), []);
    registerButton.hidden = loginButton.hidden = !hosting || hosting === 'preview';
    retryButton.hidden = Boolean(hosting);
    el('#class-intro-copy').textContent = hosting === 'preview'
      ? 'Try the app privately in this tab. Shared workspaces become available when a database is connected.'
      : hosting
        ? 'Try a private demo, or use a class account to keep your work and share room activity.'
        : 'The classroom service could not be reached.';
    syncControls();
    if (previous) document.dispatchEvent(new CustomEvent('classroom:signout', {bubbles:true}));
  }

  function showRoomPick(result, newIdentity) {
    const options = result.roomOptions || [];
    pickForm.hidden = inDemo || !options.length;
    if (pickForm.hidden) return;
    const optionKey = JSON.stringify(options);
    if (newIdentity || optionKey !== pickOptionsKey) {
      pickSelect.replaceChildren(new Option('Choose an option', ''));
      for (const value of options) pickSelect.add(new Option(value, value));
      pickOptionsKey = optionKey;
      draftPick = false;
    }
    const current = result.roomPick;
    savedPickValue = current?.value || '';
    if (!draftPick) pickSelect.value = savedPickValue;
    const label = current
      ? current.value + ' · ' + current.alias + ' · ' + displayTime(current.at)
      : 'Your room has not set a choice yet.';
    if (label !== pickOutput.textContent) pickOutput.textContent = label;
    pickSubmit.disabled = savingPick || !pickSelect.value;
  }

  function present(result, demo = false) {
    if (!result.user) {
      signedOut();
      return;
    }
    const newIdentity = account?.alias !== result.user.alias || account?.room !== result.user.room || inDemo !== demo;
    if (account && newIdentity) {
      // Another tab may have changed the session since the last poll.
      // Reset the previous learner's drafts before rendering this learner's view.
      signedOut();
      message();
    }
    account = result.user;
    inDemo = demo;
    if (demo) {
      demoState = result.demoState;
      rememberDemo(demoState);
    }
    entry.hidden = true;
    member.hidden = false;
    app.hidden = false;
    roomTools.hidden = demo;
    activity.hidden = demo;
    copyRoomButton.hidden = demo;
    signoutButton.textContent = demo ? 'End demo' : 'Sign out';
    el('#class-session').textContent = demo
      ? 'Private demo · saved in this tab; ending the demo clears it.'
      : account.alias + ' · Room ' + account.room;
    showRoomPick(result, newIdentity);
    const rows = result.activity || [];
    const newActivityKey = JSON.stringify(rows);
    if (!demo && (newIdentity || activityKey !== newActivityKey)) {
      renderActivity(el('#class-activity-list'), rows);
      el('#class-activity-count').textContent = '(' + rows.length + ')';
      activityKey = newActivityKey;
    }
    const nextKey = JSON.stringify(result.view);
    lastView = result.view;
    if (newIdentity || nextKey !== viewKey) {
      const focused = document.activeElement;
      const focusedId = app.contains(focused) && focused.id;
      render(lastView);
      // A track may redraw an action after a vote. Keep the keyboard on that action.
      if (focusedId && !focused.isConnected) {
        const replacement = document.getElementById(focusedId);
        if (replacement && app.contains(replacement)) replacement.focus({preventScroll:true});
      }
      viewKey = nextKey;
      document.dispatchEvent(new CustomEvent('classroom:view', {
        bubbles: true, detail: {user: account, view: lastView, act, refresh}
      }));
    }
  }

  async function restore() {
    const result = await request();
    hosting = result.mode || 'local';
    if (result.user) {
      rememberDemo(null);
      present(result);
    } else {
      const prior = storedDemo();
      if (prior != null) {
        try {
          present(await request({op: 'demo', state: prior}), true);
          return;
        } catch {
          rememberDemo(null);
          message('The previous practice session could not be reopened. Start a fresh demo.');
        }
      }
      signedOut();
    }
  }

  async function start() {
    authBusy = true;
    syncControls();
    message();
    try { await restore(); }
    catch (error) {
      hosting = '';
      signedOut();
      message(error.message, true);
    } finally { authBusy = false; syncControls(); }
  }

  async function refresh() {
    if (!account || refreshPending || activeActions || authBusy) return lastView;
    const original = generation;
    refreshPending = true;
    try {
      const result = inDemo ? await request({op:'demo', state:demoState}) : await request();
      if (original === generation && !activeActions && !authBusy) present(result, inDemo);
      return lastView;
    } finally { refreshPending = false; }
  }

  // A pending action must finish before the next captures the new private-demo state.
  function act(action, input = {}) {
    if (!account || authBusy) return Promise.reject(new Error('Open a workspace first.'));
    const session = account;
    const requestId = crypto.randomUUID();
    generation++;
    activeActions++;
    const operation = pending.then(async () => {
      if (!account || account.alias !== session.alias || account.room !== session.room) {
        throw new Error('The classroom session changed. Reopen your workspace.');
      }
      const body = inDemo
        ? {op:'demo', state:demoState, action, input, requestId}
        : {op:'act', action, input, requestId};
      const result = await request(body);
      present(result, inDemo);
      return lastView;
    }).catch(error => { message(error.message, true); throw error; })
      .finally(() => { activeActions--; });
    pending = operation.catch(() => undefined);
    return operation;
  }

  function openForm(mode) {
    formMode = mode;
    form.hidden = false;
    const creating = mode === 'register';
    el('#class-form-title').textContent = creating ? 'Create a classroom account' : 'Sign in to your room';
    submitButton.textContent = creating ? 'Create account' : 'Sign in';
    el('#class-password').autocomplete = creating ? 'new-password' : 'current-password';
    el('#class-room').required = !creating;
    el('#class-room').placeholder = creating ? 'Partner’s code or leave blank' : 'Your saved room code';
    el('#class-room-hint').textContent = creating
      ? 'Use a made-up alias and a classroom-only password. Enter your partner’s room code to join them. Leave it blank to create a new room.'
      : 'Use the same room code, alias and classroom password you registered with.';
    registerButton.setAttribute('aria-expanded', String(creating));
    loginButton.setAttribute('aria-expanded', String(!creating));
    message();
    el('#class-alias').focus();
  }

  async function authenticate(operation) {
    if (authBusy) return;
    authBusy = true;
    syncControls();
    generation++;
    message();
    try { await pending; await operation(); }
    catch (error) { message(error.message, true); }
    finally { authBusy = false; syncControls(); }
  }

  demoButton.addEventListener('click', () => authenticate(async () => {
    present(await request({op:'demo'}), true);
    el('#class-session').focus({preventScroll:true});
  }));
  retryButton.addEventListener('click', start);
  registerButton.addEventListener('click', () => openForm('register'));
  loginButton.addEventListener('click', () => openForm('login'));
  el('#class-cancel').addEventListener('click', () => {
    form.hidden = true;
    registerButton.setAttribute('aria-expanded', 'false');
    loginButton.setAttribute('aria-expanded', 'false');
    (formMode === 'register' ? registerButton : loginButton).focus();
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    authenticate(async () => {
      const roomField = el('#class-room');
      if (!roomField.value.trim() && formMode === 'register') roomField.value = newRoom();
      const result = await request({
        op: formMode, alias: el('#class-alias').value.trim(),
        password: el('#class-password').value, room: roomField.value.trim().toUpperCase()
      });
      form.reset();
      rememberDemo(null);
      present(result);
      el('#class-session').focus({preventScroll:true});
    });
  });
  pickSelect.addEventListener('change', () => {
    draftPick = pickSelect.value !== savedPickValue;
    pickSubmit.disabled = savingPick || !pickSelect.value;
  });
  pickForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (!pickSelect.value || savingPick) return;
    savingPick = true;
    pickSubmit.disabled = true;
    pickSelect.disabled = true;
    try {
      await act('room.pick', {value: pickSelect.value});
      draftPick = false;
      pickSelect.value = savedPickValue;
    } catch { /* act displays the server's error. Keep the draft available to retry. */ }
    finally {
      savingPick = false;
      pickSelect.disabled = false;
      pickSubmit.disabled = !pickSelect.value;
    }
  });
  copyRoomButton.addEventListener('click', async () => {
    if (!account) return;
    try {
      await navigator.clipboard.writeText(account.room);
      message('Room code copied. Share it with your project partners.');
    } catch { message('Your room code is ' + account.room + '.'); }
  });
  signoutButton.addEventListener('click', () => authenticate(async () => {
    if (!inDemo) await request({op:'logout'});
    rememberDemo(null);
    signedOut();
    demoButton.focus();
  }));

  function poll() {
    if (!inDemo && account && !document.hidden) {
      const offline = 'Room updates paused while the connection is unavailable.';
      refresh().then(() => { if (status.textContent === offline) message(); })
        .catch(() => message(offline));
    }
  }
  window.setInterval(poll, 2500);
  document.addEventListener('visibilitychange', poll);
  window.addEventListener('focus', poll);
  start();
  return {act, refresh};
}
