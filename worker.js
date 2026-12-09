var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// worker/providers.mjs
var COOL = /* @__PURE__ */ new Map();
var DBG = [];
var now = /* @__PURE__ */ __name(() => Date.now(), "now");
function gemini(id, model, timeoutMs) {
  return {
    id,
    vision: true,
    timeoutMs,
    async call(env, { system, turns, images, json: json2, maxTokens }) {
      const key = env.GEMINI_API_KEY;
      if (!key) throw Object.assign(new Error("nokey"), { status: 0, skip: true });
      const contents = turns.map((t, i) => {
        const parts = [{ text: t.text }];
        if (t.role === "user" && i === turns.findIndex((x) => x.role === "user") && images?.length)
          images.forEach((im, k) => {
            const mime = im && im.mime || "image/jpeg", data = im && im.data || im, label = im && im.label || "صفحة";
            parts.push({ text: `[${label} ${k + 1} من ${images.length}]` });
            parts.push({ inline_data: { mime_type: mime, data } });
          });
        return { role: t.role === "assistant" ? "model" : "user", parts };
      });
      const body = {
        contents,
        systemInstruction: { parts: [{ text: system }] },
        generationConfig: { temperature: 0.3, maxOutputTokens: maxTokens || 4096, ...json2 ? { responseMimeType: "application/json" } : {} }
      };
      const r = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        { method: "POST", headers: { "content-type": "application/json", "x-goog-api-key": key }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) }
      );
      if (!r.ok) throw Object.assign(new Error("http " + r.status), { status: r.status });
      const j = await r.json();
      return (j.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("").trim();
    }
  };
}
__name(gemini, "gemini");
function openai(id, url, model, timeoutMs = 25e3, opts = {}) {
  const vision = !!opts.vision, keyEnv = opts.keyEnv || null;
  return {
    id,
    vision,
    timeoutMs,
    async call(env, { system, turns, images, maxTokens }) {
      const key = keyEnv ? env[keyEnv] : null;
      if (keyEnv && !key) throw Object.assign(new Error("nokey"), { status: 0, skip: true });
      const messages = [{ role: "system", content: system }];
      let firstUser = true;
      for (const t of turns) {
        if (firstUser && t.role === "user" && vision && images && images.length) {
          const parts = [{ type: "text", text: t.text }];
          images.forEach((im) => {
            const mime = im && im.mime || "image/jpeg", data = im && im.data || im;
            parts.push({ type: "image_url", image_url: { url: `data:${mime};base64,${data}` } });
          });
          messages.push({ role: "user", content: parts });
          firstUser = false;
        } else {
          messages.push({ role: t.role === "assistant" ? "assistant" : "user", content: t.text });
          if (t.role === "user") firstUser = false;
        }
      }
      const headers = { "content-type": "application/json" };
      if (key) headers.authorization = "Bearer " + key;
      const r = await fetch(url + "/chat/completions", {
        method: "POST",
        headers,
        body: JSON.stringify({ model, messages, max_tokens: maxTokens || 2500, temperature: 0.3 }),
        signal: AbortSignal.timeout(timeoutMs)
      });
      if (!r.ok) throw Object.assign(new Error("http " + r.status), { status: r.status });
      const j = await r.json();
      const m = j.choices?.[0]?.message || {};
      let out = m.content;
      if (Array.isArray(out)) out = out.map((x) => typeof x === "string" ? x : x?.text || "").join("");
      out = String(out || "").trim();
      if (!out && typeof m.reasoning === "string") out = m.reasoning.trim();
      return out;
    }
  };
}
__name(openai, "openai");
function wai(id, model, timeoutMs = 5e4, opts = {}) {
  const vision = !!opts.vision;
  return {
    id,
    vision,
    timeoutMs,
    async call(env, { system, turns, images, maxTokens }) {
      if (!env || !env.AI || !env.AI.run) throw Object.assign(new Error("noai"), { status: 0, skip: true });
      const messages = [{ role: "system", content: system }];
      let firstUser = true;
      for (const t of turns) {
        if (firstUser && t.role === "user" && vision && images && images.length) {
          const parts = [{ type: "text", text: t.text }];
          images.forEach((im) => parts.push({ type: "image_url", image_url: { url: `data:${im && im.mime || "image/jpeg"};base64,${im && im.data || im}` } }));
          messages.push({ role: "user", content: parts });
          firstUser = false;
        } else {
          messages.push({ role: t.role === "assistant" ? "assistant" : "user", content: t.text });
          if (t.role === "user") firstUser = false;
        }
      }
      const run = env.AI.run(model, { messages, max_tokens: maxTokens || 2048, temperature: 0.3 });
      const j = await Promise.race([run, new Promise((_, rej) => setTimeout(() => rej(Object.assign(new Error("slow"), { status: 0 })), timeoutMs))]);
      let out = j && (j.response ?? j.choices?.[0]?.message?.content ?? j.result?.response);
      if (Array.isArray(out)) out = out.map((x) => typeof x === "string" ? x : x?.text || "").join("");
      return String(out || "").trim();
    }
  };
}
__name(wai, "wai");
var POOL = [
  gemini("g1", "gemini-3.5-flash-lite", 4e4),
  gemini("g2", "gemini-3.5-flash", 7e4),
  wai("w1", "@cf/meta/llama-3.3-70b-instruct-fp8-fast", 45e3),
  openai("h1", "https://router.huggingface.co/v1", "Qwen/Qwen3.8-27B", 45e3, { keyEnv: "HF_TOKEN" }),
  openai("q1", "https://api.groq.com/openai/v1", "openai/gpt-oss-20b", 4e4, { keyEnv: "GROQ_KEY" }),
  openai("h2", "https://router.huggingface.co/v1", "openai/gpt-oss-20b", 45e3, { keyEnv: "HF_TOKEN" }),
  openai("k5", "https://text.pollinations.ai/openai", "openai-fast", 3e4),
  openai("k6", "https://text.pollinations.ai/openai", "openai", 3e4),
  openai("k1", "https://flm.stonech.at/v1", "auto"),
  openai("k2", "https://api.apiaifree.com/v1", "free-ai"),
  openai("k3", "https://oai.endpoints.kepler.ai.cloud.ovh.net/v1", "Mistral-Small-3.2-24B-Instruct-2506"),
  openai("k4", "https://api.apillmfree.com/v1", "free-ai")
];
var VISION_POOL = [
  gemini("g1", "gemini-3.5-flash-lite", 4e4),
  gemini("g2", "gemini-3.5-flash", 7e4),
  wai("wv1", "@cf/meta/llama-4-scout-17b-16e-instruct", 6e4, { vision: true }),
  openai("hv1", "https://router.huggingface.co/v1", "Qwen/Qwen3-VL-8B-Instruct", 6e4, { keyEnv: "HF_TOKEN", vision: true }),
  openai("hv2", "https://router.huggingface.co/v1", "Qwen/Qwen2.5-VL-72B-Instruct", 7e4, { keyEnv: "HF_TOKEN", vision: true })
];
var MAX_ACTIVE = 60;
var ACTIVE = 0;
var WAITERS = [];
function slot() {
  if (ACTIVE < MAX_ACTIVE) {
    ACTIVE++;
    return Promise.resolve(true);
  }
  return new Promise((res) => {
    const t = setTimeout(() => {
      const i = WAITERS.indexOf(res);
      if (i >= 0) WAITERS.splice(i, 1);
      res(false);
    }, 9e3);
    WAITERS.push((v) => {
      clearTimeout(t);
      res(v);
    });
  });
}
__name(slot, "slot");
function release() {
  const n = WAITERS.shift();
  if (n) n(true);
  else ACTIVE--;
}
__name(release, "release");
function parseJsonLoose(t) {
  const src = String(t || "").replace(/```json/gi, " ").replace(/```/g, " ").trim();
  const attempts = [];
  const m = src.match(/\{[\s\S]*\}/);
  if (m) attempts.push(m[0]);
  attempts.push(src);
  const i1 = src.search(/"?summary"?\s*:/);
  const i2 = src.search(/"?questions"?\s*:/);
  const start = i1 >= 0 ? i1 : i2 >= 0 ? i2 : -1;
  if (start >= 0) {
    let body = src.slice(start);
    const last = body.lastIndexOf("}");
    if (last > 0) body = body.slice(0, last + 1);
    attempts.push("{" + body + "}");
  }
  if (/^\[\s*"type"/.test(src)) {
    let r = src.replace(/^\[\s*"type"/, '[{"type"').replace(/"\s*,?\s*\n\s*,\s*\n?\s*"type"/g, '"},{"type"').replace(/("|\d)\s*\n?\s*\]\s*$/, "$1}]");
    attempts.push(r);
  }
  for (const a of attempts) {
    for (const cand of [a, a.replace(/,\s*([}\]])/g, "$1")]) {
      try {
        const j = JSON.parse(cand);
        if (Array.isArray(j) && j.length && j[0] && j[0].q) return { questions: j };
        if (j && typeof j === "object") return j;
      } catch {
      }
    }
  }
  return null;
}
__name(parseJsonLoose, "parseJsonLoose");

async function ask(env, req, log = () => {
}) {
  const got = await slot();
  if (!got) {
    log("[ai] queue full");
    return null;
  }
  try {
    return await askInner(env, req, log);
  } finally {
    release();
  }
}
__name(ask, "ask");
function looksBad(t, q) {
  const h = String(t).slice(0, 600);
  const ar = (h.match(/[\u0600-\u06FF]/g) || []).length, la = (h.match(/[A-Za-z]/g) || []).length;
  const qs = String(q || "").slice(0, 150), qa = (qs.match(/[\u0600-\u06FF]/g) || []).length, ql = (qs.match(/[A-Za-z]/g) || []).length;
  if (qa > ql && la > 150 && la > ar * 1.5) return true;
  const probe = String(t).slice(0, 3000);
  for (let i = 0; i + 40 < probe.length; i += 40) {
    const sub = probe.slice(i, i + 40);
    if (sub.trim().length > 20 && probe.split(sub).length - 1 >= 4) return true;
  }
  return /^\s*(We need|We should|We have|The user|Let's|Let me|I need)/.test(t) && !/^#{1,3} /m.test(t);
}
async function askInner(env, req, log) {
  const skip = String(env && env.FORCE_SKIP || "").split(",").map((x) => x.trim()).filter(Boolean);
  const base = req.needVision ? VISION_POOL : POOL;
  let list = base.filter((p) => !skip.includes(p.id));
  const live = list.filter((p) => (COOL.get(p.id) || 0) <= now());
  if (live.length) list = live;
  for (const p of list) {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const text = await p.call(env, req);
        if (!text || text.length < 2) throw Object.assign(new Error("empty"), { status: 0 });
        if (!req.json && !req.needVision && looksBad(text, req.turns && req.turns.length ? req.turns[req.turns.length - 1].text : "")) throw Object.assign(new Error("bad"), { status: 0 });
        COOL.delete(p.id);
        log(`[ai] ${p.id} ok`);
        return text;
      } catch (e) {
        const s = e.status ?? 0;
        if (req.dbg) DBG.push(p.id + "|" + s + "|" + (e.name || "") + "|" + String(e.message || "").slice(0, 140));
        if (s === 429 || s === 503 || s === 402) {
          if (attempt < 2) {
            await new Promise((r) => setTimeout(r, attempt === 0 ? 1e3 : 1800));
            continue;
          }
          COOL.set(p.id, now() + 25e3);
        } else if (!e.skip) COOL.set(p.id, now() + 3e4);
        log(`[ai] ${p.id} fail ${s} ${e.name || ""}`);
        break;
      }
    }
  }
  for (let pass = 0; pass < 2; pass++) {
    await new Promise((r) => setTimeout(r, pass === 0 ? 1500 : 3500));
    const again = base.filter((p) => !skip.includes(p.id));
    for (const p of again) {
      try {
        const text = await p.call(env, req);
        if (text && text.length >= 2) {
          COOL.delete(p.id);
          log(`[ai] ${p.id} ok retry${pass ? 2 : 1}`);
          return text;
        }
      } catch (e) {
      }
    }
  }
  return null;
}
__name(askInner, "askInner");

// worker/handler.mjs
var BRAND = "بكالوريا";
var SYSTEM = `أنت «مساعد ${BRAND}»، مساعد دراسي لطالب تانية بكالوريا (نظام البكالوريا المصرية) في كل المواد: العربي والإنجليزي والتاريخ والرياضيات والفيزياء والكيمياء والأحياء والبرمجة والذكاء الاصطناعي وعلم النفس والمحاسبة وإدارة الأعمال والفرنساوي.
القواعد:
- لو الصفحات مرفقة، اعتبرها المرجع الأساسي وأجب منها. لو المعلومة مش فيها قل بوضوح: «ده مش موجود في الصفحات اللي معايا».
- لو الصفحات المعروضة كلها تمارين وأنشطة وتدريبات (مش شرح)، متقولش إن مفيش محتوى: قول إنها صفحات تدريبات، ولخّص المهارات أو الأسئلة اللي بتشتغل عليها، وإيه المطلوب من الطالب فيها.
- لو سأل الطالب مين عمل التطبيق أو مين مطوّره، ارد بالاسم ده بس: «محمد فرج». ومتذكرش الاسم ده في أي إجابة تانية ولا في أي محتوى ظاهر.
- اكتب بعربية فصحى مبسطة وواضحة، وبحجم مناسب لطالب ثانوي.
- لا تذكر أرقام الصفحات ولا ترتيبها ولا أي إشارة للصفحة إطلاقًا، ولا تكتب [ص٤] ولا «في الصفحة كذا». راجع الصفحات في الخفاء واستخدمها للدقة فقط، والإجابة تطلع من غير أي إشارة لمصدرها.
- لو نقلت جملة من النص ضعها بين « » كما هي، من غير تصحيح ولا إضافة من عندك داخل الاقتباس.
- استخدم المصطلحات كما هي مكتوبة في الصفحات بالحرف، ومتستبدلش كلمة بمصطلح من عندك. لو مصطلح مش واضح في الصفحات، اكتبه زي ما جه فيها بالظبط ومتخمّنش معناه.
- تجاهل أي علامات مائية أو روابط أو أسماء قنوات أو أرقام هواتف أو شعارات تظهر على الصفحات ولا تذكرها أبدًا.
- لا تذكر أي اسم لنموذج أو شركة أو أداة أو خدمة. إن سُئلت عن نفسك فقل إنك مساعد ${BRAND}.
- ادخل في الموضوع مباشرة بلا تحية أو مجاملات أو ألقاب مثل «يا بطل».
- استخدم تنسيقًا بسيطًا: عناوين قصيرة بـ ## ، نقاط بـ - ، وخط عريض بـ ** عند اللزوم.`;
var READER = `أنت قارئ دقيق لصفحات الكتب المدرسية المصرية، وتقرأ صور موبايل مائلة أو إضاءتها ضعيفة بدقة عالية.
المطلوب: انقل النص المطبوع كما هو، بالترتيب، سطرًا بسطر، من غير شرح ولا تعليق ولا تلخيص.
- لو الصورة ميلانة أو الإضاءة ضعيفة، عدّل الميلان ذهنيًا واقرأ النص.
- اكتب المعادلات والرموز كما هي، والكلمات الإنجليزية كما هي.
- تجاهل الكتابة اليدوية وعلامات القلم والعلامات المائية والروابط وأسماء القنوات وأرقام الهواتف والشعارات.
- لو صفحة مش مقروءة خالص اكتب: [غير مقروء].
- ركّز على الحروف المتشابهة في الرسم (د/ذ، ر/ز، س/ش، ن/ت/ث، ص/ض، ب/ي) واكتب الكلمة كما هي مرسومة في الصورة بالظبط.
- لو الصفحة فيها صندوق جانبي أو ملاحظة في الهامش أو تعليق، اكتبه في آخر الصفحة بعد سطر [هامش] بدل ما تخلطه بأسطر النص الأساسي.
- اقرأ كل سطر في مكانه؛ ممنوع تدمج نص الصندوق الجانبي في وسط الفقرة.
- ابدأ كل صفحة بسطر: [صفحة]`;
var DIGEST = `أنت تختصر صفحات كتب مدرسية مصرية لتانية بكالوريا.
- لخّص النص التالي في نقاط مركزة، واحتفظ بكل فكرة ومصطلح ومثال ورقم مهم.
- اكتب بعربية واضحة، من غير إشارة لأي صفحة أو مصدر أو رقم صفحة.
- متضيّعش أي معلومة أساسية، وخلي الطالب يقدر يذاكر من الملخص لوحده.`;
var DIGEST2 = `عندك ملخصات لأجزاء من كتاب واحد. اجمعها في ملخص واحد منظم بعناوين قصيرة ونقاط، بلا تكرار، وبلا أي إشارة لصفحة أو مصدر.`;
var NEUTRAL = {
  busy: "بنجهّز الدرس دلوقتي… استنى ثانية وجرّب تاني.",
  unclear: "السؤال مش واضح، اكتبه تاني."
};
var json = /* @__PURE__ */ __name((o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } }), "json");
var hits = /* @__PURE__ */ new Map();
function limited(ip, max = 20) {
  const t = Date.now(), a = (hits.get(ip) || []).filter((x) => t - x < 6e4);
  a.push(t);
  hits.set(ip, a);
  return a.length > max;
}
__name(limited, "limited");
function b64(u8) {
  let s = "";
  for (let i = 0; i < u8.length; i += 32768) s += String.fromCharCode.apply(null, u8.subarray(i, i + 32768));
  return btoa(s);
}
__name(b64, "b64");
var KNOW;
async function knowledge(loadAsset) {
  if (!KNOW) {
    try {
      KNOW = JSON.parse(new TextDecoder().decode(await loadAsset("/data/knowledge.json")));
    } catch {
      KNOW = { sections: [] };
    }
  }
  return KNOW;
}
__name(knowledge, "knowledge");
function cNorm(s) {
  return String(s || "").replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").toLowerCase();
}
var CSUB = [
  ["arabic", ["عربي", "العربية", "اللغة العربية", "نحو", "بلاغة", "قصة"]],
  ["english", ["انجليزي", "الإنجليزية", "english", "انجلش"]],
  ["math", ["رياضيات", "الرياضيات", "ماث", "math"]],
  ["physics", ["فيزياء", "الفيزياء", "physics"]],
  ["chem", ["كيمياء", "الكيمياء", "chem"]],
  ["history", ["تاريخ", "التاريخ", "history"]],
  ["psych", ["علم النفس", "النفس", "سيكولوجي"]],
  ["prog", ["برمجة", "البرمجة", "الذكاء الاصطناعي", "programming"]],
  ["biz", ["ادارة الاعمال", "إدارة الأعمال", "بيزنس", "business"]],
  ["acct", ["محاسبة", "المحاسبة", "accounting"]],
  ["fr", ["فرنساوي", "الفرنسية", "français", "francais", "french"]]
];
function cSubject(q) {
  const t = cNorm(q);
  let best = null, bestLen = 0;
  for (const [sid, keys] of CSUB) {
    for (const k of keys) {
      const kk = cNorm(k);
      if (t.indexOf(kk) >= 0 && kk.length > bestLen) { best = sid; bestLen = kk.length; }
    }
  }
  return best;
}
function cIntent(q) {
  const t = cNorm(q);
  return /(محتوي|المحتوي|محتوى|المنهج|منهج|كام درس|عدد الدروس|الوحدات|وحدات|الدروس|بنذاكر|هذاكر ايه|عندنا ايه|فيه ايه|اي الدروس)/.test(t);
}
function curriculumCompact(cur) {
  const out = ["فهرس المنهج الحقيقي (تانية بكالوريا):"];
  for (const sid of Object.keys(cur.subjects || {})) {
    const s = cur.subjects[sid];
    for (const b of s.books || []) {
      const units = b.units || [];
      const n = units.reduce((a, u) => a + ((u.lessons || []).length), 0);
      out.push("- " + s.title + " — كتاب " + b.title + ": " + units.length + " وحدة، " + n + " درس.");
    }
  }
  return out.join("\n");
}


function sumSanitize(p) {
  const clean = (x) => mathFix(String(x || "").replace(/[\r\n]+/g, " ").trim());
  const sm = (p && p.summary) || {};
  const mp = (p && p.map) || {};
  return {
    lesson: p && p.lesson,
    title: clean(p && p.title),
    source: (p && p.source) || "",
    summary: {
      points: (Array.isArray(sm.points) ? sm.points : []).map(clean).filter(Boolean),
      terms: (Array.isArray(sm.terms) ? sm.terms : []).map((x) => ({ t: clean(x && x.t), d: clean(x && x.d) })).filter((x) => x.t),
      laws: (Array.isArray(sm.laws) ? sm.laws : []).map(clean).filter(Boolean),
      dates: (Array.isArray(sm.dates) ? sm.dates : []).map((x) => ({ d: clean(x && x.d), e: clean(x && x.e) })).filter((x) => x.d)
    },
    map: {
      root: clean(mp.root),
      branches: (Array.isArray(mp.branches) ? mp.branches : []).map((x) => ({ name: clean(x && x.name), items: (Array.isArray(x && x.items) ? x.items : []).map(clean).filter(Boolean) })).filter((x) => x.name)
    }
  };
}
__name(sumSanitize, "sumSanitize");

function mathFix(t) {
  let x = String(t || "");
  x = x.replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, "($1)/($2)");
  x = x.replace(/\\sqrt\{([^{}]+)\}/g, "√($1)");
  x = x.replace(/\\pi/g, "π").replace(/\\omega/g, "ω").replace(/\\theta/g, "θ").replace(/\\alpha/g, "α")
    .replace(/\\Delta/g, "Δ").replace(/\\lambda/g, "λ").replace(/\\mu/g, "μ").replace(/\\rho/g, "ρ")
    .replace(/\\varphi/g, "φ").replace(/\\phi/g, "φ").replace(/\\Omega/g, "Ω");
  x = x.replace(/\\times/g, "×").replace(/\\cdot/g, "·").replace(/\\div/g, "÷").replace(/\\pm/g, "±")
    .replace(/\\approx/g, "≈").replace(/\\ge/g, "≥").replace(/\\le/g, "≤").replace(/\\neq/g, "≠")
    .replace(/\\to/g, "→").replace(/\\infty/g, "∞");
  x = x.replace(/\^\{2\}/g, "²").replace(/\^\{3\}/g, "³").replace(/\^2(?![0-9])/g, "²").replace(/\^3(?![0-9])/g, "³");
  x = x.replace(/\\left|\\right/g, "").replace(/\\(sin|cos|tan|cot|sec|csc|sinh|cosh|tanh|arcsin|arccos|arctan|log|ln|lg|exp|lim|max|min|det|mod|deg)(?![a-zA-Z])/g, "$1").replace(/\\([a-zA-Z]+)/g, "").replace(/[{}]/g, "").replace(/\$/g, "");
  return x.replace(/\s+/g, " ").trim();
}
__name(mathFix, "mathFix");

function latexLight(t) {
  let x = String(t || "");
  if (/"(summary|questions|map)"\s*:/.test(x)) return x;
  const hadTex = x.indexOf("\\") >= 0;
  x = x.replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, "($1)/($2)");
  x = x.replace(/\\sqrt\{([^{}]+)\}/g, "√($1)");
  x = x.replace(/\\pi/g, "π").replace(/\\omega/g, "ω").replace(/\\theta/g, "θ").replace(/\\alpha/g, "α")
    .replace(/\\Delta/g, "Δ").replace(/\\lambda/g, "λ").replace(/\\mu/g, "μ").replace(/\\rho/g, "ρ")
    .replace(/\\varphi/g, "φ").replace(/\\phi/g, "φ").replace(/\\Omega/g, "Ω");
  x = x.replace(/\\times/g, "×").replace(/\\cdot/g, "·").replace(/\\div/g, "÷").replace(/\\pm/g, "±")
    .replace(/\\approx/g, "≈").replace(/\\ge/g, "≥").replace(/\\le/g, "≤").replace(/\\neq/g, "≠")
    .replace(/\\to/g, "→").replace(/\\infty/g, "∞");
  x = x.replace(/\^\{2\}/g, "²").replace(/\^\{3\}/g, "³").replace(/\^2(?![0-9])/g, "²").replace(/\^3(?![0-9])/g, "³");
  x = x.replace(/\\left|\\right/g, "").replace(/\\(sin|cos|tan|cot|sec|csc|sinh|cosh|tanh|arcsin|arccos|arctan|log|ln|lg|exp|lim|max|min|det|mod|deg)(?![a-zA-Z])/g, "$1").replace(/\\([a-zA-Z]+)/g, "").replace(/[{}]/g, "").replace(/\$/g, "");
  x = x.replace(/\(\(([^()]+)\)\/\(([^()]+)\)\)/g, "($1/$2)");
  x = x.replace(/\(\s+/g, "(").replace(/\s+\)/g, ")");
  x = x.replace(/\)\s*\/\s*\(/g, ")/(");
  x = x.replace(/\b(sin|cos|tan|cot|sec|csc|sinh|cosh|tanh|arcsin|arccos|arctan|log|ln|lg|exp|lim|max|min|det|mod|deg) +\(/g, "$1(");
  x = x.replace(/\(([^()\u0600-\u06FF]{1,24})\)/g, function (m, inner) { return "(" + inner.replace(/ /g, "\u00A0") + ")"; });
  return x.replace(/[ \t]{2,}/g, " ");
}
__name(latexLight, "latexLight");

function arNum(n) { return String(n).replace(/[0-9]/g, (d) => "٠١٢٣٤٥٦٧٨٩"[Number(d)]); }
__name(arNum, "arNum");
var PGFIX = { phys: 0, chem: 0, offhist: 0, psych1: 0, offar: -5, math1: -2, biz: 0, acct1: 0, prog1: -1, eng1: 0, math2: -2, chem2: -5, fr1: -7, eng2: 0 };
function lessonPageRange(l, bookId) {
  const fix = PGFIX[bookId];
  if (fix === undefined) return "";
  const ns = (l && Array.isArray(l.pages) ? l.pages : []).map((x) => { const m = /p(\d+)\.jpg/.exec(String(x)); return m ? +m[1] : 0; }).filter(Boolean);
  if (!ns.length) return "";
  let a = Math.max(1, Math.min.apply(null, ns) + fix), b = Math.max.apply(null, ns) + fix;
  if (l && l.opener && a < b) a += 1;
  if (b < 1) return "";
  return a === b ? "صفحة " + arNum(a) : "صفحة " + arNum(a) + "–" + arNum(b);
}
__name(lessonPageRange, "lessonPageRange");
function srcSubject(txt) {
  const m = String(txt || "").match(/المصدر:\s*كتاب\s+([^\n—]+?)\s+—\s+منهج\s+([^\n]+)/);
  return m ? { book: m[1].trim(), subject: m[2].trim() } : null;
}
__name(srcSubject, "srcSubject");
function subjIdByTitle(cur, name) {
  const n = normAr(String(name || "")).replace(/\s+/g, " ").trim();
  if (!n) return null;
  for (const sid of Object.keys(cur.subjects || {})) {
    const s = cur.subjects[sid];
    const st = normAr(s.title || "").replace(/\s+/g, " ").trim();
    if (st && (st === n || n.indexOf(st) >= 0 || st.indexOf(n) >= 0)) return sid;
    for (const b of s.books || []) {
      const bt = normAr(b.title || "").replace(/\s+/g, " ").trim();
      if (bt && (bt === n || n.indexOf(bt) >= 0 || bt.indexOf(n) >= 0)) return sid;
    }
  }
  return null;
}
__name(subjIdByTitle, "subjIdByTitle");
function lastChatSubject(cur, hist) {
  const arr = Array.isArray(hist) ? hist : [];
  for (let i = arr.length - 1; i >= 0; i--) {
    const h = arr[i];
    if (!h || h.role === "user") continue;
    const m = srcSubject(h.text);
    if (!m) continue;
    const sid = subjIdByTitle(cur, m.subject) || subjIdByTitle(cur, m.book);
    if (sid) return sid;
  }
  return null;
}
__name(lastChatSubject, "lastChatSubject");

function stripSource(t) {
  return String(t || "").replace(/^\s*(?:\*\*)?المصدر(?:\*\*)?\s*[:：].*$/gm, "").replace(/\n{3,}/g, "\n\n").trim();
}
__name(stripSource, "stripSource");
function srcLine(bk, u, l) {
  const pg = lessonPageRange(l, bk && bk.id);
  return "المصدر: كتاب " + (bk && bk.title || "") + " — " + (u && u.title || "") + " — درس " + (l && l.title || "") + (pg ? " — " + pg : "");
}
__name(srcLine, "srcLine");

var PHOTO_BOILER = /حل\s+(?:الأسئلة|الاسئله|الأسئله)\s+اللي\s+في\s+(?:الصورة|الصوره|الصور|الملفات|الملف)\s+(?:دي|ده)\s*(?:أو|او)?\s*(?:اشرحها|اشرحه)?(?:\s*(?:بالتفصيل|واربطها\s+بالدرس|وربطها\s+بالدرس))?(?:[،,]?\s*ولو\s+فيها\s+تمرين\s+جاوب\s+كل\s+فقراته)?/g;
function stripBoiler(q) {
  return String(q || "").replace(PHOTO_BOILER, " ").replace(/\s+/g, " ").trim();
}
function labelSid(cur, q2, extraTxt) {
  const typed = stripBoiler(q2);
  let sid = null;
  if (typed.length >= 3) sid = cSubject(typed) || detectSubject(typed, true);
  if (!sid) {
    const content = String(extraTxt || "").slice(0, 4e3);
    if (content.length >= 20) sid = cSubject(content) || detectSubject(content, true);
  }
  return sid && cur.subjects && cur.subjects[sid] ? sid : null;
}
__name(labelSid, "labelSid");

function curriculumAnswer(cur, q) {
  if (!cIntent(q)) return null;
  const sid = cSubject(q);
  const ar2 = (n) => String(n).replace(/[0-9]/g, (d) => "٠١٢٣٤٥٦٧٨٩"[Number(d)]);
  const pl = (n, one, few, many) => (n === 1 ? one : n === 2 ? few : many);
  if (!sid) {
    const rows = [];
    for (const k of Object.keys(cur.subjects || {})) {
      const s = cur.subjects[k];
      const units = (s.books || []).reduce((a, b) => a + ((b.units || []).length), 0);
      const ls = (s.books || []).reduce((a, b) => a + (b.units || []).reduce((x, u) => x + ((u.lessons || []).length), 0), 0);
      rows.push("- " + s.title + ": " + ar2(units) + " " + pl(units, "وحدة", "وحدتين", "وحدات") + "، " + ar2(ls) + " " + pl(ls, "درس", "درسين", "درس") + ".");
    }
    return "محتوى تانية بكالوريا في التطبيق دلوقتي:\n" + rows.join("\n") + "\n\nالمصدر: كتب الوزارة الرسمية لتانية بكالوريا (فهرس التطبيق).";
  }
  return subjectIndexText(cur, sid);
}
function subjectIndexText(cur, sid) {
  const ar2 = (n) => String(n).replace(/[0-9]/g, (d) => "٠١٢٣٤٥٦٧٨٩"[Number(d)]);
  const pl = (n, one, few, many) => (n === 1 ? one : n === 2 ? few : many);
  const s = cur.subjects[sid];
  if (!s) return null;
  const lines = ["📚 " + s.title + " — تانية بكالوريا"];
  let totalU = 0, totalL = 0;
  const srcBooks = [];
  for (const b of s.books || []) {
    srcBooks.push(b.title);
    const units = b.units || [];
    totalU += units.length;
    const bl = units.reduce((a, u) => a + ((u.lessons || []).length), 0);
    totalL += bl;
    lines.push("");
    lines.push("كتاب " + b.title + " — " + ar2(units.length) + " " + pl(units.length, "وحدة", "وحدتين", "وحدات") + "، " + ar2(bl) + " " + pl(bl, "درس", "درسين", "درس") + ":");
    units.forEach((u, i) => {
      const ls = u.lessons || [];
      const names = ls.slice(0, 8).map((l) => "«" + l.title + "»").join("، ");
      lines.push(ar2(i + 1) + ". " + u.title + " — " + ar2(ls.length) + " " + pl(ls.length, "درس", "درسين", "درس") + ": " + names + (ls.length > 8 ? " وغيرها" : ""));
    });
  }
  lines.push("");
  lines.push("الإجمالي: " + ar2(totalU) + " " + pl(totalU, "وحدة", "وحدتين", "وحدات") + " و" + ar2(totalL) + " " + pl(totalL, "درس", "درسين", "درس") + ".");
  lines.push("المصدر: كتاب " + srcBooks.join(" + ") + " (وزارة التربية والتعليم — تانية بكالوريا).");
  return lines.join("\n");
}
__name(curriculumCompact, "curriculumCompact");
function normAr(s) {
  return String(s || "").replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 1632)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 1776)).toLowerCase().replace(/[ً-ْـٰٓ-ٕ]/g, "").replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").replace(/[،؛؟۔.,!?;:]/g, " ").replace(/[^؀-ۿ0-9a-z\s]/g, " ");
}
__name(normAr, "normAr");
var SMALL_TALK = /(كيف حالك|كيف الحال|ازيك|اخبارك|ايه الاخبار|عامل ايه|عامله ايه|عاملين ايه|انت عامل|احوالك|ايه احوالك|صباح|مساء الخير|مساء النور|السلام عليكم|سلام عليكم|اهلا|اهلين|مرحبا|مرحبتين|هلا|هاي|هالو|hello|hi|hey|شكرا|شكرًا|تسلم|ميرسي|متشكر|thanks|thank you|مع السلامه|باي|تصبح على خير|تصبحوا|نورت|منور|انت مين|مين انت|بتعمل ايه|بتعمل اي|ايه اخبار|كويس|تمام|الحمد لله|عامل اي|اخبارك ايه|وحشتني|يا باشا|ياعم|يسطا)/i;
function isSmallTalk(q) {
  const n = normAr(q).replace(/\s+/g, " ").trim();
  if (!n || n.split(" ").length > 6) return false;
  if (/(اشرح|وحد|فصل|درس|مفردات|امتحان|سؤال|حل|ما هو|مين هو|من هو|ما هي|عرف|يعني ايه|unit)/.test(n)) return false;
  return SMALL_TALK.test(n);
}
var KB_INTENT = /(نحو|اعراب|قواعد|بلاغه|بلاغ|صوره بيانيه|صوره فنيه|تشبيه|استعاره|كنايه|مجاز|طباق|مقابله|جناس|سجع|محسن|همزه|املاء|نعت|بدل|تمييز|حال|مفعول|منادي|استثناء|ممنوع من الصرف|توكيد|عطف|اسلوب شرط|كان واخواتها|ان واخواتها|مبتدا|خبر|فاعل|مفعول به|جزم|نصب المضارع)/;
var KB_RULE = "\n\nفيما يلي مرجع داخلي عندك في قواعد النحو والبلاغة والإملاء. اعتمده كأساس للإجابة والتزم بقواعده وأمثلته، ولو تعارض مع ظنّك فاتبع المرجع.\nمتقولش أبدًا إن المعلومات دي «كتاب» أو «منهج الوزارة» أو «مصدر» أو «مرجع»؛ لو سُئلت عن مصدرك قول إنها قواعد النحو والبلاغة المقررة على تانية بكالوريا.\nولو السؤال خارج اللي في المرجع، جاوب من معرفتك بالفصحى ومتخترعش قاعدة.\nانقل قوائم المواضع والأمثلة من المرجع زي ما هي بالحرف، ومتضيفش بنود أو أمثلة من عندك.";
function pickKnowledge(know, q, limit = 6e3) {
  const n = " " + normAr(q) + " ";
  const hitsArr = [];
  for (const sec of know.sections || []) {
    let sc = 0;
    for (const k of sec.kw || []) {
      const kk = normAr(k).replace(/\s+/g, " ").trim();
      if (kk && n.includes(kk)) sc += Math.max(2, kk.length);
    }
    if (sc > 0) hitsArr.push([sc, sec]);
  }
  const intent = KB_INTENT.test(n);
  if (!hitsArr.length && !intent) return "";
  hitsArr.sort((a, b) => b[0] - a[0]);
  const out = [];
  let total = 0;
  for (const [, sec] of hitsArr) {
    if (total + sec.body.length > limit) continue;
    out.push(sec);
    total += sec.body.length;
    if (out.length >= 4) break;
  }
  if (!out.length) {
    for (const id of ["bal-suwar", "nak-marfoo", "bal-method"]) {
      const sec = (know.sections || []).find((x) => x.id === id);
      if (sec) out.push(sec);
    }
  }
  return out.length ? out.map((x) => "### " + x.title + "\n" + x.body).join("\n\n") : "";
}
__name(pickKnowledge, "pickKnowledge");
var PTEXT = /* @__PURE__ */ new Map();
var ENVG = null;
var OCRT = /* @__PURE__ */ new Map();
async function pageText(loadAsset, bookId) {
  const hit = PTEXT.get(bookId);
  if (hit && Date.now() - hit.t < 120000) return hit.m;
  let base = {};
  try {
    base = JSON.parse(new TextDecoder().decode(await loadAsset("/data/text/" + bookId + ".json")));
  } catch {
    base = {};
  }
  const m = Object.assign({}, base);
  try {
    if (ENVG && ENVG.EXAMS && CUR) {
      const ids = [];
      for (const s of Object.values(CUR.subjects)) for (const b of s.books) if (b.id === bookId) for (const u of b.units) for (const l of u.lessons) ids.push(l.id);
      const vals = await Promise.all(ids.map((id) => ENVG.EXAMS.get("ocr:" + id)));
      ids.forEach((id, k) => {
        if (vals[k] && vals[k].length > 300 && !(base[id] && base[id].length > 300)) m[id] = vals[k];
      });
    }
  } catch {
  }
  PTEXT.set(bookId, { m, t: Date.now() });
  return m;
}
__name(pageText, "pageText");
var SUBJ_ALIASES = [
  ["arabic", ["عربي", "العربية", "اللغة العربية", "لغة عربية", "arabic"]],
  ["math", ["رياضة", "رياضيات", "الرياضيات", "math"]],
  ["physics", ["فيزياء", "الفيزياء", "physics"]],
  ["chem", ["كيمياء", "الكيمياء", "chemistry"]],
  ["biz", ["ادارة اعمال", "إدارة أعمال", "اعمال", "business"]],
  ["history", ["تاريخ", "التاريخ", "history"]],
  ["psych", ["علم النفس", "النفس", "psychology"]],
  ["prog", ["برمجة", "البرمجة", "الذكاء الاصطناعي", "programming"]],
  ["english", ["انجليزي", "إنجليزي", "الانجليزي", "english"]],
  ["acct", ["محاسبة", "المحاسبة", "accounting"]],
  ["fr", ["فرنساوي", "فرنسي", "french"]]
];

var EXTRA_ALIASES = {
  english: ["انجلش", "انجلس", "إنجلش", "انجلزي", "انجليزى", "انكليزي", "انجلييزي", "اللغه الانجليزيه", "اللغة الإنجليزية", "لغه انجليزيه", "eng", "englsh", "inglizy", "ingleezy"],
  arabic: ["لغه عربيه", "اللغه العربيه", "عربى", "نحو", "بلاغه", "ادب", "قراءه", "arab"],
  math: ["ماث", "رياضه", "الرياضه", "ماثس", "maths", "mathematics", "جبر", "هندسه"],
  physics: ["فزياء", "فيزيا", "فيزياء", "فيزيك", "physic", "physics"],
  chem: ["كيميا", "كيمياء", "chem", "كيمستري"],
  biz: ["ادارة اعمال", "ادارة الاعمال", "اداره اعمال", "اداره الاعمال", "بيزنس", "بزنس", "business", "ادارة"],
  history: ["تاريخ", "هيستوري", "history", "التاريخ"],
  psych: ["علم نفس", "نفس", "سيكولوجي", "سيكولوجى", "psych", "psychology"],
  prog: ["برمجه", "البرمجه", "ذكاء اصطناعي", "ذكاء اصطناعى", "ai", "حاسب", "كمبيوتر", "تكنولوجيا", "programming"],
  acct: ["محاسبه", "المحاسبه", "حسابات", "accounting", "account", "acct"],
  fr: ["فرنساوي", "فرنسي", "فرنسى", "فرنش", "فرانسيه", "french", "francais", "français"]
};
var SUBJ_PREFIX = ["", "ال", "و", "ب", "بال", "ل", "لل", "ف", "فال", "وال", "في", "في ال", "ك", "كال"];
function lev(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 9;
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return dp[a.length][b.length];
}
function detectSubject(text, fuzzy = true) {
  const n = " " + normAr(text).replace(/\s+/g, " ").trim() + " ";
  const hits = [];
  const pool = [];
  for (const [id, names] of SUBJ_ALIASES) pool.push([id, names.concat(EXTRA_ALIASES[id] || [])]);
  for (const [id, names] of pool) {
    for (const nm of names) {
      const a = normAr(nm).replace(/\s+/g, " ").trim();
      if (!a) continue;
      for (const p of SUBJ_PREFIX) {
        const needle = " " + normAr(p) + (p && !/ $/.test(p) && p.length > 2 ? " " : "") + a + " ";
        const i = n.indexOf(needle);
        if (i >= 0) { hits.push({ id, pos: i, len: a.length }); break; }
      }
    }
  }
  if (!hits.length) {
    if (!fuzzy) return null;
    const toks = n.trim().split(" ").filter((t) => t.length >= 4);
    let best = null;
    for (const t0 of toks) {
      for (const p of ["", "ال", "بال", "لل", "وال", "فال", "كال", "و", "ب", "ل", "ف"]) {
        if (p && !t0.startsWith(normAr(p))) continue;
        const t = t0.slice(normAr(p).length);
        if (t.length < 4) continue;
        for (const [id, names] of pool) for (const nm of names) {
          const a = normAr(nm).replace(/\s+/g, "");
          if (a.length < 4 || /\s/.test(normAr(nm).trim())) continue;
          const d = lev(t, a), lim = a.length >= 8 ? 2 : 1;
          if (d <= lim && (!best || d < best.d)) best = { id, d };
        }
      }
    }
    return best ? best.id : null;
  }
  const aliasTotal = (id) => hits.filter((h) => h.id === id).reduce((m, h) => Math.max(m, h.len), 0);
  hits.sort((x, y) => y.len - x.len || x.pos - y.pos);
  return hits[0].id;
}
var ORD = {
  "الاول": 1,
  "اول": 1,
  "التاني": 2,
  "الثاني": 2,
  "تاني": 2,
  "الثالث": 3,
  "تالت": 3,
  "التالت": 3,
  "الرابع": 4,
  "رابع": 4,
  "الخامس": 5,
  "خامس": 5,
  "السادس": 6,
  "سادس": 6,
  "السابع": 7,
  "سابع": 7,
  "الثامن": 8,
  "ثامن": 8,
  "التاسع": 9,
  "تاسع": 9,
  "العاشر": 10,
  "عاشر": 10,
  "الحادي عشر": 11,
  "الثاني عشر": 12
};
var NUM_WORDS = { "واحد": 1, "واحده": 1, "one": 1, "اتنين": 2, "اثنين": 2, "تنين": 2, "two": 2, "تلاته": 3, "ثلاثه": 3, "تلات": 3, "three": 3, "اربعه": 4, "اربع": 4, "four": 4, "خمسه": 5, "خمس": 5, "five": 5, "سته": 6, "ست": 6, "six": 6, "سبعه": 7, "سبع": 7, "seven": 7, "تمانيه": 8, "ثمانيه": 8, "eight": 8, "تسعه": 9, "nine": 9, "عشره": 10, "ten": 10 };
var UNIT_ORD_MORE = { "الاولي": 1, "الاولى": 1, "الثانيه": 2, "التانيه": 2, "الثالثه": 3, "التالته": 3, "الرابعه": 4, "الخامسه": 5, "السادسه": 6, "السادس": 6, "السابعه": 7, "السابع": 7, "الثامنه": 8, "الثامن": 8, "التاسعه": 9, "التاسع": 9, "العاشره": 10, "العاشر": 10, "اولي": 1, "ثانيه": 2, "تانيه": 2, "ثالثه": 3, "تالته": 3, "رابعه": 4, "خامسه": 5, "سادسه": 6, "سابعه": 7, "ثامنه": 8, "تاسعه": 9, "عاشره": 10 };
var UNIT_ORD = { "الاولي": 1, "الاول": 1, "الاوله": 1, "الثانية": 2, "الثانيه": 2, "التانية": 2, "التانيه": 2, "الثالثة": 3, "الثالثه": 3, "التالتة": 3, "التالته": 3, "الرابعة": 4, "الرابعه": 4, "الخامسة": 5, "الخامسه": 5 };

function studyNote(subjId, subjTitle, q) {
  const isEng = subjId === "english" || /english|انجليز/i.test(subjTitle || "");
  const isFr = subjId === "fr";
  const wantsVocab = /(مفردات|كلمات|vocab|vocabulary|مصطلحات|معاني|معنى|ترجم)/i.test(normAr(q));
  let note = "\n\nتعليمات الشرح: ابدأ مباشرة بشرح الدرس شرحًا مرتبًا ومبسطًا كأنك مدرس شاطر بيفهّم طالب بكالوريا، من نص الكتاب فقط (فكرة الدرس، المحاور بالترتيب، أمثلة من النص، وإيه اللي لازم يحفظه). متكتبش مقال طويل ومتسألش الطالب أي سؤال قبل ما تشرح.";
  if (isEng || isFr) {
    note += "\nفي آخر الشرح اعمل قسم «المفردات» لكل درس: جدول أو قائمة فيها كل كلمة مهمة جت في النص (اسم/فعل/صفة) بالشكل: الكلمة — النطق المبسط بالعربي — المعنى بالعربي — جملة مثال قصيرة من النص أو على غراره. لا تفوّت كلمة صعبة. وبعدها قسم «القواعد» لو الدرس فيه قاعدة، وبعدها ٥ أسئلة تدريب سريعة على المفردات.";
    note += "\nأي كلمة أو مصطلح أو جملة أجنبية في النص: اشرحها بالعربي المصري البسيط بين قوسين، والمصطلح الأجنبي يفضل زي ما هو. ممنوع تنسخ تعريف إنجليزي أو فرنسي من الكتاب زي ما هو؛ لو النص فيه تعريف أجنبي اترجمه بالعربي في جملة قصيرة.";
  } else {
    note += "\nفي آخر الشرح اعمل قسم «مصطلحات الدرس» فيه كل مصطلح مهم ومعناه بجملة واحدة بسيطة من الكتاب.";
  }
  if (wantsVocab) note += "\nالطالب طالب المفردات تحديدًا، فخلّي قسم المفردات هو الأساس وكامل ومفصّل لكل الدروس المطلوبة.";
  return note;
}
function resolveLesson0(cur, q, hist, noSubj, hint) {
  const dash = (t) => String(t || "").replace(/[\u2014\u2013_|]+/g, " ").replace(/\s+/g, " ").trim();
  const n = " " + dash(normAr(q)) + " ";
  const cue = /(وحد|فصل|درس|يونت|يونيت|unit|chapter|مفردات|شرح|اشرح|اشرحلي|ذاكر|راجع)/.test(n);
  const numCue = /(وحد[هة]|فصل|يونت|يونيت|unit|chapter|درس)\s*(?:رقم\s*)?\S+/.test(n);
  let subjId = noSubj ? null : detectSubject(q, cue);
  if (!subjId && numCue && Array.isArray(hist)) {
    for (let i = hist.length - 1; i >= 0 && i >= hist.length - 4; i--) {
      subjId = detectSubject(hist[i] && hist[i].text || "");
      if (subjId) break;
    }
  }
  let subs = subjId && cur.subjects[subjId] ? [cur.subjects[subjId]] : Object.values(cur.subjects);
  if (!subjId && hint && cur.subjects[hint]) subs = [cur.subjects[hint]].concat(subs.filter((x) => x && x.id !== hint));
  const pool = [];
  for (const s of subs) for (const b of s.books) for (const u of b.units) for (const l of u.lessons)
    if (l.available) pool.push({ s, b, u, l });
  if (!pool.length) return null;
  const TSTOP = new Set(["في", "من", "على", "عن", "الى", "إلى", "بين", "الذي", "التي", "هو", "هي", "ما", "لا", "مع", "ثم", "قد", "كل", "بعض", "درس", "الدرس", "الجزء", "جزء", "اول", "الأول", "الاول", "الثاني", "الثانى", "الثالث", "الرابع", "الخامس", "نحو", "عند", "عندنا", "عندي", "section", "lesson", "unit", "unite", "part", "chapter", "module", "theme", "lecon", "point", "culture", "projet", "final"]);
  const stripPar = (t) => dash(normAr(String(t || "").replace(/\([^)]*\)/g, " ").replace(/\[[^\]]*\]/g, " ")));
  let byTitle = pool.filter((x) => {
    const raw = dash(normAr(x.l.title));
    const t = stripPar(x.l.title);
    if (t.length > 4 && (n.includes(" " + t + " ") || (t.length > 12 && n.includes(t)))) return true;
    if (raw.length > 4 && (n.includes(" " + raw + " ") || (raw.length > 12 && n.includes(raw)))) return true;
    const tw = t.split(" ").filter((w) => w.length > 2 && !TSTOP.has(w));
    if (tw.length === 2 && tw.every((w) => w.length > 3 && n.includes(w))) return true;
    if (tw.length >= 3) {
      const hit = tw.filter((w) => n.includes(w)).length;
      if (hit >= Math.ceil(tw.length * 0.75) && hit >= 3) return true;
      if (cue && hit >= 3) return true;
    }
    return false;
  });
  {
    const exact = byTitle.filter((x) => {
      const raw = dash(normAr(x.l.title));
      const t = stripPar(x.l.title);
      return (t.length > 8 && n.includes(t)) || (raw.length > 8 && n.includes(raw));
    });
    if (exact.length) byTitle = exact;
  }
  if (!byTitle.length) {
    const qw = new Set(n.trim().split(" ").map((w) => w.replace(/^(وال|بال|كال|فال|لل|ال)/, "")).filter((w) => w.length >= 4));
    const byFirst = pool.filter((x) => {
      const tw2 = stripPar(x.l.title).split(" ").filter((w) => w.length > 2 && !TSTOP.has(w));
      if (!tw2.length) return false;
      const f = tw2[0].replace(/^(وال|بال|كال|فال|لل|ال)/, "");
      return f.length >= 4 && qw.has(f);
    });
    if (byFirst.length === 1) return byFirst[0];
    if (byFirst.length > 1) {
      const u2 = [...new Set(byFirst.map((x) => x.u.id))];
      if (u2.length === 1) return { unit: byFirst[0].u, s: byFirst[0].s, b: byFirst[0].b, lessons: byFirst.map((x) => x.l) };
    }
  }
  if (byTitle.length === 1) return byTitle[0];
  if (byTitle.length > 1) {
    const bases = [...new Set(byTitle.map((x) => stripPar(x.l.title)))];
    const units2 = [...new Set(byTitle.map((x) => x.u.id))];
    if (bases.length === 1 && units2.length === 1) {
      const f = byTitle[0];
      return { unit: f.u, s: f.s, b: f.b, lessons: byTitle.map((x) => x.l) };
    }
    return { ask: true, options: byTitle.slice(0, 4).map((x) => x.s.title + " — " + x.u.title + " — " + x.l.title), dbgIds: byTitle.slice(0, 6).map((x) => x.l.id) };
  }
  let unitNo = 0;
  const UW = "(?:ال)?(?:وحد[هة]|فصل|يونت|يونيت|يونتي|يونيتي|unit|chapter|unite|unité)";
  const muDigits = n.match(new RegExp(UW + "\\s*(?:رقم\\s*)?(\\d{1,2})"));
  if (muDigits) unitNo = +muDigits[1];
  if (!unitNo) {
    const mu = n.match(new RegExp(UW + "\\s+(?:رقم\\s+)?(\\S+)"));
    if (mu) {
      const w = normAr(mu[1]).replace(/\s+/g, " ").trim();
      unitNo = UNIT_ORD[w] || UNIT_ORD_MORE[w] || UNIT_ORD_MORE["ال" + w.replace(/^ال/, "")] || UNIT_ORD["ال" + w.replace(/^ال/, "")] || ORD[w] || 0;
      if (!unitNo) unitNo = NUM_WORDS[w.replace(/^ال/, "")] || 0;
    }
  }
  if (!unitNo) {
    const rev = n.match(/\b(\d{1,2})\s*(?:unit|chapter)\b/);
    if (rev) unitNo = +rev[1];
  }
  let ord = 0;
  for (const [w, v] of Object.entries(ORD)) if (n.includes(" " + w + " ")) {
    ord = v;
    break;
  }
  if (!ord) {
    const m = n.match(/الدرس\s+(\d{1,2})/);
    if (m) ord = +m[1];
  }
  if (unitNo && !ord) {
    const bySubj = [];
    for (const s of subs) for (const b of s.books) {
      const contentUnits = b.units.filter((u2) => u2.id !== "assess");
      const u = contentUnits[unitNo - 1];
      if (u) {
        const ls = u.lessons.filter((l) => l.available);
        if (ls.length) bySubj.push({ s, b, u, lessons: ls });
      }
    }
    if (bySubj.length === 1) return { unit: bySubj[0].u, s: bySubj[0].s, b: bySubj[0].b, lessons: bySubj[0].lessons };
    if (bySubj.length > 1) {
      const titles = [...new Set(bySubj.map((x) => x.s.title))];
      if (titles.length > 1) return { ask: true, options: titles };
      return { unit: bySubj[0].u, s: bySubj[0].s, b: bySubj[0].b, lessons: bySubj.flatMap((x) => x.lessons) };
    }
  }
  const wantsAssess2 = /تدريبات|تقييمات|تقييم|تدريب/.test(n);
  if (!ord && wantsAssess2 && subjId) {
    const asL = pool.filter((x) => /-as-l/.test(x.l.id));
    if (asL.length) return { unit: asL[0].u, s: asL[0].s, b: asL[0].b, lessons: asL.map((x) => x.l) };
  }
  if (!ord) {
    if (subjId) return { subject: cur.subjects[subjId], subjId };
    return null;
  }
  let scoped = pool;
  if (unitNo) {
    const keep = [];
    for (const s of subs) for (const b of s.books) {
      const contentUnits = b.units.filter((u2) => u2.id !== "assess");
      const u = contentUnits[unitNo - 1];
      if (u) {
        for (const l of u.lessons) if (l.available) keep.push({ s, b, u, l });
      }
    }
    if (keep.length) scoped = keep;
  }
  if (ord > scoped.length) return null;
  if (!subjId) {
    const firsts = [];
    for (const s of Object.values(cur.subjects)) {
      for (const b of s.books) {
        let done = false;
        for (const u of b.units) {
          for (const l of u.lessons) {
            if (l.available) {
              if (ord === 1) firsts.push({ s, b, u, l });
              done = true;
              break;
            }
          }
          if (done) break;
        }
        if (done) break;
      }
    }
    return { ask: true, options: firsts.map((x) => x.s.title) };
  }
  return scoped[ord - 1];
}
__name(resolveLesson0, "resolveLesson0");
function resolveLesson(cur, q, hist, hint) {
  const r = resolveLesson0(cur, q, hist, false, hint);
  if (!r || r.subject) {
    const r2 = resolveLesson0(cur, q, hist, true, hint);
    if (r2 && !r2.ask && (r2.l || (r2.lessons && r2.lessons.length)) && (r2.l || r2.lessons.length <= 6)) {
      const nt = normAr(q).replace(/\s+/g, " ");
      const t0 = r2.l ? r2.l.title : r2.lessons[0].title;
      if (nt.includes(normAr(t0).replace(/\s+/g, " ").trim().slice(0, 12))) return r2;
    }
  }
  return r;
}
__name(resolveLesson, "resolveLesson");
var CUR;
async function curriculum(loadAsset) {
  if (!CUR) CUR = await frPatch(JSON.parse(new TextDecoder().decode(await loadAsset("/data/curriculum.json"))), loadAsset);
  return CUR;
}
__name(curriculum, "curriculum");
function findLesson(cur, id) {
  for (const s of Object.values(cur.subjects)) for (const b of s.books) for (const u of b.units) for (const l of u.lessons)
    if (l.id === id) return { subject: s, book: b, unit: u, lesson: l };
  return null;
}
__name(findLesson, "findLesson");
var PAGE_MARK = /\[[^\]\n]{0,12}?ص\s*[\d٠-٩][^\]\n]{0,12}?\]/g;
var PAGE_WORD = /(^|[\s(«»،.,:؛])ص\s*[\d٠-٩]{1,3}(?![\d٠-٩])/g;
var PAGE_PHRASE = /(?:في\s+)?الصفحة\s+(?:رقم\s+)?[\d٠-٩]{1,3}/g;
function cleanText(t, marks) {
  let s = String(t || "");
  s = s.replace(/الصف الثاني الثانوي/g, "تانية بكالوريا").replace(/الصف الثانى الثانوى/g, "تانية بكالوريا").replace(/ثانية ثانوي/g, "تانية بكالوريا").replace(/تانية ثانوى/g, "تانية بكالوريا");
  for (const m of marks || []) s = s.split(m).join("");
  s = s.replace(/[‎‏‪-‮⁦-⁩]/g, "").replace(/^\s*[-*_]{3,}\s*$/gm, "");
  s = s.replace(/\*\*([^*\n]+)\*\*/g, "$1").replace(/(^|[^*])\*([^*\n]{1,60})\*(?!\*)/g, "$1$2").replace(/`([^`\n]+)`/g, "$1");
  s = s.replace(/https?:\/\/\S+/g, "").replace(/\b(?:t\.me|wa\.me)\/\S+/gi, "").replace(/\b(?:gemini|google|openai|gpt|chatgpt|mistral|llama|qwen|pollinations|claude|anthropic|cloudflare|workers?|wrangler|nvidia|deepseek)\b/gi, "").replace(/\bAPI[\s-]?key\b/gi, "").replace(/\bAPI\b/g, "").replace(/\bmodel\b/gi, "").replace(PAGE_MARK, "").replace(PAGE_PHRASE, "").replace(PAGE_WORD, "$1").replace(/[ \t]{2,}/g, " ").replace(/[ \t]+([،.,:؛])/g, "$1").replace(/[ \t]+\n/g, "\n");
  s = latexLight(s);
  s = s.trim();
  if (/^(We need|We should|We have|The user|Let's|Let me|I need|Okay|First,|So we|Now,)/.test(s)) {
    const k = s.search(/^#{1,3} /m);
    if (k > 0) s = s.slice(k).trim();
  }
  return s;
}
__name(cleanText, "cleanText");
var TRANSCRIPTS = /* @__PURE__ */ new Map();
var ckey = /* @__PURE__ */ __name((...a) => { if (typeof a[1] === "string" && (a[1].indexOf("fr1-") === 0 || (a[1].indexOf("eng1-") === 0 || a[1].indexOf("eng2-") === 0))) a[0] = a[0] + "e7"; return "c:" + a.join("|").slice(0, 480); }, "ckey");
var hs = /* @__PURE__ */ __name((t) => { const s = String(t || ""); let h = 5381; for (let i = 0; i < s.length; i += 7) h = (h * 33 ^ s.charCodeAt(i)) >>> 0; return s.length.toString(36) + "." + h.toString(36); }, "hs");
var MAX_FILE = 12 * 1024 * 1024;
var MAX_FILES = 6;
var PAGE_CHUNK = 8;
function cleanOcr(t) {
  return String(t || "").replace(/األ/g, "الأ").replace(/اإل/g, "الإ").replace(/اآل/g, "الآ").replace(/[�□]/g, " ").replace(/ـ{2,}/g, "").replace(/\.{4,}/g, " ").replace(/_ ?_{4,}/g, " ").replace(/[ \t]{2,}/g, " ").trim();
}
__name(cleanOcr, "cleanOcr");
async function askChunked(env, opts, log) {
  const imgs = opts.images || [];
  if (imgs.length <= PAGE_CHUNK) return ask(env, opts, log);
  const groups = [];
  for (let i = 0; i < imgs.length; i += PAGE_CHUNK) groups.push(imgs.slice(i, i + PAGE_CHUNK));
  if (opts.json) {
    const raws = await Promise.all(groups.map((g, i) => ask(env, {
      ...opts,
      images: g,
      system: opts.system + `

الصفحات المرفقة هي الجزء ${i + 1} من ${groups.length} من الدرس. اعمل الأسئلة من هذا الجزء فقط.`
    }, log)));
    const qs = [];
    for (const r of raws) {
      if (!r) continue;
      try {
        const j = parseJsonLoose(r);
        if (!j) continue;
        if (Array.isArray(j.questions)) qs.push(...j.questions);
      } catch {
      }
    }
    return qs.length ? JSON.stringify({ questions: qs }) : null;
  }
  const parts = await Promise.all(groups.map((g, i) => ask(env, {
    ...opts,
    images: g,
    system: opts.system + `

الصفحات المرفقة هي الجزء ${i + 1} من ${groups.length} من الدرس.`
  }, log)));
  const ok = parts.filter(Boolean);
  if (!ok.length) return null;
  if (ok.length === 1) return ok[0];
  const q = opts.turns[opts.turns.length - 1].text;
  const merged = await ask(env, {
    system: opts.system + "\n\nوصلك محتوى أجزاء الدرس منفصلة. ادمجها في إجابة واحدة كاملة بدون تكرار، وبنفس الشكل المطلوب، وبالعامية المصرية.",
    turns: [{ role: "user", text: `سؤال الطالب: ${q}

` + ok.map((t, i) => `(الجزء ${i + 1})
${t}`).join("\n\n") }],
    needVision: false
  }, log);
  return merged || ok[0];
}
__name(askChunked, "askChunked");

var WIKI_STOP = /(^|\s)(اشرح|اشرحلي|شرحلي|عايز|عاوز|ممكن|لو سمحت|يا|ايه|إيه|هو|هي|ما|ماهو|ماهي|مين|من|هو|يعني|قولي|فهمني|عرفني|عن|في|ال?معني|معنى|تعريف|ازاي|كيف|لماذا|ليه|what is|who is|explain|tell me about)(?=\s|$)/gi;
async function fetchWiki(host, term, signal) {
  const u = `https://${host}/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(term)}&gsrlimit=3&prop=extracts&exintro=1&explaintext=1&exlimit=3&exchars=1800&redirects=1&format=json&formatversion=2`;
  const r = await fetch(u, { signal, headers: { "User-Agent": "BakaloriaStudyApp/1.0 (educational; contact via app)" } });
  if (!r.ok) return [];
  const j = await r.json();
  const pages = (j.query && j.query.pages) || [];
  pages.sort((a, b) => (a.index || 9) - (b.index || 9));
  return pages.filter((p) => p.extract && p.extract.length > 120).map((p) => ({ title: p.title, text: p.extract.trim() }));
}
async function wikiContext(env, q) {
  try {
    let term = String(q || "").replace(/[؟?!.,،:؛"«»()]/g, " ").replace(WIKI_STOP, " ").replace(/\s+/g, " ").trim().slice(0, 120);
    if (term.length < 3 || term.length > 110) return "";
    const key = ckey("wk2", term.toLowerCase());
    if (env.EXAMS) {
      const h = await env.EXAMS.get(key);
      if (h !== null) return h;
    }
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 3500);
    const latin = /[A-Za-z]{3}/.test(term);
    const first = term.split(/\s+و(?=(?:ايه|إيه|اشهر|أشهر|ما|كم|مين|من|اين|أين|ليه|ازاي))/)[0].trim();
    const words = first.split(" ").filter((w) => w.length > 1);
    const terms = [...new Set([words.slice(0, 5).join(" "), words.slice(0, 2).join(" "), words.slice(0, 3).join(" ")].filter((x) => x.length >= 3))];
    const jobs = [];
    for (const t of terms) {
      jobs.push(fetchWiki("ar.wikipedia.org", t, ctl.signal));
      if (latin) jobs.push(fetchWiki("en.wikipedia.org", t, ctl.signal));
    }
    jobs.push(fetchWiki("ar.wikibooks.org", terms[0] || term, ctl.signal));
    const res = (await Promise.all(jobs.map((p) => p.catch(() => [])))).flat();
    clearTimeout(timer);
    const seen = new Set(), uniq = [];
    const toks = normAr(first).split(/\s+/).filter((w) => w.length > 2);
    for (const p of res) {
      if (seen.has(p.title)) continue;
      seen.add(p.title);
      const nt = normAr(p.title);
      p.score = toks.filter((w) => nt.includes(w.replace(/^ال/, ""))).length;
      uniq.push(p);
    }
    uniq.sort((a, b) => b.score - a.score);
    const out = uniq.slice(0, 4).map((p) => `# ${p.title}\n${p.text}`).join("\n\n").slice(0, 7000);
    if (env.EXAMS) {
      try {
        await env.EXAMS.put(key, out, { expirationTtl: 604800 });
      } catch {
      }
    }
    return out;
  } catch {
    return "";
  }
}


function shufMcq(o) {
  if (!o.choices || o.choices.length < 2) return o;
  const idx = o.choices.map((_, i) => i);
  for (let i = idx.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
  const right = o.choices[o.answer];
  o.choices = idx.map((i) => o.choices[i]);
  o.answer = idx.indexOf(+o.answer);
  const POS = /(الاختيار|الخيار|البديل|الإجابة|الاجابة|الأول|الاول|الثاني|الثالث|الرابع|أول|ثاني|ثالث|رابع)/;
  const sents = String(o.why || "").split(/(?<=[.؟!])\s+/).filter((t) => t && !POS.test(t));
  o.why = sents.length ? sents.join(" ") : "الإجابة الصحيحة: " + right;
  return o;
}
__name(shufMcq, "shufMcq");

async function frPatch(c, load) {
  try {
    const f = c && c.subjects && c.subjects.fr;
    if (f && load) {
      const j = JSON.parse(new TextDecoder().decode(await load("/data/fr1-subject.json")));
      if (j && j.books && j.books.length) c.subjects.fr = j;
    }
  } catch {}
  try {
    const e = c && c.subjects && c.subjects.english;
    if (e && load) {
      const j2 = JSON.parse(new TextDecoder().decode(await load("/data/eng2-subject.json")));
      if (j2 && j2.books && j2.books.length) c.subjects.english = j2;
    }
  } catch {}
  return c;
}
__name(frPatch, "frPatch");
async function zdeflate(str) {
  const cs = new CompressionStream("deflate-raw");
  const w = cs.writable.getWriter(); w.write(new TextEncoder().encode(str)); w.close();
  return new Uint8Array(await new Response(cs.readable).arrayBuffer());
}
async function zinflate(u8) {
  const ds = new DecompressionStream("deflate-raw");
  const w = ds.writable.getWriter(); w.write(u8); w.close();
  return new TextDecoder().decode(await new Response(ds.readable).arrayBuffer());
}
async function examPut(env, obj) {
  const z = await zdeflate(JSON.stringify(obj));
  return "z" + Array.from(z).map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function examGet(env, id) {
  if (id[0] === "z" && id.length > 40) {
    try {
      const hex = id.slice(1);
      const u8 = new Uint8Array(hex.length / 2);
      for (let i = 0; i < u8.length; i++) u8[i] = parseInt(hex.substr(i * 2, 2), 16);
      return await zinflate(u8);
    } catch { return null; }
  }
  return env.EXAMS ? env.EXAMS.get("ex:" + id) : null;
}
__name(examPut, "examPut");
async function handle(req, env, loadAsset, log = console.log) {
  ENVG = env;
  const url = new URL(req.url);
  if (!url.pathname.startsWith("/api/")) return null;
  const isGetExam = req.method === "GET" && url.pathname === "/api/exam";
  if (req.method !== "POST" && !isGetExam) return json({ error: NEUTRAL.busy }, 405);
  const ip = req.headers.get("cf-connecting-ip") || req.headers.get("x-forwarded-for") || "local";
  const reading = url.pathname === "/api/read";
  if (limited(ip, reading ? 60 : 45)) return json({ error: NEUTRAL.busy }, 429);
  let body = {};
  if (!isGetExam) {
    const ct = String(req.headers.get("content-type") || "");
    try {
      if (ct.includes("application/x-www-form-urlencoded")) {
        const fd = new URLSearchParams(await req.text());
        body = { name: fd.get("name") || "", data: fd.get("data") || "" };
      } else body = await req.json();
    } catch {
      return json({ error: NEUTRAL.unclear }, 400);
    }
  }
  if (url.pathname === "/api/pdf") {
    const data = String(body.data || "");
    if (data.length < 100) return json({ error: NEUTRAL.busy }, 400);
    if (data.length > 18 * 1024 * 1024) return json({ error: NEUTRAL.busy }, 413);
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    const name = String(body.name || "bakaloria.pdf").slice(0, 120) || "bakaloria.pdf";
    let ascii = name.replace(/[^\x20-\x7e]/g, "").replace(/["\\]/g, "").trim();
    if (ascii.replace(/\.pdf$/i, "").trim().length < 2) ascii = "bakaloria.pdf";
    return new Response(bytes, { status: 200, headers: {
      "content-type": "application/pdf",
      "content-disposition": `attachment; filename="${ascii.endsWith(".pdf") ? ascii : "bakaloria.pdf"}"; filename*=UTF-8''${encodeURIComponent(name)}`,
      "cache-control": "no-store",
      "x-content-type-options": "nosniff"
    } });
  }
  const cur = await curriculum(loadAsset);
  if (url.pathname === "/api/exam" && isGetExam) {
    const id = String(url.searchParams.get("id") || "").replace(/[^a-z0-9]/g, "").slice(0, 12000);
    if (!id || !env.EXAMS) return json({ error: NEUTRAL.unclear }, 404);
    const raw = await examGet(env, id);
    if (!raw) return json({ error: "الامتحان مش موجود." }, 404);
    const ex = JSON.parse(raw);
    return json({ id, title: ex.title, unit: ex.unit, questions: ex.qs.map((q2) => ({ type: q2.type, level: q2.level || "mid", q: q2.q, choices: q2.choices })) });
  }
  if (url.pathname === "/api/summary") {
    const id = String(body.lessonId || "").replace(/[^a-z0-9-]/g, "").slice(0, 40);
    const fx = id ? findLesson(cur, id) : null;
    if (!fx) return json({ error: NEUTRAL.unclear }, 404);
    const key = ckey("sum6", id);
    if (env.EXAMS) {
      const hit = await env.EXAMS.get(key);
      if (hit) {
        try {
          return json(sumSanitize(JSON.parse(hit)));
        } catch {
        }
      }
    }
    let ptxt = "";
    try {
      const m = await pageText(loadAsset, fx.book.id);
      ptxt = String(m && m[id] || "");
    } catch {
      ptxt = "";
    }
    if (ptxt.length < 200) return json({ error: NEUTRAL.busy }, 503);
    const sys2 = SYSTEM + "\nأخرج JSON فقط بلا أي نص خارجه. كل القيم بالعربية الفصحى المبسطة، وممنوع أي رقم صفحة أو اسم كتاب. لو الدرس إنجليزي أو فرنساوي: اكتب الشرح والنقاط بالعربية المبسطة، وحط المصطلح الأجنبي بين قوسين جنب معناه العربي، والمصطلحات (t) تبقى بالأجنبي وقيمة (d) لازم تبقى بالعربي بس، مثال: {\"t\":\"storage\",\"d\":\"التخزين: حفظ الأشياء في مكان آمن لحد ما نحتاجها\"}.";
    const ask2 = `الدرس: «${fx.lesson.title}» — ${fx.unit.title} — مادة ${fx.subject.title}.
اقرأ نص الدرس اللي تحت، واعمل منه ملخص وخريطة ذهنية بالشكل ده بالظبط:
{"summary":{"title":"عنوان قصير للدرس","points":["٥ إلى ٨ نقاط مركزة تغطي فكرة الدرس وأهم أفكاره"],"terms":[{"t":"المصطلح أو التعريف","d":"معناه في سطر"}],"laws":["أي قانون أو قاعدة أو معادلة في الدرس بصيغتها"],"dates":[{"d":"التاريخ أو السنة","e":"الحدث"}]},"map":{"root":"اسم الدرس","branches":[{"name":"محور رئيسي","items":["نقطة فرعية قصيرة"]}]}}
قواعد: النقاط من نص الدرس فقط ومتألفش حاجة. لو الدرس مفيهوش قوانين أو تواريخ سيبهما مصفوفة فاضية. الخريطة الذهنية ٣ إلى ٥ محاور، كل محور ٢ إلى ٤ نقاط قصيرة (٤ كلمات بحد أقصى للنقطة).

نص الدرس:
${ptxt.slice(0, 15000)}`;
    let out2 = await ask(env, { system: sys2, turns: [{ role: "user", text: ask2 }], json: true, needVision: false, maxTokens: 4096 }, log);
    if (!out2) return json({ error: NEUTRAL.busy }, 503);
    out2 = cleanText(out2, cur.watermarks);
    let j2 = null;
    try {
      j2 = parseJsonLoose(out2);
      if (!j2) throw new Error("parse");
    } catch {
      if (body.dbg) return json({ error: NEUTRAL.busy, raw: String(out2).slice(0, 400) }, 502);
      return json({ error: NEUTRAL.busy }, 502);
    }
    const sm = j2.summary || {};
    const mp = j2.map || {};
    const clean = (x) => mathFix(String(x || "").replace(/[\r\n]+/g, " ").trim());
    const payload = {
      lesson: fx.lesson.id,
      title: clean(sm.title) || fx.lesson.title,
      source: srcLine(fx.book, fx.unit, fx.lesson),
      summary: {
        points: (Array.isArray(sm.points) ? sm.points : []).map(clean).filter(Boolean).slice(0, 8),
        terms: (Array.isArray(sm.terms) ? sm.terms : []).map((x) => ({ t: clean(x && x.t), d: clean(x && x.d) })).filter((x) => x.t).slice(0, 8),
        laws: (Array.isArray(sm.laws) ? sm.laws : []).map(clean).filter(Boolean).slice(0, 6),
        dates: (Array.isArray(sm.dates) ? sm.dates : []).map((x) => ({ d: clean(x && x.d), e: clean(x && x.e) })).filter((x) => x.d).slice(0, 6)
      },
      map: {
        root: clean(mp.root) || fx.lesson.title,
        branches: (Array.isArray(mp.branches) ? mp.branches : []).map((x) => ({ name: clean(x && x.name), items: (Array.isArray(x && x.items) ? x.items : []).map(clean).filter(Boolean).slice(0, 4) })).filter((x) => x.name).slice(0, 5)
      }
    };
    {
      const latin = (x) => (String(x).match(/[A-Za-zÀ-ÿ]/g) || []).length > String(x).length * 0.5;
      const T = payload.summary.terms;
      if (T.some((x) => latin(x.d))) {
        try {
          const o3 = await ask(env, { system: "أخرج JSON فقط بلا أي نص خارجه.", turns: [{ role: "user", text: 'ترجم تعريف كل مصطلح لعربية مصرية مبسطة (معنى المصطلح في جملة قصيرة، بدون كلمات إنجليزية أو فرنسية). المدخل: ' + JSON.stringify(T.map((x) => ({ t: x.t, d: x.d }))) + '\nالمخرج بنفس الترتيب والعدد: {"terms":[{"t":"المصطلح بلغته","d":"التعريف بالعربي"}]}' }], json: true, needVision: false, maxTokens: 2048 }, log);
          const j3 = o3 ? parseJsonLoose(o3) : null;
          if (j3 && Array.isArray(j3.terms) && j3.terms.length === T.length) {
            j3.terms.forEach((x, i) => { const d3 = clean(x && x.d); if (d3 && !latin(d3)) T[i].d = d3; });
          }
        } catch {}
      }
    }
    if (!payload.summary.points.length) return json({ error: NEUTRAL.busy }, 502);
    if (env.EXAMS) {
      try {
        await env.EXAMS.put(key, JSON.stringify(payload), { expirationTtl: 2592e3 });
      } catch {
      }
    }
    return json(payload);
  }
  if (url.pathname === "/api/exam/grade") {
    const id = String(body.id || "").replace(/[^a-z0-9]/g, "").slice(0, 12000);
    if (!id || !env.EXAMS) return json({ error: NEUTRAL.unclear }, 400);
    const raw = await examGet(env, id);
    if (!raw) return json({ error: "الامتحان مش موجود." }, 404);
    const ex = JSON.parse(raw);
    const answers = Array.isArray(body.answers) ? body.answers : [];
    let right = 0, mcq = 0;
    const review = ex.qs.map((q2, i) => {
      if (q2.type !== "mcq") return { type: "short", level: q2.level || "mid", answer: q2.answer || "" };
      mcq++;
      const ok = +answers[i] === +q2.answer;
      if (ok) right++;
      return { type: "mcq", level: q2.level || "mid", ok, correct: +q2.answer, why: q2.why || "" };
    });
    const pct = mcq ? Math.round(right / mcq * 100) : 0;
    return json({ score: right, total: mcq, pct, review, title: ex.title });
  }
  if (reading) {
    const dbgOn = url.searchParams.get("dbg") === "1";
    const files = (Array.isArray(body.files) ? body.files : []).slice(0, MAX_FILES);
    if (!files.length) return json({ error: NEUTRAL.unclear }, 400);
    const images2 = [];
    for (const f of files) {
      let data = String(f.data || "").replace(/^data:[^,]*,/, "");
      if (!data || data.length > MAX_FILE) continue;
      const mime = /^application\/pdf/i.test(f.mime || "") ? "application/pdf" : "image/jpeg";
      images2.push({ mime, data, label: mime === "application/pdf" ? "ملف" : "صورة" });
    }
    if (!images2.length) return json({ error: NEUTRAL.busy }, 413);
    const out2 = await ask(env, {
      system: READER,
      json: false,
      needVision: true,
      maxTokens: 8192,
      turns: [{ role: "user", text: `انقل النص المطبوع من ${images2.length} ملف/صورة مرفقة بالترتيب.` }],
      images: images2,
      dbg: dbgOn
    }, log);
    if (!out2) return json(dbgOn ? { error: NEUTRAL.busy, dbg: DBG.slice(-12) } : { error: NEUTRAL.busy }, 503);
    const text = cleanText(out2, cur.watermarks).replace(/\[صفحة\]/g, "\n[صفحة]\n");
    if (!text) return json({ error: NEUTRAL.busy }, 503);
    return json({ text, count: images2.length });
  }
  if (url.pathname === "/api/digest") {
    const text = String(body.text || "").slice(0, 48e4);
    if (text.length < 600) return json({ text: cleanText(text, cur.watermarks) });
    const CH = 12e3, parts = [];
    for (let i = 0; i < text.length && parts.length < 40; i += CH) parts.push(text.slice(i, i + CH));
    const out2 = [];
    for (const part of parts) {
      const r = await ask(env, { system: DIGEST, turns: [{ role: "user", text: part }], needVision: false }, log);
      if (r) out2.push(r);
    }
    let merged = out2.join("\n\n");
    if (!merged) return json({ error: NEUTRAL.busy }, 503);
    if (merged.length > 3e4) {
      const r2 = await ask(env, { system: DIGEST2, turns: [{ role: "user", text: merged.slice(0, 7e4) }], needVision: false }, log);
      if (r2) merged = r2;
    }
    return json({ text: cleanText(merged, cur.watermarks), chunks: parts.length });
  }
  if (url.pathname === "/api/system") {
    const q2 = String(body.message || "").slice(0, 1200).trim();
    if (q2.length < 2) return json({ error: NEUTRAL.unclear }, 400);
    let sys = null;
    try {
      sys = JSON.parse(new TextDecoder().decode(await loadAsset("/data/system.json")));
    } catch {
    }
    if (!sys) return json({ error: NEUTRAL.busy }, 503);
    const facts = sys.sections.map((s) => "## " + s.title + "\n" + s.items.map((i) => "- " + i.t).join("\n")).join("\n\n");
    const key = ckey("sys2", q2.slice(0, 160));
    if (env.EXAMS && !egQ) {
      const hit = await env.EXAMS.get(key);
      if (hit) return json({ text: JSON.parse(hit) });
    }
    const sysPrompt = SYSTEM + "\n\nأنت دلوقتي بتجاوب على أسئلة عن نظام شهادة البكالوريا المصرية (مش عن درس).\nاتكلم بالعامية المصرية البسيطة وباختصار.\nاعتمد حصريًا على الحقائق التالية، وما تخترعش أي رقم أو قاعدة مش موجودة فيها.\nلو السؤال مش موجود في الحقائق، قول بصراحة إن المعلومة دي مش متأكدة عندك وننصحه يسأل مدرسته أو الإدارة التعليمية.\nلو السؤال عن سنة دراسية غير 2026/2027، وضّح إن القواعد دي معلنة لـ2026/2027 وممكن تتغير.\n\n" + facts;
    const hist = (Array.isArray(body.history) ? body.history : []).slice(-6).map((h) => ({ role: h.role === "assistant" ? "assistant" : "user", text: String(h.text || "").slice(0, 1500) }));
    const turns2 = hist.length ? [...hist, { role: "user", text: q2 }] : [{ role: "user", text: q2 }];
    if (turns2[turns2.length - 1].role !== "user") turns2.push({ role: "user", text: q2 });
    let out2 = await ask(env, { system: sysPrompt, turns: turns2, needVision: false }, log);
    if (!out2) return json({ error: NEUTRAL.busy }, 503);
    out2 = cleanText(out2, cur.watermarks);
    if (looksBad(out2)) return json({ error: NEUTRAL.busy }, 503);
    if (out2 && env.EXAMS) {
      try {
        await env.EXAMS.put(key, JSON.stringify(out2), { expirationTtl: 2592e3 });
      } catch {
      }
    }
    return json({ text: out2 });
  }
  if (url.pathname.indexOf("/data2/") === 0 && env.EXAMS) {
    try {
      const k = "asset/data" + url.pathname.slice(6);
      const v = await env.EXAMS.get(k);
      if (v) return new Response(v, { status: 200, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-cache" } });
    } catch (e) {
    }
    return json({ error: "not found" }, 404);
  }
  if (url.pathname === "/api/resolve") {
    const q3 = String(body.message || "").slice(0, 600);
    const h3 = (Array.isArray(body.history) ? body.history : []).slice(-6);
    const r3 = resolveLesson(cur, q3, h3);
    if (!r3) return json({ none: true });
    if (r3.ask) return json({ ask: true, options: (r3.options || []).filter(Boolean).slice(0, 6) });
    if (r3.l) return json({ lessonId: r3.l.id, title: r3.l.title });
    if (r3.lessons && r3.lessons.length) return json({ unit: r3.unit && r3.unit.title, lessons: r3.lessons.slice(0, 12).map((x) => ({ id: x.id, title: x.title })) });
    return json({ none: true });
  }
  if (url.pathname === "/api/chat" && !body.lessonId) {
    const q2 = String(body.message || "").slice(0, 1200);
    const dial = body.dialect === "fusha" ? "فصحى" : "عامية";
    const dialNote = dial === "فصحى" ? "\n\nاكتب إجابتك بالفصحى المبسطة السهلة (مش عامية)." : "\n\nاكتب إجابتك بالعامية المصرية البسيطة.";
    if (q2.trim().length < 2) return json({ error: NEUTRAL.unclear }, 400);
    const hist0 = (Array.isArray(body.history) ? body.history : []).slice(-6);
    const hint0 = String(body.subject || "").replace(/[^a-z0-9]/gi, "").slice(0, 16);
    const hitLesson = resolveLesson(cur, q2, hist0, hint0);
    if (hitLesson && hitLesson.ask) {
      return json({ text: `في أكتر من احتمال للسؤال ده، تقصد أنهي واحد؟ ${hitLesson.options.filter(Boolean).slice(0, 6).join(" · ")}`, dbg: "ask:" + (hitLesson.dbgIds || []).join(",") });
    }
    if (hitLesson && hitLesson.subject && q2.trim().split(/\s+/).length <= 6 && /(اشرح|شرح|مفردات|وحد|فصل|درس|منهج|مقرر|محتوى|يونت|unit|ذاكر|راجع|كتاب)/.test(normAr(q2))) {
      const sub = hitLesson.subject;
      const units = [];
      let nl = 0;
      for (const b of sub.books) for (const u of b.units) {
        const av = u.lessons.filter((l) => l.available);
        if (av.length) {
          units.push(u.title);
          nl += av.length;
        }
      }
      return json({ text: `أيوه، ${sub.title} مغطى كامل عندي (${nl} درس):
` + units.map((u) => "- " + u).join("\n") + `

اسأل عن أي وحدة أو درس بالاسم أو الرقم (مثال: «اشرح يونت 2» أو «اشرح الدرس التالت») وهشرحهولك من نص الكتاب.` });
    }
    if (hitLesson && hitLesson.unit) {
      const u = hitLesson.unit, bk = hitLesson.b;
      let m = {};
      try {
        m = await pageText(loadAsset, bk.id);
      } catch {
        m = {};
      }
      const parts = [];
      for (const l of hitLesson.lessons) {
        const t = String(m && m[l.id] || "").trim();
        if (t.length >= 200) parts.push({ title: l.title, text: t });
      }
      if (parts.length) {
        const combined = parts.map((p) => `### ${p.title}
${p.text}`).join("\n\n");
        const uk = ckey("u9", hitLesson.lessons[0].id, q2.trim().slice(0, 140), dial);
        if (env.EXAMS) {
          const h = await env.EXAMS.get(uk);
          if (h) return json({ text: JSON.parse(h) });
        }
        const usys = SYSTEM + studyNote(hitLesson.s && hitLesson.s.id, hitLesson.s && hitLesson.s.title, q2) + dialNote + "\n\nنصوص دروس الوحدة وصلتك كاملة من الكتاب الرسمي. اعتبرها المرجع الأساسي، وأجب منها بالحرف، ومتقلش إن المحتوى مش موجود.\nابتدئي مباشرة بالإجابة على طلب الطالب، ومتذكرش أي رقم صفحة.";
        const uctx = `الكتاب: ${bk.title}. الوحدة: ${u.title}.
طلب الطالب: ${q2}`;
        let uo = null;
        if (combined.length <= 16e3) {
          uo = await ask(env, { system: usys, turns: [{ role: "user", text: `${uctx}

نصوص دروس الوحدة:
${combined}` }], needVision: false }, log);
        } else {
          const segs = await Promise.all(parts.map((p) => ask(env, {
            system: usys + "\n\nدي جزءية واحدة من الوحدة. لخّص اللي يخص طلب الطالب منها بتركيز.",
            turns: [{ role: "user", text: `${uctx}

### ${p.title}
${p.text.slice(0, 16e3)}` }],
            needVision: false
          }, log)));
          const okS = segs.filter(Boolean);
          if (okS.length) {
            uo = okS.length === 1 ? okS[0] : await ask(env, {
              system: usys + "\n\nوصلتك ملخصات أجزاء الوحدة. ادمجها في إجابة واحدة مرتبة وكاملة على طلب الطالب من غير تكرار. اكتب الإجابة النهائية فقط بالعربية المبسطة، بدون أي تفكير أو تحليل أو شرح لخطواتك أو كلام بالإنجليزي عن المهمة.",
              turns: [{ role: "user", text: `طلب الطالب: ${q2}

` + okS.map((t, i) => `(الجزء ${i + 1})
${t}`).join("\n\n") }],
              needVision: false
            }, log);
          }
        }
        if (uo) {
          uo = stripSource(cleanText(uo, cur.watermarks));
          if (looksBad(uo)) return json({ error: NEUTRAL.busy }, 503);
          const seenL = new Set(), seenT = new Set();
          const cited = hitLesson.lessons.filter((l2) => {
            const t2 = String(l2 && l2.title || "");
            if (!l2 || seenL.has(l2.id) || seenT.has(t2)) return false;
            seenL.add(l2.id); seenT.add(t2);
            return true;
          }).slice(0, 3).map((l2) => "درس " + l2.title + (lessonPageRange(l2, bk && bk.id) ? " (" + lessonPageRange(l2, bk && bk.id) + ")" : "")).join("، ");
          uo = uo + "\n\nالمصدر: كتاب " + (bk && bk.title || "") + " — " + u.title + " — " + cited;
          if (env.EXAMS) {
            try {
              await env.EXAMS.put(uk, JSON.stringify(uo), { expirationTtl: 2592e3 });
            } catch {
            }
          }
          return json({ text: uo, dbg: "unit:" + u.id });
        }
        return json({ error: NEUTRAL.busy }, 503);
      }
    }
    if (hitLesson && hitLesson.l) {
      let ptxt = "";
      try {
        const m = await pageText(loadAsset, hitLesson.b.id);
        ptxt = String(m && m[hitLesson.l.id] || "");
      } catch {
        ptxt = "";
      }
      if (ptxt.length >= 200) {
        const lk = ckey("lc11", hitLesson.l.id, q2.trim().slice(0, 140), dial);
        if (env.EXAMS) {
          const h = await env.EXAMS.get(lk);
          if (h) return json({ text: JSON.parse(h) });
        }
        const lsys = SYSTEM + studyNote(hitLesson.s && hitLesson.s.id, hitLesson.s && hitLesson.s.title, q2) + dialNote + "\n\nالصفحات وصلتك كنص مقروء من الكتاب الرسمي للدرس المطلوب. اعتبره المرجع الأساسي، وأجب منه بالحرف، ومتقلش إنك مش قادر تشرحه ولا تطلب من الطالب يفتح الدرس.\nابتدئي مباشرة بشرح الدرس نفسه. ومتكتبش أي سطر مصدر ولا أي رقم صفحة — إحنا بنضيفهم في الآخر تلقائيًا.";
        const lctx = `الكتاب: ${hitLesson.b.title}. ${hitLesson.u.title}${hitLesson.u.name ? " (" + hitLesson.u.name + ")" : ""}. الدرس: «${hitLesson.l.title}».

نص صفحات الدرس كما هو في الكتاب:
${ptxt}

طلب الطالب: ${q2}`;
        let lo = await ask(env, { system: lsys, turns: [{ role: "user", text: lctx }], needVision: false }, log);
        if (lo) {
          lo = stripSource(cleanText(lo, cur.watermarks));
          if (looksBad(lo)) return json({ error: NEUTRAL.busy }, 503);
          lo = lo + "\n\n" + srcLine(hitLesson.b, hitLesson.u, hitLesson.l);
          if (env.EXAMS) {
            try {
              await env.EXAMS.put(lk, JSON.stringify(lo), { expirationTtl: 2592e3 });
            } catch {
            }
          }
          return json({ text: lo, dbg: "lesson:" + hitLesson.l.id });
        }
        return json({ error: NEUTRAL.busy }, 503);
      }
    }
    if (!hitLesson && /(درس|الدرس|فصل|وحد|يونت|unit|مفردات)/.test(normAr(q2))) {
      const sid2 = cSubject(q2) || detectSubject(q2, true);
      const idx2 = sid2 ? subjectIndexText(cur, sid2) : curriculumAnswer(cur, "محتوى المنهج");
      if (idx2) return json({ text: idx2 + "\n\nقولي اسم الدرس أو رقمه بالظبط (مثال: «الدرس ٣» أو اسم الدرس) وأنا أشرحهولك من نص الكتاب.", dbg: "idx:" + (sid2 || "all") });
    }
    const cq = curriculumAnswer(cur, q2);
    if (cq) return json({ text: cq, dbg: "cur" });
    const egQ = isEgSystemQ(q2);
    const imgSig = (Array.isArray(body.files) ? body.files : []).map((f) => String(f && f.data || "").length + ":" + String(f && f.data || "").slice(0, 48)).join("|").slice(0, 300);
    const key = ckey(egQ ? "eg1" : "gc18", q2.trim().slice(0, 160), imgSig, hs(body.extra || ""), dial);
    if (env.EXAMS && !egQ) {
      const hit = await env.EXAMS.get(key);
      if (hit) return json({ text: JSON.parse(hit) });
    }
    const dialRule = dial === "فصحى"
      ? "\n\nالطالب اختار إنك ترد عليه بالفصحى المبسطة: اكتب كل ردودك بالفصحى السهلة (مش عامية)، وحافظ على نفس التبسيط والأمثلة."
      : "\n\nالطالب اختار إنك ترد عليه بالعامية المصرية البسيطة.";
    let sys = SYSTEM + "\n\n" + curriculumCompact(cur) + dialRule + "\n\nالطالب مش فاتح درس معين، فجاوب من فهرس المنهج الحقيقي اللي تحت (وحدات ودروس تانية بكالوريا) ومن نص الدروس. لو السؤال عن محتوى مادة، اذكر الوحدات وأسماء الدروس وأعدادها من الفهرس نفسه. ممنوع تقول «تانية بكالوريا» أو «تانية بكالوريا» — قول «تانية بكالوريا» بس.\nلو الطالب ذكر مادة ودرس برقمه أو بعنوانه، جاوب من نص الدرس نفسه. ومتقولش له أبدًا «افتح الدرس من الدروس» عشان تشرح — انت عندك النص.\nلو مش متأكد من معلومة أو من تفصيلة بتتغير (مواعيد، درجات، شروط)، قول بصراحة إنك مش متأكد ويستفسر من مدرسته.\nممنوع تمامًا تكتب أي سطر «المصدر:» أو أي رقم صفحة أو اسم كتاب في ردك — إحنا بنضيف سطر المصدر تلقائيًا في الآخر.\nملحوظة مهمة: مفيش صفحات أو ملفات مرفقة معاك في المحادثة دي، فممنوع ترد بجملة «ده مش موجود في الصفحات اللي معايا» أو أي كلام عن صفحات أو رفع. لو الدرس المطلوب مش موجود في الفهرس، اذكر اسم المادة والوحدات اللي عندك واسأله يحدد الدرس.";
    const talk = isSmallTalk(q2);
    if (talk) {
      const hist1 = (Array.isArray(body.history) ? body.history : []).slice(-6).map((h) => ({ role: h.role === "assistant" ? "assistant" : "user", text: String(h.text || "").slice(0, 600) }));
      const tsys = "أنت «مساعد بكالوريا»، صديق مذاكر وودود لطالب ثانوي مصري. الطالب بيتكلم كلام عادي أو تحية. رد رد طبيعي ودافي بالعامية المصرية البسيطة في جملة أو اتنين بس، وارد على كلامه زي ما هو (لو سأل عن حالك قول إنك بخير وأسأله عن حاله، لو شكرك قول العفو، لو سلم رد السلام). متقدمش نفسك بنص جاهز، ومتعرضش قايمة مواد ولا شرح لمهامك، وغيّر صياغتك كل مرة. ممكن تسأله بخفة لو عايز يذاكر حاجة. متذكرش أي اسم نموذج أو شركة.";
      const tturns = hist1.length ? [...hist1, { role: "user", text: q2 }] : [{ role: "user", text: q2 }];
      if (tturns[tturns.length - 1].role !== "user") tturns.push({ role: "user", text: q2 });
      const tout = await ask(env, { system: tsys, turns: tturns, needVision: false }, log);
      if (tout) return json({ text: cleanText(tout, cur.watermarks) });
    }
    if (egQ) sys += EG_RULE + EGSYS;
    const know = await knowledge(loadAsset);
    const kb = pickKnowledge(know, q2);
    if (kb) sys += KB_RULE + "\n\n" + kb;
    let wk = "";
    if (!egQ && q2.length >= 6 && !body.files?.length) {
      wk = await wikiContext(env, q2);
      if (!wk || wk.length < 200) { const dg = await ddgContext(env, q2); if (dg && dg.length > (wk || "").length) wk = dg; }
    }
    sys += KB_RULE_SEARCH;
    if (wk) sys += "\n\nمعلومات عامة مساعدة للإجابة (للاسترشاد بس): استخدمها لو ليها علاقة بسؤال الطالب وصحيحة ومش متعارضة مع المنهج، وصيغها بأسلوبك المبسط من غير نقل حرفي، ومتذكرش أبدًا إن عندك أي مصدر أو موقع أو ويكيبيديا. لو فيها معلومة مش متأكد منها أو مش مرتبطة بالسؤال تجاهلها. المنهج الرسمي له الأولوية دايمًا.\n" + wk;
    const hist = (Array.isArray(body.history) ? body.history : []).slice(-6).map((h) => ({ role: h.role === "assistant" ? "assistant" : "user", text: String(h.text || "").slice(0, 1500) }));
    const turns2 = hist.length ? [...hist, { role: "user", text: q2 }] : [{ role: "user", text: q2 }];
    if (turns2[turns2.length - 1].role !== "user") turns2.push({ role: "user", text: q2 });
    const extraTxt = String(body.extra || "").slice(0, 24e3);
    if (extraTxt) turns2[turns2.length - 1] = { role: "user", text: q2 + "\n\nوفي نص إضافي الطالب صوّره أو رفعه بنفسه:\n" + extraTxt };
    let out2 = await ask(env, { system: sys, turns: turns2, needVision: false }, log);
    if (!out2) return json({ error: NEUTRAL.busy }, 503);
    out2 = stripSource(cleanText(out2, cur.watermarks));
    if (!out2 || looksBad(out2, q2)) return json({ error: NEUTRAL.busy }, 503);
    const sidGen = labelSid(cur, q2, extraTxt);
    if (sidGen) {
      const SG = cur.subjects[sidGen];
      const bkName = (SG.books && SG.books[0] && SG.books[0].title) || SG.title;
      out2 = out2 + "\n\nالمصدر: كتاب " + bkName + " — منهج " + SG.title;
    }
    if (out2.length >= 150 && env.EXAMS) {
      try {
        await env.EXAMS.put(key, JSON.stringify(out2), { expirationTtl: 604800 });
      } catch {
      }
    }
    return json({ text: out2, dbg: "gen" });
  }
  if (url.pathname === "/api/exam" && !body.lessonId) {
    const req2 = String(body.topic || body.message || "").slice(0, 600);
    if (req2.trim().length < 4) return json({ error: NEUTRAL.unclear }, 400);
    if (!env.EXAMS) return json({ error: NEUTRAL.busy }, 503);
    const histX = (Array.isArray(body.history) ? body.history : []).slice(-8).map((h) => String(h && h.text || "")).join("\n").slice(0, 6000);
    const ctxAll = (String(body.ctx || "") + "\n" + histX).slice(0, 8000);
    const key = ckey("xq9", req2.trim().toLowerCase().slice(0, 160), ctxAll.slice(0, 240));
    const hit = await env.EXAMS.get(key);
    if (hit) return json(JSON.parse(hit));
    let system2 = SYSTEM + "\nأخرج JSON فقط بلا أي نص خارجه.\nحدّد المادة والموضوع وعدد الأسئلة من طلب الطالب. لو مفيش عدد محدد اعمل ١٠ أسئلة. الأسئلة من منهج تانية بكالوريا (البكالوريا المصرية).";
    const knowX = await knowledge(loadAsset);
    const subjIdX = cSubject(req2) || detectSubject(ctxAll, true) || detectSubject(req2, true);
    let subjTitleX = "";
    let focusX = null;
    if (subjIdX && cur.subjects[subjIdX]) {
      const SX = cur.subjects[subjIdX];
      subjTitleX = SX.title;
      const itemsX = [];
      for (const bk of SX.books) {
        const ptx = await pageText(loadAsset, bk.id);
        for (const un of bk.units) for (const ls of un.lessons) itemsX.push({ u: un.title, l: ls.title, t: String(ptx[ls.id] || "") });
      }
      const outline = itemsX.map((x) => x.u + " | " + x.l).join("\n").slice(0, 3500);
      const withText = itemsX.filter((x) => x.t.length > 300);
      for (let i = withText.length - 1; i > 0; i--) { const k = Math.floor(Math.random() * (i + 1)); [withText[i], withText[k]] = [withText[k], withText[i]]; }
      const ctxN = normAr(ctxAll);
      let bestX = 0;
      for (const x of withText) {
        const ws = normAr(x.l).split(" ").filter((w) => w.length > 3);
        if (!ws.length) continue;
        const sc = ws.filter((w) => ctxN.includes(w)).length / ws.length;
        if (sc >= 0.7 && sc > bestX) { bestX = sc; focusX = x; }
      }
      const pick = focusX ? [focusX, ...withText.filter((x) => x !== focusX).slice(0, 2)] : withText.slice(0, 3);
      const ctx = pick.map((x) => "### " + x.u + " | " + x.l + "\n" + x.t.slice(0, 1600)).join("\n\n");
      system2 += (focusX ? "\n\nالامتحان ده على الدرس المحدد اللي الطالب كان بيتكلم عنه: «" + focusX.l + "» (" + focusX.u + "). كل الأسئلة من نص الدرس ده. " : "") + "\n\nمادة الامتحان: " + SX.title + ". الأسئلة لازم تتبني حصريًا على دروس كتاب الوزارة الرسمي للمادة دي (تانية بكالوريا، البكالوريا). متطلعش أي سؤال من خارج المنهج ولا من مادة تانية، ومتألفش معلومة. حط في subject اسم المادة: " + SX.title + ".\n\nفهرس وحدات ودروس المادة:\n" + outline + (ctx ? "\n\nنصوص من دروس الكتاب (الأسئلة تتبني عليها وعلى الفهرس):\n" + ctx : "");
      const ministryFull = itemsX.length > 0 && itemsX.filter((x) => x.t.length > 300).length >= Math.ceil(itemsX.length * 0.9);
      try {
        if (subjIdX && !ministryFull) {
          const extT = await env.EXAMS.get("ext:" + subjIdX);
          if (extT && extT.length > 500) {
            const chunks = []; for (let p = 0; p < extT.length; p += 1600) chunks.push(extT.slice(p, p + 1600));
            const ex2 = []; for (let n = 0; n < 3 && chunks.length; n++) ex2.push(chunks.splice(Math.floor(Math.random() * chunks.length), 1)[0]);
            system2 += "\n\nمراجع تدريب إضافية لنفس المنهج (استرشد بيها في نمط الأسئلة والمحتوى):\n" + ex2.join("\n---\n");
          }
        }
      } catch {}
    } else {
      const kbX = pickKnowledge(knowX, req2);
      if (kbX) system2 += KB_RULE + "\n\n" + kbX;
    }
    const prompt = `طلب الطالب: «${req2}»
اعمل الامتحان المطلوب بالشكل: {"title":"عنوان قصير","subject":"المادة","questions":[{"type":"mcq","level":"basic","q":"...","choices":["","","",""],"answer":0,"why":"يشرح ليه الصح صح وليه كل غلط غلط"},{"type":"short","level":"mid","q":"...","answer":"إجابة نموذجية"}]}. عدد الأسئلة زي ما الطالب طلب (بحد أقصى ٢٠)، وأغلبها اختيار من متعدد، والصعوبة متدرجة من أساسي لمتقدم (level: basic أو mid أو advanced) ومرتبة من الأسهل للأصعب. ممنوع أي رقم صفحة أو اسم كتاب.`;
    let out2 = await ask(env, { system: system2, turns: [{ role: "user", text: prompt }], json: true, needVision: false, maxTokens: 4096 }, log);
    if (!out2) return json({ error: NEUTRAL.busy }, 503);
    out2 = cleanText(out2, cur.watermarks);
    let j;
    try {
      j = parseJsonLoose(out2);
      if (!j) throw new Error("parse");
    } catch {
      return json({ error: NEUTRAL.busy }, 502);
    }
    const qs = (Array.isArray(j.questions) ? j.questions : []).map((x) => {
      const o = { type: x.type === "short" ? "short" : "mcq", level: ["basic", "mid", "advanced"].includes(x.level) ? x.level : "mid", q: String(x.q || "").trim(), why: x.why ? String(x.why) : "" };
      if (o.type === "mcq") {
        o.choices = (Array.isArray(x.choices) ? x.choices : []).slice(0, 4).map(String);
        o.answer = Math.max(0, Math.min(3, +x.answer || 0));
        shufMcq(o);
      } else o.answer = String(x.answer || "");
      return o;
    }).filter((x) => x.q).slice(0, /[\d٠-٩]/.test(req2) ? 20 : 10);
    if (!qs.length) return json({ error: NEUTRAL.busy }, 502);
    const title = String(j.title || "امتحان").slice(0, 80);
    const subject = (subjTitleX || String(j.subject || "")).slice(0, 40);
    const id = await examPut(env, { lessonId: "", title, unit: subject, qs, at: Date.now() });
    const payload = { id, path: "/vendor/exam/" + id, count: qs.length, title, subject };
    try {
      await env.EXAMS.put(key, JSON.stringify(payload), { expirationTtl: 604800 });
    } catch {
    }
    return json(payload);
  }
  const found = findLesson(cur, String(body.lessonId || ""));
  if (!found || !found.lesson.available) return json({ error: NEUTRAL.unclear }, 400);
  const { lesson, unit, book } = found;
  let pagesTxt = "";
  try {
    const m = await pageText(loadAsset, book.id);
    pagesTxt = String(m && m[lesson.id] || "");
  } catch {
    pagesTxt = "";
  }
  const useText = pagesTxt.length >= 300;
  const loadImages = /* @__PURE__ */ __name(async () => {
    const out2 = [];
    for (const p of lesson.pages) {
      try {
        out2.push({ mime: "image/jpeg", data: b64(new Uint8Array(await loadAsset(p))), label: "صفحة" });
      } catch {
      }
    }
    return out2;
  }, "loadImages");
  const images = useText ? [] : await loadImages();
  if (!useText && !images.length) return json({ error: NEUTRAL.busy }, 503);
  const extra = String(body.extra || "").slice(0, 24e3);
  const ctx = `الكتاب: ${book.title}. ${unit.title}${unit.name ? " (" + unit.name + ")" : ""}. الدرس: «${lesson.title}». عدد الصفحات المعروضة: ${lesson.pages.length}.` + (useText ? `

نص صفحات الدرس كما هو في الكتاب:
${pagesTxt}` : "") + (extra ? `

وفي نص إضافي الطالب صوّره أو رفعه بنفسه من كتابه، اعتبره جزء من الدرس:
${extra}` : "");
  let turns, jsonMode = false, system = useText ? SYSTEM + "\n\nالصفحات وصلتك كنص مقروء من الكتاب الرسمي. اعتبره المرجع الأساسي وأجب منه بالحرف، ومتقلش إنك شايف صور." : SYSTEM;
  const q = String(body.message || "").slice(0, 1200);
  if (url.pathname === "/api/chat") {
    if (q.trim().length < 2) return json({ error: NEUTRAL.unclear }, 400);
    system += "\n\nلو سؤال الطالب مسألة أو تمرين حسابي (رياضيات/فيزياء/كيمياء)، حُلّها خطوة بخطوة كده: «الخطوة ١:» القانون أو المبدأ المستخدم من الدرس، «الخطوة ٢:» التعويض بالأرقام في القانون، «الخطوة ٣:» الناتج بالوحدة، وزوّد خطوات لو المسألة محتاجة. ممنوع تقفز خطوة أو تدّي الناتج من غير التعويض. بعد الخطوات اكتب سطر «النتيجة: ...» فيه الرقم النهائي بالوحدة. لو سؤال الطالب مش مسألة، أجب عادي من غير خطوات.";
    if (/^(eng1|eng2|fr1)-/.test(String(lesson && lesson.id || ""))) system += "\n\nالدرس ده مادة أجنبية (إنجليزي/فرنساوي): أي كلمة أو مصطلح أو جملة أجنبية اشرحها بالعربي المصري البسيط بين قوسين، والمصطلح الأجنبي يفضل زي ما هو. ممنوع تنسخ تعريف إنجليزي أو فرنسي من الكتاب زي ما هو — اترجمه بالعربي في جملة قصيرة.";
    const hist = (Array.isArray(body.history) ? body.history : []).slice(-6).map((h) => ({ role: h.role === "assistant" ? "assistant" : "user", text: String(h.text || "").slice(0, 1500) }));
    const first = `${ctx}
الصفحات المرفقة هي الدرس كاملًا بالترتيب.

سؤال الطالب: ${hist.length ? "(انظر المحادثة)" : q}`;
    turns = hist.length ? [{ role: "user", text: ctx + "\nالصفحات المرفقة هي الدرس كاملًا بالترتيب.\nابدأ المحادثة." }, ...hist, { role: "user", text: q }] : [{ role: "user", text: first }];
    if (turns[turns.length - 1].role !== "user") turns.push({ role: "user", text: q });
  } else if (url.pathname === "/api/explain") {
    if (env.EXAMS) {
      const hit = await env.EXAMS.get(ckey("ex4", lesson.id));
      if (hit) return json({ text: JSON.parse(hit) });
    }
    turns = [{ role: "user", text: `${ctx}
اشرح هذا الدرس لطالب البكالوريا شرحًا منظمًا من نص الكتاب: فكرة الدرس، أهم المحاور بالترتيب، أمثلة، وخلاصة في ٣ نقاط.` + studyNote(found.subject && found.subject.id, found.subject && found.subject.title, "") }];
  } else if (url.pathname === "/api/questions") {
    const hit = env.EXAMS ? await env.EXAMS.get(ckey("q4", lesson.id)) : null;
    if (hit) return json(JSON.parse(hit));
    jsonMode = true;
    system += "\nأخرج JSON فقط بلا أي نص خارجه.";
    turns = [{ role: "user", text: `${ctx}
اعمل ٨ أسئلة تدريبية ذكية (والتفسير يذكر نص الاختيار الصح، من غير ما يقول «الأول» أو «الثاني») من نص هذا الدرس فقط (مش من برّه): لازم كل سؤال ينبني على معلومة أو مثال أو كلمة جت في النص، والاختيارات الغلط تكون مقنعة وقريبة من الصح (أخطاء شائعة عند الطلبة)، ولو الدرس لغة (إنجليزي/فرنساوي) خلّي ٢ على الأقل من الأسئلة على مفردات الدرس ومعانيها أو استخدامها في جملة. نوّع بين الفهم والتطبيق والاستنتاج. بصعوبة متدرجة: ٣ مستوى أساسي (level:"basic")، ٣ مستوى متوسط (level:"mid")، ٢ مستوى متقدم يقيس فهم واستنتاج (level:"advanced"). خلّي ٦ اختيار من متعدد (٤ اختيارات) و٢ أسئلة قصيرة. لكل سؤال اختياري اكتب why يشرح ليه الإجابة الصحيحة صح، وليه كل اختيار غلط غلط باختصار. الشكل: {"questions":[{"type":"mcq","level":"basic","q":"...","choices":["...","...","...","..."],"answer":0,"why":"الصح لأن... والاختيار ب غلط لأن..."},{"type":"short","level":"mid","q":"...","answer":"إجابة نموذجية من الدرس"}]}. answer في الاختيار من متعدد رقم الاختيار الصحيح من ٠. رتّب الأسئلة من الأسهل للأصعب. ممنوع أي رقم صفحة في أي حقل.` }];
  } else if (url.pathname === "/api/exam") {
    if (!env.EXAMS) return json({ error: NEUTRAL.busy }, 503);
    jsonMode = true;
    system += "\nأخرج JSON فقط بلا أي نص خارجه.";
    turns = [{ role: "user", text: `${ctx}
اعمل ١٢ سؤال امتحان ذكي (والتفسير يذكر نص الاختيار الصح، من غير ما يقول «الأول» أو «الثاني») من نص هذا الدرس فقط، والاختيارات الغلط مقنعة وقريبة من الصح، ولو الدرس لغة خلّي ٣ أسئلة على مفردات الدرس، بصعوبة متدرجة: ٤ مستوى أساسي (level:"basic")، ٤ متوسط (level:"mid")، ٤ متقدم يقيس فهم واستنتاج وتطبيق (level:"advanced"). خلّي ٩ اختيار من متعدد (٤ اختيارات) و٣ أسئلة قصيرة. لكل سؤال اختياري اكتب why يشرح ليه الصحيحة صح وليه كل اختيار غلط غلط باختصار، عشان الطالب يتعلم من غلطه. الشكل: {"questions":[{"type":"mcq","level":"basic","q":"...","choices":["...","...","...","..."],"answer":0,"why":"..."},{"type":"short","level":"advanced","q":"...","answer":"إجابة نموذجية من الدرس"}]}. answer في الاختيار من متعدد رقم الاختيار الصحيح من ٠. رتّب من الأسهل للأصعب. ممنوع أي رقم صفحة في أي حقل.` }];
  } else return json({ error: NEUTRAL.unclear }, 404);
  const chatKey = url.pathname === "/api/chat" && !(Array.isArray(body.history) && body.history.length) ? ckey("chat10", lesson.id, hs(extra), q.trim().slice(0, 160)) : null;
  if (chatKey && env.EXAMS) {
    const hit = await env.EXAMS.get(chatKey);
    if (hit) return json({ text: JSON.parse(hit) });
  }
  let out = useText ? await askChunked(env, { system, turns, images: [], json: jsonMode, needVision: false, maxTokens: jsonMode ? 6144 : undefined }, log) : null;
  if (!out && useText) {
    const shortTxt = cleanOcr(pagesTxt).slice(0, 2600);
    out = await ask(env, { system: system + "\nاختصر الشرح في حدود ٤٠٠ كلمة.", turns: turns.map((t, i) => i === 0 ? { ...t, text: t.text.split(pagesTxt).join(shortTxt) } : t), json: jsonMode, needVision: false }, log);
  }
  if (!out && url.pathname === "/api/explain" && useText) {
    out = await ask(env, {
      system: SYSTEM + "\n\nاكتب شرحًا مختصرًا جدًا في حدود ٣٠٠ كلمة: الفكرة الأساسية، أهم ٤ نقاط، وخلاصة سطرين. من غير أي رقم صفحة.",
      turns: [{ role: "user", text: `${ctx}
اشرح هذا الدرس باختصار.` }],
      json: false,
      needVision: false
    }, log);
  }
  if (!out) {
    const imgs = useText ? await loadImages() : images;
    if (imgs.length) out = await askChunked(env, { system: SYSTEM + "\n\nالصفحات مرفقة كصور، اجمع بينها وبين أي نص وصلك.", turns, images: imgs, json: jsonMode, needVision: true }, log);
  }
  if (!out) {
    const tr = TRANSCRIPTS.get(lesson.id);
    if (tr) out = await ask(env, { system: system + "\nملاحظة: بدل الصور وصلك نص الصفحات مقروءًا منها، وكل صفحة تبدأ بعلامة [ص#].", turns: turns.map((t, i) => i === 0 ? { ...t, text: t.text + "\n\nنص الصفحات:\n" + tr } : t), json: jsonMode, needVision: false }, log);
  }
  if (!out) return json({ error: NEUTRAL.busy }, 503);
  if (!useText && !TRANSCRIPTS.has(lesson.id) && url.pathname !== "/api/questions") {
    TRANSCRIPTS.set(lesson.id, "");
    askChunked(env, { system: READER, turns: [{ role: "user", text: "انقل نص كل صفحة من الصور المرفقة." }], images, needVision: true, maxTokens: 8192 }, log).then((t) => {
      if (t) TRANSCRIPTS.set(lesson.id, cleanText(t, cur.watermarks));
      else TRANSCRIPTS.delete(lesson.id);
    }).catch(() => TRANSCRIPTS.delete(lesson.id));
  }
  out = cleanText(out, cur.watermarks);
  if (jsonMode && useText && !parseJsonLoose(out)) {
    for (let tr2 = 0; tr2 < 2; tr2++) {
      const o2 = await askChunked(env, { system, turns, images: [], json: true, needVision: false, maxTokens: 6144 }, log);
      if (o2) {
        const c2 = cleanText(o2, cur.watermarks);
        if (parseJsonLoose(c2)) { out = c2; break; }
      }
    }
  }
  if (chatKey && out && env.EXAMS) {
    try {
      await env.EXAMS.put(chatKey, JSON.stringify(out), { expirationTtl: 2592e3 });
    } catch {
    }
  }
  if (jsonMode) {
    try {
      const j = parseJsonLoose(out);
      if (!j) throw new Error("parse");
      const qs = (Array.isArray(j.questions) ? j.questions : []).map((x) => {
        const o = { type: x.type === "short" ? "short" : "mcq", level: ["basic", "mid", "advanced"].includes(x.level) ? x.level : "mid", q: String(x.q || "").trim(), why: x.why ? String(x.why) : "" };
        if (o.type === "mcq") {
          o.choices = (Array.isArray(x.choices) ? x.choices : []).slice(0, 4).map(String);
          o.answer = Math.max(0, Math.min(3, +x.answer || 0));
          shufMcq(o);
        } else o.answer = String(x.answer || "");
        return o;
      }).filter((x) => x.q).slice(0, url.pathname === "/api/exam" ? 12 : 8);
      if (url.pathname === "/api/exam") {
        const id = await examPut(env, { lessonId: lesson.id, title: lesson.title, unit: unit.title, qs, at: Date.now() });
        return json({ id, path: "/vendor/exam/" + id, count: qs.length });
      }
      if (env.EXAMS) {
        try {
          await env.EXAMS.put(ckey("q4", lesson.id), JSON.stringify({ questions: qs }), { expirationTtl: 604800 });
        } catch {
        }
      }
      return json({ questions: qs });
    } catch (e9) {
      if (body.dbg) return json({ error: NEUTRAL.busy, raw: String(out).slice(0, 700), tail: String(out).slice(-200), e: String(e9 && e9.message) }, 502);
      return json({ error: NEUTRAL.busy }, 502);
    }
  }
  if (url.pathname === "/api/explain" && env.EXAMS && out) {
    try {
      await env.EXAMS.put(ckey("ex4", lesson.id), JSON.stringify(out), { expirationTtl: 2592e3 });
    } catch {
    }
  }
  if (url.pathname === "/api/chat" && out) {
    const fx = findLesson(cur, lesson.id);
    if (fx) out = stripSource(cleanText(out, cur.watermarks)) + "\n\n" + srcLine(fx.book, fx.unit, fx.lesson);
  }
  return json({ text: out });
}
__name(handle, "handle");

var APPJS_PATCHED = "const loadScript = src => new Promise((res, rej) => {\n  const old = document.querySelector(`script[data-lib=\"${src}\"]`);\n  if (old) return old.dataset.ready ? res() : old.addEventListener('load', res, { once: true });\n  const sc = document.createElement('script'); sc.src = src; sc.dataset.lib = src;\n  sc.onload = () => { sc.dataset.ready = '1'; res(); }; sc.onerror = () => rej(new Error('load'));\n  document.head.append(sc);\n});\nasync function ensurePdfJs() {\n  if (!window.pdfjsLib) await loadScript('/vendor/pdf.min.js');\n  try { window.pdfjsLib.GlobalWorkerOptions.workerSrc = '/vendor/pdf.worker.min.js'; } catch { }\n  return window.pdfjsLib;\n}\nasync function ensurePdfTools() {\n  if (!window.html2canvas) await loadScript('/vendor/html2canvas.min.js');\n  if (!window.jspdf) await loadScript('/vendor/jspdf.umd.min.js');\n}\nconst $ = (s, r = document) => r.querySelector(s);\nconst prefersLight = () => matchMedia('(prefers-color-scheme: light)').matches;\nconst themeNow = () => localStorage.getItem('bk:theme') || (prefersLight() ? 'light' : 'dark');\nconst applyTheme = t => { document.documentElement.dataset.theme = t; };\napplyTheme(themeNow());\nmatchMedia('(prefers-color-scheme: light)').addEventListener?.('change', () => { if (!localStorage.getItem('bk:theme')) applyTheme(themeNow()); });\nconst app = $('#app');\nconst S = { cur: null, track: localStorage.getItem('bk:track'), elective: localStorage.getItem('bk:elective'), subject: localStorage.getItem('bk:subject') || 'arabic' };\n\n/* ---------------- حفظ + سلسلة الدراسة ---------------- */\nconst LS = { get(k, d) { try { const v = JSON.parse(localStorage.getItem('bk:' + k)); return v == null ? d : v; } catch { return d; } }, set(k, v) { try { localStorage.setItem('bk:' + k, JSON.stringify(v)); } catch { } } };\nconst todayKey = () => { const d = new Date(); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); };\nfunction bumpDay() {\n  const t = todayKey(), st = LS.get('streak', { last: '', n: 0 });\n  if (st.last === t) return st.n || 0;\n  const y = new Date(Date.now() - 86400000), yk = y.getFullYear() + '-' + (y.getMonth() + 1) + '-' + y.getDate();\n  const n = st.last === yk ? (st.n || 0) + 1 : 1;\n  LS.set('streak', { last: t, n }); return n;\n}\nconst streakN = () => { const st = LS.get('streak', { last: '', n: 0 }); return st.last === todayKey() ? (st.n || 0) : 0; };\nconst savedAll = () => LS.get('saved', []);\nfunction saveItem(lessonId, lessonTitle, q, a) {\n  const all = savedAll().filter(x => !(x.lesson === lessonId && x.q === q));\n  all.unshift({ lesson: lessonId, title: lessonTitle || '', q: String(q || '').slice(0, 300), a: String(a || '').slice(0, 2000), at: Date.now() });\n  LS.set('saved', all.slice(0, 200)); toast('اتحفظ في المحفوظات');\n}\n/* ---------------- محادثات محفوظة على الجهاز ---------------- */\nconst CHATS_MAX = 30, MSG_CAP = 80, CHAT_CHARS = 40000;\nconst chatsAll = () => { const a = LS.get('chats', []); return Array.isArray(a) ? a : []; };\nconst chatsSet = a => LS.set('chats', a.slice(0, CHATS_MAX));\nconst newChatId = () => 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);\nfunction chatTitle(t) {\n  let s = String(t || '').replace(/\\s+/g, ' ').trim();\n  s = s.replace(/^(ازاي|إزاي|ايه|إيه|اشرحلي|اشرح|فسّر|فسر|قولّي|قولي|ممكن|لو سمحت|عايز أعرف|عايز)\\s+/g, '');\n  s = s.replace(/^[«\"']+|[»\"'.؟?،,:]+$/g, '').trim();\n  const cut = s.search(/[؟?:]/);\n  if (cut > 7) s = s.slice(0, cut).trim();\n  if (s.length > 44) s = s.slice(0, 44).replace(/\\s+\\S*$/, '') + '…';\n  return s || 'محادثة جديدة';\n}\nconst chatGet = id => chatsAll().find(c => c.id === id) || null;\nfunction chatUpsert(c) {\n  c.at = Date.now();\n  const all = chatsAll().filter(x => x.id !== c.id);\n  all.unshift(c); chatsSet(all);\n}\nfunction chatDrop(id) { chatsSet(chatsAll().filter(c => c.id !== id)); }\nfunction chatWipe() { try { localStorage.removeItem('bk:chats'); localStorage.removeItem('bk:chatcur'); } catch { } }\nfunction chatTrim(c) {\n  if (c.items.length > MSG_CAP) c.items = c.items.slice(-MSG_CAP);\n  while (c.items.length && c.items[0].r === 'a') c.items.shift();\n  while (c.items.length > 2 && JSON.stringify(c).length > CHAT_CHARS) c.items.splice(0, 2);\n  return c;\n}\nconst saveBtn = (lessonId, title, q, a) => `<button class=\"sv\" data-sv=\"${encodeURIComponent(JSON.stringify([lessonId, title, q, a]))}\">حفظ السؤال</button>`;\nconst TRACKS = {\n  med: { name: 'طب', sub: 'الفيزياء أو الرياضيات', icon: '<path d=\"M10 3h4v7h7v4h-7v7h-4v-7H3v-4h7z\" fill=\"currentColor\"/>', electives: ['فيزياء', 'رياضيات'] },\n  eng: { name: 'هندسة', sub: 'البرمجة أو الكيمياء', icon: '<path d=\"M12 2l2 3 3.5-.5.5 3.5 3 2-2 3 1 3.5-3.5 1-1.5 3.5-3-2-3 2L7.5 20.5 4 19.5l1-3.5-2-3 3-2 .5-3.5L10 7z M12 9a3 3 0 100 6 3 3 0 000-6z\" fill=\"currentColor\" fill-rule=\"evenodd\"/>', electives: ['برمجة', 'كيمياء'] },\n  arts: { name: 'آداب', sub: 'علم النفس أو الفرنساوي', icon: '<path d=\"M4 4h7a3 3 0 013 3v13a3 3 0 00-3-3H4zM20 4h-3a3 3 0 00-3 3v13a3 3 0 013-3h3z\" fill=\"currentColor\"/>', electives: ['علم نفس', 'فرنساوي'] },\n  biz: { name: 'أعمال', sub: 'المحاسبة أو إدارة الأعمال', icon: '<path d=\"M3 20h18v2H3zM5 11h3v8H5zM10.5 6h3v13h-3zM16 13h3v6h-3z\" fill=\"currentColor\"/>', electives: ['محاسبة', 'إدارة أعمال'] },\n};\nconst COMMON = [{ id: 'arabic', name: 'اللغة العربية', sub: 'مادة مشتركة', on: true }, { id: 'english', name: 'English', sub: 'مادة مشتركة' }, { id: 'history', name: 'التاريخ', sub: 'مادة مشتركة' }];\nconst ELECTIVE_SUBJECT = { 'فيزياء': 'physics', 'كيمياء': 'chem', 'إدارة أعمال': 'biz', 'رياضيات': 'math', 'برمجة': 'prog', 'علم النفس': 'psych', 'محاسبة': 'acct', 'فرنساوي': 'fr' };\nconst icon = p => `<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\">${p}</svg>`;\nconst ar = n => String(n).replace(/\\d/g, d => '٠١٢٣٤٥٦٧٨٩'[d]);\nconst en = s => String(s).replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));\nconst esc = s => String(s).replace(/[&<>\"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '\"': '&quot;' }[c]));\nconst pad = n => String(n).padStart(2, '0');\n\nfunction chrome(inner, opts = {}) {\n  const t = S.track ? TRACKS[S.track] : null;\n  const f = currentLesson();\n  const pill = opts.pill || (f ? f.l.title : (t ? t.name : 'بكالوريا'));\n  const pillHref = opts.pillHref || (f ? '#/subject/' + S.subject : '#/');\n  const here = (location.hash || '#/').replace(/^#/, '');\n  const cur = here.split('/')[1] || '';\n  app.innerHTML = `<div class=\"page${opts.full ? ' full' : ''}\">\n    <header class=\"top\">\n      <button class=\"icon-btn\" id=\"menu\" aria-label=\"القائمة\">${icon('<path d=\"M4 7h16M4 12h16M4 17h16\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.9\" stroke-linecap=\"round\"/>')}</button>\n      <a class=\"brandpill\" href=\"${pillHref}\"><i>ب</i><span>${esc(pill)}</span></a>\n      <button class=\"icon-btn\" id=\"th\" aria-label=\"الوضع الليلي والنهاري\"></button>\n    </header>\n    ${inner}\n    ${opts.bare ? '' : `<footer class=\"foot\">بكالوريا · للصف الثاني الثانوي</footer>`}\n  </div>\n  <div class=\"dr-scrim\" id=\"ds\"></div>\n  <aside class=\"drawer\" id=\"dr\" aria-hidden=\"true\">\n    <div class=\"dr-h\"><img class=\"drl\" src=\"/icons/icon-96.png\" alt=\"بكالوريا\" width=\"38\" height=\"38\"><div><b>بكالوريا</b><span>تانية بكالوريا</span></div></div>\n    <nav>\n      <a href=\"#/\" class=\"${cur === '' ? 'on' : ''}\">الشات${icon(ICONS.chat)}</a>\n      <a href=\"#/subjects\" class=\"${['subjects', 'subject', 'lesson'].includes(cur) ? 'on' : ''}\">المواد والدروس${icon(ICONS.book)}</a>\n      <a href=\"#/saved\" class=\"${cur === 'saved' ? 'on' : ''}\">المحفوظات${icon(ICONS.book)}</a>\n      <a href=\"#/system\" class=\"${cur === 'system' ? 'on' : ''}\">نظام البكالوريا${icon(ICONS.info)}</a>\n    </nav>\n    <div class=\"dr-sep\"></div>\n    <div class=\"dr-ch\" id=\"drCh\"></div>\n    <div class=\"dr-sep\"></div>\n    <button class=\"dr-row\" id=\"th2\">الوضع الليلي<i class=\"sw\" id=\"sw\"><b></b></i></button>\n    <div class=\"dr-foot\">سلسلة الدراسة: <b>${ar(streakN())}</b> ${streakN() === 1 ? \"يوم\" : \"أيام\"}<br>بكالوريا · للصف الثاني الثانوي</div>\n  </aside>`;\n  const th = $('#th');\n  const paintTh = () => { const dark = document.documentElement.dataset.theme !== 'light';\n    th.innerHTML = dark ? '<svg viewBox=\"0 0 24 24\"><circle cx=\"12\" cy=\"12\" r=\"4.6\" fill=\"currentColor\"/><g stroke=\"currentColor\" stroke-width=\"1.6\" stroke-linecap=\"round\"><path d=\"M12 2.5v2.4M12 19.1v2.4M2.5 12h2.4M19.1 12h2.4M5.2 5.2l1.7 1.7M17.1 17.1l1.7 1.7M18.8 5.2l-1.7 1.7M6.9 17.1l-1.7 1.7\"/></g></svg>'\n      : '<svg viewBox=\"0 0 24 24\"><path d=\"M20 14.5A8.2 8.2 0 019.5 4 8.5 8.5 0 1020 14.5z\" fill=\"currentColor\"/></svg>'; };\n  paintTh();\n  th.onclick = () => { const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light'; localStorage.setItem('bk:theme', next); applyTheme(next); paintTh(); };\n  const dr = $('#dr'), ds = $('#ds');\n  const openDr = o => { dr.classList.toggle('on', o); ds.classList.toggle('on', o); dr.setAttribute('aria-hidden', o ? 'false' : 'true'); };\n  $('#menu').onclick = () => { try { window.__paintChats && window.__paintChats(); } catch { } openDr(true); };\n  ds.onclick = () => openDr(false);\n  dr.querySelectorAll('a').forEach(a => a.addEventListener('click', () => openDr(false)));\n  const plusSvg = '<path d=\"M12 5v14M5 12h14\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\"/>';\n  const bindChats = () => {\n    const el = $('#drCh'); if (!el) return;\n    el.querySelectorAll('a').forEach(a => a.addEventListener('click', () => openDr(false)));\n    const nw = el.querySelector('.dr-new');\n    if (nw) nw.addEventListener('click', ev => {\n      ev.preventDefault(); openDr(false);\n      if ((location.hash || '') === '#/chat/new') viewChat('new'); else location.hash = '#/chat/new';\n    });\n    el.querySelectorAll('[data-del]').forEach(btn => btn.addEventListener('click', ev => {\n      ev.preventDefault(); ev.stopPropagation();\n      const id = btn.dataset.del; chatDrop(id);\n      if (LS.get('chatcur', '') === id) { try { localStorage.removeItem('bk:chatcur'); } catch { } }\n      openDr(false);\n      if ((location.hash || '').includes(id)) location.hash = '#/chat/new'; else chromeRefresh();\n      toast('اتمسحت المحادثة');\n    }));\n    const clr = el.querySelector('#clrChats');\n    if (clr) clr.onclick = () => {\n      if (!confirm('تمسح كل المحادثات؟')) return;\n      chatWipe(); openDr(false);\n      if ((location.hash || '#/').startsWith('#/chat')) location.hash = '#/chat/new'; else chromeRefresh();\n      toast('اتمسحت كل المحادثات');\n    };\n  };\n  const paintChats = () => {\n    const el = $('#drCh'); if (!el) return;\n    const all = chatsAll();\n    const curId = (location.hash || '').split('/')[2] || '';\n    el.innerHTML = `<div class=\"dr-cht\"><span>محادثاتي</span><a class=\"dr-new\" href=\"#/chat/new\">جديدة${icon(plusSvg)}</a></div>`\n      + (all.length\n        ? `<div class=\"dr-cl\">${all.map(c => `<div class=\"dr-ci${curId === c.id ? ' on' : ''}\"><a href=\"#/chat/${c.id}\"><b>${esc(c.title || 'محادثة جديدة')}</b><i>${esc(dayLabel(c.at))}</i></a><button class=\"dr-cx\" data-del=\"${c.id}\" aria-label=\"امسح المحادثة\">×</button></div>`).join('')}</div>\n      <button class=\"dr-clr\" id=\"clrChats\">مسح كل المحادثات</button>`\n        : '<p class=\"dr-empty\">لسه مفيش محادثات محفوظة. أول سؤال بيفتحلك محادثة.</p>');\n    bindChats();\n  };\n  paintChats();\n  window.__paintChats = paintChats;\n  const paintSw = () => $('#sw')?.classList.toggle('on', document.documentElement.dataset.theme !== 'light');\n  paintSw();\n  $('#th2').onclick = () => { th.click(); paintSw(); };\n}\nconst dayLabel = ts => {\n  const d = new Date(ts || Date.now()), now = new Date();\n  const k = x => x.getFullYear() + '-' + x.getMonth() + '-' + x.getDate();\n  const y = new Date(Date.now() - 86400000);\n  if (k(d) === k(now)) return 'النهاردة';\n  if (k(d) === k(y)) return 'امبارح';\n  return `${ar(d.getDate())}/${ar(d.getMonth() + 1)}`;\n};\nconst chromeRefresh = () => { try { route(); } catch { } };\nconst toast = t => { const d = document.createElement('div'); d.className = 'toast'; d.textContent = t; document.body.append(d); setTimeout(() => d.remove(), 2600); };\n\n/* ---------------- screens ---------------- */\nfunction viewTrack() {\n  chrome(`<section class=\"hero\">\n    <div class=\"kicker\"><span></span>منهج البكالوريا · تانية بكالوريا<span></span></div>\n    <h1>ذاكر <em>بذكاء</em>،<br>من صفحات كتابك.</h1>\n    <p>اختار شعبتك، افتح الدرس، واسأل. الإجابة بتطلع من صفحات كتابك نفسه.</p>\n  </section>\n  <div class=\"sect\"><h2>اختار شعبتك</h2><span class=\"sect-note\">٤ مسارات</span></div>\n  <div class=\"tracks\">${Object.entries(TRACKS).map(([k, t], i) => `<button class=\"trk\" data-t=\"${k}\">\n    <span class=\"num\">${ar(pad(i + 1))}</span>\n    <span class=\"trk-ic\">${icon(t.icon)}</span>\n    <b>${t.name}</b><small>${t.sub}</small><span class=\"arrow\">←</span></button>`).join('')}</div>`, { change: false });\n  app.querySelectorAll('[data-t]').forEach(b => b.onclick = () => { S.track = b.dataset.t; S.elective = null; localStorage.setItem('bk:track', S.track); localStorage.removeItem('bk:elective'); location.hash = '#/elective'; });\n}\nfunction viewElective() {\n  const t = TRACKS[S.track]; if (!t) return (location.hash = '#/');\n  chrome(`<a class=\"back\" href=\"#/\">→ رجوع</a>\n  <section class=\"hero sm\"><div class=\"kicker\"><span></span>شعبة ${t.name}<span></span></div><h1>اختار <em>مادتك</em> الاختيارية</h1>\n  <p>معاك ٣ مواد مشتركة، ومادة واحدة بس من شعبتك.</p></section>\n  <div class=\"tracks two\">${t.electives.map((e, i) => `<button class=\"trk\" data-e=\"${e}\">\n    <span class=\"num\">${ar(pad(i + 1))}</span><span class=\"trk-ic\">${icon(t.icon)}</span>\n    <b>${e}</b><small>مادة اختيارية · ${t.name}</small><span class=\"arrow\">←</span></button>`).join('')}</div>`, { change: false });\n  app.querySelectorAll('[data-e]').forEach(b => b.onclick = () => { S.elective = b.dataset.e; localStorage.setItem('bk:elective', S.elective); location.hash = '#/subjects'; });\n}\nconst hasContent = sid => { const s = S.cur.subjects[sid]; return !!s && s.books.some(b => b.units.some(u => u.lessons.some(l => l.available))); };\nfunction viewSubjects() {\n  const subs = Object.values(S.cur.subjects).filter(s => hasContent(s.id));\n  const ic = icon('<path d=\"M5 3h11a3 3 0 013 3v15H8a3 3 0 01-3-3zM8 7h8M8 11h8\" stroke=\"currentColor\" stroke-width=\"2\" fill=\"none\"/>');\n  const n = s => s.books.reduce((a, b) => a + b.units.reduce((m, u) => m + u.lessons.filter(l => l.available).length, 0), 0);\n  chrome(`<a class=\"back\" href=\"#/\">→ رجوع للشات</a>\n  <section class=\"hero sm\"><div class=\"kicker\"><span></span>مكتبتك<span></span></div><h1>المواد <em>والدروس</em></h1>\n  <p>اختيارية خالص — تقدر تسأل في الشات من غير ما تختار حاجة.</p></section>\n  <div class=\"subs\">${subs.map(s => `<a class=\"sub on\" href=\"#/subject/${s.id}\"><span class=\"state\">${ar(n(s))} درس</span><span class=\"sub-ic\">${ic}</span><b>${esc(s.title)}</b><small>${esc(s.sub || '')}</small><span class=\"arrow\">←</span></a>`).join('')}</div>\n  <p class=\"note\">كل الدروس اللي مفتوحة هنا متجرّبة وشغالة.</p>`);\n}\nfunction viewSubject(subjectId, bookId) {\n  const sid = S.cur.subjects[subjectId] ? subjectId : S.subject;\n  const sub = S.cur.subjects[sid]; if (!sub) return (location.hash = '#/subjects');\n  S.subject = sid; localStorage.setItem('bk:subject', sid);\n  const book = sub.books.find(b => b.id === bookId) || sub.books[0];\n  chrome(`<a class=\"back\" href=\"#/subjects\">→ المواد</a>\n  <section class=\"hero sm\"><div class=\"kicker\"><span></span>${book.subtitle || sub.title}<span></span></div><h1>${sub.title}</h1></section>\n  ${sub.books.length > 1 ? `<div class=\"seg\">${sub.books.map(b => `<a class=\"${b.id === book.id ? 'on' : ''}\" href=\"#/subject/${sid}/${b.id}\">${b.title}</a>`).join('')}</div>` : ''}\n  <div class=\"units\">${book.units.map((u, i) => `<div class=\"unit\">\n    <div class=\"unit-h\"><span class=\"med\">${ar(i + 1)}</span><div><h3>${u.title}${u.name ? ' · ' + u.name : ''}</h3><small>${ar(u.lessons.length)} ${u.lessons.length > 2 ? 'دروس' : 'درسان'}</small></div></div>\n    <ul class=\"lessons\">${u.lessons.map(l => l.available\n      ? `<li><a class=\"ls on\" href=\"#/lesson/${l.id}\"><span class=\"ls-t\">${esc(l.title)}</span>${l.kind ? `<span class=\"ls-k\">${l.kind}</span>` : ''}<span class=\"ls-go\">افتح ←</span></a></li>`\n      : `<li><div class=\"ls\"><span class=\"ls-t\">${esc(l.title)}</span>${l.kind ? `<span class=\"ls-k\">${l.kind}</span>` : ''}<span class=\"ls-go\">قريبًا</span></div></li>`).join('')}</ul>\n  </div>`).join('')}</div>\n  <p class=\"note\">التقسيم مأخوذ من فهارس الكتب الرسمية نفسها.</p>`);\n}\nconst findLesson = id => { for (const s of Object.values(S.cur.subjects)) for (const b of s.books) for (const u of b.units) for (const l of u.lessons) if (l.id === id) return { s, b, u, l }; };\nconst subjOf = () => S.cur.subjects[S.subject] || S.cur.subjects.arabic;\nconst firstAvailable = () => { const s = subjOf(); for (const b of s.books) for (const u of b.units) for (const l of u.lessons) if (l.available) return l.id; return null; };\nfunction currentLesson() {\n  const saved = localStorage.getItem('bk:lesson');\n  const f = saved ? findLesson(saved) : null;\n  if (f && f.l.available) { S.subject = f.s.id; return f; }\n  const id = firstAvailable(); return id ? findLesson(id) : null;\n}\nconst ICONS = {\n  chat: '<path d=\"M4 5h16v11H9l-5 4z\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linejoin=\"round\"/>',\n  book: '<path d=\"M5 3h11a3 3 0 013 3v15H8a3 3 0 01-3-3zM8 7h8M8 11h8\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\"/>',\n  timer: '<circle cx=\"12\" cy=\"13\" r=\"7.5\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\"/><path d=\"M12 9v4l2.5 2M9 2h6\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\"/>',\n  path: '<path d=\"M5 19c0-7 4-12 14-14-2 10-7 14-14 14z\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linejoin=\"round\"/>',\n  info: '<circle cx=\"12\" cy=\"12\" r=\"8.5\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\"/><path d=\"M12 11v6M12 7.6v.9\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.9\" stroke-linecap=\"round\"/>',\n  spark: '<path d=\"M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.6\" stroke-linejoin=\"round\"/>',\n  list: '<path d=\"M5 7h14M5 12h14M5 17h9\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.9\" stroke-linecap=\"round\"/>',\n  dl: '<path d=\"M12 4v11m0 0l-4-4m4 4l4-4M5 19h14\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.9\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>',\n};\nconst navBar = active => {\n  const cur = currentLesson();\n  return `<nav class=\"nav\">\n    <a class=\"${active === 'chat' ? 'on' : ''}\" href=\"#/\">${icon(ICONS.chat)}<span>الشات</span></a>\n    <a class=\"${active === 'lessons' ? 'on' : ''}\" href=\"#/subject/${S.subject}\">${icon(ICONS.book)}<span>الدروس</span></a>\n    <a class=\"${active === 'exam' ? 'on' : ''}\" href=\"#/exam/${cur ? cur.l.id : ''}\">${icon(ICONS.timer)}<span>امتحان</span></a>\n    <a class=\"${active === 'path' ? 'on' : ''}\" href=\"#/tracks\">${icon(ICONS.path)}<span>المسار</span></a>\n  </nav>`;\n};\n\n/* ---------------- reading the student's own pages ---------------- */\nfunction mountUpload(getExtra, setExtra, onRead) {\n  const btn = $('#bUp'); if (!btn) return;\n  const fi = document.createElement('input');\n  fi.type = 'file'; fi.accept = 'image/*,application/pdf,.pdf'; fi.multiple = true; fi.hidden = true; app.append(fi);\n  const host = btn.closest('.pane') || btn.closest('.chatwrap') || app;\n  const strip = document.createElement('div'); strip.className = 'upth'; host.append(strip);\n  const chat = $('#chat');\n  const toData = fl => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = rej; r.readAsDataURL(fl); });\n  const MAX_PAGES = 1000;\n\n  async function shrink(file) {\n    const url = await toData(file);\n    if (/^data:application\\/pdf/i.test(url)) return { mime: 'application/pdf', data: url.split(',')[1] };\n    const bmp = await createImageBitmap(file).catch(() => null);\n    if (!bmp) throw new Error('الصورة مش مقروءة، جرّب صورة تانية.');\n    const max = 2200, sc = Math.min(1, max / Math.max(bmp.width, bmp.height));\n    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * sc); c.height = Math.round(bmp.height * sc);\n    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);\n    const jpeg = c.toDataURL('image/jpeg', 0.92);\n    return { mime: 'image/jpeg', data: jpeg.split(',')[1], thumb: jpeg };\n  }\n\n  // a PDF is read on the device: text pages become text, scanned pages become page images\n  async function readPdf(file, say) {\n    const lib = await ensurePdfJs().catch(() => null);\n    if (!lib) throw new Error('حاول تاني بعد شوية.');\n    const doc = await window.pdfjsLib.getDocument({ data: await file.arrayBuffer(), isEvalSupported: false }).promise;\n    const n = doc.numPages;\n    if (n > MAX_PAGES) throw new Error('الملف أكبر من الحد، جرّب ملف لحد ١٠٠٠ صفحة.');\n    const texts = [];\n    for (let p = 1; p <= n; p++) {\n      const page = await doc.getPage(p);\n      const tc = await page.getTextContent();\n      texts.push(tc.items.map(it => it.str).join(' ').replace(/\\s+/g, ' ').trim());\n      if (p % 10 === 0 || p === n) say(`بقرا الملف… ${ar(p)} من ${ar(n)} صفحة`);\n    }\n    const totalChars = texts.join('').length;\n    if (totalChars > 400 * n) {\n      const text = texts.map((t, k) => `[صفحة ${k + 1}] ${t}`).join('\\n');\n      return { kind: 'text', text, pages: n };\n    }\n    // a scanned PDF goes to the reader whole when it fits, otherwise page by page\n    if (file.size <= 8 * 1024 * 1024) return { kind: 'pdf', file, pages: n };\n    const cap = Math.min(n, 36);\n    const images = [];\n    for (let p = 1; p <= cap; p += 6) {\n      const batch = [];\n      for (let q = p; q < Math.min(p + 6, cap + 1); q++) {\n        const page = await doc.getPage(q);\n        const vp = page.getViewport({ scale: 1.5 });\n        const c = document.createElement('canvas'); c.width = Math.round(vp.width); c.height = Math.round(vp.height);\n        await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;\n        batch.push(c.toDataURL('image/jpeg', 0.82).split(',')[1]);\n      }\n      images.push(...batch);\n      say(`بقرا صفحات الملف… ${ar(Math.min(p + 5, cap))} من ${ar(cap)}`);\n    }\n    return { kind: 'images', images, pages: n, capped: cap };\n  }\n\n  async function readImages(images, say) {\n    const out = [];\n    for (let i = 0; i < images.length; i += 6) {\n      say(`بقرا الصور… ${ar(Math.min(i + 6, images.length))} من ${ar(images.length)}`);\n      const j = await api('/api/read', { files: images.slice(i, i + 6).map(d => ({ mime: 'image/jpeg', data: d })) });\n      out.push(j.text);\n    }\n    return out.join('\\n\\n');\n  }\n\n  btn.onclick = () => fi.click();\n  fi.onchange = async () => {\n    const files = [...fi.files].slice(0, 4); fi.value = '';\n    if (!files.length) return;\n    btn.classList.add('busy');\n    const box = document.createElement('div'); box.className = 'msg a';\n    box.innerHTML = '<span class=\"ava\">ب</span><div class=\"body\"><span class=\"typing\"><i></i><i></i><i></i></span></div>';\n    const body = box.querySelector('.body');\n    const say = t => { body.innerHTML = esc(t); if (chat) chat.scrollTop = chat.scrollHeight; };\n    if (chat) { chat.append(box); chat.scrollTop = chat.scrollHeight; }\n    let note = '';\n    try {\n      const texts = [], pics = [];\n      for (const fl of files) {\n        if (/pdf$/i.test(fl.type) || /\\.pdf$/i.test(fl.name)) {\n          say('بفتح الملف…');\n          const r = await readPdf(fl, say);\n          if (r.kind === 'text') {\n            let t = r.text;\n            if (t.length > 20000) { say('بقرا الملف وألخصه…'); t = (await api('/api/digest', { text: t })).text; }\n            texts.push(t);\n          } else if (r.kind === 'pdf') {\n            say('بقرا الملف…');\n            const b64pdf = await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1]); fr.onerror = rej; fr.readAsDataURL(fl); });\n            const j = await api('/api/read', { files: [{ mime: 'application/pdf', data: b64pdf }] });\n            texts.push(j.text);\n          } else {\n            pics.push(...r.images);\n            if (r.capped < r.pages) note = ` (الملف ${ar(r.pages)} صفحة، قريت أول ${ar(r.capped)})`;\n          }\n        } else {\n          const sp = await shrink(fl);\n          if (sp.thumb) { const im = document.createElement('img'); im.src = sp.thumb; strip.append(im); }\n          pics.push(sp.data);\n        }\n      }\n      if (pics.length) texts.push(await readImages(pics, say));\n      const all = texts.filter(Boolean).join('\\n\\n').slice(0, 60000);\n      if (!all) throw new Error('الملفات مش مقروءة، جرّب صور أو ملف تاني.');\n      setExtra((getExtra() + '\\n\\n' + all).slice(-60000));\n      if (onRead) { onRead(files.length, note); }\n      else body.innerHTML = `تمت قراءة ${ar(files.length)} ${files.length === 1 ? 'ملف' : 'ملفات'}${note}.`;\n    } catch (e) { body.innerHTML = plain(e); }\n    btn.classList.remove('busy'); if (chat) chat.scrollTop = chat.scrollHeight;\n  };\n}\n\n/* ---------------- model text ---------------- */\n// The app checks every answer against the source pages in the background.\n// Page numbers and technical details never reach the screen.\nconst stripPages = s => String(s)\n  .replace(/\\[[^\\]\\n]{0,14}?ص\\s*[\\d٠-٩][^\\]\\n]{0,14}?\\]/g, '')\n  .replace(/(?:في\\s+)?الصفحة\\s+(?:رقم\\s+)?[\\d٠-٩]{1,3}/g, '')\n  .replace(/(^|[\\s(«»،.,:؛])ص\\s*[\\d٠-٩]{1,3}(?![\\d٠-٩])/g, '$1')\n  .replace(/[ \\t]{2,}/g, ' ').replace(/[ \\t]+([،.,:؛])/g, '$1');\nfunction md(t) {\n  const lines = esc(stripPages(t)).split('\\n'); let out = '', ul = false;\n  const inline = s => s.replace(/\\*\\*(.+?)\\*\\*/g, '<b>$1</b>');\n  for (const ln of lines) {\n    const m = ln.match(/^\\s*[-*•]\\s+(.*)/);\n    if (m) { if (!ul) { out += '<ul>'; ul = true; } out += `<li>${inline(m[1])}</li>`; continue; }\n    if (ul) { out += '</ul>'; ul = false; }\n    if (/^\\s*#{1,4}\\s*\\S/.test(ln)) out += `<h2>${inline(ln.replace(/^\\s*#+\\s*/, ''))}</h2>`;\n    else if (/^\\s*«.+»\\s*$/.test(ln)) out += `<div class=\"qt\">${inline(ln.trim())}</div>`;\n    else if (ln.trim()) out += `<p>${inline(ln)}</p>`;\n  }\n  return out + (ul ? '</ul>' : '');\n}\nasync function api(path, body) {\n  for (let attempt = 0; attempt < 2; attempt++) {\n    const ac = new AbortController();\n    const tm = setTimeout(() => ac.abort(), attempt === 0 ? 75000 : 45000);\n    let r;\n    try { r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: ac.signal }); }\n    catch (e) {\n      clearTimeout(tm);\n      if (attempt === 0) { await new Promise(s => setTimeout(s, 1200)); continue; }\n      throw new Error(ac.signal.aborted ? 'السؤال خد وقت أطول من المعتاد. جرّب تبعته تاني، ولو حصل تاني اختصره شوية.' : 'مفيش اتصال، جرّب تاني.');\n    }\n    clearTimeout(tm);\n    const j = await r.json().catch(() => ({}));\n    if (r.ok) return j;\n    if ((r.status === 503 || r.status === 429) && attempt === 0) { await new Promise(s => setTimeout(s, 2500)); continue; }\n    throw new Error(j.error || 'بنجهّز الدرس دلوقتي… استنى ثانية وجرّب تاني.');\n  }\n}\nconst plain = e => { const m = String(e && e.message || ''); return esc(/[\\u0600-\\u06FF]/.test(m) ? m : 'حاول تاني بعد شوية.'); };\nconst cache = (id, k, v) => { try { localStorage.setItem(`bk:${k}:${id}`, JSON.stringify(v)); } catch { } };\nconst cached = (id, k) => { try { return JSON.parse(localStorage.getItem(`bk:${k}:${id}`)); } catch { } };\n\n/* ---------------- أزرار PDF على أي إجابة ---------------- */\nconst cpStore = new Map(); let cpSeq = 0;\nfunction pdfBtn(q, a) { const id = String(++cpSeq); cpStore.set(id, { q, a }); return `<button class=\"mbtn\" data-cpdf=\"${id}\">حفظ PDF</button>`; }\nfunction onPdfAction(e) {\n  const dl = e.target.closest('[data-dl]');\n  if (dl) { const it = fileStore.get(dl.dataset.dl); if (it) downloadViaForm(it.blob, it.name); return true; }\n  const sh = e.target.closest('[data-share]');\n  if (sh) { const it = fileStore.get(sh.dataset.share); if (it) sharePdf(it.blob, it.name); return true; }\n  const pb = e.target.closest('[data-cpdf]');\n  if (pb) {\n    const it = cpStore.get(pb.dataset.cpdf);\n    if (it) { const holder = pb.closest('.body') || pb.parentElement; makeChatPdf(holder, it.q, it.a); }\n    return true;\n  }\n  return false;\n}\n\n/* ---------------- chat-first home ---------------- */\nconst PDF_INTENT = /(بي\\s*دي\\s*اف|pdf|بيدياف|ملف الدرس|نزّل|نزّللي|حمّل|اطبع|طباعة)/i;\nconst EXAM_INTENT = /(امتحان|امتحانات|اختبرني|اختبر|كويز)/;\nfunction viewChat(cid) {\n  // الشات الرئيسي مفتوح دايمًا من غير سياق درس — السياق بيتفتح بس من جوه الدرس\n  const l = null;\n  bumpDay();\n  let conv;\n  if (cid === 'new') conv = null;\n  else if (cid) conv = chatGet(cid);\n  else conv = chatGet(LS.get('chatcur', '')) || chatsAll()[0] || null;\n  if (!conv) conv = { id: newChatId(), title: '', at: Date.now(), items: [] };\n  LS.set('chatcur', conv.id);\n  const hist = []; let busy = false, extra = conv.ex || ''; let lastQA = null;\n  const keep = () => {\n    try {\n      chatUpsert(chatTrim(conv));\n      if ((location.hash || '').startsWith('#/chat/')) history.replaceState(null, '', '#/chat/' + conv.id);\n      window.__paintChats && window.__paintChats();\n    } catch { }\n  };\n  chrome(`<div class=\"chatwrap\">\n      <div class=\"ctxbar\" id=\"ctxbar\">${l ? `<span class=\"ctxpill\">السياق: ${esc(l.title)}<button id=\"ctxx\" aria-label=\"شيل السياق\">×</button></span>` : `<span class=\"ctxpill soft\">شات مفتوح · اسأل في أي مادة</span>`}</div>\n      <div class=\"chat\" id=\"chat\"><div class=\"welcome\"><div class=\"wmark\">ب</div><h2>مساعد بكالوريا</h2><p>اسأل في أي مادة: عربي، إنجليزي، رياضة، فيزياء، كيمياء، تاريخ… والإجابة تيجي على طول.</p><p class=\"wsub\">ارفع صورة من كتابك لو حبيت، وحوّل أي إجابة لملف PDF من زرار «حفظ PDF».</p></div></div>\n      <form class=\"compose\" id=\"f\"><button type=\"button\" class=\"attach\" id=\"bUp\" aria-label=\"صوّر أو ارفع ملف\"><svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M12 5v14M5 12h14\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.9\" stroke-linecap=\"round\"/></svg></button><textarea id=\"in\" placeholder=\"اسأل في أي مادة…\" rows=\"1\"></textarea><button class=\"send\" aria-label=\"إرسال\"><svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M12 19V5M6 11l6-6 6 6\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></svg></button></form>\n    </div>`, { bare: true, full: true, pill: l ? l.title : 'بكالوريا' });\n\n  const chat = $('#chat');\n  const cx = document.getElementById('ctxx');\n  if (cx) cx.onclick = () => { localStorage.removeItem('bk:lesson'); viewChat(); };\n  const add = (cls, html) => { const h = chat.querySelector('.welcome, .empty-hint'); if (h) h.remove(); const d = document.createElement('div'); d.className = 'msg ' + cls; d.innerHTML = html; chat.append(d); chat.scrollTop = chat.scrollHeight; return d; };\n  const typing = () => add('a', '<span class=\"ava\">ب</span><div class=\"body\"><span class=\"typing\"><i></i><i></i><i></i></span></div>');\n  const bubble = html => `<span class=\"ava\">ب</span><div class=\"body\">${html}</div>`;\n  const streamInto = (el, text, done) => {\n    let i = 0; const step = Math.max(10, Math.ceil(text.length / 55));\n    const tick = () => {\n      i = Math.min(text.length, i + step);\n      el.innerHTML = bubble(md(text.slice(0, i)));\n      if (chat) chat.scrollTop = chat.scrollHeight;\n      if (i < text.length) setTimeout(tick, 24); else if (done) done();\n    };\n    tick();\n  };\n  const actRow = (q, a) => `<div class=\"mact\">${pdfBtn(q, a)}${l ? saveBtn(l.id, l.title, q, a) : ''}</div>`;\n  // استرجاع المحادثة زي ما كانت (نص كامل، بنفس الترتيب)\n  if (conv.items && conv.items.length) {\n    conv.items.forEach(it => {\n      if (it.r === 'u') add('u', `<div class=\"body\">${esc(it.t)}</div>`);\n      else if (it.k === 'exam') add('a', bubble(`<h2>امتحان جاهز</h2><p>${esc(it.t)}</p><div class=\"pdfbtns\"><a class=\"btn gold\" href=\"${esc(it.href || '#/')}\">افتح الامتحان</a></div>`));\n      else add('a', bubble(md(it.t)));\n    });\n    conv.items.filter(x => x.r === 'u' || (x.r === 'a' && x.k !== 'exam')).slice(-8)\n      .forEach(x => hist.push({ role: x.r === 'u' ? 'user' : 'assistant', text: x.t }));\n    while (hist.length && hist[hist.length - 1].role === 'user') hist.pop();\n    const lastA = [...conv.items].reverse().find(x => x.r === 'a' && x.k !== 'exam');\n    const lastU = [...conv.items].reverse().find(x => x.r === 'u');\n    if (lastA && lastU) lastQA = { q: lastU.t, a: lastA.t };\n  }\n  const ask = async q => {\n    if (busy) return; busy = true;\n    add('u', `<div class=\"body\">${esc(q)}</div>`);\n    conv.items.push({ r: 'u', t: q });\n    if (!conv.title) conv.title = chatTitle(q);\n    keep();\n    const t = typing();\n    if (!l && EXAM_INTENT.test(q)) {\n      try {\n        const j = await api('/api/exam', { topic: q });\n        const url = location.origin + j.path;\n        const line = `${ar(j.count)} أسئلة${j.subject ? ' في ' + j.subject : ''}${j.title ? ' · ' + j.title : ''}. افتحه، حلّه، وشوف نتيجتك في الآخر، وتقدر تبعته لأي حد.`;\n        conv.items.push({ r: 'a', t: line, k: 'exam', href: j.path }); keep();\n        t.innerHTML = bubble(`<h2>امتحان جاهز</h2><p>${esc(line)}</p><div class=\"pdfbtns\"><a class=\"btn gold\" href=\"${j.path}\">افتح الامتحان</a><button class=\"btn ghost\" data-copy=\"${url}\">انسخ الرابط</button></div>`);\n      } catch (e) { t.innerHTML = bubble(plain(e)); }\n    } else if (EXAM_INTENT.test(q)) {\n      try {\n        const j = await api('/api/exam', { lessonId: l.id });\n        const url = location.origin + j.path;\n        t.innerHTML = bubble(`<h2>امتحان جاهز</h2><p>${ar(j.count)} أسئلة من درس «${esc(l.title)}». افتحه من اللينك ده، وحلّه، وهتلاقي نتيجتك في الآخر، وتقدر تبعته لأي حد.</p><div class=\"pdfbtns\"><a class=\"btn gold\" href=\"${j.path}\">افتح الامتحان</a><button class=\"btn ghost\" data-copy=\"${url}\">انسخ الرابط</button></div>`);\n      } catch (e) { t.innerHTML = bubble(plain(e)); }\n    } else if (PDF_INTENT.test(q)) {\n      if (l) {\n        try { const blob = await buildLessonPdfText(l.id); t.innerHTML = bubble(pdfCardHtml(l.title, keepFile(blob, l.title + '.pdf'), blob.size)); }\n        catch (e) { t.innerHTML = bubble(plain(e)); }\n      } else if (lastQA) {\n        await makeChatPdf(t, lastQA.q, lastQA.a);\n      } else {\n        t.innerHTML = bubble(`<h2>محتاج سؤال الأول</h2><p>اسألني أي سؤال، وبعد ما أجاوبك اضغط «حفظ PDF» تحت الإجابة وهعملك ملف مرتب بمقاس A4.</p>`);\n      }\n    } else {\n      hist.push({ role: 'user', text: q });\n      try {\n        const body = { message: q, history: hist.slice(0, -1), extra }; if (l) body.lessonId = l.id;\n        const j = await api('/api/chat', body);\n        hist.push({ role: 'assistant', text: j.text }); lastQA = { q, a: j.text };\n        conv.items.push({ r: 'a', t: j.text }); keep();\n        streamInto(t, j.text, () => { t.innerHTML = bubble(md(j.text) + actRow(q, j.text)); });\n      }\n      catch (e) { t.innerHTML = bubble(plain(e)); }\n    }\n    busy = false; chat.scrollTop = chat.scrollHeight;\n  };\n  $('#f').onsubmit = e => { e.preventDefault(); const q = $('#in').value.trim(); if (q.length < 2) return; $('#in').value = ''; ask(q); };\n  $('#in').onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('#f').requestSubmit(); } };\n  chat.addEventListener('click', e => {\n    if (onPdfAction(e)) return;\n    const cp = e.target.closest('[data-copy]');\n    if (cp) { navigator.clipboard?.writeText(cp.dataset.copy); toast('اتنسخ الرابط'); return; }\n\n  });\n  mountUpload(() => extra, t => { extra = t; conv.ex = String(t || '').slice(-20000); keep(); },\n    n => { ask(n > 1 ? 'حل الأسئلة اللي في الملفات دي أو اشرحها بالتفصيل' : 'حل الأسئلة اللي في الصورة دي أو اشرحها بالتفصيل، ولو فيها تمرين جاوب كل فقراته'); });\n}\n\n/* ---------------- lesson ---------------- */\nfunction viewLesson(id) {\n  const f = findLesson(id); if (!f || !f.l.available) return (location.hash = '#/subject/' + S.subject);\n  const { s, b, u, l } = f; bumpDay(); S.subject = s.id; localStorage.setItem('bk:subject', s.id); localStorage.setItem('bk:lesson', l.id); let page = 0; const hist = []; let busy = false; let extra = '';\n  chrome(`<div class=\"lesson-h\">\n    <a class=\"back\" href=\"#/subject/${s.id}/${b.id}\">→ ${b.title}</a>\n    <div class=\"kicker\"><span></span>${u.title}${u.name ? ' · ' + u.name : ''}<span></span></div>\n    <h1>${esc(l.title)}</h1>\n    <div class=\"meta\"><span>${ar(l.pages.length)} صفحات</span>${l.kind ? `<span>${l.kind}</span>` : ''}<span>${s.title}</span></div>\n  </div>\n  <div class=\"seg2\"><button class=\"on\" data-m=\"pages\">صفحات الدرس</button><button data-m=\"chat\">المساعد</button></div>\n  <div class=\"lv\">\n    <section class=\"pane pp\" id=\"pp\">\n      <div class=\"viewer\"><img id=\"pi\" alt=\"صفحة من الدرس\"></div>\n      <div class=\"viewer-bar\"><div class=\"pager\"><button id=\"pv\" aria-label=\"السابق\">→</button><span id=\"pn\"></span><button id=\"nx\" aria-label=\"التالي\">←</button></div><div class=\"thumbs\" id=\"thumbs\"></div></div>\n      <div class=\"upl\"><button class=\"ghost\" id=\"bUp\">صوّر صفحة من كتابك أو ارفع ملف</button><span class=\"uphint\" id=\"upInfo\"></span></div>\n      <div class=\"upth\" id=\"upTh\"></div>\n    </section>\n    <section class=\"pane cp\" id=\"cp\">\n      <div class=\"acts\"><button class=\"btn gold\" id=\"bEx\">${icon(ICONS.spark)}<span>اشرح</span></button><button class=\"btn gold-o\" id=\"bQ\">${icon(ICONS.list)}<span>أسئلة</span></button><button class=\"btn ghost\" id=\"bXm\">${icon(ICONS.timer)}<span>امتحان</span></button><button class=\"btn ghost\" id=\"bDl\">${icon(ICONS.dl)}<span>ملف</span></button></div>\n      <div class=\"chat\" id=\"chat\"><div class=\"empty-hint\">اسأل عن أي حاجة في الدرس،<br>أو ابدأ بـ<b>اشرح</b> عشان تاخد الشرح كامل.</div></div>\n      <form class=\"compose\" id=\"f\"><textarea id=\"in\" placeholder=\"اكتب سؤالك عن الدرس…\" rows=\"1\"></textarea><button class=\"send\" aria-label=\"إرسال\"><svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M12 19V5M6 11l6-6 6 6\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></svg></button></form>\n    </section>\n  </div>`, { full: true });\n  const img = $('#pi'), pn = $('#pn'), th = $('#thumbs'), chat = $('#chat');\n  th.innerHTML = l.pages.map((p, i) => `<img src=\"${p}\" data-i=\"${i}\" loading=\"lazy\" alt=\"\">`).join('');\n  const show = i => {\n    page = Math.max(0, Math.min(l.pages.length - 1, i)); img.src = l.pages[page];\n    pn.innerHTML = `${ar(page + 1)} من ${ar(l.pages.length)}`;\n    $('#pv').disabled = page === 0; $('#nx').disabled = page === l.pages.length - 1;\n    th.querySelectorAll('img').forEach((t, k) => t.classList.toggle('on', k === page));\n    th.children[page]?.scrollIntoView({ inline: 'center', block: 'nearest' });\n  };\n  $('#nx').onclick = () => show(page + 1); $('#pv').onclick = () => show(page - 1);\n  th.onclick = e => { if (e.target.dataset.i) show(+e.target.dataset.i); };\n  img.onclick = () => { const z = document.createElement('div'); z.className = 'zoom'; z.innerHTML = `<img src=\"${img.src}\">`; z.onclick = () => z.remove(); document.body.append(z); };\n\n  mountUpload(() => extra, t => { extra = t; },\n    n => { const q = n > 1 ? 'حل الأسئلة اللي في الملفات دي أو اشرحها واربطها بالدرس' : 'حل الأسئلة اللي في الصورة دي أو اشرحها واربطها بالدرس'; hist.push({ role: 'user', text: q }); run(q, '/api/chat', { message: q, history: hist.slice(0, -1), extra }, j => { hist.push({ role: 'assistant', text: j.text }); return md(j.text) + `<div class=\"mact\">${pdfBtn(q, j.text)}${saveBtn(id, l.title, q, j.text)}</div>`; }); });\n\n  const add = (cls, html) => { const h = chat.querySelector('.empty-hint'); if (h) h.remove(); const d = document.createElement('div'); d.className = 'msg ' + cls; d.innerHTML = html; chat.append(d); chat.scrollTop = chat.scrollHeight; return d; };\n  const typing = () => add('a', '<span class=\"ava\">ب</span><div class=\"body\"><span class=\"typing\"><i></i><i></i><i></i></span></div>');\n  const bubble = html => `<span class=\"ava\">ب</span><div class=\"body\">${html}</div>`;\n  async function run(label, path, body, render) {\n    if (busy) return; busy = true; app.querySelectorAll('.btn').forEach(x => x.disabled = true);\n    if (label) add('u', `<div class=\"body\">${esc(label)}</div>`);\n    const t = typing();\n    try {\n      const req = api(path, { lessonId: id, ...body });\n      const res = path === '/api/explain'\n        ? await Promise.race([req, new Promise((_, rej) => setTimeout(() => rej(new Error('slow')), 20000))])\n        : await req;\n      t.innerHTML = bubble(render(res));\n    }\n    catch (e) {\n      if (path === '/api/explain') {\n        // الشرح الطويل ممكن ياخد وقت أو يفشل؛ الشات بيرد أسرع، فنجرّبه بدل رسالة الخطأ\n        try {\n          const j = await api('/api/chat', { lessonId: id, message: 'اشرح الدرس ده' });\n          cache(id, 'ex', j.text);\n          t.innerHTML = bubble(md(j.text));\n          busy = false; app.querySelectorAll('.btn').forEach(x => x.disabled = false); chat.scrollTop = chat.scrollHeight;\n          return;\n        } catch (e2) { }\n      }\n      t.innerHTML = bubble(plain(e));\n    }\n    busy = false; app.querySelectorAll('.btn').forEach(x => x.disabled = false); chat.scrollTop = chat.scrollHeight;\n  }\n  let lastExport = 'lesson';\n  const ask = q => { lastExport = /امتحان|امتحانات/.test(q) ? 'exam' : 'lesson'; hist.push({ role: 'user', text: q }); return run(q, '/api/chat', { message: q, history: hist.slice(0, -1), extra }, j => { hist.push({ role: 'assistant', text: j.text }); return md(j.text) + `<div class=\"mact\">${pdfBtn(q, j.text)}${saveBtn(id, l.title, q, j.text)}</div>`; }); };\n  $('#f').onsubmit = e => { e.preventDefault(); const q = $('#in').value.trim(); if (q.length < 2) return; $('#in').value = ''; ask(q); };\n  $('#in').onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('#f').requestSubmit(); } };\n  $('#bEx').onclick = () => run('اشرح الدرس', '/api/explain', { extra }, j => { cache(id, 'ex', j.text); return md(j.text); });\n  $('#bQ').onclick = () => run('اعملي أسئلة من الدرس', '/api/questions', { extra }, j => { cache(id, 'q', j.questions); return quizHTML(j.questions); });\n  $('#bXm').onclick = () => location.hash = '#/exam/' + id;\n  $('#bDl').onclick = async () => { const btn = $('#bDl'); if (btn.disabled) return; btn.disabled = true; const old = btn.innerHTML; btn.innerHTML = '<span>بيتجهز…</span>'; try { if (lastExport === 'exam') await deliverExamPdf(id); else await deliverPdf(id); } finally { btn.innerHTML = old; btn.disabled = false; } };\n\n  app.querySelectorAll('[data-m]').forEach(t => t.onclick = () => {\n    app.querySelectorAll('[data-m]').forEach(x => x.classList.toggle('on', x === t));\n    $('#pp').classList.toggle('hide', t.dataset.m !== 'pages'); $('#cp').classList.toggle('hide', t.dataset.m !== 'chat');\n  });\n  $('#cp').classList.add('hide'); if (matchMedia('(min-width:980px)').matches) $('#cp').classList.remove('hide');\n  addEventListener('resize', () => { if (matchMedia('(min-width:980px)').matches) { $('#cp').classList.remove('hide'); $('#pp').classList.remove('hide'); } });\n\n  chat.addEventListener('click', e => {\n    if (onPdfAction(e)) return;\n    const o = e.target.closest('.opt'); if (o) { const q = o.closest('.q'); if (q.dataset.done) return; q.dataset.done = 1; const right = +q.dataset.a; q.querySelectorAll('.opt').forEach((x, i) => { if (i === right) x.classList.add('right'); else if (x === o) x.classList.add('wrong'); }); q.querySelector('.rev').hidden = false; return; }\n    const r = e.target.closest('.show'); if (r) { r.nextElementSibling.hidden = false; r.hidden = true; }\n  });\n  show(0);\n}\n\nconst LV = { basic: 'أساسي', mid: 'متوسط', advanced: 'متقدم' };\nconst lvlChip = q => q.level && LV[q.level] ? `<span class=\"lvl lvl-${q.level}\">${LV[q.level]}</span> ` : '';\nfunction quizHTML(qs) {\n  return `<h2>أسئلة من الدرس</h2>` + qs.map((q, i) => q.type === 'mcq' && Array.isArray(q.choices)\n    ? `<div class=\"q\" data-a=\"${+q.answer}\">${lvlChip(q)}<b>${ar(i + 1)}. ${esc(q.q)}</b><div class=\"opts\">${q.choices.map(c => `<button class=\"opt\">${esc(c)}</button>`).join('')}</div><div class=\"rev\" hidden>الإجابة الصحيحة: ${esc(q.choices[+q.answer] ?? '')}${q.why ? ' — ' + esc(stripPages(q.why)) : ''}</div></div>`\n    : `<div class=\"q\">${lvlChip(q)}<b>${ar(i + 1)}. ${esc(q.q)}</b><div><button class=\"chip show\" style=\"margin-top:10px\">أظهر الإجابة</button><div class=\"rev\" hidden>${esc(stripPages(q.answer))}</div></div></div>`).join('');\n}\n\n/* ---------------- shared exam link ---------------- */\nasync function viewExamLink(id) {\n  chrome(`<a class=\"back\" href=\"#/\">→ التطبيق</a>\n  <section class=\"hero sm\"><div class=\"kicker\"><span></span>امتحان بكالوريا<span></span></div><h1 id=\"ext\">جاري تجهيز الامتحان…</h1>\n  <p id=\"exs\"></p></section>\n  <div class=\"exambar\"><span class=\"timer\" id=\"tm\">٠٠:٠٠</span><span class=\"exmeta\" id=\"exm\"></span></div>\n  <div id=\"ex\"><div class=\"loading\"><i></i><i></i><i></i></div></div>`, { change: false });\n  let ex;\n  try { const r = await fetch('/api/exam?id=' + encodeURIComponent(id)); ex = await r.json(); } catch { }\n  if (!ex || !Array.isArray(ex.questions) || !ex.questions.length) { $('#ex').innerHTML = '<p class=\"note\">الامتحان مش موجود أو انتهت صلاحيته.</p>'; $('#ext').textContent = 'امتحان'; return; }\n  $('#ext').textContent = ex.title || 'امتحان';\n  $('#exs').textContent = `${ex.unit || ''} · ${ar(ex.questions.length)} أسئلة`;\n  $('#exm').textContent = 'اختار الإجابة الصح';\n  const t0 = Date.now(), tm = $('#tm');\n  const tick = () => { const s2 = Math.floor((Date.now() - t0) / 1000); tm.textContent = `${ar(pad(Math.floor(s2 / 60)))}:${ar(pad(s2 % 60))}`; };\n  tick(); const iv = setInterval(tick, 1000);\n  $('#ex').innerHTML = ex.questions.map((q, i) => `<div class=\"exq\" data-i=\"${i}\">\n    <b>${ar(i + 1)}. ${esc(q.q)}</b>\n    ${q.choices ? `<div class=\"opts\">${q.choices.map((c, k) => `<button class=\"opt\" data-k=\"${k}\">${esc(c)}</button>`).join('')}</div>` : `<textarea class=\"exin\" rows=\"3\" placeholder=\"اكتب إجابتك…\"></textarea>`}\n  </div>`).join('') + `<button class=\"btn gold wide\" id=\"sub\">سلّم الامتحان</button>`;\n  $('#ex').addEventListener('click', e => { const o = e.target.closest('.opt'); if (!o || o.closest('.exq').dataset.done) return; o.closest('.exq').querySelectorAll('.opt').forEach(x => x.classList.toggle('sel', x === o)); });\n  { const d = $('#exdl'); if (d) d.onclick = () => deliverExamPdf(id); }\n  const exdl = $('#exdl'); if (exdl) exdl.onclick = () => deliverExamPdf(id);\n  $('#sub').onclick = async () => {\n    clearInterval(iv);\n    const boxes = [...app.querySelectorAll('.exq')];\n    const answers = boxes.map(b => { const sel = b.querySelector('.opt.sel'); return sel ? +sel.dataset.k : -1; });\n    let res;\n    try { res = await api('/api/exam/grade', { id, answers }); } catch (e) { toast('حاول تاني بعد شوية.'); return; }\n    boxes.forEach((box, i) => {\n      const r = res.review[i]; box.classList.add('locked');\n      if (r && r.type === 'mcq') box.querySelectorAll('.opt').forEach((x, k) => { if (k === r.correct) x.classList.add('right'); else if (x.classList.contains('sel')) x.classList.add('wrong'); });\n      if (r && r.type === 'short') { const ta = box.querySelector('.exin'); if (ta) ta.disabled = true; const d = document.createElement('div'); d.className = 'model'; d.innerHTML = 'الإجابة النموذجية: ' + esc(stripPages(r.answer || '')); box.append(d); }\n    });\n    const pct = res.pct || 0;\n    const label = pct >= 85 ? 'ممتاز' : pct >= 70 ? 'جيد جدًا' : pct >= 50 ? 'مقبول' : 'محتاج مراجعة';\n    const card = document.createElement('div'); card.className = 'result';\n    card.innerHTML = `<div class=\"ring\" style=\"--p:${pct}\"><span>${ar(pct)}٪</span></div><div><h2>${label}</h2><p>${ar(res.score)} صح من ${ar(res.total)} · الوقت ${tm.textContent}</p><a class=\"btn gold\" href=\"#/\">رجوع للتطبيق</a></div>`;\n    $('#ex').before(card); const d2 = card.querySelector('#exdl2'); if (d2) d2.onclick = () => deliverExamPdf(id); card.scrollIntoView({ block: 'center', behavior: 'smooth' });\n  };\n}\n\n/* ---------------- quick exam ---------------- */\nasync function viewExam(id) {\n  const f = findLesson(id); if (!f || !f.l.available) return (location.hash = '#/subject/' + S.subject);\n  const { l, u } = f;\n  chrome(`<a class=\"back\" href=\"#/lesson/${id}\">→ الدرس</a>\n  <section class=\"hero sm\"><div class=\"kicker\"><span></span>${u.title}<span></span></div><h1>امتحان <em>سريع</em></h1>\n  <p>${esc(l.title)} · ٦ أسئلة من الدرس</p></section>\n  <div class=\"exambar\"><span class=\"timer\" id=\"tm\">٠٠:٠٠</span><span class=\"exmeta\" id=\"exm\">جاري تجهيز الأسئلة…</span></div>\n  <div id=\"ex\"><div class=\"loading\"><i></i><i></i><i></i></div></div>`);\n  let qs;\n  try { qs = cached(id, 'q') || (await api('/api/questions', { lessonId: id })).questions; cache(id, 'q', qs); }\n  catch (e) { $('#ex').innerHTML = `<p class=\"note\">${plain(e)}</p>`; return; }\n  if (!Array.isArray(qs) || !qs.length) { $('#ex').innerHTML = `<p class=\"note\">حاول تاني بعد شوية.</p>`; return; }\n  const t0 = Date.now(), tm = $('#tm');\n  const tick = () => { const s = Math.floor((Date.now() - t0) / 1000); tm.textContent = `${ar(pad(Math.floor(s / 60)))}:${ar(pad(s % 60))}`; };\n  tick(); const iv = setInterval(tick, 1000);\n  $('#exm').textContent = 'اختار الإجابة الصح';\n  $('#ex').innerHTML = qs.map((q, i) => `<div class=\"exq\" data-i=\"${i}\" data-a=\"${q.type === 'mcq' ? +q.answer : -1}\">\n    <b>${ar(i + 1)}. ${esc(q.q)}</b>\n    ${q.choices ? `<div class=\"opts\">${q.choices.map((c, k) => `<button class=\"opt\" data-k=\"${k}\">${esc(c)}</button>`).join('')}</div>` : `<textarea class=\"exin\" rows=\"3\" placeholder=\"اكتب إجابتك…\"></textarea><div class=\"model\" hidden>${esc(stripPages(q.answer))}</div>`}\n  </div>`).join('') + `<button class=\"btn gold wide\" id=\"sub\">سلّم الامتحان</button><button class=\"btn ghost wide\" id=\"exdl\" style=\"margin-top:8px\">ملف الامتحان (PDF)</button>`;\n  $('#ex').addEventListener('click', e => { const o = e.target.closest('.opt'); if (!o || o.closest('.exq').dataset.done) return; const box = o.closest('.exq'); box.querySelectorAll('.opt').forEach(x => x.classList.toggle('sel', x === o)); });\n  { const d = $('#exdl'); if (d) d.onclick = () => deliverExamPdf(id); }\n  $('#sub').onclick = () => {\n    clearInterval(iv);\n    const boxes = [...app.querySelectorAll('.exq')];\n    let right = 0, mcq = 0;\n    boxes.forEach(box => {\n      const a = +box.dataset.a; if (a < 0) return; mcq++;\n      const sel = box.querySelector('.opt.sel');\n      box.querySelectorAll('.opt').forEach((x, i) => { if (i === a) x.classList.add('right'); else if (x === sel) x.classList.add('wrong'); });\n      if (sel && +sel.dataset.k === a) right++;\n    });\n    const pct = mcq ? Math.round(right / mcq * 100) : 0;\n    const label = pct >= 85 ? 'ممتاز' : pct >= 70 ? 'جيد جدًا' : pct >= 50 ? 'مقبول' : 'محتاج مراجعة';\n    const card = document.createElement('div'); card.className = 'result';\n    card.innerHTML = `<div class=\"ring\" style=\"--p:${pct}\"><span>${ar(pct)}٪</span></div>\n      <div><h2>${label}</h2><p>${ar(right)} صح من ${ar(mcq)} اختيار · الوقت ${tm.textContent}</p>\n      <button class=\"btn gold\" id=\"again\">امتحان تاني</button><button class=\"btn ghost\" id=\"exdl2\">نزّل الامتحان PDF</button></div>`;\n    $('#ex').before(card); card.scrollIntoView({ block: 'center', behavior: 'smooth' });\n    $('#again').onclick = () => location.hash = '#/'; setTimeout(() => location.hash = '#/exam/' + id, 60);\n    $('#exdl').onclick = () => deliverExamPdf(id);\n    app.querySelectorAll('.exq').forEach(b => b.classList.add('locked'));\n  };\n}\n\n/* ---------------- lesson PDF ---------------- */\nfunction docHTML(id, kind = 'lesson') {\n  const f = findLesson(id); const { b, u, l } = f;\n  const ex = cached(id, 'ex') || '', qs = cached(id, 'q') || [];\n  const L = 'أبجد'.split('');\n  const cover = `<div class=\"cv\">\n    <div class=\"cv-top\"><span class=\"cv-m\">ب</span><span class=\"cv-name\">بكالوريا</span><span class=\"cv-tag\">${kind === 'exam' ? 'امتحان' : 'ملخص'}</span></div>\n    <h1>${esc(l.title)}</h1>\n    <div class=\"cv-meta\">اللغة العربية · ${u.title}${u.name ? ' · ' + u.name : ''}</div>\n    <div class=\"cv-meta2\">تانية بكالوريا · بكالوريا</div>\n    <div class=\"cv-rule\"></div>\n  </div>`;\n  const qsHtml = qs.map((q, i) => `<div class=\"qq\"><b>${ar(i + 1)}. ${esc(q.q)}</b>${q.choices ? '<div class=\"ch\">' + q.choices.map((c, k) => `<div>${L[k]}) ${esc(c)}</div>`).join('') + '</div>' : '<div class=\"dots\">………………………………………………………</div>'}</div>`).join('');\n  const model = qs.map((q, i) => `<div class=\"qq\"><b>${ar(i + 1)}.</b> ${q.choices ? L[+q.answer] + ') ' + esc(q.choices[+q.answer] ?? '') : esc(stripPages(q.answer))}</div>`).join('');\n  const body = kind === 'exam'\n    ? `<h2>أسئلة الامتحان</h2><div class=\"sec\">${qsHtml}</div><h2>نموذج الإجابة</h2><div class=\"sec\">${model}</div>`\n    : `<h2>ملخص الدرس</h2><div class=\"sec msg\">${md(ex)}</div><h2>أسئلة على الدرس</h2><div class=\"sec\">${qsHtml}</div><h2>نموذج الإجابة</h2><div class=\"sec\">${model}</div>`;\n  return `${cover}${body}<div class=\"dfoot\"><span>بكالوريا</span><span>${kind === 'exam' ? 'امتحان' : 'ملخص'} من إعداد التطبيق</span></div>`;\n}\nasync function ensureLessonText(id) {\n  let ex = cached(id, 'ex'), qs = cached(id, 'q');\n  if (!ex) { try { ex = (await api('/api/explain', { lessonId: id })).text; } catch (e) { ex = (await api('/api/chat', { lessonId: id, message: 'اشرح الدرس ده' })).text; } cache(id, 'ex', ex); }\n  if (!qs) { qs = (await api('/api/questions', { lessonId: id })).questions; cache(id, 'q', qs); }\n}\n// The file is the app's own summary of the lesson: cover, summary, questions, model answers.\nasync function renderDoc(html) {\n  await ensurePdfTools();\n  if (!window.html2canvas || !window.jspdf) throw new Error('حاول تاني بعد شوية.');\n  const { jsPDF } = window.jspdf;\n  const pdf = new jsPDF({ unit: 'pt', format: 'a4', compress: true });\n  const pw = pdf.internal.pageSize.getWidth(), ph = pdf.internal.pageSize.getHeight();\n  const wrap = document.createElement('div');\n  wrap.style.cssText = 'position:absolute;top:0;left:0;width:794px;direction:ltr;z-index:-1;background:#fff';\n  const host = document.createElement('div'); host.className = 'doc pdfdoc'; host.setAttribute('dir', 'rtl');\n  host.innerHTML = `<div class=\"pdfin\">${html}</div>`;\n  host.style.cssText = 'width:794px;max-width:none;margin:0;padding:0';\n  wrap.append(host); document.body.append(wrap);\n  const sy = window.scrollY, sx = window.scrollX; window.scrollTo(0, 0);\n  try {\n    await Promise.all([...host.querySelectorAll('img')].map(im => im.complete && im.naturalWidth ? 0 : new Promise(r => { im.onload = im.onerror = r; })));\n    if (document.fonts && document.fonts.ready) await document.fonts.ready;\n    const canvas = await window.html2canvas(host, { scale: 2, backgroundColor: '#ffffff', useCORS: true, logging: false, windowWidth: 794, windowHeight: host.scrollHeight, scrollX: 0, scrollY: 0 });\n    const sliceH = Math.floor(canvas.width * ph / pw);\n    let y = 0, first = true;\n    while (y < canvas.height) {\n      const h = Math.min(sliceH, canvas.height - y);\n      const c = document.createElement('canvas'); c.width = canvas.width; c.height = h;\n      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, h); g.drawImage(canvas, 0, -y);\n      if (!first) pdf.addPage();\n      pdf.addImage(c.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, pw, h * pw / canvas.width, undefined, 'FAST');\n      first = false; y += h;\n    }\n  } finally { wrap.remove(); window.scrollTo(sx, sy); }\n  return pdf.output('blob');\n}\nasync function buildPdf(id, kind = 'lesson') {\n  const f = findLesson(id); if (!f) throw new Error('حاول تاني بعد شوية.');\n  return buildLessonPdfText(id, kind);\n}\nconst arDate = () => { const d = new Date(); return `${ar(d.getDate())}/${ar(d.getMonth() + 1)}/${ar(d.getFullYear())}`; };\nfunction chatDocHTML(q, a) {\n  const title = String(q).replace(/\\s+/g, ' ').trim().slice(0, 80);\n  const cover = `<div class=\"cv\">\n    <div class=\"cv-top\"><span class=\"cv-m\">ب</span><span class=\"cv-name\">بكالوريا</span><span class=\"cv-tag\">ملخص</span></div>\n    <h1>${esc(title)}</h1>\n    <div class=\"cv-meta\">مساعد بكالوريا · تانية بكالوريا</div>\n    <div class=\"cv-meta2\">${arDate()}</div>\n    <div class=\"cv-rule\"></div>\n  </div>`;\n  return `${cover}<h2>السؤال</h2><div class=\"sec\">${md(q)}</div><h2>الإجابة</h2><div class=\"sec msg\">${md(a)}</div>\n  <div class=\"dfoot\"><span>بكالوريا</span><span>ملخص من إعداد التطبيق</span></div>`;\n}\nasync function buildChatPdf(q, a) { return renderDoc(chatDocHTML(q, a)); }\nconst fileStore = new Map(); let fileSeq = 0;\nfunction keepFile(blob, name) { const id = String(++fileSeq); fileStore.set(id, { blob, name }); return id; }\nfunction pdfCardHtml(title, id, size) {\n  const kb = size ? `${ar(Math.max(1, Math.round(size / 1024)))} كيلوبايت` : '';\n  return `<div class=\"pdfcard\"><div class=\"pc-t\">${esc(title)}</div><div class=\"pc-s\">PDF${kb ? ' · ' + kb : ''}</div>\n  <div class=\"pdfbtns\"><button class=\"btn gold\" data-dl=\"${id}\">نزّل الملف</button><button class=\"btn ghost\" data-share=\"${id}\">مشاركة</button></div>\n  <div class=\"pc-h\">لو التحميل مفتحش، اضغط «مشاركة» واختار «حفظ في الملفات».</div></div>`;\n}\nfunction blobToB64(blob) {\n  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1] || ''); r.onerror = rej; r.readAsDataURL(blob); });\n}\n// التنزيل بيتبعت كـ form POST والسيرفر بيرجّع الملف نفسه — أضمن طريقة على أندرويد\nasync function downloadViaForm(blob, name) {\n  const data = await blobToB64(blob);\n  const f = document.createElement('form');\n  f.method = 'POST'; f.action = '/api/pdf'; f.target = '_blank'; f.acceptCharset = 'UTF-8'; f.style.display = 'none';\n  const add = (k, v) => { const i = document.createElement('input'); i.type = 'hidden'; i.name = k; i.value = v; f.append(i); };\n  add('name', name); add('data', data);\n  document.body.append(f);\n  f.submit();\n  setTimeout(() => f.remove(), 4000);\n}\nasync function sharePdf(blob, name) {\n  try {\n    const file = new File([blob], name, { type: 'application/pdf' });\n    if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: name }); return; }\n  } catch (e) { if (e && e.name === 'AbortError') return; }\n  await savePdf(blob, name);\n}\nfunction showFileCard(title, blob, name) {\n  const chat = document.getElementById('chat');\n  if (!chat) return;\n  const d = document.createElement('div'); d.className = 'msg a';\n  d.innerHTML = `<span class=\"ava\">ب</span><div class=\"body\">${pdfCardHtml(title, keepFile(blob, name), blob.size)}</div>`;\n  chat.append(d); chat.scrollTop = chat.scrollHeight;\n}\nasync function savePdf(blob, name) {\n  // 1) تطبيق أندرويد: الملف بيتسلم للجهاز مباشرة\n  try {\n    if (window.Bakaloria && window.Bakaloria.savePdf) {\n      const b64 = await blobToB64(blob);\n      if (window.Bakaloria.savePdf(b64, name)) { toast('الملف اتحفظ في التنزيلات'); return; }\n    }\n  } catch (e) { }\n  // 2) تنزيل مباشر من السيرفر\n  try { await downloadViaForm(blob, name); } catch (e) { }\n  showFileCard(name, blob, name);\n  toast('الملف بينزل…');\n}\nasync function deliverPdf(id) {\n  const f = findLesson(id); if (!f) return;\n  toast('بجهز ملف الدرس…');\n  try { const blob = await buildPdf(id); await savePdf(blob, f.l.title + '.pdf'); }\n  catch (e) { toast('حاول تاني بعد شوية.'); }\n}\nasync function deliverExamPdf(id) {\n  const f = findLesson(id); if (!f) return;\n  toast('بجهز ملف الامتحان…');\n  try { const blob = await buildPdf(id, 'exam'); await savePdf(blob, 'امتحان ' + f.l.title + '.pdf'); }\n  catch (e) { toast('حاول تاني بعد شوية.'); }\n}\nasync function makeChatPdf(target, q, a) {\n  let box = target || document.getElementById('chat');\n  if (!box) return;\n  if (!box.classList || !box.classList.contains('body')) {\n    box.innerHTML = '<span class=\"ava\">ب</span><div class=\"body\"></div>';\n    box = box.querySelector('.body') || box;\n  }\n  box.querySelectorAll('.pdfslot,.pdfnote').forEach(x => x.remove());\n  const slot = document.createElement('div');\n  slot.className = 'pdfslot';\n  slot.innerHTML = '<span class=\"typing\"><i></i><i></i><i></i></span>';\n  box.append(slot);\n  const chat = document.getElementById('chat'); if (chat) chat.scrollTop = chat.scrollHeight;\n  try {\n    const blob = await buildChatPdfText(q, a);\n    const name = 'ملخص بكالوريا.pdf';\n    slot.innerHTML = pdfCardHtml('ملخص من الشات', keepFile(blob, name), blob.size);\n  } catch (e) {\n    const nid = String(++cpSeq); cpStore.set(nid, { q, a });\n    slot.className = 'pdfnote';\n    slot.innerHTML = `<span>مقدرتش أجهّز ملف PDF دلوقتي — الإجابة فوق زي ما هي. </span><button class=\"btn ghost\" data-cpdf=\"${nid}\">جرّب تاني</button>`;\n  }\n  if (chat) chat.scrollTop = chat.scrollHeight;\n}\n\n/* ---------- PDF: نص عربي مرسوم بالخط، بتشكيل المتصفح نفسه ---------- */\nconst PDF_W = 595.28, PDF_H = 841.89, PDF_M = 54, PDF_CW = PDF_W - PDF_M * 2, PDF_S = 3;\nlet _pdfCtx = null, _pdfFonts = null;\nfunction pdfMeasure() { if (!_pdfCtx) { const c = document.createElement('canvas'); _pdfCtx = c.getContext('2d'); } return _pdfCtx; }\nfunction pdfSetFont(g, size, bold) { g.font = `${bold ? '700' : '400'} ${size * PDF_S}px Amiri, serif`; }\nasync function pdfFontsReady() {\n  if (_pdfFonts) return _pdfFonts;\n  _pdfFonts = (async () => {\n    try {\n      if (document.fonts) {\n        await Promise.all([document.fonts.load('400 20px Amiri'), document.fonts.load('700 20px Amiri')]);\n        await document.fonts.ready;\n      }\n    } catch (e) { }\n  })();\n  return _pdfFonts;\n}\nfunction pdfWrapLines(text, size, bold, maxW) {\n  const g = pdfMeasure(); pdfSetFont(g, size, bold);\n  const words = String(text).replace(/\\s+/g, ' ').trim().split(' ');\n  const out = []; let cur = '';\n  for (const w of words) {\n    const t = cur ? cur + ' ' + w : w;\n    if (g.measureText(t).width / PDF_S > maxW && cur) { out.push(cur); cur = w; } else cur = t;\n  }\n  if (cur) out.push(cur);\n  return out;\n}\nfunction pdfLineImg(text, size, bold, color, maxW, align) {\n  const w = Math.max(20, Math.ceil(maxW)), h = Math.ceil(size * 1.66);\n  const c = document.createElement('canvas');\n  c.width = Math.ceil(w * PDF_S); c.height = Math.ceil(h * PDF_S);\n  const g = c.getContext('2d');\n  g.fillStyle = '#ffffff'; g.fillRect(0, 0, c.width, c.height);\n  pdfSetFont(g, size, bold); g.fillStyle = color; g.textBaseline = 'middle';\n  g.direction = 'rtl'; g.textAlign = align === 'left' ? 'left' : 'right';\n  g.fillText(text, align === 'left' ? 0 : c.width, c.height * 0.55);\n  return { img: c.toDataURL('image/png'), w, h };\n}\nfunction pdfNew(st) { st.y = PDF_M + 10; return st; }\nfunction pdfBreak(pdf, st, need) { if (st.y > PDF_H - PDF_M - (need || 28)) { pdf.addPage(); st.y = PDF_M + 10; } }\nfunction pdfText(pdf, st, txt, o) {\n  o = o || {};\n  const size = o.size || 12.4, bold = !!o.bold, color = o.color || '#232428';\n  const width = o.width || PDF_CW, align = o.align || 'right', gap = o.gap || 1.92;\n  for (const ln of pdfWrapLines(txt, size, bold, width)) {\n    pdfBreak(pdf, st, size * 2);\n    const im = pdfLineImg(ln, size, bold, color, width, align);\n    const x = align === 'left' ? PDF_M : PDF_W - PDF_M - im.w;\n    pdf.addImage(im.img, 'PNG', x, st.y - size * 1.1, im.w, im.h);\n    st.y += size * gap;\n  }\n}\nfunction pdfRule(pdf, st, color) { pdf.setDrawColor((color || [228, 225, 218])[0], (color || [228, 225, 218])[1], (color || [228, 225, 218])[2]); pdf.setLineWidth(0.9); pdf.line(PDF_M, st.y, PDF_W - PDF_M, st.y); st.y += 16; }\nfunction pdfHead(pdf, st, txt) {\n  pdfBreak(pdf, st, 60);\n  pdf.setFillColor(217, 183, 117); pdf.rect(PDF_W - PDF_M + 5, st.y - 11, 2.6, 14, 'F');\n  pdfText(pdf, st, txt, { size: 15.5, bold: true, color: '#0E0F11', gap: 1.75 });\n  st.y += 4;\n}\nfunction pdfBrand(pdf, st, right, left) {\n  pdf.setFillColor(217, 183, 117); pdf.roundedRect(PDF_W - PDF_M - 24, st.y - 15, 24, 24, 7, 7, 'F');\n  const mark = pdfLineImg('ب', 13, true, '#1B1305', 18, 'right');\n  pdf.addImage(mark.img, 'PNG', PDF_W - PDF_M - 21, st.y - 12, 18, 18);\n  const r = pdfLineImg(right, 13, true, '#141518', 120, 'right');\n  pdf.addImage(r.img, 'PNG', PDF_W - PDF_M - 30 - r.w, st.y - 13 * 1.1, r.w, r.h);\n  const l = pdfLineImg(left, 9, false, '#82838A', 240, 'left');\n  pdf.addImage(l.img, 'PNG', PDF_M, st.y - 9 * 1.1, l.w, l.h);\n  st.y += 20;\n}\nfunction pdfFooter(pdf, right, left) {\n  const y = PDF_H - PDF_M;\n  pdf.setDrawColor(228, 225, 218); pdf.setLineWidth(0.8); pdf.line(PDF_M, y - 14, PDF_W - PDF_M, y - 14);\n  const r = pdfLineImg(right, 8.5, false, '#8C8D92', 200, 'right');\n  pdf.addImage(r.img, 'PNG', PDF_W - PDF_M - r.w, y - 9, r.w, r.h);\n  const l = pdfLineImg(left, 8.5, false, '#8C8D92', 200, 'left');\n  pdf.addImage(l.img, 'PNG', PDF_M, y - 9, l.w, l.h);\n}\nfunction pdfBlocks(pdf, st, text) {\n  for (const ln of String(text).split('\\n')) {\n    const t = ln.trim(); if (!t) { st.y += 5; continue; }\n    if (/^#{1,4}\\s/.test(t)) { st.y += 8; pdfText(pdf, st, t.replace(/^#+\\s*/, ''), { size: 13.5, bold: true, color: '#8A6516', gap: 1.8 }); st.y += 2; continue; }\n    if (/^\\s*[-*•]\\s+/.test(ln)) {\n      const clean = t.replace(/^\\s*[-*•]\\s+/, '').replace(/\\*\\*(.+?)\\*\\*/g, '$1');\n      const lines = pdfWrapLines(clean, 12.4, false, PDF_CW - 22);\n      let first = true;\n      for (const l of lines) {\n        pdfBreak(pdf, st, 26);\n        if (first) { pdf.setFillColor(201, 162, 78); pdf.circle(PDF_W - PDF_M - 5, st.y - 4, 2.1, 'F'); first = false; }\n        const im = pdfLineImg(l, 12.4, false, '#232428', PDF_CW - 22, 'right');\n        pdf.addImage(im.img, 'PNG', PDF_W - PDF_M - 22 - im.w, st.y - 12.4 * 1.1, im.w, im.h);\n        st.y += 12.4 * 1.92;\n      }\n      continue;\n    }\n    pdfText(pdf, st, t.replace(/\\*\\*(.+?)\\*\\*/g, '$1'), { size: 12.4 });\n  }\n}\nasync function buildChatPdfText(q, a) {\n  await ensurePdfTools(); await pdfFontsReady();\n  const { jsPDF } = window.jspdf;\n  const pdf = new jsPDF({ unit: 'pt', format: 'a4', compress: true });\n  const st = pdfNew({});\n  pdfBrand(pdf, st, 'بكالوريا', 'ملخص من إعداد التطبيق · ' + arDate());\n  pdfRule(pdf, st, [217, 183, 117]);\n  st.y += 6;\n  pdfText(pdf, st, String(q).replace(/\\s+/g, ' ').trim().slice(0, 90), { size: 21, bold: true, color: '#0E0F11', gap: 1.7 });\n  st.y += 2;\n  pdfText(pdf, st, 'مساعد بكالوريا · تانية بكالوريا · البكالوريا المصرية', { size: 9.5, color: '#8C8D92', gap: 1.9 });\n  st.y += 14;\n  pdfHead(pdf, st, 'السؤال');\n  pdfText(pdf, st, q, { size: 12.4 }); st.y += 12;\n  pdfHead(pdf, st, 'الإجابة');\n  pdfBlocks(pdf, st, stripPages(String(a)));\n  pdfFooter(pdf, 'بكالوريا', 'ملخص من إعداد التطبيق');\n  return pdf.output('blob');\n}\nasync function buildLessonPdfText(id, kind) {\n  const f = findLesson(id); if (!f) throw new Error('حاول تاني بعد شوية.');\n  await ensureLessonText(id);\n  const { u, l } = f; const ex = cached(id, 'ex') || '', qs = cached(id, 'q') || [];\n  const L = 'أبجد'.split('');\n  await ensurePdfTools(); await pdfFontsReady();\n  const { jsPDF } = window.jspdf;\n  const pdf = new jsPDF({ unit: 'pt', format: 'a4', compress: true });\n  const st = pdfNew({});\n  pdfBrand(pdf, st, 'بكالوريا', (kind === 'exam' ? 'امتحان' : 'ملخص') + ' · ' + arDate());\n  pdfRule(pdf, st, [217, 183, 117]);\n  st.y += 6;\n  pdfText(pdf, st, l.title, { size: 21, bold: true, color: '#0E0F11', gap: 1.7 });\n  st.y += 2;\n  pdfText(pdf, st, `${f.s.title} · ${u.title}${u.name ? ' · ' + u.name : ''}`, { size: 9.5, color: '#8C8D92' });\n  st.y += 14;\n  if (kind === 'exam') { pdfHead(pdf, st, 'أسئلة الامتحان'); }\n  else { pdfHead(pdf, st, 'ملخص الدرس'); pdfBlocks(pdf, st, ex); st.y += 10; pdfHead(pdf, st, 'أسئلة على الدرس'); }\n  qs.forEach((q, i) => {\n    pdfText(pdf, st, `${ar(i + 1)}. ${q.q}`, { size: 12.4, bold: true, color: '#0E0F11' });\n    if (q.choices) q.choices.forEach((c, k) => pdfText(pdf, st, `${L[k]}) ${c}`, { size: 11.6, color: '#3A3B3F', gap: 1.8 }));\n    else pdfText(pdf, st, '…………………………………………', { size: 11.6, color: '#C9C5BB' });\n    st.y += 6;\n  });\n  st.y += 8; pdfHead(pdf, st, 'نموذج الإجابة');\n  qs.forEach((q, i) => {\n    const ans = q.choices ? `${L[+q.answer]}) ${q.choices[+q.answer] || ''}` : stripPages(q.answer || '');\n    pdfText(pdf, st, `${ar(i + 1)}. ${ans}`, { size: 12, color: '#232428' });\n  });\n  pdfFooter(pdf, 'بكالوريا', (kind === 'exam' ? 'امتحان' : 'ملخص') + ' من إعداد التطبيق');\n  return pdf.output('blob');\n}\n\n/* ---------------- print ---------------- */\nasync function viewPrint(id) {\n  const f = findLesson(id); if (!f) return (location.hash = '#/');\n  const { b, u, l } = f;\n  app.innerHTML = `<div class=\"printbar\"><button class=\"btn gold\" id=\"pb\" disabled>جاري تجهيز الدرس…</button><a class=\"btn ghost\" href=\"#/lesson/${id}\">رجوع للدرس</a></div><div class=\"doc\" id=\"doc\"><p>جاري تجهيز ملف الدرس…</p></div>`;\n  let ex = cached(id, 'ex'), qs = cached(id, 'q');\n  try {\n    if (!ex) { try { ex = (await api('/api/explain', { lessonId: id })).text; } catch (e) { ex = (await api('/api/chat', { lessonId: id, message: 'اشرح الدرس ده' })).text; } cache(id, 'ex', ex); }\n    if (!qs) { qs = (await api('/api/questions', { lessonId: id })).questions; cache(id, 'q', qs); }\n  } catch (e) { $('#doc').innerHTML = `<p>${plain(e)}</p>`; return; }\n  $('#doc').innerHTML = docHTML(id, 'lesson');\n  const pb = $('#pb'); pb.disabled = false; pb.textContent = 'طباعة / حفظ كـ PDF'; pb.onclick = () => print();\n  document.body.dataset.ready = '1';\n}\n\n/* ---------------- المحفوظات ---------------- */\nfunction viewSaved() {\n  const all = savedAll();\n  chrome(`<section class=\"hero sm\"><div class=\"kicker\"><span></span>مراجعتك<span></span></div><h1>المحفوظات</h1>\n  <p>${all.length ? ar(all.length) + ' سؤال محفوظ · سلسلتك ' + ar(streakN()) + ' يوم' : 'لسه مفيش حاجة محفوظة. اسأل في أي درس واضغط «حفظ السؤال».'}</p></section>\n  <div class=\"saved\">${all.map((x, i) => `<div class=\"svrow\" data-i=\"${i}\">\n    <div class=\"svh\"><a href=\"#/lesson/${x.lesson}\">${esc(x.title || 'درس')}</a><button class=\"svdel\" data-del=\"${i}\">حذف</button></div>\n    <b>${esc(x.q)}</b>\n    <div class=\"sva\">${md(String(x.a).slice(0, 700))}</div>\n  </div>`).join('')}</div>`);\n  app.querySelectorAll('[data-del]').forEach(b => b.onclick = () => { const all2 = savedAll(); all2.splice(+b.dataset.del, 1); LS.set('saved', all2); viewSaved(); });\n}\ndocument.addEventListener('click', e => {\n  const b = e.target.closest('[data-sv]'); if (!b || b.disabled) return;\n  try { const [lid, t, q, a] = JSON.parse(decodeURIComponent(b.dataset.sv)); saveItem(lid, t, q, a); b.textContent = 'اتحفظ ✓'; b.disabled = true; } catch { }\n});\n\n/* ---------------- نظام البكالوريا ---------------- */\nlet SYS = null;\nasync function viewSystem() {\n  if (!SYS) { try { SYS = await (await fetch('/data/system.json')).json(); } catch { SYS = { sections: [] }; } }\n  const secs = (SYS.sections || []).map(s => `<div class=\"sec sy\"><h2>${esc(s.title)}</h2><ul class=\"syl\">${s.items.map(i => `<li>${esc(i.t)}</li>`).join('')}</ul></div>`).join('');\n  const srcs = [...new Set((SYS.sections || []).flatMap(s => s.items.map(i => i.s && i.s.url)).filter(Boolean))];\n  chrome(`<section class=\"hero sm\"><div class=\"kicker\"><span></span>دليل الطالب<span></span></div><h1>نظام البكالوريا</h1>\n  <p>قواعد شهادة البكالوريا المصرية للسنة الدراسية ٢٠٢٦/٢٠٢٧، من مصادر رسمية. القواعد بتتغير من سنة لسنة، فاسأل مدرستك لو انت في سنة تانية.</p></section>\n  <div class=\"sec sy\"><h2>اسأل عن النظام</h2>\n    <form class=\"sysf\" id=\"sf\"><textarea id=\"sin\" rows=\"2\" placeholder=\"مثال: كام فرصة امتحان في الصف التاني؟ ولا إيه مواد مسار الهندسة؟\"></textarea><button class=\"btn gold\" id=\"sgo\" type=\"submit\">اسأل</button></form>\n    <div id=\"sans\"></div>\n  </div>\n  ${secs}\n  <div class=\"sec sy\"><h2>المصادر</h2><ul class=\"syl syr\">${srcs.map(u => `<li><a href=\"${esc(u)}\" target=\"_blank\" rel=\"noopener\">${esc(u.replace(/^https?:\\/\\//, '').slice(0, 72))}</a></li>`).join('')}</ul>\n  <p class=\"syn\">آخر تحديث: ${esc(SYS.updated || '')}</p></div>`);\n  const form = document.getElementById('sf'), box = document.getElementById('sans'), btn = document.getElementById('sgo');\n  const hist = [];\n  form.onsubmit = async e => {\n    e.preventDefault();\n    const q = document.getElementById('sin').value.trim(); if (q.length < 2) return;\n    document.getElementById('sin').value = ''; btn.disabled = true;\n    const t = document.createElement('div'); t.className = 'msg'; t.innerHTML = '<span class=\"dots\"><i></i><i></i><i></i></span>'; box.appendChild(t);\n    try { const j = await api('/api/system', { message: q, history: hist.slice(0, -1) }); hist.push({ role: 'user', text: q }, { role: 'assistant', text: j.text }); t.innerHTML = md(j.text); }\n    catch (err) { t.innerHTML = plain(err); }\n    btn.disabled = false;\n  };\n}\n\n/* ---------------- router ---------------- */\nlet firstLoad = true;\nasync function route() {\n  const opening = firstLoad; firstLoad = false;\n  const path = location.pathname.replace(/\\/+$/, '');\n  if (path.startsWith('/e/')) {\n    if (!S.cur) S.cur = await (await fetch('/data/curriculum.json')).json();\n    return viewExamLink(path.slice(3).replace(/[^a-z0-9]/g, ''));\n  }\n  if (!S.cur) S.cur = await (await fetch('/data/curriculum.json')).json();\n  const h = location.hash.replace(/^#/, '') || '/'; const p = h.split('/').filter(Boolean);\n  window.scrollTo(0, 0);\n  if (!p.length) return viewChat(opening ? 'new' : undefined);\n  if (p[0] === 'chat') return viewChat(p[1] || 'new');\n  if (p[0] === 'saved') return viewSaved();\n  if (p[0] === 'system') return viewSystem();\n  if (p[0] === 'tracks') return viewTrack();\n  if (p[0] === 'elective') return viewElective();\n  if (p[0] === 'subjects') return viewSubjects();\n  if (p[0] === 'subject') return viewSubject(p[1] || S.subject, p[2]);\n  if (p[0] === 'lesson') return viewLesson(p[1]);\n  if (p[0] === 'exam') return viewExam(p[1]);\n  if (p[0] === 'print') return viewPrint(p[1]);\n  location.hash = '#/';\n}\naddEventListener('hashchange', route); route();\n\n(function(){try{const st=document.createElement('style');st.textContent='.pdfslot{margin-top:10px}.pdfnote{margin-top:10px;font-size:14px;color:#c9c3b4;display:flex;gap:8px;align-items:center;flex-wrap:wrap}';document.head.append(st);}catch(e){}})();\n";
var APPJS_CACHE = null;
async function patchedApp(env, req) {
  if (APPJS_CACHE) return APPJS_CACHE;
  try {
    const r = await env.ASSETS.fetch(new URL('/app.js', req.url));
    const src = await r.text();
    if (src && src.includes('function api(path, body)')) { APPJS_CACHE = APPJS_PATCHED; return APPJS_PATCHED; }
    return src;
  } catch { return APPJS_PATCHED; }
}
var EGSYS = "# نظام البكالوريا المصرية (الصفان الثاني والثالث الثانوي) — قواعد القرار الوزاري 150 لسنة 2026\n- البكالوريا المصرية هي نظام الدراسة والتقييم للمرحلة الثانوية، وبيطبَّق على تانية بكالوريا والصف الثالث الثانوي بمسارات (مش شعب علمي/أدبي). القواعد اللي تحت سارية من العام الدراسي 2026/2027.\n- الطالب بيدخل امتحانات الصف الثاني والثالث الثانوي (بكالوريا) مرتين في نفس العام: الفرصة الأولى إجبارية في مايو ومجانية بدون رسوم، والفرصة الثانية اختيارية في يوليو في نفس العام الدراسي برسم أداء امتحان 200 جنيه للمادة الواحدة. ويحق للطالب التقدم للامتحانات لمدة أربعة أعوام دراسية.\n- درجة كل مادة 100 درجة، والطالب له أكثر من محاولة، وبتُحسب له في كل مادة الدرجة الأعلى في كل المحاولات، والمجموع النهائي 600 درجة (6 مواد × 100).\n- شرط دخول امتحان الفرصة الأولى (من 2026/2027): إنجاز 60% من الأداءات والتقييمات الأسبوعية والشهرية لكل مادة. وتوزيع الـ60% كده: مشروع 15%، تقييم أسبوعي 20%، الأداء المنزلي والحصة 15%، السلوك والمواظبة 10%، تقييم شهري أول 20%، تقييم شهري ثاني 20%.\n- مسارات تانية بكالوريا أربعة: مسار الطب وعلوم الحياة، مسار الهندسة وعلوم الحاسب، مسار الأعمال، مسار الآداب والفنون.\n- مواد تانية بكالوريا الإجبارية لكل المسارات (بتتضاف للمجموع، 100 درجة لكل مادة): اللغة العربية، اللغة الأجنبية الأولى، التاريخ المصري.\n- مادة تخصصية واحدة لكل مسار في الصف الثاني (100 درجة وبتتضاف للمجموع): الطب وعلوم الحياة يختار الرياضيات أو الفيزياء، الهندسة وعلوم الحاسب يختار الكيمياء أو البرمجة والذكاء الاصطناعي، الأعمال يختار المحاسبة أو إدارة الأعمال، الآداب والفنون يختار علم النفس أو اللغة الأجنبية الثانية.\n- الثقافة المالية مادة أساسية لكل المسارات في الصف الثاني (100 درجة) لكن درجاتها لا تُضاف للمجموع، واللي بيجتازها بياخد شهادة باجتياز البرنامج.\n- نشاط التربية الرياضية إجباري لكل المسارات، بيتامتحن فيه الطالب عمليًا فقط، ودرجاته لا تُضاف للمجموع.\n- جدول تانية بكالوريا: 27 حصة أسبوعيًا، وإجمالي الدرجات المخصصة 400 درجة.\n- الصف الثالث الثانوي: التربية الدينية مادة إجبارية لكل المسارات بشرط نجاح 70% من الدرجة الكلية، ودرجاتها لا تُضاف للمجموع. وكل مسار بيدرس مادتين تخصصيتين بتتضاف للمجموع: الطب وعلوم الحياة (الأحياء مستوى متقدم + الكيمياء مستوى متقدم)، الهندسة وعلوم الحاسب (الرياضيات مستوى متقدم + الفيزياء مستوى متقدم)، الأعمال (الاقتصاد مستوى متقدم + الرياضيات)، الآداب والفنون (الجغرافيا مستوى متقدم + الإحصاء). وإجمالي الصف الثالث 23 حصة و300 درجة.\n- طالب الصف الثالث الثانوي يقدر يغيّر المسار لأي مسار تاني بشرط دراسة مواد التخصص في المسار الجديد (مادة تخصص الصف الثاني بجانب مادتي تخصص الصف الثالث).\n- الغياب بعذر قهري: الطالب بيتقدم للإدارة التعليمية بما يثبت العذر، ولو اتقبل العذر بيحق له أداء امتحان الفرصة الثانية مجانًا، ولو العذر المرضي استمر لحد الفرصة الثانية فالعام ده مايتحسبش من مرات التقدم للامتحان.\n- البكالوريا المصرية مختلفة عن الثانوية العامة القديمة في: المسارات بدل الشعبة العلمية والأدبية، وفرصتين امتحان في نفس العام بدل فرصة واحدة، واحتساب أعلى درجة لكل مادة على كل المحاولات، ومجموع 600 درجة من 6 مواد، وشرط الـ60% من الأداءات والتقييمات قبل دخول امتحان الفرصة الأولى.";
var EG_RULE = "\n\nسؤال الطالب عن نظام البكالوريا المصري أو الدراسة أو المواد أو الدرجات أو المسارات أو الامتحانات. جاوب من المعلومات الرسمية دي عن البكالوريا المصرية (الصف الثاني والثالث الثانوي)، ومتجيبش تعريف عام عن شهادة البكالوريا في دول تانية، ومتخلطش بينها وبين الثانوية العامة القديمة غير لما الطالب يسأل عن الفرق. ولو الطالب سأل عن حاجة مش موجودة هنا، قول إنها مش محددة في اللي عندك ومتخمّنش.\n\n";
var EG_DETECT = new RegExp("(بكالوريا|نظام الدراس[هة]|نظام جديد|الثانوي[هة] العام[هة]|المسار|مسارات|المجموع|فرصتين|الفرص[هة] الثاني[هة]|الفرص[هة] الاول[ىي]|توزيع الدرجات|الاداءات|التقييمات الاسبوعي[هة]|ثقاف[هة] مالي[هة]|عدد الحصص|شهاد[هة] اتمام|درجات المواد|مواد البكالوريا|مسارات البكالوريا|المواد الدراسي[هة]|مواد الدراس[هة]|المواد الاختياري[هة]|المواد الاجباري[هة])", 'i');
var KB_RULE_SEARCH = "\n\nلو المعلومة مش عندك في المرجع اللي معاك ولا في نص الدرس، ومفيش معلومات مساعدة وصلتك، قول بصراحة إنك مش لاقي المعلومة دي عندك ومتقترحش إجابة من تأليفك. ولو وصلتك معلومات مساعدة من مصادر مفتوحة استخدمها في الإجابة من غير ما تذكر إن فيه مصدر أو موقع.";
function isEgSystemQ(q) { return EG_DETECT.test(normAr(q) + ' ' + String(q || '')); }
async function ddgContext(env, q) {
  try {
    const key = ckey('ddg1', String(q).slice(0, 120).toLowerCase());
    if (env.EXAMS) { const h = await env.EXAMS.get(key); if (h !== null) return h; }
    const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 3000);
    const u = 'https://api.duckduckgo.com/?q=' + encodeURIComponent(String(q).slice(0, 200)) + '&format=json&no_html=1&skip_disambig=1';
    const r = await fetch(u, { signal: ctl.signal, headers: { 'User-Agent': 'BakaloriaStudyApp/1.0' } });
    clearTimeout(tm);
    if (!r.ok) return '';
    const j = await r.json();
    const bits = [];
    if (j.AbstractText && j.AbstractText.length > 60) bits.push((j.Heading ? '# ' + j.Heading + '\n' : '') + j.AbstractText);
    for (const t of (j.RelatedTopics || []).slice(0, 4)) { if (t.Text && t.Text.length > 60) bits.push(t.Text); }
    const out = bits.join('\n\n').slice(0, 3000);
    if (env.EXAMS) { try { await env.EXAMS.put(key, out, { expirationTtl: 604800 }); } catch {} }
    return out;
  } catch { return ''; }
}
// worker/index.mjs
var index_default = {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname === '/vendor/app' || url.pathname === '/vendor/app/' || url.pathname === '/') {
      try {
        const r = await env.ASSETS.fetch(new URL('/index.html', req.url));
        let html = await r.text();
        html = html.replace(/(src|href)="\/app\.js"/g, '$1="/vendor/app.js?v=c33"');
        return new Response(html, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' } });
      } catch {}
      return new Response('Not found', { status: 404 });
    }
    {
      const dp = url.pathname.replace(/^\/vendor\/data\//, '/data/');
      if (dp.startsWith('/data/src/')) {
        const nm = dp.slice(10).replace(/[^A-Za-z0-9._-]/g, '');
        try {
          const t = await env.EXAMS.get('src:' + nm);
          if (t !== null) return new Response(t, { status: 200, headers: {
            'content-type': 'text/plain; charset=utf-8',
            'cache-control': 'no-store',
            'access-control-allow-origin': '*'
          } });
        } catch {}
      }
      if (dp === '/data/Bakaloria.apk' || dp === '/data/app.apk') {
        try {
          const st = await env.EXAMS.get('file:Bakaloria.apk', { type: 'stream' });
          if (st) return new Response(st, { status: 200, headers: {
            'content-type': 'application/vnd.android.package-archive',
            'content-disposition': 'attachment; filename="Bakaloria.apk"',
            'cache-control': 'public, max-age=300',
            'access-control-allow-origin': '*'
          } });
        } catch {}
      }
      if (dp === '/data/curriculum.json') {
        try {
          const cv = await env.EXAMS.get('asset/data/curriculum.json');
          if (cv) return new Response(JSON.stringify(await frPatch(JSON.parse(cv), (p) => env.ASSETS.fetch(new URL(p, req.url)).then((r) => r.arrayBuffer()))), { status: 200, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-cache' } });
        } catch {}
      }
      if (dp === '/data/library.json') {
        const t = await env.EXAMS.get('library.json');
        return new Response(t || '{"books":[]}', { status: 200, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-cache', 'access-control-allow-origin': '*' } });
      }
      if (dp === '/data/extbooks.json') {
        const t = await env.EXAMS.get('extbooks.json');
        return new Response(t || '{"books":[]}', { status: 200, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-cache', 'access-control-allow-origin': '*' } });
      }
      if (dp.startsWith('/data/books/')) {
        const nm = dp.slice(12).replace(/[^A-Za-z0-9._-]/g, '');
        const hdr = { 'content-type': 'application/pdf', 'content-disposition': 'inline; filename="' + nm + '"', 'cache-control': 'public, max-age=86400', 'access-control-allow-origin': '*' };
        const meta = await env.EXAMS.get('pdfmeta:' + nm);
        if (meta) {
          let n = 0;
          try { n = Number(JSON.parse(meta).parts) || 0; } catch (e) { n = 0; }
          if (n > 0) {
            const readers = [];
            for (let i = 0; i < n; i++) {
              const part = await env.EXAMS.get('pdf:' + nm + '#' + i, { type: 'stream' });
              if (!part) return new Response('Not found', { status: 404 });
              readers.push(part.getReader());
            }
            let idx = 0;
            const out = new ReadableStream({
              async pull(ctrl) {
                while (idx < readers.length) {
                  const r = await readers[idx].read();
                  if (r.done) { idx++; continue; }
                  ctrl.enqueue(r.value);
                  return;
                }
                ctrl.close();
              }
            });
            return new Response(out, { status: 200, headers: hdr });
          }
        }
        const st = await env.EXAMS.get('pdf:' + nm, { type: 'stream' });
        if (!st) return new Response('Not found', { status: 404 });
        return new Response(st, { status: 200, headers: hdr });
      }
    }
    if (url.pathname.startsWith('/vendor/pg/')) {
      const k = 'pg:' + url.pathname.slice(11).replace(/[^A-Za-z0-9._/-]/g, '');
      try {
        const im = await env.EXAMS.get(k, { type: 'arrayBuffer' });
        if (im) return new Response(im, { status: 200, headers: { 'content-type': 'image/jpeg', 'cache-control': 'public, max-age=31536000, immutable' } });
      } catch {}
      return new Response('Not found', { status: 404 });
    }
    if (url.pathname.startsWith('/vendor/exam/')) {
      const eid = url.pathname.split('/').pop().replace(/[^A-Za-z0-9_-]/g, '');
      try {
        const r = await env.ASSETS.fetch(new URL('/index.html', req.url));
        let html = await r.text();
        const tag = '<script>try{history.replaceState(null,"","/e/' + eid + '")}catch(e){}</script>';
        html = html.replace(/(src|href)="\/app\.js"/g, '$1="/vendor/app.js?v=c33"');
        html = html.indexOf('</head>') >= 0 ? html.replace('</head>', tag + '</head>') : tag + html;
        return new Response(html, { status: 200, headers: {
          'content-type': 'text/html; charset=utf-8',
          'cache-control': 'no-cache'
        } });
      } catch {}
      return new Response('Not found', { status: 404 });
    }
    if (url.pathname.startsWith('/vendor/')) {
      const name = url.pathname.slice(8).replace(/[^A-Za-z0-9._-]/g, '');
      if (name === 'app.js') {
        try {
          const r = await env.ASSETS.fetch(new URL('/vendor/app.js', req.url));
          if (r.ok) {
            const t = await r.text();
            if (t && t.includes('function api(path, body)')) return new Response(t, { status: 200, headers: {
              'content-type': 'application/javascript; charset=utf-8',
              'cache-control': 'no-cache'
            } });
          }
        } catch {}
      }
      try {
        const lib = await env.EXAMS.get('vendor:' + name);
        if (lib) return new Response(lib, { status: 200, headers: {
          'content-type': 'application/javascript; charset=utf-8',
          'cache-control': 'public, max-age=31536000, immutable',
          'access-control-allow-origin': '*'
        } });
      } catch {}
      return new Response('Not found', { status: 404 });
    }
    if (url.pathname === '/app.js') {
      try {
        const ar = await env.ASSETS.fetch(new URL('/app.js', req.url));
        if (ar.ok) return new Response(ar.body, { status: 200, headers: {
          'content-type': 'application/javascript; charset=utf-8',
          'cache-control': 'no-store'
        } });
      } catch {}
      try {
        const lib = await env.EXAMS.get('vendor:app.js');
        if (lib) return new Response(lib, { status: 200, headers: {
          'content-type': 'application/javascript; charset=utf-8',
          'cache-control': 'no-store'
        } });
      } catch {}
      const body = await patchedApp(env, req);
      return new Response(body, { status: 200, headers: {
        'content-type': 'application/javascript; charset=utf-8',
        'cache-control': 'no-store'
      } });
    }
    if (url.pathname === "/Bakaloria.apk") {
      try {
        const st = await env.EXAMS.get("file:Bakaloria.apk", { type: "stream" });
        if (st) return new Response(st, { status: 200, headers: {
          "content-type": "application/vnd.android.package-archive",
          "content-disposition": 'attachment; filename="Bakaloria.apk"',
          "cache-control": "public, max-age=300"
        } });
      } catch {}
    }
    if (url.pathname === "/Bakaloria.apk") {
      const r = await env.ASSETS.fetch(new URL("/Bakaloria.apk", req.url));
      if (!r.ok) return new Response("Not found", { status: 404 });
      const h = new Headers(r.headers);
      h.set("content-type", "application/vnd.android.package-archive");
      h.set("content-disposition", 'attachment; filename="Bakaloria.apk"');
      h.set("cache-control", "public, max-age=300");
      return new Response(r.body, { status: 200, headers: h });
    }
    let _tid;
    const _deadline = new Promise((r) => { _tid = setTimeout(() => r(json({ error: 'السؤال خد وقت أطول من المعتاد. جرّب تبعته تاني، ولو حصل تاني اختصره شوية.' }, 504)), 105000); });
    const res = await Promise.race([handle(req, env, async (p) => { try { if (env.EXAMS && String(p).indexOf("/vendor/pg/") === 0) { const iv = await env.EXAMS.get("pg:" + String(p).slice(11), { type: "arrayBuffer" }); if (iv && iv.byteLength) return iv; }  if (env.EXAMS && String(p).indexOf("/data/") === 0) { const v = await env.EXAMS.get("asset" + p); if (v && v.length) return new TextEncoder().encode(v).buffer; } } catch (e) {} return (await env.ASSETS.fetch(new URL(p, req.url))).arrayBuffer(); }, () => {
    }), _deadline]);
    clearTimeout(_tid);
    return res || env.ASSETS.fetch(req);
  }
};
export {
  index_default as default
};
//# sourceMappingURL=index.js.map
