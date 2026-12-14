import {
  CH_MAP, CH_VOL, DEFAULT_ADMIN_QB_API_URL, esc, extractDriveId, getActiveAdminQbUrl, isAdmin,
  normalizeImgs, openModal, serializeExcludedImgsPayload, showToast, state
} from './app.js';
import {
  EXCLUDED, QUESTIONS, chapterHash
} from './sync.js';
import {
  findItemById
} from './exam.js';

/* ===== ADMIN SERVER CONFIG & DUAL-IMAGE QUESTION/EXCLUDED EDITOR ===== */
  function openAdminServerModal() {
    if (!isAdmin()) return;
    var curUrl = getActiveAdminQbUrl();
    var isDefault = (curUrl === DEFAULT_ADMIN_QB_API_URL);
    openModal(
      '<div class="card-hd"><span style="font-weight:900;">⚙️ 문제은행 시트 편집·업로드 서버 설정 (ADMIN)</span>' +
      '<button type="button" class="sbtn" onclick="app.closeModal()">✕</button></div>' +
      '<div class="pad stack">' +
        '<div style="font-size:12.4px;color:var(--sub);line-height:1.55;">' +
          '<b>병리전문의_CBT_문제은행DB</b> 편집 서버 URL이 기본 내장되어 있어 별도 입력 없이 모든 기기에서 자동 연결됩니다.' +
        '</div>' +
        '<div><label class="ed-lbl">문제은행 DB Apps Script 웹앱 URL ' + (isDefault ? '<span class="bdg b-ok">기본 서버 내장됨</span>' : '<span class="bdg b-pri">사용자 지정 URL</span>') + '</label>' +
        '<input id="admQbUrlIn" class="txt-in" placeholder="https://script.google.com/macros/s/.../exec" value="' + esc(curUrl) + '"></div>' +
        '<div id="admPingStatus" style="font-size:12px;font-weight:800;color:#4f46e5;"></div>' +
        '<div class="row" style="justify-content:space-between;">' +
          '<div class="row">' +
            '<button type="button" class="sbtn adm" style="padding:9px 12px;" onclick="app.pingAdminServerUrl()">🔌 연결 테스트 (Ping)</button>' +
            '<button type="button" class="sbtn" style="padding:9px 12px;" onclick="app.resetAdminServerUrl()">↺ 기본 서버로 복원</button>' +
          '</div>' +
          '<button type="button" class="sbtn on" style="padding:9px 16px;" onclick="app.saveAdminServerUrl()">저장 및 클라우드 동기화</button>' +
        '</div>' +
      '</div>', false
    );
  }

  function nextNewQuestionId() {
    var maxN = 0;
    var all = QUESTIONS.concat(EXCLUDED);
    for (var i = 0; i < all.length; i++) {
      var m = String(all[i].id || '').match(/^Q(\d+)$/i);
      if (m) { var n = parseInt(m[1], 10); if (n > maxN) maxN = n; }
    }
    return 'Q' + ('0000' + (maxN + 1)).slice(-4);
  }

  function cloneImgList(arr) {
    var norm = normalizeImgs(Array.isArray(arr) ? arr : []);
    var copy = [];
    for (var i = 0; i < norm.length; i++) {
      copy.push({ id: String(norm[i].id || '').trim(), label: String(norm[i].label || '').trim() });
    }
    return copy;
  }

  function openEditor(id, kindHint) {
    if (!isAdmin()) return;
    var src = id ? findItemById(id, kindHint) : null;
    if (!src) {
      state.ed = {
        isNew: true, origId: '', prevSheet: '', kind: 'Q',
        id: nextNewQuestionId(), chId: 'ch01', years: '2025', latestYear: 2025,
        isRType: false, isOutOfDate: false, dupGroup: '', relGroup: '',
        stem: '', options: [{t:'',r:false},{t:'',r:false},{t:'',r:false},{t:'',r:false},{t:'',r:false}],
        answers: [], explanation: '', conceptsHtml: '', qImgs: [], expImgs: [], rawText: '',
        pageRef: '', answerText: '', confirmDel: false
      };
    } else {
      state.ed = {
        isNew: false, origId: src.id, prevSheet: src.kind === 'E' ? 'Excluded' : 'Questions',
        kind: src.kind, id: src.id, chId: src.chId || 'ch01',
        years: src.years || '', latestYear: src.latestYear || 2025,
        isRType: !!src.isRType, isOutOfDate: !!src.isOutOfDate,
        dupGroup: src.dupGroup || '', relGroup: src.relGroup || '',
        stem: src.stem || '',
        options: (Array.isArray(src.options) && src.options.length >= 2) ? JSON.parse(JSON.stringify(src.options)) : [{t:'',r:false},{t:'',r:false},{t:'',r:false},{t:'',r:false},{t:'',r:false}],
        answers: (Array.isArray(src.answers) && src.answers.length) ? src.answers.slice() : [],
        explanation: src.explanation || '', conceptsHtml: src.conceptsHtml || '',
        qImgs: cloneImgList(src.qImgs), expImgs: cloneImgList(src.expImgs),
        rawText: src.rawText || '', pageRef: src.pageRef || '', answerText: src.answerText || '',
        confirmDel: false
      };
    }
    renderEditorModal();
  }

  function syncEditorImgCaptionsOnly() {
    var d = state.ed;
    if (!d) return;
    if (!Array.isArray(d.qImgs)) d.qImgs = [];
    if (!Array.isArray(d.expImgs)) d.expImgs = [];
    for (var q = 0; q < d.qImgs.length; q++) {
      var qIn = document.getElementById('edQImgLbl_' + q);
      if (qIn) d.qImgs[q].label = qIn.value;
    }
    for (var e = 0; e < d.expImgs.length; e++) {
      var eIn = document.getElementById('edEImgLbl_' + e);
      if (eIn) d.expImgs[e].label = eIn.value;
    }
  }

  function syncEditorDomToDraft() {
    var d = state.ed;
    if (!d) return;
    syncEditorImgCaptionsOnly();
    var g = function(id) { return document.getElementById(id); };
    if (g('edId')) d.id = g('edId').value.trim() || d.id;
    if (g('edCh')) d.chId = g('edCh').value;
    if (g('edStem')) d.stem = g('edStem').value;
    if (g('edExp')) d.explanation = g('edExp').value;
    if (g('edRaw')) d.rawText = g('edRaw').value;
    if (d.kind === 'Q') {
      if (g('edYears')) d.years = g('edYears').value.trim();
      if (g('edLatest')) d.latestYear = parseInt(g('edLatest').value, 10) || 0;
      if (g('edOutdated')) d.isOutOfDate = g('edOutdated').checked;
      if (g('edConcepts')) d.conceptsHtml = g('edConcepts').value;
      for (var i = 0; i < d.options.length; i++) {
        if (g('edOptTxt_' + i)) d.options[i].t = g('edOptTxt_' + i).value;
        if (g('edOptR_' + i)) d.options[i].r = g('edOptR_' + i).checked;
      }
    } else {
      if (g('edPageRef')) d.pageRef = g('edPageRef').value.trim();
      if (g('edAnsTxt')) d.answerText = g('edAnsTxt').value.trim();
    }
  }

  /* Builds inner HTML for a single image pool (q or exp) — BOTH Questions and Excluded have BOTH pools! */
  function buildImgPoolInnerHtml(poolCode) {
    var d = state.ed;
    var isQPool = (poolCode === 'q');
    var targetKey = isQPool ? 'qImgs' : 'expImgs';
    if (!Array.isArray(d[targetKey])) d[targetKey] = [];
    var arr = d[targetKey];
    var prefix = isQPool ? 'edQImgLbl_' : 'edEImgLbl_';
    var title = isQPool
      ? '📷 문제 제시 사진 (지문 아래 노출 · qImgs)'
      : '🖼️ 해설·참조 도판 (답/해설 아래 노출 · expImgs)';
    var emptyTxt = isQPool
      ? '등록된 문제 제시 사진이 없습니다. 우측/아래 해설 도판에서 [⬆️ 문제 그림으로 이동]을 누르거나 업로드·붙여넣기(Ctrl/Cmd+V)하세요.'
      : '등록된 해설·참조 도판이 없습니다. 문제 사진에서 [⬇️ 해설 도판으로 이동]을 누르거나 업로드·붙여넣기(Ctrl/Cmd+V)하세요.';

    var cards = '';
    for (var i = 0; i < arr.length; i++) {
      var fid = String(arr[i].id || '').trim();
      var lbl = String(arr[i].label || '');
      var thumb = 'https://drive.google.com/thumbnail?id=' + encodeURIComponent(fid) + '&sz=w600';
      var moveLabel = isQPool ? '⬇️ 해설 도판으로 이동' : '⬆️ 문제 그림으로 이동';
      cards += '<div class="img-adm-card">' +
        '<img class="img-adm-thumb" referrerpolicy="no-referrer" data-zoom-fid="' + esc(fid) + '" data-zoom-lbl="' + esc(lbl) + '" src="' + esc(thumb) + '" alt="preview">' +
        '<input id="' + prefix + i + '" class="txt-in" style="font-size:11.8px;padding:5px 7px;" value="' + esc(lbl) + '" placeholder="도판 캡션">' +
        '<div class="row" style="justify-content:space-between;">' +
          '<button type="button" class="sbtn on" data-img-act="move" data-pool="' + poolCode + '" data-idx="' + i + '">' + moveLabel + '</button>' +
          '<div class="row" style="gap:4px;">' +
            (i > 0 ? '<button type="button" class="sbtn" title="앞으로" data-img-act="left" data-pool="' + poolCode + '" data-idx="' + i + '">◀</button>' : '') +
            (i < arr.length - 1 ? '<button type="button" class="sbtn" title="뒤로" data-img-act="right" data-pool="' + poolCode + '" data-idx="' + i + '">▶</button>' : '') +
            '<button type="button" class="sbtn err" data-img-act="del" data-pool="' + poolCode + '" data-idx="' + i + '">🗑 삭제</button>' +
          '</div>' +
        '</div>' +
      '</div>';
    }

    return '<div style="font-weight:900;font-size:12.8px;display:flex;justify-content:space-between;align-items:center;">' +
        '<span>' + esc(title) + '</span><span class="bdg ' + (arr.length ? 'b-pri' : 'b-mut') + '">' + arr.length + '장</span>' +
      '</div>' +
      (cards ? '<div class="img-adm-grid">' + cards + '</div>'
             : '<div style="font-size:11.8px;color:var(--mut);padding:12px;border:1.5px dashed var(--line-s);border-radius:9px;background:#fff;">' + esc(emptyTxt) + '</div>') +
      '<div class="row" style="margin-top:4px;">' +
        '<input id="addLink_' + targetKey + '" class="txt-in" style="flex:1;min-width:140px;font-size:12px;" placeholder="Drive 링크/ID 또는 캡처 붙여넣기(Ctrl/Cmd+V)">' +
        '<button type="button" class="sbtn on" data-img-act="addlink" data-pool="' + poolCode + '">+ 링크</button>' +
        '<label class="sbtn adm" style="cursor:pointer;">📷 파일 업로드' +
          '<input type="file" accept="image/*" style="display:none;" onchange="app.edUploadFile(\'' + targetKey + '\',this)">' +
        '</label>' +
      '</div>';
  }

  /* Re-renders ONLY the dual image panels in-place so form inputs & modal scroll never reset */
  function refreshDualImgPanelsInPlace() {
    var qSec = document.getElementById('imgSec_qImgs');
    var eSec = document.getElementById('imgSec_expImgs');
    if (qSec && eSec) {
      qSec.innerHTML = buildImgPoolInnerHtml('q');
      eSec.innerHTML = buildImgPoolInnerHtml('exp');
    } else {
      renderEditorModal();
    }
  }

  /* Mutate image pools (move / del / left / right / addlink) directly without forcing Questions conversion */
  function handleDelegatedImgAction(act, poolCode, idx) {
    var d = state.ed;
    if (!d) return;
    syncEditorImgCaptionsOnly();
    var fromKey = (poolCode === 'q') ? 'qImgs' : 'expImgs';
    var toKey = (poolCode === 'q') ? 'expImgs' : 'qImgs';
    if (!Array.isArray(d[fromKey])) d[fromKey] = [];
    if (!Array.isArray(d[toKey])) d[toKey] = [];

    if (act === 'addlink') {
      var inp = document.getElementById('addLink_' + fromKey);
      var fid = extractDriveId(inp ? inp.value : '');
      if (!fid) { showToast('유효한 Google Drive 링크 또는 파일 ID를 입력해 주세요.'); return; }
      var defLbl = (poolCode === 'q') ? ('문항 제시 자료 (' + d.id + ')') : ('해설 도판 (' + d.id + ')');
      d[fromKey].push({ id: fid, label: defLbl });
      refreshDualImgPanelsInPlace();
      showToast('✓ 도판이 추가되었습니다.');
      return;
    }

    var nIdx = parseInt(idx, 10);
    if (isNaN(nIdx) || nIdx < 0 || nIdx >= d[fromKey].length) return;

    if (act === 'del') {
      d[fromKey].splice(nIdx, 1);
      refreshDualImgPanelsInPlace();
      showToast('🗑 이미지가 목록에서 제거되었습니다. [저장]을 누르면 반영됩니다.');
    } else if (act === 'left' && nIdx > 0) {
      var tL = d[fromKey][nIdx - 1]; d[fromKey][nIdx - 1] = d[fromKey][nIdx]; d[fromKey][nIdx] = tL;
      refreshDualImgPanelsInPlace();
    } else if (act === 'right' && nIdx < d[fromKey].length - 1) {
      var tR = d[fromKey][nIdx + 1]; d[fromKey][nIdx + 1] = d[fromKey][nIdx]; d[fromKey][nIdx] = tR;
      refreshDualImgPanelsInPlace();
    } else if (act === 'move') {
      /* Moves cleanly between qImgs <-> expImgs in BOTH Questions AND Excluded without changing d.kind! */
      var moved = d[fromKey].splice(nIdx, 1)[0];
      if (!moved) return;
      var cleanId = String(moved.id || '').trim();
      var cleanLbl = String(moved.label || '').trim();
      if (!cleanLbl) {
        cleanLbl = (toKey === 'qImgs') ? ('문항 제시 자료 (' + d.id + ')') : ('해설 도판 (' + d.id + ')');
      }
      var dup = false;
      for (var k = 0; k < d[toKey].length; k++) {
        if (String(d[toKey][k].id || '').trim() === cleanId) { dup = true; break; }
      }
      if (!dup && cleanId) d[toKey].push({ id: cleanId, label: cleanLbl });
      refreshDualImgPanelsInPlace();
      showToast(toKey === 'qImgs'
        ? '⬆️ 문제 제시 사진(qImgs)으로 이동되었습니다. (현재 문항 분류 유지)'
        : '⬇️ 해설·참조 도판(expImgs)으로 이동되었습니다.');
    }
  }

  function renderDualImgPanelsContainer() {
    return '<div class="ed-dual-imgs">' +
      '<div id="imgSec_qImgs" class="ed-sec stack" onpaste="app.edHandlePaste(\'qImgs\',event)">' + buildImgPoolInnerHtml('q') + '</div>' +
      '<div id="imgSec_expImgs" class="ed-sec stack" onpaste="app.edHandlePaste(\'expImgs\',event)">' + buildImgPoolInnerHtml('exp') + '</div>' +
    '</div>';
  }

  function renderEditorModal() {
    var d = state.ed;
    if (!d) return;
    if (!Array.isArray(d.qImgs)) d.qImgs = [];
    if (!Array.isArray(d.expImgs)) d.expImgs = [];
    var chOpts = '';
    for (var cid in CH_MAP) {
      if (CH_MAP.hasOwnProperty(cid)) {
        chOpts += '<option value="' + esc(cid) + '"' + (d.chId === cid ? ' selected' : '') + '>' + esc(CH_MAP[cid]) + '</option>';
      }
    }

    var qFields = '';
    if (d.kind === 'Q') {
      var optRows = '';
      for (var i = 0; i < d.options.length; i++) {
        var num = i + 1;
        var isAns = d.answers.indexOf(num) !== -1;
        optRows += '<div class="ed-opt ' + (isAns ? 'ans' : '') + '">' +
          '<button type="button" class="sbtn ' + (isAns ? 'ok' : '') + '" onclick="app.edToggleAns(' + num + ')">' + (isAns ? '✓ 정답 ' + num : num + '번') + '</button>' +
          '<input id="edOptTxt_' + i + '" class="txt-in" style="flex:1;min-width:160px;" value="' + esc(d.options[i].t) + '" placeholder="' + num + '번 선지 내용">' +
          '<label style="font-size:11.5px;font-weight:800;white-space:nowrap;cursor:pointer;"><input id="edOptR_' + i + '" type="checkbox" ' + (d.options[i].r ? 'checked' : '') + '> 복원보완</label>' +
          '<button type="button" class="sbtn err" onclick="app.edDelOpt(' + i + ')">✕</button>' +
        '</div>';
      }
      qFields =
        '<div class="ed-grid">' +
          '<div><label class="ed-lbl">출제연도 표기</label><input id="edYears" class="txt-in" value="' + esc(d.years) + '"></div>' +
          '<div><label class="ed-lbl">최신 출제연도(숫자)</label><input id="edLatest" type="number" class="txt-in" value="' + esc(d.latestYear) + '"></div>' +
          '<div><label class="ed-lbl">문항 유형</label>' +
            '<button type="button" class="sbtn ' + (d.isRType ? 'on' : '') + '" style="width:100%;padding:8.5px;" onclick="app.edToggleRType()">' +
              (d.isRType ? '복수정답형 (정답 ' + d.answers.length + '개)' : '단일선택 (5지선다)') +
            '</button></div>' +
          '<div style="display:flex;align-items:end;"><label style="font-weight:800;font-size:12.5px;padding-bottom:8px;cursor:pointer;">' +
            '<input id="edOutdated" type="checkbox" ' + (d.isOutOfDate ? 'checked' : '') + '> 구판(Out-of-date) 주의</label></div>' +
        '</div>' +
        '<div class="ed-sec stack">' +
          '<div class="row" style="justify-content:space-between;">' +
            '<span style="font-weight:900;font-size:13px;">선지 및 정답 설정 (현재 정답: ' + d.answers.join(', ') + '번)</span>' +
            '<button type="button" class="sbtn on" onclick="app.edAddOpt()">+ 선지 추가</button>' +
          '</div>' +
          optRows +
        '</div>' +
        renderDualImgPanelsContainer() +
        '<div><label class="ed-lbl">해설 (Explanation)</label><textarea id="edExp" rows="4" class="area-in">' + esc(d.explanation) + '</textarea></div>' +
        '<div><label class="ed-lbl">관련 핵심 개념 (HTML 지원)</label><textarea id="edConcepts" rows="3" class="area-in">' + esc(d.conceptsHtml) + '</textarea></div>';
    } else {
      qFields =
        '<div class="ed-grid">' +
          '<div><label class="ed-lbl">분책 쪽수 참조 (pageRef)</label><input id="edPageRef" class="txt-in" value="' + esc(d.pageRef) + '"></div>' +
          '<div><label class="ed-lbl">약식 정답 텍스트 (✓ 답: ... 에 표시)</label><input id="edAnsTxt" class="txt-in" value="' + esc(d.answerText) + '"></div>' +
        '</div>' +
        renderDualImgPanelsContainer() +
        '<div><label class="ed-lbl">해설 (Explanation)</label><textarea id="edExp" rows="3" class="area-in">' + esc(d.explanation) + '</textarea></div>';
    }

    var delArea = '';
    if (!d.isNew) {
      delArea = !d.confirmDel
        ? '<button type="button" class="sbtn err" onclick="app.edAskDelete(true)">🗑 문항 영구 삭제</button>'
        : '<span class="row"><span style="font-size:12px;color:#be123c;font-weight:900;">정말 삭제할까요?</span>' +
          '<button type="button" class="sbtn err" onclick="app.edExecuteDelete()">예, 삭제합니다</button>' +
          '<button type="button" class="sbtn" onclick="app.edAskDelete(false)">취소</button></span>';
    }

    openModal(
      '<div class="card-hd">' +
        '<span style="font-weight:900;">🛠️ 관리자 문항 · 도판 편집기 (' + esc(d.id) + ')</span>' +
        '<button type="button" class="sbtn" onclick="app.closeModal()">✕ 닫기</button>' +
      '</div>' +
      '<div class="pad stack">' +
        '<div class="row" style="justify-content:space-between;">' +
          '<div class="row">' +
            '<button type="button" class="pill ' + (d.kind === 'Q' ? 'on' : '') + '" onclick="app.edSwitchKind(\'Q\')">정식 출제 문항 (Questions)</button>' +
            '<button type="button" class="pill ' + (d.kind === 'E' ? 'on' : '') + '" onclick="app.edSwitchKind(\'E\')">미복원·미확정 보관함 (Excluded)</button>' +
          '</div>' +
          delArea +
        '</div>' +
        '<div class="ed-grid">' +
          '<div><label class="ed-lbl">문항 고유번호 (ID)</label><input id="edId" class="txt-in" value="' + esc(d.id) + '" ' + (!d.isNew ? 'readonly style="background:#f1f5f9;"' : '') + '></div>' +
          '<div><label class="ed-lbl">소속 단원</label><select id="edCh" class="sel-in">' + chOpts + '</select></div>' +
        '</div>' +
        '<div><label class="ed-lbl">문제 지문 (Stem)</label><textarea id="edStem" rows="3" class="area-in">' + esc(d.stem) + '</textarea></div>' +
        qFields +
        '<div><label class="ed-lbl">복원 원문 기록 (rawText)</label><textarea id="edRaw" rows="2" class="area-in">' + esc(d.rawText) + '</textarea></div>' +
        '<div id="edSaveStatus" style="font-size:12px;font-weight:800;color:#4f46e5;"></div>' +
        '<div class="row" style="justify-content:flex-end;">' +
          '<button type="button" class="sbtn" onclick="app.closeModal()">취소</button>' +
          '<button type="button" class="sbtn ok" style="padding:10px 20px;font-size:13.5px;" onclick="app.edSave()">💾 변경사항 저장 및 시트 반영</button>' +
        '</div>' +
      '</div>', true
    );
  }

  function buildSheetRow(item) {
    var vol = CH_VOL[item.chId] || item.vol || 1;
    if (item.kind === 'Q') {
      return [
        item.id, vol, item.chId, item.years, item.latestYear,
        !!item.isRType, item.answers.length, !!item.isOutOfDate,
        item.dupGroup || '', item.relGroup || '', item.stem,
        JSON.stringify(item.options), item.answers.join(','),
        item.explanation, item.conceptsHtml,
        JSON.stringify(item.qImgs), JSON.stringify(item.expImgs), item.rawText
      ];
    }
    /* Excluded 9-column row: col[7] packs qImgs (role:"q") + expImgs seamlessly! */
    return [
      item.id, vol, item.chId, item.pageRef || '', item.stem,
      item.answerText || '', item.explanation,
      serializeExcludedImgsPayload(item.qImgs, item.expImgs),
      item.rawText
    ];
  }

  function resizeImageToBase64(file, cb) {
    var reader = new FileReader();
    reader.onload = function(e) {
      var img = new Image();
      img.onload = function() {
        var w = img.width, h = img.height, maxD = 1800;
        if (w > maxD || h > maxD) {
          if (w >= h) { h = Math.round(h * maxD / w); w = maxD; }
          else { w = Math.round(w * maxD / h); h = maxD; }
        }
        var cv = document.createElement('canvas');
        cv.width = w; cv.height = h;
        cv.getContext('2d').drawImage(img, 0, 0, w, h);
        var dataUrl = cv.toDataURL('image/jpeg', 0.88);
        cb(null, dataUrl.split(',')[1]);
      };
      img.onerror = function() { cb(new Error('이미지 디코딩 실패')); };
      img.src = e.target.result;
    };
    reader.onerror = function() { cb(new Error('파일 읽기 실패')); };
    reader.readAsDataURL(file);
  }

  function uploadImageBlobToQb(targetKey, blobFile) {
    if (!isAdmin() || !state.ed || !blobFile) return;
    syncEditorImgCaptionsOnly();
    var qbUrl = getActiveAdminQbUrl();
    if (!qbUrl) {
      showToast('먼저 상단 [⚙️ 편집서버 설정]에 문제은행 시트 웹앱 URL을 등록해 주세요.');
      return;
    }
    var st = document.getElementById('edSaveStatus');
    if (st) st.textContent = '📤 이미지 리사이즈(최대 1800px) 및 Google Drive 업로드 중...';
    var qid = state.ed.id;
    var role = (targetKey === 'qImgs') ? 'qphoto' : 'plate';
    var defaultLbl = (targetKey === 'qImgs') ? ('문항 제시 자료 (' + qid + ')') : ('해설 도판 (' + qid + ')');
    var fname = qid + '_' + role + '_' + Date.now() + '.jpg';
    resizeImageToBase64(blobFile, function(err, b64) {
      if (err) { showToast(err.message); return; }
      fetch(qbUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({
          action: 'uploadImage',
          adminToken: state.adminToken,
          qid: qid,
          role: role,
          label: defaultLbl,
          fileName: fname,
          mimeType: 'image/jpeg',
          base64Data: b64,
          base64: b64
        })
      })
      .then(function(r) { return r.json(); })
      .then(function(res) {
        var fid = res && (res.id || res.fileId);
        if (!res || !res.ok || !fid) throw new Error((res && res.error) || '업로드 응답 오류');
        if (!Array.isArray(state.ed[targetKey])) state.ed[targetKey] = [];
        state.ed[targetKey].push({ id: fid, label: res.label || defaultLbl });
        if (st) st.textContent = '';
        refreshDualImgPanelsInPlace();
        showToast('✓ 드라이브 업로드 및 도판 추가 완료!');
      })
      .catch(function(e2) {
        if (st) st.textContent = '⚠️ 업로드 실패: ' + e2.message;
      });
    });
  }

// Keep publication separate from the learner session and from ordinary admin edits.
async function copyChapterRow(file){
 if(!isAdmin()||file.pack.productionEnabled!==true)throw Error('배포 가능한 관리자 자료가 아닙니다.');
 if(!window.CompressionStream||!navigator.clipboard?.write)throw Error('이 브라우저에서는 배포 행 복사를 지원하지 않습니다.');
 // Create the clipboard item during the gesture for WebKit.
 const payload=(async()=>{
  const text=JSON.stringify(file), bytes=new TextEncoder().encode(text);
  const stream=new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'));
  const compressed=new Uint8Array(await new Response(stream).arrayBuffer());
  let binary='';
  for(let i=0;i<compressed.length;i+=8192)binary+=String.fromCharCode(...compressed.subarray(i,i+8192));
  const chunks=btoa(binary).match(/.{1,30000}/g);
  if(!chunks||chunks.length>16)throw Error('단원 파일의 크기를 확인하세요.');
  const row=[file.pack.chapter,await chapterHash(text),file.pack.records.length,bytes.length,chunks.length,...chunks];
  while(row.length<21)row.push('');
  return new Blob([row.join('\t')],{type:'text/plain'});
 })();
 await navigator.clipboard.write([new ClipboardItem({'text/plain':payload})]);
}

export {
  buildSheetRow, cloneImgList, copyChapterRow, handleDelegatedImgAction, openAdminServerModal,
  openEditor, renderEditorModal, syncEditorDomToDraft, uploadImageBlobToQb
};
