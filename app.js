(() => {
  "use strict";

  const topics = Array.isArray(window.QA_TOPICS) ? window.QA_TOPICS : [];
  const searchInput = document.getElementById("search");
  const topicsRoot = document.getElementById("topics");
  const navigation = document.getElementById("navigation");
  const searchStatus = document.getElementById("search-status");
  const emptyState = document.getElementById("empty-state");
  const brand = document.querySelector(".brand");
  const sidebar = document.querySelector(".sidebar");
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const hoverNavigation = window.matchMedia("(hover: hover) and (pointer: fine)");
  const compactNavigation = window.matchMedia("(max-width: 780px)");
  const TYPING_RESET_DELAY = 10000;
  const NAVIGATION_HOVER_DELAY = 1000;
  const navLinks = new Map();
  const cards = new Map();
  let lastTypedAt = 0;
  let contentsCloseTimer;
  let scrollTimer;
  let scrollFrameRequested = false;

  function createElement(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  }

  function normalize(value) {
    return String(value)
      .toLowerCase()
      .replace(/ё/g, "е")
      .replace(/[^a-zа-я0-9]+/gi, " ")
      .trim()
      .replace(/\s+/g, " ");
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
        ...topic.points.flatMap((point) => [point.title, point.text]),
        topic.code || ""
      ].join(" "));
      const all = normalize([title, category, ...keywords, body].join(" "));
      searchIndex.set(topic.id, { title, category, keywords, body, all });
    });
  }

  function getScore(index, query) {
    const tokens = query.split(" ");
    if (!tokens.every((token) => index.all.includes(token))) return 0;

    let score = 0;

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

    return Math.max(score, 1);
  }

  function setActiveTopic(topicId) {
    navLinks.forEach((link, id) => {
      const isActive = id === topicId;
      link.classList.toggle("is-active", isActive);
      if (isActive) link.setAttribute("aria-current", "location");
      else link.removeAttribute("aria-current");
    });
  }

  function scrollToTopic(topicId, smooth = true) {
    const card = cards.get(topicId);
    if (!card) return;
    card.scrollIntoView({
      behavior: smooth && !reducedMotion.matches ? "smooth" : "auto",
      block: "start"
    });
  }

  function clearTextHighlights() {
    topicsRoot.querySelectorAll("mark.search-highlight").forEach((mark) => {
      const parent = mark.parentNode;
      mark.replaceWith(document.createTextNode(mark.textContent));
      parent.normalize();
    });
  }

  function highlightOccurrences(card, query) {
    const tokens = [...new Set(query.split(" "))].sort((a, b) => b.length - a.length);
    const sources = tokens.map((token) => token
      .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
      .replace(/е/g, "[её]"));
    const pattern = new RegExp(sources.join("|"), "giu");
    const walker = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
    const textNodes = [];

    while (walker.nextNode()) textNodes.push(walker.currentNode);

    textNodes.forEach((node) => {
      const text = node.nodeValue;
      const fragment = document.createDocumentFragment();
      let cursor = 0;
      let match;
      let hasMatch = false;
      pattern.lastIndex = 0;

      while ((match = pattern.exec(text)) !== null) {
        hasMatch = true;
        fragment.append(document.createTextNode(text.slice(cursor, match.index)));
        fragment.append(createElement("mark", "search-highlight", match[0]));
        cursor = match.index + match[0].length;
      }

      if (!hasMatch) return;
      fragment.append(document.createTextNode(text.slice(cursor)));
      node.replaceWith(fragment);
    });
  }

  function resetSearchState() {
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
      .map((topic, order) => ({ topic, order, score: getScore(searchIndex.get(topic.id), query) }))
      .filter((result) => result.score > 0)
      .sort((a, b) => b.score - a.score || a.order - b.order);

    if (results.length === 0) {
      searchStatus.classList.add("no-results");
      searchStatus.textContent = `По запросу «${searchInput.value.trim()}» ничего не найдено.`;
      emptyState.hidden = false;
      return;
    }

    results.forEach((result) => highlightOccurrences(cards.get(result.topic.id), query));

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

  function openContents() {
    if (!compactNavigation.matches) return;
    window.clearTimeout(contentsCloseTimer);
    document.body.classList.add("is-contents-open");
    brand.setAttribute("aria-expanded", "true");
  }

  function closeContents() {
    window.clearTimeout(contentsCloseTimer);
    document.body.classList.remove("is-contents-open");
    brand.setAttribute("aria-expanded", "false");
  }

  function scheduleContentsClose() {
    window.clearTimeout(contentsCloseTimer);
    contentsCloseTimer = window.setTimeout(() => {
      if (!brand.matches(":hover") && !sidebar.matches(":hover")) closeContents();
    }, 150);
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
    else openContents();
  });
  sidebar.addEventListener("mouseenter", () => window.clearTimeout(contentsCloseTimer));
  sidebar.addEventListener("mouseleave", scheduleContentsClose);
  compactNavigation.addEventListener("change", closeContents);

  renderNavigation();
  renderTopics();
  buildSearchIndex();

  searchInput.addEventListener("beforeinput", (event) => {
    if (event.inputType.startsWith("insert")) prepareForTyping();
    else lastTypedAt = Date.now();
  });

  searchInput.addEventListener("input", () => {
    if (!lastTypedAt) lastTypedAt = Date.now();
    performSearch();
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      closeContents();
      if (searchInput.value) {
        event.preventDefault();
        clearSearch();
        searchInput.blur();
      }
      return;
    }

    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || isEditableTarget(event.target)) return;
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
