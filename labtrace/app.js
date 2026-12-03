"use strict";

const $ = (selector) => document.querySelector(selector);
const state = {
  user: null,
  workspace: null,
  detail: null,
  editing: null,
  timelineRequest: 0,
  detailRequest: 0,
  signup: true,
};
const timeline = $("#timeline");
const platform42 = Boolean(document.querySelector('meta[name="labtrace-platform"]'));
let timelinePage = 1;
const detailDialog = $("#detail-dialog");
const experimentDialog = $("#experiment-dialog");
const experimentForm = $("#experiment-form");
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });
const timeFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

function element(tag, content, className) {
  const node = document.createElement(tag);
  if (content !== undefined) node.textContent = content;
  if (className) node.className = className;
  return node;
}

function button(text, className, action) {
  const node = element("button", text, className);
  node.type = "button";
  node.addEventListener("click", action);
  return node;
}

function dateString(date) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((value) => String(value).padStart(2, "0"))
    .join("-");
}

function showDate(value) {
  return dateFormat.format(new Date(value + "T12:00:00"));
}

function dateRange() {
  if ($("#period").value === "all") return { start: "", end: "" };
  if ($("#period").value === "custom") {
    return { start: $("#from-date").value, end: $("#through-date").value };
  }
  const today = new Date();
  const start = new Date(today);
  start.setDate(today.getDate() - 3);
  return { start: dateString(start), end: dateString(today) };
}

async function api(path, method = "GET", body) {
  const options = { method };
  if (body !== undefined) {
    options.headers = { "Content-Type": "application/json" };
    options.body = JSON.stringify(body);
  }
  const response = await fetch(path, options);
  const result = await response.json();
  if (!response.ok) {
    const error = new Error(result.error || "The request could not be completed.");
    error.status = response.status;
    throw error;
  }
  return result;
}

function notify(error) {
  $("#notice").textContent = error.message || String(error);
  $("#notice").hidden = false;
}

function submit(form, action) {
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const submitButton = form.querySelector("button:not([type]), button[type='submit']");
    const errorElement = form.querySelector(".form-error");
    errorElement.textContent = "";
    submitButton.disabled = true;
    try {
      await action(new FormData(form));
    } catch (error) {
      errorElement.textContent = error.message;
    } finally {
      submitButton.disabled = false;
    }
  });
}

function showAccount(user) {
  state.user = user;
  $("#welcome").hidden = Boolean(user);
  $("#app").hidden = !user;
  if (user) {
    $("#profile-name").textContent = user.name;
    $("#avatar").textContent = Array.from(user.name)[0].toLocaleUpperCase();
  }
  if (typeof syncPlatformAccount === "function") syncPlatformAccount();
}

async function openWorkspaceList(preferredId) {
  const workspaces = await api("/api/workspaces");
  const select = $("#workspace-select");
  select.replaceChildren();
  for (const workspace of workspaces) select.add(new Option(workspace.name, workspace.id));
  const previous = Number(localStorage.getItem("labtrace.workspace." + state.user.id));
  const active = workspaces.find((workspace) => workspace.id === preferredId) ||
    workspaces.find((workspace) => workspace.id === previous) || workspaces[0];
  select.disabled = !active;
  if (!active) select.add(new Option("No workspace yet", ""));
  else select.value = active.id;
  select.onchange = () => {
    const selection = workspaces.find((workspace) => workspace.id === Number(select.value));
    openWorkspace(selection).catch(notify);
  };
  await openWorkspace(active);
}

async function openWorkspace(workspace) {
  if (typeof showNotebookView === "function") showNotebookView();
  state.workspace = workspace;
  state.detail = null;
  $("#workspace").hidden = !workspace;
  $("#onboarding").hidden = Boolean(workspace);
  $("#notice").hidden = true;
  if (!workspace) {
    if (typeof syncPlatformWorkspace === "function") syncPlatformWorkspace();
    return;
  }
  localStorage.setItem("labtrace.workspace." + state.user.id,workspace.id);
  $("#workspace-name").textContent = workspace.name;
  $("#search").value = "";
  timelinePage = 1;
  $("#project-filter").replaceChildren(new Option("All projects", ""));
  $("#period").value = "recent";
  $("#custom-dates").hidden = true;
  delete timeline.dataset.records;
  timeline.textContent = "Loading experiments…";
  await loadTimeline();
  if (typeof syncPlatformWorkspace === "function") syncPlatformWorkspace();
  const savedView = localStorage.getItem("labtrace.view." + state.user.id + "." + workspace.id);
  if (workspace.id === state.workspace?.id && (savedView === "math" || (!savedView && workspace.name === "Mathematics Notebook · Demo")) && typeof openMathematicsView === "function") {
    await openMathematicsView();
  }
}

function renderTimeline(experiments) {
  experiments = visibleRuns(experiments);
  if (typeof renderReactTimeline === "function") {
    renderReactTimeline(experiments);
    return;
  }
  const count = experiments.length;
  $("#result-count").textContent = `${count} ${count === 1 ? "experiment" : "experiments"}`;
  timeline.replaceChildren();
  if (!count) {
    const empty = element("section", undefined, "empty-timeline");
    empty.append(
      element("h2", "No records match these filters"),
      button("Show all records", "secondary", () => {
        $("#search").value = "";
        $("#project-filter").value = "";
        $("#scope").value = "all";
        $("#timeline-kind").value = "";
        $("#period").value = "all";
        $("#custom-dates").hidden = true;
        delete timeline.dataset.records;
        loadTimeline().catch(notify);
      }),
      button("New record", "plain", () => openExperimentForm()),
    );
    timeline.append(empty);
    return;
  }
  let currentDate;
  let list;
  for (const experiment of experiments) {
    if (experiment.performed_on !== currentDate) {
      currentDate = experiment.performed_on;
      const group = element("section", undefined, "day");
      const heading = element("h2");
      const time = element("time", showDate(currentDate));
      time.dateTime = currentDate;
      heading.append(time);
      list = element("div", undefined, "day-list");
      group.append(heading, list);
      timeline.append(group);
    }
    const card = element("article", undefined, "experiment-card");
    const project = element("span", experiment.project, "project-tag");
    const title = element("h3");
    title.append(button(experiment.title, "card-link", () => openDetail(experiment.id).catch(notify)));
    const footer = element("div", undefined, "card-meta");
    footer.append(
      element("span", experiment.author),
      element("span", `${experiment.file_count} ${experiment.file_count === 1 ? "file" : "files"}`),
      element("span", `${experiment.comment_count} ${experiment.comment_count === 1 ? "comment" : "comments"}`),
    );
    card.append(
      project, title,
      element("p", experiment.problem, "card-problem"),
      element("p", experiment.results, "card-result"),
      footer,
    );
    list.append(card);
    card.append(button(isSaved(experiment.id) ? "Remove bookmark" : "Bookmark", "plain bookmark", () => {
      const key = bookmarkKey(experiment.id);
      if (isSaved(experiment.id)) localStorage.removeItem(key);
      else localStorage.setItem(key, "1");
      renderTimeline(JSON.parse(timeline.dataset.records));
    }));
  }
}

async function loadTimeline() {
  if (!state.workspace) return;
  const request = ++state.timelineRequest;
  const { start, end } = dateRange();
  const projectFilter = $("#project-filter");
  const project = projectFilter.value;
  const q = $("#search").value;
  $("#period-label").textContent = start && end
    ? `${showDate(start)} – ${showDate(end)}`
    : start ? `From ${showDate(start)}` : end ? `Through ${showDate(end)}` : "All dates";
  if (start && end && start > end) {
    delete timeline.dataset.records;
    timeline.textContent = "Choose a start date on or before the end date.";
    $("#result-count").textContent = "";
    return;
  }
  const params = new URLSearchParams({ start, end, project, q });
  if (platform42) {
    params.set("page",String(timelinePage));
    params.set("order",$("#order").value);
    params.set("kind",$("#timeline-kind").value);
    if ($("#scope").value === "mine") params.set("author",String(state.user.id));
    if ($("#scope").value === "saved") {
      const prefix = bookmarkKey("");
      const bookmarks = Object.keys(localStorage).filter(key => key.startsWith(prefix))
        .map(key => key.slice(prefix.length)).filter(id => /^[0-9]+$/.test(id)).slice(0,300);
      for (const id of bookmarks.length ? bookmarks : ["0"]) params.append("bookmarks",id);
    }
  }
  const data = await api(`/api/workspaces/${state.workspace.id}/experiments?${params}`);
  if (request !== state.timelineRequest) return;
  if (JSON.stringify(data.experiments) !== timeline.dataset.records) {
    renderTimeline(data.experiments);
    timeline.dataset.records = JSON.stringify(data.experiments);
  }
  if (platform42 && data.pages) {
    timelinePage = data.page;
    $("#result-count").textContent = data.total + (data.total === 1 ? " record" : " records");
    $("#timeline-pagination").hidden = data.pages < 2;
    $("#timeline-page").textContent = "Page " + data.page + " of " + data.pages;
    $("#timeline-prev").disabled = data.page <= 1;
    $("#timeline-next").disabled = data.page >= data.pages;
  }
  const visibleProjects = Array.from(projectFilter.options).slice(1).map((option) => option.value);
  if (JSON.stringify(data.projects) !== JSON.stringify(visibleProjects)) {
    projectFilter.replaceChildren(new Option("All projects", ""), ...data.projects.map((name) => new Option(name, name)));
    projectFilter.value = data.projects.includes(project) ? project : "";
    $("#projects").replaceChildren(...data.projects.map((name) => new Option(name, name)));
  }
  if (project && !data.projects.includes(project)) await loadTimeline();
}

function detailSection(title, value) {
  const section = element("section", undefined, "detail-section");
  section.append(element("h3", title), element("p", value, "record-text"));
  return section;
}

function renderComments(comments) {
  const list = $("#comments");
  const snapshot = JSON.stringify(comments);
  if (list.dataset.snapshot === snapshot) return;
  list.dataset.snapshot = snapshot;
  list.replaceChildren();
  if (!comments.length) list.append(element("p", "No comments yet.", "hint"));
  for (const comment of comments) {
    const item = element("article", undefined, "comment");
    const metadata = element("div", undefined, "card-meta");
    metadata.append(element("strong", comment.author), element("time", timeFormat.format(new Date(comment.created_at))));
    item.append(metadata, element("p", comment.body, "record-text"));
    list.append(item);
  }
}

function attachmentAvailable(file,revision) {
  return file.revision <= revision && (!file.removed_revision || revision < file.removed_revision);
}

function attachmentUrl(file, preview = false) {
  const suffix = preview ? (file.photo_type ? "/photo" : "/preview") : "";
  return "/api/attachments/" + file.id + suffix + (file.asOf ? "?revision=" + file.asOf : "");
}

function photoGallery(photos) {
  const gallery = element("div", undefined, "photo-gallery");
  for (const photo of photos) {
    const url = attachmentUrl(photo);
    const figure = element("figure", undefined, "photo-card");
    const open = element("a", undefined, "photo-open");
    open.href = attachmentUrl(photo,true);
    open.target = "_blank";
    open.rel = "noopener";
    open.setAttribute("aria-label", "Open full-size photo: " + (photo.caption || photo.name));
    const image = element("img");
    image.src = open.href;
    image.alt = photo.caption || photo.name;
    open.append(image);
    const caption = element("figcaption", photo.caption || photo.name);
    const download = element("a", "Download", "photo-download");
    download.href = url;
    download.setAttribute("aria-label", "Download " + photo.name);
    caption.append(download);
    caption.append(button("Photo notes", "plain", () => openPhotoNotes(photo).catch(notify)));
    figure.append(open, caption);
    gallery.append(figure);
  }
  return gallery;
}

function renderMathSource(parent, source) {
  parent.replaceChildren();
  const documentBody = /\\begin\{document\}([\s\S]*?)\\end\{document\}/.exec(source);
  if (documentBody) source = documentBody[1].replace(/^[ \t]*\\maketitle[ \t]*$/m, "");
  const errors = [];
  appendMathProse(parent, source);
  if (!source.trim()) parent.append(element("p", "Your rendered math will appear here.", "hint"));
  if (!window.renderMathInElement) return source.trim() ? ["Equation renderer could not load. Your source is still available."] : [];
  window.renderMathInElement(parent, {
    trust: false, strict: "warn", maxExpand: 300, maxSize: 20,
    delimiters: [
      {left:"$$",right:"$$",display:true},
      {left:"\\[",right:"\\]",display:true},
      {left:"\\(",right:"\\)",display:false},
      {left:"\\begin{align*}",right:"\\end{align*}",display:true},
      {left:"\\begin{align}",right:"\\end{align}",display:true},
      {left:"\\begin{gather*}",right:"\\end{gather*}",display:true},
      {left:"\\begin{gather}",right:"\\end{gather}",display:true},
      {left:"\\begin{equation*}",right:"\\end{equation*}",display:true},
      {left:"\\begin{equation}",right:"\\end{equation}",display:true},
      {left:"$",right:"$",display:false},
    ],
    errorCallback: (_, error) => errors.push(error.message),
  });
  return errors;
}

function appendMathProse(parent, source) {
  const syntax = /(^[ \t]*\\(?:sub(?:sub)?)?section\*?\{[^{}\r\n]+\}[ \t]*$|\\begin\{(abstract|theorem|lemma|proposition|corollary|definition|remark|example|proof)\}(?:\[([^\]\r\n]*)\])?([\s\S]*?)\\end\{\2\})/gm;
  function prose(text) {
    const cleaned = text.replace(/^[ \t]*%[^\r\n]*(?:\r?\n|$)/gm, "").trim();
    if (cleaned) parent.append(element("div", cleaned, "math-prose"));
  }
  let last = 0;
  for (const match of source.matchAll(syntax)) {
    prose(source.slice(last, match.index));
    const heading = /^[ \t]*\\(section|subsection|subsubsection)\*?\{([^{}\r\n]+)\}[ \t]*$/.exec(match[0]);
    if (heading) {
      const tags = {section:"h3",subsection:"h4",subsubsection:"h5"};
      parent.append(element(tags[heading[1]], heading[2]));
    } else {
      const [, , type, name, content] = match;
      const block = element("section", undefined, "math-statement");
      block.append(element("h4", type[0].toUpperCase() + type.slice(1) + (name ? " · " + name : "")));
      appendMathProse(block, content);
      parent.append(block);
    }
    last = match.index + match[0].length;
  }
  prose(source.slice(last));
}

function mathPaper(source) {
  const paper = element("article", undefined, "math-paper");
  const errors = renderMathSource(paper, source);
  if (errors.length) paper.append(element("p", errors[0],"form-error"));
  return paper;
}

function renderDetail(record) {
  $("#detail-project").textContent = record.project;
  $("#detail-title").textContent = record.title;
  $("#detail-meta").textContent = `${showDate(record.performed_on)} · ${record.author} · Revision ${record.revision}`;
  const body = $("#detail-body");
  const files = element("section", undefined, "detail-section");
  files.append(element("h3", "Supporting files"));
  const active = record.attachments.filter(file => attachmentAvailable(file,record.revision));
  const photos = active.filter(file => file.photo_type);
  const documents = active.filter(file => !file.photo_type);
  for (const file of documents) {
    const link = element("a", file.name);
    link.href = `/api/attachments/${file.id}`;
    const item = element("div", undefined, "file-row");
    const size = file.size < 1024 ? `${file.size} B` : `${Math.round(file.size / 1024)} KiB`;
    item.append(link, element("span", `${size} · r${file.revision}`));
    if (/\.csv$/i.test(file.name)) item.append(button("Preview and plot", "plain", () => openCsv(file)));
    else if (/\.(pdf|txt|tex|md|json|tsv|log|bib)$/i.test(file.name)) {
      const preview = element("a","Preview","plain");
      preview.href = attachmentUrl(file,true);
      preview.target = "_blank";
      preview.rel = "noopener";
      item.append(preview);
    }
    files.append(item);
  }
  const history = element("section", undefined, "detail-section");
  history.append(element("h3", "Revision history"));
  for (const revision of record.revisions) {
    const details = element("details");
    details.append(
      element("summary", `Revision ${revision.revision} · ${revision.editor} · ${timeFormat.format(new Date(revision.created_at))}`),
      element("p", `${revision.snapshot.project} · ${showDate(revision.snapshot.performed_on)}`, "hint"),
      element("p", revision.snapshot.title, "record-text"),
      detailSection("Problem or question", revision.snapshot.problem),
      detailSection("What you did", revision.snapshot.method),
      detailSection("Observed results", revision.snapshot.results),
    );
    history.append(details);
  }
  body.replaceChildren(
    button(record.revisions[0].snapshot.latex ? "Edit writing" : "Edit experiment", "secondary edit-button", () => {
      detailDialog.close();
      openExperimentForm(record);
    }),
    detailSection("Problem or question", record.problem),
    detailSection("What you did", record.method),
    detailSection("Observed results", record.results),
  );
  if (photos.length) {
    const section = element("section", undefined, "detail-section");
    section.append(element("h3", "Experiment photos"), photoGallery(photos));
    body.append(section);
  }
  if (documents.length) body.append(files);
  if (active.length && platform42 && state.workspace?.role !== "viewer") {
    const manage = element("details",undefined,"advanced");
    manage.append(element("summary","Manage attachments"));
    for (const file of active) {
      const row = element("div",undefined,"file-row");
      row.append(element("span",file.name));
      taskButton(row,"Remove " + file.name,async () => {
        if (!window.confirm("Remove this file from the current record? Earlier revisions will keep their copy.")) return;
        await api("/api/attachments/" + file.id + "/remove","DELETE",{revision:record.revision});
        await Promise.all([openDetail(record.id),loadTimeline()]);
      });
      manage.append(row);
    }
    body.append(manage);
  }
  if (record.related.length) {
    const related = element("section", undefined, "detail-section");
    related.append(element("h3", "Experiments on the same problem"));
    for (const item of record.related) {
      const link = button(item.title, "plain", () => openDetail(item.id).catch(notify));
      const row = element("div", undefined, "file-row");
      row.append(link, element("span", showDate(item.performed_on)));
      related.append(row);
    }
    body.append(related);
  }
  body.append(history);
  const actions = element("div", undefined, "review-tools");
  actions.append(
    button("Repeat run", "secondary", () => {
      detailDialog.close();
      openExperimentForm();
      for (const key of ["project", "problem", "method"]) experimentForm.elements[key].value = record[key];
      experimentForm.elements.title.value = record.title;
      experimentForm.elements.title.focus();
    }),
    button("Copy record link", "secondary", () => copyText(location.origin + "/#run-" + record.id)),
    button("Copy handoff", "secondary", () => copyText([
      record.title, record.project + " · " + record.performed_on, "Recorded by " + record.author,
      "Problem: " + record.problem, "Method: " + record.method, "Results: " + record.results,
      location.origin + "/#run-" + record.id,
    ].join("\n\n"))),
    button("Export record JSON", "secondary", () => download("experiment-" + record.id + ".json", "application/json", JSON.stringify(record, null, 2))),
    button("Print lab sheet", "secondary", () => window.print()),
  );
  const menu = element("details", undefined, "advanced");
  menu.append(element("summary", "Share, export and repeat"), actions);
  body.prepend(menu);
  const current = record.revisions[0].snapshot;
  if (current.latex) {
    const section = element("section", undefined, "detail-section");
    section.append(element("h3", "Mathematical work"), mathPaper(current.latex));
    if (typeof exportTex === "function") section.append(button("Download .tex", "secondary", () => exportTex(record.title, current.latex)));
    body.prepend(section);
  }
  if (typeof openMathReviews === "function") body.prepend(button("Review this revision","secondary", () => openMathReviews(record.id, record.revision).catch(notify)));
  for (const [title,key] of [["Record type","kind"],["Research context","context"],["Equipment and specimens","assets"],["Quality findings","quality"]]) {
    if (current[key]) body.append(detailSection(title,current[key]));
  }
  const links = element("div",undefined,"workspace-review");
  for (const label of ["Uses", "Used by"]) links.append(button(label,"secondary", () => showLibrary(record.id,undefined,label).catch(notify)));
  body.prepend(links);
  if (record.revisions.length > 1) {
    const comparison = element("details");
    comparison.append(element("summary", "Compare latest two revisions"));
    const [latest, previous] = record.revisions;
    for (const [key, value] of Object.entries(latest.snapshot)) {
      if (value === (previous.snapshot[key] ?? "")) continue;
      comparison.append(element("h3", key.replace("_", " ")), element("p", "Before: " + (previous.snapshot[key] ?? ""), "record-text"), element("p", "After: " + value, "record-text"));
    }
    if (comparison.children.length === 1) comparison.append(element("p", "Recorded fields are identical. See supporting files for attachments added by revision."));
    history.prepend(comparison);
  }
  renderComments(record.comments);
}

async function openDetail(id) {
  const request = ++state.detailRequest;
  const record = await api(`/api/experiments/${id}`);
  if (request !== state.detailRequest || record.workspace_id !== state.workspace?.id) return;
  state.detail = record;
  $("#comment-form").hidden = state.workspace?.role === "viewer";
  $("#comment-form").reset();
  $("#comment-form .form-error").textContent = "";
  renderDetail(record);
  if (!detailDialog.open) detailDialog.showModal();
  detailDialog.scrollTop = 0;
}

function openExperimentForm(record = null) {
  if (state.workspace?.role === "viewer") {
    notify("Viewers can read records. Ask the workspace owner for editor access.");
    return;
  }
  state.editing = record;
  experimentForm.reset();
  $("#record-extra").open = false;
  $("#math-metadata").open = true;
  captions.clear();
  listFiles();
  experimentForm.querySelector(".form-error").textContent = "";
  $("#experiment-form-title").textContent = record ? "Edit record" : "New record";
  const fields = ["project", "title", "performed_on", "problem", "method", "results"];
  for (const key of fields) {
    if (record) experimentForm.elements[key].value = record[key];
  }
  if (!record) {
    experimentForm.elements.project.value = $("#project-filter").value;
    experimentForm.elements.performed_on.value = dateString(new Date());
  }
  prepareResearchForm(record);
  $("#latex-source").value = record?.revisions[0].snapshot.latex || "";
  $("#latex-import-status").textContent = "";
  $("#math-editor").open = Boolean($("#latex-source").value);
  if (typeof refreshMathEditor === "function") refreshMathEditor();
  offerDraft(record);
  experimentDialog.showModal();
}

function encodeFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => resolve({ name: file.name, data: reader.result.split(",")[1] }));
    reader.addEventListener("error", () => reject(new Error(`Could not read ${file.name}.`)));
    reader.readAsDataURL(file);
  });
}

submit(experimentForm, async (data) => {
  const files = [...photoControl.files, ...uploadControl.files];
  if (files.length > 3 || files.some((file) => file.size > 5 * 1024 * 1024)) {
    throw new Error("Choose up to three files of 5 MiB or less each.");
  }
  if (files.length && typeof validateUploadSelection === "function") await validateUploadSelection(files,photoControl.files);
  const payload = Object.fromEntries(data);
  payload.inputs = Array.from($("#record-inputs").selectedOptions, option => option.value).join(" ");
  delete payload.photos;
  const photos = new Set(photoControl.files);
  payload.attachments = await Promise.all(files.map(async file => ({
    ...await encodeFile(file),
    photo: photos.has(file),
    caption: captions.get(file) || "",
  })));
  const editing = state.editing;
  const route = editing ? `/api/experiments/${editing.id}` : `/api/workspaces/${state.workspace.id}/experiments`;
  if (editing) payload.revision = editing.revision;
  const saved = files.length && typeof uploadRecord === "function"
    ? await uploadRecord(route, editing ? "PUT" : "POST", payload)
    : await api(route, editing ? "PUT" : "POST", payload);
  await clearDraft().catch(() => {});
  experimentDialog.close();
  const reopen = !$("#math-library-view").hidden && typeof openMathematicsView === "function"
    ? openMathematicsView(saved.id) : openDetail(saved.id);
  await Promise.all([reopen, loadTimeline()]).catch(notify);
});

submit($("#comment-form"), async (data) => {
  const id = state.detail.id;
  await api(`/api/experiments/${id}/comments`, "POST", { body: data.get("body") });
  $("#comment-form").reset();
  await Promise.all([refreshComments(), loadTimeline()]).catch(notify);
});

async function refreshComments() {
  if (!detailDialog.open || !state.detail) return;
  const id = state.detail.id;
  const record = await api(`/api/experiments/${id}`);
  if (detailDialog.open && state.detail?.id === id) renderComments(record.comments);
}

$("#auth-switch").addEventListener("click", () => {
  state.signup = !state.signup;
  $("#auth-title").textContent = state.signup ? "Create your account" : "Sign in";
  $("#auth-submit").textContent = state.signup ? "Create account" : "Sign in";
  $("#auth-switch").textContent = state.signup ? "Already registered? Sign in" : "Need an account? Sign up";
  $("#name-field").hidden = !state.signup;
  $("#name-field input").required = state.signup;
  $("#password-note").hidden = !state.signup;
  $("#auth-form [name=password]").minLength = state.signup ? 10 : 1;
  $("#auth-form [name=password]").autocomplete = state.signup ? "new-password" : "current-password";
  $("#auth-form .form-error").textContent = "";
});

submit($("#auth-form"), async (data) => {
  await api(state.signup ? "/api/signup" : "/api/login", "POST", Object.fromEntries(data));
  $("#auth-form").reset();
  await initialize();
});

$("#logout").addEventListener("click", async () => {
  try {
    await api("/api/logout", "POST");
    state.workspace = null;
    state.detail = null;
    showAccount(null);
  } catch (error) {
    notify(error);
  }
});

for (const control of document.querySelectorAll("[data-workspace]")) {
  control.addEventListener("click", () => {
    const create = control.dataset.workspace === "create";
    const dialog = $("#workspace-dialog");
    dialog.dataset.mode = create ? "create" : "join";
    $("#workspace-dialog-title").textContent = create ? "New workspace" : "Join a workspace";
    $("#workspace-value-label").textContent = create ? "Workspace name" : "Invite code";
    $("#workspace-submit").textContent = create ? "Create workspace" : "Join workspace";
    $("#workspace-value").value = "";
    $("#workspace-form .form-error").textContent = "";
    dialog.showModal();
  });
}

submit($("#workspace-form"), async () => {
  const dialog = $("#workspace-dialog");
  const value = $("#workspace-value").value;
  const create = dialog.dataset.mode === "create";
  const result = await (create
    ? api("/api/workspaces", "POST", { name: value })
    : api("/api/join", "POST", { code: value }));
  dialog.close();
  await openWorkspaceList(result.id).catch(notify);
});

$("#invite-button").addEventListener("click", () => {
  $("#invite-code").value = state.workspace.invite_code;
  $("#invite-dialog").showModal();
  $("#invite-code").select();
});
$("#new-experiment").addEventListener("click", () => openExperimentForm());
for (const id of ["#mathematics-view", "#math-library-new"]) {
  $(id).addEventListener("click", () => {
    if (typeof refreshMathEditor !== "function") notify("The math tools did not load. Reopen the demo from the updated server.");
  });
}
const workspaceTools = $("#workspace-tools");
workspaceTools.addEventListener("click", event => {
  if (event.target.closest("button")) workspaceTools.open = false;
});
workspaceTools.addEventListener("keydown", event => {
  if (event.key === "Escape" && workspaceTools.open) {
    workspaceTools.open = false;
    workspaceTools.querySelector("summary").focus();
  }
});
for (const control of document.querySelectorAll("[data-close]")) {
  control.addEventListener("click", () => control.closest("dialog").close());
}
detailDialog.addEventListener("close", () => {
  if (!detailDialog.open) {
    state.detail = null;
    state.detailRequest++;
  }
});

let filterTimer;
function reloadTimelineFilter() {
  timelinePage = 1;
  delete timeline.dataset.records;
  return loadTimeline().catch(notify);
}
$("#search").addEventListener("input", () => {
  clearTimeout(filterTimer);
  filterTimer = setTimeout(reloadTimelineFilter, 180);
});
for (const selector of ["#project-filter", "#period", "#from-date", "#through-date"]) {
  $(selector).addEventListener("change", () => {
    $("#custom-dates").hidden = $("#period").value !== "custom";
    reloadTimelineFilter();
  });
}

async function initialize() {
  const { user } = await api("/api/session");
  showAccount(user);
  if (user) {
    await openWorkspaceList();
    await followRecordLink();
  }
}
function bookmarkKey(id) { return "labtrace.bookmark." + state.user.id + "." + id; }
function isSaved(id) { return localStorage.getItem(bookmarkKey(id)) === "1"; }
function visibleRuns(records) {
  if (platform42) return records;
  const kind = $("#timeline-kind").value;
  if (kind) records = records.filter(record => record.kind === kind);
  const scope = $("#scope").value;
  const rows = records.filter(row => scope === "mine" ? row.author_id === state.user.id : scope !== "saved" || isSaved(row.id));
  return $("#order").value === "old" ? rows.reverse() : rows;
}
function download(name, type, text) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = element("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    window.prompt("Copy this text", text);
  }
}
for (const id of ["#scope", "#order", "#timeline-kind"]) {
  $(id).onchange = () => platform42 ? reloadTimelineFilter() : renderTimeline(JSON.parse(timeline.dataset.records || "[]"));
}
$("#timeline-prev").onclick = () => { timelinePage--; loadTimeline().catch(notify); };
$("#timeline-next").onclick = () => { timelinePage++; loadTimeline().catch(notify); };
$("#reset-filters").onclick = () => {
  $("#scope").value = "all";
  $("#timeline-kind").value = "";
  $("#order").value = "new";
  openWorkspace(state.workspace).catch(notify);
};
$("#export-timeline").onclick = () => {
  const fields = ["performed_on", "project", "title", "author", "problem", "results"];
  const rows = visibleRuns(JSON.parse(timeline.dataset.records || "[]"));
  const csvCell = value => {
    let text = String(value);
    if (/^[\s]*[=+@-]/.test(text)) text = "'" + text;
    return '"' + text.replaceAll('"', '""') + '"';
  };
  download("lab-timeline.csv", "text/csv;charset=utf-8", "\uFEFF" + [fields, ...rows.map(row => fields.map(key => row[key]))].map(row => row.map(csvCell).join(",")).join("\r\n"));
};
async function followRecordLink() {
  const match = /^#run-(\d+)$/.exec(location.hash);
  if (!match || !state.user) return;
  const record = await api("/api/experiments/" + match[1]);
  if (state.workspace?.id !== record.workspace_id) await openWorkspaceList(record.workspace_id);
  await openDetail(record.id);
}
window.addEventListener("hashchange", () => followRecordLink().catch(notify));
initialize().catch(notify);

$("#guide-open").onclick = () => $("#guide").showModal();
$("#display-open").onclick = () => $("#display").showModal();
for (const id of ["large-text","strong-contrast","spacious"]) {
  const checkbox = document.getElementById(id);
  checkbox.checked = localStorage.getItem("labtrace.display." + id) === "on";
  const apply = () => document.documentElement.classList.toggle(id, checkbox.checked);
  apply();
  checkbox.onchange = () => {
    apply();
    localStorage.setItem("labtrace.display." + id, checkbox.checked ? "on" : "off");
  };
}
$("#show-password").onchange = event => {
  $("#auth-form [name=password]").type = event.target.checked ? "text" : "password";
};
$("#copy-invite").onclick = async () => {
  await copyText($("#invite-code").value);
};
const uploadControl = experimentForm.elements.attachments;
const photoControl = experimentForm.elements.photos;
const captions = new Map();
const previewUrls = [];
function clearPhotoPreviews() {
  for (const url of previewUrls.splice(0)) URL.revokeObjectURL(url);
}

function listFiles() {
  clearPhotoPreviews();
  const files = [...photoControl.files, ...uploadControl.files];
  for (const file of captions.keys()) {
    if (!files.includes(file)) captions.delete(file);
  }
  const error = files.length > 3 || files.some(file => file.size > 5 * 1024 * 1024)
    ? "Choose up to three files, each at most 5 MiB." : "";
  uploadControl.setCustomValidity(error);
  const list = $("#file-list");
  list.replaceChildren();
  photoControl.setCustomValidity(error);
  $("#file-error").textContent = error;
  for (const control of [photoControl, uploadControl]) {
    for (const [index,file] of Array.from(control.files).entries()) {
      const row = element("div", undefined, "file-row upload-row");
      if (control === photoControl) {
        const image = element("img", undefined, "photo-preview");
        image.alt = "";
        image.src = URL.createObjectURL(file);
        previewUrls.push(image.src);
        image.addEventListener("error", () => { image.hidden = true; });
        row.append(image);
        const label = element("label", "Caption for " + file.name + " (optional)");
        const caption = element("input");
        caption.maxLength = 300;
        caption.placeholder = "Describe what the photo shows";
        caption.value = captions.get(file) || "";
        caption.oninput = () => captions.set(file, caption.value);
        label.append(caption);
        row.append(label);
      } else {
        row.append(element("span", file.name + " · " + Math.ceil(file.size / 1024) + " KiB"));
      }
      row.append(button("Remove " + file.name, "plain", () => {
        const transfer = new DataTransfer();
        Array.from(control.files).forEach((item,i) => { if (i !== index) transfer.items.add(item); });
        control.files = transfer.files;
        control.dispatchEvent(new Event("change", { bubbles: true }));
        control.focus();
      }));
      list.append(row);
    }
  }
}
uploadControl.addEventListener("change",listFiles);
photoControl.addEventListener("change",listFiles);
experimentDialog.addEventListener("close", () => {
  if (!experimentDialog.open) clearPhotoPreviews();
});
document.addEventListener("keydown",event => {
  if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && experimentDialog.open) {
    event.preventDefault();
    if (!$("#experiment-submit").disabled) experimentForm.requestSubmit();
  }
});

setInterval(() => {
  if (platform42 || !state.workspace || document.hidden) return;
  Promise.all([loadTimeline(), refreshComments()]).catch((error) => {
    if (error.status === 401) {
      for (const dialog of document.querySelectorAll("dialog[open]")) dialog.close();
      state.workspace = null;
      showAccount(null);
      notify(new Error("Your session expired. Sign in again."));
    }
  });
}, 8000);
