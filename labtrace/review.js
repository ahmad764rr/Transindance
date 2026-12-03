"use strict";

const reviewDialog = $("#review-dialog");
const reviewContent = $("#review-content");
const reviewPath = () => "/api/workspaces/" + state.workspace.id + "/review";
const getReview = () => api(reviewPath());
const saveReview = data => api(reviewPath(), "POST", data);

function showReview(title) {
  $("#review-title").textContent = title;
  reviewContent.replaceChildren();
  if (!reviewDialog.open) reviewDialog.showModal();
  reviewDialog.scrollTop = 0;
}

function labeled(parent, title, node) {
  const label = element("label", title);
  label.append(node);
  parent.append(label);
  return node;
}

function input(parent, label, type = "text") {
  const control = element("input");
  control.type = type;
  return labeled(parent, label, control);
}

function select(parent, title, options, value) {
  const control = labeled(parent, title, element("select"));
  control.setAttribute("aria-label", title);
  for (const [text, key] of options) control.add(new Option(text, key));
  if (value !== undefined) control.value = value;
  return control;
}

function taskButton(parent, label, task) {
  const message = element("p", "", "form-error");
  message.setAttribute("role", "alert");
  const control = button(label, "secondary", async () => {
    control.disabled = true;
    message.textContent = "";
    try { await task(); }
    catch (error) { message.textContent = error.message; }
    finally { control.disabled = false; }
  });
  parent.append(control, message);
  return control;
}

function parseCsv(text) {
  text = text.replace(/^\uFEFF/, "");
  const rows = [];
  let row = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === '"' && (quoted || !cell)) {
      if (quoted && text[i + 1] === '"') { cell += '"'; i++; }
      else quoted = !quoted;
    } else if (quoted) cell += char;
    else if (char === "," || char === "\n" || char === "\r") {
      row.push(cell);
      cell = "";
      if (char !== ",") {
        rows.push(row); row = [];
        if (char === "\r" && text[i + 1] === "\n") i++;
      }
    } else cell += char;
  }
  if (quoted) throw new Error("The CSV contains an unclosed quoted cell.");
  if (row.length || cell) rows.push([...row, cell]);
  const [columns, ...values] = rows;
  if (!columns?.length) throw new Error("This CSV is empty.");
  return { columns, rows: values.filter(value => value.some(cell => cell.trim())) };
}

async function readCsv(file) {
  const response = await fetch(attachmentUrl(file));
  if (!response.ok) throw new Error("Could not open " + file.name + ".");
  return parseCsv(await response.text());
}

function csvTable(data) {
  const region = element("div", undefined, "csv-scroll");
  region.tabIndex = 0;
  region.setAttribute("aria-label", "First 25 CSV rows");
  const table = element("table");
  table.append(element("caption", data.rows.length + " rows · showing up to 25"));
  const header = table.createTHead().insertRow();
  data.columns.forEach(name => header.append(element("th", name)));
  const body = table.createTBody();
  for (const values of data.rows.slice(0, 25)) {
    const row = body.insertRow();
    data.columns.forEach((_, index) => row.insertCell().textContent = values[index] ?? "");
  }
  region.append(table);
  return region;
}

function plotControls(parent, datasets, onAxes) {
  const options = datasets[0].data.columns.filter(name => name && datasets.every(d => d.data.columns.includes(name)))
    .map(name => [name, name]);
  if (options.length < 2) {
    parent.append(element("p", "Select CSVs with at least two matching column names to plot together.", "hint"));
    return;
  }
  const settings = element("div", undefined, "form-row");
  const x = select(settings, "Horizontal axis", options);
  const y = select(settings, "Vertical axis", options, options[1][1]);
  const output = element("div");
  const colors = ["#075f62", "#9e4017", "#533780", "#305374"];
  function draw() {
    output.replaceChildren();
    const series = datasets.map(({name, data}, index) => {
      const xIndex = data.columns.indexOf(x.value);
      const yIndex = data.columns.indexOf(y.value);
      const points = data.rows.flatMap(row => {
        const a = row[xIndex]?.trim(), b = row[yIndex]?.trim();
        return a && b && Number.isFinite(Number(a)) && Number.isFinite(Number(b)) ? [[Number(a), Number(b)]] : [];
      });
      return {name, points, color: colors[index]};
    });
    if (series.some(item => item.points.length < 2)) {
      output.append(element("p", "Choose columns with at least two numeric rows in each CSV.", "hint"));
      return;
    }
    const bounds = [Infinity, -Infinity, Infinity, -Infinity];
    for (const item of series) for (const [a,b] of item.points) {
      bounds[0] = Math.min(bounds[0], a); bounds[1] = Math.max(bounds[1], a);
      bounds[2] = Math.min(bounds[2], b); bounds[3] = Math.max(bounds[3], b);
    }
    const [minX,maxX,minY,maxY] = bounds;
    const canvas = element("canvas", undefined, "trace-chart");
    canvas.width = 720; canvas.height = 340;
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", y.value + " versus " + x.value + " for " + series.map(d => d.name).join(" and "));
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, 720, 340);
    const tick = value => Number(value.toPrecision(4)).toString();
    ctx.font = "14px system-ui"; ctx.strokeStyle = "#dfe8e4"; ctx.fillStyle = "#223b36";
    for (let step = 0; step <= 5; step++) {
      const px = 76 + step * 120, py = 282 - step * 50;
      ctx.beginPath(); ctx.moveTo(76,py); ctx.lineTo(676,py); ctx.moveTo(px,32); ctx.lineTo(px,282); ctx.stroke();
      ctx.fillText(tick(minY + (maxY-minY)*step/5), 8, py+4);
      ctx.fillText(tick(minX + (maxX-minX)*step/5), px-12, 303);
    }
    ctx.fillText(x.value, 310, 329);
    ctx.fillText(y.value, 76, 21);
    for (const {points,color} of series) {
      ctx.strokeStyle = color; ctx.lineWidth = 2.5; ctx.beginPath();
      points.forEach(([a,b], index) => {
        const px = 76 + 600 * ((a-minX)/(maxX-minX || 1));
        const py = 282 - 250 * ((b-minY)/(maxY-minY || 1));
        if (index) ctx.lineTo(px,py); else ctx.moveTo(px,py);
      });
      ctx.stroke();
    }
    const labels = ["Teal", "Rust", "Purple", "Blue"];
    output.append(canvas, element("p", series.map((item,i) => labels[i] + ": " + item.name + " · " + item.points.length + " points").join(" | "), "hint"));
    onAxes?.(x.value, y.value);
  }
  x.onchange = y.onchange = draw;
  parent.append(settings, output);
  draw();
}

function openCsv(file) {
  showReview(file.name);
  const content = element("div", undefined, "detail-section");
  content.textContent = "Loading CSV…";
  reviewContent.append(content);
  readCsv(file).then(data => {
    content.replaceChildren();
    plotControls(content, [{name:file.name, data}]);
    content.append(csvTable(data));
  }).catch(error => { content.textContent = error.message; });
}

function csvFiles(record, revision) {
  return record.attachments.filter(file => attachmentAvailable(file,revision) && /\.csv$/i.test(file.name))
    .map(file => ({...file,asOf:revision}));
}

function stepMetrics(data) {
  const columns = ["time_s","speed_rpm","setpoint_rpm"].map(name => data.columns.indexOf(name));
  if (columns.includes(-1) || data.rows.length < 3) return null;
  const rows = data.rows.map(row => columns.map(index => row[index]?.trim() ? Number(row[index]) : NaN));
  const [start,initial,target] = rows[0];
  const step = target - initial;
  if (!Number.isFinite(step) || !step || rows.some(([time,speed,setpoint], index) => !Number.isFinite(time) ||
      !Number.isFinite(speed) || setpoint !== target || (index && time <= rows[index-1][0]))) return null;
  const tolerance = Math.abs(step) * .02;
  let overshoot = 0;
  let lastOutside = -1;
  rows.forEach(([,speed], index) => {
    overshoot = Math.max(overshoot, 100 * (speed-target)/step);
    if (Math.abs(speed-target) > tolerance) lastOutside = index;
  });
  const settled = rows[lastOutside+1];
  return {
    overshoot: overshoot.toFixed(1) + "%",
    settling: settled ? (settled[0]-start).toFixed(2) + " s" : "Outside band at the end",
  };
}

function showStepMetrics(parent, datasets) {
  const metrics = datasets.map(item => stepMetrics(item.data));
  if (metrics.some(value => !value)) return;
  const section = element("section", undefined, "compare-grid");
  for (const [index, item] of metrics.entries()) {
    const card = element("article", undefined, "experiment-card");
    card.append(element("h4", datasets[index].name),
      element("p", "Sampled overshoot · " + item.overshoot),
      element("p", "Sampled 2% settling time · " + item.settling));
    section.append(card);
  }
  parent.append(section, element("p", "Computed from the selected speed CSVs using the first sample as the starting speed and the constant setpoint as the target.", "hint"));
}

function numericTrace(data, x, y) {
  const a = data.columns.indexOf(x), b = data.columns.indexOf(y);
  const points = new Map();
  for (const row of data.rows) {
    if (!row[a]?.trim() || !row[b]?.trim()) continue;
    const domain = Number(row[a]), value = Number(row[b]);
    if (!Number.isFinite(domain) || !Number.isFinite(value)) continue;
    if (points.has(domain)) return null;
    points.set(domain,value);
  }
  return points;
}

function residualPlot(parent, datasets, x, y, agreedTolerance) {
  parent.replaceChildren(element("h3","Difference at matching samples"),
    element("p","Second run minus first run, at identical horizontal-axis values.", "hint"));
  const traces = datasets.map(item => numericTrace(item.data,x,y));
  const rows = traces.every(Boolean) ? [...traces[0]].filter(([key]) => traces[1].has(key))
    .map(([key,value]) => [key,traces[1].get(key)-value]).sort((a,b) => a[0]-b[0]) : [];
  if (rows.length < 2) {
    parent.append(element("p","Choose two columns with at least two shared horizontal-axis values and no duplicate values in either run.","hint"));
    return;
  }
  const tolerance = input(parent,"Absolute tolerance (in vertical-axis units)","number");
  tolerance.min = "0"; tolerance.step = "any";
  tolerance.value = agreedTolerance || "";
  const output = element("div");
  parent.append(output);
  function draw() {
    const limit = tolerance.value === "" ? null : Number(tolerance.value);
    const max = rows.reduce((result,[,value]) => Math.max(result,Math.abs(value)),0);
    output.replaceChildren(element("p","Maximum absolute difference: " + Number(max.toPrecision(5))));
    const data = (name, values) => ({name, data:{columns:[x,"difference"], rows:values.map(row => row.map(String))}});
    const series = [data("Second minus first",rows)];
    if (limit !== null && Number.isFinite(limit) && limit >= 0) {
      const outside = rows.filter(([,value]) => Math.abs(value) > limit + 1e-12).length;
      output.append(element("p",outside + " of " + rows.length + " matched samples outside tolerance."));
      series.push(data("Upper tolerance",rows.map(([key]) => [key,limit])),data("Lower tolerance",rows.map(([key]) => [key,-limit])));
    }
    plotControls(output,series);
  }
  tolerance.onchange = draw;
  draw();
}

function repeatComparison(parent, options, index, defaultBaseline, saved) {
  const section = element("details",undefined,"advanced");
  section.append(element("summary","Repeated runs vs baseline"));
  const baseline = select(section,"Baseline revision",options,defaultBaseline);
  const previous = select(section,"Saved repeat comparisons",[["Choose a comparison",""],...saved.map(item => [item.name,item.id])]);
  const repeats = select(section,"Repeated run revisions",options);
  repeats.multiple = true;
  for (const option of repeats.options) option.selected = false;
  const picker = revisionPicker(repeats);
  const name = input(section,"Repeat comparison name");
  const interpretation = labeled(section,"Repeat interpretation",element("textarea"));
  const question = labeled(section,"Repeat open question",element("textarea"));
  const output = element("div");
  const compare = taskButton(section,"Compare repeatability",async () => {
    const selected = [...repeats.selectedOptions].map(option => index.get(option.value));
    const base = index.get(baseline.value);
    const ids = new Set([base.id,...selected.map(item => item.id)]);
    if (selected.length < 2 || selected.length > 8 || ids.size !== selected.length+1) {
      throw new Error("Select a separate baseline and two to eight different repeat records.");
    }
    const records = [base,...selected];
    const datasets = await Promise.all(records.map(async item => {
      const full = await api("/api/experiments/" + item.id);
      const file = csvFiles(full,item.revision)[0];
      if (!file) throw new Error(item.title + " needs a measurement CSV.");
      return {name:item.title + " · " + file.name,data:await readCsv(file)};
    }));
    const common = datasets[0].data.columns.filter(name => datasets.every(item => item.data.columns.includes(name)));
    if (common.length < 2) throw new Error("Use CSVs that share at least two column names.");
    output.replaceChildren(element("p","Uses the first CSV attached to each selected revision.","hint"));
    const stats = element("div");
    output.append(stats);
    plotControls(output,datasets.slice(0,1),(x,y) => {
      const traces = datasets.map(item => numericTrace(item.data,x,y));
      stats.replaceChildren();
      const rows = traces.every(Boolean) ? [...traces[0]].filter(([key]) => traces.slice(1).every(trace => trace.has(key))).sort((a,b) => a[0]-b[0]) : [];
      if (rows.length < 2) {
        stats.append(element("p","Too few shared samples on these axes.","hint"));
        return;
      }
      const ranges = rows.map(([key,value]) => {
        const values = traces.slice(1).map(trace => trace.get(key));
        return {key,value,min:Math.min(...values),max:Math.max(...values),mean:values.reduce((total,v) => total+v,0)/values.length};
      });
      const columns = [x,y];
      const summary = ["value","mean","min","max"].map((field,i) => ({
        name:["Matched baseline","Repeat mean","Repeat minimum","Repeat maximum"][i],
        data:{columns,rows:ranges.map(row => [String(row.key),String(row[field])])},
      }));
      const spread = ranges.reduce((max,row) => Math.max(max,row.max-row.min),0);
      stats.append(element("p",rows.length + " matched samples across " + selected.length + " repeats. Maximum repeat spread: " +
        Number(spread.toPrecision(5)) + " in " + y + " units."));
      plotControls(stats,summary);
    });
  });
  previous.onchange = () => {
    const item = saved.find(entry => entry.id === Number(previous.value));
    if (!item) return;
    baseline.value = item.left;
    for (const option of repeats.options) option.selected = item.repeats.includes(option.value);
    picker.querySelector("input").dispatchEvent(new Event("input"));
    name.value = item.name;
    interpretation.value = item.interpretation || "";
    question.value = item.question || "";
    compare.click();
  };
  taskButton(section,"Save repeat comparison",async () => {
    const data = {kind:"repeat-comparison",name:name.value,left:baseline.value,
      repeats:[...repeats.selectedOptions].map(option => option.value),interpretation:interpretation.value,question:question.value};
    const created = await saveReview(data);
    saved.push({...data,id:created.id});
    previous.add(new Option(data.name,created.id));
    previous.value = created.id;
    previous.onchange();
  });
  section.append(output);
  parent.append(section);
}

async function comparison(parent, left, right, tolerance = "") {
  if (!left || !right || left.id === right.id) throw new Error("Choose two different records.");
  const records = [left, right];
  const full = await Promise.all(records.map(item => api("/api/experiments/" + item.id)));
  const grid = element("div", undefined, "compare-grid");
  const selectors = records.map((item, i) => {
    const panel = element("article", undefined, "experiment-card");
    panel.append(element("h3", item.title), element("p", showDate(item.performed_on) + " · Revision " + item.revision, "hint"));
    for (const [label, key] of [["Method","method"],["Setup and settings","context"],["Equipment","assets"],["Results","results"]]) {
      if (item[key]) panel.append(detailSection(label, item[key]));
    }
    if (item.latex) panel.append(mathPaper(item.latex));
    const photos = full[i].attachments.filter(file => file.photo_type && attachmentAvailable(file,item.revision))
      .map(file => ({...file,asOf:item.revision}));
    if (photos.length) panel.append(photoGallery(photos));
    const files = csvFiles(full[i], item.revision);
    grid.append(panel);
    return files.length ? select(panel, "CSV for overlay", files.map(file => [file.name,file.id])) : null;
  });
  const chart = element("div", undefined, "detail-section");
  chart.append(element("h3","Measurement overlay"));
  const graph = element("div");
  chart.append(graph);
  parent.replaceChildren(grid, chart);
  let generation = 0;
  async function refresh() {
    const request = ++generation;
    graph.textContent = "Loading measurements…";
    try {
      const datasets = await Promise.all(selectors.map((control,i) => {
        const id = Number(control.value);
        return readCsv({...full[i].attachments.find(file => file.id === id),asOf:records[i].revision})
          .then(data => ({name:records[i].title, data}));
      }));
      if (request !== generation) return;
      graph.replaceChildren();
      showStepMetrics(graph, datasets);
      const residual = element("details",undefined,"advanced");
      const difference = element("div");
      residual.append(element("summary","Residuals and tolerance"),difference);
      plotControls(graph, datasets,(x,y) => residualPlot(difference,datasets,x,y,tolerance));
      graph.append(residual);
      for (const dataset of datasets) {
        const details = element("details");
        details.append(element("summary", dataset.name + " data table"), csvTable(dataset.data));
        graph.append(details);
      }
    } catch (error) { if (request === generation) graph.textContent = error.message; }
  }
  if (selectors.every(Boolean)) {
    selectors.forEach(control => control.onchange = refresh);
    await refresh();
  } else if (left.latex && right.latex) {
    chart.replaceChildren(element("h3","Derivation comparison"),element("p","Review both mathematical documents and their assumptions side by side.","hint"));
    const changed = ["problem","context","method","results","latex"].filter(key => (left[key] || "") !== (right[key] || ""));
    for (const key of changed) chart.append(element("p",({problem:"Question",context:"Assumptions",method:"Approach",results:"Conclusion",latex:"Equation source"})[key] + " differs."));
  } else graph.textContent = "Attach a CSV to both selected revisions to see an overlay.";
}

$("#compare-open").onclick = async () => {
  showReview("Compare runs");
  const host = element("section", undefined, "detail-section");
  reviewContent.append(host);
  try {
    const [research, entries] = await Promise.all([api(researchRoute()),getReview()]);
    const index = new Map(research.records.map(record => [refOf(record),record]));
    if (new Set(research.records.map(record => record.id)).size < 2) {
      host.textContent = "Add two records to this workspace to start a comparison.";
      return;
    }
    const saved = entries.filter(entry => entry.kind === "comparison");
    const pickSaved = select(host, "Saved comparisons", [["Choose a saved comparison", ""], ...saved.map(entry => [entry.name,entry.id])], saved[0]?.id);
    const options = research.records.map(item => [recordLabel(item),refOf(item)]);
    const left = select(host, "First run", options);
    const right = select(host, "Second run", options, options.find(([,ref]) => index.get(ref).id !== index.get(left.value).id)[1]);
    const result = element("section", undefined, "comparison-result");
    reviewContent.append(result);
    const render = () => comparison(result, index.get(left.value), index.get(right.value),tolerance.value);
    function load(entry) {
      left.value = entry.left; right.value = entry.right;
      tolerance.value = entry.tolerance || "";
      return render();
    }
    pickSaved.onchange = () => {
      const entry = saved.find(item => item.id === Number(pickSaved.value));
      if (entry) load(entry).catch(error => { result.textContent = error.message; });
    };
    taskButton(host, "Compare selected runs", render);
    const name = input(host, "Name for saved comparison");
    const tolerance = input(host,"Saved absolute tolerance (optional)","number");
    tolerance.min = "0"; tolerance.step = "any";
    const interpretation = labeled(host, "Interpretation (optional)", element("textarea"));
    const question = labeled(host, "Open question (optional)", element("textarea"));
    interpretation.maxLength = 2000;
    question.maxLength = 1000;
    taskButton(host, "Save comparison", async () => {
      const values = {kind:"comparison", name:name.value, left:left.value, right:right.value,
        interpretation:interpretation.value, question:question.value,tolerance:tolerance.value};
      const response = await saveReview(values);
      const latest = {...values,id:response.id};
      if (!saved.some(entry => entry.id === latest.id)) {
        saved.unshift(latest); pickSaved.add(new Option(latest.name,latest.id));
      }
      pickSaved.value = latest.id;
      await load(latest);
    });
    pickSaved.addEventListener("change", fillNotes);
    function fillNotes() {
      const entry = saved.find(item => item.id === Number(pickSaved.value));
      name.value = entry?.name || "";
      interpretation.value = entry?.interpretation || "";
      question.value = entry?.question || "";
    }
    fillNotes();
    repeatComparison(reviewContent,options,index,saved[0]?.left || left.value,entries.filter(entry => entry.kind === "repeat-comparison"));
    if (saved.length) await load(saved[0]);
  } catch (error) { host.append(element("p",error.message,"form-error")); }
};

$("#overview-open").onclick = async () => {
  showReview("Project overview");
  const content = element("div", undefined, "detail-section");
  reviewContent.append(content);
  try {
    const [data, entries] = await Promise.all([api(researchRoute()),getReview()]);
    const current = data.records.filter(record => record.current === record.revision);
    const projects = Array.from(new Set(current.map(record => record.project)));
    if (!projects.length) content.textContent = "Add a record to start a project.";
    for (const project of projects) {
      const group = element("section", undefined, "detail-section");
      group.append(element("h3", project));
      const records = current.filter(record => record.project === project);
      const decision = records.find(record => record.kind === "Decision");
      group.append(detailSection("Research question",(decision || records[0]).problem));
      if (decision) group.append(detailSection("Current recorded decision", decision.results));
      for (const record of records.filter(record => ["Decision","Derivation","Proof","Math notes"].includes(record.kind))) {
        group.append(button(record.kind + " · " + record.title, "secondary", () => {
          reviewDialog.close();
          openDetail(record.id).catch(notify);
        }));
      }
      const ids = new Set(records.map(record => record.id));
      for (const item of entries.filter(entry => entry.kind === "comparison" && ids.has(Number(entry.left.split("@")[0])) && entry.question)) {
        group.append(detailSection(item.name + " · Open question", item.question));
      }
      for (const task of data.handoffs.filter(task => !task.answer && ids.has(task.source))) {
        const assignee = data.members.find(member => member.id === task.assignee);
        group.append(detailSection("Next action · " + (assignee?.name || "Workspace member"), task.question));
      }
      content.append(group);
    }
  } catch (error) { content.textContent = error.message; }
};

async function openPhotoNotes(photo, fromReview = reviewDialog.open) {
  const entries = await getReview();
  showReview(photo.caption || photo.name);
  if (fromReview) reviewContent.append(button("Back to comparisons", "plain", () => $("#compare-open").click()));
  const annotations = entries.filter(entry => entry.kind === "annotation" && entry.attachment === photo.id).reverse();
  const visual = element("div", undefined, "annotated-photo");
  const image = element("img");
  image.alt = photo.caption || photo.name;
  image.src = attachmentUrl(photo,true);
  visual.append(image);
  const list = element("section", undefined, "detail-section");
  list.append(element("h3", "Photo annotations"));
  reviewContent.append(visual, list);
  for (const [index, annotation] of annotations.entries()) {
    const row = element("article", undefined, "photo-thread");
    const marker = button(String(index + 1), "photo-marker", () => row.focus());
    marker.setAttribute("aria-label", "Go to annotation " + (index + 1));
    marker.style.left = annotation.x + "%";
    marker.style.top = annotation.y + "%";
    visual.append(marker);
    row.tabIndex = -1;
    row.append(element("h4", (index + 1) + " · " + annotation.author),
      element("p", "Position " + annotation.x + "% across, " + annotation.y + "% down", "hint"),
      element("p", annotation.note, "record-text"));
    for (const reply of entries.filter(entry => entry.kind === "reply" && entry.annotation === annotation.id).reverse()) {
      row.append(element("p", reply.author + " · " + reply.note, "record-text"));
    }
    const text = input(row, "Reply to annotation " + (index + 1));
    taskButton(row, "Post reply", async () => {
      await saveReview({kind:"reply", annotation:annotation.id, note:text.value});
      await openPhotoNotes(photo, fromReview);
    });
    list.append(row);
  }
  const add = element("section", undefined, "detail-section");
  add.append(element("h3", "Add annotation"), element("p", "Click the photo to set a position, or enter percentages below.", "hint"));
  const coordinates = element("div", undefined, "form-row");
  const x = input(coordinates, "Across (%)", "number");
  const y = input(coordinates, "Down (%)", "number");
  for (const control of [x,y]) { control.min = 0; control.max = 100; control.value = 50; }
  add.append(coordinates);
  image.onclick = event => {
    const bounds = image.getBoundingClientRect();
    x.value = Math.round(100 * (event.clientX-bounds.left)/bounds.width);
    y.value = Math.round(100 * (event.clientY-bounds.top)/bounds.height);
  };
  const note = labeled(add, "What should your teammate notice?", element("textarea"));
  note.maxLength = 1000;
  taskButton(add, "Save annotation", async () => {
    if (!x.value || !y.value || !x.checkValidity() || !y.checkValidity()) throw new Error("Enter a position from 0 to 100.");
    await saveReview({kind:"annotation", attachment:photo.id, x:Number(x.value), y:Number(y.value), note:note.value});
    await openPhotoNotes(photo, fromReview);
  });
  reviewContent.append(add);
}

async function openInbox(filter = "open") {
  showReview("My handoffs");
  const data = await api(researchRoute());
  const index = new Map(data.records.map(record => [refOf(record),record]));
  const view = select(reviewContent, "Show requests", [["Waiting on me","open"],["Answered","done"],["All assigned to me","all"]], filter);
  const list = element("div", undefined, "detail-section");
  reviewContent.append(list);
  function render() {
    list.replaceChildren();
    const assigned = data.handoffs.filter(task => task.assignee === state.user.id &&
      (view.value === "all" || (view.value === "done") === Boolean(task.answer)));
    if (!assigned.length) list.append(element("p", "No requests in this view.", "hint"));
    for (const task of assigned) {
      const source = index.get(task.source + "@" + task.source_revision);
      const card = element("article", undefined, "experiment-card");
      card.append(element("h3", task.question), element("p", source.title + " · source revision " + source.revision, "hint"),
        detailSection("Source results", source.results));
      const link = element("a", "Open source record");
      link.href = "/#run-" + source.id;
      link.onclick = event => {
        event.preventDefault();
        reviewDialog.close();
        openDetail(source.id).catch(notify);
      };
      card.append(link);
      if (task.answer) {
        const answer = index.get(task.answer + "@" + task.answer_revision);
        card.append(detailSection("Answer · " + answer.title, answer.results));
      } else {
        const options = data.records.filter(item => item.id !== source.id).map(item => [recordLabel(item),refOf(item)]);
        const output = select(card, "Answer with a record", [["Choose an output", ""], ...options]);
        taskButton(card, "Submit answer", async () => {
          await api(researchRoute(), "POST", {action:"answer", request:String(task.id), refs:[output.value]});
          await openInbox("done");
        });
      }
      list.append(card);
    }
  }
  view.onchange = render;
  render();
}
$("#team-open").onclick = async () => {
  showReview("Team");
  try {
    const [data, entries] = await Promise.all([api(researchRoute()),getReview()]);
    const open = entries.filter(entry => entry.kind === "math-review" && !entries.some(reply =>
      reply.kind === "math-response" && reply.request === entry.id && reply.status !== "Comment"));
    const people = new Map(data.members.map(member => [member.id,member.name]));
    const records = new Map(data.records.map(record => [refOf(record),record]));
    const changes = (data.dependency_changes || []).filter(change => !change.review);
    const actions = element("div",undefined,"workspace-review");
    actions.append(button("My handoffs","secondary", () => openInbox().catch(notify)),
      button("Review inbox","secondary", () => openMathReviews().catch(notify)));
    if (changes.length && typeof openDependencyReviews === "function") actions.append(button("Changes to review (" + changes.length + ")",
      "secondary", () => openDependencyReviews().catch(notify)));
    reviewContent.append(actions);
    const awaiting = [...open,...data.handoffs.filter(item => !item.answer)];
    for (const own of [true,false]) {
      const section = element("section",undefined,"detail-section");
      section.append(element("h3",own ? "Assigned to me" : "Waiting for teammates"));
      const tasks = awaiting.filter(item => (item.assignee === state.user.id) === own);
      if (!tasks.length) section.append(element("p",own ? "You’re up to date." : "No open requests for teammates.","hint"));
      for (const item of tasks) {
        const record = records.get(item.record || item.source + "@" + item.source_revision);
        const card = element("article",undefined,"team-task");
        card.append(element("h4",item.kind === "math-review" ? "Review" : "Handoff"),
          element("p",item.note || item.question,"record-text"),
          element("p",[record?.title, people.get(item.assignee)].filter(Boolean).join(" · "),"hint"));
        if (item.kind === "math-review" && record && typeof openMathReviews === "function") {
          card.append(button("Open review","secondary", () => openMathReviews(record.id,record.revision).catch(notify)));
        } else if (own) card.append(button("View my handoffs","secondary", () => openInbox().catch(notify)));
        else if (record) card.append(button("Open source record","secondary", () => {
          reviewDialog.close();
          openDetail(record.id).catch(notify);
        }));
        section.append(card);
      }
      reviewContent.append(section);
    }
  } catch (error) { reviewContent.textContent = error.message; }
};

async function openEquipment(preferred) {
  showReview("Equipment log");
  const [data, entries] = await Promise.all([api(researchRoute()),getReview()]);
  const events = entries.filter(item => item.kind === "equipment");
  const assetsFor = record => (record.assets || "").split(/\r?\n/).map(name => name.trim()).filter(Boolean);
  const assets = Array.from(new Set([...events.map(item => item.asset), ...data.records.flatMap(assetsFor)])).sort();
  const search = select(reviewContent, "Equipment or specimen", [["Choose an item",""], ...assets.map(name => [name,name])], preferred || assets[0] || "");
  const results = element("section", undefined, "detail-section");
  reviewContent.append(results);
  function render() {
    results.replaceChildren();
    if (!search.value) results.append(element("p", "Choose an item or add its first log entry below.", "hint"));
    for (const event of events.filter(item => item.asset === search.value).sort((a,b) => b.date.localeCompare(a.date))) {
      results.append(detailSection(event.event + " · " + showDate(event.date), event.note + "\n" + event.author));
    }
    const linked = data.records.filter(item => assetsFor(item).includes(search.value));
    for (const item of linked) {
      const link = button(recordLabel(item), "plain", () => {
        reviewDialog.close();
        showLibrary(item.id).catch(notify);
      });
      const row = element("div", undefined, "file-row");
      row.append(link, element("span", showDate(item.performed_on)));
      results.append(row);
    }
  }
  const editor = element("section", undefined, "detail-section");
  editor.append(element("h3","Add equipment event"));
  const asset = input(editor,"Equipment or specimen ID");
  const date = input(editor,"Event date","date");
  const event = select(editor,"Event type",["Calibration","Issue","Maintenance","Note"].map(name => [name,name]));
  const note = labeled(editor,"Details",element("textarea"));
  date.value = dateString(new Date());
  search.onchange = () => { asset.value = search.value; render(); };
  search.onchange();
  taskButton(editor, "Save equipment event", async () => {
    await saveReview({kind:"equipment", asset:asset.value, date:date.value, event:event.value, note:note.value});
    await openEquipment(asset.value.trim());
  });
  reviewContent.append(editor);
}
$("#equipment-open").onclick = () => openEquipment().catch(notify);

async function openTemplates() {
  showReview("Lab templates");
  const entries = (await getReview()).filter(item => item.kind === "template");
  const current = experimentForm.elements;
  for (const entry of entries) {
    const details = element("details");
    details.append(element("summary", entry.name));
    for (const [label,key] of [["Question","problem"],["Method","method"],["Required checklist and units","requirements"],["Pass criteria","criteria"]]) {
      if (entry[key]) details.append(detailSection(label,entry[key]));
    }
    details.append(button("Use template", "secondary", () => {
      for (const key of ["problem","method","assets"]) if (!current[key].value) current[key].value = entry[key];
      if (!current.context.value) current.context.value = [entry.context,
        entry.requirements && "Required checklist and units\n" + entry.requirements,
        entry.criteria && "Pass criteria\n" + entry.criteria].filter(Boolean).join("\n\n");
      $("#record-extra").open = true;
      reviewDialog.close();
      writeDraft().catch(showDraftError);
    }));
    reviewContent.append(details);
  }
  if (!entries.length) reviewContent.append(element("p","Save a procedure and checklist for other teammates to reuse.","hint"));
  const editor = element("section", undefined, "detail-section");
  editor.append(element("h3","Save the current procedure as a template"));
  const name = input(editor,"Template name");
  const requirements = labeled(editor,"Required checklist and units",element("textarea"));
  const criteria = labeled(editor,"Pass criteria",element("textarea"));
  taskButton(editor, "Save lab template", async () => {
    const values = Object.fromEntries(["problem","method","context","assets"].map(key => [key,current[key].value]));
    await saveReview({kind:"template", name:name.value, ...values, requirements:requirements.value, criteria:criteria.value});
    await openTemplates();
  });
  reviewContent.append(editor);
}
$("#templates-open").onclick = () => openTemplates().catch(notify);

const draftFields = ["project","title","performed_on","kind","problem","method","results","context","assets","quality","latex"];
let draftDatabase;
let draftKey;
function draftOperation(mode, action) {
  draftDatabase ||= new Promise((resolve, reject) => {
    const request = indexedDB.open("labtrace-drafts",1);
    request.onupgradeneeded = () => request.result.createObjectStore("drafts");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return draftDatabase.then(db => new Promise((resolve,reject) => {
    const transaction = db.transaction("drafts",mode);
    const request = action(transaction.objectStore("drafts"));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onabort = () => reject(transaction.error);
  }));
}

function showDraftError() {
  $("#draft-status").textContent = "Draft storage is unavailable in this browser.";
}

function offerDraft(record) {
  const key = [state.user.id,state.workspace.id,record?.id || "new",record?.revision || 0].join(":");
  draftKey = key;
  $("#draft-status").textContent = "";
  const restore = $("#restore-draft");
  const discard = $("#discard-draft");
  restore.hidden = true;
  discard.hidden = true;
  draftOperation("readonly", store => store.get(key)).then(draft => {
    if (draftKey !== key || !draft) return;
    restore.hidden = false;
    discard.hidden = false;
    discard.onclick = async () => {
      try {
        await clearDraft();
        restore.hidden = discard.hidden = true;
        $("#draft-status").textContent = "Saved draft discarded.";
      } catch { showDraftError(); }
    };
    restore.onclick = async () => {
      const latest = await draftOperation("readonly", store => store.get(key));
      if (!latest || draftKey !== key) return;
      for (const [field,value] of Object.entries(latest.values)) experimentForm.elements[field].value = value;
      updateTemplate();
      for (const [control,files] of [[photoControl,latest.photos],[uploadControl,latest.documents]]) {
        const transfer = new DataTransfer();
        for (const item of files) transfer.items.add(item.file);
        control.files = transfer.files;
        Array.from(control.files).forEach((file,index) => {
          if (files[index].caption) captions.set(file,files[index].caption);
        });
      }
      const inputs = $("#record-inputs");
      for (const option of inputs.options) option.selected = (latest.inputs || []).includes(option.value);
      inputs.closest("label").nextElementSibling?.querySelector("input[type=search]")?.dispatchEvent(new Event("input"));
      listFiles();
      restore.hidden = discard.hidden = true;
      $("#draft-status").textContent = "Draft restored from this browser.";
    };
  }).catch(showDraftError);
}

function writeDraft() {
  const key = draftKey;
  if (!experimentDialog.open || !key || $("#experiment-submit").disabled) return Promise.resolve();
  const collect = control => Array.from(control.files).map(file => ({file,caption:captions.get(file) || ""}));
  const draft = {
    values:Object.fromEntries(draftFields.map(field => [field, experimentForm.elements[field].value])),
    inputs:Array.from($("#record-inputs").selectedOptions, option => option.value),
    photos:collect(photoControl), documents:collect(uploadControl),
  };
  const files = [...draft.photos, ...draft.documents];
  if (files.length > 3 || files.some(item => item.file.size > 5 * 1024 * 1024)) {
    $("#draft-status").textContent = "Remove oversized or extra files to save the draft.";
    return Promise.resolve();
  }
  return draftOperation("readwrite", store => store.put(draft,key)).then(() => {
    if (key === draftKey) $("#draft-status").textContent = "Draft saved in this browser.";
  });
}

function clearDraft() {
  const key = draftKey;
  return draftOperation("readwrite", store => store.delete(key));
}

experimentForm.addEventListener("input", () => {
  if (!$("#restore-draft").hidden) return;
  writeDraft().catch(showDraftError);
});
for (const control of [photoControl,uploadControl]) control.addEventListener("change", () => {
  if ($("#restore-draft").hidden) writeDraft().catch(showDraftError);
});
