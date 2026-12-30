const SUPABASE_URL = "https://blorkoavsvvbzytcznss.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_rB3bV6xIz745B0j9_4iKUg_X4TOvqJn";
// 访问密码的 SHA-256（防随便看源码扫到明文；仍非强安全，只挡顺手点开）
const HUB_PASS_SHA256 = "83da12cf5c8632933bf0eabcbe5b65252036a11c2b0bb786019f16141dc7095d";
const HUB_AUTH_KEY = "jinbo-hub-auth-v1";

const sb = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
let rows = [];
let run = null;

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function unlockHub(password) {
  const hex = await sha256Hex(String(password || ""));
  if (hex !== HUB_PASS_SHA256) return false;
  sessionStorage.setItem(HUB_AUTH_KEY, hex);
  document.body.classList.remove("locked");
  const gate = document.getElementById("gate");
  if (gate) gate.style.display = "none";
  return true;
}

function isHubUnlocked() {
  return sessionStorage.getItem(HUB_AUTH_KEY) === HUB_PASS_SHA256;
}

async function ensureHubAuth() {
  if (isHubUnlocked()) {
    document.body.classList.remove("locked");
    const gate = document.getElementById("gate");
    if (gate) gate.style.display = "none";
    return true;
  }
  return new Promise((resolve) => {
    const btn = document.getElementById("gateBtn");
    const input = document.getElementById("gatePw");
    const err = document.getElementById("gateErr");
    const tryUnlock = async () => {
      const ok = await unlockHub(input.value);
      if (!ok) {
        err.textContent = "密码不对";
        input.select();
        return;
      }
      err.textContent = "";
      resolve(true);
    };
    btn.addEventListener("click", tryUnlock);
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") tryUnlock();
    });
    input.focus();
  });
}

function shotUrl(shotPath) {
  if (!shotPath) return "";
  return `${SUPABASE_URL}/storage/v1/object/public/shots/${shotPath}`;
}

function categoryOf(v) {
  if (v.kind === "禁播" && (v.claim_case === "仅视频" || v.claim_case === "音乐+视频")) return "视频版权";
  if (v.claim_case === "仅音乐" || v.claim_case === "音乐+视频") return "音乐版权";
  if (v.kind === "黄标") return "黄标";
  if (v.kind === "已改政策") return "上传政策";
  return v.kind || "其他";
}

function download(filename, text, type) {
  const blob = new Blob([text], { type });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

function toCsv(list) {
  const cols = [
    "category", "day", "video_id", "channel", "email", "kind", "claim_case",
    "drama", "music_count", "policy", "title", "link", "shot_path", "shot_url",
  ];
  const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const lines = [cols.join(",")];
  for (const r of list) {
    const obj = { ...r, category: categoryOf(r), shot_url: shotUrl(r.shot_path) };
    lines.push(cols.map((c) => esc(obj[c])).join(","));
  }
  return "\uFEFF" + lines.join("\n");
}

function interventionCsv(list) {
  const cols = [
    "reason", "category", "videoId", "link", "channel", "title", "drama",
    "kind", "claimCase", "musicCount", "note",
  ];
  const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const lines = [cols.join(",")];
  for (const r of list || []) lines.push(cols.map((c) => esc(r[c])).join(","));
  return "\uFEFF" + lines.join("\n");
}

function renderCards() {
  const el = document.getElementById("cards");
  if (!run) {
    el.innerHTML = "";
    return;
  }
  const items = [
    ["问题视频", run.problem_videos],
    ["截图", run.shots],
    ["处理成功", run.process_ok],
    ["处理失败", run.process_fail],
  ];
  el.innerHTML = items.map(([k, v]) =>
    `<div class="card"><div class="k">${k}</div><div class="v">${v ?? 0}</div></div>`
  ).join("");
}

async function loadFeedbackList() {
  const el = document.getElementById("fbList");
  if (!el) return;
  const { data, error } = await sb
    .from("agent_feedback")
    .select("id,created_at,task,text,status,agent_reply,source")
    .order("created_at", { ascending: false })
    .limit(8);
  if (error) {
    el.textContent = "反馈列表读取失败：" + error.message;
    return;
  }
  el.innerHTML = (data || []).map((x) => {
    const when = String(x.created_at || "").replace("T", " ").slice(0, 16);
    const reply = x.agent_reply ? `<div>回复：${x.agent_reply}</div>` : "";
    return `<div style="margin-bottom:8px"><strong>${x.status}</strong> · ${when}<div>${x.text || ""}</div>${reply}</div>`;
  }).join("") || "还没有反馈";
}

async function load() {
  document.getElementById("conclusion").textContent = "加载中…";
  const { data: runs, error: runErr } = await sb
    .from("daily_runs")
    .select("*")
    .eq("machine_id", "computer-b")
    .order("day", { ascending: false })
    .limit(1);
  if (runErr) throw runErr;
  run = (runs && runs[0]) || null;
  document.getElementById("conclusion").textContent =
    (run && run.conclusion) || "暂无今日结论";
  renderCards();
  const hint = document.getElementById("interventionHint");
  const iv = (run && run.by_category && run.by_category.intervention) || [];
  const gaps = (run && run.by_category && run.by_category.gaps) || [];
  if (hint) {
    hint.textContent = iv.length
      ? ("需人工介入 " + iv.length + " 条" + (gaps.length ? " · 缺口 " + gaps.length : ""))
      : (gaps.length ? ("数据缺口 " + gaps.length) : "");
  }

  const { data: videos, error: videoErr } = await sb
    .from("problem_videos")
    .select("*")
    .eq("machine_id", "computer-b")
    .eq("day", run ? run.day : "1970-01-01")
    .order("kind", { ascending: true })
    .limit(1000);
  if (videoErr) throw videoErr;
  rows = videos || [];
  document.getElementById("status").textContent = "共 " + rows.length + " 条问题视频（详情表已关闭，请用导出）";
  loadFeedbackList().catch(() => {});
}

document.getElementById("btnRefresh").addEventListener("click", () => {
  load().catch((e) => {
    document.getElementById("conclusion").textContent = "加载失败：" + e.message;
  });
});

document.getElementById("btnFeedback").addEventListener("click", async () => {
  const text = document.getElementById("fbText").value.trim();
  const msg = document.getElementById("fbMsg");
  if (!text) {
    msg.textContent = "先写一点内容再提交";
    return;
  }
  msg.textContent = "提交中…";
  const row = {
    id: "fb-" + Date.now(),
    machine_id: "computer-b",
    source: "hub",
    task: "note",
    action: "note",
    text,
    status: "open",
    agent_reply: "",
    meta: {},
  };
  const { error } = await sb.from("agent_feedback").upsert(row);
  if (error) {
    msg.textContent = "提交失败：" + error.message;
    return;
  }
  document.getElementById("fbText").value = "";
  msg.textContent = "已提交。智能体将自动拉取处理，无需再喊一次。";
  loadFeedbackList();
});

document.getElementById("btnExportIntervention").addEventListener("click", () => {
  const list = (run && run.by_category && run.by_category.intervention) || [];
  if (!list.length) {
    alert("当前没有需要人工介入的视频（或云端尚未同步 intervention）");
    return;
  }
  download(
    "intervention-" + (run && run.day || "export") + ".csv",
    interventionCsv(list),
    "text/csv;charset=utf-8"
  );
});

document.getElementById("btnExportAll").addEventListener("click", () => {
  const day = (run && run.day) || "export";
  const videos = rows.map((r) => ({
    ...r,
    category: categoryOf(r),
    shot_url: shotUrl(r.shot_path),
  }));
  const payload = {
    exported_at: new Date().toISOString(),
    run,
    conclusion: run && run.conclusion,
    by_category: run && run.by_category,
    intervention: (run && run.by_category && run.by_category.intervention) || [],
    gaps: (run && run.by_category && run.by_category.gaps) || [],
    videos,
  };
  download("jinbo-all-" + day + ".json", JSON.stringify(payload, null, 2), "application/json");
  download("jinbo-all-" + day + ".csv", toCsv(videos), "text/csv;charset=utf-8");
});

ensureHubAuth()
  .then(() => load())
  .catch((e) => {
    document.getElementById("conclusion").textContent = "加载失败：" + e.message;
  });
