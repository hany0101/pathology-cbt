import {
  CH_MAP, isAdmin, sha256, showToast, state
} from './app.js';
import {
  StudyBank, cbtSupplements, loadDriveImage, srcNotes, srcReason
} from './study.js';
import {
  modeBank, sourceGuide
} from './review.js';
import {
  EXCLUDED, FALLBACK_QUESTIONS, QUESTIONS
} from './sync.js';
import {
  modePractice, modeRows
} from './exam.js';

/* Account-scoped interval review. Stored separately from source annotations and exam results. */
const SR_STUDY=false;
const srSteps=[1,3,7,14,30];
const srMemory=new Map(),srFallback=new Set();
function srMe(){return SR_STUDY?currentUser:state.user}
function srOwner(){const me=srMe();return me?.id?'user:'+encodeURIComponent(me.id):'guest'}
function srKey(part){return 'pathology_sr_v1:'+srOwner()+':'+part}
function srRead(key,otherwise){
 try{
  const value=srFallback.has(key)?srMemory.get(key):localStorage.getItem(key);
  return value==null?otherwise:JSON.parse(value)??otherwise;
 }catch(_){return otherwise}
}
function srStoreGet(part,otherwise){return srRead(srKey(part),otherwise)}
function srStoreSet(part,value){
 if(part==='schedule')srPins=null;
 const key=srKey(part);
 const text=JSON.stringify(value);
 try{
  localStorage.setItem(key,text);
  srFallback.delete(key);srMemory.delete(key);
  return true;
 }catch(_){
  srMemory.set(key,text);srFallback.add(key);
  return false;
 }
}
function srSchedule(){
 const raw=srStoreGet('schedule',{});
 return (raw&&typeof raw==='object'&&!Array.isArray(raw))?raw:{};
}
function srOtherProgress(){
 if(SR_STUDY){
  const id=srMe()?.id;
  const v=id?srRead('path_cbt_udata_'+id,{}):{};
  return {wrongNotes:v.wrongNotes||{},bookmarks:v.bookmarks||[]};
 }
 const r=srRead('robbins_progress_v4:checked:'+srOwner(),{})?.progress||{};
 return {textAnnotations:r.textAnnotations||{},customOcclusions:r.customOcclusions||{},wrongNotes:r.wrongNotes||{},bookmarks:r.bookmarks||{}};
}
function srMiss(id){
 if(!/^q:.+/.test(id))return;
 const store=srSchedule(),prev=store[id]||{};
 store[id]={p:prev.p||0,w:1,n:0,d:0,t:Date.now()};
 srStoreSet('schedule',store);
}
let srPins=null;
function srPinned(id){
 const owner=srOwner();
 if(!srPins||srPins.owner!==owner){
  srPins={owner,store:srSchedule()};
  Promise.resolve().then(()=>{srPins=null});
 }
 return !!srPins.store[id]?.p;
}
function srPin(id){
 if(!/^q:.+/.test(id))return false;
 const store=srSchedule();
 const prev=store[id]||{},p=prev.p?0:1;
 if(!p&&!prev.w)delete store[id];
 else store[id]={...prev,p,t:Date.now()};
 const saved=srStoreSet('schedule',store);
 showToast((p?'간격 복습에 추가했습니다.':'직접 추가 표시를 해제했습니다.')+(saved?'':' 저장 공간이 부족해 이 창에만 유지됩니다.'));
 return !!p;
}
function srDayLabel(timestamp){
 if(!timestamp)return '';
 const date=new Date(timestamp);
 return (date.getFullYear()===new Date().getFullYear()?'':date.getFullYear()+'년 ')+(date.getMonth()+1)+'월 '+date.getDate()+'일 '+String(date.getHours()).padStart(2,'0')+':'+String(date.getMinutes()).padStart(2,'0')+(timestamp-Date.now()<60000?':'+String(date.getSeconds()).padStart(2,'0'):'');
}
// Anki SM-2 review intervals with single-step graduation and timed, in-session retries.
// https://docs.ankiweb.net/faqs/what-spaced-repetition-algorithm
// https://docs.ankiweb.net/faqs/due-times-after-a-break
const srRatings=[['again','다시'],['hard','어려움'],['good','알맞음'],['easy','쉬움']];
const srMaxDays=36500;
const srRetryMs={again:60000,hard:300000};
function srCalendarDay(ms){
 const x=new Date(ms);
 return Date.UTC(x.getFullYear(),x.getMonth(),x.getDate())/86400000;
}
function srInterval(prev){
 if(!prev)return 0;
 if(Number.isInteger(prev.days)&&prev.days>=0)return Math.min(prev.days,srMaxDays);
 // v1 stored the NEXT ladder index. At the last index, 14, 30 and 60 days
 // all looked identical. Recover the actual interval without moving any due date.
 if(Number.isFinite(prev.d)&&Number.isFinite(prev.t)&&prev.d>prev.t){
  if(prev.d-prev.t<43200000)return 0;
  const days=srCalendarDay(prev.d)-srCalendarDay(prev.t);
  if(days>0)return Math.min(days,srMaxDays);
 }
 return srSteps[prev.n-1]||0;
}
function srRetryGrade(prev){
 return prev?.repeat==='again'||prev?.repeat==='hard'?prev.repeat:'';
}
function srPlan(prev,grade,now=Date.now()){
 const base=srInterval(prev),pending=srRetryGrade(prev);
 const ease=Number.isInteger(prev?.ease)&&prev.ease>=130?prev.ease:250;
 // Hard and Again repeat until the card is resolved. Count the ease penalty
 // only once on a mature card, even if it takes many attempts to recover.
 if(grade==='again'||grade==='hard'){
  const fail=grade==='again'||pending==='again';
  const penalty=!base?0:!pending?(fail?20:15):pending==='hard'&&fail?5:0;
  return {repeat:grade,days:fail?0:base,ease:Math.max(130,ease-penalty),caption:srRetryMs[grade]/60000+'분'};
 }
 if(grade!=='good'&&grade!=='easy')throw new RangeError('지원하지 않는 평가입니다.');
 const easy=grade==='easy';
 let days,after=ease;
 if(!base){
  // First graduation or relearning after a lapse.
  days=easy?3:1;
 }else if(pending){
  // Settling a difficult card is ONE review, not another full success.
  const hard=Math.max(base+1,Math.round(base*1.2));
  days=easy?Math.max(hard+1,Math.round(hard*1.3)):hard;
 }else{
  const late=Number.isFinite(prev.d)&&prev.d>0?Math.max(0,srCalendarDay(now)-srCalendarDay(prev.d)):0;
  const good=Math.max(base+1,Math.round((base+late/2)*ease/100));
  days=easy?Math.max(good+1,Math.round((base+late)*ease/100*1.3)):good;
  if(easy)after+=15;
 }
 days=Math.min(days,srMaxDays);
 return {repeat:'',days,ease:after,caption:days+'일'};
}
function srNext(prev,grade,now=Date.now(),previewAt=now){
 const {repeat,days,ease}=srPlan(prev,grade,previewAt);
 const due=new Date(now);
 // On re-entry only elapsed retries are due. Within an active session,
 // unelapsed retries can be pulled forward when other work runs out.
 if(repeat)due.setTime(now+srRetryMs[repeat]);
 else due.setDate(due.getDate()+days);
 const n=Math.min(srSteps.length-1,srSteps.filter(step=>step<=days).length);
 return {...prev,d:due.getTime(),t:now,n,days,ease,repeat};
}

function srDue(card,records,now=Date.now()){
 const x=records[card.id]?.d;
 return !Number.isFinite(x)||x<=now;
}
function srScoped(cards,{kind='mix',chapter='',include=false},records){
 return cards.filter(c=>{
  if(chapter&&chapter!==c.chapter)return false;
  if(!['q','mask'].includes(c.kind)||(kind!=='mix'&&kind!==c.kind))return false;
  if(c.kind==='mask')return true;
  const r=records[c.id];
  return !!(c.wrong||r?.w||r?.p||srRetryGrade(r)||(include&&c.bookmark));
 });
}
function srShuffle(arr){
 const list=arr.slice();
 for(let i=list.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[list[i],list[j]]=[list[j],list[i]]}
 return list;
}
function srQueue(cards,records,count,free=false,now=Date.now()){
 const items=free?cards:cards.filter(c=>srDue(c,records,now));
 // Prioritize unresolved retries when resuming a limited session. Alternate
 // questions and masks within the pending group, then within other due cards.
 if(!free&&items.some(c=>srRetryGrade(records[c.id]))){
  const pending=[],other=[];
  for(const c of items)(srRetryGrade(records[c.id])?pending:other).push(c);
  const first=srInterleave(pending,records,count,false,now);
  return first.concat(srInterleave(other,records,count-first.length,false,now));
 }
 return srInterleave(items,records,count,free,now);
}
function srInterleave(items,records,count,free,now){
 const order=a=>srShuffle(a).sort((x,y)=>free?0:(records[x.id]?.d||now)-(records[y.id]?.d||now));
 const masks=order(items.filter(x=>x.kind==='mask')),questions=order(items.filter(x=>x.kind!=='mask'));
 // Alternate each type when both are present, including in a short session.
 const result=[];
 let i=0,j=0;
 while((i<masks.length||j<questions.length)&&result.length<count){
  if(j<questions.length)result.push(questions[j++]);
  if(i<masks.length&&result.length<count)result.push(masks[i++]);
 }
 return result;
}
function srEscape(text){return String(text??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]))}
function srGetName(c){
 if(!c)return '단원 미지정';
 const part=c.match(/^ch0?([1-9]\d?)$/i);
 if(!part)return ({fo01:'법의학',cy01:'부인과 세포병리',cy02:'비부인과 세포병리',prac:'실무'})[c]||c;
 const id='ch'+part[1].padStart(2,'0');
 const name=SR_STUDY?getChapterCatalogEntry(id)?.ko:CH_MAP[id];
 return 'Ch '+id.slice(2)+(name?' · '+String(name).replace(/^\s*Ch\s*\d+\.?\s*/i,''):'');
}
// Read only the lesson bank, never credentials from the companion app.
function srReadDb(dbName,store,key){
 return new Promise(resolve=>{
  let db,done=false;
  function finish(value){if(done)return;done=true;clearTimeout(timer);try{db?.close?.()}catch(_){}resolve(value)}
  const timer=setTimeout(()=>finish(null),4000);
  try{
   const r=indexedDB.open(dbName);
   r.onupgradeneeded=()=>{try{r.transaction.abort()}catch(_){}};
   r.onerror=r.onblocked=()=>finish(null);
   r.onsuccess=()=>{
    db=r.result;
    if(done){db?.close?.();return}
    try{
     const cache=db.transaction(store,'readonly').objectStore(store);
     const op=key==null?cache.getAll():cache.get(key);
     op.onsuccess=()=>finish(op.result);op.onerror=()=>finish(null);
    }catch(_){finish(null)}
   };
  }catch(_){finish(null)}
 });
}
const srExtraPacks=new Map();
function srMergeLessons(...lists){
 const out=new Map();
 for(const arr of lists)if(Array.isArray(arr))for(const p of arr){
  if(p&&p.packId&&p.packId!=='starter_guide'&&Array.isArray(p.cards))out.set(p.packId,p);
 }
 return Array.from(out.values());
}
async function srLoadPacks(){
 if(SR_STUDY)return srMergeLessons(state.packs,Array.from(srExtraPacks.values()));
 const [packs]=await Promise.all([srReadDb('RobbinsPackCacheDB','packs'),StudyBank.hydrate().catch(()=>null)]);
 return srMergeLessons(srRead('robbins_packs_v8',[]),packs,Array.from(srExtraPacks.values()));
}
function srAbsent(packs,marks,records){
 const ids=new Set(packs.map(p=>p.packId));
 const list=SR_STUDY?state.packsMeta:srRead('robbins_manifest_v1',[]);
 const have=new Set(packs.map(p=>String(p.chapterId||'').toLowerCase()));
 const lacking=new Set((Array.isArray(list)?list:[]).filter(m=>m?.packId&&!ids.has(m.packId)).map(m=>String(m.chapterId||'').toLowerCase()));
 const keys=Object.keys(marks?.wrongNotes||{}).concat(Object.keys(marks?.bookmarks||{}),Object.keys(records));
 const wanted=new Set(srMaskChapters(marks));
 for(const k of keys){
  const part=k.match(/^(?:q:)?(?:PX:)?(?:RC4[_:-])?ch(\d{1,2})\b|^(?:q:)?(?:PX:)?(?:RC4[_:-])?ch(\d{1,2})[_:-]/i);
  if(part)wanted.add('ch'+(part[1]||part[2]).padStart(2,'0'));
 }
 return Array.from(wanted).filter(c=>/^ch\d{2}$/.test(c)&&(lacking.has(c)||!have.has(c)));
}
async function srLoadExtra(ch,signal){
 if(!/^ch\d{2}$/.test(ch))return false;
 const api=SR_STUDY?getEffectiveApiUrl():StudyBank.endpoint;
 if(!api)return false;
 const url=api+(api.includes('?')?'&':'?')+'action=chapter&chapterId='+encodeURIComponent(ch);
 const response=await fetch(url,{signal});
 if(!response.ok)return false;
 const data=await response.json();
 if(!data?.ok||!Array.isArray(data.packs))return false;
 let found=false;
 for(const p of data.packs){
  if(p?.packId&&String(p.chapterId||'').toLowerCase()===ch&&Array.isArray(p.cards)){
   srExtraPacks.set(p.packId,p);found=true;
  }
 }
 return found;
}


/* Shared question review. The regular exam and its grades stay independent. */
function srQText(value){
 return String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
/* Per-question reports. Only the explicit submit button sends a report. */
const questionReports=(()=>{
 const api='https://pathology-reports-ths-2612.compar1996.chatgpt.site/api/reports';
 const topics=['문제 지문','선지','정답','해설','도판','기타'];
 const icon='<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M8 19H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-6l-5 3z"/><path d="M12 7v4m0 3.5v.1"/></svg>';
 const drafts=new Map(),pending=new Map();
 const clean=(s,n=160)=>Array.from(String(s??'').replace(/[\u0000-\u001f\u007f\u2028-\u202e]+/g,' ').replace(/\s+/g,' ').trim()).slice(0,n).join('');
 const hex=arr=>Array.from(new Uint8Array(arr),x=>x.toString(16).padStart(2,'0')).join('');
 const title=site=>site==='study'?'병리 학습사이트':'CBT 문제은행';
 const allowed=()=>SR_STUDY?currentUser?.id?.toLowerCase()==='admin':isAdmin();
 let panel,active,trigger,owner,studyKey='',requestNo=0;
 const get=id=>panel.querySelector('#qr'+id);
 function control(id,mode,chapter='',opt={}){
  if(!id)return '';
  const info={ref:clean(id,240),mode:clean(mode,48),blind:!!opt.blind,unit:clean(chapter,96),part:clean(opt.part,90),number:clean(opt.number,32),
   order:Array.isArray(opt.order)&&opt.order.some((x,i)=>x!==i+1)?opt.order.slice(0,12).map(Number):[]};
  return '<button type="button" class="qr-trigger" aria-haspopup="dialog" data-qr-info="'+srQText(JSON.stringify(info))+'" title="문항 오류 신고">'+icon+'오류 신고</button>';
 }
 function setStudyKey(pw){
  if(SR_STUDY&&allowed()&&pw)studyKey=sha256HexSync('QUESTION_REPORTS_V1:'+sha256HexSync('PATH_CBT_ADMIN_V1:'+pw));
 }
 function close(){
  if(!panel?.open)return;
  const back=trigger;
  trigger=active=null;requestNo++;
  panel.close();panel.replaceChildren();
  if(back?.isConnected)back.focus({preventScroll:true});
 }
 function clearSession(){close();drafts.clear();pending.clear();studyKey='';owner=null}
 function status(s='',error=false){
  const el=get('Status');el.textContent=s;el.hidden=!s;el.classList.toggle('qr-error',error);
 }
 function start(button,state,heading,main,foot){
  if(panel?.open)return;
  if(owner!==srOwner()){drafts.clear();pending.clear()}
  owner=srOwner();trigger=button;active=state;
  if(!panel){
   panel=document.createElement('dialog');panel.id='qrDialog';panel.setAttribute('aria-labelledby','qrHeading');
   document.body.appendChild(panel);
   panel.addEventListener('keydown',e=>{
    e.stopPropagation();
    if(e.key==='Escape'&&!e.isComposing){e.preventDefault();close()}
    else if(e.key==='Enter'&&e.target.id==='qrPassword'&&!e.isComposing){e.preventDefault();get('Verify').click()}
   });
   panel.addEventListener('cancel',e=>{e.preventDefault();close()});
   panel.addEventListener('pointerdown',e=>e.stopPropagation());
   panel.addEventListener('click',click);
  }
  panel.className=state.inbox?'qr-inbox':'';
  panel.innerHTML='<header><h2 id="qrHeading" tabindex="-1">'+icon+heading+'</h2><button id="qrClose" type="button" aria-label="닫기">×</button></header>'+
   '<div class="qr-body">'+main+'</div><footer><p id="qrStatus" role="status" aria-live="polite" hidden></p><div class="qr-end">'+foot+'</div></footer>';
  panel.showModal();get('Heading').focus({preventScroll:true});
 }
 function open(button){
  let info;
  try{info=JSON.parse(button.dataset.qrInfo)}catch(_){return}
  if(!info?.ref||!Array.isArray(info.order))return;
  const {blind,ref,mode,unit,number,order,part}=info;
  const site=SR_STUDY?'study':'cbt',key=JSON.stringify([ref,order]);
  const meta={site,ref,mode,unit,part,number,order};
  const top=[number,blind?'':ref].filter(Boolean).join(' · ')||'현재 문항';
  const loc=[title(site),mode,blind?'':unit,blind?'':part].filter(Boolean).join(' · ');
  start(button,{meta,key},'문항 오류 신고',
   '<div class="qr-info"><strong>'+srQText(top)+'</strong><span>'+srQText(loc)+'</span></div>'+
   '<fieldset><legend>오류 유형 <small>여러 개 선택 가능</small></legend><div class="qr-tags">'+
    topics.map((s,i)=>'<button class="qr-tag" data-qr-topic="'+i+'" type="button" aria-pressed="false">'+s+'</button>').join('')+'</div></fieldset>'+
   '<div class="qr-caption"><label for="qrMemo">상세 내용</label><small id="qrLimit"></small></div>'+
   '<textarea id="qrMemo" rows="4" maxlength="400" aria-describedby="qrHelp" placeholder="예) ③번 선지와 해설의 설명이 서로 다릅니다."></textarea>'+
   '<small id="qrHelp">문항 정보와 신고 내용은 관리자만 확인합니다. 환자 정보나 개인정보는 적지 마세요.</small>',
   '<button type="button" data-qr-close>취소</button><button type="button" id="qrSend" class="qr-primary">신고 접수</button>');
  const saved=drafts.get(key);
  get('Memo').value=saved?.note||'';
  for(const t of saved?.topics||[])panel.querySelector('[data-qr-topic="'+topics.indexOf(t)+'"]')?.setAttribute('aria-pressed','true');
  get('Memo').addEventListener('input',update);update();
  if(pending.has(key))lockForm(true);
 }
 function update(){
  const v={note:get('Memo').value,topics:Array.from(panel.querySelectorAll('[data-qr-topic][aria-pressed=true]'),e=>topics[+e.dataset.qrTopic])};
  get('Limit').textContent=v.note.length+' / 400';status();
  const old=drafts.get(active.key);
  if(old?.note===v.note&&String(old?.topics)===String(v.topics))return;
  if(!v.note&&!v.topics.length)drafts.delete(active.key);
  else drafts.set(active.key,v);
 }
 function lockForm(on){
  for(const el of panel.querySelectorAll('.qr-tag,#qrSend,#qrMemo'))el.disabled=on;
  get('Send').textContent=on?'접수 중…':'신고 접수';
 }
 async function post(body){
  const ac=new AbortController(),timer=setTimeout(()=>ac.abort(),15000);
  try{
   const res=await fetch(api,{method:'POST',mode:'cors',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',cache:'no-store',
    headers:{'Content-Type':'text/plain;charset=UTF-8'},body:JSON.stringify(body),signal:ac.signal});
   if(!res.ok)throw {code:res.status};
   const d=await res.json();if(d?.ok!==true)throw Error();return d;
  }finally{clearTimeout(timer)}
 }
 async function send(){
  const {meta,key}=active,draft=drafts.get(key);
  if(!draft?.topics.length){status('오류 유형을 한 가지 이상 선택해 주세요.',true);return}
  if(!draft.note.trim()&&draft.topics.length===1&&draft.topics[0]==='기타'){
   status('확인할 내용을 적어 주세요.',true);get('Memo').focus();return;
  }
  if(pending.has(key))return;
  pending.set(key,draft);status();lockForm(true);
  try{
   if(!draft.submission)draft.submission=hex(crypto.getRandomValues(new Uint8Array(16)));
   await post({action:'create',...meta,topics:draft.topics,note:draft.note,submission:draft.submission});
   if(pending.get(key)!==draft)return;
   drafts.delete(key);
   if(active?.key===key&&owner===srOwner()){
    get('Heading').textContent='신고 접수 완료';
    panel.querySelector('.qr-body').innerHTML='<div class="qr-info"><strong>관리자에게 전달했습니다.</strong><span>문제를 풀던 화면으로 돌아갈 수 있습니다.</span></div>';
    panel.querySelector('.qr-end').innerHTML='<button type="button" class="qr-primary" data-qr-close>계속 풀기</button>';
    panel.querySelector('.qr-primary').focus({preventScroll:true});
   }
  }catch(e){
   if(pending.get(key)===draft&&active?.key===key){
    lockForm(false);status(e.code===429?'신고가 많아 잠시 후 다시 시도해 주세요.':'접수를 확인하지 못했습니다. 입력한 내용은 유지됩니다. 다시 시도해 주세요.',true);
   }
  }finally{if(pending.get(key)===draft)pending.delete(key)}
 }
 function inbox(button){
  if(!allowed())return;
  start(button,{inbox:true,filter:0,rows:[]},'문항 신고함',
   '<div class="qr-tabs">'+['미처리','처리 완료','전체'].map((t,i)=>'<button type="button" aria-pressed="'+(i===0)+'" data-qr-filter="'+[0,1,-1][i]+'">'+t+'</button>').join('')+'</div>'+
   '<div id="qrList"></div>',
   '<span id="qrCount"></span><button type="button" id="qrRefresh">새로고침</button><button type="button" class="qr-primary" data-qr-close>닫기</button>');
  load();
 }
 async function signed(params){
  if(!allowed())throw {code:403};
  const secret=SR_STUDY?studyKey:sha256('QUESTION_REPORTS_V1:'+state.adminToken);
  if(!secret)throw {code:403};
  const encoder=new TextEncoder();
  const key=await crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const data=JSON.stringify({...params,ts:Date.now()});
  const sig=hex(await crypto.subtle.sign('HMAC',key,encoder.encode('inbox-v1:'+data)));
  if(!allowed())throw {code:403};
  return post({data,sig});
 }
 function listItem(r){
  const loc=[title(r.site),r.mode,r.unit,r.part,r.number].filter(Boolean).join(' · ');
  const ord=r.order.length?'<small>선지 순서 (화면 → 원본)  '+srQText(r.order.map((n,i)=>(i+1)+'→'+n).join(', '))+'</small>':'';
  return '<article><div class="qr-caption"><strong>'+srQText(r.topics.join(' · '))+'</strong><small>'+srQText(new Date(r.created).toLocaleString('ko-KR',{dateStyle:'short',timeStyle:'short'}))+'</small></div>'+
    '<b>'+srQText(r.ref)+'</b><small>'+srQText(loc)+'</small>'+ord+
    (r.note?'<p>'+srQText(r.note)+'</p>':'')+
    '<div class="qr-end"><span>'+(r.done?'처리 완료':'미처리')+'</span><button type="button" data-qr-change="'+Number(r.seq)+'">'+(r.done?'미처리로 변경':'처리 완료')+'</button></div></article>';
 }
 function verifyPanel(invalid){
  studyKey='';
  get('List').innerHTML='<label for="qrPassword">관리자 비밀번호 확인</label><input type="password" id="qrPassword" autocomplete="current-password" placeholder="기존 관리자 비밀번호">'+
   '<small>이 탭에서 신고함을 처음 열 때 한 번 확인합니다. 비밀번호는 신고 서버로 보내지 않습니다.</small><button id="qrVerify" type="button" class="qr-primary">신고함 열기</button>';
  status(invalid?'인증되지 않았습니다. 비밀번호와 기기 시간을 확인해 주세요.':'',true);
 }
 async function load(more=false,change=null){
  if(!active?.inbox||!allowed()){clearSession();return}
  const st=active,seq=++requestNo;
  const ok=()=>active===st&&seq===requestNo&&allowed()&&owner===srOwner();
  if(SR_STUDY&&!studyKey)return verifyPanel(false);
  status(change?'처리 상태 변경 중…':'신고를 불러오는 중…');
  const list=get('List'),body=panel.querySelector('.qr-body'),scroll=body.scrollTop;
  const toggle=b=>panel.querySelectorAll('[data-qr-filter],#qrRefresh,[data-qr-change],#qrMore,#qrVerify').forEach(n=>n.disabled=b);
  toggle(true);
  if(!more&&!change){list.replaceChildren();st.rows=[];get('Count').textContent=''}
  try{
   if(change){
    await signed({action:'status',seq:change.seq,done:1-change.done});
    if(!ok())return;
    st.pending+=change.done===1?1:-1;
    change.done=1-change.done;
    if(st.filter!==-1)st.rows=st.rows.filter(x=>x!==change);
    if(st.rows.length){
     render();status('처리 상태를 변경했습니다.');return;
    }
   }
   const d=await signed({action:'list',filter:st.filter,before:more?st.rows.at(-1)?.seq||0:0});
   if(!ok())return;
   st.rows=more?st.rows.concat(d.items):d.items;
   st.pending=d.pending;st.more=d.more;render();status();
  }catch(e){
   if(!ok())return;
   if(e.code===403){
    st.rows=[];list.replaceChildren();get('Count').textContent='';
    if(SR_STUDY)verifyPanel(true);else status('관리자 인증을 확인하지 못했습니다. 기기 시간을 확인하고 다시 로그인해 주세요.',true);
   }else status('서버 연결을 확인한 뒤 새로고침해 주세요.',true);
  }finally{if(ok())toggle(false)}
  function render(){
   get('Count').textContent='미처리 '+st.pending+'건';
   list.innerHTML=(st.rows.map(listItem).join('')||'<p class="qr-empty">이 목록에 신고가 없습니다.</p>')+(st.more?'<button id="qrMore" type="button">더 보기</button>':'');
   body.scrollTop=more||change?scroll:0;
  }
 }
 function click(e){
  e.stopPropagation();
  if(!active||!panel.open)return;
  if(owner!==srOwner()||(active.inbox&&!allowed())){clearSession();return}
  const b=e.target.closest('button');if(!b||b.disabled)return;
  const d=b.dataset;
  if(b.id==='qrClose'||'qrClose' in d)return close();
  if('qrTopic' in d){
   b.setAttribute('aria-pressed',String(b.getAttribute('aria-pressed')!=='true'));update();
  }else if(b.id==='qrSend')send();
  else if(b.id==='qrVerify'){
   const pw=get('Password');if(!pw.value)return pw.focus();
   setStudyKey(pw.value);pw.value='';load();
  }else if(b.id==='qrRefresh')load();
  else if(b.id==='qrMore')load(true);
  else if('qrFilter' in d){
   active.filter=+d.qrFilter;
   panel.querySelectorAll('[data-qr-filter]').forEach(n=>n.setAttribute('aria-pressed',String(n===b)));load();
  }else if('qrChange' in d){
   const item=active.rows.find(r=>r.seq===+d.qrChange);if(item)load(false,item);
  }
 }
 document.addEventListener('click',e=>{
  const b=e.target?.closest?.('button[data-qr-info]')||e.target?.closest?.('button[data-qr-inbox]');
  if(!b||panel?.open)return;
  e.preventDefault();e.stopPropagation();
  if('qrInbox' in b.dataset)inbox(b);else open(b);
 },true);
 if(typeof window!=='undefined')window.addEventListener?.('pagehide',()=>{if(active?.inbox)close()});
 return {control,clearSession,setStudyKey};
})();

function srQRich(value){
 // None of the source markup is executable. Only reconstruct a few typography/table tags.
 return srQText(String(value??'').replace(/\[\[([^\]|]+)\|[a-z]+\]\]/gi,'$1'))
  .replace(/&lt;(\/?)(b|i|strong|em|sub|sup|u|br|p|ul|ol|li|table|tr|td|th|tbody|thead|tfoot|caption|div)\b((?:(?!&gt;|&lt;).)*)&gt;/gi,(_,close,tag,attrs)=>{
   tag=tag.toLowerCase();
   if(tag==='div')return close?'<br>':'';
   if(close)return tag==='br'?'':'</'+tag+'>';
   let s='';
   if(tag==='td'||tag==='th')for(const [_,n,k] of attrs.matchAll(/\s(colspan|rowspan)\s*=\s*(?:&quot;|&#39;)?([1-9][0-9]?)(?!\d)/gi))s+=' '+n.toLowerCase()+'="'+k+'"';
   return '<'+tag+s+'>';
  })
  .replace(/&amp;(lt|gt|amp|nbsp|quot|#39|le|ge|micro|alpha|beta|gamma|delta|kappa|mu|times|rarr);/gi,'&$1;')
  .replace(/!!([^\n!]+?)!!|\{\{([^}]+)\}\}|\*\*([^*]+)\*\*/g,'<strong>$1$2$3</strong>')
  .replace(/&lt;&lt;([^<>\n]*?)&gt;&gt;/g,'$1');
}
function srQKey(qid,fromPack=false){
 const raw=String(qid??'').trim().replace(/^PX:(?=RC4[_:-])/i,'');
 if(!raw||raw.length>240||/[\x00-\x1f]/.test(raw))return '';
 return 'q:'+(fromPack&&!/^(?:RC4[_:-]|PX:|Q\d{4,}$)/i.test(raw)?'PX:':'')+raw;
}
function srQNotifyMiss(id){
 if(id)try{srMiss(id)}catch(_){}
}
function srQBoardAttempt(qid){
 const q=findBoardQuestionById(qid),raw=state.boardModalPicks[qid];
 const a=Array.isArray(raw)?raw:raw?[raw]:[];
 if(!state.boardModalSubmitted[qid]||!q||!a.length||q.invalidKey||!q.answers)return;
 const key=[].concat(q.answers).map(Number);
 if(a.length!==key.length||!key.every(n=>a.includes(n)))srQNotifyMiss(srQKey(qid));
}
function srQBatch(){
 if(state.cbtExamSubmitted)return;
 for(const q of (getActivePack()?.questions||[])){
  if(state.cbtSourceFilter!=='all'&&state.cbtSourceFilter!==getQuestionSourceType(q))continue;
  if(state.cbtFilter==='wrong'&&!progress.wrongNotes[q.qid])continue;
  if(state.cbtFilter==='bookmark'&&!progress.bookmarks[q.qid])continue;
  const n=state.cbtPicks[q.qid];
  if(n!=null&&Number(q.answer)!==n)srQNotifyMiss(srQKey(q.qid,true));
 }
}
function srQPinButton(id,css){
 if(!id)return '';
 let pinned=false;
 try{pinned=srPinned(id)}catch(_){}
 const title=pinned?'간격 복습에서 직접 추가한 표시 해제':'간격 복습에 추가';
 return '<button type="button" class="'+css+' sr-qpin" data-srq-pin="'+srQText(id)+'" aria-pressed="'+!!pinned+'" title="'+title+'">'+(pinned?'✓ 복습':'＋ 복습')+'</button>';
}
document.addEventListener('click',function(e){
 const b=e.target?.closest?.('button[data-srq-pin]');
 if(!b)return;
 e.stopPropagation();
 const id=b.getAttribute('data-srq-pin');
 if(!id?.startsWith('q:'))return;
 const yes=srPin(id);
 for(const el of document.querySelectorAll('button[data-srq-pin]')){
  if(el.getAttribute('data-srq-pin')!==id)continue;
  el.setAttribute('aria-pressed',String(!!yes));
  el.textContent=yes?'✓ 복습':'＋ 복습';
  el.title=yes?'간격 복습에서 직접 추가한 표시 해제':'간격 복습에 추가';
 }
},true);
function srQImages(q,back){
 const src=back&&q.modeForm?cbtSupplements(modeBank.study.get(q.id),q).photos:(back?q.expImgs:q.qImgs);
 const list=Array.isArray(src)?src.slice():[];
 if(!back&&(q.imageDriveId||q.image_drive_id))list.push({id:q.imageDriveId||q.image_drive_id});
 const used=new Set(),result=[];
 for(const im of list){
  const raw=String(typeof im==='string'?im:im?.id||im?.imageDriveId||im?.url||'').trim();
  const id=raw.match(/^https:\/\/(?:drive\.google\.com|lh3\.googleusercontent\.com)\/(?:file\/d\/|d\/|[^?#]*\?(?:[^#]*&)?id=)([\w-]{12,220})(?=[/?&#=]|$)/)?.[1]||raw;
  if(!/^[\w-]{12,220}$/.test(id)||used.has(id))continue;
  used.add(id);result.push({id,label:String(im?.label||'')});
 }
 return result;
}
function srQMedia(photos,answer,reveal){
 return photos.map((im,i)=>{
  const text=(answer?'해설 도판 ':'문항 도판 ')+(i+1);
  return '<div class="sr-qplate"><button type="button" class="sr-qzoom" aria-expanded="false" aria-label="'+text+' 확대"><img alt="'+text+'" referrerpolicy="no-referrer" data-srq-img="'+im.id+'"></button><div class="sr-qcap">'+(reveal&&im.label?srQText(im.label):text)+' <span>눌러서 확대</span></div></div>';
 }).join('');
}
function srQMountPhotos(root){
 for(const el of root.querySelectorAll('img[data-srq-img]')){
  const id=el.getAttribute('data-srq-img'),btn=el.parentElement,cap=btn.nextElementSibling;
  const missing=()=>{btn.hidden=true;cap.textContent=el.alt+'을 불러오지 못했습니다. 연결 상태를 확인해 주세요.';};
  btn.addEventListener('click',()=>{
   const large=btn.getAttribute('aria-expanded')!=='true';
   btn.setAttribute('aria-expanded',String(large));btn.setAttribute('aria-label',el.alt+(large?' 축소':' 확대'));
   cap.querySelector('span').textContent=large?'눌러서 축소':'눌러서 확대';
  });
  if(SR_STUDY||el.closest('[data-study-photo]')){loadDriveImage(el,id,{id},missing).catch(missing);}
  else{
   const urls=['https://lh3.googleusercontent.com/d/'+id+'=w2000','https://drive.google.com/thumbnail?id='+id+'&sz=w2000','https://drive.google.com/uc?export=view&id='+id];
   el.onerror=()=>{if(urls.length)el.src=urls.shift();else missing()};
   el.src=urls.shift();
  }
 }
}
function srQDecode(q){
 if(!q||q.kind==='E'||q.invalidKey||typeof q.stem!=='string'||!q.stem.trim()||!Array.isArray(q.options)||q.options.length<2)return null;
 const opts=q.options.map(o=>typeof o==='string'?{t:o}:{t:String(o?.t||o?.text||''),letter:String(o?.letter||''),r:!!o?.r,src:String(o?.src||'')});
 if(opts.some(o=>!o.t.trim()))return null;
 const answers=[].concat(q.answers??q.answer??'').flatMap(a=>String(a).split(/[,;|]/)).map(x=>{
  const token=x.trim().toUpperCase();
  if(/^\d+$/.test(token))return Number(token);
  if(!/^[A-Z]$/.test(token))return 0;
  return opts.some(o=>o.letter)?opts.findIndex(o=>o.letter.toUpperCase()===token)+1:token.charCodeAt(0)-64;
 }).sort((a,b)=>a-b);
 if(!answers.length||new Set(answers).size!==answers.length||answers.some(n=>!n||n>opts.length)||Number(q.requiredCount)>0&&Number(q.requiredCount)!==answers.length)return null;
 return {answers,opts};
}
function srQCard(q,id,chapter,wrong,bookmark){
 const details=srQDecode(q);
 if(!details||!id)return null;
 const {answers,opts}=details,sourceQid=id.slice(2),multi=answers.length>1;
 const type=/^(?:PX:)?KSP_/i.test(sourceQid)?'학회 자가평가':/^RC4[_:-]/i.test(sourceQid)?'Robbins Review':sourceQid.startsWith('PX:')?'직접 만든 예상문제':'CBT';
 const picked=[];
 const isCorrect=()=>!picked.length?null:picked.length===answers.length&&answers.every(a=>picked.includes(a));
 function draw(reveal){
  const selected=picked.length,correct=isCorrect();
  const result=reveal?'<div class="sr-qresult'+(correct===false?' sr-qmiss':'')+'">'+(correct===true?'정답입니다 · ':correct===false?'오답입니다 · ':'')+'정답 '+answers.map(n=>n+'번'+(opts[n-1].letter?' ('+srQText(opts[n-1].letter)+')':'')).join(', ')+(selected?' <small>내 선택 '+picked.slice().sort((a,b)=>a-b).join(', ')+'번</small>':'')+'</div>':'';
  const choices=opts.map((o,i)=>{
   const n=i+1,yes=reveal&&answers.includes(n),on=picked.includes(n);
   const badges=reveal?[(o.r?'복원 보완':''),o.src,(yes?'정답':on?'내 선택':'')].filter(Boolean).map(x=>'<small>'+srQText(x)+'</small>').join(''):'';
   return '<button type="button" class="sr-qopt'+(yes?' sr-qanswer':reveal&&on?' sr-qerror':'')+'" aria-pressed="'+on+'" data-srq-choice="'+n+'"'+(reveal?' disabled':'')+'><span>'+srQText(o.letter||n)+'</span><span>'+srQText(o.t)+badges+'</span></button>';
  }).join('');
  const descriptor=multi?'R형 · '+answers.length+'개 선택':'한 개 선택';
  const explanation=[q.imageDescKo||q.image_desc_ko,q.explanation,q.currentNoteKo||q.current_note_ko].filter(Boolean).map(t=>'<p>'+srQRich(t)+'</p>').join('');
  const reviewed=type==='CBT'&&sourceGuide[sourceQid]&&modeBank.exam.get(sourceQid);
  const back=reveal?'<section class="sr-qex">'+(reviewed?srcReason(modeBank.study.get(sourceQid),reviewed)+srcNotes(sourceQid):explanation+srQMedia(srQImages(q,true),true,true)+(q.conceptsHtml?'<section><h4>관련 개념</h4><div>'+srQRich(q.conceptsHtml)+'</div></section>':''))+'</section>':'';
  return '<article class="sr-qcard"'+(type==='CBT'?'':' data-study-photo')+'>'+result+'<div class="sr-qdesc">'+descriptor+(q.isOutOfDate?' · 구판 기준 주의':'')+(q.editionNote?' · '+srQText(q.editionNote):'') +questionReports.control(sourceQid,'간격 복습 · '+type,chapter)+'</div><div class="sr-qstem">'+srQText(q.stem)+'</div>'+srQMedia(srQImages(q,false),false,reveal)+'<div class="sr-qopts">'+choices+'</div>'+(!reveal&&multi?'<div class="sr-qcount" aria-live="polite">'+selected+' / '+answers.length+'개 선택</div>':'')+back+'</article>';
 }
 return {
  id,kind:'q',chapter:String(chapter||'').toLowerCase(),label:type+' · '+sourceQid.replace(/^PX:/,''),sourceQid,wrong:!!wrong,bookmark:!!bookmark,
  get front(){return draw(false)},get back(){return draw(true)},
  picked,isCorrect,reset(){picked.length=0;},
  mount(root,revealed){
   srQMountPhotos(root);
   if(revealed)return;
   const buttons=root.querySelectorAll('button[data-srq-choice]'),status=root.querySelector('.sr-qcount');
   for(const btn of buttons)btn.addEventListener('click',()=>{
    const n=Number(btn.getAttribute('data-srq-choice')),idx=picked.indexOf(n);
    if(idx>=0)picked.splice(idx,1);
    else if(!multi)picked.splice(0,picked.length,n);
    else if(picked.length<answers.length)picked.push(n);
    else {if(status)status.textContent='이미 '+answers.length+'개를 골랐습니다. 선택한 선지를 다시 누르면 해제됩니다.';return;}
    for(const el of buttons)el.setAttribute('aria-pressed',String(picked.includes(Number(el.getAttribute('data-srq-choice')))));
    if(status)status.textContent=picked.length+' / '+answers.length+'개 선택';
   });
  }
 };
}
/* Cache public board content only. Never copy credentials, notes, overrides, or the editing state. */
function srQBoardStore(owner,rows){
 return new Promise(resolve=>{
  if(typeof indexedDB==='undefined'||!owner||owner!==srOwner())return resolve(null);
  let db,tx,ended=false,timer;
  function finish(v){
   if(ended)return;
   ended=true;clearTimeout(timer);
   try{db?.close()}catch(_){}
   resolve(owner===srOwner()?v:null);
  }
  timer=setTimeout(()=>{try{tx?.abort()}catch(_){}finish(null)},3900);
  try{
   const request=indexedDB.open('PathologyRecallContentV1',1);
   request.onupgradeneeded=e=>{
    if(!rows||owner!==srOwner()){try{e.target.transaction.abort()}catch(_){}return}
    e.target.result.createObjectStore('questions');
   };
   request.onerror=request.onblocked=()=>finish(null);
   request.onsuccess=e=>{
    db=e.target.result;
    if(ended){try{db.close()}catch(_){}return}
    if(owner!==srOwner())return finish(null);
    try{
     tx=db.transaction('questions',rows?'readwrite':'readonly');
     const store=tx.objectStore('questions');
     tx.onerror=tx.onabort=()=>finish(null);
     if(rows){
      store.put(rows,owner);tx.oncomplete=()=>finish(true);
     }else{
      const r=store.get(owner);
      r.onerror=()=>finish(null);
      r.onsuccess=()=>finish(Array.isArray(r.result)?r.result:null);
     }
    }catch(_){finish(null)}
   };
  }catch(_){finish(null)}
 });
}
function srCacheBoard(data){
 try{
  if(!Array.isArray(data)||!data.length||data===FALLBACK_QUESTIONS||data[0]===FALLBACK_QUESTIONS[0])return;
  const owner=srOwner();
  Promise.resolve().then(()=>{
   if(owner!==srOwner())return;
   const rows=[];
   for(const row of data){
    if(!row?.id||row.kind!=='Q')continue;
    const decoded=srQDecode(row);
    if(!decoded)continue;
    const {id,chId,isOutOfDate,stem,explanation,conceptsHtml}=row;
    rows.push({id,chId,isOutOfDate,stem,explanation,conceptsHtml,options:decoded.opts,answers:decoded.answers,qImgs:srQImages(row,false),expImgs:srQImages(row,true)});
   }
   if(rows.length&&owner===srOwner())return srQBoardStore(owner,rows);
  }).catch(()=>{});
 }catch(_){}
}
async function srQuestionCards(packs=SR_STUDY?state.packs:[]){
 const owner=srOwner();
 const live=!SR_STUDY&&state.dbStatus==='ok'&&QUESTIONS.length&&QUESTIONS[0]!==FALLBACK_QUESTIONS[0];
 const [other,cached]=await Promise.all([
  Promise.resolve().then(()=>srOtherProgress()).catch(()=>null),
  live?null:srQBoardStore(owner).catch(()=>null),
  SR_STUDY?null:Promise.resolve().then(()=>StudyBank.hydrate()).catch(()=>null)
 ]);
 if(srOwner()!==owner)return [];
 const reader=(SR_STUDY?progress:other)||{},board=(SR_STUDY?other:state.uData)||{};
 const bm=v=>new Set(Array.isArray(v)?v:Object.keys(v||{}).filter(k=>v[k]));
 const readerBm=bm(reader.bookmarks),boardBm=bm(board.bookmarks);
 const rows=new Map(),omit=new Set();
 if(!SR_STUDY){
  for(const q of EXCLUDED||[])if(!modeBank.exam.has(q.id))omit.add(srQKey(q.id));
  for(const [id,patch] of Object.entries(board.localOverrides||{}))if(!patch||patch.deleted||patch.kind==='E'&&!modeBank.exam.has(id))omit.add(srQKey(id));
 }
 function enter(q,id,chapter){
  if(!id||rows.has(id)||omit.has(id))return;
  const link=id.slice(2).replace(/^PX:/,''),boardKey=/^RC4[_:-]/i.test(link)?'PX:'+link:id.slice(2);
  const wrong=board.wrongNotes?.[boardKey]||reader.wrongNotes?.[link];
  const starred=boardBm.has(boardKey)||readerBm.has(link);
  const item=srQCard(q,id,chapter,wrong,starred);
  if(item)rows.set(id,item);
 }
 const official=live?modeRows('instant'):(cached||[]).map(modePractice).filter(Boolean);
 for(const q of official)if(q?.id)enter(q,srQKey(q.id),q.chId);
 for(const p of Array.isArray(packs)?packs:[]){
  if(!p||p.packId==='starter_guide')continue;
  const chapter=p.chapterId||String(p.packId||'').split('_')[0];
  for(const q of Array.isArray(p.questions)?p.questions:[]){
   if(q?.qid||q?.id)enter(q,srQKey(q.qid||q.id,true),chapter);
  }
  if(!official.length)for(const [key,q] of Object.entries(p.boardQuestions||{}))if(q)enter(q,srQKey(Array.isArray(p.boardQuestions)?q.id:key),q.chId||chapter);
 }
 if(!SR_STUDY)for(const q of StudyBank.questions())enter(q,srQKey(q.id),q.chId);
 return [...rows.values()];
}

// Read-only recall view. The reader's original mask visibility and DOM never change.
function srMaskChapter(key){
 const ref=String(key);
 const slot=/^(?:c|tbl|ddx|cmp|sc):/.test(ref)?ref.split(':')[1]:ref;
 const matches=/^(?:ch|fig(?:ure)?[-_. ]?|table[-_. ]?|tbl[-_. ]?)(\d{1,2})(?=$|[-_. :])/i.exec(slot);
 return matches&&Number(matches[1])?'ch'+matches[1].padStart(2,'0'):'';
}
function srMaskChapters(marks=progress){
 const out=new Set();
 for(const [k,ann] of Object.entries(marks?.textAnnotations||{})){
  if(Array.isArray(ann)&&ann.some(a=>a?.type==='mask'))out.add(srMaskChapter(k));
 }
 for(const [k,boxes] of Object.entries(marks?.customOcclusions||{})){
  if(Array.isArray(boxes)&&boxes.length)out.add(srMaskChapter(k));
 }
 return Array.from(out).filter(Boolean).sort();
}

async function srMaskCards(packs=state.packs,marks=progress){
 const chapterOf=p=>String(p.chapterId||String(p.packId||'').split('_')[0]||'ch01').toLowerCase();
 const escapeHtml=raw=>String(raw||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
 // Same transformations as the reader's formatBodyHtml, without any rendered
 // wrappers except sub and sup. This also works in the standalone CBT site.
 function srMaskBody(raw){
  return escapeHtml(String(raw||'')
   .replace(/<sub>(.*?)<\/sub>/gi,'\u0001SUB\u0002$1\u0001/SUB\u0002')
   .replace(/<sup>(.*?)<\/sup>/gi,'\u0001SUP\u0002$1\u0001/SUP\u0002')
   .replace(/\[\[([^\]|]+)\|([a-z]+)\]\]/g,'$1'))
   .replace(/\u0001SUB\u0002(.*?)\u0001\/SUB\u0002/g,'<sub>$1</sub>')
   .replace(/\u0001SUP\u0002(.*?)\u0001\/SUP\u0002/g,'<sup>$1</sup>')
   .replace(/!!([^\n!]+?)!!/g,'<span>$1</span>')
   .replace(/\{\{([^}]+)\}\}/g,'<span>$1</span>')
   .replace(/\*\*([^*]+)\*\*/g,'<strong>$1</strong>')
   .replace(/&lt;&lt;([\s\S]*?)&gt;&gt;/g,'$1');
 }
 const list=v=>Array.isArray(v)?v:[];
 const rows=[],wanted=new Map(),seen=new Set(),blocks=new Map(),pictures=new Map();
 const keyFor=(type,k,a,i)=>'mask:'+type+':'+(a.id!=null&&String(a.id)!==''?String(a.id):JSON.stringify([k,i]));
 for(const [type,entries,target] of [['t',marks?.textAnnotations,blocks],['f',marks?.customOcclusions,pictures]]){
  for(const [k,arr] of Object.entries(entries||{})){
   const values=[];
   list(arr).forEach((a,i)=>{
    if(!a||(type==='t'&&a.type!=='mask'))return;
    const id=keyFor(type,k,a,i);
    wanted.set(id,srMaskChapter(k));values.push({id,a});
   });
   if(values.length)target.set(k,values);
  }
 }
 // Match the UTF-16 offsets of the original block's textContent, including the
 // bullet before a summary point. Preserve sub/superscripts in both views.
 const plain=v=>String(v||'').replace(/\r\n?/g,'\n').replace(/\u0000/g,'\uFFFD');
 function body(raw,prefix='',literal=false){
  let text=prefix,style='';
  const parts=[];
  if(prefix)parts.push({start:0,end:text.length,style:''});
  const html=literal?escapeHtml(raw):srMaskBody(raw);
  for(const part of plain(html).split(/(<\/?(?:strong|sub|sup|span)(?: class="(?:blk-b|exam-red)")?>)/gi)){
   if(!part)continue;
   if(part.startsWith('<')){
    if(/^<(?:sub|sup)>$/i.test(part))style=part.slice(1,-1).toLowerCase();
    else if(/^<\/(?:sub|sup)>$/i.test(part))style='';
    continue;
   }
   const start=text.length;
   text+=part.replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&');
   parts.push({start,end:text.length,style});
  }
  const span=(l,r)=>parts.map(p=>{
   const start=Math.max(l,p.start),end=Math.min(r,p.end);
   if(end<=start)return '';
   const value=escapeHtml(text.slice(start,end));
   return p.style?'<'+p.style+'>'+value+'</'+p.style+'>':value;
  }).join('');
  return {text,span};
 }
 const blank='<span class="sr-mask-gap" role="img" aria-label="가린 부분"></span>';
 function add(card){
  if(seen.has(card.id))return;
  rows.push(card);seen.add(card.id);
 }
 function textMasks(pack,key,raw,opts){
  if(!blocks.has(key))return;
  const block=body(raw,opts.prefix||'',opts.literal);
  for(const {id,a} of blocks.get(key)){
   if(seen.has(id))continue;
   const {start,end}=a;
   if(!Number.isInteger(start)||!Number.isInteger(end)||start<0||end<=start||end>block.text.length)continue;
   const answer=block.text.slice(start,end).trim().replace(/^•\s*/,'');
   if(!answer)continue;
   const useHint=!!opts.hint&&!opts.table&&
     (block.text.slice(0,start)+block.text.slice(end)).replace(/[\s•,.;:!?-]/g,'').length<4;
   function display(show){
    // Remove verbatim repetitions from the prompt and neighboring cells, too.
    function context(src,l=0,r=src.text.length){
     if(show)return src.span(l,r);
     let rendered='',at=l;
     const re=new RegExp(answer.replace(/[.*+?^$()|[\]\\]/g,'\\$&'),'gi');
     re.lastIndex=l;
     let hit;
     while((hit=re.exec(src.text))&&hit.index+hit[0].length<=r){
      if(answer.length<3&&/^[A-Za-z0-9]+$/.test(answer)&&
        (/[a-z0-9]/i.test(src.text[hit.index-1]||'')||/[a-z0-9]/i.test(src.text[re.lastIndex]||'')))continue;
      rendered+=src.span(at,hit.index)+'<span class="sr-mask-repeat" aria-label="같은 답">…</span>';
      at=re.lastIndex;
     }
     return rendered+src.span(at,r);
    }
    const cue=opts.title?'<p class="sr-mask-cue">'+context(body(opts.title))+'</p>':'';
    const hint=useHint?'<p class="sr-mask-hint">'+context(body(opts.hint))+'</p>':'';
    const filled=context(block,0,start)+(show?'<mark class="sr-mask-answer">'+block.span(start,end)+'</mark>':blank)+context(block,end);
    return '<div class="sr-mask-card">'+cue+hint+(opts.table?opts.table(filled,context):'<div class="sr-mask-prose">'+filled+'</div>')+'</div>';
   }
   add({id,kind:'mask',chapter:chapterOf(pack),label:opts.label,front:()=>display(false),back:()=>display(true)});
  }
 }
 // A narrow table excerpt keeps the row name and column heading visible on a phone.
 function tableMasks(pack,table,title,label,blockKey,plainData=false){
  const head=list(table?.headers),data=list(table?.rows);
  function row(values,ri){
   list(values).forEach((raw,ci)=>{
    const key=blockKey(ri,ci);
    if(!blocks.has(key))return;
    const count=Math.max(values.length,head.length);
    const cols=ci===0?Array.from({length:Math.min(3,count)},(_,i)=>i):[0,ci];
    const rowIds=ri==='head'?[0,1]:count<=1?[ri-1,ri,ri+1]:[ri];
    function table(filled,context){
     function tr(items,idx){
      if(!Array.isArray(items)||!items.length)return '';
      const tag=idx==='head'?'th':'td';
      return '<tr>'+cols.map(j=>{
       const isTarget=idx===ri&&j===ci;
       const value=isTarget?filled:context(body(items[j],'',idx==='head'||plainData));
       return '<'+tag+(isTarget?' class="sr-mask-cell"':'')+'>'+value+'</'+tag+'>';
      }).join('')+'</tr>';
     }
     return '<div class="sr-mask-grid"><table><thead>'+tr(head,'head')+'</thead><tbody>'+
       rowIds.map(i=>tr(data[i],i)).join('')+'</tbody></table></div>';
    }
    textMasks(pack,key,raw,{title,label,table,literal:ri==='head'||plainData});
   });
  }
  row(head,'head');data.forEach(row);
 }
 function imageMasks(pack,fid,fig){
  const masks=pictures.get(fid);
  if(!masks||!fig)return;
  for(const {id,a} of masks){
   if(seen.has(id))continue;
   const {x,y,w,h}=a;
   if(![x,y,w,h].every(Number.isFinite)||x<0||y<0||w<=0||h<=0||x>=100||y>=100||x+w>100.001||y+h>100.001)continue;
   const pos='left:'+x+'%;top:'+y+'%;width:'+w+'%;height:'+h+'%';
   function display(show){
    const caption=show?'<figcaption>'+escapeHtml([fig.label,fig.title].filter(Boolean).join(' · '))+'</figcaption>':'';
    return '<figure class="sr-mask-image"><div class="sr-mask-status" role="status">도판을 불러오는 중입니다.</div>'+
     '<div class="sr-mask-frame" hidden><img alt="'+(show?'가림막을 연 원본':'가림막이 있는 도판')+'" referrerpolicy="no-referrer">'+
     '<span aria-hidden="true" class="sr-mask-patch'+(show?' sr-mask-open':'')+'" style="'+pos+'"></span></div>'+caption+'</figure>';
   }
   async function mount(root,revealed){
    const frame=root.querySelector('.sr-mask-frame'),image=frame?.querySelector('img'),status=root.querySelector('.sr-mask-status');
    if(!frame||!image||!status)return;
    const fail=()=>{
     frame.hidden=true;status.hidden=false;status.textContent='도판을 불러오지 못했습니다. 연결 상태를 확인해 주세요.';
    };
    image.addEventListener('load',()=>{frame.hidden=false;status.hidden=true});
    image.addEventListener('error',()=>{
     // The reader retries a failed Drive image with its thumbnail URL.
     if(!image.onerror||image.src.includes('thumbnail'))fail();
    });
    try{
     await loadDriveImage(image,fid,fig);
     if(!image.getAttribute('src'))fail();
    }catch(_){fail()}
   }
   add({id,kind:'mask',chapter:chapterOf(pack),label:fig.htmlTable?'표 원본 가림막':'도판 가림막',front:()=>display(false),back:()=>display(true),mount});
  }
 }
 const compareKeys=new Set([...blocks.keys()].filter(k=>k.startsWith('cmp:')).map(k=>k.split(':')[1]));
 for(const pack of list(packs)){
  if(seen.size===wanted.size)break;
  if(!pack?.packId||pack.packId==='starter_guide')continue;
  const pid=pack.packId;
  for(const c of list(pack.cards)){
   if(!c)continue;
   const k='c:'+c.cardId+':';
   const addText=(suffix,raw,label)=>textMasks(pack,k+suffix,raw,{label,title:c.title||c.section,hint:c.section!==c.title?c.section:pack.partTitle});
   addText('trans',c.translationKo,'국문 직역 가림막');
   addText('intro',c.intro,'본문 가림막');
   addText('exam',c.examSummary,'시험 포인트 가림막');
   list(c.explanationParagraphs).forEach((p,i)=>addText('p:'+i,p,'본문 가림막'));
   list(c.summaryBullets).forEach((p,i)=>addText('b:'+i,p,'절 마무리 가림막'));
  }
  for(const [fid,fig] of Object.entries(pack.figures||{})){
   imageMasks(pack,fid,fig);
   if(fig?.htmlTable)tableMasks(pack,fig.htmlTable,fig.title||fig.label,'표 가림막',(r,c)=>['tbl',pid,fid,r,c].join(':'));
  }
  list(pack.ddxSets).forEach((d,i)=>{
   if(d)tableMasks(pack,d,d.title,'비교표 가림막',(r,c)=>['ddx',pid,d.id||i,r,c].join(':'));
  });
  const cmp='cmp:'+encodeURIComponent(pid)+':';
  const fields=['entity','category','clinical','morphology','ihcMolecular'];
  const labels=['항목','분류','핵심 내용','구조 · 특징','세부 기전'];
  for(const s of list(pack.summaryCards)){
   if(!s)continue;
   const k='sc:'+pid+':'+s.id+':';
   const summary=(field,raw)=>textMasks(pack,k+field,raw,{title:s.entity,hint:s.category||pack.partTitle,label:'핵심 요약 가림막',prefix:'• '});
   if(list(s.points).length)list(s.points).forEach((raw,i)=>summary('pt'+i,raw));
   else [s.clinical,s.morphology,s.ihcMolecular].forEach((raw,i)=>{if(raw)summary('c'+(i+1),raw)});
   if(!compareKeys.has(encodeURIComponent(pid)))continue;
   const entity='entity:'+encodeURIComponent(s.id??s.entity);
   const contents=fields.map((key,i)=>i<2?s[key]||'':body(s[key]||list(s.points)[i-2]).text);
   const table={headers:[labels[0],contents[0]],rows:labels.slice(1).map((h,i)=>[h,contents[i+1]])};
   tableMasks(pack,table,'','항목 비교 가림막',(r,c)=>cmp+(c?entity:'label')+':'+fields[r==='head'?0:r+1],true);
  }
 }
 const unresolved=[...wanted].filter(([id])=>!seen.has(id));
 Object.defineProperties(rows,{
  total:{value:wanted.size},
  missing:{value:unresolved.length},
  missingChapters:{value:[...new Set(unresolved.map(([,chapter])=>chapter).filter(Boolean))].sort()}
 });
 return rows;
}


/* One review workspace per app. The question player and reader DOM stay mounted beneath it. */
const srWorkspace=(()=>{
 let host=null, pane=null, foot=null, title=null, hint=null, outside=null;
 let actionId=0, openAs='', scene='', all=[], packs=[], hiddenMasks=0, absent=[], unavailable=0, loadFailed=false, timer=null;
 let selection={kind:'mix',chapter:'',include:false}, limit=10, session=null, aborter=null, warn='';
 const studioIcon='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" width="21" height="21" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 8a8.5 8.5 0 0 0-15-2L3 9m0-5v5h5m-4 7a8.5 8.5 0 0 0 15 2l2-3m0 5v-5h-5M12 8v4l2 1"/></svg>';
 const b=(cmd,label,cl='',attrs='')=>'<button type="button" data-sr="'+cmd+'" class="sr-btn '+cl+'" '+attrs+'>'+label+'</button>';
 const chip=(cmd,label,on)=>b(cmd,label,'sr-chip','aria-pressed="'+!!on+'"');
 const alive=setup=>host?.open&&openAs===srOwner()&&actionId===setup;
 const value=html=>typeof html==='function'?html():html;
 function write(top,sub,html,controls,focus=true){
  host.querySelector('.sr-back').hidden=scene!=='card';
  title.textContent=top;
  hint.textContent=sub||'';
  hint.hidden=!sub;
  pane.innerHTML=html;foot.innerHTML=controls;
  foot.hidden=!controls;pane.scrollTop=0;
  if(focus)title.focus({preventScroll:true});
 }
 function notice(t){
  const bar=host.querySelector('#srNotice');bar.textContent=t;bar.hidden=!t;
 }
 function release(){
  actionId++;aborter?.abort();aborter=null;
  resetDraft=null;resetUndo=null;session=null;all=[];packs=[];scene='';openAs='';clearTimeout(timer);
  if(pane){pane.innerHTML='';foot.innerHTML=''}
  if(outside?.isConnected)outside.focus({preventScroll:true});
  outside=null;
 }
 function close(){
  if(!host?.open)return;
  host.close();release();
 }
 function keys(e){
  if(!host?.open)return;
  if(e.key==='Escape'){e.preventDefault();if(scene==='reset')setup();else close();return;}
  if(e.isComposing||e.ctrlKey||e.metaKey||e.altKey||e.repeat)return;
  if(scene!=='card'||!session||/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName))return;
  if(session.reveal){
   if(/^[1-4]$/.test(e.key)){e.preventDefault();act(srRatings[Number(e.key)-1][0]);}
   return;
  }
  if(/^[1-8]$/.test(e.key)){
   const choice=pane.querySelector('[data-srq-choice="'+e.key+'"]');
   if(choice){e.preventDefault();choice.click();}
  }else if((e.key==='Enter'||e.key===' ')&&e.target.tagName!=='BUTTON'){
   e.preventDefault();act('reveal');
  }
 }
 function init(){
  host=document.createElement('dialog');host.id='srDialog';host.setAttribute('aria-labelledby','srTitle');
  host.innerHTML='<div class="sr-head"><span class="sr-symbol">'+studioIcon+'</span><div><h2 tabindex="-1" id="srTitle"></h2><span id="srHint"></span></div>'+
   b('home','목록','sr-back','hidden aria-label="복습 목록으로"')+
   b('close','<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="m5 5 14 14M19 5 5 19"/></svg>','sr-x','aria-label="닫기"')+
   '</div><div id="srNotice" role="status" hidden></div><div class="sr-body"></div><div class="sr-foot"></div>';
  document.body.appendChild(host);
  pane=host.querySelector('.sr-body');foot=host.querySelector('.sr-foot');title=host.querySelector('#srTitle');hint=host.querySelector('#srHint');
  host.addEventListener('click',ev=>{
   const el=ev.target.closest?.('[data-sr]');
   if(el&&host.contains(el))act(el.dataset.sr);
  });
  host.addEventListener('change',ev=>{
   if(scene!=='setup')return;
   const field=ev.target.id;
   if(field==='srChapter'){
    selection.chapter=ev.target.value;
    updateCounts();
   }else if(field==='srIncl'){
    selection.include=ev.target.checked;
    updateOptions();
   }
  });
  host.addEventListener('cancel',ev=>{ev.preventDefault();if(scene==='reset')setup();else close()});
  host.addEventListener('close',()=>{if(!host.open&&openAs)release()});
  host.addEventListener('keydown',ev=>{ev.stopPropagation();keys(ev)});
 }
 function open(from){
  if(host?.open)return;
  if(!host)init();
  outside=from;openAs=srOwner();warn='';loadFailed=false;
  selection={kind:'mix',chapter:'',include:false};limit=10;
  host.showModal();
  reload(false);
 }
 function wait(message){
  scene='busy';host.dataset.scene=scene;
  write('간격 복습','','<div class="sr-empty" role="status"><strong>'+message+'</strong></div>','');
 }
 function failure(){
  if(openAs!==srOwner()){close();return;}
  scene='error';host.dataset.scene=scene;
  write('간격 복습','','<div class="sr-empty"><strong>자료를 불러오지 못했습니다.</strong>인터넷 연결을 확인하거나 저장된 단원을 다시 열어 주세요.</div>',b('refresh','다시 불러오기','sr-primary'));
 }
 async function reload(extra=false){
  const ticket=++actionId;
  aborter?.abort();aborter=new AbortController();const signal=aborter.signal;
  wait(extra?'선택한 자료를 불러오는 중입니다.':'복습 자료를 확인하고 있습니다.');
  notice('');session=null;clearTimeout(timer);
  try{
   if(extra){
    const list=absent.slice(),total=list.length;
    let completed=0,failed=0;
    async function take(){
     while(list.length&&alive(ticket)){
      const ch=list.shift();
      try{
       const ctrl=new AbortController(),stop=()=>ctrl.abort();
       signal.addEventListener('abort',stop,{once:true});
       const timeout=setTimeout(stop,22500);
       try{if(!await srLoadExtra(ch,ctrl.signal))failed++;}
       finally{clearTimeout(timeout);signal.removeEventListener('abort',stop);}
      }catch(_){failed++;}
      if(alive(ticket))pane.querySelector('strong').textContent='단원 불러오는 중 · '+(++completed)+' / '+total;
     }
    }
    await Promise.all([take(),take()]);
    if(!alive(ticket))return;
    warn=failed?failed+'개 단원을 불러오지 못했습니다. 인터넷 연결을 확인해 주세요.':'';
   }
   const marks=SR_STUDY?progress:srOtherProgress();
   const loaded=await srLoadPacks();
   if(!alive(ticket))return;
   packs=loaded;
   const result=await Promise.allSettled([srQuestionCards(packs),srMaskCards(packs,marks)]);
   if(!alive(ticket))return;
   const [q,m]=result.map(r=>r.status==='fulfilled'?r.value:[]);
   loadFailed=result.some(r=>r.status==='rejected');
   all=[...q,...m];hiddenMasks=m.missing||0;
   const ids=new Set(q.map(c=>c.id)),records=srSchedule();
   absent=Array.from(new Set([...srAbsent(packs,marks,records),...(m.missingChapters||[])])).filter(c=>/^ch\d{2}$/.test(c));
   const want=new Set(Object.keys(records).filter(k=>k.startsWith('q:')&&(records[k]?.p||records[k]?.w)));
   for(const id of Object.keys(marks.wrongNotes||{}))want.add(srQKey(id,true));
   const other=SR_STUDY?srOtherProgress():state.uData;
   for(const id of Object.keys(other?.wrongNotes||{}))want.add(srQKey(id));
   unavailable=Array.from(want).filter(id=>id&&!ids.has(id)).length;
   setup();
  }catch(_){if(alive(ticket))failure();}
 }
 function getList(){
  const records=srSchedule();
  const pool=srScoped(all,selection,records),now=Date.now();
  const due=pool.filter(c=>srDue(c,records,now));
  return {pool,due,records,now};
 }
 function atDue(time,refresh){
  clearTimeout(timer);timer=null;
  if(Number.isFinite(time))timer=setTimeout(refresh,Math.max(50,Math.min(2147483000,time-Date.now()+30)));
 }
 function setup(){
  if(!host.open||openAs!==srOwner()){close();return;}
  clearTimeout(timer);resetDraft=null;session=null;scene='setup';host.dataset.scene=scene;
  const text='<p class="sr-desc">‘다시’는 1분 뒤, ‘어려움’은 5분 뒤에 다시 나옵니다. 다른 카드가 없으면 바로 반복합니다. ‘알맞음’이나 ‘쉬움’을 누르면 해당 카드의 복습이 끝납니다.</p>';
  const targets='<div class="sr-set"><h4>복습 대상</h4><div class="sr-switch">'+
    chip('kind-mix','함께',selection.kind==='mix')+chip('kind-q','문제',selection.kind==='q')+chip('kind-mask','가림막',selection.kind==='mask')+'</div></div>';
  const filters='<div class="sr-set"><label for="srChapter">단원</label><select id="srChapter"></select></div>'+
   '<div class="sr-set"><h4>복습 분량</h4><div class="sr-switch">'+[10,20,0].map(n=>chip('limit-'+n,n?n+'개':'전체',limit===n)).join('')+'</div></div>'+
   '<label class="sr-option"><input id="srIncl" type="checkbox" '+(selection.include?'checked':'')+'>관심문항도 포함</label>';
  let info='';
  if(hiddenMasks||unavailable||absent.length){
   const missing=[unavailable?'문제 '+unavailable+'개':'',hiddenMasks?'가림막 '+hiddenMasks+'개':''].filter(Boolean).join(' · ');
   info='<div class="sr-unavailable">'+(missing?srEscape(missing)+'의 원자료를 찾지 못했습니다. ':'')+(absent.length?b('extra','관련 단원 '+absent.length+'개 불러오기','sr-link'):'같은 브라우저와 계정으로 '+(SR_STUDY?'CBT 문제은행':'병리 학습사이트')+'을 열고 자료를 동기화해 주세요.')+'</div>';
  }
  const undo=resetUndo?'<div class="sr-reset-notice"><span role="status">'+resetUndo.before.size+'개의 복습 기록을 초기화했습니다.</span>'+b('reset-undo','되돌리기','sr-link')+'</div>':'';
  const body=undo+text+targets+filters+'<div class="sr-stat" aria-live="polite"></div>'+info+
   '<div class="sr-meta"><span>복습 일정은 이 브라우저에 계정별로 저장됩니다.</span><div class="sr-tools">'+b('refresh','새로고침','sr-link')+b('reset','기록 초기화','sr-link')+'</div></div>';
  write('간격 복습','',body,b('free','기록 없이 연습','sr-minor','hidden')+b('go','지금 복습 · 0개','sr-primary','disabled'));
  notice(warn||(loadFailed?'일부 자료를 읽을 수 없어 확인된 항목만 표시합니다.':!SR_STUDY&&state.dbStatus==='loading'?'문제은행이 준비되면 새로고침을 눌러 주세요.':''));
  updateOptions();
 }
 function updateOptions(){
  const sel=pane.querySelector('#srChapter');
  const list=srScoped(all,{...selection,chapter:''},srSchedule());
  const names=Array.from(new Set(list.map(c=>c.chapter).filter(Boolean))).sort();
  if(!names.includes(selection.chapter))selection.chapter='';
  sel.innerHTML='<option value="">전체 단원</option>'+names.map(c=>'<option value="'+srEscape(c)+'">'+srEscape(srGetName(c))+'</option>').join('');
  sel.value=selection.chapter;
  pane.querySelector('.sr-option').hidden=selection.kind==='mask';
  updateCounts();
 }
 // Never replace the native select or call focus() when its picker closes.
 function updateCounts(){
  if(scene!=='setup'||!host?.open)return;
  if(openAs!==srOwner()){close();return;}
  const {pool,due,records,now}=getList();
  const pending=pool.filter(c=>srRetryGrade(records[c.id]));
  const q=due.filter(c=>c.kind==='q').length,m=due.length-q;
  const next=pool.reduce((min,c)=>{const d=records[c.id]?.d;return d>now?Math.min(min,d):min},Infinity);
  const empty=selection.kind==='mask'?'학습사이트에서 본문이나 표, 도판에 가림막을 만들어 보세요.':'복습할 자료가 없습니다. 문제에서 ‘＋ 복습’을 누르거나 학습사이트에서 가림막을 만들어 보세요.';
  let summary=empty;
  if(pool.length){
   summary='<strong>복습 가능 '+due.length+'개</strong>'+(selection.kind==='mix'?'<span>문제 '+q+' · 가림막 '+m+'</span>':'');
   const short=['again','hard'].map((key,i)=>{
    const rows=pending.filter(c=>srRetryGrade(records[c.id])===key);
    if(!rows.length)return '';
    const ready=rows.filter(c=>srDue(c,records,now)).length;
    const time=rows.reduce((min,c)=>{const d=records[c.id].d;return d>now?Math.min(min,d):min},Infinity);
    const info=[ready?'복습 가능 '+ready+'개':'',time<Infinity?'대기 '+(rows.length-ready)+'개 · '+new Date(time).toTimeString().slice(0,8):''].filter(Boolean);
    return '<div class="sr-time-row sr-'+key+'"><b>'+srRatings[i][1]+'</b>'+info.join(' / ')+'</div>';
   }).join('');
   if(short)summary+='<div class="sr-times">'+short+'</div>';
   else if(next<Infinity)summary+='<small>다음 예정 · '+srDayLabel(next)+'</small>';
  }
  pane.querySelector('.sr-stat').innerHTML=summary;
  const go=foot.querySelector('[data-sr="go"]');
  const count=Math.min(limit||Infinity,due.length);
  go.disabled=count===0;
  go.textContent='지금 복습 · '+count+'개'+(count?' →':'');
  foot.querySelector('[data-sr="free"]').hidden=!pool.length;
  atDue(next,updateCounts);
 }
 function begin(mode){
  // Re-evaluate at the click, including after waking from sleep.
  const {pool,due,records,now}=getList();
  const free=mode==='free';
  const cards=srQueue(free?pool:due,records,limit||Infinity,free,now);
  if(!cards.length){updateCounts();return;}
  clearTimeout(timer);
  if(!free)resetUndo=null;
  const queue=cards.map(item=>({item,stamp:records[item.id]?.t,grade:free?'':srRetryGrade(records[item.id])}));
  session={queue,total:queue.length,free,index:0,reveal:false,skip:0,current:null,
   ratings:{again:0,hard:0,good:0,easy:0},waiting:[]};
  scene='card';host.dataset.scene=scene;notice('');
  present();
 }
 function grades(prev,at,free){
  return '<div class="sr-ratings" role="group" aria-label="기억 정도와 다음 복습 간격">'+
   srRatings.map(([key,name],i)=>{
    const plan=srPlan(prev,key,at);
    const caption=free&&!plan.repeat?'완료':plan.caption;
    const delay=plan.repeat?caption+' 뒤 또는 남은 카드가 없으면 바로':free?'연습 완료':caption+' 뒤';
    return b(key,'<span class="sr-delay">'+srEscape(caption)+'</span><strong>'+name+'</strong>','sr-grade sr-'+key,
     'aria-keyshortcuts="'+(i+1)+'" aria-label="'+name+' · '+delay+'" title="'+(i+1)+' · '+name+' · '+delay+'"');
   }).join('')+'</div>';
 }
 // Choose only between cards. A timer never touches a selection, scroll or open answer.
 function takeCard(a,now){
  const w=a.waiting;
  let due=-1;
  for(let i=0;i<w.length;i++){
   if(w[i].ready<=now&&(due<0||w[i].ready<w[due].ready))due=i;
  }
  if(due>=0)return w.splice(due,1)[0];
  if(a.index<a.queue.length)return a.queue[a.index++];
  // Drain pending items without a wait, oldest attempt first. A later
  // five-minute card must never starve behind successive one-minute cards.
  return w.shift();
 }
 function resync(a,row,latest){
  if(srRetryGrade(latest)){
   a.waiting.push({item:row.item,grade:latest.repeat,stamp:latest.t,ready:latest.d});
  }else a.skip++;
  notice('다른 창에서 바뀐 복습 일정을 반영했습니다.');
 }
 function present(){
  const a=session,records=srSchedule(),now=Date.now();
  clearTimeout(timer);
  a.reveal=false;
  for(;;){
   const row=takeCard(a,now);
   if(!row){finish();return;}
   const latest=records[row.item.id];
   if(a.free||latest?.t===row.stamp){a.current=row;break;}
   resync(a,row,latest);
  }
  a.current.item.reset?.();
  render();
 }
 function tick(){
  clearTimeout(timer);
  if(!host?.open||scene!=='card'||!session||document.hidden)return;
  if(openAs!==srOwner()){close();return;}
  const clock=pane.querySelector('#srClock');
  if(!clock)return;
  const a=session,now=Date.now(),next=a.waiting.reduce((n,row)=>Math.min(n,row.ready),Infinity);
  if(next===Infinity)return;
  if(a.index>=a.queue.length||next<=now){
   clock.textContent='다음 카드로 재출제';
   return;
  }
  const left=Math.ceil((next-now)/1000);
  clock.textContent='재출제까지 '+Math.floor(left/60)+':'+String(left%60).padStart(2,'0');
  atDue(next-(left-1)*1000,tick);
 }
 function render(){
  const a=session,{item,grade}=a.current,r=a.reveal;
  const done=a.ratings.good+a.ratings.easy;
  const heading=a.free?'기록 없이 연습':item.kind==='q'?'문제 복습':'가림막 복습';
  const detail='<div class="sr-label"><span>'+srEscape(srGetName(item.chapter))+'</span><small>'+srEscape(item.label)+'</small></div>';
  const bar='<div class="sr-progress"><span style="width:'+100*done/a.total+'%"></span></div>';
  const badge=grade?'이전 평가 <span class="sr-'+grade+'">'+(grade==='again'?'다시':'어려움')+'</span>':'';
  const clock=a.waiting.length?'<span id="srClock" role="timer"></span>':'';
  const live=badge||clock?'<div class="sr-round">'+(badge||'반복 대기 '+a.waiting.length+'개')+clock+'</div>':'';
  const html=bar+live+detail+'<article class="sr-content">'+value(r?item.back:item.front)+'</article>';
  const defer=!grade?b('skip','건너뛰기','sr-minor'):
   (a.index<a.queue.length||a.waiting.length?b('skip','뒤로 보내기','sr-minor'):'');
  if(r)a.previewAt=Date.now();
  const controls=!r?defer+b('reveal',item.kind==='mask'?'가림막 열기':'정답 확인','sr-primary'):
   grades(a.free?null:srSchedule()[item.id],a.previewAt,a.free);
  write(heading,'완료 '+done+' / '+a.total,html,controls);
  tick();
  const target=pane.querySelector('.sr-content');
  Promise.resolve(item.mount?.(target,r)).catch(()=>{if(target.isConnected)notice('일부 도판을 불러오지 못했습니다.')});
 }
 function finish(){
  const a=session;
  clearTimeout(timer);
  scene='done';host.dataset.scene=scene;
  const n=a.ratings.good+a.ratings.easy,count=n+a.ratings.again+a.ratings.hard;
  const results='<p class="sr-tally">전체 평가 '+count+'회 · 반복 '+(count-n)+'회</p><div class="sr-counts">'+
   srRatings.map(([k,label])=>'<div class="sr-res sr-'+k+'"><b>'+a.ratings[k]+'</b>'+label+'</div>').join('')+'</div>';
  const msg=a.free?'연습 결과는 복습 일정에 반영되지 않습니다.':a.skip?'건너뛴 '+a.skip+'개의 일정은 그대로입니다.':'이번 복습에서 다시 볼 카드가 없습니다.';
  write('복습 결과','','<div class="sr-empty"><strong>'+n+'개 '+(a.free?'연습':'복습')+' 완료</strong>'+results+'<p>'+msg+'</p></div>',
   b('home','복습 설정으로','sr-primary'));
 }
 function move(cmd){
  const a=session,row=a.current,item=row.item,now=Date.now();
  if(cmd==='skip'){
   if(row.grade)a.waiting.push({...row,ready:now+srRetryMs[row.grade]});
   else a.skip++;
  }else{
   const store=a.free?null:srSchedule(),prev=store?.[item.id];
   if(!a.free&&prev?.t!==row.stamp){
    resync(a,row,prev);
   }else{
    const entry=srNext(prev,cmd,now,a.previewAt);
    if(!a.free){
     store[item.id]=entry;
     if(!srStoreSet('schedule',store))notice('저장 공간이 부족합니다. 이번 복습 일정은 이 창에서만 유지됩니다.');
    }
    a.ratings[cmd]++;
    if(entry.repeat)a.waiting.push({item,stamp:entry.t,grade:cmd,ready:entry.d});
   }
  }
  a.current=null;
  present();
 }
 // Reset only scheduling state. The question bank, annotations and source
 // progress never participate in the write. Undo lives only in this dialog.
 let resetDraft=null, resetUndo=null;
 function resetIds(records,whole){
  const scope=whole?null:new Set(srScoped(all,selection,records).map(card=>card.id));
  return Object.keys(records).filter(id=>{
   if(!/^(q|mask):/.test(id)||(scope&&!scope.has(id)))return false;
   const v=records[id];
   // A pin or a wrong-answer flag alone enrolls a new card, not a past review.
   return v&&(v.d>0||v.n>0||v.days>0||v.ease>0||srRetryGrade(v));
  }).sort();
 }
 function signature(records,ids){
  return JSON.stringify(ids.map(id=>[id,records[id]]));
 }
 function resetView(whole,message=''){
  clearTimeout(timer);
  scene='reset';host.dataset.scene=scene;
  const records=srSchedule(),ids=resetIds(records,whole);
  resetDraft={whole,snapshot:signature(records,ids)};
  const q=ids.filter(id=>id.startsWith('q:')).length;
  const user=srMe(),account=user?.id?'@'+user.id:'게스트';
  const kind={mix:'문제와 가림막',mask:'가림막',q:'문제'}[selection.kind];
  const label=whole?'전체 단원 · 문제와 가림막':(selection.chapter?srGetName(selection.chapter):'전체 단원')+' · '+kind;
  const detail=whole?'불러오지 않은 단원의 기록도 포함합니다.':'현재 필터에 맞는 카드 전체가 대상입니다. 복습 분량 제한은 적용되지 않습니다.';
  const html='<div class="sr-reset-view"><div class="sr-switch">'+chip('reset-scope','현재 선택 범위',!whole)+chip('reset-all','전체 기록',whole)+'</div>'+
   '<div class="sr-stat" aria-live="polite"><div>'+srEscape(label)+'</div><strong>초기화 대상 '+ids.length+'개</strong><span>문제 '+q+' · 가림막 '+(ids.length-q)+'</span><small>'+detail+'</small></div>'+
   '<p>'+(ids.length?'선택한 카드의 평가 단계와 다음 복습일을 지웁니다. 해당 카드는 처음부터 다시 복습할 수 있습니다.':'이 범위에는 초기화할 복습 기록이 없습니다.')+'</p>'+
   '<p>가림막·필기, 오답노트, 북마크, 직접 추가한 문제와 시험 성적은 유지됩니다.</p>'+
   '<small>'+srEscape(account)+' · 이 브라우저의 병리 학습사이트와 CBT 문제은행에 함께 적용됩니다.</small></div>';
  write('복습 기록 초기화','',html,b('reset-cancel','취소','sr-minor')+b('reset-confirm',ids.length+'개 초기화','sr-confirm',ids.length?'':'disabled'));
  notice(message);
 }
 function resetApply(){
  if(!resetDraft)return;
  const records=srSchedule(),{whole,snapshot}=resetDraft;
  const ids=resetIds(records,whole);
  if(snapshot!==signature(records,ids)){
   resetView(whole,'복습 기록이 변경됐습니다. 대상을 다시 확인해 주세요.');
   return;
  }
  if(!ids.length)return;
  const before=new Map();
  for(const id of ids){
   before.set(id,records[id]);
   const keep={...records[id]};
   for(const field of ['d','t','n','days','ease','repeat'])delete keep[field];
   if(Object.keys(keep).length)records[id]=keep;
   else delete records[id];
  }
  const saved=srStoreSet('schedule',records);
  resetUndo={before,after:signature(records,ids)};
  setup();
  if(!saved)notice('브라우저 저장소에 쓸 수 없어 이 창에서만 초기화했습니다.');
 }
 function undoReset(){
  if(!resetUndo)return;
  const {before,after}=resetUndo,records=srSchedule();
  if(signature(records,Array.from(before.keys()))!==after){
   resetUndo=null;setup();
   notice('카드에 새로운 기록이 있어 덮어쓰지 않았습니다.');
   return;
  }
  for(const [id,entry] of before)records[id]=entry;
  const saved=srStoreSet('schedule',records);
  resetUndo=null;setup();
  notice(saved?'초기화 전 복습 일정으로 되돌렸습니다.':'브라우저 저장소에 쓸 수 없어 이 창에서만 복원했습니다.');
 }
 function act(cmd){
  if(!host.open||openAs!==srOwner()||cmd==='close'){close();return;}
  if(scene==='reset'){
   if(cmd==='reset-cancel')setup();
   else if(cmd==='reset-all'||cmd==='reset-scope')resetView(cmd==='reset-all');
   else if(cmd==='reset-confirm')resetApply();
   return;
  }
  if(scene==='setup'&&cmd==='reset'){resetView(false);return;}
  if(scene==='setup'&&cmd==='reset-undo'){undoReset();return;}
  if(cmd==='refresh'){warn='';reload();return}
  if(cmd==='home'){setup();return;}
  if(scene==='setup'){
   if(cmd==='extra'){reload(true);return}
   if(cmd==='go'||cmd==='free'){begin(cmd);return;}
   const kind=cmd.startsWith('kind-');
   if(kind)selection.kind=cmd.slice(5);
   else if(cmd.startsWith('limit-'))limit=Number(cmd.slice(6));
   else return;
   for(const btn of pane.querySelectorAll(kind?'[data-sr^="kind-"]':'[data-sr^="limit-"]'))btn.setAttribute('aria-pressed',String(btn.dataset.sr===cmd));
   if(kind)updateOptions();else updateCounts();
   return;
  }
  if(scene!=='card'||!session)return;
  if(cmd==='reveal'&&!session.reveal){session.reveal=true;render();return;}
  const rating=srRatings.some(([id])=>id===cmd);
  if((!session.reveal&&cmd==='skip')||(session.reveal&&rating))move(cmd);
 }

 document.addEventListener('click',ev=>{
  const button=ev.target?.closest?.('button.sr-open');
  if(button){ev.preventDefault();open(button);}
 });
 document.defaultView?.addEventListener('storage',ev=>{
  if(host?.open&&scene==='setup'&&ev.key===srKey('schedule'))updateCounts();
 });
 document.addEventListener('visibilitychange',()=>{
  if(!host?.open||document.hidden)return;
  if(scene==='setup')updateCounts();
  else if(scene==='card')tick();
 });
 return {open,close};
})();

export {
  questionReports, srCacheBoard, srQKey, srQNotifyMiss, srQPinButton, srQRich, srReadDb,
  srWorkspace
};
