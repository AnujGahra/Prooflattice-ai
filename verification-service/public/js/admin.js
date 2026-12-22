const token=sessionStorage.getItem('prooflattice_token');
if(!token) location.replace('index.html');
const $=s=>document.querySelector(s);
function showAdminError(message){const el=$('#err');el.textContent=message;el.classList.remove('hidden');}
function readableError(error, fallback){return error instanceof TypeError?fallback:error.message||fallback;}
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let activeUrls=[];
let currentReport={id:null,name:''};
let showingHistory=false;
let items=[],filter='ALL';
const kind=r=>r==='VALID'||r==='INVALID'?r:'MANUAL_REVIEW';
async function api(url){
 const r=await fetch(url,{headers:{Authorization:'Bearer '+token}});
 if(r.status===401){sessionStorage.removeItem('prooflattice_token');sessionStorage.removeItem('prooflattice_email');location.replace('index.html');throw Error('login');}
 if(!r.ok)throw Error((await r.json().catch(()=>({}))).error||'Unable to complete the request. Please try again.');
 return r;
}
function badge(v){return `<span class="badge ${v==='VALID'?'b-VALID':v==='INVALID'?'b-INVALID':'b-REVIEW'}">${esc(String(v||'REVIEW').replace(/_/g,' '))}</span>`;}
function resultPill(check,reason=''){
 const items=Array.isArray(check)?check:[check];
 const statuses=items.map(x=>x&&typeof x==='object'?(x.status||''):'');
 const status=statuses.includes('INVALID')?'INVALID':statuses.includes('MANUAL_REVIEW')?'MANUAL_REVIEW':(statuses.length&&statuses.every(x=>x==='MATCHED')?'MATCHED':'');
 const ok=Array.isArray(check)?items.every(x=>!!x?.ok):(check&&typeof check==='object'?!!check.ok:!!check);
 const review=status==='MANUAL_REVIEW'||status==='REVIEW'||/readable|not reliably|not found|could not|disagree/i.test(reason);
 const label=status==='MATCHED'||(ok&&!review)?'MATCHED':review?'REVIEW':'NOT MATCHED';
 const cls=label==='MATCHED'?'matched':label==='REVIEW'?'review':'mismatch';
 return `<span class="result-pill ${cls}">${label}</span>`;
}
const showDate=v=>{const m=String(v||'').match(/^(\d{4})-(\d\d)-(\d\d)$/);return m?`${m[3]}/${m[2]}/${m[1]}`:v||'';};
const NOT_FOUND='<span class="nf">Not found</span>';
function dataCard(title,subtitle,rows){
 return `<section class="extract-card"><div class="extract-head"><h4>${esc(title)}</h4><small>${esc(subtitle)}</small></div><dl>${rows.map(([k,v])=>`<div><dt>${esc(k)}</dt><dd>${v?esc(v):NOT_FOUND}</dd></div>`).join('')}</dl></section>`;
}
async function refresh(){
 try{
  const list=await api(showingHistory?'/api/admin/history':'/api/admin/submissions').then(r=>r.json());
  items=list.items;$('#err').classList.add('hidden');
  $('#history').textContent=showingHistory?'Back to current':'History';
  render();
 }catch(e){if(e.message!=='login'){showAdminError(readableError(e,'Unable to connect to the verification service. Check that it is running, then press Refresh.'));}}
}
function render(){
  const q=$('#search').value.trim().toLowerCase();
  $('#stats').innerHTML=[['ALL','All'],['VALID','Valid'],['MANUAL_REVIEW','Manual review'],['INVALID','Invalid']].map(([k,l])=>`<button type="button" class="stat s-${k}" data-filter="${k}" aria-pressed="${filter===k}"><b>${k==='ALL'?items.length:items.filter(x=>kind(x.recommendation)===k).length}</b>${l}</button>`).join('');
  document.querySelectorAll('[data-filter]').forEach(b=>b.onclick=()=>{filter=b.dataset.filter;render();});
  const shown=items.filter(x=>(filter==='ALL'||kind(x.recommendation)===filter)&&[x.full_name,x.email,x.job_id,x.college_name].join(' ').toLowerCase().includes(q));
  $('#empty').classList.toggle('hidden',shown.length>0);
  $('#empty').textContent=items.length?'No reviews match this search or filter.':'No submissions found.';
  $('#rows').innerHTML=shown.map(x=>`<tr>
   <td><div class="nm">${esc(x.full_name||'Participant')}</div><div class="sm">${esc(x.email)} · Job ${esc(x.job_id || x.user_id)}</div></td>
   <td><div class="registration-cell"><div>${esc(x.college_name||'—')}<div class="sm">${esc(x.mobile||'')}</div></div><button class="icon-btn" type="button" title="View ID document and degree certificate" aria-label="View documents" data-view="${esc(x.id)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg></button></div></td>
   <td>${badge(x.recommendation)}${x.fake_document?'<div class="fake-tag">DOCUMENT FLAGGED</div>':''}</td>
   <td><div class="validation-list">${[['ID name',x.name_on_id_status],['Date of birth',x.date_of_birth_status],['Certificate name',x.name_on_degree_status],['College',x.college_status],['Domain',x.domain_status]].map(([label,st])=>`<span class="${st==='MATCHED'?'check-ok':st==='MANUAL_REVIEW'?'check-review':'check-fail'}"><i>${st==='MATCHED'?'✓':st==='MANUAL_REVIEW'?'!':'✕'}</i> ${label}</span>`).join('')}</div></td>
   <td><button class="btn sm" type="button" data-report="${esc(x.id)}">Report</button></td></tr>`).join('');
  document.querySelectorAll('[data-report]').forEach(b=>b.onclick=()=>detail(b.dataset.report));
  document.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>showDocuments(b.dataset.view,'Participant documents'));
}
async function detail(id){
 try{
  const s=(await api('/api/admin/submissions/'+id).then(r=>r.json())).submission;
  const c=s.checks||{},e=s.extracted||{},ed=s.extracted_data||{},name=s.name||s.full_name||'Participant';
  const idData=ed.id_document||{},deg=ed.degree_certificate||{};
  const sent={job_id:s.job_id,recommendation:s.recommendation,fake_document:s.fake_document,extracted_data:ed,validation_summary:s.validation_summary};
  const rows=[
   ['Name (ID document)',name,idData.name,c.name_on_id],
   ['Date of birth',showDate(s.date_of_birth),idData.date_of_birth||c.date_of_birth?.value,c.date_of_birth],
   ['Name (certificate)',name,deg.name,c.name_on_degree],
   ['College name',s.college_name,deg.college_name,c.college],
   ['Domain / branch',s.domain,deg.domain,c.domain]
  ];
  const html=`<div class="modal report-modal" role="dialog" aria-modal="true" aria-label="Verification report">
   <div class="modal-h report-head"><div><div class="eyebrow">VERIFICATION REPORT · ${esc(s.job_id || s.user_id)}</div><div class="report-title-line"><h3>${esc(name)}</h3>${badge(s.recommendation)}</div></div><div class="report-actions">${s.history_only?'':'<button class="btn sm outline" id="docs">View documents</button>'}<button class="btn sm outline" id="close">Close</button></div></div>
   <div class="modal-b report-body">
    ${s.fake_document?.detected?`<div class="fake-alert" role="alert"><strong>Document marker detected</strong>${s.fake_document.documents.map(d=>`<span>${esc(d.label)} is marked: ${esc(d.marks.join(', '))}</span>`).join('')}</div>`:''}
    <section class="report-summary"><strong>AI recommendation</strong>${badge(s.recommendation)}<p>${esc(s.reason||'Verification completed.')}</p></section>
    <div class="sec report-section-title">What the AI extracted from the documents</div>
    <div class="extract-grid">
     ${dataCard('AI extracted from ID','Name and date of birth',[['Name',idData.name],['Date of birth',idData.date_of_birth]])}
     ${dataCard('AI extracted from certificate','Name, college, domain, grades and year',[['Name',deg.name],['College name',deg.college_name],['Domain',deg.domain],...(!deg.cgpa&&deg.division?[['Division / Class',deg.division]]:[['CGPA',deg.cgpa],...(deg.division?[['Division / Class',deg.division]]:[])]),['DGPA',deg.dgpa],['Academic year',deg.academic_year]])}
    </div>
    <div class="sec report-section-title">Matching with registration</div>
    <div class="tbl-wrap report-table-wrap"><table class="report match-report"><thead><tr><th>Field</th><th>Registered</th><th>Read from document</th><th>Result</th></tr></thead><tbody>
     ${rows.map(([label,registered,found,check])=>`<tr><td><strong>${label}</strong></td><td>${esc(registered||'Not provided')}</td><td>${esc(found||'Not extracted')}</td><td>${resultPill(check,check?.reason||'')}${check?.reason?`<small class="why">${esc(check.reason)}</small>`:''}</td></tr>`).join('')}
    </tbody></table></div>
    <details class="json-box" open><summary>JSON returned to the registration system (ProofLattice Portal)</summary><pre>${esc(JSON.stringify(sent,null,2))}</pre></details>
   </div>
  </div>`;
  currentReport={id,name};$('#modal').innerHTML=html;$('#modal').classList.remove('hidden');$('#close').onclick=close; if($('#docs')) $('#docs').onclick=()=>showDocuments(id,name);
 }catch(e){if(e.message!=='login')showAdminError(readableError(e,'Unable to load the verification report. Please try again.'));}
}
async function showDocuments(id,name){
 try{
  $('#modal').innerHTML=`<div class="modal documents-modal" role="dialog" aria-modal="true" aria-label="Participant documents">
   <div class="modal-h report-head"><div><div class="eyebrow">DOCUMENT VIEWER</div><h3>${esc(name)}</h3></div><div class="report-actions"><button class="btn outline sm" id="back-report">Back</button><button class="btn outline sm" id="close">Close</button></div></div>
   <div class="modal-b documents-body"><div class="document-grid"><section class="document-panel"><h4>ID document</h4><div class="document-frame" id="id-frame">Loading…</div></section><section class="document-panel"><h4>Degree certificate</h4><div class="document-frame" id="degree-frame">Loading…</div></section></div></div>
  </div>`;
  $('#modal').classList.remove('hidden');
  $('#back-report').onclick=()=>detail(id);$('#close').onclick=close;
  for(const kind of ['id','degree']){
   const r=await api(`/api/admin/submissions/${encodeURIComponent(id)}/file/${kind}`);
   const blob=await r.blob(),url=URL.createObjectURL(blob);activeUrls.push(url);
   const frame=$(`#${kind}-frame`);
   if(!frame)return; // viewer was closed while loading
   if(blob.type==='application/pdf'||blob.type.includes('pdf'))frame.innerHTML=`<iframe title="${kind} document" src="${url}"></iframe>`;
   else frame.innerHTML=`<img alt="${kind} document" src="${url}">`;
  }
 }catch(e){console.error(e);document.querySelectorAll('.document-frame').forEach(x=>x.textContent='Document unavailable. The temporary review may have expired.');}
}
function revokeUrls(){activeUrls.forEach(u=>URL.revokeObjectURL(u));activeUrls=[];}
function close(){revokeUrls();$('#modal').classList.add('hidden');$('#modal').innerHTML='';}
$('#modal').onclick=e=>{if(e.target.id==='modal')close();};
$('#refresh').onclick=refresh;
$('#search').oninput=render;
document.addEventListener('keydown',e=>{if(e.key==='Escape')close();});
$('#history').onclick=()=>{showingHistory=!showingHistory;refresh();};
$('#logout').onclick=()=>{sessionStorage.removeItem('prooflattice_token');sessionStorage.removeItem('prooflattice_email');location.replace('index.html');};
$('#who').textContent=sessionStorage.getItem('prooflattice_email')||'Administrator';
refresh();setInterval(refresh,15000);
