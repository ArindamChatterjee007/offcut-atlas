import {api, browserDemo} from "./connection.js";
import {drawing, changeDrawing} from "./sheet.js";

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
  expand: "M6 18 18 6M7 6h11v11",
  search: "M18 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0M16 15l5 6",
  pie: "M10 3a9 9 0 1 0 11 11H10zM14 2v8h8a9 9 0 0 0-8-8Z",
  trail: "M7 8v8M7 11h6q4 0 4-4M4 5a3 3 0 1 0 6 0 3 3 0 1 0-6 0M4 19a3 3 0 1 0 6 0 3 3 0 1 0-6 0M14 5a3 3 0 1 0 6 0 3 3 0 1 0-6 0",
  balance: "M4 7h16M4 12h9M4 17h6M14 17l3 3 5-6",
  check: "M5 12l4 4L19 6",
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
  main.innerHTML = `<div class="board boot" role="status">
    <div class="brief-art" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></div>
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

function benchCard(queue) {
  if (!queue.length) {
    const available = desk.sheets.some(s => s.state === "Free");
    return `<div class="board vacant"><div class="eyebrow">On the bench</div>
      <div class="brief-art" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></div>
      <h2>The bench is clear.</h2><p>${available ? "Compare layouts to put a sheet on hold." : "Receive a sheet to start your first layout."}</p>
      ${available ? `<a class="btn" href="#planner">Open planner ${icon("arrow")}</a>` :
        `<button data-action="receive">Add first sheet ${icon("arrow")}</button>`}</div>`;
  }
  bench %= queue.length;
  const j = queue[bench];
  const position = `${bench+1} / ${queue.length}`;
  return `<div class="board"><div class="between bench-top">
    <span class="eyebrow">On the bench <b>${jid(j.id)}</b></span>
    ${queue.length > 1 ? `<div class="stepper"><button class="icon" data-action="previous" aria-label="Show previous reservation">${icon("back")}</button>
      <span>${position}</span><button class="icon" data-action="cycle" aria-label="Show next reservation">${icon("arrow")}</button></div>` : ""}</div>
    <h2><a href="#job/${j.id}">${esc(j.label)} ${icon("expand")}</a></h2>
    <p>${esc(j.sheet.material)} &nbsp; · &nbsp; ${sid(j.sheet_id)} &nbsp; · &nbsp; Rack ${esc(j.sheet.rack)} &nbsp; · &nbsp; ${count(j.qty,"part")}</p>
    ${drawing(j,true)}</div>`;
}

function earnings(closed, plan = false) {
  const actual = sum(closed, "profit"), estimated = sum(closed, "plan_profit");
  const diff = actual - estimated;
  const field = plan ? "plan_profit" : "profit";
  const result = plan ? estimated : actual, sales = sum(closed,plan ? "quote" : "sale");
  const margin = sales ? result / sales * 100 : null;
  const rate = margin === null ? "N/A" : rupees.format(margin) + "%";
  const shown = closed.slice(0, 4);
  const max = Math.max(1, ...shown.flatMap(j => [Math.abs(j.profit),Math.abs(j.plan_profit)]));
  return `<div class="between"><h2>Job contribution</h2>
    <a class="icon" aria-label="Open job profitability report" href="#reports/variance">${icon("arrow")}</a></div>
    <div class="outcome"><div><div class="big${result < 0 ? " negative" : ""}">${cash(result)}</div>
      <p class="${!plan && diff < 0 ? "negative" : "positive"}">${plan ? "Estimated at booking" : !closed.length ? "No closed jobs" :
        diff ? `${cash(Math.abs(diff))} ${diff < 0 ? "below" : "above"} plan` : "On plan"}</p></div>
      <div class="margin-ring"><svg viewBox="0 0 100 100" aria-hidden="true">
        <circle cx="50" cy="50" r="44"/><circle class="arc" cx="50" cy="50" r="44" pathLength="100"
          stroke-dasharray="${margin === null ? 0 : Math.min(100,Math.abs(margin))} 100"/></svg>
        <strong class="${margin < 0 ? "negative" : ""}">${rate}</strong><span>Margin</span></div></div>
    <div class="between earnings-tabs"><span>${count(closed.length,"closed job")}</span>
      <div class="toggle" role="group" aria-label="Contributions">
        <button data-action="actual" aria-pressed="${!plan}">Actual</button>
        <button data-action="planned" aria-pressed="${plan}">Plan</button></div></div>
    <div class="bars">${shown.map(j => `<a href="#job/${j.id}"><div class="between">
      <span>${esc(j.label.split(" / ")[0])}</span><strong class="${j[field] < 0 ? "negative" : ""}">${cash(j[field])}</strong></div>
      <meter class="${j[field] < 0 ? "loss" : ""}" aria-label="Contribution magnitude" min="0" max="${max}" value="${Math.abs(j[field])}"></meter></a>`).join("") ||
        blank("Close a job to compare its result with the quote.")}</div>
    <p class="sub">Latest four by booking. Totals include all closed jobs, before overheads and tax.</p>`;
}

function miniBars(values, label) {
  if (!values.length) return "";
  const data = values.slice(0,8).reverse();
  const peak = Math.max(...data, 1);
  return `<svg class="mini-bars" viewBox="0 0 80 38" aria-hidden="true"><title>${label} · latest ${data.length}</title>${data.map((value,i) => {
    const h = Math.round(value/peak*36);
    return `<rect x="${80-(data.length-i)*10}" y="${37-h}" width="7" height="${h}" rx="2"/>`;
  }).join("")}</svg>`;
}

function overview() {
  const free = desk.sheets.filter(s => s.state === "Free"), scraps = free.filter(s => s.parent_job);
  const closed = desk.jobs.filter(j => j.state === "Closed");
  const queue = desk.jobs.filter(j => j.state === "Reserved").reverse();
  const stats = [
    ["stock", "Free sheets", free.length, `${count(scraps.length,"offcut")} · ${count(free.length-scraps.length,"full sheet")}`,
      "stock/free", free.map(s => s.width*s.height), "Area by sheet"],
    ["jobs", "Reserved work", cash(sum(queue, "quote")), `${count(queue.length,"job")} · ${sum(queue,"minutes")} min`,
      "jobs/reserved", queue.map(j => j.quote).reverse(), "Quote by job"],
    ["planner", "Offcut value", cash(sum(scraps, "basis")), "Free pieces at book cost",
      "reports/trail", scraps.map(s => s.basis), "Book value by offcut"],
    ["trend", "Net sales", cash(sum(closed, "sale")), count(closed.length,"closed job"),
      "reports/variance", closed.map(j => j.sale), "Sale by job"]
  ];
  main.innerHTML = heading("Workshop overview", "From the first quote to the last offcut.", actions) +
    `<div class="feature"><div id="bench" aria-live="polite">${benchCard(queue)}</div>
       <section class="card earnings">${earnings(closed)}</section></div>
     <div class="stats">${stats.map(([symbol, label, value, note, route, bars, chart]) =>
      `<a class="card stat" href="#${route}"><div class="stat-label"><span class="badge">${icon(symbol)}</span>${label}${icon("expand")}</div>
        <div class="between"><strong>${value}</strong>${miniBars(bars,chart)}</div><p>${note}</p></a>`).join("")}</div>
     <section class="card"><div class="section-head"><h2>Recent jobs</h2><a href="#jobs">All jobs ${icon("arrow")}</a></div>
       ${jobTable(desk.jobs.slice(0,5))}</section>`;
}

function listView(stock, key) {
  const filters = stock ? ["On rack","Free","Held","Used","All"] : ["All","Reserved","Closed","Cancelled"];
  main.innerHTML = heading(stock ? "Sheet stock" : "Job ledger", stock
    ? "One record per physical rectangle. Returned pieces carry their original job number."
    : "Open a job to see its cutting plan, record the result or release the sheet.", actions) +
    `<section class="card"><div class="section-head filters">
      <select id="filter" aria-label="Filter by status">${filters.map(f => `<option ${f.toLowerCase() === key ? "selected" : ""}>${f}</option>`).join("")}</select>
      <span id="showing" role="status"></span>
      <div class="search-box">${icon("search")}<input id="search" type="search" aria-label="Search" placeholder="${stock ? "Sheet, material or rack" : "Job name or number"}"></div></div>
      <div id="results"></div></section>`;
  function filter() {
    const term = $("#search").value.trim().toLowerCase(), scope = $("#filter").value;
    const matches = (row, label) => (scope === "All" || row.state === scope ||
      (scope === "On rack" && row.state !== "Used")) && label.toLowerCase().includes(term);
    const found = stock ? desk.sheets.filter(s => matches(s, `${sid(s.id)} ${s.material} ${s.rack}`))
      : desk.jobs.filter(j => matches(j, `${jid(j.id)} ${j.label}`));
    $("#showing").textContent = count(found.length, stock ? "sheet" : "job");
    $("#results").innerHTML = stock ? table("Sheet inventory",
      ["Sheet","Material","Rack","Size (mm)","Origin","State","Book cost","Job"],
      found.map(s => [
        `<span class="stock-ref">${sheetIcon(s)}<b class="code">${sid(s.id)}</b></span>`, esc(s.material), esc(s.rack), dimensions(s.width,s.height),
        s.parent_job ? `${jobLink(s.parent_job)} / ${s.piece}` : "Intake", pill(s.state), cash(s.basis),
        s.claimed_by ? jobLink(s.claimed_by) : "—"
      ]), "No matching sheets. Receive a sheet or adjust the filter.")
      : jobTable(found);
  }

  function sheetIcon(sheet) {
    const scale = Math.min(26 / sheet.width, 20 / sheet.height);
    const w = sheet.width*scale, h = sheet.height*scale;
    return `<svg class="chip-sheet ${sheet.parent_job ? "scrap" : ""}" viewBox="0 0 30 24" aria-hidden="true">
      <rect x="${15-w/2}" y="${12-h/2}" width="${w}" height="${h}" rx="1.5"/></svg>`;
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
    <h2 class="step-title"><span>01</span> Cut specification</h2>
    <label>Job name<input required name="label" maxlength="64" placeholder="e.g. Fern Cafe / lunch menu" value="${desk.demo ? "Stationery shop / price signs" : ""}"></label>
    <label>Material<select name="material">${materials.map(m =>
      `<option ${desk.demo && m === "Foam PVC / 5 mm" ? "selected" : ""}>${esc(m)}</option>`).join("")}</select></label>
    <div class="pair">${field("Part width (mm)","part_w",290,1,10000,1)}${field("Part height (mm)","part_h",195,1,10000,1)}
      ${field("Quantity","qty",3,1,100,1)}${field("Kerf (mm)","kerf",2,0,20,1)}</div>
    <label class="check"><input type="checkbox" name="rotate" checked> Allow a 90° turn</label>
    <p class="sub">Kerf is the width lost to each cut. Disable rotation for fixed grain or print direction.</p>
    <h3 class="step-title"><span>02</span> Direct costs &amp; target</h3>
    <div class="pair">${field("Labour (min)","minutes",35,1,6000,1)}${field("Rate (₹/hour)","rate",360,0.01)}
      ${field("Other costs (₹)","extras",45)}${field("Margin (%)","margin",30,0,95,1)}</div>
    <button class="primary wide">Compare sheets ${icon("arrow")}</button></form>
    <div id="comparison" aria-live="polite"></div></div>`;
  const reset = () => {
    preview = null;
    $("#comparison").innerHTML = `<div class="card guide">
      <div class="board"><div class="between"><span class="eyebrow">Layout preview</span><span class="example">Illustration</span></div>
        <div class="sample-board" aria-hidden="true"><span>01</span><span>02</span><span>03</span><b>A</b><b>B</b></div></div>
      <div class="pad"><h2>What if the offcut never comes back?</h2>
        <div class="hint">${icon("planner")}<p><strong>Compare the fit.</strong> Check the plan for each available sheet. Only pieces at least ${desk.min_edge} mm on both edges qualify for reuse.</p></div>
        <div class="hint">${icon("trend")}<p><strong>Choose a price.</strong> Try the target with or without returns, or enter your own agreed total.</p></div>
        <div class="hint">${icon("stock")}<p><strong>Confirm the stock.</strong> Nothing leaves the free list until you reserve a sheet.</p></div></div></div>`;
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
    <div class="prices" role="group" aria-label="Set agreed total from a target">
      <button type="button" class="floor" data-quote="${p.floor}"><span>Target · ${spec.margin}% margin</span><strong>${cash(p.floor)}</strong>${icon("check")}</button>
      <button type="button" class="floor downside" data-quote="${p.no_return_floor}"><span>No returns · ${spec.margin}% margin</span><strong>${cash(p.no_return_floor)}</strong>${icon("check")}</button>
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
  const targets = document.querySelectorAll("[data-quote]");
  function showContribution() {
    const result = $("#price-check");
    const agreed = Math.round(price.valueAsNumber * 100);
    for (const target of targets) {
      target.setAttribute("aria-pressed", price.validity.valid && +target.dataset.quote === agreed);
    }
    if (!price.validity.valid) {
      result.textContent = "Enter a valid agreed price to see the contribution.";
      return;
    }
    const planned = agreed - p.plan_cost, downside = planned - p.recovery;
    result.innerHTML = `<span class="${agreed < p.floor ? "negative" : "positive"}">
      ${cash(planned)} planned contribution${agreed < p.floor ? " · Below target" : ""}</span>
      ${p.recovery ? `<span class="${downside < 0 ? "negative" : ""}">${cash(downside)} if none return</span>` : ""}`;
  }
  price.oninput = showContribution;
  for (const target of targets) {
    target.onclick = () => {
      price.value = decimal(+target.dataset.quote);
      showContribution();
    };
  }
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
  const symbols = {stock:"stock", queue:"jobs", variance:"trend", yield:"pie", trail:"trail", balance:"balance"};
  main.innerHTML = heading("Reports", "All workshop records. Print a table or download its spreadsheet data.",
      `${printButton}<a class="btn primary" download="atlas-${key}.csv" href="${download}">${icon("download")} Download CSV</a>`) +
    `<div class="report-menu">${Object.entries(desk.reports).map(([slug, r]) =>
      `<a href="#reports/${slug}" ${r === report ? 'aria-current="page"' : ""}>
        <small>${icon(symbols[slug])} ${count(r.rows.length,"row")}</small>${r.title}</a>`).join("")}</div>
    <section class="card report"><div class="pad"><div class="eyebrow">${report.kind} · ${count(report.rows.length,"row")}</div>
      <h2>${report.title}</h2><p>${report.note}</p>${icon(symbols[key])}</div>${table(report.title, report.columns,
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
    const split = $(".return-check");
    split.innerHTML = `<div class="return-values"></div><meter aria-label="Share of sheet value returned to stock"
      min="0" max="${job.sheet.basis || 1}" value="0"></meter>`;
    const showReturnValue = () => {
      const kept = new FormData(form).getAll("keep");
      const value = sum(job.pieces.filter(p => kept.includes(p.code)), "basis");
      split.querySelector(".return-values").innerHTML = costLine("Back to stock", value) + costLine("Material charged", job.sheet.basis - value);
      split.querySelector("meter").value = value;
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
  main.dataset.page = page;
  document.querySelectorAll("nav a").forEach(a => {
    if (a.hash === `#${page === "job" ? "jobs" : page}`) a.setAttribute("aria-current","page");
    else a.removeAttribute("aria-current");
  });
  if (page === "planner") planner();
  else if (page === "reports") reportView(Object.hasOwn(desk.reports,key) ? key : "stock");
  else if (page === "job") jobDetail(desk.jobs.find(j => j.id === Number(key)));
  else if (page === "stock" || page === "jobs") listView(page === "stock",key);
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
  const mapControl = event.target.closest(".map-tools button");
  if (mapControl) {
    changeDrawing(mapControl);
    return;
  }
  const button = event.target.closest("[data-action]");
  if (!button || pending) return;
  const action = button.dataset.action;
  if (action === "refresh") refresh().catch(showError);
  else if (action === "motion") {
    const paused = document.documentElement.classList.toggle("quiet");
    button.setAttribute("aria-pressed", !paused);
    button.title = paused ? "Turn on animations" : "Turn off animations";
  } else if (action === "brief") brief.showModal();
  else if (action === "dismiss") button.closest("dialog").close();
  else if (action === "print") window.print();
  else if (action === "cycle" || action === "previous") {
    const queue = desk.jobs.filter(j => j.state === "Reserved").reverse();
    bench += action === "cycle" ? 1 : queue.length-1;
    $("#bench").innerHTML = benchCard(queue);
    $(`[data-action="${action}"]`).focus({preventScroll:true});
  } else if (action === "actual" || action === "planned") {
    $(".earnings").innerHTML = earnings(desk.jobs.filter(j => j.state === "Closed"), action === "planned");
    $(`[data-action="${action}"]`).focus({preventScroll:true});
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
      $("#choice")?.focus({preventScroll:true});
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
