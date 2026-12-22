import {
  RAW_QUESTIONS, callSyncServer, defaultUserData, loadQuestionBank, nextAuthToken, normalizeUserData,
  rebuildWithOverrides, replaceRawQuestion, restoreSavedUser, resumeAuthToken, resumeClear,
  resumeDirty, resumeEpoch, resumeFlush, resumeKeep, resumeLocalGuest, resumeNewer, resumeReset,
  resumeSession, resumeSyncNow, resumeUseAccount, saveLocalUserCache, scheduleSync
} from './sync.js';
import {
  modeBank, modeDropLocal, modeTools
} from './review.js';
import {
  questionReports, srCacheBoard, srWorkspace
} from './recall.js';
import {
  StudyBank, loadDriveImage, renderAll, renderMain, xpRelated, xpSetURL, xpStudy
} from './study.js';
import {
  XP, isSelectionComplete, modeGrade, modeGuard, modeItem, modeRequired, modeReuse, modeRows,
  modeStudyPick, modeValid, px, recordGrading, startSession, xpFiles, xpInit, xpLoad, xpRatio,
  xpRoute, xpSource, xpStartPlan, xpStartYear, xpUpdatePlan, xpWeak
} from './exam.js';
import {
  buildSheetRow, cloneImgList, handleDelegatedImgAction, openAdminServerModal, openEditor,
  renderEditorModal, syncEditorDomToDraft, uploadImageBlobToQb
} from './admin.js';

/* ===== CONSTANTS & HASHES (Zero Plaintext Secrets) ===== */
  var GATE_HASH = 'b2fa3cfe818872aa48e5ac78064f710f507f8902fca648b4808a19032dedaf79';
  var ADMIN_PW_HASH = '2555d1fdaf2edfe6ff9ff47c411d2a7146cb3ee9ecb61137599a363f362306c6';
  var SHEET_ID = '1QxlNO5LGvmbqfMS1FMq95n96iLxpvUwy95TRI8j9ccw';
  var SYNC_URL = 'https://script.google.com/macros/s/AKfycbwNKayb235SHJq4pRzb-qi04O4sEkY2N9JrCLrB1Wl383X3lOuetvx5HR883mN2ynnPwQ/exec';
  var DEFAULT_ADMIN_QB_API_URL = 'https://script.google.com/macros/s/AKfycbxgTtvMo4ev3qMr1WDQrZZfB2lmG4rV3SeH6b7nr1vOkuG5vO0rLyzFpw2I3z0Z3K3M/exec';


  /* ===== SAFE STORAGE (iPadOS Sandbox Safe) ===== */
  var memStore = {};
  function safeGet(k) {
    try { var v = window.localStorage.getItem(k); return v !== null ? v : (memStore[k] || null); }
    catch (e) { return memStore[k] || null; }
  }
  function safeSet(k, v) {
    memStore[k] = String(v);
    try { window.localStorage.setItem(k, String(v)); } catch (e) {}
  }
  function safeRemove(k) {
    delete memStore[k];
    try { window.localStorage.removeItem(k); } catch (e) {}
  }

  /* ===== PURE-JS SHA-256 (UTF-8, No crypto.subtle) ===== */
  function sha256(str) {
    var utf8 = unescape(encodeURIComponent(String(str || '')));
    var K = [
      0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
      0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
      0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
      0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
      0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
      0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
      0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
      0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2
    ];
    var H = [0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
    var l = utf8.length, words = [];
    for (var i = 0; i < l; i++) words[i >> 2] |= (utf8.charCodeAt(i) & 0xff) << (24 - (i % 4) * 8);
    words[l >> 2] |= 0x80 << (24 - (l % 4) * 8);
    words[(((l + 8) >> 6) << 4) + 15] = l * 8;
    var W = new Array(64);
    function rotr(n, x) { return (x >>> n) | (x << (32 - n)); }
    for (var j = 0; j < words.length; j += 16) {
      for (var t = 0; t < 16; t++) W[t] = words[j + t] | 0;
      for (var t2 = 16; t2 < 64; t2++) {
        var s0 = rotr(7, W[t2 - 15]) ^ rotr(18, W[t2 - 15]) ^ (W[t2 - 15] >>> 3);
        var s1 = rotr(17, W[t2 - 2]) ^ rotr(19, W[t2 - 2]) ^ (W[t2 - 2] >>> 10);
        W[t2] = (W[t2 - 16] + s0 + W[t2 - 7] + s1) | 0;
      }
      var a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
      for (var r = 0; r < 64; r++) {
        var S1 = rotr(6, e) ^ rotr(11, e) ^ rotr(25, e);
        var ch = (e & f) ^ ((~e) & g);
        var temp1 = (h + S1 + ch + K[r] + W[r]) | 0;
        var S0 = rotr(2, a) ^ rotr(13, a) ^ rotr(22, a);
        var maj = (a & b) ^ (a & c) ^ (b & c);
        var temp2 = (S0 + maj) | 0;
        h = g; g = f; f = e; e = (d + temp1) | 0;
        d = c; c = b; b = a; a = (temp1 + temp2) | 0;
      }
      H[0] = (H[0] + a) | 0; H[1] = (H[1] + b) | 0; H[2] = (H[2] + c) | 0; H[3] = (H[3] + d) | 0;
      H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0; H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0;
    }
    var hex = '';
    for (var k = 0; k < 8; k++) hex += ('00000000' + (H[k] >>> 0).toString(16)).slice(-8);
    return hex;
  }

  /* ===== 6 VOLUMES · 33 CHAPTERS METADATA ===== */
  var VOLUMES = [
    { vol: 1, title: '제1권 · 병리학 총론 & 실무', chapters: [
      { id: 'ch01', name: 'Ch 01. 세포의 구조와 기능' },
      { id: 'ch02', name: 'Ch 02. 세포 손상과 적응' },
      { id: 'ch03', name: 'Ch 03. 염증과 조직 수복' },
      { id: 'ch04', name: 'Ch 04. 혈역학적 장애·혈전·쇼크' },
      { id: 'ch05', name: 'Ch 05. 유전 질환' },
      { id: 'ch06', name: 'Ch 06. 면역계 질환' },
      { id: 'ch07', name: 'Ch 07. 종양 (Neoplasia)' },
      { id: 'ch08', name: 'Ch 08. 감염성 질환' },
      { id: 'ch09', name: 'Ch 09. 환경 및 영양 질환' },
      { id: 'ch10', name: 'Ch 10. 영유아 및 소아 질환' },
      { id: 'prac', name: '실무·동결·특수염색·IHC·질관리' }
    ]},
    { vol: 2, title: '제2권 · 병리학 각론 I (심혈관~간담췌)', chapters: [
      { id: 'ch11', name: 'Ch 11. 혈관' },
      { id: 'ch12', name: 'Ch 12. 심장' },
      { id: 'ch13', name: 'Ch 13. 백혈구·림프절·비장·흉선' },
      { id: 'ch14', name: 'Ch 14. 적혈구 및 출혈성 질환' },
      { id: 'ch15', name: 'Ch 15. 폐 (호흡기)' },
      { id: 'ch16', name: 'Ch 16. 두경부' },
      { id: 'ch17', name: 'Ch 17. 위장관' },
      { id: 'ch18', name: 'Ch 18. 간 및 담도' },
      { id: 'ch19', name: 'Ch 19. 췌장' }
    ]},
    { vol: 3, title: '제3권 · 병리학 각론 II (신장~내분비)', chapters: [
      { id: 'ch20', name: 'Ch 20. 신장' },
      { id: 'ch21', name: 'Ch 21. 하부 요로계 및 남성 생식기' },
      { id: 'ch22', name: 'Ch 22. 여성 생식기' },
      { id: 'ch23', name: 'Ch 23. 유방' },
      { id: 'ch24', name: 'Ch 24. 내분비계' }
    ]},
    { vol: 4, title: '제4권 · 병리학 각론 III (피부~안구)', chapters: [
      { id: 'ch25', name: 'Ch 25. 피부' },
      { id: 'ch26', name: 'Ch 26. 뼈·관절·연부조직 종양' },
      { id: 'ch27', name: 'Ch 27. 말초신경 및 골격근' },
      { id: 'ch28', name: 'Ch 28. 중추신경계 (CNS)' },
      { id: 'ch29', name: 'Ch 29. 안구 (Eye)' }
    ]},
    { vol: 5, title: '제5권 · 세포병리학 (Cytology)', chapters: [
      { id: 'cy01', name: 'Cytology 01. 부인과 세포병리' },
      { id: 'cy02', name: 'Cytology 02. 비부인과 세포병리' }
    ]},
    { vol: 6, title: '제6권 · 법의학 (Forensic Pathology)', chapters: [
      { id: 'fo01', name: 'Forensic 01. 법의병리학 전반' }
    ]}
  ];
  var CH_MAP = {}, CH_VOL = {};
  for (var vi = 0; vi < VOLUMES.length; vi++) {
    var vObj = VOLUMES[vi];
    for (var ci = 0; ci < vObj.chapters.length; ci++) {
      var cObj = vObj.chapters[ci];
      CH_MAP[cObj.id] = cObj.name;
      CH_VOL[cObj.id] = vObj.vol;
    }
  }

  /* ===== UTILITIES & DUAL IMAGE SERIALIZATION FOR EXCLUDED ===== */
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function parseJsonSafe(raw, fallback) {
    if (!raw) return fallback;
    if (typeof raw !== 'string') return raw;
    try { return JSON.parse(raw); } catch (e) { return fallback; }
  }
  function extractDriveId(str) {
    var s = String(str || '').trim();
    if (!s) return '';
    var m1 = s.match(/\/d\/([a-zA-Z0-9_-]{15,})/);
    if (m1) return m1[1];
    var m2 = s.match(/[?&]id=([a-zA-Z0-9_-]{15,})/);
    if (m2) return m2[1];
    var m3 = s.match(/^([a-zA-Z0-9_-]{18,})$/);
    return m3 ? m3[1] : s;
  }
  function normalizeImgs(arr) {
    if (!Array.isArray(arr)) return [];
    var out = [];
    for (var i = 0; i < arr.length; i++) {
      var it = arr[i] || {};
      var id = extractDriveId(it.id || it.url || it.file || '');
      if (id) out.push({ id: id, label: String(it.label || '참고 도판') });
    }
    return out;
  }
  /* Split Excluded sheet column 7 JSON into separate { qImgs, expImgs } */
  function splitExcludedImgsPayload(rawVal) {
    var parsed = parseJsonSafe(rawVal, []);
    var qList = [], expList = [];
    if (parsed && !Array.isArray(parsed) && typeof parsed === 'object') {
      qList = normalizeImgs(parsed.qImgs || []);
      expList = normalizeImgs(parsed.expImgs || []);
      return { qImgs: qList, expImgs: expList };
    }
    if (Array.isArray(parsed)) {
      for (var i = 0; i < parsed.length; i++) {
        var it = parsed[i] || {};
        var id = extractDriveId(it.id || it.url || it.file || '');
        if (!id) continue;
        var entry = { id: id, label: String(it.label || (it.role === 'q' || it.isQ ? '문항 제시 자료' : '참조 도판')) };
        if (it.role === 'q' || it.isQ === true) qList.push(entry);
        else expList.push(entry);
      }
    }
    return { qImgs: qList, expImgs: expList };
  }
  /* Serialize Excluded { qImgs, expImgs } back into 9-column Excluded col[7] JSON array */
  function serializeExcludedImgsPayload(qImgs, expImgs) {
    var combined = [];
    var qNorm = normalizeImgs(qImgs);
    var eNorm = normalizeImgs(expImgs);
    for (var i = 0; i < qNorm.length; i++) {
      combined.push({ id: qNorm[i].id, label: qNorm[i].label || '문항 제시 자료', role: 'q' });
    }
    for (var j = 0; j < eNorm.length; j++) {
      combined.push({ id: eNorm[j].id, label: eNorm[j].label || '참조 도판' });
    }
    return JSON.stringify(combined);
  }
  function formatSec(sec) {
    var m = Math.floor(sec / 60);
    var s = sec % 60;
    return ('0' + m).slice(-2) + ':' + ('0' + s).slice(-2);
  }
  function showToast(msg) {
    var t = document.getElementById('toast');
    if (!t) return;
    t.textContent = msg;
    t.style.display = 'block';
    clearTimeout(showToast._tm);
    showToast._tm = setTimeout(function() { t.style.display = 'none'; }, 2400);
  }
  function sortById(a, b) {
    return String(a.id || '').localeCompare(String(b.id || ''));
  }

  /* ===== GOOGLE DRIVE 3-STAGE FALLBACK IMAGE RENDERER & LIGHTBOX ===== */
  window.handleDriveImgErr = function(imgEl) {
    var fid = imgEl.getAttribute('data-fid');
    var step = parseInt(imgEl.getAttribute('data-step') || '0', 10);
    if (step === 0) {
      imgEl.setAttribute('data-step', '1');
      imgEl.src = 'https://drive.google.com/thumbnail?id=' + encodeURIComponent(fid) + '&sz=w2000';
    } else if (step === 1) {
      imgEl.setAttribute('data-step', '2');
      imgEl.src = 'https://drive.google.com/uc?export=view&id=' + encodeURIComponent(fid);
    } else {
      imgEl.style.display = 'none';
      if (imgEl.nextElementSibling) imgEl.nextElementSibling.style.display = 'block';
    }
  };
  function openLightbox(fid, label) {
    var bg = document.getElementById('lbBg');
    var im = document.getElementById('lbImg');
    var tt = document.getElementById('lbTitle');
    if (!bg || !im) return;
    tt.textContent = '🔍 ' + (label || '원본 도판 확대');
    im.style.display = 'block';
    im.setAttribute('data-fid', fid);
    im.setAttribute('data-step', '0');
    const shown=Array.from(document.querySelectorAll('img[data-study-plate]')).find(el=>el.dataset.fid===fid);
    if(shown?.naturalWidth)im.src=shown.src;
    else if(shown)mountStudyPlate(im,fid);
    else im.src = 'https://lh3.googleusercontent.com/d/' + encodeURIComponent(fid) + '=w2000';
    bg.classList.add('show');
  }
  function closeLightbox() {
    var bg = document.getElementById('lbBg');
    if (bg) bg.classList.remove('show');
  }
  const studyPlates=new Map();
  function mountStudyPlate(el,fid){
    const fail=()=>{el.style.display='none';if(el.nextElementSibling)el.nextElementSibling.style.display='block';};
    let request=studyPlates.get(fid);
    if(!request){
      const image=new Image();
      image.referrerPolicy='no-referrer';
      request=new Promise((resolve,reject)=>{
        image.onload=()=>resolve(image.src);
        loadDriveImage(image,fid,{id:fid},reject).catch(reject);
      });
      studyPlates.set(fid,request);
      if(studyPlates.size>6)studyPlates.delete(studyPlates.keys().next().value);
    }
    request.then(src=>{if(el.dataset.fid===fid)el.src=src;},()=>{
      studyPlates.delete(fid);if(el.dataset.fid===fid)fail();
    });
  }
  function mountStudyPlates(){
    for(const el of document.querySelectorAll('img[data-study-plate="pending"]')){
      el.dataset.studyPlate='loading';
      mountStudyPlate(el,el.dataset.fid);
    }
  }
  function renderImgsHtml(imgs, titlePrefix, fromStudy=false) {
    var list = normalizeImgs(imgs);
    if (!list.length) return '';
    if(fromStudy)queueMicrotask(mountStudyPlates);
    var html = '';
    for (var i = 0; i < list.length; i++) {
      var fid = list[i].id;
      var lbl = list[i].label || (titlePrefix || '원본 도판');
      var u1 = 'https://lh3.googleusercontent.com/d/' + encodeURIComponent(fid) + '=w2000';
      html += '<div class="plate-card">' +
        '<div class="plate-hd"><span>🖼️ ' + esc(lbl) + '</span>' +
        '<div class="row">' +
          '<button type="button" class="sbtn" style="padding:2px 7px;font-size:11px;" data-zoom-fid="' + esc(fid) + '" data-zoom-lbl="' + esc(lbl) + '">🔍 확대</button>' +
        '</div></div>' +
        '<div class="plate-body">' +
        '<img class="plate-img" referrerpolicy="no-referrer" data-zoom-fid="' + esc(fid) + '" data-zoom-lbl="' + esc(lbl) + '" data-fid="' + esc(fid) + '" data-step="0" alt="' + esc(lbl) + '" ' + (fromStudy?'data-study-plate="pending"':'src="' + esc(u1) + '" onerror="window.handleDriveImgErr(this)"') + '>' +
        '<div style="display:none;padding:12px;color:#be123c;font-size:12px;font-weight:700;">도판을 불러오지 못했습니다. 잠시 후 확대 버튼으로 다시 시도해 주세요.</div>' +
        '</div></div>';
    }
    return html;
  }

  /* ===== APPLICATION STATE ===== */

  var examTimerId = null;
  var state = {
    dbStatus: 'loading',
    dbMsg: '구글 시트 문제은행 불러오는 중...',
    tab: 'quiz',         // quiz | notes | excluded
    notesSub: 'wrong',   // wrong | bm | stats
    openVols: { 1: true, 2: false, 3: false, 4: false, 5: false, 6: false },
    selChs: {},
    mode: null,          // selected explicitly on the setup screen
    studyView: 'card',   // card | list
    studyHideAns: true, // false: 정답·해설 항상 펼치기 | true: 정답·해설 가리기(클릭해 확인)
    studyRevealed: {},   // { [qid]: true } when studyHideAns === true
    srcFilter: 'all',    // all | unsolved | wrong | bm | recent5 | photo
    hideOutdated: true,
    preventDup: true,
    qCount: '30',
    shuffleQ: false,
    shuffleOpt: false,
    session: null,       // active quiz/study session
    user: null,          // { id, nickname, pwHash }
    adminToken: '',
    syncState: '오프라인 (기기 저장)',
    uData: { wrongNotes: {}, bookmarks: [], solved: {}, studyRead:{}, modeHistory:{}, adminQbApiUrl: DEFAULT_ADMIN_QB_API_URL, localOverrides: {} },
    ed: null             // active admin editor draft
  };

  function clearQuizSelection() {
    state.selChs = {};
    state.mode = null;
  }

  function isAdmin() {
    return !!(state.user && state.user.id.toLowerCase() === 'admin' && state.adminToken);
  }
  function getActiveAdminQbUrl() {
    var u = String((state.uData && state.uData.adminQbApiUrl) || safeGet('path_cbt_admin_qb_url') || '').trim();
    return u || DEFAULT_ADMIN_QB_API_URL;
  }

/* The two applications use different legacy code verifiers. Pair the browser
   access gates only. Profile tokens, credentials and learning data stay separate. */
const portalGate = (() => {
  const ownKey = 'path_cbt_gate_v1', peerKey = 'robbins_gate_token_v3';
  const ownVerifier = GATE_HASH, digest = sha256;
  const accessKey = 'pathology_portal_device_v1', tabKey = 'pathology_portal_tab_v1';
  const revKey = 'pathology_portal_lock_v1';
  const pairTag = 'f510c7e1ff4e10962bd124a7a566ddd804524d304cab5567efc1d106ac6ba50a';
  let access = '', lastRevision = '', connected = false;
  function storage(tab){
    try{return tab ? sessionStorage : localStorage;}catch(_){return null;}
  }
  function read(k,tab=false){
    try{return storage(tab)?.getItem(k)||'';}catch(_){return '';}
  }
  function write(k,value,tab=false){
    try{
      const db=storage(tab);if(!db)return false;
      db.setItem(k,value);return db.getItem(k)===value;
    }catch(_){return false;}
  }
  function remove(k,tab=false){
    try{storage(tab)?.removeItem(k);}catch(_){}
  }
  function validLegacy(tab){
    if(read(ownKey,tab)===ownVerifier)return true;
    const other=read(peerKey,tab);
    return /^[0-9a-f]{64}$/.test(other) &&
      digest('pathology-portals/v1|'+[other,ownVerifier].sort().join('|'))===pairTag;
  }
  function removeOld(tab){
    remove(ownKey,tab);remove(peerKey,tab);
  }
  function check(){
    const revision=read(revKey);
    if(read(accessKey)===pairTag)return 'device';
    if(validLegacy(false)){
      if(write(accessKey,pairTag))removeOld(false);
      return 'device';
    }
    const token=read(tabKey,true);
    if(token===pairTag+'|'+revision)return 'tab';
    if(token)remove(tabKey,true);
    if(!revision && validLegacy(true)){
      if(write(tabKey,pairTag+'|'+revision,true))removeOld(true);
      return 'tab';
    }
    return '';
  }
  function setAccess(mode){
    access=mode;
    lastRevision=read(revKey);
    const root=document.documentElement;
    if(root && root.dataset){
      if(mode)delete root.dataset.portalLocked;
      else root.dataset.portalLocked='1';
    }
    const field=document.getElementById('gateInput');
    if(field){field.value='';field.type='password';}
    const eye=document.getElementById('gateEyeBtn');if(eye)eye.textContent='표시';
    if(!mode){
      const panel=document.getElementById('readingSettings');
      if(panel && panel.open && typeof panel.close==='function')panel.close();
      if(panel && panel.classList && panel.classList.contains('rs-fallback')){
        panel.removeAttribute('open');panel.classList.remove('rs-fallback');
      }
      const problem=document.getElementById('gateErr');
      if(problem){problem.style.display='none';}
    }
    const link=document.getElementById('portalLink');
    if(link)link.target=mode==='device'?'_blank':'_self';
  }
  function grant(remember){
    // Called only by this app's existing successful code check.
    removeOld(true);remove(tabKey,true);
    if(remember && write(accessKey,pairTag)){
      removeOld(false);
      setAccess('device');return;
    }
    remove(accessKey);removeOld(false);
    const ok=write(tabKey,pairTag+'|'+read(revKey),true);
    setAccess(ok?'tab':'page');
  }
  function lock(remote){
    removeOld(true);remove(tabKey,true);
    if(!remote){
      removeOld(false);remove(accessKey);
      // This is a revocation signal, never an access credential.
      write(revKey,Date.now().toString(36)+'-'+Math.random().toString(36).slice(2));
    }
    setAccess('');
  }
  function reconcile(){
    const mode=check();
    if(!mode){
      if(access && (access!=='page'||lastRevision!==read(revKey))) { lockApp(true); }
      return;
    }
    if(mode!==access){
      const locked=!access;
      setAccess(mode);
      if(locked){ unlockApp(); }
    }
  }
  function connect(){
    if(connected)return !!access;
    connected=true;
    setAccess(check());
    window.addEventListener('storage',e=>{
      if(e.key===null || [accessKey,ownKey,peerKey,revKey].includes(e.key))reconcile();
    });
    window.addEventListener('pageshow',reconcile);
    document.addEventListener('visibilitychange',()=>{
      if(document.visibilityState==='visible')reconcile();
    });
    // A non-remembered session follows the current tab, including paragraph links.
    document.addEventListener('click',e=>{
      if(!access||access==='device')return;
      const a=e.target?.closest?.('a[href]');
      if(!a)return;
      try{
        const addr=new URL(a.href,window.location.href);
        if(addr.origin===window.location.origin &&
          /^\/(?:pathology-cbt|robbins-study)\/(?:index\.html)?$/.test(addr.pathname)){
          a.target='_self';
        }
      }catch(_){}
    },true);
    return !!access;
  }
  return {grant,lock,connect,temporary:()=>access!=='device'};
})();

  /* ===== GATE LOGIC ===== */
  window.toggleGateEye = function() {
    var inp = document.getElementById('gateInput');
    var btn = document.getElementById('gateEyeBtn');
    if (!inp) return;
    if (inp.type === 'password') { inp.type = 'text'; btn.textContent = '숨김'; }
    else { inp.type = 'password'; btn.textContent = '표시'; }
  };
  window.handleGateSubmit = function(ev) {
    if (ev && ev.preventDefault) ev.preventDefault();
    var inp = document.getElementById('gateInput');
    var keep = document.getElementById('gateKeepChk');
    var err = document.getElementById('gateErr');
    var val = (inp ? inp.value : '').trim();
    if (sha256(val) === GATE_HASH) {
      if (err) err.style.display = 'none';
      portalGate.grant(!!(keep && keep.checked));
      if (inp) inp.value = '';
      unlockApp();
    } else {
      if (err) err.style.display = 'block';
    }
    return false;
  };
  function stopExamTimer() {
    if (examTimerId) { clearInterval(examTimerId); examTimerId = null; }
  }
  function startExamTimer() {
    stopExamTimer();
    examTimerId = setInterval(function() {
      if (!state.session || state.session.mode !== 'exam' || state.session.submitted) {
        stopExamTimer();
        return;
      }
      state.session.elapsedSec = (state.session.elapsedSec || 0) + 1;
      if (state.session.elapsedSec%5===0) resumeKeep('clock');
      var el = document.getElementById('examTimerVal');
      if (el) el.textContent = '⏱ ' + formatSec(state.session.elapsedSec);
    }, 1000);
  }
  function lockApp(remote) {
 modeDropLocal();
 questionReports.clearSession();
 if(document.getElementById('srDialog')?.open)srWorkspace.close();
    resumeFlush();state.session=null;clearQuizSelection();
    stopExamTimer();
    portalGate.lock(remote===true);
    document.getElementById('mainApp').style.display = 'none';
    document.getElementById('gateScreen').style.display = 'flex';
  }
  function unlockApp() {
    if(!state.user)resumeLocalGuest();
    document.getElementById('gateScreen').style.display = 'none';
    document.getElementById('mainApp').style.display = 'block';
    restoreSavedUser();
    loadQuestionBank();
    renderAll();
    xpInit();
  }


  /* ===== RENDERING: HEADER & STATUS BAR ===== */
// A date has no time zone. Use the local calendar day and UTC day ordinals for subtraction.
const examDay = (() => {
 const el = id => document.getElementById(id);
 const field = el('ddExamDate'), clear = el('ddRemove'), panel = el('readingSettings');
 const scratch = new Map();
 let clock=null, editorKey=null, returnButton=null;
 function key(){
  const user=state.user;
  return 'pathology_exam_date_v1:'+(user?.id?'user:'+String(user.id):'guest');
 }
 function valid(value){
  if(typeof value!=='string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000'))return false;
  const day=new Date(value+'T00:00:00Z');
  return Number.isFinite(+day) && day.toISOString().slice(0,10)===value;
 }
 function read(k){
  let val=scratch.get(k);
  if(val===undefined)try{val=localStorage.getItem(k);}catch(_){}
  return valid(val)?val:'';
 }
 function count(value){
  const now=new Date();
  const diff=(Date.parse(value+'T00:00:00Z')-Date.UTC(now.getFullYear(),now.getMonth(),now.getDate()))/86400000;
  return diff===0?'D-day':diff>0?'D-'+diff:'D+'+(-diff);
 }
 function title(value){
  return value?'시험일 '+value.replace(/-/g,'. ')+' · '+count(value)+' · 변경':'시험일 설정';
 }
 function control(){
  const value=read(key()), hint=title(value);
  return '<button type="button" id="ddOpen" aria-controls="readingSettings" aria-haspopup="dialog" title="'+hint+'" aria-label="'+hint+'">'+
   '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="1"/><path d="M7 3v4m10-4v4M3 10h18m-12 5 2 2 4-4"/></svg>'+
   '<span id="ddBadge">'+(value?count(value):'D-day 설정')+'</span></button>';
 }
 function note(message,warn){
  const box=el('ddHint');
  if(box){box.textContent=message;box.classList?.toggle('dd-alert',!!warn);}
 }
 function refresh(force=false){
  const k=key(), value=read(k), label=value?count(value):'';
  const badge=el('ddBadge'), button=el('ddOpen');
  if(badge)badge.textContent=label||'D-day 설정';
  if(button){button.title=title(value);button.setAttribute?.('aria-label',button.title);}
  if(!field||!clear)return;
  const newEditor=editorKey!==k;
  editorKey=k;
  if(force||newEditor||document.activeElement!==field)field.value=value;
  clear.disabled=!value;
  if(el('ddCount'))el('ddCount').textContent=label||'D-day 미설정';
  if(scratch.has(k))note('저장 공간이 제한되어 이 화면에서만 적용됩니다.',true);
  else note(value?(k==='pathology_exam_date_v1:guest'?'이 브라우저에서 두 사이트의 비로그인 화면에 표시됩니다.':'이 브라우저에서 같은 계정으로 두 사이트에 표시됩니다.'):'시험일을 선택하면 홈에 남은 일수가 표시됩니다.',false);
 }
 function save(val){
  const k=key();
  if(k!==editorKey){refresh(true);return;}
  if(val!==''&&!valid(val)){note('올바른 시험일을 선택해 주세요.',true);return;}
  try{
   if(val)localStorage.setItem(k,val);else localStorage.removeItem(k);
   scratch.delete(k);
  }catch(_){scratch.set(k,val);}
  refresh(true);
 }
 // Schedule calendar rollover, including local days shorter or longer than 24 hours.
 function tick(){
  clearTimeout(clock);
  refresh();
  const now=new Date(), next=new Date(now);
  next.setHours(24,0,0,0);
  clock=setTimeout(tick,Math.max(500,next-now+100));
 }
 if(field && clear && panel){
  field.addEventListener('change',()=>{
   if(field.validity?.badInput){note('연도와 월, 일을 모두 입력해 주세요.',true);return;}
   save(field.value);
  });
  clear.addEventListener('click',()=>{save('');field.focus({preventScroll:true});});
  el('btnReadingSettings')?.addEventListener('click',()=>refresh(true));
  document.addEventListener('click',ev=>{
   const trigger=ev.target?.closest?.('#ddOpen');
   if(!trigger)return;
   returnButton=trigger;
   el('btnReadingSettings')?.click();
   if(panel.open||panel.hasAttribute?.('open')){
    field.focus({preventScroll:true});
    panel.scrollTop=panel.scrollHeight;
   }
  });
  panel.addEventListener('close',()=>{
   const target=returnButton;
   returnButton=null;
   if(target)Promise.resolve().then(()=>{if(target.isConnected)target.focus({preventScroll:true});});
  });
  window.addEventListener('storage',ev=>{
   const k=key();
   if(ev.key===k||ev.key===null){scratch.delete(k);refresh(true);}
  });
  window.addEventListener('pageshow',tick);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)tick();});
  tick();
 }
 return {control};
})();

  function renderHeader() {
    var nav = document.getElementById('navTabs');
    var acct = document.getElementById('acctBar');
    var sb = document.getElementById('dbStatusBar');
    if (!nav || !acct || !sb) return;
    var wCnt = Object.keys(state.uData.wrongNotes || {}).length;
    var bCnt = (state.uData.bookmarks || []).length;

    nav.innerHTML =
      '<button type="button" class="tab-btn ' + (state.tab === 'quiz' ? 'on' : '') + '" onclick="app.setTab(\'quiz\')">단원 선택 &amp; 문제풀이</button>' +
      '<button type="button" class="tab-btn ' + (state.tab === 'notes' ? 'on' : '') + '" onclick="app.setTab(\'notes\')">오답노트 &amp; 관심문항 (' + wCnt + '/' + bCnt + ')</button>';

    var admHtml = '';
    if (isAdmin()) {
      admHtml =
        '<span class="bdg b-adm">🛠️ ADMIN</span>' +
        '<button type="button" class="sbtn adm" data-qr-inbox>문항 신고함</button>' +
        '<button type="button" class="sbtn adm" onclick="app.openEditor(null)">+ 새 문항</button>' +
        '<button type="button" class="sbtn adm" onclick="app.modeTools()">단원 자료 관리</button>' +
        '<button type="button" class="sbtn adm" onclick="app.openAdminServerModal()">⚙️ 편집서버 설정</button>';
    }
    var userBtn = state.user
      ? '<button type="button" class="sbtn au-online" onclick="app.openAuthModal()">' + esc(state.user.nickname) + ' (@' + esc(state.user.id) + ')</button>'
      : '<button type="button" class="sbtn on" onclick="app.openAuthModal()">👤 로그인 · 회원가입</button>';

    acct.innerHTML = admHtml + userBtn +
      '<button type="button" class="sbtn" onclick="app.lockGate()" title="두 사이트 잠금" aria-label="두 사이트 잠금">🔒 잠금</button>';

    var dbColor = state.dbStatus === 'ok' ? '#059669' : (state.dbStatus === 'error' ? '#be123c' : '#4f46e5');
    sb.innerHTML =
      '<div class="row">' + (state.dbMsg ? '<span role="status" style="font-weight:800;color:' + dbColor + ';">' + esc(state.dbMsg) + '</span>' : '') +
      '<button type="button" class="sbtn" style="padding:2px 7px;font-size:11px;" onclick="app.reloadDb()">🔄 새로고침</button></div>' +
      '<div style="color:#64748b;font-weight:700;">' + esc(state.syncState) + '</div>';
  }


  /* ===== MODALS: AUTH, SUBMIT CONFIRM, ADMIN SERVER, ADMIN DUAL-POOL EDITOR ===== */
// Account dialog. A cancelled request cannot replace a newer login.
var accountJob=null, accountBannerTimer=null, accountReturn=null;
function accountEl(id){return document.getElementById(id)}
function accountFeedback(text){
 const f=accountEl('auMsg');
 if(f)f.textContent=text||'';
}
function accountClearNotice(){
 clearTimeout(accountBannerTimer);
 const n=accountEl('accountNotice');
 if(n){n.hidden=true;accountEl('auWelcome').textContent='';}
}
function accountWelcome(name,mode){
 const n=accountEl('accountNotice');
 if(!n)return;
 accountClearNotice();
 accountEl('auNoticeTitle').textContent=mode==='register'?'회원가입 및 로그인 완료':'로그인 완료';
 n.hidden=false;
 accountEl('auWelcome').textContent=String(name||'사용자')+'님, 반갑습니다.';
 accountBannerTimer=setTimeout(accountClearNotice,3800);
}
function accountMask(reset){
 const input=accountEl('authPw')||accountEl('auPw'),toggle=accountEl('auEye');
 if(!input)return;
 const visible=!reset && input.type==='password';
 input.type=visible?'text':'password';
 if(toggle){
  toggle.textContent=visible?'숨기기':'표시';
  toggle.setAttribute('aria-pressed',String(visible));
  toggle.setAttribute('aria-label',visible?'비밀번호 숨기기':'비밀번호 표시');
 }
}
function accountModeLabel(mode){return mode==='register'?'회원가입 완료':'로그인'}
function accountWait(mode,on){
 const f=accountEl('auForm'),b=accountEl('btnSubmitAuth');
 if(f){
  f.setAttribute('aria-busy',String(on));
  for(const input of f.querySelectorAll('input'))input.readOnly=on;
  for(const btn of f.querySelectorAll('button'))btn.disabled=on;
 }
 for(const id of ['mTabMyAcct','mTabSwitch','auBack']){
  const btn=accountEl(id);if(btn)btn.disabled=on;
 }
 if(b){b.disabled=on;b.textContent=on?(mode==='register'?'가입 처리 중…':'로그인 중…'):accountModeLabel(mode)}
}
function accountBegin(mode){
 const job={mode:mode};
 accountJob=job;accountMask(true);accountWait(mode,true);accountFeedback('');
 job.slow=setTimeout(()=>{
  if(accountJob===job)accountFeedback('서버 응답을 기다리고 있습니다. 연결 상태를 확인해 주세요.');
 },10000);
 return job;
}
function accountFinish(job,message){
 if(!job||job!==accountJob)return;
 clearTimeout(job.slow);accountJob=null;
 accountWait(job.mode,false);accountFeedback(message||'');
}
function accountFocus(first){
 const dialog=accountEl('auDialog');
 if(!dialog)return;
 const pane=dialog.parentElement;
 if(pane&&pane.id==='modalBox')pane.scrollTop=0;
 dialog.scrollTop=0;
 if(first)accountReturn=document.activeElement;
 const head=accountEl('auHeading');
 if(head)head.focus({preventScroll:true});
}
function accountBlur(){
 const a=document.activeElement;
 if(a&&accountEl('auDialog')?.contains(a))a.blur();
}
function accountRestore(){
 const prev=accountReturn;accountReturn=null;
 if(prev?.isConnected&&prev.getClientRects?.().length)prev.focus({preventScroll:true});
}
document.addEventListener('keydown',function accountKeys(e){
 if(document.getElementById('qrDialog')?.open)return;
 const dialog=accountEl('auDialog');
 if(!dialog||!dialog.getClientRects?.().length)return;
 if(e.key==='Escape'&&!e.isComposing){
  e.stopPropagation();e.preventDefault();accountEl('auClose').click();return;
 }
 if(e.key!=='Tab')return;
 const nodes=[...dialog.querySelectorAll('button:not(:disabled),input:not(:disabled),summary,a[href],select')].filter(el=>el.getClientRects().length);
 const focus=document.activeElement;
 const first=nodes[0],last=nodes[nodes.length-1];
 if(!first)return;
 if(e.shiftKey&&(focus===first||!nodes.includes(focus))){e.preventDefault();last.focus()}
 else if(!e.shiftKey&&(focus===last||!nodes.includes(focus))){e.preventDefault();first.focus()}
},true);
  function openModal(html, isWide) {
    var bg = document.getElementById('modalBg');
    var box = document.getElementById('modalBox');
    if(box.querySelector?.('#auDialog')&&!html.includes('id="auDialog"'))closeModal();
    box.className = 'modal-box' + (isWide ? ' wide' : '');
    box.innerHTML = html;
    bg.classList.add('show');
  }
  function closeModal() {
    const box=accountEl('modalBox');
    const auth=box.querySelector?.('#auDialog')||accountJob;
    if(auth){accountBlur();accountFinish(accountJob);}
    document.getElementById('modalBg').classList.remove('show');
    if(auth){box.innerHTML='';accountRestore();}
  }

  function openAuthModal(mode) {
    if(accountJob)return;
    const prior=accountEl('modalBox').querySelector?.('#auDialog');
    const prev=prior?.querySelector('#auId')?.value||'';
    const mine=state.user&&!mode, reg=mode==='register';
    let html="<div class=\"account-dialog\" id=\"auDialog\" role=\"dialog\" aria-modal=\"true\" aria-labelledby=\"auHeading\">\n <div class=\"au-head\"><span class=\"au-mark\"><svg viewBox=\"0 0 24 24\" width=\"21\" height=\"21\" fill=\"none\" stroke=\"currentColor\" stroke-linecap=\"round\" stroke-linejoin=\"round\" stroke-width=\"1.8\" aria-hidden=\"true\"><rect x=\"8\" y=\"2\" width=\"8\" height=\"4\" rx=\"1\"/><path d=\"M8 4H5a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V5a1 1 0 0 0-1-1h-3M7.5 11l1.2 1.3 2.2-2.6M13 11h3.5M7.5 16l1.2 1.3 2.2-2.6M13 16h3.5\"/></svg></span><span class=\"au-name\">병리과 전문의시험 문제은행</span>\n <button class=\"au-close\" id=\"auClose\" aria-label=\"닫기\" type=\"button\" onclick=\"app.closeModal()\"><svg viewBox=\"0 0 24 24\" width=\"21\" height=\"21\" fill=\"none\" stroke=\"currentColor\" stroke-linecap=\"round\" stroke-linejoin=\"round\" stroke-width=\"1.8\" aria-hidden=\"true\"><path d=\"m6 6 12 12M18 6 6 18\"/></svg></button></div>\n <h2 id=\"auHeading\" tabindex=\"-1\">로그인</h2>\n";
    if(mine){
      html+='<div class="au-profile"><strong>'+esc(state.user.nickname||state.user.id)+'</strong> <span class="au-id">@'+esc(state.user.id)+'</span> '+(isAdmin()?'<span class="bdg b-adm">ADMIN</span>':'')+
        '<small>풀이 완료 '+Object.keys(state.uData.solved).length+'문항 · 오답 '+Object.keys(state.uData.wrongNotes).length+'문항 · 관심 '+state.uData.bookmarks.length+'문항</small>'+
        '<div class="au-note">'+esc(state.syncState||'동기화 상태 확인 중')+'</div></div>'+
        '<div class="row" style="justify-content:space-between;flex-wrap:wrap"><button type="button" class="au-back" onclick="app.openAuthModal(\'login\')">다른 계정으로 로그인</button>'+
        (isAdmin()?'<button type="button" class="sbtn adm" data-qr-inbox>문항 신고함</button>':'')+
        '<button type="button" class="sbtn err" onclick="app.logout()">로그아웃</button></div>'+
        '<details class="au-tools"><summary>학습기록 백업</summary><div class="row">'+
        '<button type="button" class="sbtn" onclick="app.exportStudyJson()">JSON 내보내기</button>'+
        '<button type="button" class="sbtn" onclick="document.getElementById(\'auImport\').click()">JSON 불러오기</button>'+
        '<input id="auImport" type="file" accept=".json,application/json" hidden onchange="app.importStudyJson(this)"></div></details>';
    }else{
      html+=reg?"<p class=\"au-copy\">병리 학습사이트와 같은 계정을 사용합니다.</p>\n <form id=\"auForm\" aria-busy=\"false\" onsubmit=\"event.preventDefault();app.submitAuth('register')\" novalidate>\n <div class=\"au-modes auth-tabs\" role=\"group\" aria-label=\"계정 메뉴\"><button type=\"button\" id=\"tabLogin\" class=\"auth-tab\" aria-pressed=\"false\" onclick=\"app.openAuthModal('login')\">로그인</button><button type=\"button\" id=\"tabRegister\" class=\"auth-tab active\" aria-pressed=\"true\" onclick=\"app.openAuthModal('register')\">회원가입</button></div>\n <div class=\"au-field\"><label for=\"auId\">아이디 <span>2자 이상</span></label><input class=\"txt-in\" id=\"auId\" type=\"text\" placeholder=\"아이디 입력\" autocomplete=\"username\" autocapitalize=\"none\" autocorrect=\"off\" spellcheck=\"false\" aria-describedby=\"auMsg\" required></div>\n <div class=\"au-field\"><label for=\"auPw\">비밀번호</label><div class=\"au-input-wrap\"><input class=\"txt-in\" id=\"auPw\" type=\"password\" placeholder=\"비밀번호 입력\" autocomplete=\"new-password\" aria-describedby=\"auMsg\" required><button type=\"button\" onclick=\"app.accountMask(false)\" id=\"auEye\" aria-pressed=\"false\" aria-label=\"비밀번호 표시\">표시</button></div></div>\n <div class=\"au-field\" id=\"nickWrap\"><label for=\"auNick\">닉네임 <span>선택</span></label><input class=\"txt-in\" id=\"auNick\" type=\"text\" placeholder=\"화면에 표시할 이름\" autocomplete=\"nickname\"></div>\n <div id=\"auMsg\" role=\"status\" aria-live=\"polite\" aria-atomic=\"true\"></div>\n <button class=\"cta-btn\" type=\"submit\" id=\"btnSubmitAuth\">회원가입 완료</button>\n </form>\n <div class=\"au-note\"><svg viewBox=\"0 0 24 24\" width=\"16\" height=\"16\" fill=\"none\" stroke=\"currentColor\" stroke-linecap=\"round\" stroke-linejoin=\"round\" stroke-width=\"1.8\" aria-hidden=\"true\"><path d=\"M20.5 11a8.5 8.5 0 0 0-14.3-5L3.5 9m0-5v5h5M3.5 13a8.5 8.5 0 0 0 14.3 5l2.7-3m0 5v-5h-5\"/></svg><span>풀이 기록과 오답노트를 기기 간에 동기화합니다.</span></div>":"<p class=\"au-copy\">병리 학습사이트와 같은 계정을 사용합니다.</p>\n <form id=\"auForm\" aria-busy=\"false\" onsubmit=\"event.preventDefault();app.submitAuth('login')\" novalidate>\n <div class=\"au-modes auth-tabs\" role=\"group\" aria-label=\"계정 메뉴\"><button type=\"button\" id=\"tabLogin\" class=\"auth-tab active\" aria-pressed=\"true\" onclick=\"app.openAuthModal('login')\">로그인</button><button type=\"button\" id=\"tabRegister\" class=\"auth-tab\" aria-pressed=\"false\" onclick=\"app.openAuthModal('register')\">회원가입</button></div>\n <div class=\"au-field\"><label for=\"auId\">아이디 <span>2자 이상</span></label><input class=\"txt-in\" id=\"auId\" type=\"text\" placeholder=\"아이디 입력\" autocomplete=\"username\" autocapitalize=\"none\" autocorrect=\"off\" spellcheck=\"false\" aria-describedby=\"auMsg\" required></div>\n <div class=\"au-field\"><label for=\"auPw\">비밀번호</label><div class=\"au-input-wrap\"><input class=\"txt-in\" id=\"auPw\" type=\"password\" placeholder=\"비밀번호 입력\" autocomplete=\"current-password\" aria-describedby=\"auMsg\" required><button type=\"button\" onclick=\"app.accountMask(false)\" id=\"auEye\" aria-pressed=\"false\" aria-label=\"비밀번호 표시\">표시</button></div></div>\n \n <div id=\"auMsg\" role=\"status\" aria-live=\"polite\" aria-atomic=\"true\"></div>\n <button class=\"cta-btn\" type=\"submit\" id=\"btnSubmitAuth\">로그인</button>\n </form>\n <div class=\"au-note\"><svg viewBox=\"0 0 24 24\" width=\"16\" height=\"16\" fill=\"none\" stroke=\"currentColor\" stroke-linecap=\"round\" stroke-linejoin=\"round\" stroke-width=\"1.8\" aria-hidden=\"true\"><path d=\"M20.5 11a8.5 8.5 0 0 0-14.3-5L3.5 9m0-5v5h5M3.5 13a8.5 8.5 0 0 0 14.3 5l2.7-3m0 5v-5h-5\"/></svg><span>풀이 기록과 오답노트를 기기 간에 동기화합니다.</span></div>";
      if(state.user)html+='<button type="button" id="auBack" class="au-back" onclick="app.openAuthModal()">내 계정으로 돌아가기</button>';
    }
    openModal(html+'</div>',false);
    accountEl('auHeading').textContent=mine?'내 계정':reg?'회원가입':state.user?'다른 계정으로 로그인':'로그인';
    if(!mine)accountEl('auId').value=prev;
    accountFocus(!prior);
  }

  function submitAuth(mode) {
    if(accountJob||!accountEl('auPw'))return;
    var ticket=nextAuthToken(), job=null;
    function authCall(payload,done){
      if(!job)job=accountBegin(mode);
      function failure(){
        if(job===accountJob)accountFinish(job,'계정 정보를 확인하지 못했습니다. 다시 시도해 주세요.');
        else if(state.user&&state.user.id===uid)showToast('학습기록을 다시 확인해 주세요.');
      }
      try{
        callSyncServer(payload,function(r){
          if(job!==accountJob)return;
          if(ticket!==resumeAuthToken){accountFinish(job,'계정이 변경되었습니다. 다시 시도해 주세요.');return;}
          try{done(r)}catch(e){failure()}
        });
      }catch(e){failure();}
    }

    var uid = (document.getElementById('auId').value || '').trim();
    var pw = (document.getElementById('auPw').value || '');
    var nickEl = document.getElementById('auNick');
    var nick = nickEl ? (nickEl.value || '').trim() : uid;
    var msg = document.getElementById('auMsg');
    if (uid.length < 2 || !pw) { msg.textContent = '아이디(2자 이상)와 비밀번호를 입력해 주세요.'; return; }

    if (uid.toLowerCase() === 'admin') {
      var inputHash = sha256(pw);
      if (inputHash !== ADMIN_PW_HASH) {
        msg.textContent = (mode === 'register')
          ? 'admin 아이디는 예약된 관리자 전용 계정입니다.'
          : '관리자 비밀번호가 일치하지 않습니다.';
        return;
      }
      var derivedToken = sha256('PATH_CBT_ADMIN_V1:' + pw);
      var initAdminData = normalizeUserData(parseJsonSafe(safeGet('path_cbt_udata_admin'), defaultUserData()));
      msg.textContent = '관리자 인증 확인됨. 클라우드 계정 확인 및 자동 연결 중...';

      authCall({ action: 'login', userId: 'admin', pwHash: inputHash }, function(res) {
        if (res && res.ok) {
          var admNick = (res.user && res.user.nickname) ? res.user.nickname : '관리자';
          finalizeLogin('admin', admNick, inputHash, derivedToken, res.data || initAdminData);
          return;
        }
        authCall({
          action: 'register',
          userId: 'admin',
          pwHash: inputHash,
          nickname: '관리자',
          data: initAdminData
        }, function(regRes) {
          if (regRes && regRes.ok) {
            var regNick = (regRes.user && regRes.user.nickname) ? regRes.user.nickname : '관리자';
            finalizeLogin('admin', regNick, inputHash, derivedToken, regRes.data || initAdminData);
          } else {
            finalizeLogin('admin','관리자',inputHash,derivedToken,null);
            state.syncState='기기 저장 · 클라우드 연결 대기';
            renderHeader();
          }
        });
      });
      return;
    }

    var pwHash = sha256(pw);
    msg.textContent = '서버 통신 중...';
    authCall({ action: mode, userId: uid, pwHash: pwHash, nickname: nick || uid, data: mode==='register'?defaultUserData():undefined }, function(res) {
      if (!res || !res.ok) {
        accountFinish(job,(res && res.error) ? res.error : '인증에 실패했습니다. 아이디와 비밀번호를 확인해 주세요.');
        return;
      }
      if(!res.user||!res.user.id){accountFinish(job,'로그인한 계정을 확인할 수 없습니다. 다시 시도해 주세요.');return;}
      finalizeLogin(res.user.id, res.user.nickname, pwHash, '', res.data);
    });
  }

  function finalizeLogin(id, nickname, pwHash, admTok, cloudData) {
    const loginMode=accountJob?.mode;
    resumeUseAccount({id:id,nickname:nickname||id,pwHash:pwHash,adminToken:admTok||''},cloudData);
    state.adminToken = admTok || '';
    safeSet('path_cbt_active_user', JSON.stringify(state.user));
    closeModal();accountWelcome(nickname||id,loginMode);
    if(state.dbStatus==='ok')srCacheBoard(RAW_QUESTIONS);
    saveLocalUserCache();
    rebuildWithOverrides();
    state.syncState = resumeDirty?'기기에 저장 · 동기화 중':'클라우드 동기화됨';
    renderAll();
  }

  function openSubmitConfirm() {
    var ses = state.session;
    if (!ses) return;
    if(ses.mode!=='exam'||ses.prior||ses.submitted)return;
    const missing=modeRequired(ses);
    var pending = [];
    for (var i = 0; i < ses.items.length; i++) {
      var it = ses.items[i];
      var qObj = modeItem(it);
      if (it.flagged || (qObj && !isSelectionComplete(it, qObj))) pending.push(i);
    }
    var btns = '';
    for (var j = 0; j < pending.length; j++) {
      var pIdx = pending[j];
      btns += '<button type="button" class="sbtn" style="background:#fef3c7;border-color:#f59e0b;color:#92400e;" ' +
        'onclick="app.closeModal();app.moveIdx(' + pIdx + ')">' + (pIdx + 1) + '번 ★</button>';
    }
    openModal(
      '<div class="card-hd"><span style="font-weight:900;">🏁 실전 모의고사 최종 제출 확인</span>' +
      '<button type="button" class="sbtn" onclick="app.closeModal()">✕</button></div>' +
      '<div class="pad stack">' +
        (pending.length
          ? '<div style="font-weight:800;color:#92400e;">미표기 또는 보류(★) 문항이 ' + pending.length + '개 있습니다. 번호를 누르면 해당 문항으로 즉시 이동합니다.</div><div class="row">' + btns + '</div>'
          : '<div style="font-weight:800;color:#059669;">모든 문항 답안 표기가 완료되었습니다!</div>') +
        '<div class="row" style="justify-content:flex-end;margin-top:8px;">' +
          '<button type="button" class="sbtn" onclick="app.closeModal()">계속 풀기</button>' +
          (missing<0?'<button type="button" class="sbtn ok" style="padding:9px 16px;" onclick="app.submitExamNow()">지금 최종 제출 및 채점</button>':'<span class="bdg b-warn">'+(missing+1)+'번의 복수정답을 모두 선택해 주세요.</span>') +
        '</div>' +
      '</div>', false
    );
  }


  /* ===== GLOBAL EVENT DELEGATION (Editor Image Buttons, Lightbox Zoom, Keyboard Shortcuts) ===== */
  document.addEventListener('click', function(ev) {
    var imgActBtn = ev.target.closest ? ev.target.closest('[data-img-act]') : null;
    if (imgActBtn && state.ed) {
      ev.preventDefault();
      handleDelegatedImgAction(
        imgActBtn.getAttribute('data-img-act'),
        imgActBtn.getAttribute('data-pool'),
        imgActBtn.getAttribute('data-idx')
      );
      return;
    }
    var zoomEl = ev.target.closest ? ev.target.closest('[data-zoom-fid]') : null;
    if (zoomEl) {
      var fid = zoomEl.getAttribute('data-zoom-fid');
      var lbl = zoomEl.getAttribute('data-zoom-lbl');
      if (fid) openLightbox(fid, lbl);
    }
  });

  document.addEventListener('keydown', function(ev) {
    var tag = (ev.target && ev.target.tagName) ? ev.target.tagName.toUpperCase() : '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (document.getElementById('lbBg').classList.contains('show')) {
      if (ev.key === 'Escape') closeLightbox();
      return;
    }
    if (document.getElementById('modalBg').classList.contains('show')||document.getElementById('readingSettings')?.open) return;
    if (state.tab !== 'quiz' || !state.session) return;
    var ses = state.session;
    if (ses.mode === 'study' && state.studyView === 'list') return;

    if (ev.key === 'Enter' && !ev.repeat && tag!=='BUTTON' && tag!=='A' && ses.mode==='instant' && !ses.items[ses.idx].graded) {
      ev.preventDefault();window.app.gradeInstant(ses.idx);return;
    }
    if (ev.key === 'ArrowLeft') { ev.preventDefault(); window.app.moveIdx(ses.idx - 1); }
    else if (ev.key === 'ArrowRight') { ev.preventDefault(); window.app.moveIdx(ses.idx + 1); }
    else if (ev.key >= '1' && ev.key <= '8') {
      var cur = ses.items[ses.idx];
      var qObj = cur ? modeItem(cur) : null;
      if(cur&&ses.mode==='study'&&modeBank.study.has(cur.refId)){ev.preventDefault();modeStudyPick(cur.refId,ev.key);return;}
      if (!qObj || qObj.kind !== 'Q') return;
      var studyHidden = (ses.mode === 'study' && state.studyHideAns && !state.studyRevealed[qObj.id]);
      if (ses.mode === 'study' && !studyHidden) return;
      var dispIdx = parseInt(ev.key, 10) - 1;
      var order = (cur.optOrder && cur.optOrder.length === qObj.options.length) ? cur.optOrder : qObj.options.map(function(_, i) { return i + 1; });
      if (dispIdx >= 0 && dispIdx < order.length) {
        ev.preventDefault();
        window.app.pickOption(ses.idx, order[dispIdx]);
      }
    }
  });

  /* ===== PUBLIC APP CONTROLLER ===== */
  window.app = {
    goHome: function() { XP.route='free'; resumeFlush(); stopExamTimer(); state.tab = 'quiz'; state.session = null; clearQuizSelection(); renderAll(); },
    lockGate: lockApp,
    reloadDb: loadQuestionBank,
    closeLightbox: closeLightbox,
    setTab: function(t) { state.tab = t; renderAll(); },
    setNotesSub: function(s) { state.notesSub = s; renderMain(); },
    toggleVol: function(v) { state.openVols[v] = !state.openVols[v]; renderMain(); },
    toggleCh: function(id) { state.selChs[id] = !state.selChs[id]; renderMain(); },
    selectVolAll: function(v) {
      for (var i = 0; i < VOLUMES.length; i++) {
        if (VOLUMES[i].vol === v) {
          var chs = VOLUMES[i].chapters;
          var allOn = chs.every(function(c) { return !!state.selChs[c.id]; });
          for (var j = 0; j < chs.length; j++) state.selChs[chs[j].id] = !allOn;
          state.openVols[v] = true;
        }
      }
      renderMain();
    },
    selectAllCh: function(flag) {
      for (var cid in CH_MAP) if (CH_MAP.hasOwnProperty(cid)) state.selChs[cid] = flag;
      renderMain();
    },
    setMode: function(m) { state.mode = state.mode === m ? null : m; renderMain(); },
    setStudyView: function(v) { state.studyView = v; renderMain(); resumeKeep(); },
    setStudyHideAns: function(hideFlag) {
      state.studyHideAns = !!hideFlag;
      state.studyRevealed = {};
      resumeKeep();
      renderMain();
    },
    toggleStudyReveal: function(qid) {
      state.studyRevealed[qid] = !state.studyRevealed[qid];
      resumeKeep();
      renderMain();
    },
    setFilter: function(f) { state.srcFilter = f; renderMain(); },
    setQCount: function(c) { state.qCount = String(c || '30'); renderMain(); },
    togOpt: function(k) { state[k] = !state[k]; renderMain(); },
    start: function() { startSession(); },
    exitSession: function() { resumeFlush(); stopExamTimer(); state.session = null; clearQuizSelection(); renderMain(); },

    pickOption: function(qIdx, origNum) {
      var ses = state.session;
      if (!ses || ses.submitted) return;
      var it = ses.items[qIdx];
      var qObj = modeItem(it);
      if(!it||ses.prior)return;
      if(ses.mode==='study'&&modeBank.study.has(it.refId))return modeStudyPick(it.refId,origNum);
      if(!it.optOrder.includes(origNum))return;
      if (!qObj || (ses.mode === 'instant' && it.graded)) return;
      var pos = it.picked.indexOf(origNum);
      if (pos !== -1) {
        it.picked.splice(pos, 1);
      } else if(modeReuse(ses,it,qObj,origNum)){
        showToast('이 보기에는 이미 다른 소문항을 연결했습니다.');return;
      } else if (!qObj.isRType) {
        it.picked = [origNum];
      } else {
        if (it.picked.length >= qObj.requiredCount) {
          showToast('이 문항은 정답 ' + qObj.requiredCount + '개까지 선택할 수 있습니다. (선택 선지 재클릭 시 해제)');
          return;
        }
        it.picked.push(origNum);
      }
      if (isSelectionComplete(it, qObj)) it.flagged = false;
      resumeKeep();
      renderMain();
    },

    toggleFlag: function(qIdx) {
      var ses = state.session;
      if (!ses||ses.prior) return;
      ses.items[qIdx].flagged = !ses.items[qIdx].flagged;
      resumeKeep();
      renderMain();
    },

    moveIdx: function(nextIdx) {
      var ses = state.session;
      if (!ses || nextIdx < 0 || nextIdx >= ses.items.length) return;
      if (!ses.prior && ses.mode !== 'study' && !ses.submitted) {
        var cur = ses.items[ses.idx];
        var qObj = modeItem(cur);
        if (qObj && qObj.kind === 'Q' && !cur.graded && !isSelectionComplete(cur, qObj)) {
          cur.flagged = true;
        }
      }
      ses.idx = nextIdx;
      resumeKeep();
      window.scrollTo(0, 0);
      renderMain();
    },

    gradeInstant: function(qIdx) {
      var ses = state.session;
      if (!ses) return;
      var it = ses.items[qIdx];
      var qObj = modeItem(it);
      if(ses.mode!=='instant'||!it||it.graded||!modeValid(qObj)||ses.prior)return;
      if (!isSelectionComplete(it, qObj)) {
        showToast(qObj.isRType ? ('정답 ' + qObj.requiredCount + '개를 모두 선택해 주세요.') : '선지를 선택해 주세요.');
        return;
      }
      it.graded = true;
      it.flagged = false;
      it.isOk = modeGrade(qObj,it.picked);
      recordGrading(qObj, it.picked, it.isOk);
      resumeKeep();
      scheduleSync();
      renderAll();
    },

    openSubmitConfirm: openSubmitConfirm,
    submitExamNow: function() {
      var ses = state.session;
      if (!ses) return;
      if(ses.mode!=='exam'||ses.prior||ses.submitted||!modeGuard(ses.items))return;
      if(ses.items.some(it=>!modeItem(it).modeForm&&!px(it.refId)))return;
      const missing=modeRequired(ses);
      if(missing>=0){closeModal();window.app.moveIdx(missing);showToast('요구한 개수만큼 선택해야 제출할 수 있습니다.');return}

      stopExamTimer();
      for (var i = 0; i < ses.items.length; i++) {
        var it = ses.items[i];
        var qObj = modeItem(it);
        if (!qObj) continue;
        it.graded = true;
        it.isOk = modeGrade(qObj,it.picked);
        recordGrading(qObj, it.picked, it.isOk);
      }
      ses.submitted = true;
      resumeKeep();
      ses.idx = 0;
      closeModal();
      scheduleSync();
      window.scrollTo(0, 0);
      renderAll();
    },
    setReviewFilter: function(f) {
      if (!state.session) return;
      state.session.reviewFilter = f;
      if (f === 'wrong') {
        for (var i = 0; i < state.session.items.length; i++) {
          if (!state.session.items[i].isOk) { state.session.idx = i; break; }
        }
      }
      renderMain();
    },

    toggleBm: function(id) {
      var idx = state.uData.bookmarks.indexOf(id);
      if (idx === -1) { state.uData.bookmarks.push(id); showToast('🔖 관심문항에 추가되었습니다.'); }
      else { state.uData.bookmarks.splice(idx, 1); showToast('관심문항에서 해제되었습니다.'); }
      scheduleSync();
      renderAll();
    },
    releaseWrong: function(id) {
      if (state.uData.wrongNotes[id]) {
        delete state.uData.wrongNotes[id];
        showToast('✓ 오답노트에서 해제되었습니다.');
        scheduleSync();
        renderAll();
      }
    },
    retryWrongNotes: function() {
      var wIds = Object.keys(state.uData.wrongNotes || {});
      var list = [];
      for (const q of modeRows('instant'))if(wIds.includes(q.id))list.push(q);
      list=list.concat(StudyBank.questions().filter(q=>wIds.includes(q.id)));
      if(state.session && !state.session.submitted && !window.confirm('현재 풀이를 오답 복습으로 교체할까요?'))return;
      if (!list.length) { showToast('풀 수 있는 오답 문항이 없습니다.'); return; }
      state.tab = 'quiz';
      startSession(list, 'instant');
      renderHeader();
    },

    /* Auth & Study JSON Backup */
    openAuthModal: openAuthModal,
    accountMask: accountMask,
    submitAuth: submitAuth,
    exportStudyJson: function() {
      var blob = new Blob([JSON.stringify(state.uData, null, 2)], { type: 'application/json' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'pathology_cbt_record_' + (state.user ? state.user.id : 'local') + '.json';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      showToast('학습기록 JSON 파일이 다운로드되었습니다.');
    },
    importStudyJson: function(inp) {
      var importOwner=resumeEpoch;
      if (!inp.files || !inp.files[0]) return;
      var reader = new FileReader();
      reader.onload = function(e) {
        if(importOwner!==resumeEpoch)return;
        var parsed = parseJsonSafe(e.target.result, null);
        if (!parsed || typeof parsed !== 'object') { showToast('유효하지 않은 JSON 파일입니다.'); return; }
        var imported=normalizeUserData(parsed);
        if(state.uData.cbtResume && !resumeNewer(imported.cbtResume,state.uData.cbtResume))imported.cbtResume=state.uData.cbtResume;
        state.uData=imported;
        rebuildWithOverrides();
        scheduleSync();
        closeModal();
        renderAll();
        showToast('✓ 학습기록 복원 및 동기화 완료!');
      };
      reader.readAsText(inp.files[0]);
    },
    logout: function() {
      modeDropLocal();
      questionReports.clearSession();
      accountClearNotice();resumeReset();
      state.user = null;
      state.adminToken = '';
      safeRemove('path_cbt_active_user');
      state.uData = defaultUserData();
      resumeLocalGuest();
      rebuildWithOverrides();
      state.syncState = '오프라인 (로그아웃됨)';
      closeModal();
      renderAll();
      showToast('로그아웃되었습니다.');
    },
    closeModal: closeModal,

    /* Admin Editor Actions */
    openAdminServerModal: openAdminServerModal,
    pingAdminServerUrl: function() {
      if (!isAdmin()) return;
      var el = document.getElementById('admQbUrlIn');
      var st = document.getElementById('admPingStatus');
      var v = (el ? el.value : '').trim() || DEFAULT_ADMIN_QB_API_URL;
      if (st) { st.style.color = '#4f46e5'; st.textContent = '🔌 편집서버 연결 테스트 중...'; }
      fetch(v, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action: 'ping', adminToken: state.adminToken })
      })
      .then(function(r) { return r.json(); })
      .then(function(res) {
        if (res && res.ok) {
          if (st) { st.style.color = '#059669'; st.textContent = '✓ 연결 성공! (Questions ' + (res.questionsCount || 0) + ' · Excluded ' + (res.excludedCount || 0) + ')'; }
        } else {
          if (st) { st.style.color = '#be123c'; st.textContent = '⚠️ 응답 오류: ' + ((res && res.error) || '권한 또는 토큰 확인 필요'); }
        }
      })
      .catch(function(err) {
        if (st) { st.style.color = '#be123c'; st.textContent = '⚠️ 연결 실패: ' + (err.message || '배포 권한(모든 사용자) 확인 필요'); }
      });
    },
    resetAdminServerUrl: function() {
      if (!isAdmin()) return;
      var el = document.getElementById('admQbUrlIn');
      if (el) el.value = DEFAULT_ADMIN_QB_API_URL;
      state.uData.adminQbApiUrl = DEFAULT_ADMIN_QB_API_URL;
      safeSet('path_cbt_admin_qb_url', DEFAULT_ADMIN_QB_API_URL);
      scheduleSync();
      showToast('기본 편집서버 URL로 복원되었습니다.');
    },
    saveAdminServerUrl: function() {
      if (!isAdmin()) return;
      var v = (document.getElementById('admQbUrlIn').value || '').trim() || DEFAULT_ADMIN_QB_API_URL;
      state.uData.adminQbApiUrl = v;
      safeSet('path_cbt_admin_qb_url', v);
      scheduleSync();
      closeModal();
      showToast('편집서버 URL이 저장 및 클라우드 동기화되었습니다.');
    },
    openEditor: openEditor,
    /* Switching between Questions <-> Excluded preserves BOTH qImgs and expImgs intact! */
    edSwitchKind: function(k) {
      syncEditorDomToDraft();
      state.ed.kind = k;
      renderEditorModal();
    },
    edToggleRType: function() {
      syncEditorDomToDraft();
      state.ed.isRType = !state.ed.isRType;
      if (!state.ed.isRType && state.ed.answers.length > 1) state.ed.answers = [state.ed.answers[0]];
      renderEditorModal();
    },
    edToggleAns: function(num) {
      syncEditorDomToDraft();
      var d = state.ed;
      if (!d.isRType) {
        d.answers = [num];
      } else {
        var idx = d.answers.indexOf(num);
        if (idx !== -1) { if (d.answers.length > 1) d.answers.splice(idx, 1); }
        else d.answers.push(num);
        d.answers.sort(function(a, b) { return a - b; });
      }
      renderEditorModal();
    },
    edAddOpt: function() {
      syncEditorDomToDraft();
      state.ed.options.push({ t: '', r: true });
      renderEditorModal();
    },
    edDelOpt: function(idx) {
      syncEditorDomToDraft();
      var d = state.ed;
      if (d.options.length <= 2) { showToast('최소 2개의 선지가 필요합니다.'); return; }
      d.options.splice(idx, 1);
      var nextAns = [];
      for (var i = 0; i < d.answers.length; i++) {
        var a = d.answers[i];
        if (a === idx + 1) continue;
        nextAns.push(a > idx + 1 ? a - 1 : a);
      }
      d.answers = nextAns;
      renderEditorModal();
    },
    edUploadFile: function(targetKey, fileInput) {
      if (!isAdmin() || !fileInput.files || !fileInput.files[0]) return;
      var file = fileInput.files[0];
      fileInput.value = '';
      uploadImageBlobToQb(targetKey, file);
    },
    edHandlePaste: function(targetKey, ev) {
      if (!isAdmin() || !ev || !ev.clipboardData || !ev.clipboardData.items) return;
      var items = ev.clipboardData.items;
      for (var i = 0; i < items.length; i++) {
        if (items[i].type && items[i].type.indexOf('image/') === 0) {
          var blob = items[i].getAsFile();
          if (blob) {
            ev.preventDefault();
            uploadImageBlobToQb(targetKey, blob);
            return;
          }
        }
      }
    },
    edAskDelete: function(flag) {
      syncEditorDomToDraft();
      state.ed.confirmDel = flag;
      renderEditorModal();
    },
    edExecuteDelete: function() {
      if (!isAdmin() || !state.ed) return;
      var d = state.ed;
      state.uData.localOverrides[d.id] = { deleted: true };
      rebuildWithOverrides();
      scheduleSync();
      var qbUrlDel = getActiveAdminQbUrl();
      if (qbUrlDel) {
        fetch(qbUrlDel, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({
            action: 'deleteQuestion',
            adminToken: state.adminToken,
            qid: d.id,
            id: d.id,
            sheet: d.prevSheet
          })
        }).catch(function() {});
      }
      closeModal();
      renderAll();
      showToast('🗑 ' + d.id + ' 문항이 삭제되었습니다.');
    },
    edSave: function() {
      if (!isAdmin() || !state.ed) return;
      syncEditorDomToDraft();
      var d = state.ed;
      var vol = CH_VOL[d.chId] || 1;
      if(d.kind==='Q'&&(!d.answers.length||d.answers.some(n=>!d.options[n-1]?.t?.trim()))){
        showToast('정답 보기를 명시해 주세요. 답이 미확정이면 미복원 문항으로 저장하세요.');return;
      }
      var savedObj = (d.kind === 'Q') ? {
        kind: 'Q', id: d.id, vol: vol, chId: d.chId, years: d.years, latestYear: d.latestYear,
        isRType: d.isRType || d.answers.length > 1, requiredCount: d.isRType ? d.answers.length : 1,
        isOutOfDate: d.isOutOfDate, dupGroup: d.dupGroup, relGroup: d.relGroup,
        stem: d.stem, options: d.options, answers: d.answers,
        explanation: d.explanation, conceptsHtml: d.conceptsHtml,
        qImgs: cloneImgList(d.qImgs), expImgs: cloneImgList(d.expImgs), rawText: d.rawText
      } : {
        kind: 'E', id: d.id, vol: vol, chId: d.chId, pageRef: d.pageRef,
        stem: d.stem, answerText: d.answerText, explanation: d.explanation,
        qImgs: cloneImgList(d.qImgs), expImgs: cloneImgList(d.expImgs), rawText: d.rawText
      };

      state.uData.localOverrides[savedObj.id] = savedObj;
      rebuildWithOverrides();
      scheduleSync();

      var qbUrl = getActiveAdminQbUrl();
      if (!qbUrl) {
        closeModal();
        renderAll();
        showToast('✓ 현재 세션 및 admin 계정에 즉시 반영됨');
        return;
      }
      var st = document.getElementById('edSaveStatus');
      if (st) st.textContent = '☁️ 구글 문제은행 시트에 영구 저장 중...';
      var targetSheet = savedObj.kind === 'Q' ? 'Questions' : 'Excluded';
      var builtRow = buildSheetRow(savedObj);
      fetch(qbUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({
          action: 'saveQuestion',
          adminToken: state.adminToken,
          targetSheet: targetSheet,
          prevSheet: d.prevSheet || targetSheet,
          qid: savedObj.id,
          questionRow: builtRow,
          row: builtRow
        })
      })
      .then(function(r) { return r.json(); })
      .then(function(res) {
        if (!res || !res.ok) throw new Error((res && res.error) || '시트 저장 실패');
        replaceRawQuestion(savedObj);
        delete state.uData.localOverrides[savedObj.id];
        rebuildWithOverrides();
        scheduleSync();
        closeModal();
        renderAll();
        showToast('✓ 구글 문제은행 시트(' + targetSheet + ')에 영구 반영 완료!');
      })
      .catch(function(err) {
        closeModal();
        renderAll();
        showToast('admin 계정 반영 완료 (시트 전송 오류: ' + err.message + ')');
      });
    }
  };

  window.app.resumeSession=resumeSession;
  window.app.refreshResume=function(){if(state.user)resumeSyncNow(true);};
  window.app.discardResume=function(){
    var d=state.uData.cbtResume;
    if(state.session || !d || d.deleted || !window.confirm('저장한 풀이를 지울까요? 채점 기록과 오답노트는 유지됩니다.'))return;
    resumeClear(d);renderAll();
  };

Object.assign(window.app,{
  plusRoute:xpRoute,plusLoad:()=>xpLoad(true),plusFiles:xpFiles,plusRatio:xpRatio,plusSource:xpSource,
  plusAdjust:v=>{XP.adjust=!!v;xpUpdatePlan();},plusShuffle:v=>{XP.shuffle=!!v;},
  plusStartPlan:xpStartPlan,plusYear:y=>{XP.year=+y;renderMain();},plusStartYear:xpStartYear,
  plusOld:v=>{XP.old=!!v;renderMain();},plusWeak:xpWeak,plusWeakN:v=>{XP.weakN=+v||0;},
  plusStudy:xpStudy,plusURL:xpSetURL,plusRelated:xpRelated
});

/* Shared browser preferences for the study reader. Photo focus is local to CBT. */
;(function installCbtDisplay(){
  const root=document.documentElement;
  const $=id=>document.getElementById(id);
  const openBtn=$('btnReadingSettings'), panel=$('readingSettings'), view=$('viewRoot');
  if(!root || !root.dataset || !root.style || !root.style.setProperty || !openBtn || !panel || !view || !panel.querySelectorAll || !window.addEventListener) return;
  const prefKey='robbins_reading_display_v1', photoKey='cbt_photo_focus_v1';
  const range=$('rsScale'), notice=$('rsNotice'), photoBtn=$('rsPhoto');
  const defaults={theme:'auto',scale:100,line:'normal'};
  let pref={...defaults}, photo=false, prefStore=true, photoStore=true, anchor=null;
  function normalize(raw){
    const value=Number(raw && raw.scale);
    return {
      theme:raw && ['auto','light','dark'].includes(raw.theme)?raw.theme:'auto',
      line:raw && ['compact','normal','wide'].includes(raw.line)?raw.line:'normal',
      scale:Number.isFinite(value) && value>=80 && value<=160 ? Math.round(value/10)*10:100
    };
  }
  function load(){
    if(prefStore)try{
      const raw=window.localStorage.getItem(prefKey);
      pref=raw?normalize(JSON.parse(raw)):{...defaults};
    }catch(e){ if(e instanceof SyntaxError)pref={...defaults};else prefStore=false; }
    if(photoStore)try{photo=window.localStorage.getItem(photoKey)==='1';}catch(_){photoStore=false;}
  }
  function readPosition(){
    const scroller=document.scrollingElement;
    if(!scroller || scroller.scrollTop<2) return null;
    const header=document.querySelector('#mainApp .topbar');
    const top=header?Math.max(0,header.getBoundingClientRect().bottom):0;
    const nav=view.querySelector('.nav-panel');
    const edge=(nav && window.innerWidth<=735)?Math.max(top,nav.getBoundingClientRect().bottom):top;
    // Keep the same content near the top of the viewport across reflow.
    const elems=view.querySelectorAll('.q-stem,.plate-card,.choice-btn,.exp-top,.exp-wrap>.stack>div,.ans-banner,.raw-box');
    for(const node of elems){
      const r=node.getBoundingClientRect();
      if(r.height>0 && r.bottom>edge+6 && r.top<window.innerHeight) return {node,y:r.top,h:r.height,edge};
    }
    return null;
  }
  function restorePosition(mark){
    if(!mark || !mark.node.isConnected || !document.scrollingElement) return;
    const r=mark.node.getBoundingClientRect();
    if(!r.height)return;
    const y=mark.y<mark.edge ? mark.edge+(mark.y-mark.edge)*r.height/mark.h : mark.y;
    if(Math.abs(r.top-y)>.5) document.scrollingElement.scrollTop+=r.top-y;
  }
  function refreshNotice(){
    notice.textContent=prefStore && photoStore?'선택한 설정은 이 브라우저에 자동 저장됩니다.':'저장 공간이 제한되어 일부 설정은 현재 화면에만 적용됩니다.';
  }
  function updatePhotoButton(button){
    button.setAttribute('aria-pressed',String(photo));
    button.title=photo?'사진 집중 모드 끄기':'사진 집중 모드 켜기';
    button.querySelector('span').textContent=photo?'집중 해제':'사진 집중';
  }
  function paintPhoto(){
    root.dataset.photoFocus=photo?'on':'off';
    photoBtn.setAttribute('aria-checked',String(photo));
    photoBtn.textContent=photo?'켬':'끔';
    if(view.querySelectorAll)view.querySelectorAll('.rs-photo-toggle').forEach(updatePhotoButton);
    refreshNotice();
  }
  function paint(){
    root.dataset.readTheme=pref.theme;
    root.dataset.readLine=pref.line;
    root.style.setProperty('--reading-scale',String(pref.scale/100));
    if(pref.scale===100)delete root.dataset.readScale;else root.dataset.readScale=String(pref.scale);
    range.value=String(pref.scale);
    $('rsPercent').textContent=pref.scale+'%';
    range.setAttribute('aria-valuetext',pref.scale+'%');
    $('rsDown').disabled=pref.scale<=80;
    $('rsUp').disabled=pref.scale>=160;
    panel.querySelectorAll('[data-rs-theme]').forEach(btn=>btn.setAttribute('aria-pressed',String(btn.dataset.rsTheme===pref.theme)));
    panel.querySelectorAll('[data-rs-line]').forEach(btn=>btn.setAttribute('aria-pressed',String(btn.dataset.rsLine===pref.line)));
    paintPhoto();
  }
  function changePref(patch){
    const next=normalize({...pref,...patch});
    const reflow=next.scale!==pref.scale || next.line!==pref.line;
    if(!reflow && next.theme===pref.theme)return;
    pref=next;
    try{window.localStorage.setItem(prefKey,JSON.stringify(pref));prefStore=true;}catch(_){prefStore=false;}
    paint();
    if(reflow)restorePosition(anchor);
  }
  function changePhoto(on,source){
    const before=source?source.getBoundingClientRect().top:0;
    photo=!!on;
    try{window.localStorage.setItem(photoKey,photo?'1':'0');photoStore=true;}catch(_){photoStore=false;}
    paintPhoto();
    if(source && document.scrollingElement)document.scrollingElement.scrollTop+=source.getBoundingClientRect().top-before;
    else restorePosition(anchor);
  }
  function onClose(){
    openBtn.setAttribute('aria-expanded','false');
    openBtn.focus({preventScroll:true});
    anchor=null;
  }
  function closePanel(){
    if(typeof panel.close==='function')panel.close();
    else {panel.removeAttribute('open');panel.classList.remove('rs-fallback');onClose();}
  }
  openBtn.addEventListener('click',()=>{
    if(panel.open || panel.hasAttribute('open'))return;
    anchor=readPosition();
    openBtn.setAttribute('aria-expanded','true');
    if(typeof panel.showModal==='function')panel.showModal();
    else {panel.classList.add('rs-fallback');panel.setAttribute('open','');$('rsClose').focus({preventScroll:true});}
    panel.scrollTop=0;
  });
  panel.addEventListener('close',onClose);
  panel.addEventListener('keydown',ev=>{
    ev.stopPropagation();
    if(ev.key==='Escape'){ev.preventDefault();closePanel();}
  });
  panel.addEventListener('click',ev=>{
    if(ev.target!==panel)return;
    const box=panel.getBoundingClientRect();
    if(ev.clientX<box.left||ev.clientX>box.right||ev.clientY<box.top||ev.clientY>box.bottom)closePanel();
  });
  $('rsClose').addEventListener('click',closePanel);
  $('rsDone').addEventListener('click',closePanel);
  $('rsReset').addEventListener('click',()=>{changePref(defaults);changePhoto(false);});
  $('rsDown').addEventListener('click',()=>changePref({scale:Math.max(80,pref.scale-10)}));
  $('rsUp').addEventListener('click',()=>changePref({scale:Math.min(160,pref.scale+10)}));
  for(const event of ['input','change'])range.addEventListener(event,()=>changePref({scale:Number(range.value)}));
  panel.querySelectorAll('[data-rs-theme]').forEach(btn=>btn.addEventListener('click',()=>changePref({theme:btn.dataset.rsTheme})));
  panel.querySelectorAll('[data-rs-line]').forEach(btn=>btn.addEventListener('click',()=>changePref({line:btn.dataset.rsLine})));
  photoBtn.addEventListener('click',()=>changePhoto(!photo));

  // Work with the original nodes. This preserves the question's event handlers,
  // all Drive image retry attributes and the click-to-zoom lightbox.
  function arrangePhotos(){
    if(!view.querySelectorAll)return;
    for(const stem of view.querySelectorAll('.card > .q-stem')){
      const card=stem.parentElement;
      const firstPlate=card.querySelector('.plate-card');
      if(!firstPlate || card.querySelector('.rs-photo-toggle'))continue;
      const actions=card.querySelector(':scope > .row .row:last-child') || firstPlate.querySelector('.plate-hd .row');
      if(actions){
        const button=document.createElement('button');
        button.type='button';button.className='sbtn rs-photo-toggle';
        button.innerHTML='<svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9V4h5m8 0h5v5M3 15v5h5m8 0h5v-5"/><circle cx="12" cy="12" r="4.2"/></svg><span></span>';
        updatePhotoButton(button);
        actions.insertBefore(button,actions.firstChild);
      }
      const photos=[];
      let next=stem.nextElementSibling;
      while(next && next.classList.contains('plate-card')){photos.push(next);next=next.nextElementSibling;}
      if(!photos.length || !next || !next.classList.contains('choice-list'))continue;
      const pair=document.createElement('div'), plates=document.createElement('div');
      pair.className='rs-pair';plates.className='rs-plates';
      card.insertBefore(pair,stem);
      pair.appendChild(stem);pair.appendChild(plates);
      for(const image of photos)plates.appendChild(image);
      pair.appendChild(next);
    }
  }
  view.addEventListener('click',ev=>{
    const trigger=ev.target.closest && ev.target.closest('.rs-photo-toggle');
    if(trigger && view.contains(trigger)){ev.preventDefault();ev.stopPropagation();changePhoto(!photo,trigger);}
  });
  window.addEventListener('pageshow',()=>{load();paint();});
  window.addEventListener('storage',ev=>{
    if(ev.key!==prefKey && ev.key!==photoKey && ev.key!==null)return;
    const mark=readPosition();load();paint();restorePosition(mark);
  });
  load(); paint(); arrangePhotos();
  if(typeof MutationObserver!=='undefined'){
    const observer=new MutationObserver(arrangePhotos);
    observer.observe(view,{childList:true});
  }
})();


function temporaryAccess(){return portalGate.temporary()}
window.app.modeTools=modeTools;
if('serviceWorker' in navigator && location.protocol==='https:'){
  navigator.serviceWorker.register('./sw.js').catch(()=>{});
}
  /* Auto-unlock if access code hash is already saved on this device */
  if (portalGate.connect()) {
    unlockApp();
  }

export {
  CH_MAP, CH_VOL, DEFAULT_ADMIN_QB_API_URL, SHEET_ID, SYNC_URL, VOLUMES, closeModal, esc,
  examDay, extractDriveId, formatSec, getActiveAdminQbUrl, isAdmin, normalizeImgs, openModal,
  parseJsonSafe, renderHeader, renderImgsHtml, safeGet, safeSet, serializeExcludedImgsPayload,
  sha256, showToast, sortById, splitExcludedImgsPayload, startExamTimer, state, stopExamTimer,
  temporaryAccess
};
