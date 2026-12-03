"use strict";

const templates = {
  Experiment: "Setup, controls and conditions",
  Dataset: "Column definitions, units, sampling rate and collection conditions",
  Analysis: "Recipe: code revision, parameters, transforms and outputs",
  Derivation: "Assumptions, notation, units and validity range",
  Proof: "Definitions, hypotheses and prerequisites",
  "Math notes": "Notation, references and scope",
  "Math paper": "Definitions, scope and related work",
  Theorem: "Hypotheses, definitions and scope",
  Lemma: "Hypotheses and where the lemma is used",
  Simulation: "Model, boundary conditions and predicted response",
  "Simulation validation": "Prediction, measured response and discrepancy",
  "Baseline comparison": "Reference conditions, changed variables and measured difference",
  "Field observation": "Site, weather, instruments and collection conditions",
  Decision: "Alternatives considered, evidence, rationale and uncertainty",
  Workaround: "Symptom, failed attempts, successful change and remaining limitations",
};
const kindControl = $("#record-kind");
for (const kind of Object.keys(templates)) {
  kindControl.add(new Option(kind,kind));
  $("#timeline-kind").add(new Option(kind,kind));
}
function updateTemplate() {
  $("#context-label").textContent = templates[kindControl.value];
  if (typeof refreshMathEditor === "function") refreshMathEditor();
}
kindControl.onchange = updateTemplate;
const researchRoute = () => "/api/workspaces/" + state.workspace.id + "/research";
const refOf = record => record.id + "@" + record.revision;
const recordLabel = record => record.title + " · r" + record.revision + " · " + record.project;
const refsOf = record => (record.inputs || "").split(/\s+/).filter(Boolean);

let formGeneration = 0;
function revisionPicker(select) {
  const group = element("fieldset",undefined,"revision-picker");
  group.append(element("legend","Choose revisions"));
  const search = element("input");
  search.type = "search";
  search.placeholder = "Find a title or project";
  search.setAttribute("aria-label","Filter revision choices");
  const choices = element("div",undefined,"choices");
  const count = element("span","","hint");
  count.setAttribute("role","status");
  function render() {
    choices.replaceChildren();
    for (const option of select.options) {
      if (!option.text.toLowerCase().includes(search.value.toLowerCase())) continue;
      const label = element("label",undefined,"check");
      const check = element("input");
      check.type = "checkbox";
      check.checked = option.selected;
      check.onchange = () => {
        option.selected = check.checked;
        count.textContent = select.selectedOptions.length + " selected";
      };
      label.append(check,document.createTextNode(option.text));
      choices.append(label);
    }
    if (!choices.children.length) choices.textContent = "No matching revisions.";
    count.textContent = select.selectedOptions.length + " selected";
  }
  group.append(search,choices,count);
  select.closest("label").after(group);
  select.closest("label").hidden = true;
  search.oninput = render;
  render();
  return group;
}
async function prepareResearchForm(record) {
  const generation = ++formGeneration;
  const snapshot = record?.revisions[0].snapshot || {};
  kindControl.value = snapshot.kind || "Experiment";
  updateTemplate();
  for (const key of ["context","assets","quality"]) experimentForm.elements[key].value = snapshot[key] || "";
  const select = $("#record-inputs");
  select.closest("label").nextElementSibling?.closest(".revision-picker")?.remove();
  select.closest("label").hidden = false;
  select.replaceChildren();
  const selected = new Set(refsOf(snapshot));
  for (const ref of selected) select.add(new Option(ref,ref,true,true));
  try {
    const data = await api(researchRoute());
    if (generation !== formGeneration) return;
    select.replaceChildren(...data.records.filter(item => item.id !== record?.id).map(item =>
      new Option(recordLabel(item), refOf(item), false, selected.has(refOf(item)))));
    revisionPicker(select);
  } catch (error) {
    experimentForm.querySelector(".form-error").textContent = error.message;
  }
}

const library = $("#research-library");
$("#library-close").onclick = () => library.close();
$("#research-open").onclick = () => showLibrary().catch(notify);
async function showLibrary(focusId, activeSection, direction) {
  const workspace = state.workspace.id;
  const data = await api(researchRoute());
  if (workspace !== state.workspace?.id) return;
  const root = $("#library-content");
  root.replaceChildren();
  const index = new Map(data.records.map(record => [refOf(record),record]));
  const latest = data.records.filter(r => r.current === r.revision);
  const memberName = id => data.members.find(m => m.id === id)?.name || "Member";
  const feedback = element("p", "", "form-error");
  feedback.setAttribute("role","alert");
  root.append(feedback);
  function section(title) {
    const group = element("section", undefined, "detail-section");
    group.append(element("h3",title));
    root.append(group);
    return group;
  }
  function control(parent, label, input) {
    const wrapper = element("label",label);
    wrapper.append(input);
    parent.append(wrapper);
    return input;
  }
  function selectRecords(parent,label,multiple=false) {
    const select = element("select");
    select.multiple = multiple;
    for (const item of data.records) select.add(new Option(recordLabel(item),refOf(item)));
    return control(parent,label,select);
  }
  async function save(payload) {
    try {
      await api(researchRoute(),"POST",payload);
      await showLibrary(focusId, payload.action === "collection" ? "Frozen evidence collections" : "Team handoffs");
    } catch (error) {
      feedback.textContent = error.message;
      feedback.scrollIntoView();
    }
  }
  function recordView(ref) {
    const item = index.get(ref);
    const detail = element("details");
    if (!item) return detail;
    detail.append(element("summary",recordLabel(item)));
    for (const [label,key] of [["Performed","performed_on"],["Problem","problem"],["Method","method"],["Results","results"],["Context","context"],["Asset IDs","assets"],["Quality","quality"]]) {
      if (item[key]) detail.append(detailSection(label,item[key]));
    }
    if (item.latex) detail.append(mathPaper(item.latex));
    const files = element("div");
    detail.append(files);
    detail.addEventListener("toggle",async () => {
      if (!detail.open || files.dataset.loaded) return;
      try {
        const full = await api("/api/experiments/" + item.id);
        files.replaceChildren();
        const attachments = full.attachments.filter(file => attachmentAvailable(file,item.revision))
          .map(file => ({...file, asOf:item.revision}));
        const photos = attachments.filter(file => file.photo_type);
        if (photos.length) files.append(photoGallery(photos));
        for (const file of attachments.filter(file => !file.photo_type)) {
          const link = element("a",file.name,"file-row");
          link.href = attachmentUrl(file);
          files.append(link);
        }
        files.dataset.loaded = "1";
      } catch (error) { files.textContent = error.message; }
    });
    return detail;
  }
  const browse = section("Find contributions");
  const search = control(browse,"Search titles, asset IDs, recipes, symptoms or results",element("input"));
  const type = control(browse,"Record type",element("select"));
  type.add(new Option("All types",""));
  for (const name of Object.keys(templates)) type.add(new Option(name,name));
  const results = element("div");
  const versions = control(browse,"Revision history",element("select"));
  versions.add(new Option("Current revisions","latest"));
  versions.add(new Option("All revisions","all"));
  browse.append(results);
  function trace(item, focusDirection) {
    const group = element("div");
    group.append(recordView(refOf(item)));
    const incoming = refsOf(item);
    const outgoing = data.records.filter(r => refsOf(r).includes(refOf(item))).map(refOf);
    for (const [label,refs] of [["Uses",incoming],["Used by",outgoing]]) {
      if (focusDirection && focusDirection !== label) continue;
      if (focusDirection && !refs.length) group.append(element("p",label === "Uses" ? "No input revisions linked." : "No records use this revision yet.","hint"));
      if (!refs.length) continue;
      group.append(element("strong",label));
      for (const ref of refs) {
        group.append(recordView(ref));
        const source = index.get(ref);
        const current = source && index.get(source.id + "@" + source.current);
        if (label === "Uses" && current?.quality) group.append(detailSection("Latest quality finding on this input",current.quality));
      }
    }
    return group;
  }
  function filter() {
    results.replaceChildren();
    const term = search.value.trim().toLowerCase();
    for (const item of versions.value === "all" ? data.records : latest) {
      if (type.value && (item.kind || "Experiment") !== type.value) continue;
      if (!Object.values(item).join(" ").toLowerCase().includes(term)) continue;
      results.append(trace(item));
    }
    if (!results.children.length) results.textContent = "No matching contributions.";
  }
  filter();
  search.oninput = type.onchange = versions.onchange = filter;
  if (focusId) {
    const focused = latest.find(item => item.id === focusId);
    if (focused) {
      const group = section("Trace · " + focused.title);
      group.append(trace(focused,direction));
      root.prepend(group);
    }
  }
  const requests = section("Team handoffs");
  for (const task of data.handoffs) {
    const box = element("article",undefined,"experiment-card");
    box.append(element("strong",task.question),element("p","Assigned to " + memberName(task.assignee)),
      recordView(task.source + "@" + task.source_revision));
    if (task.answer) box.append(element("strong","Answer"),recordView(task.answer + "@" + task.answer_revision));
    else if (task.assignee === state.user.id) {
      const answer = selectRecords(box,"Answer with a contribution");
      box.append(button("Submit answer","secondary",()=>save({action:"answer",request:String(task.id),refs:[answer.value]})));
    }
    requests.append(box);
  }
  if (latest.length) {
    const source = selectRecords(requests,"Source record");
    const assignee = control(requests,"Assign to",element("select"));
    for (const member of data.members) assignee.add(new Option(member.name,member.id));
    const question = control(requests,"Question for teammate",element("textarea"));
    requests.append(button("Assign handoff","secondary",()=>save({action:"assign",assignee:Number(assignee.value),question:question.value,refs:[source.value]})));
  }
  const collections = section("Frozen evidence collections");
  for (const collection of data.collections) {
    const box = element("details");
    box.append(element("summary",collection.name));
    for (const ref of JSON.parse(collection.records)) box.append(recordView(ref));
    collections.append(box);
  }
  if (latest.length) {
    const name = control(collections,"Milestone or collection name",element("input"));
    const choices = selectRecords(collections,"Include exact revisions (Ctrl or Cmd for multiple)",true);
    revisionPicker(choices);
    collections.append(button("Freeze collection","secondary",()=>save({action:"collection",name:name.value,refs:Array.from(choices.selectedOptions,o=>o.value)})));
  }
  const groups = Array.from(root.querySelectorAll(":scope > section"));
  const nav = element("nav",undefined,"library-nav");
  nav.setAttribute("aria-label","Research library sections");
  function switchSection(group) {
    groups.forEach((item,i) => {
      item.hidden = item !== group;
      nav.children[i].setAttribute("aria-pressed",String(item === group));
    });
  }
  for (const group of groups) {
    const title = group.querySelector("h3").textContent;
    nav.append(button(title.startsWith("Trace ·") ? "Record trace" : title,"secondary",()=>switchSection(group)));
  }
  root.prepend(nav);
  switchSection(groups.find(group => group.querySelector("h3").textContent === activeSection) || groups[0]);
  if (!data.handoffs.length) requests.prepend(element("p","No handoffs yet. Select a source record and ask a teammate a question.","hint"));
  if (!data.collections.length) collections.prepend(element("p","No collections yet. Save selected record revisions together for a milestone.","hint"));
  if (!library.open) library.showModal();
}
