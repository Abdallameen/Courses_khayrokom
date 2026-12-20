/* ==========================================================================
   دورات قسم التدريب بجمعية خيركم — محرك البيانات والتقويم والمسارات
   ========================================================================== */
const SHEET_CSV_URL = "https://docs.google.com/spreadsheets/d/e/2PACX-1vRU7QCBLs2HTHwaEW5ot7DpTg-5GrxQZiSFQwiWQ85_G3pAmMG0qicM1hLLybXDG3NXjdU9YLk8Bm-P/pub?output=csv";
const TIMEZONE = "Asia/Riyadh";
const DAY_MS = 86400000;

/* ---------- أدوات مساعدة ---------- */
function esc(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]));
}

function safeUrl(u) {
  u = (u || "").trim();
  return /^https?:\/\//i.test(u) ? u : "";
}

function imageUrl(u) {
  u = (u || "").trim();
  if (!u) return "";
  if (/^(?!https?:)[\w./-]+\.(png|jpe?g|webp|gif)(\?.*)?$/i.test(u)) return u;
  u = safeUrl(u);
  if (!u) return "";
  const m = u.match(/drive\.google\.com\/file\/d\/([\w-]+)/) ||
            u.match(/drive\.google\.com\/(?:open|uc)\?(?:.*&)?id=([\w-]+)/);
  return m ? "https://drive.google.com/thumbnail?id=" + m[1] + "&sz=w1200" : u;
}

function parseCSV(text) {
  const rows = [];
  let row = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some(v => v.trim() !== "")) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some(v => v.trim() !== "")) rows.push(row);
  return rows;
}

/* ---------- التواريخ (ميلادي وهجري) ---------- */
function getTodayISO() {
  return new Date().toLocaleDateString("en-CA", { timeZone: TIMEZONE }); // YYYY-MM-DD
}

function normDate(s) {
  s = (s || "").trim().replace(/\//g, "-");
  const m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (!m) return "";
  return `${m[1]}-${String(m[2]).padStart(2, "0")}-${String(m[3]).padStart(2, "0")}`;
}

function toUTC(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

function fromUTC(ms) {
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function dayDiff(a, b) {
  return Math.round((toUTC(b) - toUTC(a)) / DAY_MS);
}

function fmtGreg(iso, withYear) {
  const opts = { day: "numeric", month: "long", timeZone: "UTC" };
  if (withYear) opts.year = "numeric";
  return new Date(toUTC(iso)).toLocaleDateString("ar-EG", opts);
}

function fmtHijriParts(iso) {
  const dt = new Date(toUTC(iso) + 12 * 3600 * 1000); // منتصف النهار لتجنب فرق التوقيت
  try {
    const parts = new Intl.DateTimeFormat("ar-SA-u-ca-islamic-umalqura", {
      day: "numeric", month: "long", year: "numeric", timeZone: "UTC"
    }).formatToParts(dt);
    const map = {};
    parts.forEach(p => { map[p.type] = p.value; });
    return { day: map.day || "", month: map.month || "", year: map.year || "" };
  } catch {
    return { day: "", month: "", year: "" };
  }
}

function fmtHijriFull(iso) {
  const h = fmtHijriParts(iso);
  return h.day ? `${h.day} ${h.month} ${h.year} هـ` : "";
}

function dateRangeGreg(c, todayYear) {
  const y = c.from.slice(0, 4) !== todayYear || c.to.slice(0, 4) !== todayYear;
  return c.from === c.to ? fmtGreg(c.from, y) : `${fmtGreg(c.from, y)} – ${fmtGreg(c.to, y)}`;
}

function dateRangeHijri(c) {
  const h1 = fmtHijriParts(c.from);
  if (!h1.day) return "";
  if (c.from === c.to) return `${h1.day} ${h1.month} ${h1.year} هـ`;
  const h2 = fmtHijriParts(c.to);
  if (h1.month === h2.month && h1.year === h2.year) {
    return `${h1.day} – ${h2.day} ${h1.month} ${h1.year} هـ`;
  }
  return `${h1.day} ${h1.month} – ${h2.day} ${h2.month} ${h2.year} هـ`;
}

function statusInfo(c) {
  if (c.endIn < 0) return { text: "منتهية", cls: "past" };
  if (c.startIn < 0) return { text: "جارية الآن", cls: "" };
  if (c.startIn === 0) return { text: "تبدأ اليوم", cls: "" };
  if (c.startIn === 1) return { text: "تبدأ غدًا", cls: "" };
  if (c.startIn === 2) return { text: "تبدأ بعد يومين", cls: "" };
  if (c.startIn <= 10) return { text: `تبدأ بعد ${c.startIn} أيام`, cls: "" };
  return { text: `تبدأ بعد ${c.startIn} يومًا`, cls: "" };
}

/* ---------- تحليل أيام الأسبوع للدورات الممتدة ---------- */
const WEEKDAY_MAP = [
  { num: 0, keys: ["الاحد", "الأحد", "احد", "أحد"] },
  { num: 1, keys: ["الاثنين", "الإثنين", "اثنين", "إثنين"] },
  { num: 2, keys: ["الثلاثاء", "ثلاثاء"] },
  { num: 3, keys: ["الاربعاء", "الأربعاء", "اربعاء", "أربعاء"] },
  { num: 4, keys: ["الخميس", "خميس"] },
  { num: 5, keys: ["الجمعة", "الجمعه", "جمعة", "جمعه"] },
  { num: 6, keys: ["السبت", "سبت"] }
];

function findDayNum(token) {
  const clean = token.replace(/[^\u0600-\u06FF]/g, "");
  for (const d of WEEKDAY_MAP) {
    if (d.keys.some(k => clean === k || clean === "و" + k)) return d.num;
  }
  return -1;
}

function parseWeekdays(daysStr) {
  if (!daysStr) return [];
  const s = daysStr.trim();
  // نطاق مثل: الأحد إلى الخميس
  const rangeMatch = s.match(/([\u0600-\u06FF]+)\s*(?:إلى|الى|-)\s*([\u0600-\u06FF]+)/);
  if (rangeMatch) {
    const start = findDayNum(rangeMatch[1]);
    const end = findDayNum(rangeMatch[2]);
    if (start >= 0 && end >= 0) {
      const out = [];
      let cur = start;
      for (let i = 0; i < 7; i++) {
        out.push(cur);
        if (cur === end) break;
        cur = (cur + 1) % 7;
      }
      return out;
    }
  }
  // قائمة مثل: السبت والإثنين / الأحد والثلاثاء
  const set = new Set();
  for (const d of WEEKDAY_MAP) {
    if (d.keys.some(k => s.includes(k))) set.add(d.num);
  }
  return Array.from(set);
}

/* استخراج تواريخ كل جلسات الدورة للتقويم */
function expandCourseSessions(c) {
  const startMs = toUTC(c.from);
  const endMs = toUTC(c.to);
  if (c.from === c.to) {
    return [{ date: c.from, course: c, sessionNum: 0, totalSessions: 1, label: "" }];
  }

  const totalSpan = Math.round((endMs - startMs) / DAY_MS) + 1;
  const weekdays = parseWeekdays(c.days);
  const dates = [];

  if (weekdays.length > 0) {
    for (let ms = startMs; ms <= endMs; ms += DAY_MS) {
      const dow = new Date(ms).getUTCDay();
      if (weekdays.includes(dow)) dates.push(fromUTC(ms));
    }
  } else if (totalSpan <= 7) {
    for (let ms = startMs; ms <= endMs; ms += DAY_MS) {
      dates.push(fromUTC(ms));
    }
  } else {
    // دورة طويلة بدون تحديد أيام الأسبوع في الشيت: نعرض البداية والنهاية
    return [
      { date: c.from, course: c, sessionNum: 1, totalSessions: 2, label: "بداية الدورة" },
      { date: c.to, course: c, sessionNum: 2, totalSessions: 2, label: "ختام الدورة" }
    ];
  }

  return dates.map((d, idx) => ({
    date: d,
    course: c,
    sessionNum: idx + 1,
    totalSessions: dates.length,
    label: dates.length > 1 ? `الدرس ${idx + 1}` : ""
  }));
}

/* حساب نسبة التقدم الفعلية للدورة (للجدول التفاعلي) */
function courseProgress(c, todayISO) {
  if (c.endIn < 0) {
    return { pct: 100, done: 1, total: 1, state: "done", text: "مكتملة" };
  }
  if (c.startIn > 0) {
    return { pct: 0, done: 0, total: 1, state: "upcoming", text: "" };
  }
  // دورة جارية الآن
  const sessions = expandCourseSessions(c);
  if (sessions.length <= 1) {
    return { pct: 50, done: 1, total: 1, state: "active", text: "اليوم" };
  }
  // لو دورة طويلة بدون أيام محددة، نحسبها بالأيام الزمنية
  const hasRealSessions = sessions.length > 2 || (c.days && parseWeekdays(c.days).length > 0);
  if (hasRealSessions) {
    const done = sessions.filter(s => s.date <= todayISO).length;
    const total = sessions.length;
    const pct = Math.min(99, Math.max(8, Math.round((done / total) * 100)));
    return { pct, done, total, state: "active", text: `جارية (${done} من ${total})` };
  }
  const totalDays = Math.max(1, dayDiff(c.from, c.to) + 1);
  const elapsed = Math.min(totalDays, Math.max(1, dayDiff(c.from, todayISO) + 1));
  const pct = Math.min(99, Math.max(8, Math.round((elapsed / totalDays) * 100)));
  return { pct, done: elapsed, total: totalDays, state: "active", text: `جارية (${pct}%)` };
}

/* ---------- المسارات التعليمية ---------- */
const TRACKS = [
  {
    id: "tajweed",
    name: "مسار التجويد والمتون والقراءات",
    desc: "مسار متدرّج في متون التجويد والقراءات من التحفة وحتى طيبة النشر.",
    badgeClass: "track-tajweed",
    ordered: true,
    steps: [
      { title: "تحفة الأطفال", match: ["تحفة الأطفال", "تحفة الاطفال"] },
      { title: "شرح متن الجزرية", match: ["الجزرية", "الجزرية"] },
      { title: "شرح الشاطبية", match: ["الشاطبية"] },
      { title: "شرح أصول متن الدرة المضية", match: ["الدرة"] },
      { title: "طيبة النشر", match: ["طيبة النشر", "الطيبة"] }
    ]
  },
  {
    id: "adaa",
    name: "مسار الأداء القرآني والإقراء",
    desc: "دورات تطبيقية في تصحيح التلاوة والوقف والابتداء والمتشابهات وضوابط الأداء.",
    badgeClass: "track-adaa",
    ordered: false,
    keywords: ["أحكام التجويد", "تصحيح التلاوة", "الوقف والابتداء", "ميزان الأداء", "المتشابهات", "النغم", "إقراء مقرئ", "تأثير قراءة القرآن"]
  },
  {
    id: "admin",
    name: "مسار تأهيل وإدارة الحلقات القرآنية",
    desc: "دورات تأسيسية وإدارية لتأهيل المعلمين والارتقاء بجودة الحلقات.",
    badgeClass: "track-admin",
    ordered: false,
    keywords: ["تأهيل معلمي", "المقومات العلمية", "المرتكزات الرئيسية", "مهارات التعليم", "إدارة الحلقات", "الجودة والتميز", "كفايات المعلم", "التخطيط", "منهجية التمكين", "مبادئ التميز", "تدريب المدربين", "سي إقرأ", "كلاسيرا", "كيف تعلم وتتعلم"]
  },
  {
    id: "tarbawi",
    name: "مسار المهارات التربوية والتعامل مع الطلاب",
    desc: "دورات تربوية لبناء العلاقة مع الطلاب وتحفيزهم واكتشاف المواهب.",
    badgeClass: "track-tarbawi",
    ordered: false,
    keywords: ["الفروق الفردية", "أنماط التعامل", "المشكلات التربوية", "تحفيز الطلاب", "الاتصال الإيجابي", "الإبداع والابتكار", "الصوت الموهوب", "مبادرة قرآنية"]
  }
];

function detectTrack(course) {
  const explicit = (course.track || "").trim();
  if (explicit) {
    const found = TRACKS.find(t => t.id === explicit || t.name.includes(explicit));
    if (found) return found;
  }
  const title = course.title || "";
  for (const t of TRACKS) {
    if (t.steps && t.steps.some(st => st.match.some(k => title.includes(k)))) return t;
    if (t.keywords && t.keywords.some(k => title.includes(k))) return t;
  }
  return null;
}

/* ---------- جلب وتحليل الشيت ---------- */
let _coursesCache = null;

async function fetchCourses() {
  if (_coursesCache) return _coursesCache;
  const res = await fetch(SHEET_CSV_URL, { cache: "no-store" });
  if (!res.ok) throw new Error("HTTP " + res.status);
  const rows = parseCSV(await res.text());
  if (!rows.length) return [];

  const head = rows.shift().map(h => h.trim().toLowerCase());
  const col = (...names) => {
    for (const n of names) {
      const idx = head.indexOf(n.toLowerCase());
      if (idx >= 0) return idx;
    }
    return -1;
  };

  const today = getTodayISO();
  const list = rows.map(r => {
    const get = (...names) => {
      const i = col(...names);
      return i >= 0 ? (r[i] || "").trim() : "";
    };
    const links = [];
    for (let i = 1; i <= 5; i++) {
      const url = safeUrl(get(`link${i}_url`));
      if (url) links.push({ text: get(`link${i}_text`) || "فتح الرابط", url });
    }
    const from = normDate(get("from", "من", "تاريخ البداية"));
    const to = normDate(get("to", "إلى", "تاريخ النهاية")) || from;
    const course = {
      from,
      to,
      title: get("title", "اسم الدورة"),
      image: get("image", "البروشور"),
      days: get("days", "اليوم", "الأيام"),
      time: get("time", "التوقيت"),
      trainer: get("trainer", "المدرب"),
      hours: get("hours", "عدد الساعات"),
      sessions: get("sessions", "عدد الأيام"),
      track: get("track", "المسار"),
      links
    };
    if (!course.from || !course.to) return null;
    course.startIn = dayDiff(today, course.from);
    course.endIn = dayDiff(today, course.to);
    course.trackObj = detectTrack(course);
    return course;
  }).filter(Boolean);

  _coursesCache = { list, today, todayYear: today.slice(0, 4) };
  return _coursesCache;
}

/* ---------- بناء بطاقة دورة ---------- */
function renderCourseCard(c, todayYear, opts = {}) {
  const img = imageUrl(c.image);
  const st = statusInfo(c);
  const linksHtml = c.links.map((l, idx) =>
    `<a class="btn ${idx === 0 ? "primary" : ""}" href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.text)}</a>`
  ).join("");

  const metaRows = [];
  metaRows.push(`<div class="meta-row"><span>📅 ${esc(dateRangeGreg(c, todayYear))}</span></div>`);
  const hijri = dateRangeHijri(c);
  if (hijri) metaRows.push(`<div class="meta-row"><span class="hijri-text">🌙 ${esc(hijri)}</span></div>`);

  const details = [];
  if (c.days) details.push(`🗓️ ${c.days}`);
  if (c.time) details.push(`⏰ ${c.time}`);
  if (c.hours) details.push(`⏱️ ${c.hours}`);
  if (details.length) {
    metaRows.push(`<div class="meta-row">${details.map(d => `<span>${esc(d)}</span>`).join("")}</div>`);
  }
  if (c.trainer) {
    metaRows.push(`<div class="meta-row"><span>👤 ${esc(c.trainer)}</span></div>`);
  }

  return `
    <article class="course-card">
      ${img && !opts.hideImage ? `<img src="${esc(img)}" alt="${esc(c.title || "بروشور الدورة")}" loading="lazy" decoding="async" onerror="this.remove()">` : ""}
      <div class="course-body">
        <div class="badges">
          <span class="badge ${st.cls}">${esc(st.text)}</span>
          ${c.trackObj ? `<span class="badge ${c.trackObj.badgeClass}">${esc(c.trackObj.name.replace("مسار ", ""))}</span>` : ""}
        </div>
        <h3 class="course-title">${esc(c.title || "دورة تدريبية")}</h3>
        <div class="course-meta">${metaRows.join("")}</div>
        ${linksHtml ? `<div class="links">${linksHtml}</div>` : ""}
      </div>
    </article>`;
}
