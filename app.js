(() => {
  "use strict";

  const topics = Array.isArray(window.QA_TOPICS) ? window.QA_TOPICS : [];
  const searchInput = document.getElementById("search");
  const searchResults = document.getElementById("search-results");
  const searchResultsList = document.getElementById("search-results-list");
  const topicsRoot = document.getElementById("topics");
  const navigation = document.getElementById("navigation");
  const searchStatus = document.getElementById("search-status");
  const emptyState = document.getElementById("empty-state");
  const notesCount = document.getElementById("notes-count");
  const dataStatus = document.getElementById("data-status");
  const exportNotesButton = document.getElementById("export-notes");
  const importNotesButton = document.getElementById("import-notes-button");
  const importNotesInput = document.getElementById("import-notes");
  const brand = document.querySelector(".brand");
  const topbar = document.querySelector(".topbar");
  const sidebar = document.querySelector(".sidebar");
  const pageRegions = document.querySelectorAll(".hero, .data-tools, .content, .footer");
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const hoverNavigation = window.matchMedia("(hover: hover) and (pointer: fine)");
  const compactNavigation = window.matchMedia("(max-width: 780px)");
  const TYPING_RESET_DELAY = 10000;
  const NAVIGATION_HOVER_DELAY = 1000;
  const NOTES_STORAGE_KEY = "qa-notes:user-notes:v1";
  const KEYBOARD_LAYOUT = {};

  Object.entries({
    q: "й", w: "ц", e: "у", r: "к", t: "е", y: "н", u: "г", i: "ш", o: "щ", p: "з", "[": "х", "]": "ъ",
    a: "ф", s: "ы", d: "в", f: "а", g: "п", h: "р", j: "о", k: "л", l: "д", ";": "ж", "'": "э",
    z: "я", x: "ч", c: "с", v: "м", b: "и", n: "т", m: "ь", ",": "б", ".": "ю", "`": "ё"
  }).forEach(([english, russian]) => {
    KEYBOARD_LAYOUT[english] = russian;
    KEYBOARD_LAYOUT[russian] = english;
  });

  const navLinks = new Map();
  const cards = new Map();
  const personalNoteSections = new Map();
  let notes = {};
  let lastTypedAt = 0;
  let currentResults = [];
  let selectedResultIndex = -1;
  let contentsCloseTimer;
  let scrollTimer;
  let scrollFrameRequested = false;

  function createElement(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  }

  function createPersonalNoteSection(topic) {
    const section = createElement("section", "personal-note");
    section.setAttribute("aria-label", `Личная заметка к теме ${topic.title}`);
    section.append(createElement("span", "personal-note__label", "Моя заметка"));

    const view = createElement("div", "personal-note__view");
    const text = createElement("p", "personal-note__text");
    const viewActions = createElement("div", "personal-note__actions");
    const editButton = createElement("button", "", "Изменить");
    const deleteButton = createElement("button", "personal-note__delete", "Удалить");
    editButton.type = "button";
    deleteButton.type = "button";
    viewActions.append(editButton, deleteButton);
    view.append(text, viewActions);

    const addButton = createElement("button", "personal-note__add", "+ Добавить свою заметку");
    addButton.type = "button";

    const editor = createElement("div", "personal-note__editor");
    editor.hidden = true;
    const label = createElement("label", "sr-only", `Заметка к теме ${topic.title}`);
    const textarea = document.createElement("textarea");
    textarea.rows = 4;
    textarea.maxLength = 10000;
    textarea.placeholder = "Свой ответ, пример из проекта или важный нюанс…";
    label.htmlFor = `note-${topic.id}`;
    textarea.id = `note-${topic.id}`;
    const editorActions = createElement("div", "personal-note__actions");
    const saveButton = createElement("button", "personal-note__save", "Сохранить");
    const cancelButton = createElement("button", "", "Отмена");
    saveButton.type = "button";
    cancelButton.type = "button";
    const error = createElement("p", "personal-note__error");
    error.setAttribute("aria-live", "polite");
    editorActions.append(saveButton, cancelButton);
    editor.append(label, textarea, editorActions, error);

    function render() {
      const value = notes[topic.id] || "";
      const hasNote = Boolean(value);
      text.textContent = value;
      view.hidden = !hasNote;
      addButton.hidden = hasNote;
      editor.hidden = true;
      error.textContent = "";
    }

    function openEditor() {
      view.hidden = true;
      addButton.hidden = true;
      editor.hidden = false;
      error.textContent = "";
      textarea.value = notes[topic.id] || "";
      textarea.focus();
    }

    addButton.addEventListener("click", openEditor);
    editButton.addEventListener("click", openEditor);
    cancelButton.addEventListener("click", () => {
      render();
      (notes[topic.id] ? editButton : addButton).focus({ preventScroll: true });
    });
    saveButton.addEventListener("click", () => {
      const value = textarea.value.trim();
      if (!value) {
        error.textContent = "Введите текст заметки.";
        return;
      }

      const nextNotes = { ...notes, [topic.id]: value };
      if (!persistNotes(nextNotes)) {
        error.textContent = "Браузер не разрешил локальное сохранение.";
        return;
      }

      notes = nextNotes;
      render();
      editButton.focus({ preventScroll: true });
      refreshNotes();
      showDataStatus(`Заметка к теме «${topic.title}» сохранена.`);
    });
    deleteButton.addEventListener("click", () => {
      if (!window.confirm(`Удалить заметку к теме «${topic.title}»?`)) return;
      const nextNotes = { ...notes };
      delete nextNotes[topic.id];
      if (!persistNotes(nextNotes)) return;
      notes = nextNotes;
      render();
      addButton.focus({ preventScroll: true });
      refreshNotes();
      showDataStatus("Заметка удалена.");
    });

    section.append(view, addButton, editor);
    personalNoteSections.set(topic.id, { render });
    render();
    return section;
  }

  function normalize(value) {
    return String(value)
      .toLowerCase()
      .replace(/ё/g, "е")
      .replace(/[^a-zа-я0-9]+/gi, " ")
      .trim()
      .replace(/\s+/g, " ");
  }

  function switchKeyboardLayout(value) {
    return Array.from(String(value).toLowerCase(), (character) => KEYBOARD_LAYOUT[character] || character).join("");
  }

  function pluralize(number, forms) {
    const mod100 = number % 100;
    const mod10 = number % 10;
    if (mod100 >= 11 && mod100 <= 19) return forms[2];
    if (mod10 === 1) return forms[0];
    if (mod10 >= 2 && mod10 <= 4) return forms[1];
    return forms[2];
  }

  function renderNavigation() {
    const categories = [...new Set(topics.map((topic) => topic.category))];

    categories.forEach((category) => {
      const group = createElement("section", "nav-group");
      group.append(createElement("h2", "nav-group__title", category));
      const list = document.createElement("ul");

      topics.filter((topic) => topic.category === category).forEach((topic) => {
        const item = document.createElement("li");
        const link = createElement("a", "nav-link", topic.title);
        link.href = `#${topic.id}`;
        link.dataset.topic = topic.id;
        let hoverTimer;

        link.addEventListener("mouseenter", () => {
          if (!hoverNavigation.matches) return;
          window.clearTimeout(hoverTimer);
          hoverTimer = window.setTimeout(() => {
            window.clearTimeout(scrollTimer);
            closeContents();
            setActiveTopic(topic.id);
            scrollToTopic(topic.id);
          }, NAVIGATION_HOVER_DELAY);
        });

        link.addEventListener("mouseleave", () => window.clearTimeout(hoverTimer));
        link.addEventListener("click", () => {
          window.clearTimeout(hoverTimer);
          window.clearTimeout(scrollTimer);
          closeContents();
          setActiveTopic(topic.id);
          window.setTimeout(() => cards.get(topic.id).focus({ preventScroll: true }), 0);
        });
        item.append(link);
        list.append(item);
        navLinks.set(topic.id, link);
      });

      group.append(list);
      navigation.append(group);
    });
  }

  function renderTopics() {
    const categories = [...new Set(topics.map((topic) => topic.category))];
    let topicNumber = 0;

    categories.forEach((category) => {
      const categoryTopics = topics.filter((topic) => topic.category === category);
      const section = createElement("section", "topic-category");
      section.setAttribute("aria-labelledby", `category-${normalize(category).replace(/\s/g, "-")}`);

      const heading = createElement("div", "category-heading");
      const title = createElement("h2", "", category);
      title.id = `category-${normalize(category).replace(/\s/g, "-")}`;
      heading.append(title, createElement("span", "", `${categoryTopics.length} ${pluralize(categoryTopics.length, ["тема", "темы", "тем"])}`));
      section.append(heading);

      const list = createElement("div", "topic-list");
      categoryTopics.forEach((topic) => {
        topicNumber += 1;
        const card = createElement("article", "topic-card");
        card.id = topic.id;
        card.tabIndex = -1;
        card.setAttribute("aria-labelledby", `${topic.id}-title`);

        const header = createElement("div", "topic-card__header");
        const titleBlock = document.createElement("div");
        titleBlock.append(createElement("span", "topic-card__number", `ЗАМЕТКА ${String(topicNumber).padStart(2, "0")}`));
        const topicTitle = createElement("h3");
        topicTitle.id = `${topic.id}-title`;
        const topicLink = createElement("a", "", topic.title);
        topicLink.href = `#${topic.id}`;
        topicTitle.append(topicLink);
        titleBlock.append(topicTitle);
        header.append(titleBlock, createElement("span", "topic-card__tag", topic.category));
        card.append(header);
        card.append(createElement("p", "topic-card__summary", topic.summary));

        const points = createElement("ul", "topic-card__points");
        topic.points.forEach((point) => {
          const item = document.createElement("li");
          item.append(createElement("strong", "", `${point.title}: `));
          item.append(document.createTextNode(point.text));
          points.append(item);
        });
        card.append(points);

        if (topic.code) {
          const codeBlock = createElement("div", "code-block");
          codeBlock.append(createElement("span", "code-block__label", topic.codeLabel || "Пример"));
          const pre = document.createElement("pre");
          const code = document.createElement("code");
          code.textContent = topic.code;
          pre.append(code);
          codeBlock.append(pre);
          card.append(codeBlock);
        }

        card.append(createPersonalNoteSection(topic));
        list.append(card);
        cards.set(topic.id, card);
      });

      section.append(list);
      topicsRoot.append(section);
    });

    document.getElementById("topic-count").textContent = topics.length;
  }

  const searchIndex = new Map();

  function buildSearchIndex() {
    topics.forEach((topic) => {
      const title = normalize(topic.title);
      const category = normalize(topic.category);
      const keywords = topic.keywords.map(normalize);
      const body = normalize([
        topic.summary,
        notes[topic.id] || "",
        ...topic.points.flatMap((point) => [point.title, point.text]),
        topic.code || ""
      ].join(" "));
      const all = normalize([title, category, ...keywords, body].join(" "));
      const words = [...new Set(all.split(" "))];
      searchIndex.set(topic.id, { title, category, keywords, body, all, words });
    });
  }

  function showDataStatus(message, isError = false) {
    dataStatus.textContent = message;
    dataStatus.classList.toggle("is-error", isError);
  }

  function normalizeNotesCollection(value) {
    const sanitized = {};
    let skipped = 0;
    const topicIds = new Set(topics.map((topic) => topic.id));

    if (!value || typeof value !== "object" || Array.isArray(value)) return { notes: sanitized, skipped };

    Object.entries(value).forEach(([topicId, text]) => {
      const normalizedText = typeof text === "string" ? text.trim() : "";
      if (!topicIds.has(topicId) || !normalizedText || normalizedText.length > 10000) {
        skipped += 1;
        return;
      }
      sanitized[topicId] = normalizedText;
    });

    return { notes: sanitized, skipped };
  }

  function loadNotes() {
    try {
      const stored = localStorage.getItem(NOTES_STORAGE_KEY);
      if (!stored) return {};
      const result = normalizeNotesCollection(JSON.parse(stored));
      if (result.skipped) showDataStatus(`При чтении архива пропущено записей: ${result.skipped}.`, true);
      return result.notes;
    } catch {
      showDataStatus("Не удалось прочитать локальные заметки. Проверьте настройки хранилища браузера.", true);
      return {};
    }
  }

  function persistNotes(nextNotes) {
    try {
      localStorage.setItem(NOTES_STORAGE_KEY, JSON.stringify(nextNotes));
      return true;
    } catch {
      showDataStatus("Не удалось сохранить заметки. Разрешите локальное хранилище или экспортируйте данные.", true);
      return false;
    }
  }

  function updateNotesCount() {
    const count = Object.keys(notes).length;
    notesCount.textContent = `${count} ${pluralize(count, ["заметка", "заметки", "заметок"])}`;
  }

  function refreshNotes() {
    updateNotesCount();
    buildSearchIndex();
    if (normalize(searchInput.value)) performSearch(false);
  }

  function exportNotes() {
    try {
      const payload = {
        app: "qa-notes",
        version: 1,
        exportedAt: new Date().toISOString(),
        notes
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `qa-notes-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      const count = Object.keys(notes).length;
      showDataStatus(`Экспортировано: ${count} ${pluralize(count, ["заметка", "заметки", "заметок"])}.`);
    } catch {
      showDataStatus("Не удалось создать JSON-файл для экспорта.", true);
    }
  }

  async function importNotes(file) {
    if (!file) return;

    try {
      const payload = JSON.parse(await file.text());
      if (!payload || payload.app !== "qa-notes" || payload.version !== 1 || !payload.notes || typeof payload.notes !== "object" || Array.isArray(payload.notes)) {
        throw new Error("Invalid format");
      }

      const result = normalizeNotesCollection(payload.notes);
      const importedIds = Object.keys(result.notes);
      if (!importedIds.length) throw new Error("Empty notes");

      const conflicts = importedIds.filter((topicId) => notes[topicId] && notes[topicId] !== result.notes[topicId]);
      if (conflicts.length && !window.confirm(`Импорт заменит существующие заметки для ${conflicts.length} ${pluralize(conflicts.length, ["темы", "тем", "тем"])}. Продолжить?`)) {
        showDataStatus("Импорт отменён, текущие заметки не изменены.");
        return;
      }

      const nextNotes = { ...notes, ...result.notes };
      if (!persistNotes(nextNotes)) return;
      notes = nextNotes;
      personalNoteSections.forEach((section) => section.render());
      refreshNotes();
      showDataStatus(`Импортировано: ${importedIds.length} ${pluralize(importedIds.length, ["заметка", "заметки", "заметок"])}.${result.skipped ? ` Пропущено записей: ${result.skipped}.` : ""}`);
    } catch {
      showDataStatus("Не удалось импортировать файл. Нужен JSON из экспорта QA Notes с хотя бы одной корректной заметкой.", true);
    } finally {
      importNotesInput.value = "";
    }
  }

  function getStem(word) {
    if (word.length < 6) return word;
    return word.slice(0, Math.max(5, Math.floor(word.length * 0.75)));
  }

  function editDistance(first, second, maximum) {
    if (Math.abs(first.length - second.length) > maximum) return maximum + 1;

    let previous = Array.from({ length: second.length + 1 }, (_, index) => index);

    for (let firstIndex = 1; firstIndex <= first.length; firstIndex += 1) {
      const current = [firstIndex];

      for (let secondIndex = 1; secondIndex <= second.length; secondIndex += 1) {
        current[secondIndex] = Math.min(
          current[secondIndex - 1] + 1,
          previous[secondIndex] + 1,
          previous[secondIndex - 1] + (first[firstIndex - 1] === second[secondIndex - 1] ? 0 : 1)
        );
      }

      previous = current;
    }

    return previous[second.length];
  }

  function getWordMatch(token, word) {
    if (!token || !word) return 0;
    if (word === token) return 60;
    if (word.includes(token)) return 45;
    if (token.length >= 4 && word.length >= 4 && token.includes(word)) return 35;
    if (token.length >= 6 && word.length >= 6 && getStem(token) === getStem(word)) return 30;

    const maximum = token.length >= 8 ? 2 : token.length >= 5 ? 1 : 0;
    if (!maximum || Math.abs(token.length - word.length) > maximum) return 0;

    const distance = editDistance(token, word, maximum);
    return distance <= maximum ? 20 - distance : 0;
  }

  function getScore(index, query) {
    if (!query) return 0;
    const tokens = query.split(" ");
    let tokenScore = 0;

    for (const token of tokens) {
      const bestMatch = Math.max(...index.words.map((word) => getWordMatch(token, word)));
      if (!bestMatch) return 0;
      tokenScore += bestMatch;
    }

    let score = tokenScore;

    if (index.title === query) score += 180;
    else if (index.title.startsWith(query)) score += 110;
    else if (index.title.includes(query)) score += 80;

    if (index.keywords.includes(query)) score += 150;
    else if (index.keywords.some((keyword) => keyword.startsWith(query))) score += 100;
    else if (index.keywords.some((keyword) => keyword.includes(query))) score += 65;

    if (index.category === query) score += 80;
    else if (index.category.includes(query)) score += 40;
    if (index.body.includes(query)) score += 25;

    tokens.forEach((token) => {
      if (index.title.includes(token)) score += 8;
      if (index.keywords.some((keyword) => keyword.includes(token))) score += 5;
    });

    return score;
  }

  function getBestQueryMatch(index, rawQuery) {
    const directQuery = normalize(rawQuery);
    const layoutQuery = normalize(switchKeyboardLayout(rawQuery));
    const directScore = getScore(index, directQuery);
    const layoutScore = layoutQuery === directQuery ? 0 : getScore(index, layoutQuery);

    if (layoutScore > directScore + 50) return { score: layoutScore, query: layoutQuery };
    return { score: directScore, query: directQuery };
  }

  function createResultSnippet(topic, query) {
    const tokens = query.split(" ");
    const fragments = [
      topic.summary,
      notes[topic.id] || "",
      ...topic.points.map((point) => `${point.title}: ${point.text}`),
      topic.code || ""
    ];
    let bestText = topic.summary;
    let bestScore = 0;

    fragments.forEach((fragment) => {
      const words = normalize(fragment).split(" ").filter(Boolean);
      if (!words.length) return;
      const score = tokens.reduce((total, token) => total + Math.max(...words.map((word) => getWordMatch(token, word))), 0);
      if (score > bestScore) {
        bestScore = score;
        bestText = fragment;
      }
    });

    const compactText = bestText.replace(/\s+/g, " ").trim();
    return compactText.length > 140 ? `${compactText.slice(0, 137).trimEnd()}…` : compactText;
  }

  function hideSearchResults() {
    searchResults.hidden = true;
    searchInput.setAttribute("aria-expanded", "false");
    searchInput.removeAttribute("aria-activedescendant");
  }

  function updateSearchSelection() {
    const options = searchResultsList.querySelectorAll(".search-result");
    options.forEach((option, index) => {
      const isSelected = index === selectedResultIndex;
      option.classList.toggle("is-selected", isSelected);
      option.setAttribute("aria-selected", String(isSelected));
      if (isSelected && !searchResults.hidden) {
        searchInput.setAttribute("aria-activedescendant", option.id);
        option.scrollIntoView({ block: "nearest" });
      }
    });
  }

  function showSearchResults() {
    if (!currentResults.length || !normalize(searchInput.value)) return;
    searchResults.hidden = false;
    searchInput.setAttribute("aria-expanded", "true");
    updateSearchSelection();
  }

  function resetSearchResults() {
    currentResults = [];
    selectedResultIndex = -1;
    searchResultsList.replaceChildren();
    hideSearchResults();
  }

  function openSearchResult(index) {
    const result = currentResults[index];
    if (!result) return;
    window.clearTimeout(scrollTimer);
    closeContents();
    hideSearchResults();
    setActiveTopic(result.topic.id);
    scrollToTopic(result.topic.id, true, true);
  }

  function renderSearchResults(results) {
    currentResults = results.slice(0, 5);
    selectedResultIndex = 0;
    searchResultsList.replaceChildren();

    currentResults.forEach((result, index) => {
      const option = createElement("div", "search-result");
      option.id = `search-result-${index}`;
      option.dataset.topic = result.topic.id;
      option.setAttribute("role", "option");
      option.addEventListener("mouseenter", () => {
        selectedResultIndex = index;
        updateSearchSelection();
      });
      option.addEventListener("click", () => openSearchResult(index));

      const header = createElement("div", "search-result__header");
      header.append(
        createElement("span", "search-result__title", result.topic.title),
        createElement("span", "search-result__category", result.topic.category)
      );
      option.append(header, createElement("p", "search-result__snippet", createResultSnippet(result.topic, result.matchedQuery)));
      searchResultsList.append(option);
    });

    showSearchResults();
  }

  function setActiveTopic(topicId) {
    navLinks.forEach((link, id) => {
      const isActive = id === topicId;
      link.classList.toggle("is-active", isActive);
      if (isActive) link.setAttribute("aria-current", "location");
      else link.removeAttribute("aria-current");
    });
  }

  function scrollToTopic(topicId, smooth = true, moveFocus = false) {
    const card = cards.get(topicId);
    if (!card) return;
    card.scrollIntoView({
      behavior: smooth && !reducedMotion.matches ? "smooth" : "auto",
      block: "start"
    });
    if (moveFocus) card.focus({ preventScroll: true });
  }

  function clearTextHighlights() {
    topicsRoot.querySelectorAll("mark.search-highlight").forEach((mark) => {
      const parent = mark.parentNode;
      mark.replaceWith(document.createTextNode(mark.textContent));
      parent.normalize();
    });
  }

  function highlightOccurrences(card, query) {
    const tokens = [...new Set(query.split(" "))];
    const walker = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
    const textNodes = [];

    while (walker.nextNode()) textNodes.push(walker.currentNode);

    textNodes.forEach((node) => {
      const text = node.nodeValue;
      const fragment = document.createDocumentFragment();
      const wordPattern = /[a-zа-яё0-9]+/gi;
      let cursor = 0;
      let wordMatch;
      let hasMatch = false;

      while ((wordMatch = wordPattern.exec(text)) !== null) {
        const originalWord = wordMatch[0];
        const normalizedWord = normalize(originalWord);
        const matchingToken = tokens.find((token) => getWordMatch(token, normalizedWord));
        if (!matchingToken) continue;

        const directIndex = normalizedWord.indexOf(matchingToken);
        const start = directIndex >= 0 ? directIndex : 0;
        const end = directIndex >= 0 ? start + matchingToken.length : originalWord.length;
        hasMatch = true;
        fragment.append(document.createTextNode(text.slice(cursor, wordMatch.index + start)));
        fragment.append(createElement("mark", "search-highlight", originalWord.slice(start, end)));
        cursor = wordMatch.index + end;
      }

      if (!hasMatch) return;
      fragment.append(document.createTextNode(text.slice(cursor)));
      node.replaceWith(fragment);
    });
  }

  function resetSearchState() {
    resetSearchResults();
    clearTextHighlights();
    cards.forEach((card) => card.classList.remove("is-best-match"));
    emptyState.hidden = true;
    searchStatus.className = "search-status";
    searchStatus.textContent = "Все темы под рукой. Для поиска просто начните печатать.";
  }

  function performSearch(shouldScroll = true) {
    window.clearTimeout(scrollTimer);
    const query = normalize(searchInput.value);
    resetSearchState();

    if (!query) return;

    const results = topics
      .map((topic, order) => {
        const match = getBestQueryMatch(searchIndex.get(topic.id), searchInput.value);
        return { topic, order, score: match.score, matchedQuery: match.query };
      })
      .filter((result) => result.score > 0)
      .sort((a, b) => b.score - a.score || a.order - b.order);

    if (results.length === 0) {
      searchStatus.classList.add("no-results");
      searchStatus.textContent = `По запросу «${searchInput.value.trim()}» ничего не найдено.`;
      emptyState.hidden = false;
      return;
    }

    renderSearchResults(results);
    results.forEach((result) => highlightOccurrences(cards.get(result.topic.id), result.matchedQuery));

    const best = results[0].topic;
    cards.get(best.id).classList.add("is-best-match");
    setActiveTopic(best.id);
    searchStatus.classList.add("has-results");
    searchStatus.textContent = `${results.length} ${pluralize(results.length, ["совпадение", "совпадения", "совпадений"])} · Лучший результат: «${best.title}»`;

    if (shouldScroll) {
      scrollTimer = window.setTimeout(() => scrollToTopic(best.id), 120);
    }
  }

  function clearSearch() {
    window.clearTimeout(scrollTimer);
    searchInput.value = "";
    lastTypedAt = 0;
    resetSearchState();
  }

  function prepareForTyping() {
    const now = Date.now();
    if (lastTypedAt && now - lastTypedAt >= TYPING_RESET_DELAY) clearSearch();
    lastTypedAt = now;
  }

  function openContents(moveFocus = false) {
    if (!compactNavigation.matches) return;
    window.clearTimeout(contentsCloseTimer);
    document.body.classList.add("is-contents-open");
    brand.setAttribute("aria-expanded", "true");
    pageRegions.forEach((region) => { region.inert = true; });
    if (moveFocus) navLinks.values().next().value.focus({ preventScroll: true });
  }

  function closeContents() {
    const wasOpen = document.body.classList.contains("is-contents-open");
    const focusWasInside = sidebar.contains(document.activeElement);
    window.clearTimeout(contentsCloseTimer);
    document.body.classList.remove("is-contents-open");
    brand.setAttribute("aria-expanded", "false");
    pageRegions.forEach((region) => { region.inert = false; });
    if (wasOpen && focusWasInside) brand.focus({ preventScroll: true });
  }

  function scheduleContentsClose() {
    window.clearTimeout(contentsCloseTimer);
    contentsCloseTimer = window.setTimeout(() => {
      if (!brand.matches(":hover") && !sidebar.matches(":hover")) closeContents();
    }, 150);
  }

  function isCardNavigationTarget(target) {
    if (!(target instanceof Element)) return false;
    if (target.closest("input, textarea, select, button, a, [contenteditable='true']")) return false;
    return Boolean(target.closest(".topic-card") || target === document.body || target === document.documentElement || target.id === "content");
  }

  function focusAdjacentCard(direction) {
    const topicIds = topics.map((topic) => topic.id);
    const currentIndex = topicIds.indexOf(document.activeElement.id);
    const nextIndex = currentIndex === -1
      ? direction > 0 ? 0 : topicIds.length - 1
      : (currentIndex + direction + topicIds.length) % topicIds.length;
    const topicId = topicIds[nextIndex];
    const card = cards.get(topicId);

    card.focus({ preventScroll: true });
    const top = window.scrollY + card.getBoundingClientRect().top - topbar.getBoundingClientRect().height;
    window.scrollTo({ top, behavior: reducedMotion.matches ? "auto" : "smooth" });
    setActiveTopic(topicId);
  }

  function isEditableTarget(target) {
    return target instanceof Element && Boolean(target.closest("input, textarea, select, [contenteditable='true']"));
  }

  function isButtonOrLink(target) {
    return target instanceof Element && Boolean(target.closest("button, a"));
  }

  brand.setAttribute("aria-controls", "navigation");
  brand.setAttribute("aria-expanded", "false");
  brand.addEventListener("mouseenter", () => {
    if (hoverNavigation.matches) openContents();
  });
  brand.addEventListener("mouseleave", scheduleContentsClose);
  brand.addEventListener("click", (event) => {
    if (!compactNavigation.matches) return;
    event.preventDefault();
    if (document.body.classList.contains("is-contents-open")) closeContents();
    else openContents(true);
  });
  sidebar.addEventListener("mouseenter", () => window.clearTimeout(contentsCloseTimer));
  sidebar.addEventListener("mouseleave", scheduleContentsClose);
  compactNavigation.addEventListener("change", closeContents);

  notes = loadNotes();
  renderNavigation();
  renderTopics();
  buildSearchIndex();
  updateNotesCount();

  exportNotesButton.addEventListener("click", exportNotes);
  importNotesButton.addEventListener("click", () => importNotesInput.click());
  importNotesInput.addEventListener("change", () => importNotes(importNotesInput.files[0]));

  searchInput.addEventListener("beforeinput", (event) => {
    if (event.inputType.startsWith("insert")) prepareForTyping();
    else lastTypedAt = Date.now();
  });

  searchInput.addEventListener("input", () => {
    if (!lastTypedAt) lastTypedAt = Date.now();
    performSearch();
  });

  searchInput.addEventListener("keydown", (event) => {
    if (!currentResults.length) return;

    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const direction = event.key === "ArrowDown" ? 1 : -1;
      selectedResultIndex = (selectedResultIndex + direction + currentResults.length) % currentResults.length;
      showSearchResults();
    } else if (event.key === "Enter") {
      event.preventDefault();
      openSearchResult(selectedResultIndex);
    }
  });

  searchInput.addEventListener("focus", showSearchResults);
  document.addEventListener("pointerdown", (event) => {
    if (event.target instanceof Element && !event.target.closest(".search")) hideSearchResults();
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Tab" && !event.ctrlKey && !event.metaKey && !event.altKey && document.body.classList.contains("is-contents-open")) {
      const focusable = [
        brand,
        searchInput,
        ...sidebar.querySelectorAll("a[href], button:not([disabled]), textarea, input, [tabindex='0']")
      ].filter((element) => element.getClientRects().length > 0);
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;

      if (!focusable.includes(active)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      } else if (event.shiftKey && active === first) {
        event.preventDefault();
        last.focus();
      }
      return;
    }

    if (event.key === "Escape") {
      closeContents();
      if (searchInput.value) {
        event.preventDefault();
        clearSearch();
      }
      return;
    }

    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || isEditableTarget(event.target)) return;

    if (event.key === "/") {
      event.preventDefault();
      return;
    }

    if (event.key === "Tab" && isCardNavigationTarget(event.target)) {
      event.preventDefault();
      focusAdjacentCard(event.shiftKey ? -1 : 1);
      return;
    }

    if (event.key === " " && isButtonOrLink(event.target)) return;

    if (event.key.length === 1) {
      event.preventDefault();
      prepareForTyping();
      searchInput.focus({ preventScroll: true });
      searchInput.value += event.key;
      searchInput.setSelectionRange(searchInput.value.length, searchInput.value.length);
      performSearch();
      return;
    }

    if (event.key === "Backspace" && searchInput.value) {
      event.preventDefault();
      searchInput.focus({ preventScroll: true });
      searchInput.value = Array.from(searchInput.value).slice(0, -1).join("");
      lastTypedAt = Date.now();
      performSearch();
    }
  });

  document.querySelectorAll("[data-query]").forEach((button) => {
    button.addEventListener("click", () => {
      searchInput.value = button.dataset.query;
      lastTypedAt = Date.now();
      searchInput.focus({ preventScroll: true });
      performSearch();
    });
  });

  document.querySelectorAll("[data-clear-search]").forEach((button) => {
    button.addEventListener("click", () => {
      clearSearch();
      searchInput.focus({ preventScroll: true });
    });
  });

  function updateActiveFromScroll() {
    scrollFrameRequested = false;
    const marker = Math.min(window.innerHeight * 0.35, 240);
    let currentId = null;

    cards.forEach((card, id) => {
      if (card.getBoundingClientRect().top <= marker) currentId = id;
    });

    setActiveTopic(currentId);
  }

  window.addEventListener("scroll", () => {
    if (scrollFrameRequested) return;
    scrollFrameRequested = true;
    window.requestAnimationFrame(updateActiveFromScroll);
  }, { passive: true });

  if (window.location.hash && cards.has(window.location.hash.slice(1))) {
    window.requestAnimationFrame(() => scrollToTopic(window.location.hash.slice(1), false));
  }
})();
