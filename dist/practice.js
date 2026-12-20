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

// Standalone verb forms are separated explicitly so nouns such as “trabajo”
// remain vocabulary even when they can also be a verb form.
const verbForms = new Set(`llamarse|me llamo|te llamas|apellidarse|me apellido|te apellidas|repetir|deletrear|escucha|lee|escribe|repite|pregunta|mira|marca|subraya|observa|habla|presentarse|despedirse|ser|soy|eres|es|hablar|hablo|hablas|se habla|sé|se dice…|trabajar|trabajas|trabaja|estudiar|estudias|estudia|vivir|vivo|vives|vive|tener|tengo|tienes|tiene|estás|está|mire|se llama|tenemos|tenéis|hay|quiero|quería|comprar|cuesta|cuestan|abre|cierra|llueve|nieva|levantarse|me levanto|ducharse|me ducho|lavarse|desayunar|comer|como|cenar|ceno|terminar|volver|acostarse|me acuesto|leer|salir|hacer|hago|pasear|cocinar|esquiar|descansar|nos levantamos|nos acostamos|comemos|cenamos|paseamos|salimos|vamos|leemos|hacemos|ganar|conducir|ir|venir|tardar|saber|sabes|no sé|conocer|conozco|conoces|no conozco|nadar|cantar|pintar|bailar|viajar|creer|tomar|quedar|estar|hice|hiciste|hizo|hicimos|vine|viniste|vino|vinimos|fui|fuiste|fue|fuimos|estuve|estuviste|estuvo|estuvimos|tomé|volví|volviste|salí|saliste|me acosté|me levanté|conocí|bailamos|paseó|vio|comió|utilizó|envió|se acostó|gustar|encantar|viajar|correr|escribir|escuchar|me gusta|me gustan|no me gusta|no me gustan|me encanta|le gusta|nos gusta|correr|escribir|escuchar`.split('|'));
let section = 'vocabulary';
let savedProgress = readSetting('palabra-vocabulary-progress', null);
let restoringProgress = false;
let activePool = 'custom';
let lessonWords = [];
let groupStart = 0;
let groupLength = customPairs.length;
let visibleWords = [];
let lessonRequest;
let current = null;
let lastPair = null;
let queue = [];
let deck = [];
let reviewPool = [];
const reviewCards = new Set();
const wordStats = readSetting('palabra-word-stats', {});
let letterLevel = 0;
let shown = 0;
let attempts = 0;
let correct = 0;
let answered = false;

$('mode').value = mode;
$('reviewMix').checked = readSetting('palabra-review-mix', true) !== false;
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

function isVerb(pair) {
  const word = pair[0].trim().toLocaleLowerCase();
  return pair[5] ? pair[5] === 'verb' : verbForms.has(word);
}

function sourceWords() {
  return (activePool === 'custom' ? customPairs : lessonWords).filter(pair => section === 'verbs' ? isVerb(pair) : !isVerb(pair));
}

function getGroup() {
  const source = sourceWords();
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
  // Earlier words in the same lesson come back as review cards, so moving on
  // to the next group does not drop the words practised before it.
  const mixEarlier = $('reviewMix').checked && activePool !== 'custom' && groupStart > 0;
  reviewPool = mixEarlier ? sourceWords().slice(0, groupStart).filter(pair => cardState(pair) === 'active') : [];
  queue = queue.filter(entry => isPlayable(entry.pair));
  deck = deck.filter(isPlayable);
  $('count').textContent = visibleWords.length;
  $('deckName').textContent = Array.from($('pool').options).find(option => option.value === activePool).textContent;
  $('groupRange').hidden = activePool === 'custom';
  $('groupRange').textContent = groupLength ? `Words ${groupStart + 1}–${groupStart + groupLength}` : 'No words in this section';
}

function isPlayable(pair) {
  return visibleWords.includes(pair) || reviewPool.includes(pair);
}

function shuffle(items) {
  const list = [...items];
  for (let i = list.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

function statsFor(pair) {
  return wordStats[activePool]?.[keyOf(pair)] ?? { right: 0, wrong: 0 };
}

function recordResult(pair, ok) {
  const pool = wordStats[activePool] ??= {};
  const stats = pool[keyOf(pair)] ??= { right: 0, wrong: 0 };
  stats[ok ? 'right' : 'wrong'] += 1;
  localStorage.setItem('palabra-word-stats', JSON.stringify(wordStats));
}

// Deal the group like a shuffled deck: every word appears once per round
// before any word repeats. Weaker earlier words are mixed in as review cards.
function refillDeck() {
  reviewCards.clear();
  const reviewCount = reviewPool.length ? Math.min(reviewPool.length, Math.max(2, Math.round(visibleWords.length * 0.4))) : 0;
  const review = reviewPool
    .map(pair => {
      const { right, wrong } = statsFor(pair);
      return { pair, score: wrong * 2 - right + Math.random() * 1.5 };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, reviewCount)
    .map(entry => entry.pair);
  review.forEach(pair => reviewCards.add(pair));
  deck = shuffle([...visibleWords, ...review]);
  if (deck.length > 1 && deck[deck.length - 1] === lastPair) [deck[0], deck[deck.length - 1]] = [deck[deck.length - 1], deck[0]];
}

function pickWord() {
  const due = queue.findIndex(entry => entry.due <= shown);
  if (due >= 0) return queue.splice(due, 1)[0].pair;
  if (!deck.length) refillDeck();
  return deck.pop();
}

function answerOptions(pair, direction) {
  return cardText(pair)[direction === 'es' ? 1 : 0].split('/').map(option => option.trim()).filter(Boolean);
}

function renderLetterHint() {
  const answer = answerOptions(current.pair, current.direction)[0] || '';
  // A leading article (el, la, los, las) is shown for free.
  const article = current.direction === 'en' ? answer.match(/^(el|la|los|las|un|una)\s/i)?.[0] ?? '' : '';
  let letters = -article.replace(/\s/g, '').length;
  let hidden = 0;
  const shownText = Array.from(answer).map(char => {
    if (!/\p{L}/u.test(char)) return char === ' ' ? '\u2003' : char;
    letters += 1;
    if (letters <= Math.max(letterLevel, 0)) return char;
    hidden += 1;
    return '_';
  }).join(' ');
  $('letterHint').textContent = shownText;
  $('letterHint').lang = current.direction === 'es' ? 'en' : 'es';
  $('letterHint').hidden = false;
  $('letterButton').hidden = hidden === 0;
  $('letterButton').textContent = 'Show another letter';
}

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// When the answer is Spanish, hide it inside the example sentence.
function exampleText(pair, direction) {
  const sentence = pair[4] || '';
  if (direction !== 'en' || !sentence) return sentence;
  const forms = new Set();
  for (const option of cardText(pair)[0].split('/')) {
    const form = option.trim().replace(/[¿?¡!…]/g, '').trim();
    if (!form) continue;
    forms.add(form);
    forms.add(form.replace(/^(el|la|los|las|un|una)\s+/i, ''));
  }
  const pattern = [...forms].filter(Boolean).sort((a, b) => b.length - a.length).map(escapeRegExp).join('|');
  return pattern ? sentence.replace(new RegExp(`(?<!\\p{L})(?:${pattern})(?!\\p{L})`, 'giu'), '_____') : sentence;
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
  $('hintButton').textContent = 'Show example';
  $('hintContent').hidden = true;
  $('hintText').textContent = '';
  letterLevel = 0;
  $('letterHint').hidden = true;
  $('letterHint').textContent = '';
  $('letterButton').textContent = 'Show a letter';
  $('reviewBadge').hidden = true;
  $('answer').value = '';
  clearAnswerError();
  answered = false;

  const pair = pickWord();
  $('answerForm').hidden = !pair;
  $('reveal').hidden = !pair;
  $('letterButton').hidden = !pair;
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
  $('hintText').textContent = exampleText(pair, direction);
  $('reviewBadge').hidden = !reviewCards.has(pair);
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
  recordResult(pair, ok);
  if (ok) {
    correct += 1;
    queue = queue.filter(entry => entry.pair !== pair);
  } else {
    // Put a missed word back a few cards later in this round, instead of
    // looping it, so the rest of the group still comes up.
    queue = queue.filter(entry => entry.pair !== pair);
    deck = deck.filter(entry => entry !== pair);
    deck.splice(Math.max(0, deck.length - 3), 0, pair);
  }

  const feedback = ok ? 'Correct' : reveal ? 'Answer revealed' : 'Try this translation';
  $('attempts').textContent = attempts;
  $('correct').textContent = correct;
  $('backLabel').textContent = feedback;
  $('backDirection').textContent = $('direction').textContent;
  $('backNumber').textContent = $('cardCount').textContent;
  showWord($('backWord'), target, direction === 'es' ? 'en' : 'es');
  $('backContext').textContent = pair[2] || pair[4] || '';
  $('backContext').hidden = !(pair[2] || pair[4]);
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
  $('letterButton').hidden = true;
  $('letterHint').hidden = true;
  $('resultActions').hidden = false;
  $('announcement').textContent = `${feedback}. ${target}${pair[2] ? '. ' + pair[2] : ''}`;
  $('next').focus({ preventScroll: true });
}

function resetSession() {
  queue = [];
  deck = [];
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
  if (section === 'vocabulary' && activePool !== 'custom' && !restoringProgress) {
    localStorage.setItem('palabra-vocabulary-progress', JSON.stringify({ pool: activePool, start, length }));
  }
  $('savedProgress').textContent = !length ? 'No words in this section. Choose another lesson.' : section === 'verbs' ? 'Practice verb forms from the selected list.' : activePool === 'custom' ? 'Choose a lesson to save your vocabulary position.' : `Saved in this browser: ${$('deckName').textContent}, words ${start + 1}–${start + length}.`;
}

function useCustomList() {
  activePool = 'custom';
  $('pool').value = 'custom';
  $('lessonOptions').hidden = true;
  applyGroup(0, sourceWords().length);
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
  $('studyWords').hidden = chosen === 'custom';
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
    lessonWords = lesson.words.map(word => [word.word, word.translation, word.context || '', undefined, word.hint || '', word.type]);
    activePool = chosen;
    const total = sourceWords().length;
    const resume = restoringProgress && savedProgress?.pool === chosen;
    const start = resume ? Math.min(Math.max(0, savedProgress.start || 0), Math.max(0, total - 1)) : 0;
    const size = Math.min(resume ? (savedProgress.length || 10) : 10, total - start);
    $('startAt').max = $('groupSize').max = total;
    $('startAt').value = start + 1;
    $('groupSize').value = size;
    $('poolInfo').classList.remove('error');
    $('poolInfo').textContent = `${sourceWords().length} ${section === 'verbs' ? 'verbs' : 'words'} in this lesson.`;
    $('lessonOptions').hidden = total === 0;
    showPoolStatus('');
    const userChoice = !restoringProgress;
    applyGroup(start, size);
    restoringProgress = false;
    if (userChoice) openStudy();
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
  if (!Number.isInteger(start) || !Number.isInteger(size) || start < 1 || size < 1 || start + size - 1 > sourceWords().length) {
    $('poolInfo').textContent = `Choose a range within words 1–${sourceWords().length}.`;
    $('poolInfo').classList.add('error');
    return;
  }

  $('poolInfo').classList.remove('error');
  $('poolInfo').textContent = `${sourceWords().length} ${section === 'verbs' ? 'verbs' : 'words'} in this lesson.`;
  applyGroup(start - 1, size);
  if (compact.matches) $('setup').open = false;
  openStudy();
  if (!$('answerForm').hidden) $('answer').focus({ preventScroll: true });
  else $('manageWords').focus({ preventScroll: true });
});

$('mode').addEventListener('change', event => {
  mode = event.target.value;
  localStorage.setItem('palabra-mode', mode);
  queue = [];
  nextWord();
});

$('reviewMix').addEventListener('change', event => {
  localStorage.setItem('palabra-review-mix', JSON.stringify(event.target.checked));
  updateVisibleWords();
  deck = [];
});

$('letterButton').addEventListener('click', () => {
  if (!current || answered) return;
  letterLevel += 1;
  renderLetterHint();
  $('answer').focus({ preventScroll: true });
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

// A short explanation of each word, worked out from the lesson data:
// gender and number for nouns, verb group and reflexive verbs, adjective endings.
function describeWord(pair) {
  const word = cardText(pair)[0].trim();
  const lower = word.toLocaleLowerCase();
  if (isVerb(pair)) {
    const infinitive = lower.match(/^[a-záéíóúñ]+?(ar|er|ir)(se)?$/);
    if (infinitive && !lower.includes(' ')) {
      const group = `-${infinitive[1]} verb`;
      return infinitive[2]
        ? `Verb, infinitive (${group}). Reflexive: used with me, te, se… as in “me ${lower.slice(0, -2)}…”.`
        : `Verb, infinitive (${group}). This is the dictionary form: “${cardText(pair)[1].split('/')[0].trim()}”.`;
    }
    return `Verb form, already conjugated: “${cardText(pair)[1].split('/')[0].trim()}”.`;
  }
  const options = word.split('/').map(option => option.trim());
  const articles = options.map(option => option.match(/^(el|la|los|las)\s/i)?.[1].toLowerCase());
  if (articles.every(Boolean)) {
    if (options.length > 1) return 'Noun with a masculine form (el) and a feminine form (la).';
    const article = articles[0];
    const gender = article === 'el' || article === 'los' ? 'masculine' : 'feminine';
    const number = article === 'los' || article === 'las' ? 'plural' : 'singular';
    return `Noun, ${gender} ${number}: learn it with “${article}”.`;
  }
  if (options.length === 2 && /o$/.test(options[0]) && /a$/.test(options[1])) {
    return `Adjective: “${options[0]}” with masculine words, “${options[1]}” with feminine words.`;
  }
  if (/[?¿]/.test(word)) return 'Question or phrase: learn it as one piece.';
  if (word.includes(' ')) return 'Phrase: learn it as one piece.';
  return 'Word to learn as it is (it does not change form).';
}

function renderStudyItem(pair) {
  const item = document.createElement('li');
  item.className = 'study-item';
  const head = document.createElement('div');
  head.className = 'study-head';
  const word = document.createElement('strong');
  word.className = 'study-word';
  word.lang = 'es';
  const translation = document.createElement('span');
  translation.className = 'study-translation';
  [word.textContent, translation.textContent] = cardText(pair);
  head.append(word, translation);
  const kind = document.createElement('p');
  kind.className = 'study-kind';
  kind.textContent = describeWord(pair);
  item.append(head, kind);
  const example = pair[4] || pair[2];
  if (example) {
    const sentence = document.createElement('p');
    sentence.className = 'study-example';
    sentence.lang = 'es';
    sentence.textContent = example;
    item.append(sentence);
  }
  return item;
}

function openStudy() {
  if (!visibleWords.length) return;
  $('studyIntro').textContent = `${visibleWords.length} ${visibleWords.length === 1 ? 'word' : 'words'} in this group. Read each one, see what kind of word it is, and say the example out loud. Then start practising.`;
  $('studyList').replaceChildren(...visibleWords.map(renderStudyItem));
  if (!$('studyModal').open) $('studyModal').showModal();
}

$('studyWords').addEventListener('click', openStudy);
$('studyClose').addEventListener('click', () => {
  $('studyModal').close();
  if (!$('answerForm').hidden) $('answer').focus({ preventScroll: true });
});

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

$('vocabularySection').addEventListener('click', () => switchSection('vocabulary'));
$('verbsSection').addEventListener('click', () => switchSection('verbs'));
function switchSection(nextSection) {
  if (section === nextSection) return;
  section = nextSection;
  $('vocabularySection').setAttribute('aria-pressed', String(section === 'vocabulary'));
  $('verbsSection').setAttribute('aria-pressed', String(section === 'verbs'));
  const progress = readSetting('palabra-vocabulary-progress', null);
  if (section === 'vocabulary' && progress && Array.from($('pool').options).some(option => option.value === progress.pool)) {
    // Reload saved progress when returning to vocabulary.
    savedProgress = progress;
    restoringProgress = true;
    $('pool').value = progress.pool;
    $('pool').dispatchEvent(new Event('change'));
  } else if (activePool === 'custom') {
    useCustomList();
  } else {
    $('pool').dispatchEvent(new Event('change'));
  }
}

if (savedProgress && Array.from($('pool').options).some(option => option.value === savedProgress.pool)) {
  restoringProgress = true;
  $('pool').value = savedProgress.pool;
  $('pool').dispatchEvent(new Event('change'));
} else {
  $('pool').value = 'lesson-1';
  $('pool').dispatchEvent(new Event('change'));
}

$('hintButton').addEventListener('click', () => {
  const open = $('hintContent').hidden;
  $('hintContent').hidden = !open;
  $('hintButton').setAttribute('aria-expanded', String(open));
  $('hintButton').textContent = open ? 'Hide example' : 'Show example';
});
