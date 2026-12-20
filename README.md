# Palabra Practice

Spanish flashcard practice. The site files are in `dist/`; serve that directory with any static web server.

Example: `python3 -m http.server 8000 --directory dist`

The GitHub repository is a copy of the Sites project. Changes here do not automatically update the existing Sites deployment.

Lesson practice is split into vocabulary and standalone verb forms. Select a lesson and start a vocabulary group to save that lesson and range in this browser; it will be restored on your next visit. Progress is local to the browser and can be lost if site data is cleared. Verb classification uses a curated list of forms in `practice.js`.

## Practice features

- **Fair word order:** each group is dealt like a shuffled deck, so every word appears once before any word repeats. A missed word comes back a few cards later.
- **Review mix:** when a group starts after word 1, about 40% extra cards are earlier words from the same lesson, weakest first (missed most, answered right least). Turn it off with "Mix in earlier words" in the setup panel.
- **Hints:** "Show a letter" reveals the answer one letter at a time (articles are shown for free). "Show example" shows the lesson's example sentence; when the answer is Spanish, the word is blanked out.
- **Study words:** opens automatically when a new group starts and lists each word with its translation, a short explanation (noun gender and number, verb group, reflexive verbs, adjective endings) and an example sentence.

Per-word results are saved in this browser under `palabra-word-stats`.
