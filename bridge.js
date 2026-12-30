/* =========================================================
   bridge.js：任何 H5P 題型 ⇄ p5.js 的橋樑
   ---------------------------------------------------------
   index.html 載入 H5P 後會呼叫 H5PBridge.attach()，
   之後 p5.js 只要用下面這些，不需要知道是哪一種題型：

   事件（H5P → p5.js）
     H5PBridge.on("ready",    info)   載入完成 info = { library, title, kind, pages }
     H5PBridge.on("page",     p)      換頁／換章節／影片到下一段／分支換節點
                                      p = { index, total, label }
     H5PBridge.on("answer",   r)      某一題作答 r = { question, response, correct, score, max, type, id }
     H5PBridge.on("xapi",     st)     原始 xAPI（想自己處理的時候用）
     H5PBridge.on("time",     t)      只有互動影片：t = { now, duration }（每 0.25 秒）
     H5PBridge.on("reset",    ())     重新作答：紀錄與得分已清空

   方法（p5.js → H5P）
     H5PBridge.goTo(i)        跳到第 i 頁／章節／書籤／節點（0 開始）
     H5PBridge.reset()        重新作答
     H5PBridge.showSolutions() 顯示答案
     H5PBridge.score()        { score, max }（同一題只算最後一次）
     H5PBridge.records        作答紀錄陣列
     H5PBridge.toCSV()        作答紀錄轉 CSV 文字
   ========================================================= */
const H5PBridge = (() => {
  const handlers = {};
  let H5P = null, inst = null, kind = "other", lib = "", pages = [];
  const records = [];
  const latest = new Map();            // subContentId → 最後一次作答
  let pageIndex = -1;

  const on = (name, fn) => (handlers[name] ||= []).push(fn);
  const emit = (name, data) => (handlers[name] || []).forEach(fn => { try { fn(data); } catch (e) { console.error(e); } });
  const strip = html => (html || "").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
  const pick = obj => (obj ? obj["zh-hant"] || obj["zh-TW"] || obj["en-US"] || Object.values(obj)[0] : "");

  // 這些題型是「容器」：它們自己發出的 answered/completed 不算一題
  const CONTAINERS = ["H5P.CoursePresentation", "H5P.InteractiveBook", "H5P.InteractiveVideo", "H5P.QuestionSet",
    "H5P.BranchingScenario", "H5P.Column", "H5P.SingleChoiceSet"];
  const libOf = st => {
    const c = st.context && st.context.contextActivities && st.context.contextActivities.category;
    const id = c && c[0] && c[0].id || "";
    return (/library\/(H5P\.[\w.]+)-/.exec(id) || [])[1] || "";
  };

  // xAPI 裡寫的題型名稱，例如 http://h5p.org/libraries/H5P.MemoryGame-1.3 → H5P.MemoryGame
  const typeOf = st => {
    const c = st.context && st.context.contextActivities && st.context.contextActivities.category;
    return (/libraries\/(H5P\.\w+)-/.exec(c && c[0] && c[0].id || "") || [])[1] || "";
  };
  // 作答內容改成看得懂的文字：選擇題的 "0" → 選項文字；填空的 "a[,]b" → a、b
  function readable(response, def) {
    const parts = String(response == null ? "" : response).split("[,]");
    const names = new Map((def.choices || []).map(c => [String(c.id), strip(pick(c.description))]));
    if (parts.every(p => p === "")) return parts.length > 1 ? "（未作答）" : "";
    return parts.map(p => names.get(p) || p || "＿").join("、");
  }
  function clearRecords() { records.length = 0; latest.clear(); }

  function setPage(i) {
    if (i === pageIndex || i == null || i < 0) return;
    pageIndex = i;
    emit("page", { index: i, total: pages.length, label: pages[i] || `第 ${i + 1} 頁` });
  }

  /* ---------- index.html 載入完成後呼叫 ---------- */
  function attach(innerH5P, instance, library, title = "") {
    H5P = innerH5P; inst = instance; lib = library;
    kind = { "H5P.CoursePresentation": "cp", "H5P.InteractiveBook": "ib", "H5P.InteractiveVideo": "iv",
             "H5P.BranchingScenario": "bs", "H5P.QuestionSet": "qs", "H5P.GameMap": "gm" }[lib] || "other";
    const p = inst.params || inst.options || {};

    /* ① 各題型的「頁」是什麼 */
    if (kind === "cp") {
      pages = (inst.slides || p.presentation && p.presentation.slides || []).map((s, i) =>
        strip(s.keywords && s.keywords[0] && s.keywords[0].main) || (i === (inst.slides || []).length - 1 && inst.showSummarySlide !== false ? "總結" : `投影片 ${i + 1}`));
      inst.on("changedSlide", e => setPage(e.data));
      setPage(inst.getCurrentSlideIndex ? inst.getCurrentSlideIndex() : 0);
    } else if (kind === "ib") {
      pages = (p.chapters || []).map((c, i) => (c.metadata && c.metadata.title) || `章節 ${i + 1}`);
      setInterval(() => setPage(inst.getActiveChapter()), 200);   // 互動書換章後才更新編號，用輪詢最穩
    } else if (kind === "iv") {
      const bm = ((p.assets || p.interactiveVideo && p.interactiveVideo.assets || {}).bookmarks || [])
        .slice().sort((a, b) => a.time - b.time);
      pages = bm.map(b => strip(b.label));
      inst._bridgeBookmarks = bm;
      setInterval(() => {
        const v = inst.video;
        if (!v || !v.getCurrentTime) return;
        const now = v.getCurrentTime() || 0, duration = v.getDuration ? v.getDuration() || 0 : 0;
        emit("time", { now, duration });
        let i = -1; bm.forEach((b, k) => { if (now >= b.time) i = k; });
        if (i >= 0) setPage(i);
      }, 250);
    } else if (kind === "bs") {
      const nodes = p.content || (p.branchingScenario && p.branchingScenario.content) || [];
      pages = nodes.map((n, i) => {
        const q = n.type && n.type.params && n.type.params.branchingQuestion;   // 選擇題節點：用題目文字
        return q ? "❓" + strip(q.question) : (n.type && n.type.metadata && n.type.metadata.title) || `節點 ${i}`;
      });
      inst.on("navigated", e => { const id = e.data && e.data.nextContentId; if (id >= 0) setPage(id); });
      inst.on("restarted", () => { pageIndex = -1; setPage(0); });
      setPage(0);
    } else if (kind === "qs") {
      // 題組的設定和「目前第幾題」都沒有公開，改看 iframe 裡的畫面
      const doc = H5P.jQuery ? H5P.jQuery("body")[0].ownerDocument : null;
      inst._bridgeDoc = doc;
      pages = doc ? [...doc.querySelectorAll(".questionset .question-container")].map((q, i) => `第 ${i + 1} 題`) : [];     // iframe 裡的 document
      setInterval(() => {
        if (!doc) return;
        const qs = [...doc.querySelectorAll(".questionset .question-container")];
        const i = qs.findIndex(el => el.offsetParent !== null);
        if (i >= 0) setPage(i);
      }, 200);
    } else if (kind === "gm") {
      // 遊戲地圖：一個關卡 = 一頁；main.openExerciseId 是目前打開的關卡
      const stages = p.gamemapSteps.gamemap.elements;
      pages = stages.map((s, i) => strip(s.label) || `關卡 ${i + 1}`);
      setInterval(() => {
        const id = inst.main && inst.main.openExerciseId;
        if (id) setPage(stages.findIndex(s => s.id === id));
      }, 150);
      // 學生按 H5P 自己的「重新開始」時，紀錄也要一起歸零
      const resetTask = inst.resetTask.bind(inst);
      inst.resetTask = (...args) => { resetTask(...args); clearRecords(); pageIndex = -1; emit("reset"); setPage(0); };
      setPage(0);
    }

    /* ② 作答：所有題型都用 xAPI */
    H5P.externalDispatcher.on("xAPI", e => {
      const st = e.data.statement;
      emit("xapi", st);
      const verb = st.verb.id.split("/").pop();
      // 記憶遊戲沒有 answered，只有全部翻完的 completed，在遊戲地圖裡也算一題
      const memoryDone = kind === "gm" && verb === "completed" && typeOf(st) === "H5P.MemoryGame";
      if (verb !== "answered" && !memoryDone) return;
      if (kind === "gm" && inst.main.isShowingSolutions) return;   // 顯示答案時不計分
      const from = libOf(st);
      if (CONTAINERS.includes(from)) return;                      // 容器的總結不算一題
      const def = st.object && st.object.definition || {};
      const s = st.result && st.result.score || {};
      const ext = st.object.definition && st.object.definition.extensions || {};
      let id = ext["http://h5p.org/x-api/h5p-subContentId"] || st.object.id;
      // 遊戲地圖裡的單選題組：每一小題的編號都一樣，要加上題目和選項才分得出來
      if (kind === "gm" && typeOf(st) === "H5P.SingleChoiceSet") id += "|" + strip(pick(def.description)) +
        "|" + (def.choices || []).map(c => strip(pick(c.description))).sort().join("|");     // 題目文字可能相同，連選項一起比
      const r = {
        time: new Date().toLocaleTimeString("zh-TW", { hour12: false }),
        page: pageIndex + 1,
        question: strip(pick(def.description)) || (kind === "gm" && pages[pageIndex]) || strip(pick(def.name)) || from,
        response: readable(st.result && st.result.response, def) || (memoryDone ? "全部配對完成" : ""),
        correct: st.result && st.result.success != null ? !!st.result.success : s.max > 0 && s.raw === s.max,
        score: s.raw || 0, max: s.max || 0,
        type: def.interactionType || typeOf(st).replace("H5P.", "") || from, id
      };
      records.push(r);
      latest.set(id, r);
      emit("answer", r);
    });

    emit("ready", { library: lib, kind, title, pages });
  }

  /* ---------- p5.js → H5P ---------- */
  // 遊戲地圖：打開第 i 關。鎖住的關卡也打得開（老師示範、點頁籤跳關用）
  function openStage(i) {
    const m = inst.main, stage = inst.params.gamemapSteps.gamemap.elements[i];
    if (!m || !stage || m.openExerciseId === stage.id) return;
    clearInterval(inst._bridgeOpening);
    m.confirmationDialog.hide();
    if (m.openExerciseId) m.handleExerciseScreenClosed();          // 先關掉目前的關卡，等動畫結束再開下一關
    const t0 = Date.now();
    inst._bridgeOpening = setInterval(() => {
      if (m.openExerciseId && Date.now() - t0 < 3000) return;
      clearInterval(inst._bridgeOpening);
      if (m.contentDOM.classList.contains("display-none")) {       // 還停在開始或結束畫面 → 先回到地圖
        m.startScreen.hide(); m.endScreen.hide(); m.show();
      }
      m.handleStageClicked(stage.id);
    }, 50);
  }
  function goTo(i) {
    if (!inst) return;
    if (kind === "cp") inst.jumpToSlide(i);
    else if (kind === "ib") inst.trigger("newChapter", {
      h5pbookid: inst.contentId,
      chapter: "h5p-interactive-book-chapter-" + inst.params.chapters[i].subContentId, section: 0 });
    else if (kind === "iv") { const b = inst._bridgeBookmarks[i]; if (b) { inst.video.seek(b.time); inst.video.play(); } }
    else if (kind === "bs") inst.trigger("navigated", { nextContentId: i });
    else if (kind === "qs") {
      // 題組：按下方的進度點最穩；沒有進度點就用 moveQuestion（往前／往後幾題）
      const dot = inst._bridgeDoc && inst._bridgeDoc.querySelectorAll(".progress-dot")[i];
      if (dot) dot.click(); else inst.moveQuestion(i - Math.max(pageIndex, 0));
    }
    else if (kind === "gm") openStage(i);
    else console.warn("這個題型沒有『頁』可以跳：", lib);
  }
  function reset() {
    if (!inst) return;
    if (kind === "gm") { clearInterval(inst._bridgeOpening); inst.resetTask(); return; }   // 清紀錄寫在 attach() 的 gm 段落
    clearRecords(); emit("reset");
    if (kind === "bs") inst.trigger("restarted");
    else if (inst.resetTask) inst.resetTask();
    emit("page", { index: Math.max(pageIndex, 0), total: pages.length, label: pages[pageIndex] || "" });
  }
  const showSolutions = () => inst && inst.showSolutions && inst.showSolutions();
  function score() {
    // 有些題型（互動書、簡報）自己會算總分；沒有就用作答紀錄加總
    // 遊戲地圖：滿分用 H5P 的，得分用「每題最後一次」加總
    let sc = 0, mx = 0;
    latest.forEach(r => { sc += r.score; mx += r.max; });
    if (inst && inst.getMaxScore && inst.getScore) {
      try { const m = inst.getMaxScore(), g = inst.getScore(); if (m && typeof g === "number") { mx = m; if (kind !== "gm") sc = g; } } catch (e) {}
    }
    return { score: sc, max: mx };
  }
  function toCSV() {
    const head = ["時間", "頁", "題目", "作答", "對錯", "得分", "滿分", "題型", "列入總分"];
    const total = score();
    const q = v => `"${String(v).replace(/"/g, '""')}"`;
    return "﻿" + [head, ...records.map(r => [r.time, r.page, r.question, r.response, r.correct ? "對" : "錯", r.score, r.max, r.type, latest.get(r.id) === r ? "是" : "否（後來有重答）"]),
      ["", "", "總分（同一題只算最後一次）", "", "", total.score, total.max, "", ""]]
      .map(row => row.map(q).join(",")).join("\n");
  }

  return {
    on, attach, goTo, reset, showSolutions, score, toCSV, records,
    get kind() { return kind; }, get library() { return lib; }, get pages() { return pages; },
    get page() { return pageIndex; }, get instance() { return inst; }
  };
})();
