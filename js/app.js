/* 화면을 잇는다: 설정 저장, 구글 로그인, 드라이브에서 기억 받아오기, 채팅, 기억 다시 올리기. */
(() => {
  const $ = (id) => document.getElementById(id);
  const log = $("log"), statusEl = $("status");
  const setupPanel = $("setup"), chatPanel = $("chatWrap");

  let apiKey = localStorage.getItem("nova.apiKey") || "";
  let clientId = localStorage.getItem("nova.clientId") || "";
  let folderId = null;
  let memory = [];          // [{date,text,kind}]
  let libraryTexts = [];
  let history = [];         // 화면에 보일 최근 대화 [q,a]
  let talkBuffer = [];      // 기억 추출에 쓸 뒤 쌓인 대화
  let pending = [];         // 아직 드라이브에 못 올린 새 기억 {date,text,kind}

  $("apiKey").value = apiKey;
  $("clientId").value = clientId;
  $("signIn").disabled = !(apiKey && clientId);

  function bubble(kind, text) {
    const d = document.createElement("div");
    d.className = "msg " + kind;
    d.textContent = text;
    log.appendChild(d);
    log.scrollTop = log.scrollHeight;
    return d;
  }

  function setStatus(on, text) {
    statusEl.textContent = text;
    statusEl.classList.toggle("on", on);
  }

  function refreshMemCount() {
    $("memCount").textContent = `기억 ${memory.length}개 · 아직 안 올린 것 ${pending.length}개`;
  }

  $("saveSetup").onclick = () => {
    apiKey = $("apiKey").value.trim();
    clientId = $("clientId").value.trim();
    if (!apiKey || !clientId) { bubble("sys", "키와 클라이언트 ID를 둘 다 넣어 주세요."); return; }
    localStorage.setItem("nova.apiKey", apiKey);
    localStorage.setItem("nova.clientId", clientId);
    Drive.init(clientId, onToken);
    $("signIn").disabled = false;
    bubble("sys", "저장했어요. 이제 구글 로그인을 눌러 주세요.");
  };

  if (apiKey && clientId) Drive.init(clientId, onToken);

  $("signIn").onclick = () => {
    try { Drive.signIn(); } catch (e) { bubble("sys", "아직 준비 중이에요, 잠시 후 다시 눌러 주세요."); }
  };

  $("signOut").onclick = () => {
    Drive.signOut();
    setStatus(false, "연결 안 됨");
    setupPanel.classList.remove("hidden");
    chatPanel.classList.add("hidden");
  };

  $("syncNow").onclick = () => runSync(true);

  async function onToken(token, err) {
    if (!token) { setStatus(false, "로그인 실패"); return; }
    setStatus(true, "연결됨 · 기억 불러오는 중");
    setupPanel.classList.add("hidden");
    chatPanel.classList.remove("hidden");
    try {
      await loadFromDrive();
      setStatus(true, "연결됨");
      bubble("sys", libraryTexts.length || memory.length ? "폰에 있던 기억을 불러왔어요." : "아직 폰에서 올라온 백업이 없어요. 당분간은 이 PC에서만 기억해요.");
    } catch (e) {
      setStatus(true, "연결됨 (기억 못 불러옴)");
      bubble("sys", "드라이브에서 기억을 불러오지 못했어요: " + e.message);
    }
    refreshMemCount();
  }

  async function loadFromDrive() {
    const zipFile = await Drive.findByName("nova-backup.zip");
    if (!zipFile) return;
    folderId = (zipFile.parents && zipFile.parents[0]) || null;
    const buf = await Drive.downloadBytes(zipFile.id);
    const zip = await JSZip.loadAsync(buf);
    const memEntry = zip.file("memory.json");
    if (memEntry) {
      try {
        const outer = JSON.parse(await memEntry.async("string"));
        const raw = outer.memory ? outer.memory[1] : "[]";
        memory = JSON.parse(raw);
      } catch (e) { memory = []; }
    }
    libraryTexts = [];
    for (const name of Object.keys(zip.files)) {
      if (name.startsWith("library/") && !zip.files[name].dir) {
        try { libraryTexts.push(await zip.file(name).async("string")); } catch (e) {}
      }
    }
    // 아직 폰이 못 가져간, PC가 남겨 둔 기억도 같이 본다 (중복은 뺀다)
    if (folderId) {
      const pcFile = await Drive.findByName("pc-memory.jsonl", folderId);
      if (pcFile) {
        const text = await Drive.downloadText(pcFile.id);
        const seen = new Set(memory.map(m => m.text));
        for (const line of text.split("\n")) {
          const t = line.trim();
          if (!t) continue;
          try {
            const row = JSON.parse(t);
            if (row.text && !seen.has(row.text)) { memory.push(row); seen.add(row.text); }
          } catch (e) {}
        }
      }
    }
  }

  async function runSync(manual) {
    if (talkBuffer.length > 0 && apiKey) {
      try {
        const { add, remove } = await Nova.extractMemories(apiKey, memory, talkBuffer);
        const gone = new Set(remove || []);
        memory = memory.filter((m, i) => !gone.has(i));
        for (const item of add || []) {
          const text = (item.text || "").trim();
          if (!text || memory.some(m => m.text === text)) continue;
          const row = { date: new Date().toISOString().slice(0, 10), text, kind: item.kind || "기타" };
          memory.push(row);
          pending.push(row);
        }
      } catch (e) { /* 조용히 넘어감 */ }
      talkBuffer = [];
    }
    if (pending.length > 0 && folderId && Drive.token()) {
      try {
        const existing = await Drive.findByName("pc-memory.jsonl", folderId);
        let text = existing ? await Drive.downloadText(existing.id) : "";
        if (text && !text.endsWith("\n")) text += "\n";
        for (const row of pending) text += JSON.stringify(row) + "\n";
        await Drive.upload("pc-memory.jsonl", folderId, text, "application/x-ndjson", existing ? existing.id : null);
        pending = [];
        if (manual) bubble("sys", "폰 노바에게 전할 기억을 올렸어요. 폰을 열면 다음 자동 백업 때 받아 가요.");
      } catch (e) {
        if (manual) bubble("sys", "드라이브에 올리지 못했어요: " + e.message);
      }
    } else if (manual) {
      bubble("sys", "새로 올릴 기억이 없어요.");
    }
    refreshMemCount();
  }

  const input = $("input");
  input.addEventListener("input", () => { input.style.height = "auto"; input.style.height = input.scrollHeight + "px"; });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); }
  });
  $("send").onclick = send;

  let busy = false;
  async function send() {
    const question = input.value.trim();
    if (!question || busy) return;
    if (!apiKey) { bubble("sys", "먼저 설정에서 제미나이 API 키를 넣어 주세요."); return; }
    input.value = "";
    input.style.height = "auto";
    bubble("user", question);

    const cmd = Nova.memoryCommand(question);
    if (cmd) {
      if (cmd.add) {
        const row = { date: new Date().toISOString().slice(0, 10), text: cmd.add.text, kind: cmd.add.kind };
        if (!memory.some(m => m.text === row.text)) { memory.push(row); pending.push(row); }
      }
      if (cmd.remove !== undefined) {
        const what = cmd.remove;
        let goneAny = false;
        if (what.length < 2) { if (memory.length) { memory.pop(); goneAny = true; } }
        else { const before = memory.length; memory = memory.filter(m => !m.text.includes(what)); goneAny = memory.length < before; }
        bubble("nova", goneAny ? "네, 잊었어요." : "지울 기억을 못 찾았어요.");
        refreshMemCount();
        return;
      }
      bubble("nova", cmd.reply);
      refreshMemCount();
      runSync(false);
      return;
    }

    busy = true;
    $("send").disabled = true;
    const thinking = bubble("sys", "...");
    try {
      const system = Nova.baseSystem() + Nova.recallMemory(memory, question) + Nova.recallLibrary(libraryTexts, question);
      const answer = await Nova.callGemini(apiKey, system, history, question);
      thinking.remove();
      bubble("nova", answer);
      history.push([question, answer]);
      if (history.length > 8) history.shift();
      talkBuffer.push([question, answer]);
      if (talkBuffer.length >= 6) runSync(false);
    } catch (e) {
      thinking.remove();
      bubble("sys", "답을 받지 못했어요: " + e.message);
    } finally {
      busy = false;
      $("send").disabled = false;
    }
  }

  window.addEventListener("beforeunload", () => {
    if (pending.length > 0 && navigator.sendBeacon) { /* best-effort만, 대부분 다음 접속 때 올라감 */ }
  });

  refreshMemCount();
})();
