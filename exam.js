import {
  CH_MAP, esc, examDay, showToast, sortById, startExamTimer, state, stopExamTimer
} from './app.js';
import {
  modeArchive, modeBank, modePast, modeStrip, modeVersion
} from './review.js';
import {
  EXCLUDED, QUESTIONS, resumeBegin, resumeKeep, resumePanel, resumeSame, scheduleSync
} from './sync.js';
import {
  StudyBank, renderAll, renderBookmarkBtn, renderMain, renderWrongReleaseBar
} from './study.js';
import {
  srQKey, srQNotifyMiss
} from './recall.js';

/* ===== QUIZ / STUDY SESSION ENGINE ===== */
  function getChapterCounts(){return modeCount();}
  function filterPool(){return modeFilter();}

  function startSession(overrideList, forcedMode) {
    var useMode = forcedMode || state.mode;
    if (!['study','instant','exam'].includes(useMode)) {
      showToast('풀이 모드를 선택해 주세요.');
      return;
    }
    if (!overrideList && !Object.values(state.selChs).some(Boolean)) {
      showToast('출제 단원을 선택해 주세요.');
      return;
    }
    var rawList = modeBuildList(overrideList || filterPool(),useMode);
    if(rawList.length && !state.session && state.uData.cbtResume && !state.uData.cbtResume.deleted &&
       !window.confirm('새 풀이를 시작하면 저장해 둔 이전 풀이는 사라집니다. 새로 시작할까요?'))return;
    if (!rawList.length) {
      showToast('선택한 조건에 해당하는 문항이 없습니다.');
      return;
    }
    state.studyRevealed = {};
    const orders=new Map();
    const items=rawList.map(it=>{
      const shared=it.modeForm?.optionSetId;
      const order=(it.options||[]).map((_,i)=>i+1);
      if(shared&&orders.has(shared))order.splice(0,order.length,...orders.get(shared));
      else if(state.shuffleOpt&&useMode!=='study'&&!it.lockChoiceOrder)modeShuffle(order);
      if(shared)orders.set(shared,order);
      return modeAttach({refId:it.id,kind:it.kind,optOrder:order,picked:[],graded:false,isOk:false,flagged:false},it,modeBank.study.get(it.id));
    });
    if(useMode!=='study'&&!modeGuard(items)){showToast('출제본의 보기와 정답 구성을 확인해 주세요.');return}
    state.session = {
      mode: useMode,
      idx: 0,
      submitted: false,
      elapsedSec: 0,
      reviewFilter: 'all',
      items: items
    };
    resumeBegin(rawList);
    if (useMode === 'exam') startExamTimer(); else stopExamTimer();
    window.scrollTo(0, 0);
    renderMain();
  }

  function findItemById(id, preferredKind) {
    if(px(id))return StudyBank.find(id);
    if (preferredKind !== 'E') {
      for (var i = 0; i < QUESTIONS.length; i++) if (QUESTIONS[i].id === id) return QUESTIONS[i];
    }
    for (var j = 0; j < EXCLUDED.length; j++) if (EXCLUDED[j].id === id) return EXCLUDED[j];
    for (var k = 0; k < QUESTIONS.length; k++) if (QUESTIONS[k].id === id) return QUESTIONS[k];
    return null;
  }

  function isSelectionComplete(sItem, qObj) {
    if (!qObj || qObj.kind !== 'Q') return true;
    var req = qObj.modeForm?.pickCount || (qObj.isRType ? qObj.requiredCount : 1);
    return sItem.picked.length === req;
  }

  function checkAnswerCorrect(picked, answers) {
    if(!Array.isArray(answers)||!answers.length||picked.length!==answers.length||new Set(picked).size!==picked.length)return false;
    var a = picked.slice().sort(function(x, y) { return x - y; });
    var b = answers.slice().sort(function(x, y) { return x - y; });
    for (var i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
  }

  function recordGrading(qObj, picked, isOk) {
    const it=state.session.items.find(it=>it.picked===picked);
    const old=state.uData.solved[qObj.id];
    if(old&&it&&(old.formId!==it.formId||old.version!==it.version)&&!!(old.formId||it.formId)){
      const history=state.uData.modeHistory||(state.uData.modeHistory={});
      history[qObj.id+'@'+(old.version||'legacy')]=old;
    }
    state.uData.solved[qObj.id] = { ok: isOk, picked: picked.slice(), ts: Date.now(), ...(it?modeResult(it,qObj):{}) };
    if (!isOk) {
      srQNotifyMiss(srQKey(qObj.id));
      var prev = state.uData.wrongNotes[qObj.id];
      state.uData.wrongNotes[qObj.id] = {
        wrongCount: (prev ? (prev.wrongCount || 1) + 1 : 1),
        lastPicked: picked.slice(),
        ...(it?modeResult(it,qObj):{}),
        addedAt: prev ? prev.addedAt : Date.now()
      };
    }
  }


/* 2027 제70차 병리과 전문의시험 출제계획 • 사용자 제공 표.
   표의 세 숫자는 암기·판단·해결의 목표 수이다. 수준 태그가 없는 문항은 추정하지 않는다.
   4문항으로 표기된 부인신경계과세포는 사용자가 확인한 대로 신경계로 정정했다. */
const BoardPlan = (function () {
  'use strict';
  const rows = [
    ['injury',         '세포손상, 순환장애',3,2,0, 'ch02 ch04'],
    ['inflammation',   '염증',             2,4,0, 'ch03'],
    ['genetics',       '유전',             3,0,0, 'ch05'],
    ['immunity',       '면역',             2,3,0, 'ch06'],
    ['neoplasia',      '종양',             3,6,0, 'ch07'],
    ['infection',      '감염',             1,4,0, 'ch08'],
    ['environment',    '영양, 환경',       2,0,0, 'ch09'],
    ['ages',           '소아, 노인',       3,0,0, 'ch10'],
    ['forensic',       '법의학',           2,6,0, 'fo01'],
    ['technique',      '술기 및 최신',     2,0,0, 'prac ch27 ch28'],
    ['education',      '교육 및 행정',     1,0,0, 'prac'],
    ['cardiovascular', '심혈관계',         0,5,2, 'ch11 ch12'],
    ['respiratory',    '호흡계',           0,8,2, 'ch15'],
    ['blood',          '혈액',             0,4,2, 'ch13 ch14'],
    ['headneck',       '두경부',           0,3,1, 'ch16'],
    ['digestive',      '소화기',           0,6,3, 'ch17 ch18 ch19'],
    ['urinary',        '신요로계',         0,5,2, 'ch20 ch21'],
    ['female',         '여성생식계',       0,6,2, 'ch22'],
    ['male',           '남성생식계',       0,4,1, 'ch21'],
    ['breast',         '유방',             0,4,1, 'ch23'],
    ['endocrine',      '내분비계',         0,5,2, 'ch24'],
    ['skinmsk',        '피부 및 근골격계', 0,5,2, 'ch25 ch26 ch27'],
    ['nervous',        '신경계',           0,3,1, 'ch27 ch28'],
    ['gynCyto',        '부인과세포',       0,4,0, 'cy01'],
    ['nonGynCyto',     '비부인과세포',     0,8,0, 'cy02']
  ].map(([id,label,a,j,s,ch])=>Object.freeze({
    id,label,levels:Object.freeze([a,j,s]),count:a+j+s,chapters:Object.freeze(ch.split(' '))
  }));
  Object.freeze(rows);
  const sum=(xs,key)=>xs.reduce((n,x)=>n+x[key],0);
  const total=sum(rows,'count');
  const levels=Object.freeze([0,1,2].map(i=>rows.reduce((n,r)=>n+r.levels[i],0)));
  const byChapter=new Map(), byId=new Map();
  const key=t=>String(t==null?'':t).normalize('NFKC').replace(/[\s,·]/g,'').toLowerCase();
  for(const row of rows){
    byId.set(key(row.id),row.id); byId.set(key(row.label),row.id);
    for(const ch of row.chapters)byChapter.set(ch,row.id);
  }
  // The exam plan groups several chapters. Split mixed ones by metadata, then stem.
  // Unmapped Ch 01 and Ch 29 are available in ordinary sessions, not borrowed here.
  const technique=/^(?:muscle-biopsy-stains|muscle-biopsy-handling|cns-frozen-pitfalls)$/i;
  const administration=/qa[-_ ]?committee|quality[-_ ]?(?:assurance|control|management)|proficiency[-_ ]?testing|accreditation|billing|administration|질\s*관리|정도\s*관리|교육|행정|의료법|수가|보험|수련|전공의|위원회|의무기록|개인정보|인증|보관\s*(?:기한|기간)/i;
  const uro=/bladder|urothel|urinary|ureter|urethr|urach|cystitis|schistosom|신요로|방광|하부\s*요로|요관|요막관|요로상피|요도/i;
  const male=/prostat|testis|testic|testes|penis|penile|scrot|epididym|seminal|spermatic|seminoma|orchit|orchid|hypospad|cryptorch|balanitis|남성\s*생식|전립선|전립샘|고환|음경|음낭|정삭|정낭|정관|잠복고환|정상피종|정세관/i;
  const muscle=/muscle|myopath|myosit|dystrophin|dystrophy|rhabdomyo|myoton|myasthen|근골격|골격근|근육|근병|근염|근이영양|중증근무력/i;
  function fieldOf(q){
    if(!q)return '';
    const forced=byId.get(key(q.planId));
    if(forced)return forced;
    const ch=String(q.chId||'').trim().toLowerCase();
    const rel=String(q.relGroup||'').trim();
    if(technique.test(rel))return 'technique';
    if(/^qa-committee$/i.test(rel))return 'education';
    if(ch==='prac')return administration.test(rel+' '+(q.stem||''))?'education':'technique';
    if(ch==='ch21'){
      for(const topic of [rel,q.stem,q.section]){
        if(!topic)continue;
        const u=uro.test(topic),m=male.test(topic);
        if(u!==m)return u?'urinary':'male';
      }
      const opts=Array.isArray(q.options)?q.options.map(optionText).join(' '):'';
      if(uro.test(opts)!==male.test(opts))return uro.test(opts)?'urinary':'male';
      return '';
    }
    if(ch==='ch27'){
      if(/^(?:sma|gbs|schwannoma|neurofibromatosis)\b|neuropathy|demyelination/i.test(rel))return 'nervous';
      if(/^lgmd\b/i.test(rel)||muscle.test(rel))return 'skinmsk';
      return muscle.test(q.stem||'')?'skinmsk':'nervous';
    }
    return byChapter.get(ch)||'';
  }
  function optionText(o){return typeof o==='string'?o:String(o && o.t || '');}
  function clean(t){
    return String(t||'').normalize('NFKC').replace(/\s+/g,' ').trim().toLowerCase();
  }
  function signature(q){
    const stem=clean(q.stem);
    if(!stem||!Array.isArray(q.options)||!q.options.length)return '';
    return JSON.stringify([stem,q.options.map(o=>clean(optionText(o))).sort()]);
  }
  function levelIndex(q){
    return ['recall','judgement','solution','암기','판단','해결'].indexOf(q.level)%3;
  }
  function shuffle(a,random){
    for(let i=a.length-1;i>0;i--){
      const j=Math.floor(random()*(i+1));
      const tmp=a[i]; a[i]=a[j]; a[j]=tmp;
    }
    return a;
  }

  // Candidates are deduplicated once across the two sources. A seat has a
  // capacity of one even if both a single question and an R member can use it.
  function pool(past,pred,options){
    const slots=new Map(rows.map(row=>[row.id,[]]));
    const indices=new Map(),refs=[],groups=new Map(),sets=new Map(),ids=new Map();
    let unmatched=0,excluded=0;
    for(const q of past)if(q)ids.set(q.id,(ids.get(q.id)||0)+1);
    function root(r){
      while(r.parent!==r){r.parent=r.parent.parent; r=r.parent;}
      return r;
    }
    function add(q,source){
      if(!q||!q.id||q.kind!=='Q'||q.invalidKey||q.isOutOfDate||!clean(q.stem)||
          !Array.isArray(q.options)||q.options.length<2||q.options.some(o=>!clean(optionText(o)))||
          !Array.isArray(q.answers)||!q.answers.length||q.answers.length!==q.requiredCount||
          new Set(q.answers).size!==q.answers.length||q.answers.some(n=>!Number.isInteger(n)||n<1||n>q.options.length)){
        excluded++;return;
      }
      const f=q.modeForm;
      if(source==='past' ? !f||f.status!=='approved'||f.sourceId!==q.id||ids.get(q.id)!==1||
          (f.format==='extendedMatching')!==!!f.optionSetId :
          f||q.source!=='pred'||q.sourceType!=='expected'||!String(q.id).startsWith('PX:')){
        excluded++;return;
      }
      const field=fieldOf(q);
      if(!field){unmatched++;return;}
      const r={q,source,field,priority:(byId.has(key(q.planId))?2:0)+(source==='past'?1:0)};
      r.parent=r;refs.push(r);
      if(f?.optionSetId){
        const name=JSON.stringify([q.chId,f.optionSetId]);
        if(!sets.has(name))sets.set(name,[]);
        sets.get(name).push(r);
      }
      const keys=['i'+String(q.id).trim(),'q'+signature(q)];
      const tag=clean(modeGroup(q));
      if(tag)keys.push('d'+tag);
      for(const tag of keys){
        if(indices.has(tag))root(indices.get(tag)).parent=root(r);
        else indices.set(tag,r);
      }
    }
    past.forEach(q=>add(q,'past'));pred.forEach(q=>add(q,'pred'));
    for(const r of refs){
      const k=root(r);
      if(!groups.has(k))groups.set(k,{best:r,past:[],pred:[],sets:[]});
      r.group=groups.get(k);
      if(r.priority>r.group.best.priority)r.group.best=r;
    }
    for(const r of refs){
      if(r.field===r.group.best.field&&!r.q.modeForm?.optionSetId)r.group[r.source].push(r.q);
    }
    const bundles=new Map(rows.map(row=>[row.id,[]]));
    for(const members of sets.values()){
      const field=members[0].field,ids=members[0].q.modeForm.memberSourceIds;
      const bySource=new Map(members.map(r=>[r.q.id,r]));
      if(!Array.isArray(ids)||ids.length<2||ids.length!==members.length||
          new Set(ids).size!==ids.length||ids.some(id=>!bySource.has(id))||
          ids.length>rows.find(r=>r.id===field).count||
          new Set(members.map(r=>r.group)).size!==ids.length||
          members.some(r=>r.field!==field||r.group.best.field!==field||
            JSON.stringify(r.q.modeForm.memberSourceIds)!==JSON.stringify(ids))){
        excluded+=members.length;continue;
      }
      const bundle=ids.map(id=>bySource.get(id));
      bundles.get(field).push(bundle);
      for(const r of bundle)r.group.sets.push(bundle);
    }
    let distinct=0;
    for(const g of groups.values()){
      if(g.past.length||g.pred.length||g.sets.length){slots.get(g.best.field).push(g);distinct++;}
    }
    return {slots,bundles,unmatched,excluded,distinct,duplicateCount:refs.length-groups.size};
  }

  // Enumerate valid source counts within one field (at most 10 questions).
  // Keep one randomized witness per interchangeable configuration. A seat
  // needs its identity tracked only while a later set might consume it.
  function fieldPlans(r,bank,random){
    const seats=bank.slots.get(r.id),bundles=bank.bundles.get(r.id);
    const singles=seats.filter(g=>g.past.length||g.pred.length);
    const baseP=singles.filter(g=>g.past.length).length;
    const baseD=singles.filter(g=>g.pred.length).length;
    const index=new Map(seats.map((g,i)=>[g,i])),last=new Map();
    bundles.forEach((b,i)=>b.forEach(m=>last.set(m.group,i)));
    let states=[{fixed:[],n:singles.length,p:baseP,d:baseD}];
    bundles.forEach((b,i)=>{
      const next=new Map();
      function keep(x){
        const conflict=x.fixed.filter(m=>last.get(m.group)>i).map(m=>index.get(m.group)).sort((a,b)=>a-b);
        const k=[x.fixed.length,x.n,x.p,x.d,...conflict].join(',');
        if(!next.has(k)||random()<0.5)next.set(k,x);
      }
      for(const x of states){
        keep(x);
        if(x.fixed.length+b.length>r.count||b.some(m=>x.fixed.some(t=>t.group===m.group)))continue;
        const y={...x,fixed:x.fixed.concat(b)};
        for(const {group:g} of b){
          if(g.past.length||g.pred.length)y.n--;
          if(g.past.length)y.p--;
          if(g.pred.length)y.d--;
        }
        keep(y);
      }
      states=[...next.values()];
    });
    const pairs=new Map();
    for(const x of shuffle(states,random)){
      const n=x.fixed.length;
      for(let p=0;p<=Math.min(x.p,r.count-n);p++){
        for(let d=0;d<=Math.min(x.d,x.n-p,r.count-n-p);d++){
          const code=(p+n)*11+d;
          if(!pairs.has(code))pairs.set(code,{past:p+n,pred:d,fixed:x.fixed});
        }
      }
    }
    return pairs;
  }
  // R sets introduce gaps in the old per-field [min,max] intervals. If the
  // proportional allocation falls in a gap, search reachable totals exactly.
  function reconcile(parts,plans,requestedPast,strict,fraction){
    if(parts.every((r,i)=>plans[i].has(11*r.past+r.pred)))return;
    const radix=total+1;
    let layer=new Map([[0,{p:0,d:0,cost:0}]]);
    for(const [i,r] of parts.entries()){
      const next=new Map();
      for(const v of plans[i].values()){
        const cost=((v.past-r.past)**2+(v.pred-r.pred)**2)/r.count;
        for(const a of layer.values()){
          const p=a.p+v.past,d=a.d+v.pred;
          if(strict&&(p>requestedPast||d>total-requestedPast))continue;
          const code=p*radix+d,c=a.cost+cost;
          if(!next.has(code)||next.get(code).cost>c)next.set(code,{p,d,cost:c,prev:a,v});
        }
      }
      layer=next;
    }
    let best=null,used=-1,error=Infinity;
    for(const x of layer.values()){
      const size=x.p+x.d,delta=Math.abs(x.p-Math.round(size*fraction));
      if(size>used||(size===used&&(delta<error||(delta===error&&x.cost<best.cost)))){
        best=x;used=size;error=delta;
      }
    }
    for(let i=parts.length-1;i>=0;i--){
      const r=parts[i];
      r.past=best.v.past;r.pred=best.v.pred;r.slots=r.past+r.pred;r.missing=r.count-r.slots;
      best=best.prev;
    }
  }
  function choosePlan(part,seats,plan,random,options){
    const fixed=plan.fixed,blocked=new Set(fixed.map(m=>m.group));
    const free=seats.filter(g=>!blocked.has(g)&&(g.past.length||g.pred.length));
    const remaining={...part,levels:part.levels.slice(),past:part.past-fixed.length,slots:part.slots-fixed.length};
    for(const m of fixed){
      const i=levelIndex(m.q);
      if(remaining.levels[i]>0)remaining.levels[i]--;
    }
    return fixed.map(m=>({q:m.q,source:'past',field:part.id})).concat(choose(remaining,free,random,options));
  }

  /* Each field has a hard upper bound. The possible number of past questions
     is the integer interval [lo,hi]. Distribute units by largest remaining
     proportional deficit. Equal deficits follow the table order. */
  function allocate(parts,fraction,requestedPast,strict) {
    const requestedPred=total-requestedPast;
    let size=sum(parts,'slots'),lo=sum(parts,'lo'),hi=sum(parts,'hi');
    if(strict && (lo>requestedPast || size-hi>requestedPred)){
      const reducePast=lo>requestedPast;
      let remove=reducePast?lo-requestedPast:size-hi-requestedPred;
      while(remove-->0){
        let best=null;
        for(const r of parts){
          if((reducePast?r.lo:r.slots-r.hi)<=0)continue;
          if(!best || r.slots*best.count>best.slots*r.count ||
             (r.slots*best.count===best.slots*r.count && r.slots>best.slots))best=r;
        }
        if(!best)break;
        best.slots--;
        if(reducePast){best.lo--;best.hi--;}
      }
      size=sum(parts,'slots');lo=sum(parts,'lo');hi=sum(parts,'hi');
    }
    if(strict){lo=Math.max(lo,size-requestedPred);hi=Math.min(hi,requestedPast);}
    const goal=Math.max(lo,Math.min(hi,Math.round(size*fraction)));
    for(const r of parts)r.past=r.lo;
    for(let extra=goal-sum(parts,'past');extra>0;extra--){
      let best=null,largest=-Infinity;
      for(const r of parts){
        if(r.past>=r.hi)continue;
        const deficit=r.slots*fraction-r.past;
        if(deficit>largest+1e-10){best=r;largest=deficit;}
      }
      if(!best)break;
      best.past++;
    }
    for(const r of parts){
      r.pred=r.slots-r.past;r.missing=r.count-r.slots;
    }
  }

  /* Unit-capacity flow through unique items. If level labels are provided,
     first match explicit tags to the reference levels. Unlabelled items can
     fill remaining places, but are never reported as matching a level. */
  function choose(part,groups,random,options){
    if(!part.slots)return [];
    const graph=[];
    function node(){graph.push([]);return graph.length-1;}
    function edge(from,to,cap){
      const a={to,cap},b={to:from,cap:0};
      a.rev=b;b.rev=a;graph[from].push(a);graph[to].push(b);
      return a;
    }
    const src=node(),inlet={past:node(),pred:node()},out=node();
    edge(src,inlet.past,part.past);edge(src,inlet.pred,part.pred);
    const bins=[node(),node(),node(),node()];
    const limits=bins.map((b,i)=>edge(b,out,part.levels[i]||0));
    const choices=[];
    const used=new Set(),reserve=[],ordered=[];
    for(const g of shuffle(groups.slice(),random)){
      const first=g.past[0]||g.pred[0],tag=clean(first.dupGroup);
      if(options.preventDup!==false && tag && used.has(tag)){reserve.push(g);continue;}
      if(tag)used.add(tag);
      ordered.push(g);
    }
    for(const g of ordered.concat(reserve)){
      const slot=node(), tagged=new Set();
      for(const source of ['past','pred']){
        if(!g[source].length)continue;
        const qs=g[source],q=qs.length===1?qs[0]:qs[Math.floor(random()*qs.length)];
        choices.push({q,source,arc:edge(inlet[source],slot,1)});
        tagged.add(levelIndex(q));
      }
      const level=tagged.size===1?Array.from(tagged)[0]:-1;
      edge(slot,bins[level>=0?level:3],1);
    }
    let filled=0;
    function fill(){
      while(filled<part.slots){
        const queue=[src],prev=new Map([[src,null]]);
        for(let i=0;i<queue.length && !prev.has(out);i++){
          const v=queue[i];
          for(const arc of graph[v]){
            if(arc.cap<=0 || prev.has(arc.to))continue;
            prev.set(arc.to,arc);queue.push(arc.to);
          }
        }
        if(!prev.has(out))break;
        for(let v=out;v!==src;){
          const arc=prev.get(v);arc.cap--;arc.rev.cap++;v=arc.rev.to;
        }
        filled++;
      }
    }
    if(limits.some(x=>x.cap) && choices.some(x=>levelIndex(x.q)>=0))fill();
    if(filled<part.slots){
      for(const edge of limits)edge.cap+=part.slots;
      fill();
    }
    if(filled!==part.slots)throw Error('출제 가능 수와 선택된 문항 수가 다릅니다.');
    return choices.filter(c=>!c.arc.cap).map(c=>({q:c.q,field:part.id,source:c.source}));
  }
  function make(past,pred,percentPast,options={}){
    const random=typeof options.random==='function'?options.random:Math.random;
    const pc=Number(percentPast);
    const fraction=Number.isFinite(pc)?Math.min(100,Math.max(0,pc))/100:0.9;
    const requestedPast=Math.round(total*fraction),requestedPred=total-requestedPast;
    const bank=options.inventory||pool(past||[],pred||[],options);
    const breakdown=rows.map(r=>{
      const groups=bank.slots.get(r.id);
      const availablePast=groups.filter(g=>g.past.length||g.sets.length).length;
      const availablePred=groups.filter(g=>g.pred.length).length;
      const slots=Math.min(r.count,groups.length);
      return {id:r.id,label:r.label,count:r.count,levels:r.levels,
        availablePast,availablePred,distinct:groups.length,slots,
        lo:Math.max(0,slots-availablePred),hi:Math.min(slots,availablePast),
        actualLevels:[0,0,0],unknownLevel:0};
    });
    allocate(breakdown,fraction,requestedPast,!!options.strictSources);
    const plans=breakdown.map(r=>fieldPlans(r,bank,random));
    reconcile(breakdown,plans,requestedPast,!!options.strictSources,fraction);
    const items=[];
    for(const [index,r] of breakdown.entries()){
      const chosen=choosePlan(r,bank.slots.get(r.id),plans[index].get(r.past*11+r.pred),random,options);
      for(const item of chosen){
        const i=levelIndex(item.q);
        if(i>=0)r.actualLevels[i]++;else r.unknownLevel++;
      }
      items.push(...(options.shuffle===false?chosen:shuffle(chosen,random)));
    }
    if(options.shuffle!==false)shuffle(items,random);
    if(options.preventDup!==false){
      for(let i=1;i<items.length;i++){
        const tag=clean(items[i-1].q.dupGroup);
        if(!tag||clean(items[i].q.dupGroup)!==tag)continue;
        for(let j=i+1;j<items.length;j++){
          if(clean(items[j].q.dupGroup)!==tag && (options.shuffle!==false || items[i].field===items[j].field)){
            const swap=items[i];items[i]=items[j];items[j]=swap;break;
          }
        }
      }
    }
    const p=sum(breakdown,'past'),d=sum(breakdown,'pred'),missing=total-p-d;
    return {items,breakdown,requestedPast,requestedPred,past:p,pred:d,missing,total,
      exact:missing===0 && p===requestedPast && d===requestedPred,
      unmatched:bank.unmatched,excluded:bank.excluded,duplicateCount:bank.duplicateCount,distinct:bank.distinct,
      actualLevels:[0,1,2].map(i=>breakdown.reduce((s,r)=>s+r.actualLevels[i],0)),
      unknownLevel:sum(breakdown,'unknownLevel')};
  }
  return Object.freeze({rows,fieldOf,make,total,levels,prepare:(past,pred)=>pool(past,pred,{})});
})();


/* CBT · 출제 설정, 보관함, 출제계획 */
const xpOrigins={expected:'직접 만든 예상문제',review:'Robbins Review',ksp:'학회 자가평가'};
const XP={route:'free',pct:90,include:{expected:true,review:true,ksp:true},adjust:false,shuffle:false,year:0,old:false,plan:null,busy:null,msg:'',synced:false,weakN:20};
const px=id=>String(id).startsWith('PX:');
const byId=id=>document.getElementById(id);
function xpValid(q){
  return q && q.kind==='Q' && !q.invalidKey && q.stem && q.options.length>1 &&
    q.answers.length && q.answers.every(n=>Number.isInteger(n)&&n>=1&&n<=q.options.length);
}
function xpStored(){
  const u=state.uData;
  return [...new Set([...Object.keys(u.solved||{}),...u.bookmarks,...Object.keys(u.wrongNotes||{})])]
    .filter(id=>px(id)&&!StudyBank.find(id));
}
function xpRefresh(){
  if(state.tab==='quiz'&&!state.session&&XP.route==='plan')xpUpdatePlan();
  else if((state.tab==='quiz'&&!state.session&&XP.route==='weak')||state.tab==='notes')renderMain();
}
function xpInit(){
  StudyBank.hydrate().then(()=>{
    if(xpStored().length&&!XP.synced&&!state.session)xpLoad();
    else if(!XP.busy)xpRefresh();
  }).catch(()=>{});
}
const xpPastOnly=()=>!Object.values(XP.include).some(Boolean);
const xpEffectivePct=()=>xpPastOnly()?100:XP.pct;
function xpSource(key,enabled){
  if(!Object.prototype.hasOwnProperty.call(xpOrigins,key))return;
  XP.include[key]=!!enabled;
  xpRatio(XP.pct);
}
function xpSourceControls(){
  const {sources}=StudyBank.status();
  return '<fieldset class="xp-hr" style="min-width:0;border:0;padding:0;margin:16px 0">'+
    '<legend style="font-size:14px;font-weight:800;padding:0">예상문제 출처</legend>'+
    Object.entries(xpOrigins).map(([key,label])=>'<label class="xp-check"><input type="checkbox" data-source="'+key+'" '+
      (XP.include[key]?'checked ':'')+'onchange="app.plusSource(this.dataset.source,this.checked)">'+label+
      ' <small id="xpCount-'+key+'">'+sources[key].toLocaleString()+'문항</small></label>').join('')+
    '<div class="xp-tip">선택한 출처에서 분야별로 섞어 뽑습니다. 모두 해제하면 기출만 출제합니다.</div></fieldset>';
}
function xpStatus(){
  const s=StudyBank.status();
  return '<strong>전체 예상문제 '+s.count.toLocaleString()+'개</strong>'+
    (s.total?' · '+s.loaded+'/'+s.total+'단원':'')+
    (s.missing.length?' · 미수신 '+s.missing.length+'단원':'')+(s.stale.length?' · 이전 자료 '+s.stale.length+'단원':'')+
    (s.offline||s.error?' · 서버 연결 불가':'')+
    '<div class="xp-tip">'+esc(XP.msg||'출처별 문항 수는 동기화 후 갱신됩니다.')+'</div>';
}
function xpSyncUI(){
  const {sources}=StudyBank.status();
  for(const k of Object.keys(xpOrigins)){
    const count=byId('xpCount-'+k);if(count)count.textContent=sources[k].toLocaleString()+'문항';
  }
  const el=byId('xpBank');if(el)el.innerHTML=xpStatus();
  const input=byId('xpFile');if(input)input.disabled=!!XP.busy;
  const fileBtn=byId('xpFileBtn');if(fileBtn)fileBtn.disabled=!!XP.busy;
  const b=byId('xpRefresh');if(b)b.disabled=!!XP.busy;
  const l=byId('xpStudyCount');if(l)l.textContent=XP.msg||('연결 가능한 기출 '+StudyBank.status().linkedCount+'개');
}
async function xpLoad(force=false){
  if(XP.busy)return XP.busy;
  XP.msg='예상문제를 확인하고 있습니다.';
  XP.busy=(async()=>{
    try{
      const s=await StudyBank.load({refresh:force,onProgress:(d,n)=>{
        XP.msg='단원 불러오는 중 '+d+' / '+n;xpSyncUI();
      }});
      XP.synced=!s.error&&!s.offline&&!s.missing.length;
      XP.msg=s.error||s.offline?'불러온 자료만 사용합니다. 다시 동기화하거나 강의 JSON을 열어 주세요.':
        '동기화 완료'+(s.skipped?' · 학습 전용 등 '+s.skipped+'개 제외':'')+(s.cached?' · 이 기기에 보관':' · 현재 화면에서 사용');
    }catch(e){XP.msg='서버에 연결할 수 없습니다. 저장된 자료로 진행하거나 JSON을 열어 주세요.';}
    finally{XP.busy=null;xpSyncUI();xpRefresh();}
  })();
  xpSyncUI();
  if(byId('xpReady')&&XP.plan)byId('xpReady').innerHTML=xpReady(XP.plan);
  return XP.busy;
}
async function xpFiles(inp){
  const files=Array.from(inp.files||[]);if(!files.length)return;
  let n=0,failed=0;
  for(const file of files){
    try{const result=await StudyBank.importData(JSON.parse((await file.text()).replace(/^\uFEFF/,'')));
      n+=result.imported||0;failed+=result.rejected||0;
    }catch(e){failed++;}
  }
  XP.msg='강의 자료 '+n+'개 반영'+(failed?' · 형식 불일치 '+failed+'개':'');
  inp.value='';xpRefresh();xpSyncUI();showToast(XP.msg);
}
async function prepareResumeBank(ids){
  await StudyBank.hydrate();
  if(ids.some(id=>px(id)&&!StudyBank.find(id)))await xpLoad();
  const end=Date.now()+18000;
  while(state.dbStatus==='loading'&&Date.now()<end)await new Promise(resolve=>setTimeout(resolve,160));
}
function xpTop(){
  const actions=[['free','단원별 출제'],['plan','2027 실전 모의고사'],['year','연도별 기출'],['weak','취약 단원']];
  return '<div class="dd-actions">'+examDay.control()+'<button type="button" class="sr-open" aria-haspopup="dialog" title="문제 · 가림막 간격 복습"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 8a8.5 8.5 0 0 0-15-2L3 9m0-5v5h5m-4 7a8.5 8.5 0 0 0 15 2l2-3m0 5v-5h-5M12 8v4l2 1"/></svg>간격 복습</button></div><div class="xp-head"><nav class="xp-nav" aria-label="출제 방식">'+
    actions.map(([k,label])=>'<button type="button" aria-pressed="'+(XP.route===k)+'" onclick="app.plusRoute(\''+k+'\')">'+label+(k==='plan'?' <small>140</small>':'')+'</button>').join('')+
    '<button type="button" class="xp-to-study" onclick="app.plusStudy()">강의 연결 설정</button></nav>'+modeStrip()+resumePanel()+'</div>';
}
function xpRoute(r){
  if(!['free','plan','year','weak'].includes(r))return;
  if(state.session){resumeKeep();stopExamTimer();state.session=null;}
  XP.route=r;state.tab='quiz';renderAll();window.scrollTo(0,0);
  if((r==='plan'||r==='weak'&&xpStored().length)&&!XP.synced&&!XP.busy)xpLoad();
}
function xpModes(){
  return '<div class="grid-setup">'+xpTop()+'<div class="xp-full">'+
    (state.dbStatus==='ok'?'':'<div class="card pad xp-gap">'+(state.dbStatus==='loading'?'기출문제를 불러오는 중입니다.':'기출문제를 불러올 수 없습니다. <button class="sbtn" onclick="app.reloadDb()">다시 불러오기</button>')+'</div>')+
    (XP.route==='plan'?xpPlanScreen():XP.route==='year'?xpYearScreen():xpWeakScreen())+'</div></div>';
}
function xpMakePlan(){
  // Keep candidate groups stable while the ratio slider moves. Sampling stays random.
  const past=modeExamPool(),pred=StudyBank.questions().filter(q=>XP.include[q.sourceOrigin]===true);
  const changed=(a,b)=>!b||a.length!==b.length||a.some((q,i)=>q!==b[i]);
  if(!XP.inventory||changed(past,XP.past)||changed(pred,XP.pred)){
    XP.past=past.slice();XP.pred=pred.slice();
    XP.inventory=BoardPlan.prepare(past,pred);
  }
  XP.plan=BoardPlan.make(null,null,xpEffectivePct(),
    {inventory:XP.inventory,strictSources:!XP.adjust,preventDup:true,shuffle:true});
  return XP.plan;
}
function xpPlanScreen(){
  const p=xpMakePlan();
  return '<div class="xp-columns"><section class="card pad xp-control">'+
    '<div class="xp-lead">2027 · 제70차 출제계획</div><h2>실전 모의고사</h2>'+
    '<p class="xp-tip">기출과 선택한 예상문제로 25개 분야의 정원을 채우면 총 140문항을 출제합니다. 출처와 해설은 제출 후 공개합니다.</p>'+
    xpSourceControls()+
    '<div class="xp-hr"><div id="xpRatio">'+xpRatioLabels()+'</div>'+
    '<input aria-label="기출 비율" type="range" min="0" max="100" step="1" value="'+xpEffectivePct()+'" '+(xpPastOnly()?'disabled ':'')+'id="xpRange" oninput="app.plusRatio(this.value)">'+
    '<div class="xp-presets">'+[100,90,80,70,50].map(v=>'<button class="sbtn" id="xpP'+v+'" aria-pressed="'+(v===xpEffectivePct())+'" '+(xpPastOnly()?'disabled ':'')+'onclick="app.plusRatio('+v+')">'+v+' / '+(100-v)+'</button>').join('')+'</div></div>'+
    '<div id="xpReady" aria-live="polite">'+xpReady(p)+'</div>'+
    '<label class="xp-check"><input type="checkbox" '+(XP.adjust?'checked':'')+' onchange="app.plusAdjust(this.checked)"> 부족한 경우에만 출처 비율 조정 허용</label>'+
    '<label class="xp-check"><input type="checkbox" '+(XP.shuffle?'checked':'')+' onchange="app.plusShuffle(this.checked)"> 선지 순서 섞기 <small>리뷰북·학회는 원문 순서 유지</small></label>'+
    '<div class="xp-hr"><div id="xpBank" role="status">'+xpStatus()+'</div>'+
    '<div class="row"><button class="sbtn" id="xpRefresh" '+(XP.busy?'disabled':'')+' onclick="app.plusLoad()">다시 동기화</button>'+
    '<button class="sbtn" id="xpFileBtn" '+(XP.busy?'disabled':'')+' onclick="document.getElementById(\'xpFile\').click()">강의 JSON 열기</button><input id="xpFile" type="file" hidden multiple accept=".json,application/json" onchange="app.plusFiles(this)"></div></div>'+
    '<details class="xp-info"><summary>문항 선정 기준</summary>구판 기출은 제외합니다. 공통보기형은 한 분야 안에서 세트 전체를 배정하고, 중복 문항은 한 번만 출제합니다. Ch 01과 Ch 29는 분야가 지정된 문항만 포함합니다. 문항 수는 선택 비율에 가장 가까운 정수로 계산하고, 한 문항을 두 분야에 중복 배정하지 않습니다. 단원과 주제 태그, 지문의 단서를 바탕으로 분야를 분류하므로 실제 시험 분류와 차이가 날 수 있습니다. 비율 조정을 허용해도 각 분야 정원은 유지합니다.</details>'+
    '</section><section class="card xp-sheet"><div class="pad"><h2>분야별 출제표</h2><p class="xp-tip">배정은 이번 모의고사에 들어갈 문항 수입니다. 보유는 해당 분야에서 선택할 수 있는 문항 수입니다.</p>'+
    '<details class="xp-info"><summary>수준별 목표　암기 24 · 판단 95 · 해결 21</summary><p>문항별 수준 태그가 없어 아래 수치는 출제계획의 목표로만 표시합니다.</p>'+
    '<table class="xp-table"><thead><tr><th>분야</th><th>암기</th><th>판단</th><th>해결</th></tr></thead><tbody>'+
    BoardPlan.rows.map(r=>'<tr><th>'+esc(r.label)+'</th><td>'+r.levels.join('</td><td>')+'</td></tr>').join('')+'</tbody></table></details></div>'+
    '<div id="xpTable">'+xpTable(p)+'</div></section></div>';
}
function xpRatioLabels(){
  return '<div class="xp-ratio"><b>기출 '+xpEffectivePct()+'%</b><b>예상 '+(100-xpEffectivePct())+'%</b></div>';
}
function xpReady(p){
  const ok=!(XP.busy&&p.pred>0)&&!p.missing&&(p.exact||XP.adjust)&&state.dbStatus==='ok'&&p.items.length===140;
  const waiting=XP.busy&&!p.exact&&!XP.adjust;
  const info=p.exact?'분야별 정원과 선택한 비율을 충족합니다.':
    p.missing?(waiting?'예상문제를 불러오는 중입니다. 완료 후 분야별 부족분을 확인하세요.':'목표 기출 '+p.requestedPast+' · 예상 '+p.requestedPred+' 중 '+p.missing+'문항 부족. 비율이나 자료를 확인해 주세요.'):
    '희망 수량은 기출 '+p.requestedPast+' · 예상 '+p.requestedPred+'입니다. 분야 정원을 유지해 가능한 비율로 조정했습니다.';
  return '<div class="xp-count"><div><b>기출 '+p.past+'</b>　<b>예상 '+p.pred+'</b></div><strong>'+p.items.length+' / 140</strong></div>'+
    '<p class="xp-tip '+(p.exact?'':'xp-warn')+'">'+info+'</p><button class="cta-btn" '+(!ok?'disabled':'')+' onclick="app.plusStartPlan()">'+(!ok?(XP.busy||state.dbStatus==='loading'?'자료 확인 중':'출제 조건 확인 필요'):p.exact?'140문항 시작하기':'조정된 비율로 시작하기')+'</button>';
}
function xpTable(p){
  return '<table class="xp-table xp-alloc"><thead><tr><th>분야</th><th>정원</th><th>기출</th><th>예상</th><th>보유 <small>기출 / 예상</small></th></tr></thead><tbody>'+
    p.breakdown.map(r=>'<tr><th>'+esc(r.label)+(r.missing?'<small class="xp-warn"> '+r.missing+' 부족</small>':'')+'</th><td>'+r.count+'</td><td>'+r.past+'</td><td>'+r.pred+'</td><td>'+r.availablePast+' / '+r.availablePred+'</td></tr>').join('')+
    '</tbody><tfoot><tr><th>합계</th><td>140</td><td>'+p.past+'</td><td>'+p.pred+'</td><td>'+p.items.length+' 배정</td></tr></tfoot></table>';
}
function xpUpdatePlan(){
  if(!byId('xpReady'))return;
  const p=xpMakePlan();byId('xpReady').innerHTML=xpReady(p);byId('xpTable').innerHTML=xpTable(p);xpSyncUI();
}
function xpRatio(v){
  XP.pct=Math.min(100,Math.max(0,Math.round(Number(v)||0)));
  if(byId('xpRange')){
    byId('xpRange').disabled=xpPastOnly();byId('xpRange').value=xpEffectivePct();byId('xpRatio').innerHTML=xpRatioLabels();
    [100,90,80,70,50].forEach(n=>{
      const button=byId('xpP'+n);button.disabled=xpPastOnly();button.setAttribute('aria-pressed',String(n===xpEffectivePct()));
    });
  }
  xpUpdatePlan();
}
function xpRun(list,extra,mode,shuffle,info){
  if(!list.length||state.dbStatus!=='ok'||state.session)return;
  if(extra?.type==='plan'&&modeBuildList(list,'exam').length!==140){showToast('출제 가능한 문항 수가 바뀌었습니다. 다시 확인해 주세요.');return}
  const old=state.shuffleOpt;state.shuffleOpt=!!shuffle;
  try{startSession(list,mode);}finally{state.shuffleOpt=old;}
  if(!state.session)return;
  state.session.extra=extra;
  if(info){
    const bySource=new Map(info.map(row=>[row.q.id,row]));
    state.session.items.forEach(it=>{const row=bySource.get(it.refId);it.field=row.field;it.source=row.source});
  }
  resumeKeep();renderAll();
}
function xpStartPlan(){
  if(state.session||XP.route!=='plan')return;
  if(!XP.plan){xpUpdatePlan();showToast('자료가 갱신되었습니다. 배정 내역을 확인해 주세요.');return}
  const shown=XP.plan,p=xpMakePlan();
  if(shown.breakdown.some((v,i)=>v.past!==p.breakdown[i].past||v.pred!==p.breakdown[i].pred)){
    xpUpdatePlan();showToast('문항 자료가 변경됐습니다. 배정 내역을 다시 확인해 주세요.');return;
  }
  if(!p||p.missing||!p.exact&&!XP.adjust||p.items.length!==140||XP.route!=='plan'||(XP.busy&&p.pred>0))return;
  xpRun(p.items.map(it=>it.q),{type:'plan',pct:xpEffectivePct(),past:p.past,pred:p.pred,include:{...XP.include}},'exam',XP.shuffle,p.items);
}


/* 연도별 복원과 최근 성적 */
function xpYears(q){
  const a=new Map(),y=String(q.years||'');
  for(const m of y.matchAll(/(?:19|20)\d{2}(?!\d)/g)){
    const suffix=y.slice(m.index+4).split(/[,·;/\n]|(?:19|20)\d{2}/)[0].trim();
    const pair=suffix.match(/^[\s.(-]*(\d{1,2})\s*(?:교시|부|차|[-.](?=(?:R-?)?\d))/);
    const rest=pair?suffix.slice(pair[0].length):suffix;
    const n=rest.match(/^[\s.()#-]*((?:R|M|주|U\d+-)\s*[-.]?\s*)?(\d{1,3})(?:번|\s|$|[).])/i);
    const info={year:+m[0],round:pair?+pair[1]:1,r:!!(n&&n[1]),no:n?+n[2]:null};
    if(!a.has(info.year)||!a.get(info.year).no)a.set(info.year,info);
  }
  const latest=+q.latestYear;
  if(!a.size&&latest>=1900&&latest<=2100)a.set(latest,{year:latest,round:1,no:null,r:false});
  return [...a.values()];
}
function xpByYear(){
  const map=new Map();
  modeExamPool().filter(q=>xpValid(q)&&(XP.old||!q.isOutOfDate)).forEach(q=>{
    xpYears(q).forEach(v=>{
      if(!map.has(v.year))map.set(v.year,[]);
      map.get(v.year).push({...v,q});
    });
  });
  for(const [year,items] of map){
    const byId=new Map(items.map(i=>[i.q.id,i]));
    const accepted=modeSelect(xpYearList(items).map(i=>i.q)).map(q=>byId.get(q.id));
    if(accepted.length)map.set(year,accepted);else map.delete(year);
  }
  return map;
}
function xpYearList(list){
  return (list||[]).slice().sort((a,b)=>(!a.no)-(!b.no)||a.round-b.round||a.r-b.r||a.no-b.no||a.q.id.localeCompare(b.q.id));
}
function xpYearScreen(){
  const map=xpByYear(),years=[...map.keys()].sort((a,b)=>b-a);
  if(!map.has(XP.year))XP.year=years[0]||0;
  const items=xpYearList(map.get(XP.year));
  return '<div class="xp-columns"><section class="card pad xp-control"><div class="xp-lead">기출 복원</div><h2>연도별 모의고사</h2>'+
    '<p class="xp-tip">교시와 원문 번호 순으로 풉니다. 연도 표기가 없으면 마지막 기출 연도를 사용합니다. 번호 미상은 끝에 배치합니다. 선지는 저장된 순서로 표시합니다.</p>'+
    '<div class="xp-years">'+years.map(y=>'<button class="sbtn" aria-pressed="'+(y===XP.year)+'" onclick="app.plusYear('+y+')"><b>'+y+'년</b><small>'+map.get(y).length+'문항</small></button>').join('')+'</div>'+
    '<label class="xp-check"><input type="checkbox" onchange="app.plusOld(this.checked)" '+(XP.old?'checked':'')+'> 구판 기준 문항 포함</label>'+
    '<button class="cta-btn" onclick="app.plusStartYear()" '+(items.length?'':'disabled')+'>'+(items.length?XP.year+'년 '+items.length+'문항 시작하기':'출제할 문항 없음')+'</button></section>'+
    '<section class="card xp-sheet"><div class="pad"><h2>'+(XP.year?XP.year+'년 ':'')+'복원 현황</h2><p class="xp-tip">원문 번호 확인 '+items.filter(it=>it.no).length+'개 · 번호 미상 '+items.filter(it=>!it.no).length+'개</p></div>'+
    '<table class="xp-table"><thead><tr><th>단원</th><th>문항 수</th><th>R형</th></tr></thead><tbody>'+
    Object.keys(CH_MAP).map(ch=>{const rows=items.filter(i=>i.q.chId===ch);return !rows.length?'':'<tr><th>'+esc(CH_MAP[ch])+'</th><td>'+rows.length+'</td><td>'+rows.filter(it=>it.q.modeForm?.optionSetId).length+'</td></tr>';}).join('')+
    '</tbody></table></section></div>';
}
function xpStartYear(){
  if(XP.route==='year')xpRun(xpYearList(xpByYear().get(XP.year)).map(it=>it.q),{type:'year',year:XP.year},'exam',false);
}
function xpHistory(){
  const u=state.uData,groups=new Map();
  for(const q of modeRows('instant').concat(StudyBank.questions())){
    if(!xpValid(q))continue;
    const v=u.solved[q.id],n=u.wrongNotes[q.id];
    if(!v&&!n)continue;
    const errors=n?Math.max(1,Number(n.wrongCount)||1):0;
    const ch=q.chId;
    if(!groups.has(ch))groups.set(ch,{ch,attempts:0,right:0,repeat:0,todo:[]});
    const g=groups.get(ch);
    if(v){g.attempts++;if(v.ok)g.right++;}
    if(errors>=2)g.repeat++;
    if((v&&!v.ok)||n)g.todo.push({q,errors,lastWrong:!!v&&!v.ok});
  }
  return [...groups.values()].map(g=>{
    g.rate=g.attempts?Math.round(100*g.right/g.attempts):null;
    g.priority=(g.attempts-g.right)+g.repeat;
    return g;
  }).sort((a,b)=>b.priority-a.priority||a.rate-b.rate||b.attempts-a.attempts||a.ch.localeCompare(b.ch));
}
function xpMissing(){
  const n=xpStored().length;
  return !n?'':'<div class="card pad xp-gap">예상문제 '+n+'개를 아직 불러오지 못했습니다. <button class="sbtn" '+(XP.busy?'disabled':'')+' onclick="app.plusLoad()">'+(XP.busy?'불러오는 중':'다시 불러오기')+'</button></div>';
}
function xpWeakScreen(){
  const groups=xpHistory(),take=groups.filter(g=>g.todo.length).slice(0,3);
  return xpMissing()+'<section class="card xp-sheet"><div class="pad"><div class="xp-lead">학습 기록</div><h2>취약 단원</h2>'+
    '<p class="xp-tip">문항별 마지막 채점 결과로 정답률을 계산합니다. 최근 오답 수에 오답노트에서 두 번 이상 틀린 문항 수를 더해 정렬합니다. 풀어 본 문항이 적은 단원은 정답률을 참고만 해 주세요.</p>'+
    (take.length?'<div class="row"><select class="sel-in" aria-label="복습 문항 수" onchange="app.plusWeakN(this.value)">'+[10,20,50,0].map(n=>'<option value="'+n+'" '+(n===XP.weakN?'selected':'')+'>'+(n?'최대 '+n+'문항':'전체 문항')+'</option>').join('')+
    '</select><button class="sbtn on" onclick="app.plusWeak(\'all\')">우선순위 '+take.length+'개 단원 복습</button></div><p class="xp-tip">최근 오답부터 출제하고 오답노트에 남아 있는 문항을 이어서 풉니다. 각 문항은 바로 채점할 수 있습니다.</p>':
    '<div class="xp-count">'+(groups.length?'복습할 오답이 없습니다.':'첫 채점을 마치면 여기에 단원별 성적이 표시됩니다.')+'<button class="sbtn" onclick="app.plusRoute(\'free\')">단원 선택</button></div>')+'</div>'+
    (groups.length?'<table class="xp-table xp-history"><thead><tr><th>단원</th><th>정답 / 풀이</th><th>정답률</th><th>반복 오답</th><th>복습</th></tr></thead><tbody>'+
      groups.map(g=>'<tr><th>'+esc(CH_MAP[g.ch]||g.ch)+'</th><td>'+g.right+' / '+g.attempts+'</td><td>'+(g.rate==null?'–':g.rate+'%')+'</td><td>'+g.repeat+'</td><td>'+(g.todo.length?'<button class="sbtn" onclick="app.plusWeak('+esc(JSON.stringify(g.ch))+')">'+g.todo.length+'문항</button>':'–')+'</td></tr>').join('')+'</tbody></table>':'')+'</section>';
}
function xpWeak(ch){
  const groups=xpHistory().filter(g=>g.todo.length&&(ch==='all'||ch===g.ch)).slice(0,3);
  const items=groups.flatMap(g=>g.todo).sort((a,b)=>b.lastWrong-a.lastWrong||b.errors-a.errors).map(x=>x.q);
  xpRun(items.slice(0,XP.weakN||items.length),{type:'weak'},'instant',false);
}
function xpReport(s){
  const x=s.extra||{},items=s.items;
  const title=x.type==='plan'?'2027 실전 · 기출 '+x.past+' / 예상 '+x.pred:x.type==='year'?x.year+'년 기출':x.type==='weak'?'취약 단원 복습':'';
  if(!title)return '';
  let report='<div class="xp-context"><strong>'+esc(title)+'</strong><span>'+items.filter(it=>{const q=modeItem(it);return q&&isSelectionComplete(it,q);}).length+' / '+items.length+' 응답 완료</span></div>';
  if(s.submitted&&x.type==='plan'){
    function stat(list){return list.filter(it=>it.isOk).length+' / '+list.length;}
    const rows=BoardPlan.rows.map(r=>{const a=items.filter(it=>it.field===r.id);
      return '<tr><th>'+esc(r.label)+'</th><td>'+stat(a)+'</td><td>'+stat(a.filter(it=>it.source==='past'))+'</td><td>'+stat(a.filter(it=>it.source==='pred'))+'</td></tr>';});
    report+='<details class="card pad xp-gap xp-info"><summary>분야별 성적　기출 '+stat(items.filter(it=>it.source==='past'))+'　예상 '+stat(items.filter(it=>it.source==='pred'))+'</summary>'+
      '<table class="xp-table"><thead><tr><th>분야</th><th>정답 / 전체</th><th>기출</th><th>예상</th></tr></thead><tbody>'+rows.join('')+'</tbody></table></details>';
  }
  return report;
}



function modeExamPool(){return state.modeSheetIncomplete?[]:modePast}
function modeHasRead(id){return !!state.uData.studyRead?.[id]}
function modeMarkRead(id){
 const reads=state.uData.studyRead||(state.uData.studyRead={});
 if(reads[id])delete reads[id];else reads[id]=Date.now();
 scheduleSync();
}
function modeValid(q){
 if(!q||q.kind!=='Q'||q.invalidKey||!String(q.stem||'').trim()||!Array.isArray(q.options)||
    q.options.length<2||q.options.length>35||q.options.some(o=>!String(o?.t||'').trim())||
    !Array.isArray(q.answers)||!q.answers.length||new Set(q.answers).size!==q.answers.length||
    !q.answers.every(n=>Number.isInteger(n)&&n>=1&&n<=q.options.length))return false;
 if(q.requiredCount!=null&&Number(q.requiredCount)!==q.answers.length)return false;
 if(!q.isRType&&q.answers.length!==1)return false;
 const f=q.modeForm;
 if(!f)return true;
 const ids=q.answers.map(n=>q.options[n-1].id);
 return f.sourceId===q.id&&f.status==='approved'&&f.pickCount===ids.length&&f.correctOptionIds.length===ids.length&&
   ids.every(id=>f.correctOptionIds.includes(id))&&new Set(q.options.map(o=>o.id)).size===q.options.length;
}
function modeGrade(q,picked){
 if(!modeValid(q)||!Array.isArray(picked)||new Set(picked).size!==picked.length)return false;
 if(!q.modeForm)return checkAnswerCorrect(picked,q.answers);
 const keys=q.modeForm.correctOptionIds;
 return picked.length===keys.length&&picked.every(n=>keys.includes(q.options[n-1]?.id));
}
function modeRows(type){
 if(type==='exam')return modeExamPool();
 const rows=new Map();
 for(const q of QUESTIONS.concat(EXCLUDED)){
  if(modeBank.aliases.has(q.id)||rows.has(q.id))continue;
  if(type==='study')rows.set(q.id,q);
  else if(!modeBank.chapters.has(q.chId)&&modeValid(q))rows.set(q.id,q);
 }
 if(type!=='study')for(const q of modeExamPool())rows.set(q.id,q);
 return [...rows.values()].sort(sortById);
}
function modePractice(q){
 if(!q||modeBank.aliases.has(q.id))return null;
 if(!px(q.id)&&modeBank.chapters.has(q.chId))return modeBank.exam.get(q.id)||null;
 return modeValid(q)?q:null;
}
function modeGroup(q){
 const family=({Q0069:'Aspirin-COX',Q0070:'Aspirin-COX',Q0350:'XP-NER',Q0351:'XP-NER',Q0488:'D485-486-487',Q0467:'Retinol-deficiency',Q0468:'Retinol-deficiency'})[q.id];
 const k=String(family||q.modeForm?.duplicateGroup||q.dupGroup||'').trim();return /^(0|-|none|null|undefined)$/i.test(k)?'':k}
function modeSelect(list,limit=Infinity,practice=false){
 // Treat each set as one indivisible unit. A filtered-out member disqualifies its set.
 const ids=new Map(list.map(q=>[q.id,q])),seen=new Set(),used=new Set(),groups=[];
 for(const q of list){
  if(seen.has(q.id))continue;
  const f=q.modeForm,part=f?.optionSetId?f.memberSourceIds.map(id=>ids.get(id)):[q];
  if(part.some(m=>!m||seen.has(m.id)||(f?.optionSetId&&m.modeForm?.optionSetId!==f.optionSetId)))continue;
  const keys=part.filter(m=>!practice||m.modeForm).map(modeGroup).filter(Boolean);
  if(new Set(keys).size!==keys.length)continue;
  part.forEach(x=>seen.add(x.id));groups.push({part,keys});
 }
 // Preserve the order of whole sets. Skip sets that do not fit.
 let remaining=Number.isFinite(+limit)?Math.max(0,Math.floor(+limit)):Infinity;
 const out=[];
 for(const {part,keys} of groups){
  if(remaining<part.length||keys.some(k=>used.has(k)))continue;
  keys.forEach(k=>used.add(k));out.push(...part);remaining-=part.length;
 }
 return out;
}
function modeBuildList(list,type){
 if(type==='study')return list.filter(q=>!modeBank.aliases.has(q.id));
 const approved=[];
 for(const q of list){
  if(!q)continue;
  if(type==='exam'){
   const a=px(q.id)?StudyBank.find(q.id):state.modeSheetIncomplete?null:modeBank.exam.get(q.id);
   if(!a||!modeValid(a)||(!a.modeForm&&(!px(a.id)||a.sourceType!=='expected'||a.source!=='pred')))continue;
   approved.push(a);
  }else{
   const v=modePractice(q);if(!v)continue;
   if(v.modeForm?.optionSetId){
    for(const id of v.modeForm.memberSourceIds){
     const m=modeBank.exam.get(id);if(m)approved.push(m);
    }
   }else approved.push(v);
  }
 }
 return modeSelect(approved,Infinity,type==='instant');
}
function modeCount(){
 const q={},e={};
 for(const row of modeRows(state.mode || 'study')){
  const map=row.kind==='E'?e:q;
  map[row.chId]=(map[row.chId]||0)+1;
 }
 return {q,e};
}
function modeFilter(){
 if(!state.mode || !Object.values(state.selChs).some(Boolean))return [];
 const study=state.mode==='study',list=modeRows(state.mode).filter(q=>{
  if(!state.selChs[q.chId]||(!study&&state.hideOutdated&&q.isOutOfDate))return false;
  const s=modeBank.study.get(q.id);
  if(state.srcFilter==='unsolved'&&(state.uData.solved[q.id]||study&&modeHasRead(q.id)))return false;
  if(state.srcFilter==='wrong'&&!state.uData.wrongNotes[q.id])return false;
  if(state.srcFilter==='bm'&&!state.uData.bookmarks.includes(q.id))return false;
  if(state.srcFilter==='recent5'&&(study&&s?!xpYears({years:s.study.examLabel}).some(y=>y.year>=2021):!(q.latestYear>=2021)))return false;
  if(state.srcFilter==='photo'&&!(study&&s?s.qImgs.length:q.qImgs?.length||study&&q.kind==='E'&&q.expImgs?.length))return false;
  return true;
 });
 if(study)return list;
 if(state.shuffleQ)modeShuffle(list);
 const practice=state.mode==='instant';
 if(practice&&state.preventDup){
  for(let i=1;i<list.length-1;i++){
   const prev=modeGroup(list[i-1]);
   if(!prev||list[i].modeForm||modeGroup(list[i])!==prev)continue;
   for(let j=i+1;j<list.length;j++)if(!list[j].modeForm&&modeGroup(list[j])!==prev){
    [list[i],list[j]]=[list[j],list[i]];break;
   }
  }
 }
 return modeSelect(list,state.qCount==='all'?Infinity:parseInt(state.qCount,10)||Infinity,practice);
}
function modeShuffle(arr){
 for(let i=arr.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[arr[i],arr[j]]=[arr[j],arr[i]]}
 return arr;
}
function modeAttach(item,q,entry){
 Object.defineProperty(item,'_view',{value:q,enumerable:false});
 if(q.modeForm){
  item.sourceId=q.id;item.formId=q.modeForm.formId;item.version=q.modeForm.version;
  Object.defineProperty(item,'_original',{value:entry,enumerable:false});
 }
 return item;
}
function modeItem(it){return it?it._view||findItemById(it.refId,it.kind):null}
function modeFromRow(row){
 if(!row[6])return {q:findItemById(row[0],row[1]&1?'E':'Q')};
 const [fid,ver]=row[6],id=row[0],v=JSON.stringify([id,fid,ver]);
 const q=modeBank.exam.get(id);
 if(q&&modeVersion(q)===v)return {q,entry:modeBank.study.get(id)};
 return modeArchive.get(v)||{};
}
function modeGuard(items){
 const sets=new Map();
 for(const it of items){
  const q=modeItem(it),f=q?.modeForm;
  if(!modeValid(q))return false;
  if(!f?.optionSetId)continue;
  const set=sets.get(f.optionSetId)||{seen:[],order:it.optOrder,members:f.memberSourceIds};
  if(!resumeSame(set.order,it.optOrder)||!resumeSame(set.members,f.memberSourceIds))return false;
  set.seen.push(q.id);sets.set(f.optionSetId,set);
 }
 return [...sets.values()].every(s=>resumeSame(s.members,s.seen));
}
function modeRequired(s){
 return s.items.findIndex(it=>{const q=modeItem(it);return q?.modeForm?.pickCount>1&&!isSelectionComplete(it,q)});
}
function modeReuse(s,it,q,choice){
 const f=q.modeForm;
 if(!f?.optionSetId||f.allowReuse)return false;
 return s.items.some(x=>x!==it&&modeItem(x)?.modeForm?.optionSetId===f.optionSetId&&x.picked.includes(choice));
}
function modeSetHeader(q,it){
 const f=q.modeForm;
 if(!f?.optionSetId)return '';
 const s=state.session,idx=f.memberSourceIds.indexOf(q.id);
 return '<section class="mf-set"><div class="row"><b>공통보기형 · '+(idx+1)+' / '+f.memberSourceIds.length+'</b>'+
  f.memberSourceIds.map((id,i)=>{
   const at=s.items.findIndex(x=>x.refId===id);
   return at<0?'':'<button type="button" class="sbtn '+(i===idx?'on':'')+'" onclick="app.moveIdx('+at+')">'+(at+1)+'번</button>';
  }).join('')+'</div><div>'+esc(f.leadIn)+'</div><small>보기 '+it.optOrder.length+'개 · '+(f.allowReuse?'중복 선택 가능':'같은 보기 재사용 불가')+'</small></section>';
}
function modeFallbackBadge(q){
 if(px(q.id))return '';
 return '<span class="bdg b-mut mode-unverified">'+(modeBank.chapters.has(q.chId)?'검수 자료 확인 필요':'원본 대조 전')+'</span>';
}
function modeReadControl(q){
 if(px(q.id))return '';
 const read=modeHasRead(q.id);
 return '<button type="button" class="sbtn" data-ms-read="'+esc(q.id)+'" aria-pressed="'+read+'">'+(read?'✓ 학습 완료':'학습 완료 표시')+'</button>';
}
function modeLegacyBanner(q){
 return modeReadControl(q);
}
function modeStudyPick(id,n){
 if(!/^Q\d+$/.test(id))return;
 document.querySelector('[data-ms-source="'+id+'"] [data-ms-opt="'+Number(n)+'"]')?.click();
}
function modeResult(it,q){
 return {sourceId:q.id,formId:it.formId||null,version:it.version||null,optionOrder:it.optOrder.slice(),
  ...(q.modeForm?{pickedOptionIds:it.picked.map(n=>q.options[n-1].id)}:{})};
}
function modeAliasLabel(a){
 return '<div class="card pad mf-alias"><b>'+esc(a.id)+' · '+esc(a.text)+'</b> 원본 제목으로 분류했습니다. 기존 기록은 유지됩니다.<br>연결 문항 '+a.childIds.map(esc).join(' · ')+renderBookmarkBtn(a.id)+renderWrongReleaseBar(a.id)+'</div>';
}
function modeNav(i,n,center=''){
 const cls=center?'study-controls':'row mf-nav';
 return '<div class="'+cls+'">'+
   '<button class="sbtn" type="button" '+(!i?'disabled':'')+' onclick="app.moveIdx('+(i-1)+')">이전 문항</button>'+
   center+
   '<button type="button" class="sbtn on" '+(i>=n-1?'disabled':'')+' onclick="app.moveIdx('+(i+1)+')">다음 문항</button></div>';
}

export {
  XP, byId, filterPool, findItemById, getChapterCounts, isSelectionComplete, modeAliasLabel,
  modeAttach, modeFallbackBadge, modeFromRow, modeGrade, modeGuard, modeHasRead, modeItem,
  modeLegacyBanner, modeMarkRead, modeNav, modePractice, modeRequired, modeReuse, modeRows,
  modeSetHeader, modeStudyPick, modeValid, prepareResumeBank, px, recordGrading, startSession,
  xpFiles, xpInit, xpLoad, xpMissing, xpModes, xpRatio, xpReport, xpRoute, xpSource, xpStartPlan,
  xpStartYear, xpTop, xpUpdatePlan, xpValid, xpWeak
};
