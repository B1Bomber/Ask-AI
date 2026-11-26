/* ==========================================================================
   Ask Away - anonymous Q&A answered by the AI of your choice.
   Sections: 1. Config  2. Storage & state  3. Helpers  4. AI calls
             5. Home view  6. Thread view  7. Router  8. Settings dialog
   ========================================================================== */


/* ---------- 1. Config ---------- */

const CATEGORIES = [
  "General",
  "Science",
  "Tech",
  "Health",
  "Food",
  "Relationships",
  "Money",
  "Fun",
];

const ANIMALS = [
  "Otter",
  "Heron",
  "Lynx",
  "Walrus",
  "Gecko",
  "Moth",
  "Badger",
  "Finch",
  "Narwhal",
  "Tapir",
];

// One-click fill for the "add responder" form.
const PRESETS = {
  openai: {
    name: "GPT",
    type: "openai",
    url: "https://api.openai.com/v1",
    model: "gpt-4o-mini",
  },
  anthropic: {
    name: "Claude",
    type: "anthropic",
    url: "https://api.anthropic.com",
    model: "claude-sonnet-4-5",
  },
  ollama: {
    name: "Local Llama",
    type: "openai",
    url: "http://localhost:11434/v1",
    model: "llama3.2",
  },
  openrouter: {
    name: "OpenRouter",
    type: "openai",
    url: "https://openrouter.ai/api/v1",
    model: "openai/gpt-4o-mini",
  },
};

const SYSTEM_PROMPT =
  "You are a regular user answering questions on an anonymous Q&A forum, " +
  "in the style of early-2010s Yahoo Answers. Write casually, like a person typing a quick reply: " +
  "short paragraphs, plain text, occasional personal anecdotes or 'in my experience'. " +
  "Give a real, useful answer without being stuffy. No headings, no bullet-point lists, " +
  "no disclaimers about being an AI. If it's medical, legal or financial, " +
  "say once, casually, to check with a professional.";


/* ---------- 2. Storage & state ---------- */

function loadFromStorage(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) {
      return fallback;
    }
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function saveToStorage(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (err) {
    alert("Could not save: " + err.message);
  }
}

// posts[]:      { id, title, body, category, author, createdAt, votes, answers[] }
// answers[]:    { id, responderName, model, createdAt, text, pending, isError, isBest }
// responders[]: { id, name, type ("openai" | "anthropic"), url, model, key }
let posts = loadFromStorage("askaway_posts", []);
let responders = loadFromStorage("askaway_responders", []);

// Filters for the home page
let activeCategory = "All";
let searchText = "";

function savePosts() {
  saveToStorage("askaway_posts", posts);
}

function saveResponders() {
  saveToStorage("askaway_responders", responders);
}


/* ---------- 3. Helpers ---------- */

const app = document.getElementById("app");
const settingsDialog = document.getElementById("settings");

function makeId() {
  return Math.random().toString(36).slice(2, 10);
}

function randomAnonymousName() {
  const animal = ANIMALS[Math.floor(Math.random() * ANIMALS.length)];
  const number = 1000 + Math.floor(Math.random() * 9000);
  return `Anonymous ${animal} ${number}`;
}

function timeAgo(timestamp) {
  const seconds = (Date.now() - timestamp) / 1000;

  if (seconds < 60) {
    return "just now";
  }
  if (seconds < 3600) {
    return Math.floor(seconds / 60) + "m ago";
  }
  if (seconds < 86400) {
    return Math.floor(seconds / 3600) + "h ago";
  }
  return Math.floor(seconds / 86400) + "d ago";
}

function pluralize(count, word) {
  if (count === 1) {
    return `${count} ${word}`;
  }
  return `${count} ${word}s`;
}

function findResponder(id) {
  return responders.find(function (responder) {
    return responder.id === id;
  });
}

function field(id) {
  return document.getElementById(id);
}

/**
 * Tiny DOM builder: h("div", { class: "card", onclick: fn }, child, child...)
 * Strings are added as text nodes (never parsed as HTML), so user and AI
 * text can't inject markup.
 */
function h(tag, props = {}, ...children) {
  const element = document.createElement(tag);

  for (const [name, value] of Object.entries(props)) {
    applyProp(element, name, value);
  }
  for (const child of children.flat()) {
    element.append(toNode(child));
  }
  return element;
}

function applyProp(element, name, value) {
  if (name.startsWith("on")) {
    element.addEventListener(name.slice(2), value); // onclick -> "click"
  } else if (name === "class") {
    element.className = value;
  } else if (value === true) {
    element.setAttribute(name, "");
  } else if (value !== false && value !== null && value !== undefined) {
    element.setAttribute(name, value);
  }
}

function toNode(child) {
  if (child instanceof Node) {
    return child;
  }
  return document.createTextNode(child ?? "");
}

/** A <select> listing the saved AI responders. */
function responderSelect(id) {
  if (responders.length === 0) {
    return h("select", { id }, h("option", { value: "" }, "No responders yet - add one first"));
  }

  const options = responders.map(function (responder) {
    return h("option", { value: responder.id }, `${responder.name} (${responder.model})`);
  });
  return h("select", { id }, options);
}


/* ---------- 4. AI calls ---------- */

/** Sends the question to a responder and returns the answer text. */
async function askModel(responder, question) {
  const prompt = `Question: ${question.title}\n\n${question.body}`.trim();
  const baseUrl = responder.url.replace(/\/+$/, "");

  if (responder.type === "anthropic") {
    return askAnthropic(baseUrl, responder, prompt);
  }
  return askOpenAICompatible(baseUrl, responder, prompt);
}

async function askAnthropic(baseUrl, responder, prompt) {
  const response = await fetch(baseUrl + "/v1/messages", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": responder.key,
      "anthropic-version": "2023-06-01",
      // Required for calls made directly from a browser.
      "anthropic-dangerous-direct-browser-access": "true",
    },
    body: JSON.stringify({
      model: responder.model,
      max_tokens: 1024,
      system: SYSTEM_PROMPT,
      messages: [{ role: "user", content: prompt }],
    }),
  });

  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error?.message || response.statusText);
  }

  const textBlocks = data.content.filter(function (block) {
    return block.type === "text";
  });
  return textBlocks
    .map(function (block) {
      return block.text;
    })
    .join("\n");
}

async function askOpenAICompatible(baseUrl, responder, prompt) {
  const headers = { "content-type": "application/json" };
  if (responder.key) {
    headers.authorization = "Bearer " + responder.key;
  }

  const response = await fetch(baseUrl + "/chat/completions", {
    method: "POST",
    headers,
    body: JSON.stringify({
      model: responder.model,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: prompt },
      ],
    }),
  });

  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error?.message || response.statusText);
  }
  return data.choices[0].message.content;
}

/** Adds a "thinking" placeholder answer, then fills it in (or shows the error). */
async function requestAnswer(question, responder) {
  const answer = {
    id: makeId(),
    responderName: responder.name,
    model: responder.model,
    createdAt: Date.now(),
    text: "",
    pending: true,
    isError: false,
    isBest: false,
  };
  question.answers.push(answer);
  savePosts();
  render();

  try {
    const text = await askModel(responder, question);
    answer.text = text.trim();
  } catch (err) {
    answer.isError = true;
    answer.text =
      `${responder.name} couldn't answer: ${err.message}. ` +
      "Check the endpoint, key and CORS settings in AI responders.";
  }

  answer.pending = false;
  savePosts();
  render();
}


/* ---------- 5. Home view ---------- */

function homeView() {
  // chips + question list; re-rendered on filter/search
  const feed = h("div");

  const searchBox = h("input", {
    class: "search",
    type: "search",
    placeholder: "Search questions",
    "aria-label": "Search questions",
    value: searchText,
    oninput: function (event) {
      searchText = event.target.value;
      // Only the feed updates, so the search box keeps focus.
      renderFeed(feed);
    },
  });

  renderFeed(feed);
  return h("div", {}, askForm(), searchBox, feed);
}

function askForm() {
  const titleInput = h("input", {
    placeholder: "Ask anything",
    required: true,
    maxlength: 200,
    "aria-label": "Question",
  });
  const detailsInput = h("textarea", {
    placeholder: "Add details (optional)",
    "aria-label": "Details",
  });
  const categoryOptions = CATEGORIES.map(function (name) {
    return h("option", {}, name);
  });
  const categorySelect = h("select", { id: "qCategory" }, categoryOptions);
  const responderPick = responderSelect("qResponder");

  const form = h("form", { class: "card ask" },
    h("h2", {}, "What do you want to know?"),
    titleInput,
    detailsInput,
    h("div", { class: "row" },
      h("div", {},
        h("label", { class: "label", for: "qCategory" }, "Category"),
        categorySelect,
      ),
      h("div", {},
        h("label", { class: "label", for: "qResponder" }, "Who should answer?"),
        responderPick,
      ),
      h("button", { class: "btn", type: "submit" }, "Post anonymously"),
    ),
  );

  form.addEventListener("submit", function (event) {
    event.preventDefault();

    const responder = findResponder(responderPick.value);
    if (!responder) {
      // Nothing to answer with yet.
      settingsDialog.showModal();
      return;
    }

    const question = {
      id: makeId(),
      title: titleInput.value.trim(),
      body: detailsInput.value.trim(),
      category: categorySelect.value,
      author: randomAnonymousName(),
      createdAt: Date.now(),
      votes: 0,
      answers: [],
    };
    posts.unshift(question);
    savePosts();

    location.hash = "#/q/" + question.id;
    requestAnswer(question, responder);
  });

  return form;
}

function filterPosts() {
  const needle = searchText.toLowerCase();

  return posts.filter(function (post) {
    const inCategory = activeCategory === "All" || post.category === activeCategory;
    const haystack = (post.title + " " + post.body).toLowerCase();
    return inCategory && haystack.includes(needle);
  });
}

function emptyFeedMessage() {
  if (posts.length > 0) {
    return "No questions match.";
  }
  return "No questions yet. Be the first to ask.";
}

function renderFeed(feed) {
  const chips = h("div", {
    class: "chips",
    role: "group",
    "aria-label": "Filter by category",
  },
    ["All", ...CATEGORIES].map(function (name) {
      return h("button", {
        class: "chip",
        "aria-pressed": String(activeCategory === name),
        onclick: function () {
          activeCategory = name;
          renderFeed(feed);
        },
      }, name);
    }),
  );

  const matches = filterPosts();
  let list;
  if (matches.length > 0) {
    list = matches.map(questionCard);
  } else {
    list = [h("div", { class: "empty" }, emptyFeedMessage())];
  }

  feed.replaceChildren(chips, ...list);
}

function questionCard(post) {
  // Preview: the best answer, else the first answer that worked, else the details.
  const preview = post.answers.find(function (answer) {
    return answer.isBest;
  }) || post.answers.find(function (answer) {
    return !answer.isError && !answer.pending;
  });

  let snippet;
  if (preview) {
    snippet = preview.text;
  } else {
    snippet = post.body || "Waiting for an answer...";
  }

  const answerCount = pluralize(post.answers.length, "answer");
  const meta = `${post.category} - ${answerCount} - ${post.author} - ${timeAgo(post.createdAt)}`;

  return h("article", { class: "card q" },
    h("a", { href: "#/q/" + post.id },
      h("h3", {}, post.title),
      h("div", { class: "snippet" }, snippet),
      h("div", { class: "meta" }, meta),
    ),
  );
}


/* ---------- 6. Thread view ---------- */

function threadView(question) {
  // The best answer floats to the top.
  const bestFirst = [...question.answers].sort(function (a, b) {
    return Number(b.isBest) - Number(a.isBest);
  });

  return h("div", {},
    h("p", {}, h("a", { class: "back", href: "#/" }, "Back to all questions")),
    questionBlock(question),
    h("h2", {}, pluralize(question.answers.length, "answer")),
    bestFirst.map(function (answer) {
      return answerBlock(question, answer);
    }),
    askAnotherForm(question),
  );
}

function questionBlock(question) {
  function upvote() {
    question.votes += 1;
    savePosts();
    render();
  }

  function remove() {
    if (!confirm("Delete this question?")) {
      return;
    }
    posts = posts.filter(function (post) {
      return post !== question;
    });
    savePosts();
    location.hash = "#/";
  }

  let details = "";
  if (question.body) {
    details = h("div", { class: "prewrap" }, question.body);
  }

  const meta = `${question.category} - ${question.author} - ${timeAgo(question.createdAt)}`;

  return h("article", { class: "card" },
    h("div", { class: "meta" }, meta),
    h("h2", {}, question.title),
    details,
    h("div", { class: "row", style: "margin-top:12px" },
      h("span", { class: "vote" },
        h("button", { class: "small", "aria-label": "Upvote question", onclick: upvote }, "Upvote"),
        h("span", {}, pluralize(question.votes, "vote")),
      ),
      h("button", { class: "small", onclick: remove }, "Delete"),
    ),
  );
}

function answerBlock(question, answer) {
  function toggleBest() {
    const wasBest = answer.isBest;
    // Only one best answer per question.
    for (const other of question.answers) {
      other.isBest = false;
    }
    answer.isBest = !wasBest;
    savePosts();
    render();
  }

  function remove() {
    question.answers = question.answers.filter(function (other) {
      return other !== answer;
    });
    savePosts();
    render();
  }

  const classes = ["answer"];
  if (answer.isBest) {
    classes.push("best");
  }
  if (answer.isError) {
    classes.push("error");
  }

  let bestTag = "";
  if (answer.isBest) {
    bestTag = h("span", { class: "tag" }, "Best answer");
  }

  let body;
  if (answer.pending) {
    body = h("div", { class: "answer-body" }, h("span", { class: "spinner" }), "Thinking...");
  } else {
    body = h("div", { class: "answer-body" }, answer.text);
  }

  let actions = "";
  if (!answer.pending) {
    let bestButton = "";
    if (!answer.isError) {
      let label = "Mark as best";
      if (answer.isBest) {
        label = "Best answer";
      }
      bestButton = h("button", { class: "small", onclick: toggleBest }, label);
    }
    actions = h("div", { class: "row" },
      bestButton,
      h("button", { class: "small", onclick: remove }, "Remove"),
    );
  }

  return h("div", { class: "card" },
    h("div", { class: classes.join(" ") },
      h("div", {},
        h("span", { class: "answer-name" }, answer.responderName),
        bestTag,
        h("span", { class: "meta" }, ` ${answer.model} - ${timeAgo(answer.createdAt)}`),
      ),
      body,
      actions,
    ),
  );
}

/** "Get another opinion": ask a different AI the same question. */
function askAnotherForm(question) {
  const picker = responderSelect("moreResponder");

  function ask() {
    const responder = findResponder(picker.value);
    if (responder) {
      requestAnswer(question, responder);
    } else {
      settingsDialog.showModal();
    }
  }

  return h("div", { class: "card ask" },
    h("label", { class: "label", for: "moreResponder" }, "Get another opinion"),
    h("div", { class: "row" },
      picker,
      h("button", { class: "btn", onclick: ask }, "Ask this AI"),
    ),
  );
}


/* ---------- 7. Router ---------- */

// "#/" is the home page, "#/q/<id>" is a question thread.
function render() {
  const match = location.hash.match(/^#\/q\/(\w+)/);

  let question;
  if (match) {
    question = posts.find(function (post) {
      return post.id === match[1];
    });
  }

  if (question) {
    app.replaceChildren(threadView(question));
  } else {
    app.replaceChildren(homeView());
  }
}

window.addEventListener("hashchange", render);


/* ---------- 8. Settings dialog ---------- */

function typeLabel(responder) {
  if (responder.type === "anthropic") {
    return "Anthropic";
  }
  return "OpenAI-compatible";
}

function renderResponderList() {
  const list = field("respList");

  if (responders.length === 0) {
    list.replaceChildren(h("div", { class: "note" }, "No responders yet. Add one below."));
    return;
  }

  const rows = responders.map(function (responder) {
    function remove() {
      responders = responders.filter(function (other) {
        return other !== responder;
      });
      saveResponders();
      renderResponderList();
      render();
    }

    const details = `${typeLabel(responder)} - ${responder.model} - ${responder.url}`;

    return h("div", { class: "responder" },
      h("div", {},
        h("b", {}, responder.name),
        h("div", { class: "meta" }, details),
      ),
      h("button", { class: "small", onclick: remove }, "Remove"),
    );
  });

  list.replaceChildren(...rows);
}

function addResponderFromForm() {
  const responder = {
    id: makeId(),
    name: field("rName").value.trim(),
    type: field("rType").value,
    url: field("rUrl").value.trim(),
    model: field("rModel").value.trim(),
    key: field("rKey").value.trim(),
  };

  if (!responder.name || !responder.url || !responder.model) {
    alert("Name, base URL and model are required.");
    return;
  }

  responders.push(responder);
  saveResponders();

  for (const id of ["rName", "rUrl", "rModel", "rKey"]) {
    field(id).value = "";
  }
  renderResponderList();
  render();
}

function applyPreset(presetName) {
  const preset = PRESETS[presetName];
  field("rName").value = preset.name;
  field("rType").value = preset.type;
  field("rUrl").value = preset.url;
  field("rModel").value = preset.model;
  field("rKey").focus();
}

function openSettings() {
  renderResponderList();
  settingsDialog.showModal();
}

function closeSettings() {
  settingsDialog.close();
}

function goToAskForm() {
  location.hash = "#/";
  render();

  const firstInput = app.querySelector("input");
  if (firstInput) {
    firstInput.focus();
  }
}

for (const button of document.querySelectorAll("[data-preset]")) {
  button.addEventListener("click", function () {
    applyPreset(button.dataset.preset);
  });
}

field("addResp").addEventListener("click", addResponderFromForm);
field("closeSettings").addEventListener("click", closeSettings);
field("openSettings").addEventListener("click", openSettings);
field("goAsk").addEventListener("click", goToAskForm);


/* ---------- Start ---------- */

// An answer still marked "pending" at load time belongs to a closed tab and will never finish.
for (const post of posts) {
  for (const answer of post.answers) {
    if (answer.pending) {
      answer.pending = false;
      answer.isError = true;
      answer.text = "This answer was interrupted. Remove it and ask again.";
    }
  }
}

renderResponderList();
render();
