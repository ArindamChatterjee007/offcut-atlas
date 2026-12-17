import {api, browserDemo} from "./connection.js";

const $ = selector => document.querySelector(selector);
const main = $("#main"), modal = $("#modal"), brief = $("#brief");
const rupees = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 });
const fractional = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const cash = value => `${value < 0 ? "−" : ""}₹${(value % 100 ? fractional : rupees).format(Math.abs(value) / 100)}`;
const decimal = value => (value / 100).toFixed(2);
const ref = (prefix, id) => `${prefix}-${String(id).padStart(3, "0")}`;
const jid = id => ref("J", id), sid = id => ref("S", id);
const dimensions = (w, h) => `${w} × ${h}`;
const count = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const sum = (list, field) => list.reduce((total, item) => total + item[field], 0);
const esc = value => String(value).replace(/[&<>"']/g, c => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
})[c]);
const paths = {
  plus: "M12 5v14M5 12h14", arrow: "M4 12h16m-6-6 6 6-6 6",
  overview: "M3 3h7v10H3zM14 3h7v6h-7zM3 17h7v4H3zM14 13h7v8h-7z",
  stock: "m3 7 9-4 9 4-9 4zM3 12l9 4 9-4M3 17l9 4 9-4",
  planner: "M3 4h18v16H3zM3 13h11M14 4v16",
  jobs: "M5 6h14M5 12h9M5 18h5M17 15l3 3-3 3",
  reports: "M4 3v18h17M9 16v-5M14 16V4M19 16V8",
  trend: "M3 18 10 11l4 4 7-9m-7 0h7v7",
  close: "M6 6l12 12M6 18 18 6", back: "M20 12H4m6 6-6-6 6-6",
  print: "M6 8V3h12v5M6 17H3V8h18v9h-3M6 14h12v7H6z",
  download: "M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"
};
const icon = name => `<svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[name]}"/></svg>`;
const pill = state => `<span class="pill ${state.toLowerCase()}">${state}</span>`;
const jobLink = id => `<a class="code" href="#job/${id}">${jid(id)}</a>`;
const blank = message => `<p class="empty">${message}</p>`;
const actions = `<button data-action="receive">${icon("plus")} Receive sheet</button>
  <a class="btn primary" href="#planner">${icon("planner")} Plan a job</a>`;
const printButton = `<button data-action="print">${icon("print")} Print</button>`;
const heading = (title, subtitle, buttons = "") => `<div class="heading"><div><h1>${title}</h1>
  <p>${subtitle}</p></div><div class="actions">${buttons}</div></div>`;

let desk, preview, notification;
let bench = 0;
let pending = false;

for (const link of document.querySelectorAll("nav a")) {
  link.insertAdjacentHTML("afterbegin", icon(link.hash.slice(1)));
}

if (browserDemo) {
  $(".web-note").hidden = false;
  $("#workspace").textContent = "Browser demo";
  main.innerHTML = `<div class="card guide boot" role="status">
    <img src="./web/mark.svg" width="48" height="48" alt="">
    <h2>Opening the sample workshop</h2>
    <p>Loading Python and SQLite in this tab. Use sample data only. Reloading clears your changes.</p></div>`;
}

function message(text) {
  clearTimeout(notification);
  $("#toast").textContent = text;
  $("#toast").hidden = false;
  notification = setTimeout(() => { $("#toast").hidden = true; }, 3500);
}

function showError(error) {
  const box = modal.open ? $("#modal-error") : $("#error");
  if (!desk) main.replaceChildren();
  box.textContent = error.message;
  box.hidden = false;
  box.scrollIntoView({ block: "nearest" });
}

async function refresh() {
  const button = $('[data-action="refresh"]');
  button.disabled = true;
  try {
    desk = await api("desk");
    if (!browserDemo) $("#workspace").textContent = desk.demo ? "Demo data" : "Local data";
    render();
  } finally {
    button.disabled = false;
  }
}

function table(label, headers, rows, empty, style = "") {
  if (!rows.length) return blank(empty);
  const align = headers.map(h => h.endsWith("(INR)") || h.endsWith("(mm²)") ||
    ["Quoted","Contribution","Book cost","Margin","Yield"].includes(h) ? ' class="amount"' : "");
  return `<div class="scroll ${style}" tabindex="0" role="region" aria-label="${esc(label)}">
    <table><thead><tr>${headers.map((h,i) => `<th scope="col"${align[i]}>${esc(h)}</th>`).join("")}</tr></thead>
    <tbody>${rows.map(row => `<tr>${row.map((c,i) => `<td${align[i]} data-label="${esc(headers[i])}">${c}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
}

function jobTable(jobs) {
  return table("Work orders", ["Job", "Work order", "Sheet", "Parts", "Status", "Quoted", "Contribution"],
    jobs.map(j => [jobLink(j.id), `<a href="#job/${j.id}">${esc(j.label)}</a>`, sid(j.sheet_id),
      `${j.qty} × ${dimensions(j.part_w, j.part_h)} mm`, pill(j.state), cash(j.quote),
      j.state === "Closed" ? `<strong class="${j.profit < 0 ? "negative" : ""}">${cash(j.profit)}</strong>` : "—"]),
    "No jobs here yet. Reserve a sheet in the planner to start one.", "job-list");
}

function drawing(j) {
  const { width, height } = j.sheet;
  const scale = Math.min(620 / width, 302 / height);
  const W = width * scale, H = height * scale;
  const w = j.turned ? j.part_h : j.part_w, h = j.turned ? j.part_w : j.part_h;
  const bits = [];
  function tile(x, y, a, b, title, type) {
    const dx = a * scale, dy = b * scale;
    const label = dx >= 26 && dy >= 22;
    const sub = dx >= 100 && dy >= 56;
    bits.push(`<g class="tile ${type}-tile" transform="translate(${x * scale},${y * scale})">
      <title>${type === "part" ? "Part" : "Offcut"} ${title} · ${dimensions(a,b)} mm</title>
      <rect class="${type}" width="${dx}" height="${dy}" stroke="#133d37" stroke-width="1.4"/>
      ${label ? `<text x="${dx/2}" y="${dy/2 + (sub ? -3 : 4)}">${title}</text>` : ""}
      ${sub ? `<text class="measure" x="${dx/2}" y="${dy/2+15}">${dimensions(a,b)}</text>` : ""}</g>`);
  }
  for (let i = 0; i < j.qty; i++) {
    tile((i % j.cols) * (w + j.kerf), Math.floor(i / j.cols) * (h + j.kerf),
      w, h, String(i+1).padStart(2, "0"), "part");
  }
  for (const p of j.pieces) {
    if (j.state !== "Closed" || p.child) tile(p.x, p.y, p.width, p.height, p.code, "return");
  }
  return `<svg class="drawing" role="img" aria-label="${count(j.qty,"part")} on a ${width} by ${height} mm sheet, ${count(j.cols,"column")}, ${j.split} first trim" viewBox="0 0 700 365">
    <defs><pattern id="waste" width="6" height="6" patternUnits="userSpaceOnUse">
      <rect width="6" height="6" fill="#6b4936"/><path d="M0 6L6 0" stroke="#fdab72" stroke-width="2"/></pattern></defs>
    <g transform="translate(${(700-W)/2+12},${(365-H)/2+9})">
      <path class="rule" pathLength="1" d="M0 -8v-11m0 5h${W}m0 6v-11M-8 0h-11m5 0v${H}m6 0h-11"/>
      <text class="dim" x="${W/2}" y="-22">${width} mm</text>
      <text class="dim" transform="translate(-22,${H/2}) rotate(-90)">${height} mm</text>
      <rect width="${W}" height="${H}" fill="url(#waste)"/>${bits.join("")}
    </g></svg>
    <div class="legend"><span>Parts</span><span>Offcuts</span><span>Trim / loss</span><b>${j.kerf} mm kerf</b></div>`;
}

function benchCard(queue) {
  if (!queue.length) return `<div class="board vacant"><div class="eyebrow">On the bench</div>
    <h2>No sheet is on hold.</h2><p>Receive stock, then compare layouts before taking a job.</p>
    <a class="btn" href="${desk.sheets.length ? "#planner" : "#stock"}">Get started ${icon("arrow")}</a></div>`;
  bench %= queue.length;
  const j = queue[bench];
  const position = `${bench+1} / ${queue.length}`;
  return `<div class="board"><div class="between"><span class="eyebrow">On the bench &nbsp; / &nbsp; ${jid(j.id)}</span>
    ${queue.length > 1 ? `<button class="cycle" data-action="cycle" aria-label="Show next reservation · ${position}">${position} ${icon("arrow")}</button>` : ""}</div>
    <h2><a href="#job/${j.id}">${esc(j.label)}</a></h2>
    <p>${esc(j.sheet.material)} &nbsp; · &nbsp; ${sid(j.sheet_id)} &nbsp; · &nbsp; Rack ${esc(j.sheet.rack)}</p>
    ${drawing(j)}</div>`;
}

function earnings(closed) {
  const actual = sum(closed, "profit"), diff = actual - sum(closed, "plan_profit");
  const shown = closed.slice(0, 4);
  const max = Math.max(1, ...shown.map(j => Math.abs(j.profit)));
  return `<section class="card earnings"><div class="between"><h2>Job contribution</h2>
    <a class="icon" aria-label="Open job profitability report" href="#reports/variance">${icon("arrow")}</a></div>
    <div class="big">${cash(actual)}</div>
    <p class="${diff < 0 ? "negative" : "positive"}">${diff ? `${cash(Math.abs(diff))} ${diff < 0 ? "below" : "above"} plan` : "On plan"} · ${closed.length} closed</p>
    <div class="bars">${shown.map(j => `<a href="#job/${j.id}"><div class="between">
      <span>${esc(j.label.split(" / ")[0])}</span><strong class="${j.profit < 0 ? "negative" : ""}">${cash(j.profit)}</strong></div>
      <meter class="${j.profit < 0 ? "loss" : ""}" aria-label="Contribution magnitude" min="0" max="${max}" value="${Math.abs(j.profit)}"></meter></a>`).join("") ||
        blank("Close a job to compare its result with the quote.")}</div>
    <p class="sub">Latest four jobs by booking. Contribution excludes rent, tax and other fixed costs.</p></section>`;
}

function overview() {
  const free = desk.sheets.filter(s => s.state === "Free"), scraps = free.filter(s => s.parent_job);
  const closed = desk.jobs.filter(j => j.state === "Closed");
  const queue = desk.jobs.filter(j => j.state === "Reserved").reverse();
  const stats = [
    ["stock", "Free sheets", free.length, `${count(scraps.length,"offcut")} · ${count(free.length-scraps.length,"full sheet")}`],
    ["jobs", "Reserved work", cash(sum(queue, "quote")), `${count(queue.length,"job")} · ${sum(queue,"minutes")} min`],
    ["planner", "Offcut value", cash(sum(scraps, "basis")), "Free pieces at book cost"],
    ["trend", "Net sales", cash(sum(closed, "sale")), count(closed.length,"closed job")]
  ];
  main.innerHTML = heading("Workshop overview", "Track each sheet from the first quote to the last offcut.", actions) +
    `<div class="stats">${stats.map(([symbol, label, value, note]) =>
      `<section class="card stat"><div class="between">${label}<span class="badge">${icon(symbol)}</span></div><strong>${value}</strong><p>${note}</p></section>`).join("")}</div>
     <div class="feature"><div id="bench" aria-live="polite">${benchCard(queue)}</div>${earnings(closed)}</div>
     <section class="card"><div class="section-head"><h2>Recent jobs</h2><a href="#jobs">All jobs ${icon("arrow")}</a></div>
       ${jobTable(desk.jobs.slice(0,5))}</section>`;
}

function listView(stock) {
  const filters = stock ? ["On rack","Free","Held","Used","All"] : ["All","Reserved","Closed","Cancelled"];
  main.innerHTML = heading(stock ? "Sheet stock" : "Job ledger", stock
    ? "One record per physical rectangle. Returned pieces carry their original job number."
    : "Open a job to see its cutting plan, record the result or release the sheet.", actions) +
    `<section class="card"><div class="section-head filters">
      <select id="filter" aria-label="Filter by status">${filters.map(f => `<option>${f}</option>`).join("")}</select>
      <input id="search" type="search" aria-label="Search" placeholder="${stock ? "Sheet, material or rack" : "Job name or number"}"></div>
      <div id="results"></div></section>`;
  function filter() {
    const term = $("#search").value.trim().toLowerCase(), scope = $("#filter").value;
    const matches = (row, label) => (scope === "All" || row.state === scope ||
      (scope === "On rack" && row.state !== "Used")) && label.toLowerCase().includes(term);
    $("#results").innerHTML = stock ? table("Sheet inventory",
      ["Sheet","Material","Rack","Size (mm)","Origin","State","Book cost","Job"],
      desk.sheets.filter(s => matches(s, `${sid(s.id)} ${s.material} ${s.rack}`)).map(s => [
        `<b class="code">${sid(s.id)}</b>`, esc(s.material), esc(s.rack), dimensions(s.width,s.height),
        s.parent_job ? `${jobLink(s.parent_job)} / ${s.piece}` : "Intake", pill(s.state), cash(s.basis),
        s.claimed_by ? jobLink(s.claimed_by) : "—"
      ]), "No matching sheets. Receive a sheet or adjust the filter.")
      : jobTable(desk.jobs.filter(j => matches(j, `${jid(j.id)} ${j.label}`)));
  }
  $("#filter").onchange = filter;
  $("#search").oninput = filter;
  filter();
}

function field(label, name, value, min = 0, max = 99999999.99, step = 0.01) {
  return `<label>${label}<input required name="${name}" type="number" value="${value}"
    min="${min}" max="${max}" step="${step}" inputmode="${step === 1 ? "numeric" : "decimal"}"></label>`;
}

function planner() {
  const materials = [...new Set(desk.sheets.filter(s => s.state === "Free").map(s => s.material))].sort();
  main.innerHTML = heading("Plan a job", "Compare one-sheet layouts before committing stock.", `<button data-action="receive">${icon("plus")} Receive sheet</button>`);
  if (!materials.length) {
    main.innerHTML += blank("No sheet is free. Receive a sheet or release an unused reservation first.");
    return;
  }
  main.innerHTML += `<div class="workbench"><form class="card pad" id="spec" data-form="preview">
    <h2>Cut specification</h2>
    <label>Job name<input required name="label" maxlength="64" placeholder="e.g. Fern Cafe / lunch menu" value="${desk.demo ? "Stationery shop / price signs" : ""}"></label>
    <label>Material<select name="material">${materials.map(m =>
      `<option ${desk.demo && m === "Foam PVC / 5 mm" ? "selected" : ""}>${esc(m)}</option>`).join("")}</select></label>
    <div class="pair">${field("Part width (mm)","part_w",290,1,10000,1)}${field("Part height (mm)","part_h",195,1,10000,1)}
      ${field("Quantity","qty",3,1,100,1)}${field("Kerf (mm)","kerf",2,0,20,1)}</div>
    <label class="check"><input type="checkbox" name="rotate" checked> Allow a 90° turn</label>
    <p class="sub">Kerf is the width lost to each cut. Disable rotation for fixed grain or print direction.</p>
    <h3>Direct costs &amp; target</h3>
    <div class="pair">${field("Labour (min)","minutes",35,1,6000,1)}${field("Rate (₹/hour)","rate",360,0.01)}
      ${field("Other costs (₹)","extras",45)}${field("Margin (%)","margin",30,0,95,1)}</div>
    <button class="primary wide">Compare sheets ${icon("arrow")}</button></form>
    <div id="comparison" aria-live="polite"></div></div>`;
  const reset = () => {
    preview = null;
    $("#comparison").innerHTML = `<div class="card guide"><span class="eyebrow">Example layout</span>
      <h2>What if the offcut never comes back?</h2>
      <div class="sample-board" aria-hidden="true"><span>01</span><span>02</span><span>03</span><b>A</b><b>B</b></div>
      <p>Compare sheets to see a scaled plan for each one that fits. Only pieces at least ${desk.min_edge} mm on both edges qualify for reuse.</p>
      <p>Check the target price against the price with no returns. Your stock stays free until you reserve a sheet.</p></div>`;
  };
  $("#spec").oninput = () => { if (preview) reset(); };
  reset();
}

function costLine(label, amount) {
  return `<div class="between row"><span>${label}</span><strong>${cash(amount)}</strong></div>`;
}

function compare(index) {
  const {plans, spec} = preview;
  if (!plans.length) {
    $("#comparison").innerHTML = blank("No free sheet fits the entire batch. Check the material, turn permission and quantity.");
    return;
  }
  const p = plans[index], s = p.sheet;
  const cut = { ...spec, ...p, part_w:+spec.part_w, part_h:+spec.part_h, kerf:+spec.kerf, qty:+spec.qty };
  $("#comparison").innerHTML = `<section class="card pad choice">
    <div class="between"><h2>${count(plans.length,"fitting sheet")}</h2><span class="eyebrow">Lowest charge first</span></div>
    <label>Source and material charge<select id="choice">${plans.map((q,i) =>
      `<option value="${i}" ${i === index ? "selected" : ""}>${sid(q.sheet.id)} · ${q.sheet.parent_job ? "Offcut" : "Full"} · ${dimensions(q.sheet.width,q.sheet.height)} · ${cash(q.charge)}</option>`).join("")}</select></label>
    <div class="board">${drawing(cut)}</div>
    <p class="sub">Rack ${esc(s.rack)} · ${p.split} first trim · ${p.turned ? "turned 90°" : "as drawn"} · ${count(p.pieces.length,"possible return")}</p>
    ${costLine(`Material · ${cash(s.basis)} less ${cash(p.recovery)} in returns`, p.charge)}
    ${costLine("Labour + other costs", p.plan_cost-p.charge)}
    <div class="prices">
      <div class="floor"><span>Target · ${spec.margin}% margin</span><strong>${cash(p.floor)}</strong></div>
      <div class="floor downside"><span>No returns · ${spec.margin}% margin</span><strong>${cash(p.no_return_floor)}</strong></div>
    </div>
    <p class="sub">${p.recovery ? `${cash(p.recovery)} of stock value depends on keeping the proposed pieces.` : "No stock value is assumed to return."}</p>
    <form data-form="reserve"><div class="pair confirm">${field("Agreed total (₹)", "quote", decimal(p.floor), 0.01)}
    <button class="primary">Reserve sheet</button></div><div id="price-check" aria-live="polite"></div></form>
  </section>`;
  $("#choice").onchange = event => {
    compare(+event.target.value);
    $("#choice").focus({preventScroll:true});
  };
  const price = $('[name="quote"]');
  function showContribution() {
    const result = $("#price-check");
    if (!price.validity.valid) {
      result.textContent = "Enter a valid agreed price to see the contribution.";
      return;
    }
    const agreed = Math.round(price.valueAsNumber * 100);
    const planned = agreed - p.plan_cost, downside = planned - p.recovery;
    result.innerHTML = `<span class="${agreed < p.floor ? "negative" : "positive"}">
      ${cash(planned)} planned contribution${agreed < p.floor ? " · Below target" : ""}</span>
      ${p.recovery ? `<span class="${downside < 0 ? "negative" : ""}">${cash(downside)} if none return</span>` : ""}`;
  }
  price.oninput = showContribution;
  showContribution();
}

function jobDetail(j) {
  if (!j) { main.innerHTML = blank("This job was not found in the current workshop."); return; }
  const s = j.sheet, closed = j.state === "Closed", active = j.state === "Reserved";
  const controls = active ? `<button data-action="cancel">Release sheet</button><button class="primary" data-action="finish">Close job</button>` : "";
  const w = j.turned ? j.part_h : j.part_w, h = j.turned ? j.part_w : j.part_h;
  const rows = Math.ceil(j.qty / j.cols);
  const block = dimensions(j.cols * (w+j.kerf)-j.kerf, rows * (h+j.kerf)-j.kerf);
  main.innerHTML = `<a class="breadcrumb" href="#jobs">${icon("back")} Job ledger</a>` +
    heading(esc(j.label), `${jid(j.id)} &nbsp; ${pill(j.state)} &nbsp; ${j.opened.slice(0,10)} · ${esc(s.material)}`, printButton + controls) +
    `<div class="feature detail"><div>
    <section class="board"><div class="between"><h2>${sid(s.id)} &nbsp; / &nbsp; Rack ${esc(s.rack)}</h2>
    <span class="eyebrow">${j.qty} × ${dimensions(w,h)} mm</span></div>${drawing(j)}</section>
    <section class="card pad"><h2>${closed ? "Returned material" : "Planned offcuts"}</h2>
    <p class="sub">${j.state === "Cancelled" ? "Plan withdrawn. Nothing was cut." :
      `${block} mm grid · ${j.split} first trim · ${count(j.cols,"column")} × ${count(rows,"row")} · ${j.turned ? "turned 90°" : "as drawn"}. Measurements start at the top left.`}</p>
    ${j.pieces.map(p => `<div class="piece"><b>${p.code}</b><span>${dimensions(p.width,p.height)} mm
      <small>Offset ${p.x}, ${p.y} mm</small></span><span>${cash(p.basis)}</span>
      <strong>${closed ? (p.child ? sid(p.child) : "Not kept") : "Planned"}</strong></div>`).join("") ||
      blank("No reusable rectangle meets the minimum size.")}</section></div>
    <section class="card pad costs"><h2>${closed ? "Plan and result" : "Job estimate"}</h2>
    <p class="sub">${j.minutes} min planned at ${cash(j.rate)}/hour${closed ? ` · ${j.actual_min} min worked` : ""}</p>
    ${table("Cost breakdown", ["Amount", "Plan", ...(closed ? ["Actual"] : [])],
      [["Net sale",j.quote,j.sale],["Material",j.charge,j.actual_charge],["Labour",j.plan_labour,j.actual_labour],
       ["Other",j.extras,j.actual_extra],["Cost",j.plan_cost,j.cost],["Contribution",j.plan_profit,j.profit]]
        .map(([name,plan,actual]) => [name,cash(plan), ...(closed ? [cash(actual)] : [])]))}
    <div class="floor${closed && j.variance < 0 ? " shortfall" : ""}"><span>${closed ? "Change vs plan" : `Target at ${j.margin}%`}</span>
      <strong>${cash(closed ? j.variance : j.floor)}</strong></div>
    <p class="sub">${closed ? `Closed ${j.finished.slice(0,10)}. ${rupees.format(j.waste)} mm² went to trim or loss.` :
      `If no offcut returns, the target price rises to ${cash(j.no_return_floor)}.`}</p>
    ${s.parent_job ? `<p>Cut from ${jobLink(s.parent_job)}, piece ${s.piece}.</p>` : ""}
    </section></div>`;
}

function reportView(key) {
  const report = desk.reports[key];
  const download = browserDemo ? `data:text/csv;base64,${report.csv}` : `/reports/${key}.csv`;
  main.innerHTML = heading("Reports", "All workshop records. Print a table or download its spreadsheet data.",
      `${printButton}<a class="btn primary" download="atlas-${key}.csv" href="${download}">${icon("download")} Download CSV</a>`) +
    `<div class="report-menu">${Object.entries(desk.reports).map(([slug, r], i) =>
      `<a href="#reports/${slug}" ${r === report ? 'aria-current="page"' : ""}><small>0${i+1}</small>${r.title}</a>`).join("")}</div>
    <section class="card report"><div class="pad"><div class="eyebrow">${report.kind} · ${count(report.rows.length,"row")}</div>
      <h2>${report.title}</h2><p>${report.note}</p></div>${table(report.title, report.columns,
        report.rows.map(row => row.map((v,i) => {
          if (report.columns[i] === "State") return pill(v);
          if (report.columns[i] === "Gap (INR)") return `<strong class="${v ? "negative" : "positive"}">${cash(v)}</strong>`;
          if (report.columns[i].endsWith("(INR)")) return `<span class="${v<0 ? "negative" : ""}">${cash(v)}</span>`;
          if (typeof v === "number") return rupees.format(v);
          return /^J-\d+$/.test(v) && ["Job","Parent","Next job"].includes(report.columns[i]) ? jobLink(+v.slice(2)) : esc(v);
        })), "No records yet for this report.")}</section>`;
}

function showModal(type) {
  const job = desk.jobs.find(j => j.id === +location.hash.split("/")[1]);
  let title, body, submit;
  if (type === "receive") {
    title = "Receive a sheet"; submit = "Add to stock";
    body = `<p>Record one rectangle at its full acquisition cost.</p>
      <label>Material and thickness<input required name="material" list="grades" maxlength="48" placeholder="Foam PVC / 5 mm"></label>
      <datalist id="grades">${[...new Set(desk.sheets.map(s => s.material))].map(m => `<option value="${esc(m)}"></option>`).join("")}</datalist>
      <div class="pair">${field("Width (mm)","width","",1,10000,1)}${field("Height (mm)","height","",1,10000,1)}
      ${field("Sheet cost (₹)","basis","",0.01)}<label>Rack<input required name="rack" maxlength="20" placeholder="A1"></label></div>`;
  } else if (type === "finish") {
    title = `Close ${jid(job.id)}`; submit = "Record result";
    body = `<p>${esc(job.label)}</p>${field("Net sale for the batch (₹)","sale",decimal(job.quote))}
      <div class="pair">${field("Actual minutes","actual_min",job.minutes,0,6000,1)}
      ${field("Other costs (₹)","actual_extra",decimal(job.extras))}</div>
      <h3>What went back to rack ${esc(job.sheet.rack)}?</h3>
      ${job.pieces.map(p => `<label class="check option"><input type="checkbox" name="keep" value="${p.code}">
        ${p.code} · ${dimensions(p.width,p.height)} mm <b>${cash(p.basis)}</b></label>`).join("") ||
          "<p>No pieces qualify for return.</p>"}
      <div class="return-check" role="status"></div>
      <p class="sub">Tick only intact pieces. Unticked value goes to job cost. Closing consumes the sheet and cannot be undone.</p>`;
  } else {
    title = `Release ${sid(job.sheet_id)}?`; submit = "Cancel reservation";
    body = `<p>Cancel ${jid(job.id)} only if no cut has been made. Its plan will stay in the job ledger. No sale or cost will be recorded.</p>`;
  }
  modal.innerHTML = `<div class="between"><h2 id="dialog-title">${title}</h2>
    <button class="icon" data-action="dismiss" aria-label="Close dialog">${icon("close")}</button></div>
    <div id="modal-error" role="alert" hidden></div><form data-form="${type}">${body}
    <div class="actions"><button type="button" data-action="dismiss">Back</button>
    <button class="primary">${submit}</button></div></form>`;
  if (type === "finish") {
    const form = modal.querySelector("form");
    const showReturnValue = () => {
      const kept = new FormData(form).getAll("keep");
      const value = sum(job.pieces.filter(p => kept.includes(p.code)), "basis");
      $(".return-check").innerHTML = costLine("Back to stock", value) + costLine("Material charged", job.sheet.basis - value);
    };
    form.addEventListener("change", showReturnValue);
    showReturnValue();
  }
  modal.showModal();
}

function render() {
  if (!desk) return;
  if (modal.open) modal.close();
  $("#error").hidden = true;
  preview = null;
  const [route, key] = location.hash.slice(1).split("/");
  const page = ["planner","jobs","stock","job","reports"].includes(route) ? route : "overview";
  document.querySelectorAll("nav a").forEach(a => {
    if (a.hash === `#${page === "job" ? "jobs" : page}`) a.setAttribute("aria-current","page");
    else a.removeAttribute("aria-current");
  });
  if (page === "planner") planner();
  else if (page === "reports") reportView(Object.hasOwn(desk.reports,key) ? key : "stock");
  else if (page === "job") jobDetail(desk.jobs.find(j => j.id === Number(key)));
  else if (page === "stock" || page === "jobs") listView(page === "stock");
  else overview();
  document.title = `${$("h1")?.textContent || "Workshop"} · Offcut Atlas`;
  window.scrollTo(0,0);
}

document.addEventListener("click", event => {
  if (event.target.closest(".skip")) {
    event.preventDefault();
    main.focus();
    return;
  }
  if (event.target.closest("#brief a")) brief.close();
  const button = event.target.closest("[data-action]");
  if (!button || pending) return;
  const action = button.dataset.action;
  if (action === "refresh") refresh().catch(showError);
  else if (action === "brief") brief.showModal();
  else if (action === "dismiss") button.closest("dialog").close();
  else if (action === "print") window.print();
  else if (action === "cycle") {
    bench++;
    $("#bench").innerHTML = benchCard(desk.jobs.filter(j => j.state === "Reserved").reverse());
    $('[data-action="cycle"]').focus({preventScroll:true});
  } else showModal(action);
});

document.addEventListener("submit", async event => {
  event.preventDefault();
  if (pending) return;
  const form = event.target, kind = form.dataset.form;
  const fields = new FormData(form);
  let data = Object.fromEntries(fields);
  $("#error").hidden = true;
  pending = true;
  const send = event.submitter;
  if (send) send.disabled = true;
  try {
    if (kind === "preview") {
      data.rotate = fields.has("rotate");
      const spec = form.querySelectorAll("input, select");
      spec.forEach(input => { input.disabled = true; });
      let result;
      try {
        result = await api(kind, data);
      } finally {
        spec.forEach(input => { input.disabled = false; });
      }
      if (!form.isConnected) return;
      preview = {spec:data, plans:result.plans};
      compare(0);
      if (innerWidth < 820) $("#comparison").scrollIntoView();
      return;
    }
    if (kind === "reserve") {
      data = {...preview.spec, sheet_id:preview.plans[+$("#choice").value].sheet.id, quote:data.quote};
    } else if (kind === "finish" || kind === "cancel") {
      data.job_id = +location.hash.split("/")[1];
      if (kind === "finish") data.keep = fields.getAll("keep");
    }
    const { id } = await api(kind, data);
    if (modal.open) modal.close();
    message({receive:`${sid(id)} added to stock`,reserve:`${jid(id)} reserved`,
      finish:`${jid(id)} closed`,cancel:"Sheet released"}[kind]);
    if (kind === "reserve") history.replaceState(null, "", `#job/${id}`);
    else if (kind === "receive" && location.hash !== "#planner") history.replaceState(null, "", "#stock");
    await refresh();
  } catch (error) {
    showError(error);
  } finally {
    pending = false;
    if (send) send.disabled = false;
  }
});

window.addEventListener("hashchange", () => {
  if (brief.open) brief.close();
  render();
});
refresh().catch(showError);
