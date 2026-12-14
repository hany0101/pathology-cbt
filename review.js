import {
  EXCLUDED, QUESTIONS
} from './sync.js';
import {
  CH_MAP, closeModal, esc, isAdmin, renderImgsHtml, showToast, sortById, state
} from './app.js';
import {
  XP
} from './exam.js';
import {
  modeAfterExam, modeStudyCard, renderAll, renderMain, srcNotes, srcReason, xpModal
} from './study.js';
import {
  copyChapterRow
} from './admin.js';

// Compile chapter files into independent views. Never patch a sheet row or promote a draft.
function modeCompile(packs,legacy,preview=false){
 const study=new Map(),exam=new Map(),aliases=new Map(),chapters=new Map(),errors=[];
 const result={study,exam,aliases,chapters,errors};
 const sourceBank=new Map(),bankDup=new Set(),byChapter=new Map(),usedForms=new Map(),setOwners=new Map();
 const object=x=>!!x&&typeof x==='object'&&!Array.isArray(x);
 const filled=x=>typeof x==='string'&&!!x.trim();
 const text=x=>typeof x==='string'?x:'';
 const positive=x=>Number.isSafeInteger(x)&&x>0;
 const code=x=>typeof x==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,63}$/.test(x);
 const qid=x=>typeof x==='string'&&/^Q[0-9]{1,16}$/.test(x);
 const unique=xs=>new Set(xs).size===xs.length;
 const ids=(xs,test=code)=>Array.isArray(xs)&&xs.length>0&&xs.every(test)&&unique(xs);
 const mediaId=x=>typeof x==='string'&&/^[\w-]{16,200}$/.test(x);
 const mediaOK=xs=>Array.isArray(xs)&&xs.every(mediaId)&&unique(xs);
 const images=(xs,label)=>xs.map((id,i)=>({id,label:label+' '+(i+1)}));
 const same=(xs,ys)=>xs.length===ys.length&&xs.every(x=>ys.includes(x));
 const plain=x=>text(x).normalize('NFKC').replace(/\s+/g,' ').trim();
 function safeLink(input){
  const s=text(input).trim();
  if(!s||/[\x00-\x1f\x7f<>"'\\]/.test(s))return '';
  if(/^https:\/\//i.test(s)){
   try{const u=new URL(s);return u.protocol==='https:'&&!u.username&&!u.password?u.href:''}catch(_){return ''}
  }
  if(/^(?:[/.]{2,}|[?#])|:|(?:^|\/)\.\.(?:\/|$)|%(?:2e|2f|5c)/i.test(s))return '';
  return s;
 }
 function invalidText(v){return v!=null&&typeof v!=='string'}
 function assert(flag,why){if(!flag)throw new Error(why)}
 function original(p,r,ch,headers){
  const s=r.study,v=r.review;
  assert(object(s)&&object(v)&&positive(s.page)&&(s.excerptPage==null||positive(s.excerptPage)),'원본 쪽수 또는 검토 정보 누락');
  assert(filled(s.location)&&filled(s.examLabel)&&!invalidText(s.stem),'원문 구역·회차·지문 확인 필요');
  assert((s.options==null||Array.isArray(s.options))&&(s.answerNotes==null||Array.isArray(s.answerNotes)),'원보기 또는 답 표기 형식 오류');
  const options=s.options==null?null:s.options.map(o=>{
   assert(o==null||(object(o)&&!invalidText(o.text)&&(o.id==null||code(o.id))),'원보기 형식 오류');
   return {id:text(o?.id),text:text(o?.text),label:text(o?.label)||text(o?.displayLabel),origin:text(o?.origin)};
  });
  assert(unique((options||[]).map(o=>o.id).filter(Boolean)),'원보기 ID 중복');
  const answerNotes=(s.answerNotes||[]).map(a=>{
   assert(object(a)&&filled(a.kind)&&!invalidText(a.text)&&!invalidText(a.location),'원답·수정 이력 형식 오류');
   return {kind:a.kind,text:text(a.text),location:text(a.location)};
  });
  assert(s.answerIsOfficial==null||typeof s.answerIsOfficial==='boolean','공식 정답 표기 오류');
  assert(s.answerIsOfficial!==true||filled(s.officialAnswerSource),'공식 정답 출처 누락');
  assert(!invalidText(v.holdReason)&&!invalidText(v.duplicateGroup)&&text(v.duplicateGroup).length<=64&&!invalidText(v.note)&&!invalidText(v.correction),'검토 의견·보류 사유·중복 그룹 형식 오류');
  const refs=v.references??[];
  assert(Array.isArray(refs)&&refs.every(x=>filled(x)&&(!/^[a-z][\w+.-]*:/i.test(x.trim())||safeLink(x))),'검토 근거 형식 오류');
  assert(s.sourceUrl==null||safeLink(s.sourceUrl),'문항별 원본 주소 오류');
  const qi=s.visibleQuestionImageIds??[],ei=s.explanationImageIds??[];
  assert(mediaOK(qi)&&mediaOK(ei)&&!qi.some(id=>ei.includes(id)),'원본 문제·해설 도판 ID 확인 필요');
  assert(s.questionImageRequired==null||typeof s.questionImageRequired==='boolean','도판 필수 여부 오류');
  // Keep instructional evidence apart from the PPT transcription and the exam form.
  const books=Array.isArray(v.bookReferences)?v.bookReferences.filter(object).map(b=>({
   chapter:positive(b.chapter)?b.chapter:text(b.chapter),section:text(b.section),figureOrTable:text(b.figureOrTable)
  })):[];
  const evidence=object(v.externalEvidence)?{title:text(v.externalEvidence.title),url:safeLink(v.externalEvidence.url)}:null;
  const extra=object(s.additionalSource?.study)?s.additionalSource.study:null;
  const additionalSource=extra?{
    examLabel:text(extra.examLabel)||text(s.additionalSource.examLabel),stem:text(extra.stem),
    options:Array.isArray(extra.options)?extra.options.map(o=>({label:text(o?.label)||text(o?.displayLabel),text:text(o?.text)})):[],
    answerNotes:Array.isArray(extra.answerNotes)?extra.answerNotes.map(n=>text(n?.text)).filter(Boolean):[]
  }:null;
  const review={bookTitle:text(v.bookTitle),bookReferences:books,externalEvidence:evidence,textbookPending:v.textbookPending===true,
   keyBasis:text(v.keyBasis),imageNote:text(v.imageNote),holdReason:text(v.holdReason),note:text(v.note),correction:text(v.correction),references:refs.slice(),duplicateGroup:text(v.duplicateGroup).trim(),planId:text(v.planId)};
  if(v.holdReason && object(v.learningKey) && filled(v.learningKey.label) && filled(v.learningKey.note))
   review.learningKey={label:v.learningKey.label,note:v.learningKey.note,trace:text(v.learningKey.trace)};
  if(object(v.verifiedKey)){
   const a=v.verifiedKey;
   const edits={};
   for(const o of options||[]) if(o.id && o.text && filled(a.displayOptions?.[o.id]))edits[o.id]=a.displayOptions[o.id];
   if(filled(a.label)&&ids(a.ids)&&ids(s.answerConceptIds)&&same(s.answerConceptIds,a.ids)&&filled(a.ref)&&
      a.location===s.location&&books.length&&v.requiresEditorialApproval===false&&!v.textbookPending&&!v.holdReason){
    review.verifiedKey={ids:a.ids.slice(),label:a.label,ref:a.ref,form:a.form,version:a.version,
     originalNote:text(a.originalNote),displayOptions:edits};
   }
  }
  // Preserve the complete audit for the importer. Only the teaching text belongs on a card.
  const sys=!!v.sourceAction&&positive(v.bookPage);
  const held=review.holdReason.trim();
  const main=sys?review.correction:(review.note||review.correction);
  const concern=held||(!sys&&review.note&&review.correction?review.correction:'');
  review.readerText=main&&main.trim()!==concern.trim()?main:'';
  review.readerConcern=concern;
  return {
   sourceId:r.sourceId,chapter:ch,sourceFile:p.sourceFile,sourceFileSha256:p.sourceFileSha256.toLowerCase(),
   slideExcerpt:text(p.slideExcerpt),sourceUrl:safeLink(s.sourceUrl||p.sourceUrl),
   study:{additionalSource,page:s.page,excerptPage:s.excerptPage||null,location:s.location,examLabel:s.examLabel,stem:text(s.stem),options,
    answerNotes,answerIsOfficial:s.answerIsOfficial??null,officialAnswerSource:text(s.officialAnswerSource),
    explanation:text(s.explanation),concepts:text(s.concepts),answerConceptIds:ids(s.answerConceptIds)?s.answerConceptIds.slice():[],
    visibleQuestionImageIds:qi.slice(),explanationImageIds:ei.slice(),questionImageRequired:s.questionImageRequired},
   review,headers:headers.slice(),qImgs:images(qi,'문제 도판'),expImgs:images(ei,'원본 해설 도판'),reason:''
  };
 }
 function candidate(entry,r,f,sets,meta){
  const id=entry.sourceId,ch=entry.chapter,s=entry.study,v=entry.review,prev=sourceBank.get(id)||{};
  const multiple=f.format==='multiple',shared=f.format==='extendedMatching';
  assert(['single','multiple','extendedMatching'].includes(f.format),'출제 형식 오류');
  assert(filled(f.stem)&&filled(f.explanation)&&filled(f.editNote),'출제 지문·해설·편집 이력 누락');
  assert(preview||filled(f.robbinsRef),'Robbins 근거 누락');
  assert(filled(s.stem)||entry.qImgs.length,'원본 물음 누락');
  // A deliberately reviewed answer may occupy a separate field when the source has no answer line.
  const checked=v.verifiedKey;
  if(r.review.verifiedKey!=null){
   assert(checked && checked.form===f.formId && checked.version===f.version && checked.ref===f.robbinsRef &&
     ids(f.correctOptionIds)&&same(checked.ids,f.correctOptionIds)&&v.bookReferences.some(b=>b.chapter&&filled(b.section)) &&
     f.status==='approved' && r.review.disposition==='candidate' && !v.holdReason,'교재 검증 답과 출제본의 정보가 일치하지 않습니다.');
  }
  assert(s.answerNotes.some(a=>filled(a.text)&&filled(a.location))||
    (!s.answerNotes.length&&checked&&filled(checked.originalNote)&&filled(s.location)&&filled(f.robbinsRef)),
    '원본 답 또는 검증된 교재 답과 위치 누락');
  assert(ids(s.answerConceptIds)&&ids(f.correctOptionIds)&&same(s.answerConceptIds,f.correctOptionIds),'원본과 출제본의 정답 ID 불일치 또는 누락·중복');
  // A surviving number/letter alone does not supply a missing original option.
  if(s.answerNotes.length===1&&s.answerNotes[0].kind==='key'){
   const note=plain(s.answerNotes[0].text).replace(/^(?:정?답|answer)\s*[.):：-]?\s*/i,'').replace(/[.)]$/,'');
   const labels=note.split(/[,·/\s]+/);
   if(labels.every(x=>/^(?:[0-9]{1,2}번?|[가나다라마바사아자차카타파하]|[A-H])$/.test(x))){
    const surviving=(s.options||[]).filter(o=>filled(o.text)&&filled(o.id));
    const perYear=checked&&note.includes('//')&&(s.examLabel.match(/(?:19|20)\d{2}/g)||[]).length>=2;
    assert((labels.length===f.pickCount||perYear)&&s.answerConceptIds.every(id=>surviving.some(o=>o.id===id&&(!perYear||labels.includes(o.label)))),'번호로 남은 정답에 대응하는 원보기 누락');
   }
  }
  assert(positive(f.pickCount)&&f.pickCount===f.correctOptionIds.length&&(shared||(multiple?f.pickCount>1:f.pickCount===1)),'선택 수 또는 정답 수 불일치');
  const set=shared?sets.get(f.optionSetId):null;
  if(shared){
   assert(set&&set.memberSourceIds.includes(id)&&f.options==null,'R형 세트 연결 오류');
  }else assert(f.optionSetId==null,'공통보기 세트와 문항 형식 불일치');
  const raw=shared?set.options:f.options;
  assert(Array.isArray(raw)&&raw.length>f.pickCount&&raw.length<=35,'출제 보기 누락 또는 개수 오류');
  assert(raw.every(o=>object(o)&&code(o.id)&&plain(o.text)&&filled(o.origin)),'보기 ID·문구·출처 누락');
  assert(unique(raw.map(o=>o.id))&&unique(raw.map(o=>plain(o.text))),'보기 ID 또는 보기 문구 중복');
  if(f.format==='single'&&raw.some(o=>o.origin==='editor'))assert(raw.length===5,'보기를 새로 구성한 단일정답형은 5개 필요');
  const answers=[];
  const options=raw.map((o,i)=>{
   if(f.correctOptionIds.includes(o.id))answers.push(i+1);
   return {id:o.id,t:o.text,r:o.origin==='editor',origin:o.origin,rationale:text(o.rationale)};
  });
  assert(answers.length===f.pickCount,'정답에 해당하는 보기 없음');
  const qi=f.questionImageIds,ei=f.explanationImageIds??[];
  assert(mediaOK(qi)&&mediaOK(ei),'출제 도판 목록 또는 도판 ID 오류');
  assert(!qi.some(x=>ei.includes(x)||s.explanationImageIds.includes(x)),'해설 도판이 문제에 포함됨');
  const required=f.requiredQuestionImageIds??[];
  assert(mediaOK(required)&&required.every(x=>qi.includes(x)),'필수 문제 도판 ID 누락');
  const min=f.requiredImageCount??0;
  assert(Number.isSafeInteger(min)&&min>=0&&qi.length>=min,'필수 도판 수 부족');
  const requires=entry.qImgs.length||s.questionImageRequired||f.questionImageRequired||f.requiresImage||f.hasImage||
   (prev.qImgs?.length&&s.questionImageRequired!==false);
  assert(!r.study.missingQuestionImage&&!r.review.missingQuestionImage&&!f.missingQuestionImage&&(!requires||qi.length),'필수 문제 도판 누락');
  const years=s.examLabel,latestYear=Math.max(0,...(years.match(/(?:19|20)\d{2}/g)||[]).map(Number))||prev.latestYear||0;
  const dg=v.duplicateGroup||meta.related.get(id)||text(prev.dupGroup).trim();
  const duplicateGroup=/^(0|-|none|null|undefined)$/i.test(dg)?'':dg;
  const planId=text(f.planId)||v.planId||text(prev.planId);
  return {id,chId:ch,kind:'Q',vol:prev.vol||1,years,latestYear,source:'past',planId,
   isOutOfDate:prev.isOutOfDate===true,dupGroup:duplicateGroup,relGroup:text(prev.relGroup),level:text(f.level)||text(prev.level),
   stem:f.stem,options,answers,requiredCount:f.pickCount,isRType:f.pickCount>1,invalidKey:false,
   explanation:f.explanation,conceptsHtml:'',rawText:'',qImgs:images(qi,'문제 도판'),expImgs:images(ei,'해설 도판'),
   modeForm:{sourceId:id,formId:f.formId,version:f.version,status:preview?'draft':f.status,declaredStatus:f.status,format:f.format,pickCount:f.pickCount,
    optionSetId:set?.id||null,memberSourceIds:set?set.memberSourceIds.slice():[],allowReuse:set?.allowReuse??true,
    correctOptionIds:f.correctOptionIds.slice(),leadIn:text(set?.leadIn),theme:text(set?.theme),
    origin:text(set?.origin)||text(f.origin),duplicateGroup,editNote:f.editNote,robbinsRef:text(f.robbinsRef)}
  };
 }
 preview=preview===true;
 if(!Array.isArray(packs)||!Array.isArray(legacy)){errors.push('검수 자료 또는 기존 문항 목록 형식 오류');return result}
 for(const q of legacy){
  if(!q||!q.id)continue;
  if(sourceBank.has(q.id))bankDup.add(q.id);
  sourceBank.set(q.id,q);
  if(!byChapter.has(q.chId))byChapter.set(q.chId,new Set());
  byChapter.get(q.chId).add(q.id);
 }
 const grouped=new Map(),owners=new Map();
 for(const p of packs){
  const ch=p?.chapter??p?.records?.[0]?.chapter;
  if(!/^(?:ch(?:0[1-9]|1\d|2\d)|cy0[12]|fo01|prac)$/.test(text(ch))){errors.push('챕터 코드 누락 또는 오류');continue}
  if(!grouped.has(ch))grouped.set(ch,[]);
  grouped.get(ch).push(p);
  // Collisions across chapters must not select a winner based on input order.
  function claim(index,key){
   if(!code(key))return;
   if(!index.has(key))index.set(key,new Set());
   index.get(key).add(ch);
  }
  for(const r of Array.isArray(p.records)?p.records:[]){
   claim(owners,r?.sourceId);
   for(const f of Array.isArray(r?.exam)?r.exam:[r?.exam])claim(usedForms,f?.formId);
  }
  for(const a of Array.isArray(p.nonQuestionAliases)?p.nonQuestionAliases:[])claim(owners,a?.id);
  for(const set of Array.isArray(p.optionSets)?p.optionSets:[])claim(setOwners,set?.id);
 }
 for(const [ch,list] of grouped){
  const p=list[0],stats={chapter:ch,total:0,approved:0,held:0,aliases:0,preview,errors:[],valid:false};
  chapters.set(ch,stats);
  function problem(msg){const m=ch+' · '+msg;stats.errors.push(m);errors.push(m)}
  try{
   assert(list.length===1,'챕터 파일 중복');
   assert(p.schemaVersion==='proposal-1'&&p.pageIndexBase===1,'지원하지 않는 스키마 또는 쪽 번호 기준');
   assert(typeof p.productionEnabled==='boolean'&&(preview||p.productionEnabled),'테스트 전용 파일은 배포할 수 없습니다');
   assert(filled(p.sourceFile)&&typeof p.sourceFileSha256==='string'&&/^[a-f\d]{64}$/i.test(p.sourceFileSha256),'원본 파일명 또는 SHA-256 누락');
   assert((p.sourceUrl==null||safeLink(p.sourceUrl))&&!invalidText(p.slideExcerpt),'원본 주소 또는 발췌본 파일명 오류');
   assert(Array.isArray(p.records)&&p.records.length,'문항 목록 누락');
   const aliasesIn=p.nonQuestionAliases??[],setsIn=p.optionSets??[],relatedIn=p.relatedOutsideSample??[];
   assert([aliasesIn,setsIn,relatedIn].every(Array.isArray),'제목·세트·연계 목록 형식 오류');
   const idsIn=p.records.map(r=>r?.sourceId).concat(aliasesIn.map(a=>a?.id));
   assert(ids(idsIn,qid)&&idsIn.every(id=>owners.get(id).size===1),'원본 ID 누락·중복 또는 형식 오류');
   assert(p.records.every(r=>(r.chapter??p.chapter)===ch),'다른 챕터 문항이 섞여 있습니다');
   const expected=byChapter.get(ch)||new Set();
   if(!preview){
    const missing=[...expected].filter(id=>!owners.has(id)||!owners.get(id).has(ch));
    const extra=idsIn.filter(id=>!expected.has(id)||bankDup.has(id));
    assert(!missing.length&&!extra.length,'기존 두 목록과 ID 대조 실패'+(missing.length?' · 누락 '+missing.slice(0,10).join(', '):'')+(extra.length?' · 미등록·중복 '+extra.slice(0,10).join(', '):''));
   }
   const related=new Map(),localIds=new Set(p.records.map(r=>r.sourceId)),headers=new Map(),localAliases=new Map();
   for(const a of relatedIn){
    assert(qid(a?.id)&&!related.has(a.id)&&filled(a.duplicateGroup)&&a.duplicateGroup.length<=64,'연계 중복 그룹 오류');
    related.set(a.id,a.duplicateGroup.trim());
   }
   for(const a of aliasesIn){
    assert(filled(a.role)&&filled(a.text)&&positive(a.page)&&ids(a.childIds,qid)&&a.childIds.every(id=>localIds.has(id)||related.has(id)),'제목·공통 지시문 연결 오류 '+a.id);
    localAliases.set(a.id,{id:a.id,chapter:ch,role:a.role,text:a.text,page:a.page,childIds:a.childIds.slice()});
    for(const id of a.childIds){
     if(!headers.has(id))headers.set(id,[]);
     headers.get(id).push(a.text);
    }
   }
   const sets=new Map(),setMembers=new Set();
   for(const x of setsIn){
    assert(code(x?.id)&&!sets.has(x.id)&&setOwners.get(x.id).size===1&&ids(x.memberSourceIds,qid)&&x.memberSourceIds.length>=2,'R형 세트 ID·구성 중복 또는 형식 오류');
    assert(x.memberSourceIds.every(id=>localIds.has(id)&&!setMembers.has(id)),'R형 구성 문항 누락 또는 여러 세트에 중복 배정');
    assert(x.atomic===true&&typeof x.allowReuse==='boolean'&&filled(x.leadIn)&&filled(x.origin),'R형 세트 지시문·출처·배정 규칙 누락');
    sets.set(x.id,x);
    for(const id of x.memberSourceIds)setMembers.add(id);
   }
   const localStudy=new Map(),localExam=new Map(),formIds=new Set();
   for(const r of p.records){
    const id=r.sourceId;
    let entry;
    try{entry=original(p,r,ch,headers.get(id)||[])}
    catch(e){throw Error(id+' · '+e.message)}
    localStudy.set(id,entry);
    const forms=r.exam==null?[]:Array.isArray(r.exam)?r.exam:[r.exam];
    const versions=new Set();
    for(const f of forms){
     assert(code(f?.formId)&&usedForms.get(f.formId).size===1&&!formIds.has(f.formId)&&positive(f.version)&&!versions.has(f.version),id+' · 출제본 ID·버전 누락 또는 중복');
     assert(filled(f.status)&&(f.active===undefined||typeof f.active==='boolean'),id+' · 출제 상태 또는 활성 여부 확인 필요');
     formIds.add(f.formId);versions.add(f.version);
    }
    const active=forms.filter(f=>f.active!==false);
    if(active.length>1){entry.reason='활성 출제본 중복';problem(id+' · '+entry.reason);continue}
    const f=active[0];
    if(entry.review.holdReason.trim()||!f||!(f.status==='approved'||(preview&&f.status==='draft'))){
     entry.reason=entry.review.holdReason.trim()||(!f?'출제본 없음':'검수 대기');continue;
    }
    try{
     assert(!related.has(id)||!entry.review.duplicateGroup||entry.review.duplicateGroup===related.get(id),'중복 그룹 기록 충돌');
     localExam.set(id,candidate(entry,r,f,sets,{related}));
    }catch(e){entry.reason=e.message;problem(id+' · '+entry.reason)}
   }
   for(const set of sets.values()){
    const members=set.memberSourceIds.map(id=>localExam.get(id));
    const dup=members.map(q=>q?.dupGroup).filter(Boolean);
    const ok=members.every(q=>q?.modeForm.optionSetId===set.id)&&unique(dup)&&
     (set.allowReuse||unique(members.flatMap(q=>q.modeForm.correctOptionIds)));
    if(ok)continue;
    if(members.every(Boolean))problem(set.id+' · R형 구성·정답 재사용·중복 그룹 불일치');
    for(const id of set.memberSourceIds){
     const entry=localStudy.get(id);
     if(!entry.reason)entry.reason='R형 세트 전체 승인 필요';
     localExam.delete(id);
    }
   }
   for(const [id,e] of localStudy)study.set(id,e);
   for(const [id,a] of localAliases)aliases.set(id,a);
   for(const [id,q] of localExam)exam.set(id,q);
   stats.total=localStudy.size;stats.approved=localExam.size;stats.held=stats.total-stats.approved;stats.aliases=localAliases.size;stats.valid=!stats.errors.length;
  }catch(e){problem(e.message)}
 }
 return result;
}

// Immutable sheet -> original study view / independently approved exam forms.
const modePublished={active:[],archive:[]};
const sourceGuide=Object.create(null), sourcePages=Object.create(null);
let modeRelease=modePublished,modeBank=modeCompile([],[]),modeArchive=new Map(),modePast=[],modeLocalOwner=null;
const modeCh=p=>p?.chapter||p?.records?.[0]?.chapter;
const modeVersion=(q)=>JSON.stringify([q.id,q.modeForm.formId,q.modeForm.version]);
const modeIdentity=(q)=>JSON.stringify([q.stem,q.options,q.modeForm,q.qImgs,q.expImgs,q.explanation]);
function modeActivate(packs,archive=modeRelease.archive){
 const legacy=QUESTIONS.concat(EXCLUDED),live=modeCompile(packs,legacy);
 const prev=new Map();
 for(const p of archive||[]){
  if(!p?.productionEnabled)continue;
  const older=modeHistorical(p,legacy);
  for(const [id,q] of older.exam)prev.set(modeVersion(q),{q,entry:older.study.get(id)});
 }
 // A newer revision never changes the source or answer key of an open session.
 modeArchive=prev;modeBank=live;
 modePast=[...live.exam.values()].sort(sortById);
 XP.inventory=null;XP.plan=null;
 return live;
}
function modeRebuild(){
 if(modeLocalOwner&&(!isAdmin()||state.user!==modeLocalOwner)){
  restoreNotes();modeRelease=modePublished;modeLocalOwner=null;modeClearFiles();
 }
 modeActivate(modeRelease.active);
}

// Chapter files contain no credentials or learner state. Prepare the full set before swapping it in.
let publishedNotes={guide:{},pages:{}};
function validNoteBlocks(page){
 if(page.blocks==null)return true;
 const positive=n=>Number.isInteger(n)&&n>0;
 return Array.isArray(page.blocks)&&page.blocks.length>0&&page.blocks.every(b=>{
  if(typeof b==='string')return true;
  if(!b||typeof b!=='object')return false;
  if(b.image===true)return !!page.b;
  if(b.heading)return typeof b.heading==='string';
  const {widths,head,rows,minEm,kind}=b;
  if(!Array.isArray(widths)||!widths.every(positive)||widths.reduce((x,y)=>x+y,0)!==100||
     !positive(minEm)||minEm>140||!['numbers','plain','row'].includes(kind)||
     !Array.isArray(head)||!Array.isArray(rows)||!rows.length)return false;
  // A cell spanning rows reserves its columns through the last covered row.
  return [head,rows].every(group=>{
   const occupied=Array(widths.length).fill(0);
   return group.every((row,y)=>{
    if(!Array.isArray(row))return false;
    let x=0;
    for(const c of row){
     while(occupied[x]>y)x++;
     const {text,colSpan=1,rowSpan=1}=typeof c==='string'?{text:c}:c||{};
     if(typeof text!=='string'||!positive(colSpan)||!positive(rowSpan)||
        x+colSpan>widths.length||y+rowSpan>group.length)return false;
     for(let j=0;j<colSpan;j++){
      if(occupied[x]>y)return false;
      occupied[x++]=y+rowSpan;
     }
    }
    return occupied.every(end=>end>y);
   });
  });
 });
}
function validateChapterFile(file,chapter) {
 const {pack,guide,pages,archive=[]}=file;
 if(!pack?.productionEnabled||pack.chapter!==chapter||!Array.isArray(archive)||
    archive.some(p=>p?.chapter!==chapter||p.productionEnabled!==true))throw Error(chapter+' · 단원 정보 오류');
 const keys=new Set(pack.records.map(r=>r.sourceId));
 if(!guide||!pages||Object.keys(guide).some(k=>!keys.has(k)))throw Error(chapter+' · 해설 ID 오류');
 for(const [key,p] of Object.entries(pages)){
  if(!validNoteBlocks(p))throw Error(chapter+' · '+key+' 표의 행과 열을 확인하세요.');
  if(!/^[A-Z]+\d+$/.test(key)||!/^[-\w]{12,220}$/.test(p.a?.[0])||!Number.isInteger(p.a?.[1]))throw Error(chapter+' · 도판 정보 오류');
  if(p.t?.some(([x,t])=>!Number.isFinite(x)||typeof t!=='string'||t.replace(/<\/?(?:b|em|u|i)>/g,'').includes('<'))||
     p.m?.some(row=>!row.slice(0,5).every(Number.isFinite))||
     (p.b&&(!Array.isArray(p.b)||!p.b.every(Number.isFinite))))throw Error(chapter+' · 원문 표시 형식 오류');
 }
 for(const g of Object.values(guide)){
  if(!g.pages?.length||g.pages.some(p=>!Object.hasOwn(pages,p)))throw Error(chapter+' · 연결된 원문 누락');
 }
 return file;
}
function prepareRelease(files,legacy){
 const active=[], archive=[], guide=Object.create(null), pages=Object.create(null);
 for(const file of files){
  validateChapterFile(file,file.pack.chapter);
  active.push(file.pack);
  archive.push(...(file.archive||[]));
  for(const [k,p] of Object.entries(file.pages)){
   if(pages[k]&&JSON.stringify(pages[k])!==JSON.stringify(p))throw Error(k+' · 단원 간 원문 불일치');
   pages[k]=p;
  }
  Object.assign(guide,file.guide);
 }
 const test=modeCompile(active,legacy);
 if(test.errors.length||!test.study.size)throw Error(test.errors.join('\n')||'검수 단원 없음');
 return {active,archive,guide,pages};
}
function setNotes(guide,pages){
 for(const k of Object.keys(sourceGuide))delete sourceGuide[k];
 for(const k of Object.keys(sourcePages))delete sourcePages[k];
 Object.assign(sourceGuide,guide);Object.assign(sourcePages,pages);
}
function restoreNotes(){setNotes(publishedNotes.guide,publishedNotes.pages)}
function previewNotes(files){
 for(const f of files){
  for(const r of f.pack.records)delete sourceGuide[r.sourceId];
  Object.assign(sourceGuide,f.guide);Object.assign(sourcePages,f.pages);
 }
}
function installRelease({active,archive,guide,pages}){
 modeDropLocal();
 modePublished.active=active;
 modePublished.archive=archive;
 publishedNotes={guide,pages}; restoreNotes();
}
function makeChapterFile(pack,release,input){
 const chapter=modeCh(pack), archive=release.archive.filter(p=>modeCh(p)===chapter);
 const guide={},pages={};
 for(const r of pack.records){
  const g=input.guide?.[r.sourceId]||sourceGuide[r.sourceId];
  if(!g)continue;
  guide[r.sourceId]=g;
  for(const k of g.pages)pages[k]=input.pages?.[k]||sourcePages[k];
 }
 return validateChapterFile({pack,guide,pages,archive},chapter);
}
// The rehearsal owns its selections and option order. It never starts a study session.
function modePreview(root,bank){
 const entries=[...bank.study.values()];
 const box=document.createElement('section');
 box.className='mp-preview';
 root.replaceChildren(box);
 if(!entries.length){box.textContent='미리 볼 학습 원본이 없습니다.';return}
 const attempts=new Map();
 let index=0,exam=false;
 const entry=()=>entries[index];
 const form=()=>bank.exam.get(entry().sourceId);
 const idsOf=q=>q.modeForm.optionSetId?q.modeForm.memberSourceIds:[q.id];
 function attempt(q){
  const k=idsOf(q)[0];
  if(!attempts.has(k))attempts.set(k,{
   order:q.options.map((o,i)=>i+1),graded:false,
   picks:new Map(idsOf(q).map(id=>[id,new Set()]))
  });
  return attempts.get(k);
 }
 const choices=entries.map((e,i)=>'<option value="'+i+'">'+esc(e.chapter.toUpperCase()+' · '+e.sourceId+' · '+e.study.examLabel)+(bank.exam.has(e.sourceId)?'':' · 보류')+'</option>').join('');
 box.innerHTML='<div class="mp-navigate"><button type="button" data-mp="prev" class="sbtn">이전</button>'+
  '<select aria-label="미리 볼 문항" class="sel-in">'+choices+'</select><button type="button" data-mp="next" class="sbtn">다음</button></div>'+
  '<div class="mp-bar"><div class="mp-switch" role="group" aria-label="비교 화면">'+
  '<button type="button" class="sbtn" data-mp="study">학습 원본</button>'+
  '<button type="button" class="sbtn" data-mp="exam">출제본 테스트</button></div>'+
  '<small>미리보기 결과는 학습 기록에 남지 않습니다.</small></div><div class="mp-view"></div>';
 const select=box.querySelector('select'),view=box.querySelector('.mp-view');
 const action=k=>box.querySelector('[data-mp="'+k+'"]');
 function result(q,t){
  const correct=q.modeForm.correctOptionIds,chosen=t.picks.get(q.id);
  const pass=chosen.size===correct.length&&correct.every(id=>chosen.has(id));
  const nums=ids=>t.order.flatMap((n,i)=>ids.includes(q.options[n-1].id)?[(i+1)+'번']:[]).join(', ');
  return '<section class="mp-correction"><h4 class="'+(pass?'mp-ok':'mp-err')+'">'+esc(q.id)+' · '+(pass?'정답':'오답')+'</h4>'+
   '<div>내 선택 '+nums([...chosen])+'　정답 '+nums(correct)+'</div>'+
   (sourceGuide[q.id]&&q.modeForm.formId===modeBank.exam.get(q.id)?.modeForm?.formId?srcReason(bank.study.get(q.id),q,t.order)+srcNotes(q.id):'<p class="ms-copy">'+esc(q.explanation)+'</p>'+renderImgsHtml(q.expImgs||[],'해설 도판'))+
   modeAfterExam(q,bank.study.get(q.id),t.order)+'</section>';
 }
 function draw(focus){
  const q=form(),e=entry();
  select.selectedIndex=index;
  action('prev').disabled=!index;action('next').disabled=index===entries.length-1;
  for(const key of ['study','exam'])action(key).setAttribute('aria-pressed',String((key==='exam')===exam));
  if(!exam){
   view.innerHTML=modeStudyCard(null,e,(index+1)+' / '+entries.length,'',true);
   return;
  }
  if(!q){
   view.innerHTML='<div class="mp-held"><b>출제 보류</b><p>'+esc(e.reason||'사용 가능한 출제본이 없습니다.')+'</p></div>';
   return;
  }
  const f=q.modeForm,t=attempt(q),ids=idsOf(q),chosen=t.picks.get(q.id);
  const shared=!!f.optionSetId,graded=t.graded;
  const status=f.declaredStatus==='approved'?'승인 표기 · 테스트 전용':'미승인 초안';
  const format=shared?'R형 공통보기':f.pickCount>1?'복수정답형':'단일정답형';
  const done=id=>t.picks.get(id).size===bank.exam.get(id).modeForm.pickCount;
  const left=ids.filter(id=>!done(id));
  const group=shared?'<div class="mp-set">'+(f.theme?'<b>'+esc(f.theme)+'</b>':'')+'<p>'+esc(f.leadIn)+'</p>'+
   '<div class="mp-members" role="group" aria-label="공통보기 소문항">'+ids.map((id,i)=>
    '<button type="button" class="sbtn" data-mp="member" data-n="'+i+'" aria-pressed="'+(q.id===id)+'">'+
    esc(id)+' · '+t.picks.get(id).size+'/'+bank.exam.get(id).modeForm.pickCount+'</button>').join('')+'</div></div>':'';
  const buttons=t.order.map((n,i)=>{
   const opt=q.options[n-1],on=chosen.has(opt.id);
   const busy=shared&&!f.allowReuse&&ids.some(id=>id!==q.id&&t.picks.get(id).has(opt.id));
   const correct=graded&&f.correctOptionIds.includes(opt.id);
   const style=correct?' ok':on?(graded?' ng':' sel'):'';
   const badge=correct?'정답':graded&&on?'내 선택':busy?'다른 문항에서 선택':'';
   return '<button type="button" class="choice-btn'+style+'" data-mp="pick" data-n="'+i+'" aria-pressed="'+on+'"'+(graded||busy?' disabled':'')+'>'+
    '<span class="choice-num">'+(i+1)+'</span><span>'+esc(opt.t)+'</span>'+(badge?'<small>'+badge+'</small>':'')+'</button>';
  }).join('');
  const next=shared&&left.length&&!left.includes(q.id)?'<button type="button" class="sbtn" data-mp="member" data-n="'+ids.indexOf(left[0])+'">남은 소문항</button>':'';
  const grade=graded?'<button type="button" class="sbtn" data-mp="reset">다시 풀기</button>':
   next+'<button type="button" data-mp="grade" class="sbtn on"'+(left.length?' disabled':'')+'>'+(shared?'세트 채점':'채점하기')+'</button>';
  view.innerHTML='<div class="card pad"><div class="mp-bar"><div class="row"><span class="bdg b-warn">'+status+'</span>'+
   '<span class="bdg b-pri">'+format+' · '+f.pickCount+'개 선택</span></div>'+
   (graded?'':'<button type="button" class="sbtn" data-mp="mix">보기 섞기</button>')+'</div>'+
   group+'<div class="q-stem">'+esc(q.stem)+'</div>'+renderImgsHtml(q.qImgs||[],'문제 도판')+
   '<div class="choice-list">'+buttons+'</div><div class="mp-bar mp-actions"><span class="mp-feedback" role="status" aria-live="polite">'+
   (graded?'채점 완료':'선택 '+chosen.size+' / '+f.pickCount+(shared?' · 남은 소문항 '+left.length+'개':''))+'</span>'+grade+'</div>'+
   (graded?ids.map(id=>result(bank.exam.get(id),t)).join(''):'')+'</div>';
  if(focus)view.querySelector(focus)?.focus({preventScroll:true});
 }
 select.addEventListener('change',()=>{index=select.selectedIndex;draw()});
 box.addEventListener('click',ev=>{
  const b=ev.target.closest('button[data-mp]');
  if(!b||b.disabled)return;
  const k=b.dataset.mp,n=Number(b.dataset.n);
  if(k==='prev'||k==='next'){index+=k==='prev'?-1:1;draw();return}
  if(k==='exam'||k==='study'){exam=k==='exam';draw();return}
  const q=form();if(!q||!exam)return;
  const t=attempt(q),f=q.modeForm,chosen=t.picks.get(q.id),ids=idsOf(q);
  if(k==='member'){
   index=entries.findIndex(e=>e.sourceId===ids[n]);
   draw('[data-mp="member"][aria-pressed="true"]');return;
  }
  if(k==='reset'){t.graded=false;t.picks.forEach(s=>s.clear());draw('[data-mp="pick"]');return}
  if(t.graded)return;
  if(k==='mix'){
   const prev=t.order.join(',');
   for(let i=t.order.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[t.order[i],t.order[j]]=[t.order[j],t.order[i]]}
   if(t.order.join(',')===prev)t.order.push(t.order.shift());
   draw('[data-mp="mix"]');
  }else if(k==='pick'){
   const id=q.options[t.order[n]-1].id;
   if(chosen.has(id))chosen.delete(id);
   else{
    if(f.pickCount===1)chosen.clear();
    if(chosen.size>=f.pickCount){
     view.querySelector('.mp-feedback').textContent='최대 '+f.pickCount+'개까지 선택할 수 있습니다.';return;
    }
    chosen.add(id);
   }
   draw('[data-mp="pick"][data-n="'+n+'"]');
  }else if(k==='grade'&&ids.every(id=>t.picks.get(id).size===bank.exam.get(id).modeForm.pickCount)){
   t.graded=true;draw('[data-mp="reset"]');
  }
 });
 draw();
}

// Chapter ingestion stays local. Do not serialize the live DOM, account profile, slides or previews.
const modeFiles=new Map();
let modeCandidate=null,modePreviewFiles=new Map();
function modeClearFiles(){
 for(const file of [modeFiles,modePreviewFiles]){
  for(const url of file.values())URL.revokeObjectURL(url);
  file.clear();
 }
 modeCandidate=null;
}
function modeDropLocal(){
 modeClearFiles();
 if(document.getElementById('mfTools')){closeModal();document.getElementById('modalBox').replaceChildren()}
 if(modeLocalOwner){restoreNotes();modeRelease=modePublished;modeLocalOwner=null;modeRebuild()}
}
function modeSourceURL(e){
 const isPreview=modeBank.study.get(e.sourceId)!==e&&modeCandidate?.preview?.study.get(e.sourceId)===e;
 const files=isPreview?modePreviewFiles:modeFiles;
 let url=files.get(e.sourceFileSha256),page=e.study.page;
 if(!url&&e.study.excerptPage&&e.slideExcerpt){
  url=files.get(e.sourceFileSha256+'/'+e.slideExcerpt);if(url)page=e.study.excerptPage;
 }
 if(!url)url=e.sourceUrl;
 return url?url.split('#')[0]+'#page='+page:'';
}
function modeStrip(){
 const total=[...modeBank.chapters.values()].filter(c=>c.valid).length;
 return '<div class="mf-strip"><span><b>원본 대조 '+total+' / '+Object.keys(CH_MAP).length+'단원</b><span>실전 승인 '+modeBank.exam.size+'문항</span>'+
 (modeLocalOwner?'<strong>이 탭에만 적용</strong>':'')+(modeBank.errors.length?'<strong>자료 확인 필요</strong>':'')+
 '</span><button type="button" class="sbtn" onclick="app.modeTools()">'+(isAdmin()?'단원 검수 자료 관리':'단원별 검수 현황')+'</button></div>';
}
function modeStatus(){
 if(state.mode==='study')return '';
 const count=Object.keys(CH_MAP).filter(k=>state.selChs[k]&&modeBank.chapters.get(k)?.valid).length;
 const msg=state.mode==='exam'?'검수 대기 문항은 제외합니다. 세트와 중복 조건에 따라 출제 수가 줄어들 수 있습니다.':
  state.mode==='study'?'원본 대조 전인 단원에는 기존 편집본을 표시합니다. 학습 완료 표시는 점수에 반영되지 않습니다.':
  '원본 대조 전인 단원의 기존 편집본은 연습 전용입니다. 정답이 없거나 불명확한 경우는 제외합니다.';
 return '<p class="mf-help"><b>선택한 단원 중 '+count+'개 대조 완료</b><br>'+msg+'</p>';
}
function modeSave(data,type,name){
 const href=URL.createObjectURL(new Blob([data],{type}));
 const a=document.createElement('a');a.href=href;a.download=name;document.body.append(a);a.click();a.remove();
 setTimeout(()=>URL.revokeObjectURL(href),60000);
}
function modeIDList(ch){
 const rows=QUESTIONS.concat(EXCLUDED).filter(q=>q.chId===ch).sort(sortById);
 return {chapter:ch,purpose:'검수용 ID 대조 목록 · 기존 편집본이며 PPT 원문과 다를 수 있습니다.',count:rows.length,
  items:rows.map(q=>({sourceId:q.id,sheet:q.kind==='E'?'Excluded':'Questions',chapter:q.chId,years:q.years||q.pageRef||'',
    editedStem:q.stem,editedOptions:q.options?.map(o=>o.t),editedAnswer:q.invalidKey?null:q.answers||q.answerText,rawText:q.rawText,
    questionImageIds:(q.qImgs||[]).map(o=>o.id),explanationImageIds:(q.expImgs||[]).map(o=>o.id),
    duplicateGroup:q.dupGroup||'',currentFormId:modeBank.exam.get(q.id)?.modeForm.formId,currentVersion:modeBank.exam.get(q.id)?.modeForm.version}))};
}
function modeChangeGuard(pack,prior){
 const legacy=QUESTIONS.concat(EXCLUDED);
 const live=modeCompile([pack],legacy);
 if(live.errors.length)throw Error(live.errors.join('\n'));
 // Version identity belongs to an original ID. A changed item must get a new form ID and higher version.
 for(const previous of prior){
  if(modeCh(previous)!==modeCh(pack))continue;
  const before=modeHistorical(previous,legacy);
  const historical=new Map([...before.exam.values()].map(q=>[q.modeForm.formId,q.id]));
  for(const [id,q] of live.exam){
   const old=before.exam.get(id),f=q.modeForm;
   if(historical.has(f.formId)&&historical.get(f.formId)!==id)throw Error(id+' · 이전 문항에서 사용한 출제본 ID입니다.');
   if(!old)continue;
   if(f.version<old.modeForm.version||
     ((f.version===old.modeForm.version||f.formId===old.modeForm.formId)&&modeIdentity(q)!==modeIdentity(old))){
     throw Error(id+' · 개정한 지문·보기·정답에는 새 formId와 더 큰 version이 필요합니다.');
   }
  }
 }
}
function modePrepare(files){
 const chapters=new Set(),packs=new Map(modeRelease.active.map(p=>[modeCh(p),p])),history=modeRelease.archive.slice();
 if(state.modeSheetIncomplete)throw Error('두 시트를 모두 불러온 후 다시 시도하세요.');
 if(!files.length||files.some(p=>p?.productionEnabled!==true))throw Error('테스트 자료는 미리보기에서만 열 수 있습니다.');
 for(const p of files){
  const ch=modeCh(p);
  if(chapters.has(ch))throw Error('같은 단원 파일이 두 개 이상입니다.');
  chapters.add(ch);const previous=packs.get(ch);
  if(previous&&JSON.stringify(previous)!==JSON.stringify(p))history.push(previous);
  modeChangeGuard(p,history);packs.set(ch,p);
 }
 const active=[...packs.values()],bank=modeCompile(active,QUESTIONS.concat(EXCLUDED));
 if(bank.errors.length)throw Error(bank.errors.join('\n'));
 return {active,archive:history};
}
function modeHistorical(p,legacy){
 const chId=modeCh(p),old=new Map(legacy.map(q=>[q.id,q]));
 const ids=[...(p.records||[]).map(r=>r.sourceId),...(p.nonQuestionAliases||[]).map(a=>a.id)];
 return modeCompile([p],ids.map(id=>({...old.get(id),id,chId})));
}

async function modeAttachPDF(all,packs,dest){
 for(const file of all){
  const full=packs.filter(p=>p.sourceFile===file.name),excerpt=packs.filter(p=>p.slideExcerpt===file.name);
  if(!full.length&&!excerpt.length)throw Error(file.name+' · JSON의 원본 또는 발췌본 파일명과 다릅니다.');
  if(!(await file.slice(0,5).text()).startsWith('%PDF-'))throw Error('PDF 파일 형식을 확인하세요.');
  if(full.length){
   const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer())),n=>n.toString(16).padStart(2,'0')).join('');
   if(full.some(p=>p.sourceFileSha256.toLowerCase()!==hash))throw Error('원본 PDF의 SHA-256이 일치하지 않습니다.');
  }
  for(const p of [...full,...excerpt]){
   const k=p.sourceFileSha256.toLowerCase()+(full.includes(p)?'':'/'+file.name);
   if(dest.has(k))URL.revokeObjectURL(dest.get(k));dest.set(k,URL.createObjectURL(file));
  }
 }
}
function modeTable(){
 const list=QUESTIONS.concat(EXCLUDED);
 return '<div class="mf-table"><table><thead><tr><th>단원</th><th>원본 대조</th><th>학습</th><th>승인</th><th>보류·대기</th></tr></thead><tbody>'+
 Object.keys(CH_MAP).map(ch=>{
  const c=modeBank.chapters.get(ch);
  return '<tr><th>'+esc(CH_MAP[ch])+'</th><td>'+(c?.valid?'완료':c?'확인 필요':'대조 전')+'</td><td>'+(c?.valid?c.total:list.filter(q=>q.chId===ch).length)+'</td><td>'+(c?.approved||0)+'</td><td>'+(c?.valid?c.held:'—')+'</td></tr>';
 }).join('')+'</tbody></table></div>';
}
function modeTools(){
 const admin=isAdmin();
 const content=(admin?'<section class="mf-import"><h3>단원별 JSON 검증</h3><p>한 단원당 JSON 한 개를 선택하세요. 원본 PDF나 발췌본은 함께 선택할 수 있습니다. 미리보기는 성적과 학습 기록에 남지 않습니다.</p>'+
 '<label class="mf-file">JSON · PDF 선택<input id="mfInput" type="file" multiple accept=".json,.pdf"></label>'+
 '<div role="status" id="mfResult">예시와 초안은 미리보기 전용입니다.</div><div class="row" id="mfActions"></div><div id="mfPreview"></div></section>'+
 '<section><h3>검수용 자료 받기</h3><p>다른 채팅에 작성 규칙, 대상 단원의 ID 대조표와 원본 PDF를 전달하세요. 대조표에는 현재 편집본의 지문과 답도 포함됩니다.</p>'+
 '<div class="row"><select aria-label="검수 자료 단원" class="sel-in" id="mfCh">'+Object.keys(CH_MAP).map(ch=>'<option value="'+esc(ch)+'">'+esc(CH_MAP[ch])+'</option>').join('')+'</select>'+
 '<button type="button" class="sbtn" id="mfIds">ID 대조표 저장</button><button type="button" class="sbtn" id="mfGuide">작성 규칙 저장</button></div></section>':'')+
 '<section><h3>단원별 검수 현황</h3><p>학습 수는 제목과 공통 지시문을 제외한 문항 수입니다. 승인 수는 필터·중복 제외 전 기준입니다.</p>'+
 (modeBank.errors.length?'<p class="mf-problem">'+esc(modeBank.errors.join('\n'))+'</p>':'')+
 (modeRelease.active.length?'<label class="mf-file">이 탭에 원본 PDF 연결<input id="mfPdf" type="file" multiple accept=".pdf"></label><span id="mfPdfMsg" role="status"></span>':'')+
 modeTable()+'</section>';
 xpModal(admin?'단원 검수 자료 관리':'단원별 검수 현황','<div id="mfTools">'+content+'</div>',true);
 const id=n=>document.getElementById('mf'+n),root=id('Tools'),who=state.user;
 const valid=()=>root.isConnected&&root.closest('#modalBg')?.classList.contains('show')&&state.user===who;
 if(id('Pdf'))id('Pdf').onchange=async e=>{
  try{await modeAttachPDF([...e.target.files],modeRelease.active,modeFiles);if(valid()){id('PdfMsg').textContent='원본 PDF를 연결했습니다.';renderMain()}}
  catch(ex){if(valid())id('PdfMsg').textContent=ex.message}
 };
 if(!admin)return;
 id('Guide').onclick=()=>modeSave(modeGuide,'text/markdown;charset=utf-8','CBT_Mode_Guide.md');
 id('Ids').onclick=()=>{
  if(!valid()||!isAdmin()||state.modeSheetIncomplete||state.dbStatus!=='ok')return showToast('두 시트의 로드 상태를 먼저 확인하세요.');
  const ch=id('Ch').value;
  modeSave(JSON.stringify(modeIDList(ch),null,2),'application/json','CBT_ID_'+ch+'.json');
 };
 let serial=0;
 id('Input').onchange=async ev=>{
  const files=[...ev.target.files];ev.target.value='';if(!files.length)return;
  const now=++serial,block=id('Result'),actions=id('Actions'),view=id('Preview');
  modeCandidate=null;actions.replaceChildren();view.replaceChildren();block.className='';block.textContent='자료 확인 중…';
  const pdf=new Map();
  try{
   const imports=await Promise.all(files.filter(f=>/\.json$/i.test(f.name)).map(async f=>JSON.parse((await f.text()).replace(/^\uFEFF/,''))));
   const packs=imports.map(x=>x.pack||x);
   if(!packs.length)throw Error('검수 JSON이 필요합니다. PDF를 연결할 때는 JSON과 함께 선택하세요.');
   const test=modeCompile(packs,QUESTIONS.concat(EXCLUDED),true);
   if(!test.study.size)throw Error(test.errors.join('\n')||'학습 문항을 찾지 못했습니다.');
   await modeAttachPDF(files.filter(f=>/\.pdf$/i.test(f.name)),packs,pdf);
   if(!valid()||!isAdmin()||now!==serial){for(const url of pdf.values())URL.revokeObjectURL(url);return}
   for(const url of modePreviewFiles.values())URL.revokeObjectURL(url);
   modePreviewFiles=pdf;modeCandidate={preview:test};
   const stats=packs.map(p=>modeCh(p)).join(', ')+' · 학습 '+test.study.size+'문항 · 출제본 미리보기 '+test.exam.size+'문항 · 제목 등 '+test.aliases.size+'건';
   block.textContent=stats;
   modePreview(view,test);
   if(packs.some(p=>p.productionEnabled!==true)){
    block.textContent+='\n미리보기 전용입니다. 실제 시험에는 반영되지 않습니다.'+(test.errors.length?'\n'+test.errors.join('\n'):'');return;
   }
   if(state.modeSheetIncomplete||state.dbStatus!=='ok')throw Error('Questions와 Excluded를 모두 불러온 후에 반영할 수 있습니다.');
   modePrepare(packs);
   const live=modeCompile(packs,QUESTIONS.concat(EXCLUDED));
   block.textContent+='\n배포 검증 통과 · 승인 '+live.exam.size+'문항 · 학습 전용 '+(live.study.size-live.exam.size)+'문항';
   actions.innerHTML='<button type="button" id="mfApply" class="sbtn on">이 탭에서 적용</button><button type="button" id="mfExport" class="sbtn">단원 JSON 저장</button><button type="button" id="mfCopyRow" class="sbtn">배포 행 복사</button><p>이 탭에서 적용한 자료는 새로고침하면 초기화됩니다. 배포하려면 단원 하나를 선택해 JSON을 저장하고, 복사한 행을 문제은행 DB의 CBT_Packs 탭에서 같은 단원 A열에 붙여 넣으세요. 새 단원은 빈 행을 사용하세요. 배포 자료에는 원문과 정답이 포함됩니다.</p>';
   id('CopyRow').onclick=async()=>{
    if(!valid()||!isAdmin()||now!==serial)return;
    try{
     if(packs.length!==1)throw Error('한 번에 한 단원만 복사할 수 있습니다.');
     const file=makeChapterFile(packs[0],modePrepare(packs),imports[0]);
     await copyChapterRow(file);
     if(valid())block.textContent=file.pack.chapter+' 배포 행을 복사했습니다. 기존 단원은 같은 행에 덮어쓰세요.';
    }catch(ex){block.textContent=ex.message||'복사할 수 없습니다.'}
   };
   id('Apply').onclick=()=>{
    if(!valid()||!isAdmin()||state.session||now!==serial)return;
    try{
     const prepared=modePrepare(packs);
     const notes=imports.map((x,i)=>makeChapterFile(packs[i],prepared,x));
     previewNotes(notes);
     modeRelease=prepared;modeLocalOwner=state.user;
     for(const [key,url] of pdf){if(modeFiles.has(key))URL.revokeObjectURL(modeFiles.get(key));modeFiles.set(key,url)}
     modePreviewFiles=new Map();modeCandidate=null;
     modeRebuild();closeModal();renderAll();showToast('이 탭의 검수 자료를 교체했습니다. 기존 학습 기록은 유지됩니다.');
    }catch(e){block.textContent=e.message}
   };
   id('Export').onclick=async()=>{
    if(!valid()||!isAdmin()||now!==serial)return;
    try{
     const release=modePrepare(packs);
     const chapter=modeCh(packs[0]);
     if(packs.length!==1)throw Error('내보낼 단원 하나만 선택하세요.');
     const file=makeChapterFile(packs[0],release,imports[0]);
     modeSave(JSON.stringify(file),'application/json',chapter+'.json');
    }catch(ex){block.textContent=ex.message||'단원 파일을 만들 수 없습니다.'}
   };
  }catch(err){
   if(valid()&&now===serial){block.className='mf-problem';block.textContent=(view.childNodes.length?block.textContent+'\n':'')+err.message}
  }
 };
};

const modeGuide="# 병리과 전문의시험 문제은행 · 챕터별 검수 JSON 작성 규칙\n\n다른 채팅에서 검수를 진행할 때 이 문서와 `CBT_Mode_Sample_Ch01.json`, 해당 챕터의 원본 PDF 및 기존 Questions·Excluded의 문항 ID 목록을 함께 사용한다. 기존 문항에 새 Q번호를 붙이거나 다른 문항으로 기록을 옮기지 않는다. 원본과 출제본은 한 파일에 나누어 담는다.\n\n## 1. 챕터 단위 구성\n\n| 필드 | 작성 방법 |\n|---|---|\n| `schemaVersion`, `pageIndexBase` | 각각 `\"proposal-1\"`, 숫자 `1`을 사용한다. |\n| `chapter` | 기존 코드 `ch01`–`ch29`, `prac`, `cy01`, `cy02`, `fo01` 중 하나를 쓴다. 예시처럼 모든 `records[].chapter`에 기재하면 최상위에서는 생략할 수 있다. |\n| `productionEnabled` | 검토 중이거나 예시일 때는 JSON의 불리언 `false`로 둔다. 한 챕터의 원본 대조와 ID 검사가 끝났을 때만 `true`로 바꾼다. 이 설정만으로 개별 문항이 승인되지는 않는다. |\n| `sourceFile`, `sourceFileSha256` | 원본 PDF 파일명과 해당 원본에서 계산한 SHA-256 64자리 16진수 문자열이다. 발췌본과 구분한다. |\n| `sourceUrl`, `slideExcerpt` | 원본 PDF를 여는 HTTPS 주소 또는 안전한 상대 경로와, 별도 발췌본이 있다면 그 파일명을 기재한다. 문항 단위 `study.sourceUrl`이 우선한다. 파일을 따로 연결할 때는 주소를 생략한다. |\n| `records` | 기존 정상 문항과 미복원·미확정 문항을 모두 포함한다. 각 원본 ID는 이 배열과 `nonQuestionAliases` 전체에서 한 번만 등장한다. |\n| `nonQuestionAliases` | 제목·공통 지시문·중복 추출은 여기에 `id`, `role`, `text`, `page`, `childIds`로 기록한다. 대상 ID의 과거 기록은 남고, 독립 출제 수에는 포함되지 않는다. |\n| `optionSets` | 공통보기형 세트 목록이다. 세트가 없으면 빈 배열을 사용한다. |\n\n미리보기에서는 챕터 일부만 대조할 수 있다. 배포 시 기존 두 목록에서 해당 챕터에 속한 ID 집합과 정확히 일치해야 한다. 예시의 `relatedOutsideSample`은 발췌 범위 밖의 유사 문항을 가리키는 메모다. 실제 배포에서는 각 문항의 `review.duplicateGroup`에 같은 값을 기재하고, 챕터 안의 해당 문항도 반드시 수록한다.\n\n## 2. 원본 한 문항\n\n- `sourceId`는 기존 `Q0001`과 같은 문자열이다. `study`는 원본 대조 내용, `review`는 검토자 의견, `exam`은 출제용 버전이다.\n- `study.page`는 원본의 쪽수이며 `study.excerptPage`는 발췌 PDF에서의 쪽수다. 둘 다 1부터 시작하는 정수로 작성한다. `location`에 원문 구역, `examLabel`에 연도·회차·번호를 넣는다. 원자료에서 확인할 수 없는 표기는 미상임을 명시한다.\n- `study.stem`에는 물음만 담고 지문 뒤에 쓰인 복원답은 `answerNotes`에 분리한다. 원보기 전체가 없으면 `options`를 `null`로 두고, 일부만 비면 그 자리만 `null` 또는 빈 문구로 둔다. 보기에는 `id`, `text`, `origin`을 넣고 원래 번호나 기호를 아는 경우 `label`에 보존한다.\n- `study.answerNotes`에는 `kind`, `text`, `location`을 각 표기별로 기록한다. 최초 표기는 `originalNote`, 복원답은 `key`, 지문에 붙은 답은 `inline`, 수정 답은 `explicitCorrection`, 공통 답란은 `sharedFooter`를 쓴다. 답이 없으면 빈 배열을 쓴다. 공식 정답은 출처가 있을 때만 `answerIsOfficial`을 `true`로 하고 `officialAnswerSource`를 채운다.\n- `study.answerConceptIds`는 검토자가 확인한 원래 정답의 개념 ID 목록이다. 정답이 미확정이면 빈 배열로 두고 출제를 보류한다. 동일 페이지의 여러 회차는 정답 문구를 각 회차의 보기에 다시 매칭한다. 답란에 나열된 정답은 요구 개수와 교재 근거를 확인한다. 원본 답란이 비어 있어도 지문, 공통 답과 교재로 답이 명확하면 원문을 유지하고 별도 review.verifiedKey에 채점 답과 교재 근거를 기록할 수 있다. label, ids, ref, location, form, version, originalNote는 각각 표시할 답, 정답 ID 목록, 교재 근거, 원문 위치, 출제본 ID, 버전, 판정 근거다. 선택지 오기의 표시 교정은 displayOptions에서 원보기 ID별로 구분한다. 번호만 남았는데 대응하는 원보기 문구가 없으면 복원한 것처럼 새 답을 붙이지 않는다.\n- `study.explanation`, `study.concepts`는 PPT 본문에 있던 해설과 관련 개념이다. 검토자 보충은 `review.note`, 정정은 `review.correction`, 출처는 `review.references` 문자열 배열에 기록한다. `review.holdReason`에 내용이 있으면 출제하지 않는다.\n- 같은 시험지에 함께 나오지 않아야 하는 별도 문항은 `review.duplicateGroup`에 공통 문자열을 쓴다. 2027 출제계획서의 영역을 따로 지정할 때 `review.planId` 또는 `exam.planId`에 사이트의 영역 ID를 넣는다.\n\n## 3. 출제본과 채점\n\n`exam`을 만들 수 없으면 `null`로 두고 보류 이유를 쓴다. 검토 중인 출제본은 `status`를 `\"draft\"`로 둔다. 실제 배포에 사용할 수 있는 문항은 개별 `status`가 `\"approved\"`인 경우뿐이다. 모든 ID는 문자열로 만들고 출제본·보기·공통보기 세트 식별자에는 영문자와 숫자, 하이픈, 밑줄, 점, 콜론을 사용한다. 영문자나 숫자로 시작하며 최대 64자다.\n\n| 항목 | 검증 규칙 |\n|---|---|\n| `formId`, `version` | 파일 전체에서 고유한 출제본 ID와 원본 내 양의 정수 버전이다. 예를 들어 Q0001의 첫 버전은 `Q0001-v1`과 `1`이다. 문구·보기·답·도판·근거를 바꾸면 버전과 ID를 함께 갱신한다. |\n| 활성 버전 | 한 개의 출제본 객체 또는 버전별 객체 배열을 쓸 수 있다. 이전 버전에 `active: false`를 명시한다. 생략하면 활성으로 본다. 한 원본에 활성 버전이 둘 이상이면 출제하지 않는다. 개정 전 챕터 파일도 보관한다. |\n| `format`, `pickCount` | `single`은 1개, `multiple`은 2개 이상, `extendedMatching`은 소문항별 지정 개수를 사용한다. 보기 수는 선택 수보다 많고 35개 이하여야 한다. |\n| `options` | 각 보기에 고유 `id`, 문구 `text`, 출처 `origin`을 기재한다. `slide`는 원보기, `slideAnswer`는 지문에서 옮긴 답, `slideCorrection`은 수정 답, `editor`는 검토자가 만든 보기이다. 단일정답형 보기를 새로 구성하면 5개를 작성한다. 오답 이유는 각 보기의 `rationale`에 기재한다. |\n| `correctOptionIds` | 보기 ID 중에서 선택한 배열이다. 개수는 `pickCount`와 일치해야 하고, 순서를 무시하면 `study.answerConceptIds`와 같아야 한다. 중복, 누락, 빈 키는 허용하지 않는다. |\n| `stem`, `editNote`, `explanation`, `robbinsRef` | 지문, 변경 내역, 해설, 검토한 Robbins 11판 장·절 등 근거를 각각 문자열로 기재한다. 바꾸지 않은 문항도 원문을 그대로 유지했다고 기록한다. 근거가 확인되지 않았다면 승인하지 않는다. |\n\n**공통보기형**에는 `exam.optionSetId`를 쓰고 개별 `exam.options`를 `null`로 둔다. `optionSets[]`에는 `id`, `theme`, `leadIn`, `origin`, `memberSourceIds`, `options`, `allowReuse`, `atomic`을 기재한다. `atomic`은 항상 `true`다. `allowReuse`가 `false`이면 같은 보기를 여러 소문항의 정답으로 지정할 수 없다. 세트 구성원은 최소 2개이며 두 세트에 동시에 배정할 수 없다. 한 문항이라도 보류되면 세트 전체를 출제하지 않는다. 별도로 출제된 문항을 묶었다면 `origin`을 `\"editor\"`로 두고 편집 내역에 적는다.\n\n## 4. 도판\n\n모든 이미지 배열 값은 Google Drive 파일 ID 문자열이다. 공유 링크 대신 파일 ID를 쓰고, 필요한 사진이 없는 경우 빈 배열로 채운 뒤 출제를 보류한다. 시험 중에는 정답·진단명·화살표나 해설을 포함하지 않는 문제용 이미지만 배정한다.\n\n- `study.visibleQuestionImageIds`는 원본 학습 중 문제에 보일 도판이다. `study.explanationImageIds`는 답을 펼친 뒤에 보여 준다.\n- `exam.questionImageIds`는 출제용 문제 도판의 필수 배열이다. 문제에 사진이 없으면 `[]`로 쓴다. `exam.explanationImageIds`는 채점 후 해설 도판이다. 문제와 해설의 이미지 ID를 중복 사용하지 않는다.\n- 핵심 사진이 필요한 문항은 `study.questionImageRequired` 또는 `exam.questionImageRequired`를 `true`로 지정한다. 필요한 도판 개수는 `exam.requiredImageCount`로, 특정 필수 이미지 목록은 `exam.requiredQuestionImageIds`로 제한할 수 있다. 핵심 도판이 없을 때는 `review.missingQuestionImage`를 `true`로 둔다.\n- 기존 시트의 문제 도판이 실제로는 해설 전용이고 원본 지문에 도판이 전혀 필요 없음을 확인했다면 `study.questionImageRequired`에 `false`를 명시한다.\n\n자동 검사는 구조·ID·선택 수·도판 목록의 일관성을 확인한다. 링크 권한, 실제 이미지의 내용, 답의 귀속, 의학적 타당성은 승인 전에 별도 검수한다. 챕터 파일에 정답·해설을 담으므로 공개 저장소에는 공개 가능한 자료만 올린다.\n\n## 5. 다음 검수 채팅에서 사용할 작업 순서\n\n1. CBT에서 관리자로 로그인해 **단원 검수 자료 관리**를 연다. 단원을 고르고 **ID 대조표 저장**을 누른다. 이 목록은 편집본을 포함하므로 배포용 파일로 쓰지 않는다.\n2. 새 채팅에 이 작성 규칙과 해당 단원의 ID 대조표, 원본 PPT 또는 PDF, 인계 명세와 예시를 함께 전달한다. 표기와 답의 귀속은 실제 원본을 보고 판단한다. 시험에 사용할 수 없는 항목도 기존 ID로 남긴다.\n3. 한 단원당 JSON 하나를 만든다. 여러 채팅에서 나누어 검토했다면 같은 단원의 records, nonQuestionAliases, optionSets를 먼저 합치고 전체 ID를 대조한다. 단원 일부와 예시는 productionEnabled를 false로 둔다.\n4. **JSON · PDF 선택**에서 검수 JSON과 필요 시 원본 또는 발췌 PDF를 함께 고른다. 미리보기에서 학습 원본, 출제본, 보기 섞기, 채점 및 출처를 확인한다. 파일을 열기만 해서는 시험에 반영되지 않는다.\n5. 실제 반영 대상만 productionEnabled를 true로 바꾼다. 개별 승인에는 status가 approved여야 한다. 단원 전체 ID 대조를 통과하면 **이 탭에서 적용**으로 확인한다. 적용 후 본 사이트에서 진행하는 풀이는 실제 기록이므로, 기록을 남기지 않는 테스트는 미리보기에서 끝낸다.\n6. **단원 JSON 저장**으로 원본과 출제본을 한꺼번에 갱신한다. 파일에는 이전 단원 버전도 포함한다. JSON의 원문과 답은 HTML 소스에서 보일 수 있다. 공개 가능한 자료인지 먼저 확인한다. PDF 파일과 로그인·개인 기록은 포함하지 않는다. 사이트 전체에 반영하려면 이 HTML로 CBT 저장소의 index.html을 교체한다. 원본 PDF로 바로 연결하려면 자료를 열 수 있는 독자에게만 권한을 부여한 뒤 sourceUrl을 지정한다. 별도 PDF 연결은 그 탭에서만 유지된다.\n\n### 2027 모의고사 분야 배정\n\n일반 분류만으로 출제 분야를 확정하기 어려운 Ch01과 Ch29는 `exam.planId` 또는 `review.planId`에 출제계획표의 정확한 분야명을 지정한다. 공통보기 세트 전체를 같은 분야에 배정해야 한다. 분야가 확실하지 않으면 빈칸으로 남긴다. 이 경우 단원별 실전에서는 승인본을 사용할 수 있고, 2027 출제계획에서는 제외한다. 기존 Robbins 예상문제는 별도 문제은행에서 가져온다.\n\n### 다른 채팅에 붙여 넣을 요청\n\n\u003e 첨부한 명세와 작성 규칙에 맞춰 해당 단원의 원본 PDF와 ID 대조표를 확인해 주세요. 기존 Questions와 Excluded의 ID를 모두 유지하고, 제목과 공통 지시문은 nonQuestionAliases에 연결해 주세요. 기존 편집본의 지문과 답은 비교에만 쓰고 원본에 없는 보기를 학습용에 채우지 마세요. 원본을 확인할 수 없는 항목은 이유와 함께 보류하세요. 승인 근거가 없는 항목은 자동 채점 대상으로 만들지 마세요. 중복·누락 ID와 R형 세트의 완결성을 검사하고, 단원별 proposal-1 JSON과 검토 결과를 주세요. 검수 중인 파일은 productionEnabled=false로 유지하세요.\n\n";

export {
  installRelease, modeArchive, modeBank, modeDropLocal, modeIdentity, modeLocalOwner, modePast,
  modeRebuild, modeSourceURL, modeStatus, modeStrip, modeTools, modeVersion, prepareRelease,
  sourceGuide, sourcePages
};
