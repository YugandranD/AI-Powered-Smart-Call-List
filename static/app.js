const $ = (id) => document.getElementById(id);
const csrf = document.querySelector("meta[name=csrf]").content;
const fields = [
  "outcome",
  "interest",
  "notes",
  "summary",
  "action",
  "followup",
];
const mobile = matchMedia("(max-width:940px)");
let leads = [],
  selected = null,
  dirty = false,
  saving = false,
  generation = 0,
  activeRequest = null;
$("today").textContent = new Date().toLocaleDateString("en-IN", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "Asia/Kolkata",
});
const amount = (n) => "₹" + n.toLocaleString("en-IN");
const title = (s) => (s ? s[0].toUpperCase() + s.slice(1) : "");
const nameOf = (l) => l.name.replace(/ \(Demo\)$/, "");
const opted = (l) => l.status === "not interested";
function dateText(s) {
  if (!s) return "";
  return new Date(s + "+05:30").toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
}
function node(tag, text = "", cls = "") {
  const n = document.createElement(tag);
  n.textContent = text;
  n.className = cls;
  return n;
}
function icon(name) {
  const n = node("span", "", "icon");
  n.setAttribute("aria-hidden", "true");
  n.style.setProperty("--icon", "url(/static/icons/" + name + ".svg)");
  return n;
}
function statusText(text, error = false, id = "message") {
  $(id).textContent = text;
  $(id).classList.toggle("error", error);
}
async function api(path, body, signal) {
  const opt =
    body === undefined
      ? {}
      : {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf },
          body: JSON.stringify(body),
          signal,
        };
  const r = await fetch(path, opt);
  if (r.status === 401)
    throw Error(
      "Session expired. Copy any unsaved notes before signing in again.",
    );
  const d = await r.json();
  if (!r.ok) throw Error(d.error || "Request failed. Please try again.");
  return d;
}
function render() {
  const q = $("search").value.trim().toLowerCase();
  const shown = leads.filter(
    (l) =>
      ($("excluded").checked || !opted(l)) &&
      [nameOf(l), l.phone, l.source].some((v) => v.toLowerCase().includes(q)),
  );
  $("rows").replaceChildren();
  $("count").textContent =
    shown.length + " " + (shown.length === 1 ? "lead" : "leads");
  $("noresults").hidden = shown.length !== 0;
  for (const l of shown) {
    const tr = node("tr");
    tr.dataset.id = l.id;
    const customer = node("td"),
      button = node("button", nameOf(l));
    button.setAttribute("aria-label", "Open " + nameOf(l));
    customer.append(button, node("small", l.phone));
    const loan = node("td", amount(l.amount));
    loan.append(node("small", l.source + " · " + title(l.status)));
    const urgent = l.reason === "Overdue callback";
    const priority = node(
      "td",
      opted(l) ? "Opted out" : l.reason,
      urgent ? "urgent" : "",
    );
    priority.append(
      node(
        "small",
        opted(l)
          ? "Do not contact"
          : l.followup
            ? dateText(l.followup)
            : title(l.interest) || "Unspecified",
      ),
    );
    const arrow = node("td");
    arrow.append(icon("chevron-right"));
    tr.append(customer, loan, priority, arrow);
    tr.onclick = () => choose(l, true);
    $("rows").append(tr);
  }
  highlight();
}
function highlight() {
  for (const row of $("rows").children) {
    const active = Number(row.dataset.id) === selected?.id;
    row.classList.toggle("selected", active);
    row.querySelector("button").setAttribute("aria-current", String(active));
  }
}
async function load() {
  leads = await api("/api/leads");
  $("stats").replaceChildren();
  for (const [label, count, symbol] of [
    ["All leads", leads.length, "users-round"],
    [
      "Overdue",
      leads.filter((l) => l.reason === "Overdue callback").length,
      "clock-alert",
    ],
    [
      "Hot leads",
      leads.filter((l) => l.interest === "hot" && !opted(l)).length,
      "flame",
    ],
    ["Opted out", leads.filter(opted).length, "user-round-x"],
  ]) {
    const d = node("div", "", "stat"),
      value = node("div"),
      circle = node("span", "", "symbol");
    circle.append(icon(symbol));
    value.append(node("strong", count), node("small", label));
    d.append(circle, value);
    $("stats").append(d);
  }
  render();
}
function tab(history) {
  $("logtab").setAttribute("aria-pressed", String(!history));
  $("historytab").setAttribute("aria-pressed", String(history));
  $("callform").hidden = history;
  $("history").hidden = !history;
}
async function historyFor(l, version) {
  $("history").textContent = "Loading call history…";
  try {
    const calls = await api("/api/history/" + l.id);
    if (version !== generation) return;
    $("history").replaceChildren();
    if (!calls.length) $("history").textContent = "No calls recorded yet.";
    for (const c of calls) {
      const item = node("article");
      item.append(
        node("strong", title(c.outcome) + " · " + dateText(c.created) + " IST"),
      );
      for (const [key, value] of [
        ["Notes", c.notes],
        ["Summary", c.summary],
        ["Interest", title(c.interest)],
        ["Next action", c.action],
        ["Follow-up", dateText(c.followup)],
      ]) {
        if (value) item.append(node("p", key + ": " + value));
      }
      $("history").append(item);
    }
  } catch (e) {
    if (version === generation) $("history").textContent = e.message;
  }
}
function updateOutcome() {
  const stop = $("outcome").value === "not interested";
  $("followup").disabled = stop;
  $("interest").disabled = stop;
  $("action").disabled = stop;
  $("followup").required = $("outcome").value === "call back";
  if (stop) $("followup").value = "";
}
function choose(l, open = false, force = false) {
  if (!l || (saving && !force)) return;
  if (l.id !== selected?.id || force) {
    if (
      dirty &&
      !confirm("Discard unsaved changes for " + nameOf(selected) + "?")
    )
      return;
    activeRequest?.abort();
    generation++;
    selected = l;
    dirty = false;
    $("empty").hidden = true;
    $("editor").hidden = false;
    $("name").textContent = nameOf(l);
    $("avatar").textContent = nameOf(l)[0];
    $("number").textContent = l.phone + " · " + amount(l.amount);
    $("heat").textContent = opted(l)
      ? "Opted out"
      : title(l.interest) || "Unspecified";
    $("heat").className = opted(l) ? "" : l.interest;
    $("callform").reset();
    $("interest").value = l.interest;
    // A previous overdue appointment is context, not the next promise.
    $("followup").value =
      l.reason === "Overdue callback" ? "" : l.followup || "";
    if (l.status === "call back") $("outcome").value = "call back";
    $("logtab").disabled = opted(l);
    tab(opted(l));
    updateOutcome();
    statusText(
      opted(l) ? "Opted out. Do not contact this customer." : "",
      opted(l),
    );
    highlight();
    historyFor(l, generation);
  }
  if (open && mobile.matches) {
    document.body.classList.add("editing");
    $("detail").focus({ preventScroll: true });
    $("detail").scrollIntoView({ block: "start" });
  }
}
$("back").onclick = () => {
  document.body.classList.remove("editing");
  const button = document.querySelector("tr.selected button") || $("search");
  button.focus({ preventScroll: true });
  button.scrollIntoView({ block: "center" });
};
$("logtab").onclick = () => tab(false);
$("historytab").onclick = () => tab(true);
$("search").oninput = render;
$("excluded").onchange = render;
$("outcome").onchange = updateOutcome;
$("callform").oninput = () => {
  dirty = true;
  statusText("");
  statusText("", false, "notice");
};
const snapshot = () => Object.fromEntries(fields.map((k) => [k, $(k).value]));
$("assist").onclick = async () => {
  const original = snapshot();
  if (!original.notes.trim()) {
    statusText("Enter call notes first.", true);
    $("notes").focus();
    return;
  }
  const version = generation,
    request = new AbortController();
  activeRequest = request;
  const timer = setTimeout(() => request.abort(), 30000);
  $("assist").disabled = true;
  $("assist").querySelector("span:not(.icon)").textContent = "Generating…";
  statusText("");
  try {
    const d = await api(
      "/api/assist",
      { notes: original.notes },
      request.signal,
    );
    if (version !== generation || saving) return;
    if (JSON.stringify(snapshot()) !== JSON.stringify(original)) {
      statusText(
        "Your edits were kept. Request a new suggestion to use the latest notes.",
      );
      return;
    }
    for (const k of ["summary", "interest", "action", "followup"]) {
      if (!$(k).disabled && d[k]) $(k).value = d[k];
    }
    dirty = true;
    statusText(
      d.mock
        ? "Mock AI response. Review the fields before saving."
        : "Review the suggested fields before saving.",
    );
  } catch (e) {
    if (version === generation && !saving)
      statusText(
        "Gemini unavailable. Your notes are still here. You can save manually.",
        true,
      );
  } finally {
    clearTimeout(timer);
    activeRequest = null;
    $("assist").disabled = saving;
    $("assist").querySelector("span:not(.icon)").textContent =
      "Suggest with Gemini";
  }
};
$("callform").onsubmit = async (e) => {
  e.preventDefault();
  if (saving || !selected || opted(selected)) return;
  const data = snapshot(),
    id = selected.id;
  saving = true;
  activeRequest?.abort();
  for (const el of $("callform").elements) el.disabled = true;
  let saved = false;
  try {
    await api("/api/calls/" + id, data);
    saved = true;
    dirty = false;
    await load();
    choose(
      leads.find((l) => l.id === id),
      false,
      true,
    );
    statusText(
      "Call saved for " +
        nameOf(selected) +
        "." +
        (opted(selected) ? " Removed from the call queue." : ""),
      false,
      "notice",
    );
    if (mobile.matches) $("detail").scrollIntoView();
    if (!opted(selected))
      statusText("Call saved. Open Call history to review it.");
  } catch (err) {
    statusText(
      saved ? "Call saved. Refresh to update the queue." : err.message,
      true,
    );
  } finally {
    saving = false;
    for (const el of $("callform").elements) el.disabled = false;
    updateOutcome();
  }
};
$("logout").onclick = async () => {
  if (
    saving ||
    (dirty && !confirm("Discard unsaved call changes and sign out?"))
  )
    return;
  try {
    await api("/api/logout", {});
    dirty = false;
    location.replace("/login");
  } catch (e) {
    statusText(e.message, true, "notice");
  }
};
window.addEventListener("beforeunload", (e) => {
  if (dirty) {
    e.preventDefault();
    e.returnValue = "";
  }
});
window.addEventListener("pageshow", (e) => {
  if (e.persisted) location.reload();
});
load()
  .then(() => choose(leads.find((l) => !opted(l))))
  .catch((e) => statusText(e.message, true, "notice"));
