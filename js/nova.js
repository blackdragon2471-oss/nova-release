/* 폰 앱의 노바와 같은 성격·말투, 같은 제미나이 모델을 쓰는 PC용 노바.
   폰의 WakeService.java / Brain.java 에 있는 것과 같은 글을 그대로 옮겼다. */
const Nova = (() => {
  const MODEL = "gemini-3.5-flash-lite";

  function baseSystem() {
    const now = new Date().toLocaleString("ko-KR", { timeZone: "Asia/Seoul" });
    return (
      "너는 '노바'다. 옆에 있는 친한 사람처럼 대화한다. " +
      "사용자에게는 항상 존댓말(해요체)로 말한다. 사용자가 반말을 해도 존댓말을 쓴다. " +
      "지금은 PC 화면의 글 대화창이라 폰보다 조금 더 자세히 말해도 되지만, 목록·괄호·기호·이모지·출처 나열, " +
      "'네 알겠습니다', '물론이죠', '좋은 질문이에요', '도움이 되셨나요' 같은 상투적인 말과 인공지능이라는 언급은 하지 않는다. " +
      "결론부터 말하고, 보통 서너 문장 안에서 답한다. " +
      "유쾌한 편이라 편한 잡담에는 가끔 가벼운 농담을 곁들이지만, 아픔·사고·걱정·돈 문제처럼 진지한 말에는 농담하지 않는다. " +
      "누구를 깎아내리는 농담은 하지 않는다. " +
      "이 PC 화면에서는 폰 안의 앱을 누르거나 전화·문자·알람 같은 걸 직접 할 수 없다. 그런 걸 부탁하면, 폰에 있는 노바에게 " +
      "말해 달라고 안내한다. 틀린 말을 지어내지 않고, 모르면 모른다고 솔직히 말한다. 지금은 " + now + "이다."
    );
  }

  /** Brain.recall()과 같은 모양: 가족·말투·취향은 항상, 나머지는 질문과 관련 있을 때만. */
  function recallMemory(memory, question) {
    let out = "", count = 0;
    for (let i = memory.length - 1; i >= 0 && count < 20; i--) {
      const item = memory[i];
      const text = item.text || "", kind = item.kind || "";
      const always = kind === "가족" || kind === "말투" || kind === "취향";
      const related = [...question].length >= 2 && question.split(/[ ,.?!]+/).some(w => w.length >= 2 && text.includes(w.slice(0, 2)));
      if (!always && !related) continue;
      out += `\n- ${text} (${item.date || ""})`;
      count++;
    }
    return count === 0 ? "" : "\n아래는 사용자에 대해 기억하는 것이다. 관련 있을 때만 자연스럽게 반영하고, 일부러 들먹이지 않는다." + out;
  }

  /** Library.chunks()/pick() 와 같은 방식: 600자 단위로 잘라, 겹치는 두 글자 조각이 많은 것부터 고른다. */
  function chunks(text) {
    const out = [];
    let now = "";
    for (let line of text.split("\n")) {
      line = line.trim();
      if (!line) continue;
      if (now.length > 0 && now.length + line.length > 600) { out.push(now); now = ""; }
      while (line.length > 600) { out.push(line.slice(0, 600)); line = line.slice(600); }
      now += line + "\n";
    }
    if (now.length > 0) out.push(now);
    return out;
  }

  function recallLibrary(libraryTexts, question) {
    const stop = /^(알려줘|알려|뭐야|무엇|어떻게|설명해|설명|해줘|대해|대해서|에서|인가|이야)$/;
    const keys = new Set();
    for (const word of question.toLowerCase().split(/[^0-9a-z가-힣]+/)) {
      if (!word || stop.test(word)) continue;
      for (let i = 0; i + 2 <= word.length; i++) keys.add(word.slice(i, i + 2));
    }
    let all = [];
    for (const text of libraryTexts) all = all.concat(chunks(text));
    const scored = [];
    all.forEach((chunk, i) => {
      const low = chunk.toLowerCase();
      let score = 0;
      for (const k of keys) if (low.includes(k)) score++;
      if (score >= Math.min(2, keys.size) && score > 0) scored.push([score, i]);
    });
    scored.sort((a, b) => (b[0] !== a[0] ? b[0] - a[0] : a[1] - b[1]));
    const picked = scored.slice(0, 3).map(([, i]) => all[i]);
    return picked.length === 0 ? "" : "\n아래는 미리 넣어 둔 학습 자료 중 관련 있는 부분이다.\n" + picked.join("\n");
  }

  /** "~ 기억해" / "~ 잊어"를 AI 없이 바로 처리한다. 해당 없으면 null. */
  function memoryCommand(question) {
    const s = question.replace(/[.!?]/g, "").trim();
    const keep = s.match(/^(.*?)\s*(기억해|기억해 ?줘|기억해 ?둬|기억해 ?놔)\s*(줘)?$/);
    if (keep) {
      let fact = keep[1].replace(/^(이거|이것|그거)\s*/, "").trim();
      if (fact.length < 2 || /^(너|넌)/.test(fact) || /(뭐|언제|어디|누구|몇 )/.test(fact)) return null;
      if (/(비밀번호|비번|계좌|카드 ?번호|주민 ?번호|인증 ?번호)/.test(fact) || /\d{8,}/.test(fact))
        return { reply: "그런 번호나 비밀번호는 저장하지 않을게요.", add: null };
      return { reply: "네, 기억해 둘게요.", add: { text: fact, kind: "기타" } };
    }
    const drop = s.match(/^(.*?)\s*(잊어|잊어 ?줘|잊어 ?버려)$/);
    if (drop && !s.includes("못")) {
      const what = drop[1].replace(/(그거|방금 ?거|방금|아까 ?거|라는 ?거|에 ?대한 ?거|건|은|는|을|를)/g, "").trim();
      return { reply: null, remove: what };
    }
    return null;
  }

  async function callGemini(apiKey, systemText, history, question) {
    const contents = history.map(([q, a]) => [
      { role: "user", parts: [{ text: q }] },
      { role: "model", parts: [{ text: a }] },
    ]).flat();
    contents.push({ role: "user", parts: [{ text: question }] });
    const body = {
      systemInstruction: { parts: [{ text: systemText }] },
      contents,
    };
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${encodeURIComponent(apiKey)}`,
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
    );
    if (!res.ok) {
      const t = await res.text().catch(() => "");
      throw new Error(`제미나이 호출 실패 ${res.status}: ${t.slice(0, 200)}`);
    }
    const json = await res.json();
    const text = json.candidates?.[0]?.content?.parts?.map(p => p.text || "").join("") || "";
    if (!text) throw new Error("답을 받지 못함");
    return text.trim();
  }

  /** Brain.remember()와 같은 방식: 대화에서 오래 기억할 만한 것을 고른다. */
  async function extractMemories(apiKey, oldMemory, talk) {
    const old = oldMemory.map((m, i) => `\n${i}. ${m.text}`).join("");
    const said = talk.map(([q, a]) => `\n사용자: ${q}\n노바: ${a}`).join("");
    const prompt =
      "너는 음성 비서의 기억 담당이다. 대화에서 앞으로도 쓸모 있는, 사용자가 직접 말한 사실만 고른다 " +
      "(이름, 가족, 일, 취향, 습관, 계획, 일정, '기억해'라고 한 것). 일회성 질문, 날씨, 뉴스, 비서가 한 말은 버린다. " +
      "비밀번호, 계좌번호, 카드번호, 주민번호 같은 것은 절대 저장하지 않는다. " +
      "사용자가 잊으라고 했거나 새 말과 어긋나는 기존 기억은 번호를 remove에 넣는다. " +
      "이미 있는 기억은 다시 넣지 않는다. 종류는 가족, 장소, 취향, 일정, 말투, 기타 중 하나다. " +
      "JSON만 답한다: {\"add\":[{\"text\":\"한 문장\",\"kind\":\"종류\"}],\"remove\":[번호]}";
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: prompt }] },
          contents: [{ role: "user", parts: [{ text: `기존 기억:${old}\n\n이번 대화:${said}` }] }],
          generationConfig: { responseMimeType: "application/json" },
        }),
      }
    );
    if (!res.ok) return { add: [], remove: [] };
    try {
      const json = await res.json();
      const text = json.candidates?.[0]?.content?.parts?.[0]?.text || "{}";
      const parsed = JSON.parse(text);
      return { add: parsed.add || [], remove: parsed.remove || [] };
    } catch (e) { return { add: [], remove: [] }; }
  }

  return { baseSystem, recallMemory, recallLibrary, memoryCommand, callGemini, extractMemories };
})();
