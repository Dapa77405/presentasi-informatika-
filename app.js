import { CreateMLCEngine } from "https://esm.run/@mlc-ai/web-llm";

const state = {
  mode: "local",
  localEngine: null,
  isReady: false,
  messages: [],
  sessions: JSON.parse(localStorage.getItem("nexus_sessions") || "[]")
};

const el = {
  sidebar: document.getElementById("sidebar"),
  backdrop: document.getElementById("sidebar-backdrop"),
  menuToggle: document.getElementById("menu-toggle"),
  closeSidebar: document.getElementById("close-sidebar"),
  engineMode: document.getElementById("engine-mode"),
  localConfig: document.getElementById("local-config"),
  cloudConfig: document.getElementById("cloud-config"),
  localModel: document.getElementById("local-model"),
  loadLocalBtn: document.getElementById("load-local-btn"),
  apiKeyInput: document.getElementById("api-key-input"),
  cloudModelInput: document.getElementById("cloud-model-input"),
  saveCloudBtn: document.getElementById("save-cloud-btn"),
  systemPrompt: document.getElementById("system-prompt"),
  statusDot: document.getElementById("status-dot"),
  statusText: document.getElementById("status-text"),
  chatFeed: document.getElementById("chat-feed"),
  chatForm: document.getElementById("chat-form"),
  promptInput: document.getElementById("prompt-input"),
  sendBtn: document.getElementById("send-btn"),
  newChatBtn: document.getElementById("new-chat-btn"),
  clearChatBtn: document.getElementById("clear-chat-btn"),
  historyList: document.getElementById("history-list")
};

function openMenu() {
  el.sidebar.classList.add("open");
  el.backdrop.classList.add("active");
}

function closeMenu() {
  el.sidebar.classList.remove("open");
  el.backdrop.classList.remove("active");
}

function init() {
  renderHistory();
  el.apiKeyInput.value = localStorage.getItem("nexus_api_key") || "";

  el.menuToggle.addEventListener("click", openMenu);
  el.closeSidebar.addEventListener("click", closeMenu);
  el.backdrop.addEventListener("click", closeMenu);

  el.engineMode.addEventListener("change", (e) => {
    state.mode = e.target.value;
    if (state.mode === "local") {
      el.localConfig.classList.remove("hidden");
      el.cloudConfig.classList.add("hidden");
      setStatus(Boolean(state.localEngine), state.localEngine ? "AI Lokal Siap" : "Klik Aktifkan AI Lokal");
    } else {
      el.localConfig.classList.add("hidden");
      el.cloudConfig.classList.remove("hidden");
      el.cloudModelInput.value = state.mode === "groq"
        ? "llama-3.3-70b-versatile"
        : "meta-llama/llama-3.3-70b-instruct:free";
      checkCloudReady();
    }
  });

  el.loadLocalBtn.addEventListener("click", async () => {
    closeMenu();
    await initLocalEngine();
  });

  el.saveCloudBtn.addEventListener("click", () => {
    localStorage.setItem("nexus_api_key", el.apiKeyInput.value.trim());
    checkCloudReady();
    closeMenu();
  });

  el.newChatBtn.addEventListener("click", () => {
    startNewChat();
    closeMenu();
  });

  el.clearChatBtn.addEventListener("click", startNewChat);
  el.chatForm.addEventListener("submit", handleSendMessage);

  el.promptInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      el.chatForm.dispatchEvent(new Event("submit"));
    }
  });
}

function setStatus(ready, text) {
  state.isReady = ready;
  el.statusText.textContent = text;
  el.statusDot.classList.toggle("ready", ready);
}

function checkCloudReady() {
  const key = el.apiKeyInput.value.trim();
  if (key) {
    setStatus(true, `${state.mode.toUpperCase()} Aktif`);
  } else {
    setStatus(false, "Masukkan API Key di menu ☰");
  }
}

async function initLocalEngine() {
  if (!navigator.gpu) {
    setStatus(false, "HP/Browser ini belum support WebGPU. Pakai Groq API.");
    return;
  }

  const modelId = el.localModel.value;
  el.loadLocalBtn.disabled = true;
  setStatus(false, "Mengunduh model AI...");

  try {
    state.localEngine = await CreateMLCEngine(modelId, {
      initProgressCallback: (report) => {
        setStatus(false, report.text);
      }
    });
    setStatus(true, `AI Lokal Siap (${modelId.split("-")[0]})`);
  } catch (err) {
    setStatus(false, `Gagal: ${err.message}`);
  } finally {
    el.loadLocalBtn.disabled = false;
  }
}

async function handleSendMessage(e) {
  e.preventDefault();
  const text = el.promptInput.value.trim();
  if (!text) return;

  if (!state.isReady) {
    openMenu();
    return;
  }

  const welcome = el.chatFeed.querySelector(".welcome-card");
  if (welcome) welcome.remove();

  appendMessage("user", text);
  state.messages.push({ role: "user", content: text });
  el.promptInput.value = "";
  el.sendBtn.disabled = true;

  const aiBubble = appendMessage("ai", "Sedang berpikir...");
  const conversation = [
    { role: "system", content: el.systemPrompt.value },
    ...state.messages
  ];

  try {
    let reply = "";
    if (state.mode === "local") {
      const stream = await state.localEngine.chat.completions.create({
        messages: conversation,
        stream: true,
        temperature: 0.7
      });
      for await (const chunk of stream) {
        reply += chunk.choices[0]?.delta?.content || "";
        renderMarkdown(aiBubble, reply);
      }
    } else {
      reply = await fetchCloudCompletion(conversation);
      renderMarkdown(aiBubble, reply);
    }

    state.messages.push({ role: "assistant", content: reply });
    saveCurrentSession(text);
  } catch (err) {
    aiBubble.textContent = `Terjadi kesalahan: ${err.message}`;
  } finally {
    el.sendBtn.disabled = false;
  }
}

async function fetchCloudCompletion(messages) {
  const apiKey = el.apiKeyInput.value.trim();
  const model = el.cloudModelInput.value.trim();
  const endpoint = state.mode === "groq"
    ? "https://api.groq.com/openai/v1/chat/completions"
    : "https://openrouter.ai/api/v1/chat/completions";

  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${apiKey}`
    },
    body: JSON.stringify({ model, messages, temperature: 0.7 })
  });

  if (!response.ok) {
    const errData = await response.json().catch(() => ({}));
    throw new Error(errData.error?.message || `HTTP ${response.status}`);
  }

  const data = await response.json();
  return data.choices[0].message.content;
}

function appendMessage(role, content) {
  const div = document.createElement("div");
  div.className = `message ${role}`;
  if (role === "user") {
    div.textContent = content;
  } else {
    renderMarkdown(div, content);
  }
  el.chatFeed.appendChild(div);
  el.chatFeed.scrollTop = el.chatFeed.scrollHeight;
  return div;
}

function renderMarkdown(element, rawText) {
  element.innerHTML = marked.parse(rawText);
  element.querySelectorAll("pre code").forEach((block) => {
    hljs.highlightElement(block);
  });
  el.chatFeed.scrollTop = el.chatFeed.scrollHeight;
}

function startNewChat() {
  state.messages = [];
  el.chatFeed.innerHTML = `
    <div class="welcome-card">
      <div class="welcome-icon">✦</div>
      <h1>Obrolan Baru</h1>
      <p>Tulis pertanyaan atau perintah coding di kolom bawah.</p>
    </div>`;
}

function saveCurrentSession(title) {
  state.sessions.unshift({
    id: Date.now(),
    title: title.slice(0, 30) + (title.length > 30 ? "..." : ""),
    messages: [...state.messages]
  });
  state.sessions = state.sessions.slice(0, 15);
  localStorage.setItem("nexus_sessions", JSON.stringify(state.sessions));
  renderHistory();
}

function renderHistory() {
  el.historyList.innerHTML = "";
  state.sessions.forEach((session) => {
    const item = document.createElement("div");
    item.className = "history-item";
    item.textContent = session.title;
    item.onclick = () => {
      state.messages = [...session.messages];
      el.chatFeed.innerHTML = "";
      state.messages.forEach((m) => appendMessage(m.role, m.content));
      closeMenu();
    };
    el.historyList.appendChild(item);
  });
}

init();
