import {
  CH_MAP, CH_VOL, DEFAULT_ADMIN_QB_API_URL, SHEET_ID, SYNC_URL, esc, formatSec, normalizeImgs,
  parseJsonSafe, renderHeader, safeGet, safeSet, sha256, showToast, sortById, splitExcludedImgsPayload,
  startExamTimer, state, stopExamTimer
} from './app.js';
import {
  installRelease, modeBank, modeIdentity, modeLocalOwner, modeRebuild, prepareRelease
} from './review.js';
import {
  modeAttach, modeFromRow, modeGuard, modeItem, modeRows, modeValid, prepareResumeBank,
  px
} from './exam.js';
import {
  renderAll, renderMain
} from './study.js';
import {
  questionReports, srCacheBoard
} from './recall.js';

/* ===== EMBEDDED OFFLINE FALLBACK SEED (Ch 01 Core Sample) ===== */
  var FALLBACK_QUESTIONS = [
    {
      kind: 'Q', id: 'Q0001', vol: 1, chId: 'ch01', years: '2022', latestYear: 2022,
      isRType: false, requiredCount: 1, isOutOfDate: false, dupGroup: '', relGroup: 'Genome',
      stem: '인간 유전체(human genome)에서 단백질을 암호화하는 엑손(protein-coding exon)이 차지하는 비율에 가장 가까운 것은?',
      options: [{t:'약 1.5%',r:false},{t:'약 10%',r:false},{t:'약 25%',r:false},{t:'약 50%',r:false},{t:'약 80%',r:false}],
      answers: [1],
      explanation: '인간 유전체 약 32억 염기쌍 중 약 20,000개의 단백질 암호화 유전자 엑손(protein-coding exon)이 차지하는 비율은 약 1.5%에 불과하며, 나머지 약 80%는 유전자 발현 조절에 관여하는 비암호화 영역(enhancer, promoter, ncRNA 등)이다.',
      conceptsHtml: '<b>Human Genome 구성 핵심</b><br>• 단백질 암호화 영역(Exon): <b>~1.5%</b><br>• 주요 비암호화 조절 RNA: <b>miRNA</b>(번역 억제/mRNA 분해), <b>lncRNA</b>(예: <i>XIST</i>에 의한 X염색체 불활성화)',
      qImgs: [], expImgs: [], rawText: 'Ch 01 오프라인 폴백 샘플 문항 (실시간 시트 연결 시 전체 문항으로 자동 교체됨)'
    },
    {
      kind: 'Q', id: 'Q0010', vol: 1, chId: 'ch01', years: '2020', latestYear: 2020,
      isRType: false, requiredCount: 1, isOutOfDate: false, dupGroup: '', relGroup: 'Collagen',
      stem: '기저막(basement membrane)을 구성하는 주된 비섬유성(non-fibrillar) 아교질(collagen) 유형은?',
      options: [{t:'Type I collagen',r:false},{t:'Type II collagen',r:false},{t:'Type III collagen',r:false},{t:'Type IV collagen',r:false},{t:'Type V collagen',r:false}],
      answers: [4],
      explanation: 'Type I(뼈·피부·힘줄), Type II(유리연골·유리체), Type III(세망섬유·혈관·자궁)는 섬유성(fibrillar) 아교질인 반면, Type IV collagen은 비섬유성 그물망을 형성하여 laminin과 함께 기저막(basement membrane)의 기본 골격을 이룬다.',
      conceptsHtml: '', qImgs: [], expImgs: [], rawText: 'Ch 01 기저막 아교질 유형'
    }
  ];
  var FALLBACK_EXCLUDED = [
    {
      kind: 'E', id: 'Q0011', vol: 1, chId: 'ch01', pageRef: '1권 분책 14쪽',
      stem: '유리연골(hyaline cartilage)과 추간판 수핵을 구성하는 주요 아교질(collagen) 유형',
      answerText: 'Type II',
      explanation: '연골 기질(hyaline/elastic cartilage)과 안구 유리체(vitreous humor)의 주된 섬유성 아교질은 Type II collagen이다.',
      qImgs: [], expImgs: [], rawText: '오프라인 폴백 미복원 샘플 Q0011'
    },
    {
      kind: 'E', id: 'Q0013', vol: 1, chId: 'ch01', pageRef: '1권 분책 14쪽',
      stem: '기저막(basement membrane)을 구성하는 비섬유성 아교질(non-fibrillar sheet-forming collagen)',
      answerText: 'Type IV',
      explanation: '기저막(lamina densa)의 평면 그물망을 이루는 아교질은 Type IV collagen이다.',
      qImgs: [], expImgs: [], rawText: '오프라인 폴백 미복원 샘플 Q0013'
    }
  ];


  var RAW_QUESTIONS = FALLBACK_QUESTIONS.slice(), RAW_EXCLUDED = FALLBACK_EXCLUDED.slice();
  var QUESTIONS = FALLBACK_QUESTIONS.slice(), EXCLUDED = FALLBACK_EXCLUDED.slice();

  /* ===== LIVE GOOGLE SHEETS QUESTION BANK LOADER (fetch + JSONP fallback) ===== */
  function extractGvizJson(txt) {
    var start = txt.indexOf('{');
    var end = txt.lastIndexOf('}');
    if (start === -1 || end === -1) throw new Error('Invalid GViz response');
    return JSON.parse(txt.slice(start, end + 1));
  }
  function fetchGvizSheet(sheetName, cb, extra='') {
    var base = 'https://docs.google.com/spreadsheets/d/' + SHEET_ID + '/gviz/tq?sheet=' + encodeURIComponent(sheetName) + '&_ts=' + Date.now()+extra;
    fetch(base + '&tqx=out:json', {credentials:'omit',cache:'no-store',signal:abortAfter(12000)})
      .then(function(r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); })
      .then(function(txt) { cb(null, extractGvizJson(txt)); })
      .catch(function() {
        var handler = '__gvizCb_' + sheetName + '_' + Math.floor(Math.random() * 100000);
        var sc = document.createElement('script');
        var timer = setTimeout(function() {
          if (window[handler]) { delete window[handler]; cb(new Error('시트 응답 시간 초과')); }
        }, 12000);
        window[handler] = function(payload) {
          clearTimeout(timer);
          delete window[handler];
          if (sc.parentNode) sc.parentNode.removeChild(sc);
          cb(null, payload);
        };
        sc.onerror = function() {
          clearTimeout(timer);
          delete window[handler];
          if (sc.parentNode) sc.parentNode.removeChild(sc);
          cb(new Error('시트 접근 권한(링크 뷰어) 확인 필요'));
        };
        sc.src = base + '&tqx=out:json;responseHandler=' + handler;
        document.head.appendChild(sc);
      });
  }

  function cellVal(c) { return (c && c.v != null) ? c.v : ''; }
  function parseBool(v) { return v === true || String(v).toUpperCase() === 'TRUE' || v === 1 || v === '1'; }
  function parseAnswers(v,max=35){
    const tokens=String(v??'').split(',').map(t=>t.trim());
    if(!tokens.every(t=>/^[1-9]\d*$/.test(t)&&Number(t)<=max))return [];
    const nums=tokens.map(Number);
    return new Set(nums).size===nums.length?nums.sort((a,b)=>a-b):[];
  }

  function parseQuestionRow(vals) {
    var id = String(vals[0] || '').trim();
    if (!id || id.toLowerCase() === 'id') return null;
    var chId = String(vals[2] || 'ch01').trim();
    var opts = parseJsonSafe(vals[11], []);
    if (!Array.isArray(opts)) opts = [];
    var normOpts = [];
    for (var i = 0; i < opts.length; i++) {
      var o = opts[i];
      if (typeof o === 'string') normOpts.push({ t: o, r: false });
      else if (o && typeof o === 'object') normOpts.push({ t: String(o.t || ''), r: !!o.r });
    }
    var ans = parseAnswers(vals[12],normOpts.length);
    var isR = parseBool(vals[5]) || ans.length > 1;
    var need=String(vals[6]??'').trim();
    var invalidKey=!ans.length||normOpts.length!==opts.length||normOpts.some(o=>!o.t.trim())||
      (!!need&&(!/^[1-9]\d*$/.test(need)||+need!==ans.length));
    if(invalidKey)ans=[];
    return {
      kind: 'Q',
      id: id,
      vol: parseInt(vals[1], 10) || CH_VOL[chId] || 1,
      chId: chId,
      years: String(vals[3] || ''),
      latestYear: parseInt(vals[4], 10) || 0,
      isRType: isR,
      requiredCount: isR ? ans.length : 1,
      isOutOfDate: parseBool(vals[7]),
      dupGroup: String(vals[8] || ''),
      relGroup: String(vals[9] || ''),
      stem: String(vals[10] || ''),
      options: normOpts,
      answers: ans,
      explanation: String(vals[13] || ''),
      invalidKey: invalidKey,
      conceptsHtml: String(vals[14] || ''),
      qImgs: normalizeImgs(parseJsonSafe(vals[15], [])),
      expImgs: normalizeImgs(parseJsonSafe(vals[16], [])),
      rawText: String(vals[17] || '')
    };
  }

  function parseExcludedRow(vals) {
    var id = String(vals[0] || '').trim();
    if (!id || id.toLowerCase() === 'id') return null;
    var chId = String(vals[2] || 'ch01').trim();
    var splitImgs = splitExcludedImgsPayload(vals[7]);
    return {
      kind: 'E',
      id: id,
      vol: parseInt(vals[1], 10) || CH_VOL[chId] || 1,
      chId: chId,
      pageRef: String(vals[3] || ''),
      stem: String(vals[4] || ''),
      answerText: String(vals[5] || ''),
      explanation: String(vals[6] || ''),
      qImgs: splitImgs.qImgs,
      expImgs: splitImgs.expImgs,
      rawText: String(vals[8] || '')
    };
  }

  function rebuildWithOverrides() {
    var ov = {};
    if (state.uData) {
      if (state.uData.overrides && typeof state.uData.overrides === 'object') {
        for (var ok in state.uData.overrides) if (state.uData.overrides.hasOwnProperty(ok)) ov[ok] = state.uData.overrides[ok];
      }
      if (state.uData.localOverrides && typeof state.uData.localOverrides === 'object') {
        for (var lk in state.uData.localOverrides) if (state.uData.localOverrides.hasOwnProperty(lk)) ov[lk] = state.uData.localOverrides[lk];
      }
    }
    var qMap = {}, eMap = {};
    for (var i = 0; i < RAW_QUESTIONS.length; i++) qMap[RAW_QUESTIONS[i].id] = RAW_QUESTIONS[i];
    for (var j = 0; j < RAW_EXCLUDED.length; j++) eMap[RAW_EXCLUDED[j].id] = RAW_EXCLUDED[j];
    for (var id in ov) {
      if (!ov.hasOwnProperty(id)) continue;
      var item = ov[id];
      if (!item || item.deleted) { delete qMap[id]; delete eMap[id]; }
      else if (item.kind === 'Q') {
        item.qImgs = normalizeImgs(item.qImgs);
        item.expImgs = normalizeImgs(item.expImgs);
        delete eMap[id];
        qMap[id] = item;
      } else if (item.kind === 'E') {
        item.qImgs = normalizeImgs(item.qImgs);
        item.expImgs = normalizeImgs(item.expImgs);
        delete qMap[id];
        eMap[id] = item;
      }
    }
    QUESTIONS = []; EXCLUDED = [];
    for (var qk in qMap) if (qMap.hasOwnProperty(qk)) QUESTIONS.push(qMap[qk]);
    for (var ek in eMap) if (eMap.hasOwnProperty(ek)) EXCLUDED.push(eMap[ek]);
    QUESTIONS.sort(sortById);
    EXCLUDED.sort(sortById);
    modeRebuild();
  }


  /* ===== MULTI-USER CLOUD ACCOUNT SYNC + RESERVED ADMIN ===== */
  function defaultUserData() {
    return { wrongNotes: {}, bookmarks: [], solved: {}, studyRead:{}, modeHistory:{}, adminQbApiUrl: DEFAULT_ADMIN_QB_API_URL, localOverrides: {} };
  }
  function normalizeUserData(d) {
    if(typeof d==='string')d=parseJsonSafe(d,null);
    var base = defaultUserData();
    if (!d || typeof d !== 'object') {
      base.adminQbApiUrl = String(safeGet('path_cbt_admin_qb_url') || '').trim() || DEFAULT_ADMIN_QB_API_URL;
      return base;
    }
    base.wrongNotes = (d.wrongNotes && typeof d.wrongNotes === 'object') ? d.wrongNotes : {};
    base.bookmarks = Array.isArray(d.bookmarks) ? d.bookmarks : [];
    base.solved = (d.solved && typeof d.solved === 'object') ? d.solved : {};
    base.adminQbApiUrl = String(d.adminQbApiUrl || d.adminQbUrl || safeGet('path_cbt_admin_qb_url') || '').trim() || DEFAULT_ADMIN_QB_API_URL;
    var mergedOv = {};
    if (d.overrides && typeof d.overrides === 'object') {
      for (var k1 in d.overrides) if (d.overrides.hasOwnProperty(k1)) mergedOv[k1] = d.overrides[k1];
    }
    if (d.localOverrides && typeof d.localOverrides === 'object') {
      for (var k2 in d.localOverrides) if (d.localOverrides.hasOwnProperty(k2)) mergedOv[k2] = d.localOverrides[k2];
    }
    base.localOverrides = mergedOv;
    var draft=resumeRead(d.cbtResume);
    for(const key of ['studyRead','modeHistory'])if(d[key]&&typeof d[key]==='object'&&!Array.isArray(d[key]))base[key]=d[key];
    if(draft)base.cbtResume=draft;
    return base;
  }
  function saveLocalUserCache() {
    if (!state.user) return;
    safeSet('path_cbt_udata_' + state.user.id, JSON.stringify(state.uData));
    if (state.uData.adminQbApiUrl) safeSet('path_cbt_admin_qb_url', state.uData.adminQbApiUrl);
  }
  function restoreSavedUser() {
    var u=parseJsonSafe(safeGet('path_cbt_active_user'),null);
    if(!u || !u.id || !u.pwHash){resumeLocalGuest();return;}
    resumeUseAccount(u,null);
    rebuildWithOverrides();
    state.syncState='클라우드 계정 연결 중';
    resumeSyncNow(true);
  }

  function callSyncServer(payload, cb, postOnly) {
    fetch(SYNC_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload)
    })
    .then(function(r) { return r.json(); })
    .then(function(res) { cb(res); })
    .catch(function() {
      if (postOnly || (payload.data && payload.data.cbtResume)) {
        cb({ok:false,error:'저장 서버에 연결하지 못했습니다.'});return;
      }
      var qs = 'action=' + encodeURIComponent(payload.action || '') +
        '&userId=' + encodeURIComponent(payload.userId || '') +
        '&pwHash=' + encodeURIComponent(payload.pwHash || '') +
        '&nickname=' + encodeURIComponent(payload.nickname || '');
      if (payload.data) qs += '&data=' + encodeURIComponent(JSON.stringify(payload.data));
      fetch(SYNC_URL + '?' + qs)
        .then(function(r2) { return r2.json(); })
        .then(function(res2) { cb(res2); })
        .catch(function(err) { cb({ ok: false, error: err.message || '네트워크 오류' }); });
    });
  }

  var syncTimer = null;
  function scheduleSync() {
    resumeMarkDirty(false);
  }



  /* CBT resume. Only the reference, order, selected numbers and flags travel with a
     draft. Original question text, images and answer keys stay in the question banks. */
  var resumeEpoch = 0, resumeAuthToken = 0, resumePulling = false, resumeAgain = false;
  var resumeRevision = 0, resumeDirty = false, resumeBase = null, resumeOpening = false;
  var resumeStorageFailed = false, resumeScrollTimer = null;
  function resumeKey() {
    return 'path_cbt_resume_v1:' + (state.user ? 'u:' + encodeURIComponent(state.user.id) : 'guest');
  }
  function resumeClone(v) {return JSON.parse(JSON.stringify(v));}
  function resumeSame(a,b) {return JSON.stringify(a) === JSON.stringify(b);}
  function resumeStamp(d) {return d && d.v === 1 && Number.isSafeInteger(d.t) ? d.t : 0;}
  function resumeNewer(a,b) {
    return resumeStamp(a) > resumeStamp(b) ||
      (a && b && a.id === b.id && a.t === b.t && a.seconds > b.seconds);
  }
  function resumeMeta(meta) {
    if (!meta || !['plan','year','weak','free'].includes(meta.type)) return null;
    var out = {type:meta.type};
    Object.keys(meta).forEach(function(k){
      if (/^[a-z][a-zA-Z0-9_]{0,29}$/.test(k) && !/password|token|hash|secret|auth/i.test(k) &&
          (typeof meta[k] === 'boolean' || Number.isFinite(meta[k]))) out[k] = meta[k];
    });
    if (/^\d{4}$/.test(String(meta.year))) out.year = Number(meta.year);
    return out;
  }
  function resumeValidId(id) {
    return typeof id === 'string' && id.length > 0 && id.length <= 300 &&
      !/[<>"'\\\x00-\x1f]/.test(id) && !['__proto__','constructor','prototype'].includes(id);
  }
  function resumeRead(d) {
    if (!d || !resumeStamp(d) || !/^[A-Za-z0-9_-]{1,48}$/.test(d.id||'')) return null;
    if (d.deleted === true) return {v:1,t:d.t,id:d.id,deleted:true};
    if (!['study','instant','exam'].includes(d.mode) || !Array.isArray(d.r) || !d.r.length ||
        d.r.length>10000 || !Number.isInteger(d.idx) || d.idx<0 || d.idx>=d.r.length ||
        !Number.isSafeInteger(d.seconds) || d.seconds<0 || !/^[a-z0-9]{1,12}$/.test(d.sig||'')) return null;
    if (!d.r.every(function(r){
      return Array.isArray(r) && r.length>=3 && r.length<=7 && resumeValidId(r[0]) &&
        Number.isInteger(r[1]) && r[1]>=0 && r[1]<=31 && typeof r[2]==='string' &&
        /^[0-9a-z]{0,35}$/.test(r[2]) && (!r[3] || (typeof r[3]==='string' && /^[0-9a-z]{0,35}$/.test(r[3]))) &&
        (!r[4] || (typeof r[4]==='string' && /^[a-zA-Z0-9_-]{1,48}$/.test(r[4]))) &&
        (!r[5] || ['past','pred'].includes(r[5]))&&
        (r.length<7||Array.isArray(r[6])&&r[6].length===2&&/^[A-Za-z0-9_.:-]{1,64}$/.test(r[6][0])&&Number.isSafeInteger(r[6][1])&&r[6][1]>0);
    })) return null;
    return {v:1,t:d.t,id:d.id,mode:d.mode,idx:d.idx,seconds:d.seconds,sig:d.sig,
      hide:!!d.hide,list:!!d.list,extra:resumeMeta(d.extra),r:d.r};
  }
  // Detect changed/deleted options before restoring an old pick by ordinal position.
  function resumeSignature(bank) {
    var h=2166136261;
    bank.forEach(function(q) {
      var s=JSON.stringify([q.id,q.kind,q.stem,(q.options||[]).map(function(o){return o.t;}),q.answers||[],q.requiredCount||1]);
      if(q.modeForm)s+=modeIdentity(q);
      for(var i=0;i<s.length;i++) h=Math.imul(h^s.charCodeAt(i),16777619);
    });
    return (h>>>0).toString(36);
  }
  function resumeCode(numbers){return numbers.map(function(n){return Number(n).toString(36);}).join('');}
  function resumeRow(it) {
    var bits=(it.kind==='E'?1:0) | (it.flagged?2:0) | (it.graded?4:0) | (it.isOk?8:0) |
      (state.studyRevealed[it.refId]?16:0);
    var row=[it.refId,bits,resumeCode(it.optOrder||[])];
    if(it.picked.length || it.field || it.source) row.push(resumeCode(it.picked));
    if(it.field || it.source) row.push(it.field||'');
    if(it.source) row.push(it.source);
    if(it.formId){while(row.length<6)row.push('');row.push([it.formId,it.version]);}
    return row;
  }
  function resumePos(s) {
    if (s.mode!=='study' || state.studyView!=='list' || state.tab!=='quiz') return s.idx;
    var root=document.getElementById('viewRoot');
    var list=root && root.querySelector && root.querySelector(':scope > .stack');
    if(!list || list.children.length!==s.items.length) return s.idx;
    for(var i=0;i<list.children.length;i++) if(list.children[i].getBoundingClientRect().bottom>115) return i;
    return s.idx;
  }
  function resumeBegin(bank) {
    state.session._resumeId=Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,10);
    state.session._resumeSignature=resumeSignature(bank);
    resumeKeep('new');
  }
  function resumeKeep(reason) {
    var s=state.session, prev=state.uData.cbtResume;
    if(!s || s.prior || s._resumeClosed || !s._resumeId || !s.items.length) return;
    if(s.submitted || (s.mode==='instant' && s.items.every(function(i){return i.graded;}))) {
      s._resumeClosed=true;
      if (prev && prev.id===s._resumeId) resumeClear(prev);
      return;
    }
    if(reason!=='new' && prev && (prev.id!==s._resumeId || prev.deleted)) return;
    var time=Math.max(Date.now(), resumeStamp(prev)+1), snapshot;
    if (prev && prev.id===s._resumeId && reason==='clock') {
      if (prev.seconds===s.elapsedSec) return;
      snapshot=Object.assign({},prev,{seconds:s.elapsedSec});
    } else {
      snapshot={v:1,t:time,id:s._resumeId,mode:s.mode,idx:reason==='new'?s.idx:resumePos(s),
        seconds:s.elapsedSec||0,sig:s._resumeSignature,hide:!!state.studyHideAns,list:state.studyView==='list',
        extra:resumeMeta(s.extra),r:s.items.map(resumeRow)};
      if(prev && prev.id===s._resumeId && prev.idx===snapshot.idx && prev.hide===snapshot.hide &&
         prev.list===snapshot.list && resumeSame(prev.r,snapshot.r) && resumeSame(prev.extra,snapshot.extra)) {
        if (prev.seconds===snapshot.seconds) return;
        snapshot.t=prev.t;
      }
    }
    state.uData.cbtResume=snapshot;
    resumeMarkDirty(reason==='clock' && s.elapsedSec%60!==0);
  }
  function resumeClear(prev){
    state.uData.cbtResume={v:1,id:prev.id,t:Math.max(Date.now(),prev.t+1),deleted:true};
    resumeMarkDirty(false);
  }
  function resumePanel() {
    var d=state.uData.cbtResume;
    if (!d || d.deleted) return '';
    var label=d.mode==='study'?'학습':d.mode==='instant'?'즉시 채점':'모의고사';
    if (d.extra && d.extra.type==='plan')label='출제계획 모의고사';
    if (d.extra && d.extra.type==='year' && d.extra.year)label=d.extra.year+'년 기출';
    if (d.extra && d.extra.type==='weak')label='취약 단원 복습';
    var marked=d.r.filter(function(row){return row[3];}).length;
    var flags=d.r.filter(function(row){return row[1]&2;}).length;
    var note=resumeStorageFailed?'브라우저 저장 공간을 확인하세요.':state.user?'같은 계정의 다른 기기에서 이어 풀려면 동기화 완료를 확인하세요.':'비로그인 풀이는 이 브라우저에만 저장됩니다.';
    return '<section class="card pad cbt-resume" aria-label="풀이 이어하기"><div>'+
      '<strong>'+esc(label)+' · '+(d.idx+1)+' / '+d.r.length+'번</strong> '+
      (d.mode==='exam'?'<span class="bdg b-mut">'+formatSec(d.seconds)+'</span>':'')+
      '<div class="resume-detail">'+(d.mode==='study'?'':('응답 '+marked+'개 · 보류 '+flags+'개　'))+'새로 시작하면 기존 풀이가 교체됩니다.</div>'+
      '<div class="resume-detail">'+note+'</div></div><div class="row">'+
      '<button class="sbtn on" type="button" onclick="app.resumeSession()">이어풀기 →</button>'+
      (state.user?'<button type="button" class="sbtn" onclick="app.refreshResume()">동기화</button>':'')+
      '<button class="sbtn" type="button" onclick="app.discardResume()">저장한 풀이 삭제</button></div></section>';
  }
  async function resumeSession() {
    var draft=state.uData.cbtResume, d=resumeRead(draft), epoch=resumeEpoch;
    if (resumeOpening || state.session) return;
    if(!d || d.deleted){showToast('이어 풀 수 있는 저장 기록이 없습니다.');return;}
    resumeOpening=true;
    try {
      var missing=d.r.filter(function(r){
        var kind=(r[1]&1)?'E':'Q', item=modeFromRow(r).q;
        return !item || item.kind!==kind;
      }).map(function(r){return r[0];});
      if (missing.length && typeof prepareResumeBank==='function') await prepareResumeBank(missing);
      if(epoch!==resumeEpoch || state.session || state.tab!=='quiz') return;
      if (!resumeSame(state.uData.cbtResume,draft)){showToast('새로운 풀이가 도착했습니다. 이어풀기를 다시 눌러 주세요.');return;}
      var revealed={}, bank=[], items=[];
      for(var i=0;i<d.r.length;i++) {
        var row=d.r[i], kind=row[1]&1?'E':'Q', view=modeFromRow(row),q=view.q;
        if(!q || q.kind!==kind) {showToast('저장된 풀이의 일부 문항이 없습니다. 문제은행을 다시 불러온 뒤 시도해 주세요.');return;}
        var order=row[2].split('').map(function(x){return parseInt(x,36);});
        var picks=(row[3]||'').split('').map(function(x){return parseInt(x,36);});
        if (order.length!==(q.options||[]).length || new Set(order).size!==order.length ||
            order.some(function(n){return n<1||n>order.length;}) || new Set(picks).size!==picks.length ||
            picks.some(function(n){return !order.includes(n);}) || picks.length>(q.isRType?q.requiredCount:1)) {
          showToast('저장한 선지 구성과 문제은행이 다릅니다. 기존 기록은 보존했습니다.');return;
        }
        bank.push(q);
        var item={refId:q.id,kind:kind,optOrder:order,picked:picks,
          flagged:!!(row[1]&2),graded:!!(row[1]&4),isOk:!!(row[1]&8)};
        if(row[1]&16)revealed[q.id]=true;
        if(row[4])item.field=row[4];
        if(row[5])item.source=row[5];
        items.push(modeAttach(item,q,view.entry));
      }
      if(resumeSignature(bank)!==d.sig){showToast('문항 또는 정답이 바뀌어 복원을 중단했습니다. 저장된 풀이는 유지됩니다.');return;}
      state.studyRevealed=revealed;
      const prior=d.mode!=='study'&&items.some(it=>!it.formId&&!px(it.refId)&&(d.mode==='exam'||modeBank.chapters.has(modeItem(it).chId)||!modeValid(modeItem(it))));
      if(!prior&&d.mode!=='study'&&!modeGuard(items)){showToast('공통보기 세트가 달라져 기존 기록을 유지했습니다.');return}

      state.studyView=d.list?'list':'card';
      state.studyHideAns=d.hide;
      state.tab='quiz';
      state.session={prior,mode:d.mode,idx:d.idx,items:items,submitted:false,elapsedSec:d.seconds,reviewFilter:'all',extra:d.extra,
        _resumeId:d.id,_resumeSignature:d.sig};
      if(d.mode==='exam'&&!prior)startExamTimer();else stopExamTimer();
      renderAll();window.scrollTo(0,0);
      if(d.list && d.mode==='study' && d.idx) {
        var root=document.getElementById('viewRoot');
        var list=root && root.querySelector && root.querySelector(':scope > .stack');
        if(list && list.children[d.idx])list.children[d.idx].scrollIntoView({block:'start'});
      }
    } catch(e) {showToast('문제은행에 연결하지 못했습니다. 저장된 풀이는 유지됩니다.');}
    finally {if(epoch===resumeEpoch)resumeOpening=false;}
  }

  // The current cloud API replaces one CBT profile per save. Read before writing,
  // rebase changes on that copy, and never allow a late callback into another account.
  function resumeStore() {
    var key=resumeKey();
    var value=state.user
      ? JSON.stringify({dirty:resumeDirty,base:resumeDirty?resumeBase:null})
      : JSON.stringify(state.uData.cbtResume||null);
    if(state.user) saveLocalUserCache();
    else safeSet('path_cbt_guest_reads_v1',JSON.stringify(state.uData.studyRead||{}));
    safeSet(key,value);
    try {
      resumeStorageFailed=window.localStorage.getItem(key)!==value ||
        (!!state.user && window.localStorage.getItem('path_cbt_udata_'+state.user.id)!==JSON.stringify(state.uData));
    } catch(e) {resumeStorageFailed=true;}
  }
  function resumeLocalGuest() {
    state.uData.studyRead=parseJsonSafe(safeGet('path_cbt_guest_reads_v1'),{})||{};
    var d=resumeRead(parseJsonSafe(safeGet(resumeKey()),null));
    if(d)state.uData.cbtResume=d;
  }
  function resumeReset() {
    if(state.session)resumeKeep();
    ++resumeEpoch; ++resumeAuthToken;
    clearTimeout(syncTimer);clearTimeout(resumeScrollTimer);stopExamTimer();
    state.session=null;state.studyRevealed={};
    resumeOpening=false;resumePulling=false;resumeAgain=false;
    resumeDirty=false;resumeBase=null;resumeRevision=0;resumeStorageFailed=false;
  }
  function resumeUseAccount(u,cloud) {
    questionReports.clearSession();
    resumeReset();
    state.user=u;state.adminToken=u.adminToken||'';
    var cached=parseJsonSafe(safeGet('path_cbt_udata_'+u.id),null);
    var meta=parseJsonSafe(safeGet(resumeKey()),null);
    state.uData=normalizeUserData(cached);
    resumeDirty=!!(cached && meta && meta.dirty && meta.base);
    resumeBase=resumeDirty?normalizeUserData(meta.base):resumeClone(state.uData);
    if(cloud) {
      resumeRebase(cloud);
      resumeStore();
      if(resumeDirty)resumeQueue(0);
    }
  }
  function resumeMarkDirty(quiet) {
    if(state.user){resumeDirty=true;resumeRevision++;}
    resumeStore();
    if(!state.user) {
      if(resumeStorageFailed) {
        state.syncState='브라우저 저장 불가 · 이 화면에만 유지됨';
        renderHeader();
      }
      return;
    }
    if(quiet)return;
    state.syncState=resumeStorageFailed?'기기 저장 불가 · 클라우드 저장 중':'기기에 저장 · 동기화 중';
    renderHeader();
    resumeQueue(750);
  }
  function resumeQueue(delay) {
    clearTimeout(syncTimer);
    var owner=resumeEpoch;
    syncTimer=setTimeout(function(){if(owner===resumeEpoch && state.user)resumeSyncNow(false);},delay);
  }
  function resumeMergeMap(key,base,local,remote,out) {
    var a=base[key]||{}, b=local[key]||{}, c=remote[key]||{};
    // Replay only this browser's changes. Preserve removals made on another device.
    new Set(Object.keys(a).concat(Object.keys(b))).forEach(function(id) {
      if(!resumeValidId(id) || resumeSame(a[id],b[id]))return;
      if(!resumeSame(a[id],c[id])) {
        var l=(local.solved[id]||{}).ts||0, r=(remote.solved[id]||{}).ts||0;
        if(r>l || (a[id] && !c[id] && r>=l && b[id]))return;
      }
      if(b[id]===undefined)delete out[key][id];else out[key][id]=b[id];
    });
  }
  function resumeRebase(raw) {
    var remote=normalizeUserData(raw), local=state.uData, base=resumeBase||remote, next=resumeClone(remote);
    if(resumeDirty) {
      ['solved','wrongNotes','localOverrides','studyRead','modeHistory'].forEach(function(k){resumeMergeMap(k,base,local,remote,next);});
      var books=new Set(remote.bookmarks);
      local.bookmarks.forEach(function(k){if(!base.bookmarks.includes(k))books.add(k);});
      base.bookmarks.forEach(function(k){if(!local.bookmarks.includes(k))books.delete(k);});
      next.bookmarks=Array.from(books);
      if(base.adminQbApiUrl!==local.adminQbApiUrl)next.adminQbApiUrl=local.adminQbApiUrl;
    }
    var here=local.cbtResume, there=remote.cbtResume, before=base.cbtResume;
    var moved=there && !resumeSame(there,before) && !resumeSame(there,here);
    // A draft from another device that replaced/finished this attempt wins over stale edits.
    var replaced=moved && here && before && before.id===here.id && (there.id!==here.id || there.deleted);
    if(here && (!there || (resumeDirty && !replaced && (resumeSame(before,there) || resumeNewer(here,there)))))next.cbtResume=here;
    if(moved && here && next.cbtResume!==here && state.session && state.session._resumeId===here.id &&
       !(here.id===there.id && here.t===there.t && !there.deleted)) {
      state.session._resumeClosed=true;
      showToast('다른 기기의 최신 풀이를 보존했습니다. 지금 풀던 문항은 이 화면에서 계속 볼 수 있습니다.');
    }
    if(state.session && next.cbtResume && !next.cbtResume.deleted && state.session._resumeId===next.cbtResume.id)
      state.session.elapsedSec=Math.max(state.session.elapsedSec||0,next.cbtResume.seconds);
    resumeBase=resumeClone(remote);
    resumeDirty=!resumeSame(next,remote);
    state.uData=next;
    rebuildWithOverrides();
  }
  function resumeRequest(body) {
    return new Promise(function(resolve){
      var finished=false;
      var timeout=setTimeout(function(){done(null);},25000);
      function done(value){if(!finished){finished=true;clearTimeout(timeout);resolve(value);}}
      callSyncServer(body,done,true);
    });
  }
  function resumeRender(updateMain) {
    renderHeader();
    if (updateMain && !state.session && !state.ed) renderMain();
  }
  async function resumeSyncNow(manual) {
    if(!state.user)return;
    if(resumePulling) {resumeAgain=true;return;}
    clearTimeout(syncTimer);
    var epoch=resumeEpoch, u=state.user;
    function current(){return resumeEpoch===epoch && state.user===u;}
    resumePulling=true;
    if(manual){state.syncState='클라우드 확인 중';renderHeader();}
    try {
      var res=await resumeRequest({action:'login',userId:u.id,pwHash:u.pwHash});
      if(!current())return;
      if(!res || !res.ok || (res.user && res.user.id && String(res.user.id).toLowerCase()!==String(u.id).toLowerCase()))
        throw Error('account');
      var raw=typeof res.data==='string'?parseJsonSafe(res.data,null):res.data;
      if(!raw || typeof raw!=='object' || Array.isArray(raw)) throw Error('profile');
      var oldResume=state.uData.cbtResume;
      resumeRebase(raw);
      resumeStore();
      if(!resumeDirty) {
        state.syncState='클라우드 동기화됨';
        resumeRender(manual || !resumeSame(oldResume,state.uData.cbtResume));
        return;
      }
      var rev=resumeRevision, snapshot=resumeClone(state.uData);
      // Keep unrelated pre-existing profile fields including legacy Robbins records.
      var payload=Object.assign(Object.create(null),raw,snapshot);
      if(raw.overrides && typeof raw.overrides==='object') {
        // Keep the legacy key for older clients without storing overrides twice.
        payload.overrides=Object.create(null);
        payload.localOverrides=Object.assign(Object.create(null),snapshot.localOverrides);
        Object.keys(raw.overrides).forEach(function(id){
          if(!Object.prototype.hasOwnProperty.call(snapshot.localOverrides,id))return;
          payload.overrides[id]=snapshot.localOverrides[id];
          if(!raw.localOverrides || !Object.prototype.hasOwnProperty.call(raw.localOverrides,id))
            delete payload.localOverrides[id];
        });
      }
      if(JSON.stringify(payload).length>49900) {
        state.syncState=resumeStorageFailed?'저장 공간 부족 · 기록 내보내기 필요':'계정 용량 초과 · 기기에만 저장됨';
        resumeRender(true);
        return;
      }
      var saved=await resumeRequest({action:'sync',userId:u.id,pwHash:u.pwHash,nickname:u.nickname,data:payload});
      if(!current())return;
      if(!saved || !saved.ok)throw Error('save');
      resumeBase=snapshot;
      resumeDirty=resumeRevision!==rev;
      resumeStore();
      state.syncState=resumeDirty?'기기에 저장 · 동기화 중':'클라우드 자동 저장됨';
      resumeRender(manual || !resumeSame(oldResume,state.uData.cbtResume));
      if(resumeDirty)resumeAgain=true;
    } catch(err) {
      if(current()) {
        state.syncState=resumeStorageFailed?'기기 저장 불가 · 연결 확인 필요':'기기 저장 · 클라우드 연결 대기';
        renderHeader();
      }
    } finally {
      if(current()) {
        resumePulling=false;
        if(resumeAgain){resumeAgain=false;resumeQueue(100);}
      }
    }
  }
  function resumeFlush() {
    resumeKeep();
    if(state.user && resumeDirty)resumeSyncNow(false);
  }
  if(window.addEventListener){
    window.addEventListener('online',function(){if(state.user)resumeSyncNow(true);});
    window.addEventListener('pagehide',resumeFlush);
    window.addEventListener('scroll',function(){
      if(!state.session || state.session.mode!=='study' || state.studyView!=='list' || state.tab!=='quiz')return;
      clearTimeout(resumeScrollTimer);
      resumeScrollTimer=setTimeout(function(){if(state.session && state.session.mode==='study')resumeKeep();},450);
    },{passive:true});
  }
  document.addEventListener('visibilitychange',function(){
    if(document.visibilityState==='hidden')resumeFlush();
    else if(document.visibilityState==='visible' && state.user && !state.session)resumeSyncNow(true);
  });

const xpDateLabels={"Q0006":"2013-3","Q0007":"2018-3","Q0009":"2011-2","Q0010":"2010-3","Q0015":"2020-7","Q0021":"2011-1","Q0023":"2019-5","Q0024":"2020-5","Q0025":"2017-2","Q0028":"2014-1","Q0029":"2023-12","Q0030":"2021-1","Q0031":"2010-6","Q0032":"2019-2","Q0039":"2019-10","Q0040":"2020-4","Q0043":"2016-2-1","Q0046":"2016-2-6","Q0047":"2025-2","Q0050":"2025-6","Q0052":"2009-2","Q0057":"2019-7","Q0059":"2011-7","Q0060":"2016-2-11","Q0061":"2021-6","Q0062":"2010-1","Q0064":"2011-6","Q0066":"2016-2-7","Q0067":"2015-1","Q0068":"2020-6","Q0072":"2020-10","Q0074":"2016-8","Q0075":"2016-2-12","Q0081":"2010-1","Q0087":"2021-5","Q0088":"2017-3","Q0097":"2015-2","Q0105":"2012-2","Q0107":"2015-7","Q0110":"2009-9","Q0113":"2025-04","Q0117":"2016-2-5","Q0120":"2023-09","Q0124":"2025-1","Q0125":"2015-1","Q0130":"2008-6","Q0133":"2012-9","Q0134":"2016-2-15","Q0135":"2019-9","Q0136":"2011-10","Q0141":"2016-2-16","Q0142":"2011-12","Q0145":"2014-6","Q0146":"2015-10","Q0148":"2014-8","Q0152":"2012-3","Q0156":"2014-7","Q0160":"2013-10","Q0165":"2019-1","Q0167":"2016-2-14","Q0168":"2011-11","Q0169":"2023-02","Q0170":"2015-9","Q0171":"2018-10","Q0172":"2012-8","Q0174":"2011-3","Q0185":"2007-1","Q0187":"2016-2-8","Q0193":"2016-2-22","Q0195":"2012-4","Q0196":"2025-9","Q0204":"2018-12","Q0210":"2020-1-18","Q0211":"2020-2-11","Q0212":"2023-04","Q0213":"2016-2-17","Q0214":"2017-9","Q0219":"2021-12","Q0220":"2020-1-15","Q0222":"2018-7","Q0225":"2015-4","Q0226":"2017-2-7","Q0232":"2014-9","Q0236":"2014-4","Q0240":"2018-2-5","Q0241":"2008-4","Q0246":"2017-10","Q0247":"2016-2-21","Q0250":"2023-05","Q0262":"2014-12","Q0263":"2015-12","Q0271":"2022-8","Q0276":"2020-1-16","Q0278":"2017-11","Q0279":"2015-6","Q0280":"2016-10","Q0283":"2023-06","Q0284":"2020-1-23","Q0286":"2006-11","Q0287":"2018-4","Q0295":"2010-10","Q0303":"2014-9","Q0310":"2012-12","Q0313":"2010-8","Q0314":"2020-2-2","Q0318":"2008-9","Q0340":"2016-11","Q0342":"2020-1-24","Q0351":"2021-8","Q0358":"2016-12","Q0363":"2008-10","Q0365":"2020-1-25","Q0366":"2008-12","Q0374":"2020-1-27","Q0375":"2022-11","Q0377":"2020-1-28","Q0378":"2020-1-29","Q0380":"2020-1-31","Q0384":"2009-1","Q0398":"2010-7","Q0399":"2015-6","Q0401":"2017-12","Q0403":"2009-6","Q0410":"2012-6","Q0414":"2016-9","Q0435":"2016-2-23","Q0439":"2012-5","Q0447":"2008-8","Q0470":"2009-10","Q0492":"2008-3","Q0493":"2011-6","Q0512":"2017-8","Q0531":"2025-1-29","Q0532":"2010-7","Q0536":"2016-3","Q0540":"2018-2-17","Q0542":"2008-7","Q0555":"2022-10","Q0560":"2020-2-23","Q0874":"2024-2-13","Q1338":"2019-2-22","Q1355":"2019-2-21","Q1368":"2025-2-27","Q1378":"2025-2-25","Q1549":"2020-2-5","Q0884":"2024-1","Q0887":"2008-6","Q0907":"2011-8","Q0915":"2025-2-2","Q0916":"2024-2-15","Q0930":"2008-11","Q0936":"2025-2","Q0937":"2010-2","Q0939":"2016-12","Q0947":"2017-2-12","Q0955":"2017-2-16","Q0962":"2008-5","Q0965":"2016-4","Q0975":"2024-2-12","Q0983":"2020-2-15","Q0991":"2024-2-16","Q0995":"2016-2-4","Q1099":"2025-2-15","Q1109":"2025-2-16","Q1161":"2025-2-14","Q1574":"2020-2-4","Q1584":"2009-5","Q1591":"2015-3","Q0567":"2015-11","Q0575":"2009-12","Q0578":"2017-2-20","Q0591":"2006-12","Q0597":"2025-1-28","Q0599":"2020-1-24","Q0610":"2014-10","Q1007":"2018-2","Q1009":"2008-8","Q1028":"2006-8","Q1029":"2008-7","Q1039":"2008-10","Q1046":"2024-1","Q1047":"2010-9","Q1053":"2008-2","Q1074":"2024-2-10","Q1080":"2025-2-5","Q1081":"2025-2-7","Q1403":"2019-2-24","Q1405":"2017-2-1","Q1409":"2019-2-15","Q1439":"2025-2-28","Q1465":"2009-3","Q1468":"2025-1-31","Q1197":"2019-2-17","Q1234":"2019-2-19","Q1237":"2025-2-18","Q1239":"2019-2-18","Q1490":"2010-4","Q1502":"2016-2-13","Q1504":"2012-12","Q1594":"2006-12","Q1617":"2006-3","Q1619":"2019-3","Q1658":"2019-02-07","Q1667":"2009-4","Q1677":"2020-2-1","Q1684":"2020-2-8","Q0620":"2015-10","Q0621":"2016-2-26","Q0625":"2016-2-23","Q0630":"2018-2-21","Q0634":"2014-3","Q0635":"2016-2-27","Q0639":"2016-2-24","Q0648":"2025-1-12","Q0651":"2014-12","Q0661":"2025-2-10","Q0667":"2010-11","Q0672":"2009-6","Q0684":"2016-2-25","Q0686":"2018-2-22","Q0690":"2014-5","Q0700":"2016-2-29","Q0709":"2012-8","Q0721":"2025-2-9","Q1247":"2008-10","Q1269":"2025-2-23","Q1299":"2009-7","Q1319":"2025-2-21","Q1323":"2016-4","Q1329":"2010-12","Q0740":"2012-2","Q0749":"2010-5","Q0761":"2020-2","Q0765":"2014-11","Q0773":"2020-2","Q0780":"2014-7","Q0801":"2011-11","Q0804":"2018-2","Q0812":"2018-2","Q0837":"2020-1","Q0843":"2010-3","Q0845":"2015-12","Q0846":"2020-2","Q0848":"2018-2","Q0862":"2020-2","Q0867":"2009-12","Q0869":"2010-10","Q0870":"2010-12","Q1690":"2020-2","Q1691":"2020-2","Q1719":"2019-2","Q1722":"2019-2","Q1725":"2019-2","Q1748":"2018-2","Q1755":"2019-2","Q1797":"2019-2","Q1807":"2024-1","Q1817":"2006-8","Q1822":"2008-9","Q1828":"2010-6","Q1847":"2015-7","Q1851":"2009-11","Q1866":"2006-11","Q1889":"2006-9","Q1952":"2017-2","Q1953":"2017-2","Q1961":"2018-2","Q1962":"2018-2","Q1963":"2018-2"};

function replaceRawQuestion(savedObj){
        RAW_QUESTIONS = RAW_QUESTIONS.filter(function(x) { return x.id !== savedObj.id; });
        RAW_EXCLUDED = RAW_EXCLUDED.filter(function(x) { return x.id !== savedObj.id; });
        if (savedObj.kind === 'Q') RAW_QUESTIONS.push(savedObj); else RAW_EXCLUDED.push(savedObj);
}
function parseBank(data1,data2){
        var qRows = (data1.table && data1.table.rows) ? data1.table.rows : [];
        var eRows = (data2 && data2.table && data2.table.rows) ? data2.table.rows : [];
        var loadedQ = [];
        for (var i = 0; i < qRows.length; i++) {
          var c = qRows[i].c || [];
          var vals = [];
          for (var k = 0; k < 18; k++) vals.push(cellVal(c[k]));
          // Sheets may convert a YYYY-N question number to a month, or omit it in a mixed text column.
          if(c[3]&&/^\d{4}-\d{1,2}$/.test(c[3].f||''))vals[3]=c[3].f;
          if(c[12]&&vals[12]===''&&c[12].f)vals[12]=c[12].f;
          const date=String(vals[3]).match(/^Date\((\d{4}),(\d{1,2}),/);
          if(date)vals[3]=date[1]+'-'+(+date[2]+1);
          if(typeof vals[3]==='number'&&vals[3]>30000&&vals[3]<80000){
            const day=new Date(Date.UTC(1899,11,30)+vals[3]*86400000);
            vals[3]=day.getUTCFullYear()+'-'+(1+day.getUTCMonth());
          }
          if(!vals[3]&&xpDateLabels[vals[0]]&&parseInt(xpDateLabels[vals[0]],10)===Number(vals[4]))vals[3]=xpDateLabels[vals[0]];
          var qObj = parseQuestionRow(vals);
          if (qObj) loadedQ.push(qObj);
        }
        var loadedE = [];
        for (var j = 0; j < eRows.length; j++) {
          var c2 = eRows[j].c || [];
          var vals2 = [];
          for (var k2 = 0; k2 < 9; k2++) vals2.push(cellVal(c2[k2]));
          var eObj = parseExcludedRow(vals2);
          if (eObj) loadedE.push(eObj);
        }

 if(!loadedQ.length)throw Error('문제은행 응답이 비어 있습니다.');
 return {questions:loadedQ,excluded:loadedE};
}

function nextAuthToken(){return ++resumeAuthToken}
function abortAfter(ms){
 const c=new AbortController();
 setTimeout(()=>c.abort(),ms);
 return c.signal;
}

// Only the unmodified public bank and chapter documents enter this database.
function openBankCache(){
 return new Promise(resolve=>{
  try{
   const r=indexedDB.open('PathologyCBTContentV1',1);
   r.onupgradeneeded=()=>r.result.createObjectStore('public');
   r.onerror=r.onblocked=()=>resolve(null);
   r.onsuccess=()=>resolve(r.result);
  }catch{resolve(null)}
 });
}
function readCache(db,key){
 if(!db)return Promise.resolve(null);
 return new Promise(resolve=>{
  try{
   const r=db.transaction('public').objectStore('public').get(key);
   r.onerror=()=>resolve(null);
   r.onsuccess=()=>resolve(r.result||null);
  }catch{resolve(null)}
 });
}
function saveCache(db,bank,manifest,changes){
 if(!db)return Promise.resolve(false);
 return new Promise(resolve=>{
  try{
   const tx=db.transaction('public','readwrite'),s=tx.objectStore('public');
   tx.oncomplete=()=>resolve(true);
   tx.onerror=tx.onabort=()=>resolve(false);
   for(const [id,text] of changes)s.put(text,id);
   s.put({bank,manifest},'last-good');
  }catch{resolve(false)}
 });
}
function sheet(name,query=''){
 return new Promise((resolve,reject)=>fetchGvizSheet(name,(err,data)=>{
  if(err||!data?.table?.rows)return reject(err||Error(name+' · 응답 오류'));
  resolve(data);
 },query));
}
async function chapterHash(text){
 if(!globalThis.crypto?.subtle)return sha256(text);
 const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
 return [...new Uint8Array(hash)].map(n=>n.toString(16).padStart(2,'0')).join('');
}
function checkList(list){
 const known=new Set();
 if(!list?.length||list.length>33)throw Error('검수 단원 목록 오류');
 for(const {chapter,sha256:hash,count,size} of list){
  if(!Object.hasOwn(CH_MAP,chapter)||known.has(chapter)||!/^[0-9a-f]{64}$/.test(hash)||
     !Number.isInteger(count)||count<=0||!Number.isInteger(size)||size<=0)throw Error('단원 목록 형식 오류');
  known.add(chapter);
 }
 return list;
}
async function verifyText(text,m){
 if(!text||new TextEncoder().encode(text).length!==m.size||await chapterHash(text)!==m.sha256)throw Error(m.chapter+' · 파일 확인 실패');
 const file=JSON.parse(text);
 if(file.pack?.chapter!==m.chapter||file.pack?.records?.length!==m.count)throw Error(m.chapter+' · 문항 수 불일치');
 return file;
}
// The CBT_Packs tab is a transport for individual files in Drive.
// On a normal visit this reads only A:E, then fetches just the changed rows.
async function transport(query){
 const data=await sheet('CBT_Packs','&headers=1&tq='+encodeURIComponent(query));
 return data.table.rows.map(row=>row.c.map(c=>String(c?.v??''))).filter(r=>r[0]);
}
async function loadManifest(){
 const rows=await transport('select A,B,C,D,E where A is not null');
 return checkList(rows.map(([chapter,sha256,n,bytes,parts])=>{
  if(!Number.isInteger(+parts)||+parts<1||+parts>16)throw Error(chapter+' · 분할 정보 오류');
  return {chapter,sha256,count:+n,size:+bytes,parts:+parts};
 }));
}
async function fetchChanges(missing){
 const texts=new Map();
 // Keep each response bounded on phones. Each row is one gzip-compressed UTF-8 file.
 const jobs=[];
 for(let i=0;i<missing.length;i+=6)jobs.push(missing.slice(i,i+6));
 async function worker(){
  while(jobs.length){
   const batch=jobs.shift();
   const rows=await transport('select * where '+batch.map(m=>"A = '"+m.chapter+"'").join(' or '));
   for(const row of rows){
    const [id,hash,,,num,...chunks]=row;
    const m=batch.find(x=>x.chapter===id);
    if(!m||hash!==m.sha256||+num!==m.parts||texts.has(id))throw Error('동기화 중 단원이 변경되었습니다.');
    const binary=atob(chunks.slice(0,m.parts).join(''));
    const raw=Uint8Array.from(binary,c=>c.charCodeAt(0));
    const stream=new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'));
    texts.set(id,await new Response(stream).text());
   }
  }
 }
 await Promise.all(Array.from({length:Math.min(2,jobs.length)},worker));
 return texts;
}
async function assemble(db,manifest,bank,getMissing){
 const files=new Map(), changes=new Map();
 await Promise.all(manifest.map(async m=>{
  try{const raw=await readCache(db,m.chapter);files.set(m.chapter,await verifyText(raw,m))}catch{}
 }));
 const missing=manifest.filter(m=>!files.has(m.chapter));
 if(missing.length){
  if(!getMissing)throw Error('기기 저장본이 불완전합니다.');
  const texts=await getMissing(missing);
  for(const m of missing){
   const raw=texts.get(m.chapter);
   files.set(m.chapter,await verifyText(raw,m));changes.set(m.chapter,raw);
  }
 }
 const release=prepareRelease(manifest.map(m=>files.get(m.chapter)),bank.questions.concat(bank.excluded));
 return {bank,manifest,release,changes};
}
function activate(data,msg){
 if(state.session)return;
 RAW_QUESTIONS=data.bank.questions;RAW_EXCLUDED=data.bank.excluded;
 installRelease(data.release);
 state.modeSheetIncomplete=false;
 rebuildWithOverrides();
 if(!Object.values(state.selChs).some(Boolean))for(const q of QUESTIONS)state.selChs[q.chId]=true;
 state.dbStatus='ok';
 state.dbMsg=msg+' · 검수 '+modeBank.chapters.size+'개 단원 · 학습 '+modeBank.study.size+'문항 · 실전 '+modeBank.exam.size+'문항';
 renderAll();
 srCacheBoard(modeRows('instant'));
}
let loadingBank=null;
function loadQuestionBank(){
 if(state.session)return showToast('현재 풀이를 마친 후 새로고침해 주세요.');
 if(loadingBank)return loadingBank;
 loadingBank=refreshBank().catch(e=>{
  console.error('CBT',e);
  state.dbStatus='error';
  state.dbMsg='문제은행을 열지 못했습니다. 새로고침해 주세요.';
  renderHeader();
 }).finally(()=>{loadingBank=null});
 return loadingBank;
}
async function refreshBank(){
 state.dbStatus='loading';state.modeSheetIncomplete=true;
 state.dbMsg='문제은행과 단원별 검수 자료 확인 중…';renderHeader();
 const db=await openBankCache();
 try{
  const last=await readCache(db,'last-good');
  let previous=null;
  if(last)try{
   previous=await assemble(db,checkList(last.manifest),last.bank,null);
   activate(previous,'기기 저장본 · 업데이트 확인 중');
  }catch{}
  try{
   if(navigator.onLine===false)throw Error('오프라인');
   const [q,e,manifest]=await Promise.all([sheet('Questions'),sheet('Excluded'),loadManifest()]);
   if(previous&&last.manifest.some(x=>!manifest.some(m=>m.chapter===x.chapter)))throw Error('이전 단원 누락');
   const bank=parseBank(q,e);
   const data=await assemble(db,manifest,bank,fetchChanges);
   const saved=await saveCache(db,bank,manifest,data.changes);
   if(state.session){
    state.dbMsg='기존 문항으로 풀이 중 · 완료 후 새로고침 가능';renderHeader();
   }else if(!modeLocalOwner){
    activate(data,(data.changes.size?'단원 '+data.changes.size+'개 갱신':'최신 자료')+(saved?'':' · 기기 저장 불가'));
   }
  }catch(err){
   console.warn('CBT sync',err);
   if(previous||modeBank.study.size){
    state.modeSheetIncomplete=false;
    state.dbStatus='ok';state.dbMsg='기기 저장본 사용 중 · '+(navigator.onLine===false?'오프라인':'최신 자료 확인 실패');renderHeader();
   }else{
    state.dbStatus='error';state.modeSheetIncomplete=true;
    state.dbMsg='문제은행을 불러오지 못했습니다. 연결 확인 후 새로고침해 주세요.';
    renderAll();
   }
  }
 }finally{db?.close()}
}

export {
  EXCLUDED, FALLBACK_QUESTIONS, QUESTIONS, RAW_QUESTIONS, callSyncServer, chapterHash,
  defaultUserData, loadQuestionBank, nextAuthToken, normalizeUserData, rebuildWithOverrides,
  replaceRawQuestion, restoreSavedUser, resumeAuthToken, resumeBegin, resumeClear, resumeDirty,
  resumeEpoch, resumeFlush, resumeKeep, resumeLocalGuest, resumeNewer, resumePanel, resumeReset,
  resumeSame, resumeSession, resumeSyncNow, resumeUseAccount, saveLocalUserCache, scheduleSync
};
