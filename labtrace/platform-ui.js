"use strict";
const h = React.createElement;
let timelineRoot;
let timelineMount;
let platformRoot;
let workspaceStream;
let streamWorkspace;

function Action({children,onClick,primary=false,type="button",disabled}) {
  return h("button",{type,onClick,disabled,className:primary?"primary":"secondary"},children);
}

function Timeline({records}) {
  if (!records.length) return h("section",{className:"empty-timeline"},h("h2",null,"No records match these filters"),
    h(Action,{onClick:()=>{
      for (const id of ["#search","#project-filter","#timeline-kind"]) $(id).value="";
      $("#scope").value="all"; $("#period").value="all"; $("#custom-dates").hidden=true;
      reloadTimelineFilter();
    }},"Show all records"));
  const dates = new Map();
  for (const record of records) {
    if (!dates.has(record.performed_on)) dates.set(record.performed_on,[]);
    dates.get(record.performed_on).push(record);
  }
  return [...dates].map(([date,entries])=>h("section",{className:"day",key:date},
    h("h2",null,h("time",{dateTime:date},showDate(date))),
    h("div",{className:"day-list"},entries.map(record=>h(TimelineCard,{key:record.id,record})))));
}

function TimelineCard({record}) {
  const saved=isSaved(record.id);
  const toggle=()=>{
    const key=bookmarkKey(record.id);
    if(saved)localStorage.removeItem(key);else localStorage.setItem(key,"1");
    if(platform42 && $("#scope").value==="saved") reloadTimelineFilter();
    else renderTimeline(JSON.parse(timeline.dataset.records));
  };
  return h("article",{className:"experiment-card"},h("span",{className:"project-tag"},record.project),
    h("h3",null,h("button",{className:"card-link",type:"button",onClick:()=>openDetail(record.id).catch(notify)},record.title)),
    record.problem&&h("p",{className:"card-problem"},record.problem),record.results&&h("p",{className:"card-result"},record.results),
    h("div",{className:"card-meta"},h("span",null,record.author),
      h("span",null,record.file_count+(record.file_count===1?" file":" files")),
      h("span",null,record.comment_count+(record.comment_count===1?" comment":" comments"))),
    h("button",{className:"plain bookmark",type:"button",onClick:toggle},saved?"Remove bookmark":"Bookmark"));
}

function renderReactTimeline(records) {
  if (!timelineMount?.isConnected) {
    timelineRoot?.unmount();
    timelineMount=element("div");
    timeline.replaceChildren(timelineMount);
    timelineRoot=ReactDOM.createRoot(timelineMount);
  }
  if(!platform42)$("#result-count").textContent=records.length+(records.length===1?" record":" records");
  timelineRoot.render(h(Timeline,{records}));
}

function openPlatform(title,Component,props) {
  $("#platform-title").textContent=title;
  if(!platformRoot)platformRoot=ReactDOM.createRoot($("#platform-root"));
  platformRoot.render(h(Component,props));
  if(!$("#platform-dialog").open)$("#platform-dialog").showModal();
}
$("#platform-dialog").addEventListener("close",()=>platformRoot?.render(null));

function Input({label,name,value,type="text",...attributes}) {
  return h("label",null,label,h("input",{name,type,defaultValue:value,...attributes}));
}
function Choice({label,name,value,options}) {
  return h("label",null,label,h("select",{name,defaultValue:value},options.map(([id,text])=>h("option",{key:id,value:id},text))));
}
function Message({error, waiting="Loading…"}) {
  return h("p",{className:error?"form-error":"hint",role:error?"alert":"status"},error||waiting);
}
function Mutation({children,action,submit,secondary=false}) {
  const [busy,setBusy]=React.useState(false);
  const [error,setError]=React.useState("");
  async function save(event){
    event.preventDefault();
    setBusy(true);setError("");
    try{await action(Object.fromEntries(new FormData(event.currentTarget)));}
    catch(failure){setError(failure.message);}
    finally{setBusy(false);}
  }
  return h("form",{className:"platform-form",onSubmit:save},children,
    h(Action,{type:"submit",primary:!secondary,disabled:busy},busy?"Saving…":submit),
    error&&h(Message,{error}));
}
function useResource(route) {
  const [data,setData]=React.useState(null);
  const [error,setError]=React.useState("");
  const [revision,reload]=React.useReducer(x=>x+1,0);
  React.useEffect(()=>{
    let active=true;
    api(route).then(value=>{if(active){setData(value);setError("");}},
      failure=>{if(active)setError(failure.message);});
    return ()=>{active=false;};
  },[route,revision]);
  return {data,error,reload};
}
const memberRoles=[["editor","Editor"],["viewer","Viewer"]];
const siteRoles=[["member","Member"],["admin","Administrator"]];

function WorkspaceManager({id}) {
  const base="/api/workspaces/"+id;
  const {data,error,reload}=useResource(base+"/manage");
  if(!data)return h(Message,{error});
  const update=async (path,method,values)=>{await api(base+path,method,values);reload();};
  return h(React.Fragment,null,error&&h(Message,{error}),
    h("section",{className:"detail-section"},h("h3",null,"Workspace name"),
      h(Mutation,{key:data.name,submit:"Save workspace name",action:async values=>{
        await update("/manage","PUT",values);await openWorkspaceList(id);
      }},h(Input,{label:"Name",name:"name",value:data.name,required:true,maxLength:100}))),
    h("section",{className:"detail-section"},h("h3",null,"Members"),
      data.members.map(member=>h("article",{key:member.id,className:"team-task"},
        h("h4",null,member.name),h("p",{className:"hint"},member.email),
        member.role==="owner"?h("p",null,"Owner"):h(React.Fragment,null,
          h(Mutation,{key:member.role,submit:"Save role",action:values=>update("/members/"+member.id,"PUT",values)},
            h(Choice,{label:"Workspace role for "+member.name,name:"role",value:member.role,options:memberRoles})),
          h(Mutation,{submit:"Remove "+member.name,secondary:true,action:async()=>{
            if(window.confirm("Remove "+member.name+"? The invite code will change.")){
              await update("/members/"+member.id,"DELETE");await openWorkspaceList(id);
            }
          }})))),
      h(Mutation,{submit:"Add member",action:values=>update("/members","POST",values)},
        h(Input,{label:"Existing account email",name:"email",type:"email",required:true,maxLength:254}),
        h(Choice,{label:"New member role",name:"role",options:memberRoles}))),
    h("details",{className:"advanced"},h("summary",null,"Delete workspace"),
      h(Mutation,{submit:"Delete workspace and its records",secondary:true,action:async values=>{
        await api(base+"/manage","DELETE",values);$("#platform-dialog").close();await openWorkspaceList();
      }},h(Input,{label:"Type "+data.name+" to confirm",name:"confirm",required:true,maxLength:100}))));
}

function AccountManager() {
  const base="/api/admin/users";
  const {data,error,reload}=useResource(base);
  if(!data)return h(Message,{error});
  const update=async (id,method,values)=>{await api(id?base+"/"+id:base,method,values);reload();};
  return h(React.Fragment,null,error&&h(Message,{error}),
    h("section",{className:"detail-section"},h("h3",null,"Create account"),
      h(Mutation,{submit:"Create account",action:values=>update(null,"POST",values)},
        h(Input,{label:"Name",name:"name",required:true,maxLength:80}),
        h(Input,{label:"Email",name:"email",type:"email",required:true,maxLength:254}),
        h(Input,{label:"Initial password",name:"password",type:"password",required:true,minLength:10,maxLength:128,autoComplete:"new-password"}),
        h(Choice,{label:"Site role",name:"role",options:siteRoles}))),
    data.map(user=>h("details",{key:user.id,className:"advanced"},h("summary",null,user.name+" · "+user.email),
      h(Mutation,{submit:"Save account",action:values=>update(user.id,"PUT",values)},
        h(Input,{label:"Display name",name:"name",value:user.name,required:true,maxLength:80}),
        h(Choice,{label:"Site role",name:"role",value:user.role,options:siteRoles})),
      user.id!==state.user.id&&h(Mutation,{submit:"Delete account",secondary:true,action:values=>update(user.id,"DELETE",values)},
        h(Input,{label:"Type the email to delete this account",name:"confirm",required:true})))));
}

function BarChart({title,rows}) {
  const [selected,setSelected]=React.useState(null);
  const max=rows.reduce((top,row)=>Math.max(top,row.count),1);
  const active=rows.find(row=>row.label===selected);
  return h("section",{className:"detail-section"},h("h3",null,title),
    rows.length?h("div",{className:"platform-bars"},rows.map(row=>
      h("button",{key:row.label,type:"button","aria-pressed":selected===row.label,onClick:()=>setSelected(row.label)},
        h("span",null,row.label),h("meter",{max,value:row.count,"aria-label":row.label}),h("strong",null,row.count))))
      :h("p",{className:"hint"},"No activity in this view."),
    active&&h("p",{role:"status",className:"hint"},active.label+" · "+active.count));
}

function ActivityDashboard({id}) {
  const [dates,setDates]=React.useState({start:"",end:""});
  const {data,error,reload}=useResource("/api/workspaces/"+id+"/analytics?"+new URLSearchParams(dates));
  React.useEffect(()=>{
    const refresh=event=>{if(event.detail===id)reload();};
    window.addEventListener("labtrace:workspace-updated",refresh);
    return ()=>window.removeEventListener("labtrace:workspace-updated",refresh);
  },[id,reload]);
  return h(React.Fragment,null,
    h("form",{className:"workspace-review",onSubmit:event=>{
      event.preventDefault();
      const next=Object.fromEntries(new FormData(event.currentTarget));
      if(next.start===dates.start&&next.end===dates.end)reload();else setDates(next);
    }},h(Input,{label:"From",type:"date",name:"start"}),h(Input,{label:"Through",type:"date",name:"end"}),
    h(Action,{type:"submit"},"Apply dates")),error&&h(Message,{error}),
    data&&h(React.Fragment,null,h("p",{className:"hint"},data.start+" through "+data.end),
      h(Action,{onClick:()=>{
        const quote=value=>'"'+String(value).replaceAll('"','""')+'"';
        const rows=Object.entries({records:data.records,activity:data.activity,open:data.open})
          .flatMap(([group,items])=>items.map(row=>[group,row.label,row.count].map(quote).join(",")));
        download("labtrace-activity.csv","text/csv","category,label,count\n"+rows.join("\n"));
      }},"Export CSV"),
      h(BarChart,{title:"Records by type",rows:data.records}),
      h(BarChart,{title:"Recent workspace activity",rows:data.activity}),
      h(BarChart,{title:"Open work now",rows:data.open})));
}

function syncPlatformAccount() {
  if(!platform42)return;
  $("#site-admin").hidden=state.user?.role!=="admin";
  if(!state.user){workspaceStream?.close();workspaceStream=null;streamWorkspace=null;}
}
function syncPlatformWorkspace() {
  if(!platform42)return;
  const workspace=state.workspace;
  $("#workspace-manage").hidden=workspace?.role!=="owner";
  $("#invite-button").hidden=workspace?.role!=="owner";
  $("#workspace-analytics").hidden=!workspace;
  $("#new-experiment").hidden=workspace?.role==="viewer";
  $("#math-library-new").hidden=workspace?.role==="viewer";
  if(streamWorkspace===workspace?.id)return;
  workspaceStream?.close();workspaceStream=null;streamWorkspace=workspace?.id;
  if(!workspace)return;
  const stream=new EventSource("/api/workspaces/"+workspace.id+"/stream");
  workspaceStream=stream;
  const refresh=()=>{
    if(state.workspace?.id!==workspace.id)return;
    Promise.all([loadTimeline(),refreshComments()]).catch(notify);
    api("/api/workspaces").then(list=>{
      if (state.workspace?.id!==workspace.id) return;
      const current=list.find(item=>item.id===workspace.id);
      if(!current){initialize().catch(notify);return;}
      state.workspace=current;
      $("#workspace-name").textContent=current.name;
      if(state.detail)$("#comment-form").hidden=current.role==="viewer";
      syncPlatformWorkspace();
    }).catch(notify);
    if(!$("#math-library-view").hidden&&!$("#experiment-dialog").open)openMathematicsView().catch(notify);
    window.dispatchEvent(new CustomEvent("labtrace:workspace-updated",{detail:workspace.id}));
  };
  stream.addEventListener("ready",refresh);
  stream.addEventListener("changed",refresh);
  stream.addEventListener("access-ended",()=>{stream.close();streamWorkspace=null;initialize().catch(notify);});
  stream.addEventListener("error",()=>{
    if(stream.readyState!==EventSource.CLOSED || workspaceStream!==stream)return;
    setTimeout(()=>{
      if(workspaceStream!==stream || state.workspace?.id!==workspace.id)return;
      streamWorkspace=null;
      syncPlatformWorkspace();
    },3000);
  });
}

if (platform42) {
  window.addEventListener("online", () => {
    if (!state.workspace) return;
    workspaceStream?.close();
    streamWorkspace = null;
    syncPlatformWorkspace();
  });
  window.addEventListener("offline", () => {
    workspaceStream?.close();
    workspaceStream = null;
    streamWorkspace = null;
  });
}

function uploadRecord(route,method,payload) {
  if(!platform42)return api(route,method,payload);
  return new Promise((resolve,reject)=>{
    const xhr=new XMLHttpRequest();
    const label=$("#upload-progress-label");
    const progress=$("#upload-progress");
    label.hidden=false;progress.value=0;
    xhr.open(method,route);xhr.timeout=120000;xhr.setRequestHeader("Content-Type","application/json");
    xhr.upload.onprogress=event=>{if(event.lengthComputable)progress.value=100*event.loaded/event.total;};
    xhr.onload=()=>{
      try{
        const data=JSON.parse(xhr.responseText);
        if(xhr.status>=200&&xhr.status<300)resolve(data);else reject(new Error(data.error||"Could not save the record."));
      }catch{reject(new Error("The server did not return a valid response."));}
    };
    xhr.onerror=xhr.ontimeout=()=>reject(new Error("The upload lost its connection."));
    xhr.onloadend=()=>{label.hidden=true;};
    xhr.send(JSON.stringify(payload));
  });
}

const supportedExtensions=/\.(jpe?g|png|webp|pdf|zip|docx|xlsx|odt|ods|txt|md|tex|bib|csv|tsv|json|py|js|css|html|c|cpp|h|m|log|ipynb)$/i;
async function validateUploadSelection(files,photos) {
  const selectedPhotos=new Set(photos);
  for(const file of files){
    if(!supportedExtensions.test(file.name))throw new Error(file.name+" is not a supported attachment type.");
    if(selectedPhotos.has(file)&&!/\.(jpe?g|png|webp)$/i.test(file.name))throw new Error(file.name+" must be a JPEG, PNG or WebP image.");
    if(/\.(jpe?g|png|webp|pdf|zip|docx|xlsx|odt|ods)$/i.test(file.name)){
      const header=new Uint8Array(await file.slice(0,12).arrayBuffer());
      const text=String.fromCharCode(...header);
      const valid=/\.jpe?g$/i.test(file.name)?header[0]===255&&header[1]===216&&header[2]===255
        :/\.png$/i.test(file.name)?header[0]===137&&text.slice(1,4)==="PNG"
        :/\.webp$/i.test(file.name)?text.startsWith("RIFF")&&text.slice(8)==="WEBP"
        :/\.pdf$/i.test(file.name)?text.startsWith("%PDF-"):text.startsWith("PK");
      if(!valid)throw new Error(file.name+" does not match its file format.");
    }else{
      try{
        const source=new TextDecoder("utf-8",{fatal:true}).decode(await file.arrayBuffer());
        if(source.includes("\0"))throw new Error("Binary data");
        if(/\.(json|ipynb)$/i.test(file.name))JSON.parse(source);
        if(/\.csv$/i.test(file.name)){
          const data=parseCsv(source);
          if(data.rows.some(row=>row.length!==data.columns.length))throw new Error("Inconsistent CSV columns");
        }
      }catch{
        throw new Error(file.name+" is not valid UTF-8 or does not match its format.");
      }
    }
  }
}
if(platform42){
  $("#workspace-manage").onclick=()=>openPlatform("Manage workspace",WorkspaceManager,{id:state.workspace.id});
  $("#site-admin").onclick=()=>openPlatform("Manage accounts",AccountManager);
  $("#workspace-analytics").onclick=()=>openPlatform("Activity dashboard",ActivityDashboard,{id:state.workspace.id});
  api("/api/capabilities").then(options=>{$("#github-sign-in").hidden=!options.github_oauth;}).catch(notify);
  syncPlatformAccount();
}
