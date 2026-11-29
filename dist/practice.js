const sample = [
  ['hola', 'hello / hi'], ['gracias', 'thank you / thanks'], ['por favor', 'please'],
  ['despacio', 'slowly'], ['hablar', 'to speak / speak'], ['más', 'more'],
  ['¿cómo?', 'how'], ['esto', 'this'], ['de dónde eres', 'where are you from'],
  ['mucho gusto', 'nice to meet you'],
];
const $ = id => document.getElementById(id);

function readSetting(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}

const savedPairs = readSetting('palabra-pairs', sample);
let customPairs = Array.isArray(savedPairs) && savedPairs.length ? savedPairs : sample;
const legacyHiddenWords = readSetting('palabra-hidden-words', {});
const lessonCardSettings = readSetting('palabra-lesson-cards', {});
const savedMode = localStorage.getItem('palabra-mode');
let mode = ['es', 'en', 'mixed'].includes(savedMode) ? savedMode : 'mixed';

let activePool = 'custom';
let lessonWords = [];
let groupStart = 0;
let groupLength = customPairs.length;
let visibleWords = [];
let lessonRequest;
let current = null;
let lastPair = null;
let queue = [];
let shown = 0;
let attempts = 0;
let correct = 0;
let answered = false;

$('mode').value = mode;
const compact = window.matchMedia('(max-width: 53rem)');
$('setup').open = !compact.matches;
compact.addEventListener('change', event => { $('setup').open = !event.matches; });

function normalize(text) {
  return text.toLocaleLowerCase().trim().replace(/[¿?¡!.,…]/g, '')
    .normalize('NFD').replace(/[\u0300-\u0302\u0308]/g, '').normalize('NFC').replace(/\s+/g, ' ');
}

function keyOf(pair) {
  return JSON.stringify([pair[0], pair[1], pair[2] || '']);
}

function getGroup() {
  const source = activePool === 'custom' ? customPairs : lessonWords;
  return source.slice(groupStart, groupStart + groupLength);
}

function getLessonSettings(pair) {
  return lessonCardSettings[activePool]?.[keyOf(pair)];
}

function cardState(pair) {
  const saved = activePool === 'custom' ? pair[3] : getLessonSettings(pair)?.state;
  return saved ?? (legacyHiddenWords[activePool]?.includes(keyOf(pair)) ? 'removed' : 'active');
}

function cardText(pair) {
  const edits = activePool === 'custom' ? undefined : getLessonSettings(pair);
  return [edits?.word ?? pair[0], edits?.translation ?? pair[1]];
}

function saveCard(pair, changes) {
  if (activePool === 'custom') {
    pair[3] = changes.state ?? cardState(pair);
    pair[0] = changes.word ?? pair[0];
    pair[1] = changes.translation ?? pair[1];
    localStorage.setItem('palabra-pairs', JSON.stringify(customPairs));
    return;
  }

  const settings = lessonCardSettings[activePool] ??= {};
  const key = keyOf(pair);
  settings[key] = { ...settings[key], ...changes };
  localStorage.setItem('palabra-lesson-cards', JSON.stringify(lessonCardSettings));
}

function updateVisibleWords() {
  visibleWords = getGroup().filter(pair => cardState(pair) === 'active');
  queue = queue.filter(entry => visibleWords.includes(entry.pair));
  $('count').textContent = visibleWords.length;
  $('deckName').textContent = Array.from($('pool').options).find(option => option.value === activePool).textContent;
  $('groupRange').hidden = activePool === 'custom';
  $('groupRange').textContent = `Words ${groupStart + 1}–${groupStart + groupLength}`;
}

function pickWord() {
  const due = queue.findIndex(entry => entry.due <= shown);
  if (due >= 0) return queue.splice(due, 1)[0].pair;
  const choices = visibleWords.length > 1 ? visibleWords.filter(pair => pair !== lastPair) : visibleWords;
  return choices[Math.floor(Math.random() * choices.length)];
}

function showWord(element, value, language) {
  element.textContent = value;
  element.lang = language;
  element.classList.toggle('long-word', value.length > 22);
}

function clearAnswerError() {
  $('answerError').hidden = true;
  $('answer').removeAttribute('aria-invalid');
}

function nextWord(focus = false) {
  $('flashcard').classList.remove('is-flipped');
  delete $('flashcard').dataset.result;
  $('frontFace').removeAttribute('aria-hidden');
  $('backFace').setAttribute('aria-hidden', 'true');
  $('backWord').textContent = '';
  $('backContext').hidden = true;
  $('sparks').replaceChildren();
  $('resultActions').hidden = true;
  $('hintButton').hidden = true;
  $('hintButton').setAttribute('aria-expanded', 'false');
  $('hintButton').textContent = 'Show hint';
  $('hintContent').hidden = true;
  $('hintText').textContent = '';
  $('answer').value = '';
  clearAnswerError();
  answered = false;

  const pair = pickWord();
  $('answerForm').hidden = !pair;
  $('reveal').hidden = !pair;
  if (!pair) {
    current = null;
    $('direction').textContent = '';
    $('cardCount').textContent = '';
    $('frontLabel').textContent = 'Resume or restore a word to keep practicing.';
    showWord($('word'), 'No active words', 'en');
    $('announcement').textContent = 'No active words. Resume or restore a word to keep practicing.';
    return;
  }

  const direction = mode === 'mixed' ? (Math.random() < .5 ? 'es' : 'en') : mode;
  current = { pair, direction };
  $('hintButton').hidden = !pair[4];
  $('hintText').textContent = pair[4] || '';
  lastPair = pair;
  shown += 1;
  $('direction').textContent = direction === 'es' ? 'Spanish to English' : 'English to Spanish';
  $('cardCount').textContent = `Card ${shown}`;
  $('frontLabel').textContent = 'Translate this';
  $('answer').lang = direction === 'es' ? 'en' : 'es';
  updatePrompt();
  if (focus) $('answer').focus({ preventScroll: true });
}

function updatePrompt() {
  const { pair, direction } = current;
  const prompt = cardText(pair)[direction === 'es' ? 0 : 1].split(' / ')[0];
  showWord($('word'), prompt, direction);
  $('announcement').textContent = `${$('direction').textContent}. Card ${shown}. ${prompt}`;
}

function celebrate() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const sparks = $('sparks');
  for (let i = 0; i < 10; i += 1) {
    const spark = document.createElement('span');
    const angle = i * Math.PI / 5;
    const distance = 72 + (i % 3) * 22;
    spark.className = 'spark';
    spark.style.setProperty('--sx', `${Math.cos(angle) * distance}px`);
    spark.style.setProperty('--sy', `${Math.sin(angle) * distance}px`);
    sparks.append(spark);
  }
}

function resolveAnswer(reveal = false) {
  if (!current || answered) return;
  const input = $('answer').value.trim();
  if (!input && !reveal) {
    $('answerError').hidden = false;
    $('answer').setAttribute('aria-invalid', 'true');
    $('answer').focus();
    return;
  }

  const { pair, direction } = current;
  const target = cardText(pair)[direction === 'es' ? 1 : 0];
  const ok = !reveal && target.split('/').some(option => normalize(option) === normalize(input));
  answered = true;
  if (!reveal) attempts += 1;
  if (ok) {
    correct += 1;
    queue = queue.filter(entry => entry.pair !== pair);
  } else {
    queue = queue.filter(entry => entry.pair !== pair);
    queue.push({ pair, due: shown + Math.min(2, Math.max(0, visibleWords.length - 1)) });
  }

  const feedback = ok ? 'Correct' : reveal ? 'Answer revealed' : 'Try this translation';
  $('attempts').textContent = attempts;
  $('correct').textContent = correct;
  $('backLabel').textContent = feedback;
  $('backDirection').textContent = $('direction').textContent;
  $('backNumber').textContent = $('cardCount').textContent;
  showWord($('backWord'), target, direction === 'es' ? 'en' : 'es');
  $('backContext').textContent = pair[2] || '';
  $('backContext').hidden = !pair[2];
  $('frontFace').setAttribute('aria-hidden', 'true');
  $('backFace').removeAttribute('aria-hidden');
  $('flashcard').dataset.result = ok ? 'correct' : reveal ? 'revealed' : 'wrong';
  $('flashcard').classList.add('is-flipped');
  if (ok) celebrate();

  $('yourAnswer').hidden = ok || reveal;
  $('yourAnswer').textContent = `You typed “${input}”`;
  $('answerForm').hidden = true;
  $('reveal').hidden = true;
  $('hintButton').hidden = true;
  $('hintContent').hidden = true;
  $('resultActions').hidden = false;
  $('announcement').textContent = `${feedback}. ${target}${pair[2] ? '. ' + pair[2] : ''}`;
  $('next').focus({ preventScroll: true });
}

function resetSession() {
  queue = [];
  lastPair = null;
  shown = attempts = correct = 0;
  $('attempts').textContent = '0';
  $('correct').textContent = '0';
  nextWord();
}

function applyGroup(start, length) {
  groupStart = start;
  groupLength = length;
  updateVisibleWords();
  resetSession();
}

function useCustomList() {
  activePool = 'custom';
  $('pool').value = 'custom';
  $('lessonOptions').hidden = true;
  applyGroup(0, customPairs.length);
}

function showPoolStatus(message) {
  $('poolStatus').textContent = message;
  $('poolStatus').hidden = !message;
}

$('pool').addEventListener('change', async event => {
  const chosen = event.target.value;
  lessonRequest?.abort();
  showPoolStatus('');
  $('startLesson').disabled = $('manageWords').disabled = false;
  if (chosen === 'custom') {
    useCustomList();
    return;
  }

  const request = new AbortController();
  lessonRequest = request;
  showPoolStatus('Loading lesson…');
  $('startLesson').disabled = $('manageWords').disabled = true;
  try {
    const response = await fetch(`./lessons/${chosen}.json`, { signal: request.signal });
    if (!response.ok) throw new Error('Lesson unavailable');
    const lesson = await response.json();
    if (request.signal.aborted) return;
    lessonWords = lesson.words.map(word => [word.word, word.translation, word.context || '', undefined, word.hint || '']);
    activePool = chosen;
    $('startAt').max = $('groupSize').max = lessonWords.length;
    $('startAt').value = 1;
    $('groupSize').value = Math.min(10, lessonWords.length);
    $('poolInfo').classList.remove('error');
    $('poolInfo').textContent = `${lessonWords.length} words and phrases in this lesson.`;
    $('lessonOptions').hidden = false;
    showPoolStatus('');
    applyGroup(0, Number($('groupSize').value));
  } catch {
    if (request.signal.aborted) return;
    $('pool').value = activePool;
    showPoolStatus('The lesson could not load. Select it again to retry.');
  } finally {
    if (lessonRequest === request) {
      lessonRequest = undefined;
      $('startLesson').disabled = $('manageWords').disabled = false;
    }
  }
});

$('lessonOptions').addEventListener('submit', event => {
  event.preventDefault();
  const start = $('startAt').valueAsNumber;
  const size = $('groupSize').valueAsNumber;
  if (!Number.isInteger(start) || !Number.isInteger(size) || start < 1 || size < 1 || start + size - 1 > lessonWords.length) {
    $('poolInfo').textContent = `Choose a range within words 1–${lessonWords.length}.`;
    $('poolInfo').classList.add('error');
    return;
  }

  $('poolInfo').classList.remove('error');
  $('poolInfo').textContent = `${lessonWords.length} words and phrases in this lesson.`;
  applyGroup(start - 1, size);
  if (compact.matches) $('setup').open = false;
  if (!$('answerForm').hidden) $('answer').focus({ preventScroll: true });
  else $('manageWords').focus({ preventScroll: true });
});

$('mode').addEventListener('change', event => {
  mode = event.target.value;
  localStorage.setItem('palabra-mode', mode);
  queue = [];
  nextWord();
});

$('answerForm').addEventListener('submit', event => {
  event.preventDefault();
  resolveAnswer();
});
$('answer').addEventListener('input', clearAnswerError);
$('reveal').addEventListener('click', () => resolveAnswer(true));
$('next').addEventListener('click', () => nextWord(true));

function updateWordsStatus() {
  let paused = 0;
  let removed = 0;
  for (const pair of getGroup()) {
    const state = cardState(pair);
    if (state === 'paused') paused += 1;
    if (state === 'removed') removed += 1;
  }
  $('wordsStatus').textContent = `${visibleWords.length} active · ${paused} paused · ${removed} removed`;
}

function wordAction(style) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `button ${style}`;
  return button;
}

function labelWordAction(button, label, word) {
  button.textContent = label;
  button.setAttribute('aria-label', `${label} ${word}`);
}

function renderWordRow(pair) {
  const row = document.createElement('li');
  row.className = 'word-item';
  const display = document.createElement('div');
  display.className = 'word-row';
  const copy = document.createElement('div');
  copy.className = 'word-copy';
  const word = document.createElement('strong');
  word.lang = 'es';
  const translation = document.createElement('span');
  translation.className = 'word-translation';
  const status = document.createElement('span');
  status.className = 'word-state';
  copy.append(word, translation, status);

  const actions = document.createElement('div');
  actions.className = 'word-actions';
  const edit = wordAction('quiet');
  const pause = wordAction('quiet');
  const remove = wordAction('text-button');
  actions.append(edit, pause, remove);
  display.append(copy, actions);
  row.append(display);

  function refreshRow() {
    const state = cardState(pair);
    [word.textContent, translation.textContent] = cardText(pair);
    row.dataset.state = state;
    status.hidden = state === 'active';
    status.textContent = state === 'paused' ? 'Paused' : 'Removed';
    pause.hidden = state === 'removed';
    labelWordAction(edit, 'Edit', word.textContent);
    labelWordAction(pause, state === 'paused' ? 'Resume' : 'Pause', word.textContent);
    labelWordAction(remove, state === 'removed' ? 'Restore' : 'Remove', word.textContent);
  }

  function setState(state) {
    saveCard(pair, { state });
    updateVisibleWords();
    if (!current || !visibleWords.includes(current.pair)) nextWord();
    refreshRow();
    updateWordsStatus();
  }

  pause.addEventListener('click', () => setState(cardState(pair) === 'paused' ? 'active' : 'paused'));
  remove.addEventListener('click', () => setState(cardState(pair) === 'removed' ? 'active' : 'removed'));

  edit.addEventListener('click', () => {
    const form = $('wordEditor').content.firstElementChild.cloneNode(true);
    const wordInput = form.elements.namedItem('word');
    const translationInput = form.elements.namedItem('translation');
    const error = form.querySelector('.error');
    [wordInput.value, translationInput.value] = cardText(pair);
    display.hidden = true;
    row.append(form);
    wordInput.focus();

    function closeEditor() {
      form.remove();
      display.hidden = false;
      edit.focus();
    }

    form.querySelector('button[type=button]').addEventListener('click', closeEditor);
    form.addEventListener('keydown', event => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      closeEditor();
    });
    form.addEventListener('submit', event => {
      event.preventDefault();
      const updatedWord = wordInput.value.trim();
      const updatedTranslation = translationInput.value.trim();
      if (!updatedWord || !updatedTranslation || /[=|]/.test(updatedWord) || updatedTranslation.includes('|')) {
        error.textContent = 'Enter both fields. Avoid = and | in the Spanish word and | in the translation.';
        error.hidden = false;
        return;
      }

      saveCard(pair, { word: updatedWord, translation: updatedTranslation });
      refreshRow();
      if (current?.pair === pair && !answered) updatePrompt();
      closeEditor();
      $('wordEditStatus').textContent = `Saved changes to ${updatedWord}.`;
    });
  });

  refreshRow();
  return row;
}

function renderWords() {
  $('wordEditStatus').textContent = '';
  updateWordsStatus();
  $('wordsList').replaceChildren(...getGroup().map(renderWordRow));
}

$('manageWords').addEventListener('click', () => {
  renderWords();
  $('wordsModal').showModal();
});
$('wordsClose').addEventListener('click', () => $('wordsModal').close());

$('edit').addEventListener('click', () => {
  $('list').value = customPairs.map(([word, translation, context]) =>
    `${word} = ${translation}${context ? ' | ' + context : ''}`
  ).join('\n');
  $('error').hidden = $('importStatus').hidden = true;
  $('jsonFile').value = '';
  $('modal').showModal();
});
$('cancel').addEventListener('click', () => $('modal').close());

function editorError(message) {
  $('error').textContent = message;
  $('error').hidden = false;
}

$('jsonFile').addEventListener('change', async event => {
  const input = event.target;
  const file = input.files[0];
  if (!file) return;
  $('importStatus').hidden = $('error').hidden = true;

  try {
    const data = JSON.parse(await file.text());
    const records = Array.isArray(data) ? data : data?.words;
    if (!Array.isArray(records) || !records.length) throw new Error('Use a non-empty array of words.');
    const lines = records.map((item, index) => {
      if (!item || typeof item.word !== 'string' || !item.word.trim() ||
          typeof item.translation !== 'string' || !item.translation.trim()) {
        throw new Error(`Item ${index + 1} needs a word and translation as text.`);
      }
      if (item.context != null && typeof item.context !== 'string') {
        throw new Error(`Context for item ${index + 1} must be text.`);
      }
      if (/[\n\r=|]/.test(item.word) || /[\n\r|]/.test(item.translation) || /[\n\r]/.test(item.context || '')) {
        throw new Error(`Item ${index + 1} contains unsupported line breaks or separators.`);
      }
      return `${item.word.trim()} = ${item.translation.trim()}${item.context?.trim() ? ' | ' + item.context.trim() : ''}`;
    });
    $('list').value = lines.join('\n');
    $('importStatus').textContent = `${lines.length} ${lines.length === 1 ? 'word' : 'words'} loaded. Select Save & start to use this list.`;
    $('importStatus').hidden = false;
  } catch (error) {
    editorError(error instanceof SyntaxError ? 'This file is not valid JSON.' : error.message);
  } finally {
    input.value = '';
  }
});

$('save').addEventListener('click', () => {
  const lines = $('list').value.split('\n').map(line => line.trim()).filter(Boolean);
  const parsed = [];
  for (const [index, line] of lines.entries()) {
    const divider = line.indexOf('=');
    const word = line.slice(0, divider).trim();
    const [translation, ...context] = line.slice(divider + 1).split('|');
    if (divider < 0 || !word || !translation.trim()) {
      editorError(`Check line ${index + 1}. Enter a Spanish word and its English translation separated by =.`);
      return;
    }
    parsed.push([word, translation.trim(), context.join('|').trim()]);
  }
  if (!parsed.length) {
    editorError('Add at least one word pair to start.');
    return;
  }

  // Carry per-card states through bulk saves for entries whose text is unchanged.
  const previousByText = new Map();
  for (const pair of customPairs) {
    const key = keyOf(pair);
    if (!previousByText.has(key)) previousByText.set(key, []);
    previousByText.get(key).push(pair[3]);
  }
  for (const pair of parsed) {
    const state = previousByText.get(keyOf(pair))?.shift();
    if (state) pair[3] = state;
  }
  customPairs = parsed;
  localStorage.setItem('palabra-pairs', JSON.stringify(customPairs));
  lessonRequest?.abort();
  showPoolStatus('');
  useCustomList();
  $('modal').close();
  if (compact.matches) $('setup').open = false;
  if (!$('answerForm').hidden) $('answer').focus({ preventScroll: true });
  else $('manageWords').focus({ preventScroll: true });
});

updateVisibleWords();
nextWord();

$('hintButton').addEventListener('click', () => {
  const open = $('hintContent').hidden;
  $('hintContent').hidden = !open;
  $('hintButton').setAttribute('aria-expanded', String(open));
  $('hintButton').textContent = open ? 'Hide hint' : 'Show hint';
});
