import { conceptLayout } from './concept-layout.js';
import { applyLectureLinks } from './lecture-links.js?reader=4';
import {
  XP, byId, filterPool, findItemById, getChapterCounts, isSelectionComplete, modeAliasLabel,
  modeFallbackBadge, modeHasRead, modeItem, modeLegacyBanner, modeMarkRead, modeNav, modeRows,
  modeSetHeader, modeValid, px, xpLoad, xpMissing, xpModes, xpReport, xpTop, xpValid
} from './exam.js';
import {
  CH_MAP, VOLUMES, esc, formatSec, isAdmin, normalizeImgs, openModal, renderHeader, renderImgsHtml,
  safeGet, safeSet, showToast, state, temporaryAccess
} from './app.js';
import {
  modeBank, modeSourceURL, sourceGuide, sourcePages
} from './review.js';
import {
  questionReports, srQKey, srQPinButton, srQRich, srReadDb
} from './recall.js';
import {
  EXCLUDED, resumeKeep
} from './sync.js';

/* ===== RENDERING: QUESTION & EXCLUDED CARDS (Both Support qImgs + expImgs) ===== */
  function renderAdminEditBtn(id, kind) {
    if(px(id))return '';
    if (!isAdmin()) return '';
    return '<button type="button" class="sbtn adm" onclick="app.openEditor(\'' + esc(id) + '\',\'' + esc(kind) + '\')">✏️ 편집</button>';
  }

  function renderBookmarkBtn(id) {
    var on = state.uData.bookmarks.indexOf(id) !== -1;
    return '<button type="button" class="sbtn" style="' + (on ? 'background:#fdf2f8;border-color:#f472b6;color:#9d174d;' : '') +
      '" onclick="app.toggleBm(\'' + esc(id) + '\')">' + (on ? '🔖 관심문항 해제' : '🔖 관심문항') + '</button>';
  }

  function renderWrongReleaseBar(id) {
    if (!state.uData.wrongNotes[id]) return '';
    return '<div style="padding:9px 13px;background:#fff1f2;border-bottom:1px solid #fecdd3;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;font-size:12px;">' +
      '<span style="color:#9f1239;font-weight:800;">📕 현재 내 오답노트에 보관 중인 문항입니다 (누적 오답 ' + (state.uData.wrongNotes[id].wrongCount || 1) + '회)</span>' +
      '<button type="button" class="sbtn ok" onclick="app.releaseWrong(\'' + esc(id) + '\')">✓ 오답노트에서 해제</button></div>';
  }

  // Only single-question study sessions have a current item to move from.
  function studyControls(center) {
    const session=state.session;
    return state.tab==='quiz' && session?.mode==='study' && state.studyView==='card'
      ? modeNav(session.idx,session.items.length,center) : center;
  }

  function studyToggle(id,hidden) {
    return studyControls('<button type="button" class="reveal-toggle-btn" aria-expanded="'+(!hidden)+
      '" onclick="app.toggleStudyReveal(\''+esc(id)+'\')">답 · 해설 '+(hidden?'보기':'접기')+'</button>');
  }

  /* Excluded card: qImgs ABOVE green answer box, expImgs BELOW explanation; respects studyHideAns */
  function renderExcludedCard(ex, idxLabel, allowStudyHide, navFooterHtml) {
    if(modeBank.aliases.has(ex.id))return modeAliasLabel(modeBank.aliases.get(ex.id));
    if(modeBank.study.has(ex.id))return modeStudyCard(ex,modeBank.study.get(ex.id),idxLabel,navFooterHtml);

    var isHidden = !!(allowStudyHide && state.studyHideAns && !state.studyRevealed[ex.id]);
    var answerAndExpHtml = '';
    if (isHidden) {
      answerAndExpHtml = studyToggle(ex.id,true);
    } else {
      var hideAgainBtn = '';
      if (allowStudyHide && state.studyHideAns) {
        hideAgainBtn = navFooterHtml ? studyToggle(ex.id,false)
          : '<div class="row" style="justify-content:flex-end;"><button type="button" class="sbtn" onclick="app.toggleStudyReveal(\'' + esc(ex.id) + '\')">답 · 해설 접기</button></div>';
      }
      answerAndExpHtml =
        hideAgainBtn +
        '<div class="ans-banner">✓ 답: ' + esc(ex.answerText || '미상') + '</div>' +
        (ex.explanation ? '<div style="font-size:13.6px;line-height:1.65;white-space:pre-wrap;">' + esc(ex.explanation) + '</div>' : '') +
        renderImgsHtml(ex.expImgs, '해설·참조 도판') +
        (ex.rawText ? '<details class="raw-box"><summary>기존 편집 자료 보기</summary><div>' + esc(ex.rawText) + '</div></details>' : '');
    }

    return '<div class="card pad stack" style="border:1.5px solid #fdba74;background:#fffdf9;">' +
      '<div class="row" style="justify-content:space-between;">' +
        '<div class="row">' +
          (idxLabel ? '<span class="bdg b-pri">' + esc(idxLabel) + '</span>' : '') +
          '<span class="bdg b-warn">' + esc(ex.id) + ' · 미복원</span>' +
          '<span class="bdg b-mut">' + esc(CH_MAP[ex.chId] || ex.chId) + '</span>' +
          (ex.pageRef ? '<span class="bdg b-mut">' + esc(ex.pageRef) + '</span>' : '') +
        '</div>' +
        '<div class="row">' + modeLegacyBanner(ex) + renderBookmarkBtn(ex.id) + questionReports.control(ex.id,'미복원·미확정',ex.chId,{number:idxLabel,part:ex.pageRef}) + renderAdminEditBtn(ex.id, 'E') + '</div>' +
      '</div>' +
      '<div class="q-stem">' + esc(ex.stem) + '</div>' +
      renderImgsHtml(ex.qImgs, '문항 제시 자료') +
      answerAndExpHtml +
      (isHidden ? '' : navFooterHtml || '') +
    '</div>';
  }

/* The mark is a view of the current graded attempt. It never changes an answer. */
const pencilNumber = (() => {
  const painted = new WeakMap();
  return function (number, owner, result, period, animate = true) {
    const label = number + (period ? '.' : '');
    let cls = 'pc-no', description = '';
    if (typeof result === 'boolean') {
      cls += (result ? ' pc-ring' : ' pc-line') + ' pc-v' + (number % 4);
      if (animate && painted.get(owner) !== result) cls += ' pc-fresh';
      painted.set(owner, result);
      description = ' role="img" aria-label="' + number + '번 ' + (result ? '정답' : '오답') + '"';
    } else {
      painted.delete(owner);
    }
    return '<span class="' + cls + '"' + description + '>' + label + '</span>';
  };
})();

  function pencilResult(item, visible) {
    return visible && item && item.graded && item.picked && item.picked.length ? item.isOk : null;
  }
  function renderQuestionCard(q, sItem, qIdx, totalCnt, mode, isSubmitted, allowStudyHide) {
    if(mode==='study'&&modeBank.aliases.has(q.id))return modeAliasLabel(modeBank.aliases.get(q.id));
    if(mode==='study'&&modeBank.study.has(q.id)){
      const nav=allowStudyHide&&state.studyView==='card'?modeNav(qIdx,totalCnt):'';
      return modeStudyCard(q,modeBank.study.get(q.id),(qIdx+1)+' / '+totalCnt,nav);
    }

    var studyHidden = !!(mode === 'study' && allowStudyHide && state.studyHideAns && !state.studyRevealed[q.id]);
    var reveal = (mode === 'study' && !studyHidden) || (mode === 'instant' && sItem.graded) || (mode === 'exam' && isSubmitted);
    var order = (sItem && sItem.optOrder && sItem.optOrder.length === q.options.length) ? sItem.optOrder : q.options.map(function(_, i) { return i + 1; });
    var picked = sItem ? sItem.picked : [];
    var blindPlan = mode === 'exam' && !isSubmitted && state.session && state.session.extra && state.session.extra.type==='plan';

    var gradeMark = pencilResult(sItem, mode !== 'study' && reveal);
    var badges = '<span class="bdg b-pri pc-index">' + pencilNumber(qIdx + 1, sItem, gradeMark, false) + ' / ' + totalCnt + '</span>' +
      (blindPlan ? '' : '<span class="bdg b-mut">' + esc(q.id) + '</span>' +
      '<span class="bdg b-mut">' + esc(CH_MAP[q.chId] || q.chId) + '</span>' +
      (q.years ? '<span class="bdg b-mut">' + esc(q.years) + '</span>' : '')) +
      (q.modeForm?.optionSetId?'<span class="bdg b-req">R형 · '+q.requiredCount+'개 선택</span>':q.isRType?'<span class="bdg b-req">복수정답 · '+q.requiredCount+'개 선택</span>':'') +
      (mode==='study'?modeLegacyBanner(q):mode==='instant'&&!q.modeForm?modeFallbackBadge(q):'') +
      (q.isOutOfDate ? '<span class="bdg b-warn">구판 기준 주의</span>' : '');

    var starBtn = '';
    if (mode !== 'study' && !isSubmitted && !state.session?.prior) {
      starBtn = '<button type="button" class="sbtn" style="' + (sItem.flagged ? 'background:#fef3c7;border-color:#f59e0b;color:#92400e;' : '') +
        '" onclick="app.toggleFlag(' + qIdx + ')">' + (sItem.flagged ? '★ 보류 표시됨' : '☆ 보류 표시') + '</button>';
    }

    var optsHtml = '<div class="choice-list">';
    for (var disp = 0; disp < order.length; disp++) {
      var origNum = order[disp];
      var optObj = q.options[origNum - 1] || { t: '', r: false };
      var isSel = picked.indexOf(origNum) !== -1;
      var isAns = !q.invalidKey && q.answers.indexOf(origNum) !== -1;
      var cls = 'choice-btn';
      if (reveal) {
        if (isAns) cls += ' ok';
        else if (isSel) cls += ' ng';
      } else if (isSel) {
        cls += ' sel';
      }
      var canPick = !state.session?.prior&&((!reveal && mode !== 'study') || studyHidden);
      var clickAttr = canPick ? ' onclick="app.pickOption(' + qIdx + ',' + origNum + ')"' : '';
      var rightTag = '';
      if (reveal) {
        if (optObj.r) rightTag += '<span class="bdg b-mut">[복원 보완]</span> ';
        if (isAns) rightTag += '<span class="bdg b-ok">정답</span>';
        else if (isSel) rightTag += '<span class="bdg b-req">내 선택</span>';
      }
      optsHtml += '<button type="button" class="' + cls + '"' + clickAttr + '>' +
        '<div style="display:flex;align-items:center;gap:10px;">' +
          '<span class="choice-num">' + (disp + 1) + '</span>' +
          '<span>' + esc(optObj.t) + '</span>' +
        '</div>' +
        '<div>' + rightTag + '</div>' +
      '</button>';
    }
    optsHtml += '</div>';

    var expHtml = '';
    if (studyHidden) {
      expHtml = studyToggle(q.id,true);
    } else if (reveal) {
      var dispAnsNums = [];
      for (var a = 0; a < q.answers.length; a++) {
        var pos = order.indexOf(q.answers[a]);
        dispAnsNums.push(pos !== -1 ? (pos + 1) : q.answers[a]);
      }
      dispAnsNums.sort(function(x, y) { return x - y; });
      var bannerCls = (mode === 'study') ? 'ok' : (sItem.isOk ? 'ok' : 'ng');
      var bannerTxt = (mode === 'study')
        ? (modeValid(q)?'답　'+dispAnsNums.join(', ')+'번':'답　미확정')
        : (sItem.isOk ? ('🎉 정답입니다! (답: ' + dispAnsNums.join(', ') + '번)') : ('❌ 오답입니다 (답: ' + dispAnsNums.join(', ') + '번)'));
      const toggle = mode === 'study' && allowStudyHide && state.studyHideAns;
      const inlineToggle = toggle && state.studyView === 'card';
      const bannerEnd = !toggle ? '<span>' + esc(q.id) + '</span>' : inlineToggle ? ''
        : '<button type="button" class="sbtn" style="padding:2px 8px;font-size:11px;" onclick="app.toggleStudyReveal(\'' + esc(q.id) + '\')">답 · 해설 접기</button>';
      expHtml = (inlineToggle ? studyToggle(q.id,false) : '') + '<div class="exp-wrap">' +
        '<div class="exp-top ' + bannerCls + '"><span>' + esc(bannerTxt) + '</span>' + bannerEnd + '</div>' +
        renderWrongReleaseBar(q.id) +
        '<div class="pad stack">' +
          (q.modeForm&&sourceGuide[q.id]?srcReason(sItem._original||modeBank.study.get(q.id),q,order):q.explanation ? '<div style="font-size:13.8px;line-height:1.65;white-space:pre-wrap;">' + esc(q.explanation) + '</div>' : '') +
          (q.modeForm?cbtExtras(sItem._original||modeBank.study.get(q.id),q):
            (q.conceptsHtml ? '<div class="concept-box">' + q.conceptsHtml + '</div>' : '')+renderImgsHtml(q.expImgs,'해설 도판',q.source==='pred'))+
          xpLinks(q) +
          (q.rawText ? '<details class="raw-box"><summary>기존 편집 자료 보기</summary><div>' + esc(q.rawText) + '</div></details>' : '') +
        '</div></div>';
    }

    var actionRow = '';
    if (mode !== 'study' || (allowStudyHide && state.studyView === 'card' && !studyHidden)) {
      var gradeBtn = '';
      if (mode === 'instant' && !sItem.graded && !state.session?.prior) {
        gradeBtn = '<button type="button" class="sbtn on" style="padding:9px 16px;font-size:13px;" onclick="app.gradeInstant(' + qIdx + ')">✓ 정답 확인</button>';
      }
      var submitBtn = '';
      if (mode === 'exam' && !isSubmitted && !state.session?.prior) {
        submitBtn = '<button type="button" class="sbtn ok" style="padding:9px 16px;font-size:13px;" onclick="app.openSubmitConfirm()">🏁 최종 제출</button>';
      }
      actionRow = '<div class="row" style="justify-content:space-between;margin-top:14px;padding-top:12px;border-top:1px solid var(--line);">' +
        '<button type="button" class="sbtn" style="padding:9px 14px;" ' + (qIdx === 0 ? 'disabled' : '') + ' onclick="app.moveIdx(' + (qIdx - 1) + ')">← 이전 문항</button>' +
        '<div class="row">' + gradeBtn + submitBtn + '</div>' +
        '<button type="button" class="sbtn" style="padding:9px 14px;" ' + (qIdx >= totalCnt - 1 ? 'disabled' : '') + ' onclick="app.moveIdx(' + (qIdx + 1) + ')">다음 문항 →</button>' +
      '</div>';
    }

    return '<div class="card pad">' +
      '<div class="row" style="justify-content:space-between;margin-bottom:8px;">' +
        '<div class="row">' + badges + '</div>' +
        '<div class="row">' + starBtn + (mode==='exam'&&!isSubmitted||q.invalidKey?'':srQPinButton(srQKey(q.id),'sbtn')) + renderBookmarkBtn(q.id) + questionReports.control(q.id,mode==='exam'?'모의고사':mode==='instant'?'즉시 채점':'학습',q.chId,{number:(qIdx+1)+'번',part:q.years,order,blind:blindPlan}) + (mode==='exam'&&!isSubmitted?'':renderAdminEditBtn(q.id, q.modeForm?findItemById(q.id)?.kind||'Q':'Q')) + '</div>' +
      '</div>' +
      modeSetHeader(q,sItem)+
      '<div class="q-stem">' + kspStem(q) + '</div>' +
      renderImgsHtml(q.qImgs, '문항 제시 자료',q.source==='pred') +
      (q.modeForm?.optionSetId?'<b class="mf-options">공통 보기</b>':'')+optsHtml +
      expHtml +
      actionRow +
    '</div>';
  }

  /* ===== RENDERING: SETUP & ACTIVE SESSION ===== */
  function renderQuizTab() {
    if (state.session) return renderActiveSession();
    if(XP.route!=='free')return xpModes();
    var counts = getChapterCounts();
    var volHtml = '';
    for (var v = 0; v < VOLUMES.length; v++) {
      var vo = VOLUMES[v];
      var isOpen = !!state.openVols[vo.vol];
      var vTotal = 0, vSel = 0;
      var chHtml = '';
      for (var c = 0; c < vo.chapters.length; c++) {
        var ch = vo.chapters[c];
        var cnt = (counts.q[ch.id] || 0) + (!state.mode || state.mode === 'study' ? (counts.e[ch.id] || 0) : 0);
        vTotal += cnt;
        var isOn = !!state.selChs[ch.id];
        if (isOn) vSel += cnt;
        chHtml += '<button type="button" class="ch-item ' + (isOn ? 'on' : (cnt === 0 ? 'off' : '')) + '" aria-pressed="' + isOn + '" onclick="app.toggleCh(\'' + ch.id + '\')">' +
          '<span class="ch-name">' + (isOn ? '☑ ' : '☐ ') + esc(ch.name) + '</span>' +
          '<span class="bdg ' + (cnt > 0 ? 'b-pri' : 'b-mut') + '">' + cnt + '</span>' +
        '</button>';
      }
      volHtml += '<div class="vol-block">' +
        '<div class="vol-hd">' +
          '<button type="button" style="flex:1;text-align:left;font-weight:800;font-size:13.4px;" onclick="app.toggleVol(' + vo.vol + ')">' +
            (isOpen ? '▼ ' : '▶ ') + esc(vo.title) + ' <span class="bdg b-mut">' + vSel + ' / ' + vTotal + '문항</span>' +
          '</button>' +
          '<button type="button" class="sbtn" onclick="app.selectVolAll(' + vo.vol + ')">권 전체선택</button>' +
        '</div>' +
        (isOpen ? '<div class="ch-grid">' + chHtml + '</div>' : '') +
      '</div>';
    }

    var hasChapters = Object.values(state.selChs).some(Boolean);
    var availCnt = filterPool().length;
    var startLabel = !state.mode && !hasChapters ? '단원과 풀이 모드를 선택해 주세요' :
      !state.mode ? '풀이 모드를 선택해 주세요' : !hasChapters ? '출제 단원을 선택해 주세요' :
      availCnt ? '시작하기 · ' + availCnt + '문항' : '조건에 맞는 문항이 없습니다';
    var modes = [
      { id: 'study', icon: '📖', title: '학습 모드', desc: '기출 문제를 읽고 답과 해설 도판을 확인합니다.' },
      { id: 'instant', icon: '⚡', title: '즉시 채점 모드', desc: '한 문제씩 풀고 바로 정답과 해설을 확인합니다.' },
      { id: 'exam', icon: '📝', title: '실전 모의고사 모드', desc: '모든 문제를 푼 뒤 제출하면 점수와 해설을 확인할 수 있습니다.' }
    ];
    var modeHtml = '';
    for (var m = 0; m < modes.length; m++) {
      var md = modes[m];
      modeHtml += '<button type="button" class="mode-card ' + (state.mode === md.id ? 'on' : '') + '" aria-pressed="' + (state.mode === md.id) + '" onclick="app.setMode(\'' + md.id + '\')">' +
        '<div style="font-size:18px;">' + md.icon + '</div>' +
        '<div><div style="font-weight:900;font-size:13.5px;">' + esc(md.title) + '</div>' +
        '<div style="font-size:11.8px;color:var(--mut);margin-top:2px;">' + esc(md.desc) + '</div></div>' +
      '</button>';
    }

    var filters = [
      ['all', '전체 문항'], ['unsolved', '안 푼 문항'], ['wrong', '오답노트만'],
      ['bm', '관심문항 🔖'], ['recent5', '최근 5개년(2021~)'], ['photo', '사진·슬라이드 문항']
    ];
    var fHtml = '';
    for (var f = 0; f < filters.length; f++) {
      fHtml += '<button type="button" class="pill ' + (state.srcFilter === filters[f][0] ? 'on' : '') + '" onclick="app.setFilter(\'' + filters[f][0] + '\')">' + filters[f][1] + '</button>';
    }

    var qNums = ['10', '20', '30', '50', '100', 'all'];
    var cntHtml = '';
    for (var n = 0; n < qNums.length; n++) {
      var lbl = qNums[n] === 'all' ? '전체' : (qNums[n] + '문항');
      cntHtml += '<button type="button" class="pill ' + (state.qCount === qNums[n] ? 'on' : '') + '" onclick="app.setQCount(\'' + qNums[n] + '\')">' + lbl + '</button>';
    }

    return '<div class="grid-setup">' + xpTop() +
      '<div class="card">' +
        '<div class="card-hd">' +
          '<div><h2 style="margin:0;font-size:14.5px;font-weight:900;">1. 출제 단원 선택 (6권 · 33개 단원)</h2></div>' +
          '<div class="row">' +
            '<button type="button" class="sbtn" onclick="app.selectAllCh(true)">전체 선택</button>' +
            '<button type="button" class="sbtn" onclick="app.selectAllCh(false)">선택 해제</button>' +
          '</div>' +
        '</div>' +
        volHtml +
      '</div>' +
      '<div class="stack">' +
        '<div class="card pad stack">' +
          '<h2 style="margin:0;font-size:14.5px;font-weight:900;">2. 풀이 / 학습 모드</h2>' +
          modeHtml +
        '</div>' +
        '<div class="card pad stack">' +
          (state.mode ?
          '<h2 style="margin:0;font-size:14.5px;font-weight:900;">3. 문항 필터 및 옵션</h2>' +
          '<div class="row">' + fHtml + '</div>' +
          (state.mode !== 'study' ? (
            '<div class="stack" style="margin-top:4px;">' +
              '<div style="font-size:12px;font-weight:800;color:var(--sub);">출제 문항 수</div>' +
              '<div class="row">' + cntHtml +
                '<input type="number" min="1" max="2500" placeholder="직접입력" value="' + (qNums.indexOf(state.qCount) === -1 ? esc(state.qCount) : '') + '" ' +
                'style="width:82px;padding:6px 8px;border-radius:8px;border:1.5px solid var(--line-s);font-weight:800;" onchange="app.setQCount(this.value)">' +
              '</div>' +
              '<div class="row">' +
                '<button type="button" class="sbtn ' + (state.hideOutdated ? 'on' : '') + '" onclick="app.togOpt(\'hideOutdated\')">✓ 구판(Out-of-date) 제외</button>' +
                (state.mode==='exam'?'<span class="bdg b-mut">동일 중복 문항 제외</span>':'<button type="button" class="sbtn '+(state.preventDup?'on':'')+'" onclick="app.togOpt(\'preventDup\')">✓ 기존 중복 문항 연속 방지</button>') +
                '<button type="button" class="sbtn ' + (state.shuffleQ ? 'on' : '') + '" onclick="app.togOpt(\'shuffleQ\')">🔀 문제 순서 섞기</button>' +
                '<button type="button" class="sbtn ' + (state.shuffleOpt ? 'on' : '') + '" onclick="app.togOpt(\'shuffleOpt\')">🔀 선지 순서 섞기</button>' +
              '</div>' +
            '</div>'
          ) : (
            '<div class="row" style="margin-top:4px;">' +
              '<button type="button" class="sbtn ' + (!state.studyHideAns ? 'on' : '') + '" onclick="app.setStudyHideAns(false)">📖 정답·해설 항상 펼치기</button>' +
              '<button type="button" class="sbtn ' + (state.studyHideAns ? 'on' : '') + '" onclick="app.setStudyHideAns(true)">🙈 정답·해설 가리기(클릭해 확인)</button>' +
            '</div>'
          )) : '') +
          '<button type="button" class="cta-btn" '+(availCnt?'':'disabled')+' onclick="app.start()">'+startLabel+'</button>' +
        '</div>' +
      '</div>' +
    '</div>';
  }

  function renderActiveSession() {
    var ses = state.session;
    var items = ses.items;
    var timerBadge = (ses.mode === 'exam')
      ? '<span id="examTimerVal" class="bdg b-warn" style="font-size:12px;">⏱ ' + formatSec(ses.elapsedSec || 0) + '</span>'
      : '';
    var topBar = '<div class="card pad" style="margin-bottom:14px;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;">' +
      '<div class="row">' +
        '<button type="button" class="sbtn" onclick="app.exitSession()">← 단원 설정으로</button>' +
        '<span class="bdg b-pri">' + (ses.mode === 'study' ? '📖 학습 모드' : (ses.mode === 'instant' ? '⚡ 즉시 채점 모드' : '📝 실전 모의고사 모드')) + '</span>' +
        '<span class="bdg b-mut">총 ' + items.length + '문항</span>' +
        timerBadge +
      '</div>' +
      '<div class="row">' +
        (ses.mode === 'study' ? (
          '<button type="button" class="sbtn ' + (!state.studyHideAns ? 'on' : '') + '" onclick="app.setStudyHideAns(false)">정답·해설 항상 펼치기</button>' +
          '<button type="button" class="sbtn ' + (state.studyHideAns ? 'on' : '') + '" onclick="app.setStudyHideAns(true)">정답·해설 가리기(클릭해 확인)</button>' +
          '<button type="button" class="sbtn ' + (state.studyView === 'card' ? 'on' : '') + '" onclick="app.setStudyView(\'card\')">1문항씩 보기</button>' +
          '<button type="button" class="sbtn ' + (state.studyView === 'list' ? 'on' : '') + '" onclick="app.setStudyView(\'list\')">연속 스크롤 보기</button>'
        ) : '') +
        (ses.mode === 'exam' && !ses.submitted && !ses.prior ? '<button type="button" class="sbtn ok" onclick="app.openSubmitConfirm()">🏁 모의고사 최종 제출</button>' : '') +
      '</div>' +
    '</div>';

    if(ses.prior)topBar+='<div class="card pad xp-gap">검수 전 시험지입니다. 기존 답안과 보류 표시만 확인할 수 있습니다. 제출과 재채점은 제한됩니다.</div>';
    /* Continuous Study Scroll View */
    if (ses.mode === 'study' && state.studyView === 'list') {
      var listHtml = '';
      for (var i = 0; i < items.length; i++) {
        var obj = modeItem(items[i]);
        if (!obj) continue;
        listHtml += (obj.kind === 'E')
          ? renderExcludedCard(obj, (i + 1) + ' / ' + items.length, true, '')
          : renderQuestionCard(obj, items[i], i, items.length, 'study', false, true);
      }
      return topBar + '<div class="stack">' + listHtml + '</div>';
    }

    /* Post-Submit Exam Score Summary */
    var scoreBanner = '';
    if (ses.mode === 'exam' && ses.submitted) {
      var okCnt = 0;
      for (var k = 0; k < items.length; k++) if (items[k].isOk) okCnt++;
      var pct = Math.round((okCnt / items.length) * 100);
      scoreBanner = '<div class="card pad" style="margin-bottom:14px;background:#eef2ff;border-color:#818cf8;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;">' +
        '<div><div style="font-size:16px;font-weight:900;color:#1e1b4b;">📊 모의고사 채점 결과: ' + okCnt + ' / ' + items.length + '점 (' + pct + '%) · 소요시간 ' + formatSec(ses.elapsedSec || 0) + '</div>' +
        '<div style="font-size:12px;color:#4338ca;">틀린 문항은 내 오답노트에 자동 등록되었습니다. 우측 번호판을 눌러 문항별 해설을 확인하세요.</div></div>' +
        '<div class="row">' +
          '<button type="button" class="sbtn ' + (ses.reviewFilter === 'all' ? 'on' : '') + '" onclick="app.setReviewFilter(\'all\')">전체 문항</button>' +
          '<button type="button" class="sbtn ' + (ses.reviewFilter === 'wrong' ? 'on' : '') + '" onclick="app.setReviewFilter(\'wrong\')">틀린 문항만</button>' +
        '</div></div>';
    }

    var curItem = items[ses.idx];
    var curObj = curItem ? modeItem(curItem) : null;
    var exNavFooter = '<div class="row" style="justify-content:space-between;margin-top:8px;padding-top:12px;border-top:1px solid #fed7aa;">' +
      '<button type="button" class="sbtn" style="padding:9px 14px;" ' + (ses.idx === 0 ? 'disabled' : '') + ' onclick="app.moveIdx(' + (ses.idx - 1) + ')">← 이전 문항</button>' +
      '<button type="button" class="sbtn" style="padding:9px 14px;" ' + (ses.idx >= items.length - 1 ? 'disabled' : '') + ' onclick="app.moveIdx(' + (ses.idx + 1) + ')">다음 문항 →</button>' +
    '</div>';
    var leftHtml = !curObj
      ? '<div class="card pad">문항이 삭제되었거나 존재하지 않습니다.</div>'
      : (curObj.kind === 'E'
          ? renderExcludedCard(curObj, (ses.idx + 1) + ' / ' + items.length, true, exNavFooter)
          : renderQuestionCard(curObj, curItem, ses.idx, items.length, ses.mode, ses.submitted, true));

    var cells = '';
    for (var g = 0; g < items.length; g++) {
      var gi = items[g];
      var gObj = modeItem(gi);
      if (ses.submitted && ses.reviewFilter === 'wrong' && gi.isOk) continue;
      var cCls = 'q-cell';
      if (g === ses.idx) cCls += ' curr';
      var revealed = (ses.mode === 'instant' && gi.graded) || (ses.mode === 'exam' && ses.submitted);
      if (revealed) cCls += gi.isOk ? ' res-ok' : ' res-ng';
      else if (gi.flagged) cCls += ' hold';
      else if (gObj && gObj.kind === 'Q' && ses.mode !== 'study' && isSelectionComplete(gi, gObj)) cCls += ' done';
      var hasBm = state.uData.bookmarks.indexOf(gi.refId) !== -1;
      var gridResult = pencilResult(gi, revealed);
      var gridLabel = '';
      if (typeof gridResult === 'boolean') {
        cCls += ' pc-grid';
        gridLabel = ' aria-label="' + (g + 1) + '번 ' + (gridResult ? '정답' : '오답') + (hasBm ? ', 관심문항' : '') + '"';
      }
      cells += '<button type="button" class="' + cCls + '"' + gridLabel + ' onclick="app.moveIdx(' + g + ')">' +
        (g + 1) + (gi.flagged && !revealed ? '★' : '') +
        (hasBm ? '<span class="bm-dot"></span>' : '') +
      '</button>';
    }

    var rightHtml = '<div class="card pad nav-panel stack">' +
      '<div style="font-weight:900;font-size:13.5px;display:flex;justify-content:space-between;">' +
        '<span>문항 번호판</span><span style="font-size:11.5px;color:var(--mut);">' + (ses.idx + 1) + ' / ' + items.length + '</span>' +
      '</div>' +
      '<div style="font-size:11px;color:var(--mut);">파랑: 표기완료 · 노랑(★): 미완료/보류 · 분홍점: 관심문항 (단축키: 1~8 선택/해제, ←/→ 이동)</div>' +
      '<div class="q-grid">' + cells + '</div>' +
    '</div>';

    return topBar + xpReport(ses) + scoreBanner + '<div class="grid-quiz"><div>' + leftHtml + '</div>' + rightHtml + '</div>';
  }

  /* ===== RENDERING: TAB 2 (WRONG NOTES, BOOKMARKS, STATS) & TAB 3 (EXCLUDED) ===== */
  function renderNotesTab() {
    var missingExpected=xpMissing();
    var wIds = Object.keys(state.uData.wrongNotes || {}).sort();
    var bIds = (state.uData.bookmarks || []).slice().sort();
    var subBar = '<div class="card pad" style="margin-bottom:14px;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;">' +
      '<div class="row">' +
        '<button type="button" class="pill ' + (state.notesSub === 'wrong' ? 'on' : '') + '" onclick="app.setNotesSub(\'wrong\')">내 오답노트 (' + wIds.length + ')</button>' +
        '<button type="button" class="pill ' + (state.notesSub === 'bm' ? 'on' : '') + '" onclick="app.setNotesSub(\'bm\')">내 관심문항 🔖 (' + bIds.length + ')</button>' +
        '<button type="button" class="pill ' + (state.notesSub === 'stats' ? 'on' : '') + '" onclick="app.setNotesSub(\'stats\')">파트별 학습통계</button>' +
      '</div>' +
      (state.notesSub === 'wrong' && wIds.length ? '<button type="button" class="sbtn err" style="padding:8px 14px;" onclick="app.retryWrongNotes()">🔥 오답만 다시 풀기 (' + wIds.length + '문항)</button>' : '') +
    '</div>';

    if (state.notesSub === 'stats') {
      subBar+=missingExpected+'<div class="card pad xp-gap"><button class="sbtn on" onclick="app.plusRoute(\'weak\')">취약 단원 분석과 복습</button></div>';
      var rows = '';
      for (var v = 0; v < VOLUMES.length; v++) {
        for (var c = 0; c < VOLUMES[v].chapters.length; c++) {
          var ch = VOLUMES[v].chapters[c];
          var qs = modeRows('study').filter(q=>q.kind==='Q'||modeBank.exam.has(q.id)||state.uData.solved[q.id]).concat(StudyBank.questions()).filter(function(q) { return q.chId === ch.id; });
          if (!qs.length) continue;
          var solvedCnt = 0, okCnt = 0, wrCnt = 0;
          for (var i = 0; i < qs.length; i++) {
            var sv = state.uData.solved[qs[i].id];
            if (sv) { solvedCnt++; if (sv.ok) okCnt++; }
            if (state.uData.wrongNotes[qs[i].id]) wrCnt++;
          }
          var pct = Math.round((solvedCnt / qs.length) * 100);
          var acc = solvedCnt ? Math.round((okCnt / solvedCnt) * 100) : 0;
          rows += '<div class="card pad stack">' +
            '<div class="row" style="justify-content:space-between;">' +
              '<span style="font-weight:900;">' + esc(ch.name) + '</span>' +
              '<span style="font-size:12px;font-weight:800;color:var(--sub);">풀이 ' + solvedCnt + '/' + qs.length + ' (' + pct + '%) · 정답률 ' + acc + '% · 오답노트 ' + wrCnt + '</span>' +
            '</div>' +
            '<div class="prog-track"><div class="prog-bar" style="width:' + pct + '%;"></div></div>' +
          '</div>';
        }
      }
      return subBar + '<div class="stack">' + (rows || '<div class="card pad">수록된 문항이 없습니다.</div>') + '</div>';
    }

    var targetIds = state.notesSub === 'wrong' ? wIds : bIds;
    if (!targetIds.length) {
      return subBar + '<div class="card pad" style="text-align:center;color:var(--mut);padding:36px;">' +
        (state.notesSub === 'wrong' ? '등록된 오답 문항이 없습니다. (오답은 직접 [✓ 오답노트에서 해제]를 누르기 전까지 영구 유지됩니다.)' : '등록된 관심문항(🔖)이 없습니다.') +
      '</div>';
    }
    var cards = '';
    for (var t = 0; t < targetIds.length; t++) {
      var obj = findItemById(targetIds[t]);
      if (!obj) continue;
      if (obj.kind === 'E') {
        cards += renderExcludedCard(obj, (t + 1) + ' / ' + targetIds.length, false, '');
      } else {
        var dummyItem = { refId: obj.id, kind: 'Q', optOrder: obj.options.map(function(_, idx) { return idx + 1; }), picked: [], graded: true, isOk: true };
        cards += renderQuestionCard(obj, dummyItem, t, targetIds.length, 'study', false, false);
      }
    }
    return subBar + missingExpected + '<div class="stack">' + cards + '</div>';
  }

  function renderExcludedTab() {
    const excluded=EXCLUDED.filter(q=>!modeBank.aliases.has(q.id));
    if (!excluded.length) {
      return '<div class="card pad" style="text-align:center;color:var(--mut);padding:36px;">미복원·미확정 보관함에 문항이 없습니다.</div>';
    }
    var html = '<div class="stack">';
    for (var i = 0; i < excluded.length; i++) html += renderExcludedCard(excluded[i], (i + 1) + ' / ' + excluded.length, false, '');
    html += '</div>';
    return html;
  }

  function renderMain() {
    var root = document.getElementById('viewRoot');
    if (!root) return;
    if (state.tab === 'quiz') root.innerHTML = renderQuizTab();
    else if (state.tab === 'notes') root.innerHTML = renderNotesTab();
    else root.innerHTML = renderExcludedTab();
    if(state.session&&state.tab==='quiz')xpGrid(root);
  }
  function renderAll() { renderHeader(); renderMain(); }


function kspStem(q){
 let value=esc(q.stem);
 if(q.sourceOrigin==='ksp')for(const part of q.emphasis||[]){
  if(part.tag!=='u'||!part.value)continue;
  const term=esc(part.value);
  if(value.split(term).length===2)value=value.replace(term,()=>'<u>'+term+'</u>');
 }
 return value;
}

  // Read only textbook content. CBT account/profile data never enter this cache.
  const StudyBank = (function () {
    const endpoint = 'https://script.google.com/macros/s/AKfycbx1tftsEbakcByBhCIp9NS8wa7iL_l9JiAK9Yc9R_ie3ysZktnzPHGulo1UM3vfgns/exec';
    const cacheName = 'PathologyBoardStudyBankV1';
    const cacheStore = 'content';
    const maxParallel = 3;
    const packs = new Map(), byId = new Map(), refIndex = new Map();
    const asArray = x => Array.isArray(x) ? x : [];
    const objects = x => x && typeof x==='object' ? Object.entries(x) : [];
    const text = x => (typeof x==='string' || typeof x==='number') ? String(x).trim() : '';
    const enabled = x => x===true || x===1 || /^(true|yes|1)$/i.test(text(x));
    const id = x => /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,169}$/.test(text(x)) ? text(x) : '';
    const ch = x => {
      const v=text(x).toLowerCase(), m=v.match(/^ch(0?[1-9]|1\d|2\d)$/);
      return m?'ch'+String(Number(m[1])).padStart(2,'0'):/^(?:cy01|cy02|fo01|prac)$/.test(v)?v:'';
    };
    const vol = k => (k==='prac'?1:k==='fo01'?6:/^cy/.test(k)?5:
      Number(k.slice(2))<=10?1:Number(k.slice(2))<=19?2:Number(k.slice(2))<=24?3:4);
    const plain = x => text(x).replace(/\[\[([^\]|]+)\|[a-z]+\]\]/gi,'$1')
      .replace(/!!([^!\n]+)!!|\{\{([^}]+)\}\}|\*\*([^*]+)\*\*|<<([^<>]*)>>/g,'$1$2$3$4')
      .replace(/<br\s*\/?>/gi,'\n').replace(/<\/?(?:sub|sup|i|b|em|strong)>/gi,'')
      .replace(/<\/?(?:script|iframe|object|embed|svg|img)\b[^<>\n]*>/gi,'').trim();
    const keyFor = value => id(value).toUpperCase();
    let catalog=[], loading=null, reading=null, saving=Promise.resolve(), storeReady=false;
    let offline=false, error='', database=null, lastChecked=0;
    let skipped=0, duplicates=0, linkedCount=0;
    let lastFailure=new Set(), progressFns=new Set(), progress=[0,0];
    function photoList(input, fallback) {
      const result=[], seen=new Set();
      for (const obj of asArray(input)) {
        const raw=text(typeof obj==='string'?obj:obj && (obj.id || obj.imageDriveId || obj.image_drive_id || obj.url));
        const urlMatch=raw.match(/^https:\/\/(?:drive\.google\.com|lh3\.googleusercontent\.com)\/(?:file\/d\/|d\/|[^?#]*\?(?:[^#]*&)?id=)([a-zA-Z0-9_-]{16,200})(?=[/?&#=]|$)/);
        const driveId=urlMatch?urlMatch[1]:raw;
        if(!/^[a-zA-Z0-9_-]{16,200}$/.test(driveId) || seen.has(driveId))continue;
        seen.add(driveId);
        result.push({id:driveId,label:plain(obj.label)||fallback});
      }
      return result;
    }
    function answerNumbers(q, options) {
      const input=q.answers!==undefined?q.answers:q.answer;
      const choices=Array.isArray(input)?input:(typeof input==='string'?input.split(/[,;|]/):[input]);
      if(!choices.length)return null;
      const result=[];
      for(const a of choices) {
        const token=text(a).toUpperCase();
        let index=0;
        if(/^[1-8]$/.test(token)) index=Number(token);
        else if(/^[A-H]$/.test(token)) {
          const withLetters=options.some(o=>o && o.letter);
          index=withLetters?options.findIndex(o=>o&&text(o.letter).toUpperCase()===token)+1:token.charCodeAt(0)-64;
        }
        if(index<1||index>options.length||result.includes(index))return null;
        result.push(index);
      }
      if(q.requiredCount!=null && String(q.requiredCount).trim()!=='' &&
        (!/^[1-8]$/.test(text(q.requiredCount))||Number(q.requiredCount)!==result.length))return null;
      return result.sort((a,b)=>a-b);
    }
    function prepareQuestion(q, chapterId, qid, origin) {
      const stem=plain(q.stem), raw=asArray(q.options);
      if(!qid || !stem || raw.length<2 || raw.length>8)return null;
      const options=raw.map(o=>({t:plain(o&&typeof o==='object'?(o.t||o.text):o),r:false}));
      if(options.some(o=>!o.t)||new Set(options.map(o=>o.t.normalize('NFKC').toLowerCase())).size!==options.length)return null;
      for(const field of ['letter','id']){
        const ids=raw.map(o=>text(o?.[field]).toUpperCase()).filter(Boolean);
        if(ids.length&&(ids.length!==raw.length||new Set(ids).size!==ids.length))return null;
      }
      const answers=answerNumbers(q,raw);
      if(!answers)return null;
      const images=asArray(q.qImgs).slice();
      const legacy=q.imageDriveId||q.image_drive_id;
      if(legacy)images.push({id:legacy,label:q.imageFile||q.image_file});
      const qImgs=photoList(images,'문항 제시 도판'),expImgs=photoList(q.expImgs,'해설 도판');
      if((q.qImgs!=null&&!Array.isArray(q.qImgs))||
          (images.length||enabled(q.hasImage)||enabled(q.has_image))&&!qImgs.length||
          images.some(obj=>!photoList([obj],'').length))return null;
      const explanation=[q.imageDescKo||q.image_desc_ko,q.explanation,q.currentNoteKo||q.current_note_ko].map(plain).filter(Boolean).join('\n\n');
      return {kind:'Q',id:'PX:'+qid,source:'pred',sourceType:'expected',qid,vol:vol(chapterId),chId:chapterId,
        sourceOrigin:origin,lockChoiceOrder:origin!=='expected'||enabled(q.lockChoiceOrder),
        emphasis:origin==='ksp'?asArray(q.emphasis).filter(e=>e?.tag==='u'&&text(e.value)).map(e=>({tag:'u',value:text(e.value)})):[],
        years:origin==='ksp'?'학회 자가평가 · '+plain(q.section):origin==='review'?'Robbins Review':'직접 만든 예상문제',latestYear:0,isRType:answers.length>1,requiredCount:answers.length,
        isOutOfDate:enabled(q.isOutOfDate),dupGroup:id(q.dupGroup),relGroup:plain(q.relGroup).slice(0,160),
        stem,options,answers,explanation,conceptsHtml:'',qImgs,expImgs,rawText:'',
        planId:id(q.planId),level:['recall','judgement','solution'].includes(q.level)?q.level:'',
        section:plain(q.section),cardIds:[...new Set([q.cardId,q.sourceCardId,...asArray(q.cardIds),...asArray(q.sourceCardIds)].map(id).filter(Boolean))]};
    }
    function project(p, fromCache) {
      if(!p || !id(p.packId) || !Array.isArray(p.questions) && !Array.isArray(p.cards))return null;
      const chapterId=ch(p.chapterId || text(p.packId).split('_')[0]);if(!chapterId)return null;
      const cards=asArray(p.cards).map(c=>({
        cardId:id(c&&c.cardId),title:plain(c&&c.title),section:plain(c&&c.section),
        relatedQids:asArray(c&&c.relatedQids).map(id).filter(Boolean),
        figIds:asArray(c&&c.figIds).map(id).filter(Boolean)
      }));
      const figures=objects(p.figures).map(([k,v])=>[id(k),asArray(v&&v.relatedQids).map(id).filter(Boolean)]).filter(kv=>kv[0]);
      const board=new Set();
      for(const [k,b] of objects(p.boardQuestions)){
        for(const v of [Array.isArray(p.boardQuestions)?'':k,b&&b.id,b&&b.qid]) if(id(v))board.add(id(v));
      }
      if(fromCache) {
        asArray(p.linkedIds).map(id).filter(Boolean).forEach(x=>board.add(x));
        for(const f of asArray(p.figureLinks))if(Array.isArray(f)&&id(f[0]))figures.push([id(f[0]),asArray(f[1]).map(id).filter(Boolean)]);
      }
      const item={packId:id(p.packId),chapterId,partTitle:plain(p.partTitle),packOrder:parseInt(p.packOrder,10)||0,
        cards,figureLinks:figures,linkedIds:Array.from(board),questions:[],
        sourceSchema:fromCache?p.sourceSchema:2,skipped:fromCache?Number(p.skipped)||0:0};
      const knownPast=new Set(item.linkedIds.map(keyFor));
      for(const q of asArray(p.questions)) {
        if(!q||typeof q!=='object'){item.skipped++;continue;}
        const qid=id(q.qid||q.id), type=text(q.sourceType), tag=type+' '+text(q.sourceBadge);
        const origin=/^KSP_/i.test(qid)||q.sourceOrigin==='ksp'?'ksp':
          /^RC4[_:-]/i.test(qid)||q.sourceOrigin==='review'||/review|리뷰/i.test(tag)||enabled(q.isReview)?'review':'expected';
        if(q.examHoldReasons?.length || (q.reviewedAnswer!=null && text(q.reviewedAnswer) &&
            String(answerNumbers({answer:q.reviewedAnswer},asArray(q.options)))!==String(answerNumbers(q,asArray(q.options))))) {
          item.skipped++;continue;
        }
        if(!qid || (type && !/^(?:expected|predicted|prediction|예상|예상문제|review|ksp)$/i.test(type)) ||
          knownPast.has(keyFor(qid)) || /기출|\b(?:past|board|excluded|cbt)\b/i.test(tag) ||
          /^Q\d{4,}$/i.test(qid) || q.kind==='E' || enabled(q.isBoard)) {item.skipped++;continue;}
        const result=prepareQuestion(q,chapterId,qid,origin);
        if(result)item.questions.push(result);else item.skipped++;
      }
      return item;
    }
    // Board explanations can be opened before IndexedDB hydration finishes.
    applyLectureLinks(refIndex, packs, byId);
    linkedCount = Array.from(refIndex.keys()).filter(k=>!k.startsWith('PX:')).length;
    window.addEventListener('storage',event=>{
      if(event.key==='robbins_manifest_v1')applyLectureLinks(refIndex, packs, byId);
    });
    function reindex() {
      byId.clear(); refIndex.clear();
      skipped=duplicates=linkedCount=0;
      const seen=new Map(), identities=new Map(), conflicts=new Set();
      const sorted=[...packs.values()].map(v=>v.pack).sort((a,b)=>a.packOrder-b.packOrder||a.packId.localeCompare(b.packId));
      for (const p of sorted) {
        const {packId,chapterId,partTitle}=p;
        skipped+=p.skipped;
        const board=new Map(), known=new Set(p.linkedIds.map(keyFor));
        const byFigure=new Map(p.figureLinks);
        const link=(key,i)=>{
          key=keyFor(key); if(!key)return;
          if(!board.has(key))board.set(key,new Set());
          if(i>=0)board.get(key).add(i);
        };
        p.cards.forEach((c,i)=>{
          c.relatedQids.forEach(k=>link(k,i));
          c.figIds.forEach(fid=>asArray(byFigure.get(fid)).forEach(k=>link(k,i)));
        });
        for(const k of known)link(k,-1);
        const meta=i=>{
          const c=p.cards[i];
          return {packId,chapterId,partTitle,cardId:c?c.cardId:'',pageIndex:i<0?0:i,title:c&&c.title||partTitle};
        };
        function append(key,i){
          key=keyFor(key);if(!key)return;
          if(!refIndex.has(key))refIndex.set(key,[]);
          const list=refIndex.get(key);
          if(!list.some(m=>m.packId===packId && m.pageIndex===Math.max(0,i)))list.push(meta(i));
        }
        for (const [k,indexes] of board){
          if(indexes.size)indexes.forEach(i=>append(k,i));else append(k,-1);
        }
        for(const q of p.questions) {
          const code=keyFor(q.id);
          if(!code){skipped++;continue;}
          const signature=JSON.stringify([q.stem,q.options.map(o=>o.t),q.qImgs.map(o=>o.id)]);
          if(identities.has(code) && identities.get(code)!==signature) {conflicts.add(code);duplicates++;continue;}
          identities.set(code,signature);
          if(seen.has(signature)){
            const other=seen.get(signature);
            if(String(other.answers)!==String(q.answers))conflicts.add(keyFor(other.id));
            duplicates++;
            if(keyFor(other.id)!==code) continue;
          } else {
            seen.set(signature,q);
            byId.set(code,q);
          }
          const ids=new Set(q.cardIds);
          const targets=p.cards.map((c,i)=>ids.has(c.cardId)||c.relatedQids.includes(q.qid)?i:-1).filter(i=>i>=0);
          if(!targets.length && q.section) {
            const heading=q.section.replace(/\s*\((?:기출|Fig\.)[^)]*\)\s*$/i,'').trim();
            const match=p.cards.findIndex(c=>c.section===q.section||c.title===q.section||c.section===heading);
            if(match>=0)targets.push(match);
            else {
              // Only select an illustration's paragraph if the question actually cites it.
              const mentions=new Set();
              q.section.replace(/\b(fig(?:ure)?|table)\.?\s*(\d+)\.(\d+)/gi,(_,kind,unit,no)=>{
                mentions.add((/^t/i.test(kind)?'table-':'fig-')+unit+'-'+no);return _;
              });
              if(mentions.size)p.cards.forEach((c,i)=>{if(c.figIds.some(fid=>mentions.has(fid.toLowerCase())))targets.push(i);});
            }
          }
          if(targets.length)targets.forEach(i=>append(code,i)); else append(code,-1);
          q.studyMeta=refIndex.get(code)[0];
        }
      }
      // Cached figure references and repeated section headings must not
      // replace a verified paragraph, even after a manual import or refresh.
      applyLectureLinks(refIndex, packs, byId);
      for(const k of conflicts){if(byId.delete(k))skipped++;refIndex.delete(k);}
      for(const k of refIndex.keys())if(!k.startsWith('PX:'))linkedCount++;
    }
    // The manifest contains no credentials. Only chapter metadata and sanitized
    // question/paragraph projections are stored, never the reader's profiles.
    function parseCatalog(data) {
      const list=new Map(), sig=text(data&&data.signature);
      for(const v of asArray(data&&data.packsMeta)){
        const pid=id(v&&v.packId), chapterId=ch(v&&(v.chapterId||pid.split('_')[0]));
        if(!pid||!chapterId)continue;
        list.set(pid,{packId:pid,chapterId,version:text(v.version||v.updated)||sig||'untagged',
          n:Number.isInteger(v.qCount)?v.qCount:(Number.isInteger(v.n)?v.n:null)});
      }
      return Array.from(list.values());
    }
    function groups(){
      const g=new Map();
      for(const item of catalog){
        if(!g.has(item.chapterId))g.set(item.chapterId,[]);
        g.get(item.chapterId).push(item);
      }
      return g;
    }
    function missingItem(m){return !packs.has(m.packId)||packs.get(m.packId).pack.chapterId!==m.chapterId;}
    function outdated(m) {
      if(missingItem(m))return true;
      const v=packs.get(m.packId);
      return v.pack.sourceSchema!==2 || !v.version || v.version!==m.version;
    }
    function status(){
      const chapters=Array.from(new Set(Array.from(packs.values(),v=>v.pack.chapterId))).sort();
      const g=groups(), total=new Set([...g.keys(),...chapters]).size;
      const missing=[], stale=[];
      g.forEach((list,c)=>{
        if(list.some(missingItem))missing.push(c);
        if(missing.indexOf(c)<0 && (lastFailure.has(c)||list.some(outdated)))stale.push(c);
      });
      const counts={},sources={expected:0,review:0,ksp:0};
      byId.forEach(q=>{counts[q.chId]=(counts[q.chId]||0)+1;sources[q.sourceOrigin]++;});
      return {count:byId.size,chapters,counts,loaded:total-missing.length,total,missing,stale,
        skipped,sources,duplicates,linkedCount,packCount:packs.size,cached:storeReady,
        loading:!!loading,offline,error};
    }
    function openCache(name, own){
      return new Promise(resolve=>{
        if(typeof indexedDB==='undefined')return resolve(null);
        let finished=false;
        const timer=setTimeout(()=>finish(null),3500);
        function finish(db){
          if(finished){if(db)db.close();return;}
          finished=true; clearTimeout(timer); resolve(db);
        }
        try{
          const req=indexedDB.open(name);
          req.onupgradeneeded=e=>{
            if(!own){e.target.transaction.abort();return;}
            e.target.result.createObjectStore(cacheStore);
          };
          req.onerror=req.onblocked=()=>finish(null);
          req.onsuccess=e=>{
            const db=e.target.result;
            db.onversionchange=()=>{db.close();if(db===database){database=null;storeReady=false;}};
            finish(db);
          };
        }catch(_){finish(null);}
      });
    }
    function readAll(db,store){
      return new Promise(resolve=>{
        if(!db)return resolve([]);
        const timer=setTimeout(()=>resolve([]),4500);
        const done=rows=>{clearTimeout(timer);resolve(rows);};
        try{
          const request=db.transaction(store,'readonly').objectStore(store).getAll();
          request.onsuccess=()=>done(asArray(request.result));
          request.onerror=()=>done([]);
        }catch(_){done([]);}
      });
    }
    function writeCache(changed,removed=[]) {
      const entries=changed.map(k=>packs.get(k)).filter(Boolean);
      const meta={catalog:catalog.slice()};
      saving=saving.then(()=>new Promise(resolve=>{
        if(!database||!storeReady)return resolve();
        const timer=setTimeout(()=>{storeReady=false;resolve();},5000);
        const done=()=>{clearTimeout(timer);resolve();};
        try{
          const tx=database.transaction(cacheStore,'readwrite'), store=tx.objectStore(cacheStore);
          tx.oncomplete=done;
          tx.onerror=tx.onabort=()=>{storeReady=false;done();};
          removed.forEach(k=>store.delete(k));
          entries.forEach(v=>store.put(v,v.pack.packId));
          store.put(meta,'@manifest');
        }catch(_){storeReady=false;done();}
      }));
      return saving;
    }
    async function readCaches(){
      database=await openCache(cacheName,true);
      storeReady=!!database;
      for(const e of await readAll(database,cacheStore)){
        if(!e)continue;
        if(e.catalog){catalog=parseCatalog({packsMeta:e.catalog});continue;}
        const pack=project(e.pack,true);
        if(pack)packs.set(pack.packId,{pack,version:text(e.version),manual:e.manual===true});
      }
      // When both apps are on the same origin the reader may already have
      // cached some sections. Never upgrade or write to its database.
      if(!catalog.length){
        try{
          const raw=localStorage.getItem('robbins_manifest_v1');
          if(raw)catalog=parseCatalog({packsMeta:JSON.parse(raw)});
        }catch(_){}
      }
      if(!catalog.length||catalog.some(missingItem)){
        const source=await openCache('RobbinsPackCacheDB',false);
        const local=await readAll(source,'packs');
        if(source)source.close();
        let known=new Set(catalog.map(x=>x.packId));
        try{
          const raw=localStorage.getItem('robbins_packs_v8');
          if(raw)for(const p of asArray(JSON.parse(raw)))local.push(p);
        }catch(_){}
        for(const p of local){
          if(!p||packs.has(p.packId)||(known.size&&!known.has(p.packId)))continue;
          const pack=project(p,false);
          if(pack)packs.set(pack.packId,{pack,version:'',manual:false});
        }
      }
      reindex();
    }
    async function hydrate(){
      if(!reading)reading=readCaches().catch(()=>{storeReady=false;reindex();});
      await reading;
      return status();
    }
    async function fetchData(action,chapterId){
      const query=action==='manifest'?'action=manifest':'action=chapter&chapterId='+encodeURIComponent(chapterId);
      const ctl=typeof AbortController==='function'?new AbortController():null;
      let timer;
      try {
        const request=fetch(endpoint+'?'+query,{method:'GET',credentials:'omit',cache:'no-store',
          referrerPolicy:'no-referrer',...(ctl?{signal:ctl.signal}:{})}).then(r=>{
          if(r.ok===false)throw Error('bad response');return r.json();
        });
        const data=await Promise.race([request,new Promise((_,reject)=>{
          timer=setTimeout(()=>{if(ctl)ctl.abort();reject(Error('timeout'));},30000);
        })]);
        if(!data||data.ok!==true)throw Error('invalid result');
        return data;
      }finally{clearTimeout(timer);}
    }
    function emit(done,total){
      progress=[done,total];
      progressFns.forEach(fn=>{try{fn(done,total);}catch(_){}});
    }
    async function synchronize(refresh){
      await hydrate();
      if(!refresh && lastChecked && Date.now()-lastChecked<120000 && catalog.length &&
        !catalog.some(outdated) && !lastFailure.size && !offline){emit(groups().size,groups().size);return;}
      offline=false;error='';lastFailure=new Set();
      let next;
      try{
        next=parseCatalog(await fetchData('manifest'));
        if(!next.length)throw Error('empty manifest');
      }catch(_){
        offline=true;
        error=packs.size?'새 목차를 받지 못해 저장된 자료를 사용합니다.':'예상문제 목차를 불러오지 못했습니다. 연결을 확인하거나 학습 자료 JSON을 불러오세요.';
        groups().forEach((_,k)=>lastFailure.add(k));
        emit(0,groups().size);
        return;
      }
      const known=new Set(next.map(m=>m.packId)), obsolete=[];
      catalog=next;
      for(const [k,v] of packs)if(!v.manual&&!known.has(k)){packs.delete(k);obsolete.push(k);}
      const plan=groups(), queue=Array.from(plan.keys()).filter(c=>refresh||plan.get(c).some(outdated));
      let done=plan.size-queue.length;
      emit(done,plan.size);
      await writeCache([],obsolete);
      async function worker(){
        while(queue.length){
          const cid=queue.shift(), entries=plan.get(cid);
          const wanted=new Map(entries.map(r=>[r.packId,r]));
          const changed=[];
          try{
            const data=await fetchData('chapter',cid);
            if(data.chapterId && ch(data.chapterId)!==cid)throw Error('wrong chapter');
            for(const raw of asArray(data.packs)){
              const row=raw&&wanted.get(raw.packId);
              if(!row)continue;
              if(row.n!==null && row.n>0 && asArray(raw.questions).length!==row.n)continue;
              const pack=project(raw,false);
              if(!pack||pack.chapterId!==cid)continue;
              packs.set(pack.packId,{pack,version:row.version||'untagged',manual:false});
              changed.push(pack.packId);wanted.delete(pack.packId);
            }
            if(wanted.size)lastFailure.add(cid);
          }catch(_){lastFailure.add(cid);}
          if(changed.length)await writeCache(changed);
          emit(++done,plan.size);
        }
      }
      await Promise.all(Array.from({length:Math.min(queue.length,maxParallel)},worker));
      reindex();
      if(lastFailure.size)error=lastFailure.size+'개 단원의 최신 자료를 받지 못했습니다. 저장된 문항이 있으면 해당 문항만 사용합니다.';
      lastChecked=Date.now();
    }
    async function load(options={}){
      const cb=options.onProgress;
      if(typeof cb==='function'){
        progressFns.add(cb);
        if(loading){try{cb(...progress);}catch(_){}}
      }
      if(!loading){
        progress=[0,0];
        loading=synchronize(!!options.refresh).catch(()=>{
          reindex();error='예상문제 자료를 모두 읽지 못했습니다. 저장된 범위를 확인하세요.';
        }).finally(()=>{loading=null;});
      }
      try{await loading;return status();}finally{progressFns.delete(cb);}
    }
    async function importData(obj){
      if(loading)await loading;
      await hydrate();
      const input=Array.isArray(obj)?obj:obj&&Array.isArray(obj.packs)?obj.packs:[obj];
      const valid=input.map(p=>project(p,false)).filter(p=>p&&(p.questions.length||p.linkedIds.length||p.cards.some(c=>c.relatedQids.length)));
      if(!valid.length)throw Error('출제 가능한 예상문제나 기출 연결 정보가 있는 학습사이트 단원 JSON이 필요합니다.');
      for(const pack of valid)packs.set(pack.packId,{pack,version:'',manual:true});
      reindex();
      await writeCache(valid.map(p=>p.packId));
      return Object.assign(status(),{imported:valid.length,rejected:input.length-valid.length});
    }
    return Object.freeze({
      load,hydrate,importData,status,endpoint,
      questions:()=>Array.from(byId.values()),
      find:value=>byId.get(keyFor(value))||null,
      metaFor:value=>(refIndex.get(keyFor(typeof value==='object'&&value?value.id:value))||[]).map(m=>({...m}))
    });
  })();


/* 해설에서만 표시하는 연계 자료 */
const xpURLKey='path_cbt_study_url_v1';
function xpSafeURL(s){
  if(!s)return '';
  try{
    const v=new URL(s);
    if(v.username||v.password||v.protocol!=='https:'&&!(v.protocol==='http:'&&['localhost','127.0.0.1'].includes(v.hostname)))return '';
    if(v.origin===window.location.origin&&v.pathname.replace(/index\.html$/,'')===window.location.pathname.replace(/index\.html$/,''))return '';
    v.search='';v.hash='';return v.href;
  }catch(e){return '';}
}
function xpBase(){
  return xpSafeURL(safeGet('path_cbt_study_explicit_v1')) ||
    (window.location.origin==='https://hany0101.github.io' ? 'https://hany0101.github.io/robbins-study/' :
    xpSafeURL(safeGet(xpURLKey)) || 'https://hany0101.github.io/robbins-study/');
}
function xpAct(fn,id){return 'onclick="app.'+fn+'('+esc(JSON.stringify(String(id||'')))+')"';}
// Let the reader resolve the Q number even when this tab has no cached lecture index.
function lectureAddress(base,params,meta){
  const url=new URL(base);
  if(url.origin===location.origin && /^\/robbins-study\/(?:index\.html)?$/.test(url.pathname)){
    // Avoid reusing a reader page cached before the paragraph-link update.
    url.searchParams.set('reader','4');
    if(Number.isInteger(meta?.titleHash) && params.has('card'))params.set('sig',String(meta.titleHash));
  }
  url.hash='cbt-link?'+params.toString();
  return url.href;
}
function xpReaderLink(q){
  const id=String(q.id||''),ch=String(q.chId||modeBank.study.get(id)?.chapter||'');
  const open=temporaryAccess()?'_self':'_blank';
  const base=xpBase(), valid=v=>/^[A-Za-z0-9][A-Za-z0-9_.-]{0,159}$/.test(v||'');
  const meta=StudyBank.metaFor(q).filter(m=>/^ch\d{2}$/.test(m.chapterId)&&valid(m.packId));
  const link=m=>{
    const chapter=m?.chapterId||ch;
    if(!/^ch\d{2}$/.test(chapter))return '';
    const p=new URLSearchParams({chapter});
    if(/^(?:Q\d{1,16}|PX:[a-z0-9][a-z0-9_.:-]{0,159})$/i.test(id))p.set('qid',id);
    if(m){
      p.set('pack',m.packId);
      if(valid(m.cardId)){p.set('card',m.cardId);if(Number.isInteger(m.pageIndex)&&m.pageIndex>=0&&m.pageIndex<100000)p.set('page',m.pageIndex)}
    }
    return lectureAddress(base,p,m);
  };
  const first=meta.find(m=>m.curated)||meta.find(m=>m.cardId&&m.chapterId===ch)||meta.find(m=>m.cardId)||meta[0];
  const href=link(first);
  if(!href)return '<button type="button" class="sbtn" '+xpAct('plusStudy',id)+'>관련 강의 보기 ↗</button>';
  const key=' target="'+open+'" rel="noopener noreferrer"';
  const caption=m=>[m.label,m.title||m.partTitle||m.packId].filter(Boolean).join(' · ');
  const hint=first?.curated?' title="'+esc(caption(first))+'"':'';
  const more=meta.filter(m=>m!==first).map(m=>'<a class="xp-target" href="'+esc(link(m))+'"'+key+'>'+esc(caption(m))+' ↗</a>').join('');
  return '<a class="sbtn xp-direct" href="'+esc(href)+'"'+key+hint+'>'+(first?.background?'배경 강의 보기':'관련 강의 보기')+' ↗</a>'+
    (more?'<details class="xp-more"><summary>다른 관련 강의</summary>'+more+'</details>':'');
}
function xpLinks(q){
  return '<div class="xp-links">'+xpReaderLink(q)+
    '<button type="button" class="sbtn" '+xpAct('plusRelated',q.id)+'>연관 기출 함께 보기</button></div>';
}
function xpModal(title,body,wide){
  openModal('<div class="card-hd"><span>'+esc(title)+'</span><button class="sbtn" onclick="app.closeModal()">닫기</button></div><div class="pad stack">'+body+'</div>',!!wide);
  byId('modalBox').scrollTop=0;
}
function xpTargets(q,base){
  if(!base)return '<p class="xp-tip">같은 도메인에 설치한 연동판 학습사이트를 열고 잠금을 해제한 뒤 이 창을 다시 열어 주세요. 주소를 직접 입력해도 됩니다.</p>';
  function link(href,title,sub){
    return '<a href="'+esc(href)+'" class="xp-target" target="'+(temporaryAccess()?'_self':'_blank')+'" rel="noopener noreferrer"><b>'+esc(title)+' ↗</b><small>'+esc(sub)+'</small></a>';
  }
  if(!q)return link(base,'병리 학습사이트 열기',temporaryAccess()?'현재 탭에서 이동합니다.':'새 탭에서 학습을 이어갑니다.');
  const links=StudyBank.metaFor(q);
  if(links.length)return links.map(m=>{
    const p=new URLSearchParams({chapter:m.chapterId,pack:m.packId,qid:q.id});
    if(m.cardId){p.set('card',m.cardId);p.set('page',String(m.pageIndex));}
    return link(lectureAddress(base,p,m),m.title||m.partTitle||m.packId,
      (m.label?m.label+' · ':m.cardId?'연결 문단 · ':'연결 절 · ')+(m.partTitle||m.packId));
  }).join('');
  if(/^ch\d{2}$/.test(q.chId))return link(base+'#cbt-link?chapter='+encodeURIComponent(q.chId)+'&qid='+encodeURIComponent(q.id),
    CH_MAP[q.chId]||q.chId,'지정된 문단을 찾지 못해 단원 목차를 엽니다.');
  return link(base,'병리 학습사이트 열기','이 문항에 연결된 강의가 없습니다.');
}
async function xpStudy(id,skip){
  const q=id?findItemById(id):null,base=xpBase();
  const editor='<details class="xp-info" '+(base?'':'open')+'><summary>학습사이트 주소 설정</summary><label class="ed-lbl" for="xpStudyURL">병리 학습사이트 HTTPS 주소</label><input type="url" id="xpStudyURL" class="txt-in" autocomplete="off" placeholder="https://…" value="'+esc(xpSafeURL(base))+'"><button class="sbtn on" '+xpAct('plusURL',id)+'>주소 저장</button><p class="xp-tip">문단 바로가기는 연동판에서 지원합니다. 주소의 검색 항목은 저장하지 않습니다.</p></details>';
  xpModal(q?'관련 강의':'병리 학습사이트','<div id="xpStudyTargets" class="stack">'+xpTargets(q,base)+'</div>'+
    (q?'<div class="xp-tip" id="xpStudyCount"></div>':'')+editor,false);
  if(q&&!skip&&!StudyBank.metaFor(q).length&&!XP.synced){
    const node=byId('xpStudyTargets');await xpLoad();
    if(node&&node===byId('xpStudyTargets'))node.innerHTML=xpTargets(q,xpBase());
  }
}
function xpSetURL(id){
  const url=xpSafeURL(byId('xpStudyURL').value.trim());
  if(!url){showToast('올바른 병리 학습사이트 HTTPS 주소를 입력해 주세요.');return;}
  safeSet('path_cbt_study_explicit_v1',url);safeSet(xpURLKey,url);xpStudy(id,true);showToast('학습사이트 주소를 저장했습니다.');
}
function xpRelatedList(q){
  const refs=StudyBank.metaFor(q);
  const same=(a,b)=>a&&b&&a.trim()&&a.trim()===b.trim()&&!/^(?:0|-|none|null|undefined)$/i.test(a.trim());
  return modeRows('instant').filter(z=>z.id!==q.id&&xpValid(z)).map(z=>{
    let weight=same(z.dupGroup,q.dupGroup)?4:same(z.relGroup,q.relGroup)?3:0;
    if(px(q.id))StudyBank.metaFor(z).forEach(t=>refs.forEach(r=>{
      if(r.packId===t.packId)weight=Math.max(weight,r.cardId&&r.cardId===t.cardId?2:1);
    }));
    return {z,weight};
  }).filter(it=>it.weight).sort((a,b)=>b.weight-a.weight||b.z.latestYear-a.z.latestYear);
}
function xpRelated(id){
  const q=findItemById(id);if(!q)return;
  const list=xpRelatedList(q);
  const body=list.map(({z,weight},i)=>'<details class="xp-related"><summary><small>'+['','같은 절','같은 문단','같은 주제','중복 기출'][weight]+' · '+esc(z.years||z.id)+(z.isOutOfDate?' · 구판 기준':'')+(z.isRType?' · 정답 '+z.requiredCount+'개':'')+'</small>'+esc(z.stem)+'</summary>'+
    '<div class="stack">'+questionReports.control(z.id,'연관 문항',z.chId,{part:z.years})+renderImgsHtml(z.qImgs,'문항 제시 자료')+'<ol>'+z.options.map(o=>'<li>'+esc(o.t)+(o.r?' <small>복원 보완</small>':'')+'</li>').join('')+'</ol>'+
    '<details class="xp-info"><summary>정답과 해설 보기</summary><div><b>정답 '+z.answers.join(', ')+'</b></div><div class="xp-answer">'+(z.modeForm&&sourceGuide[z.id]?srcReason(modeBank.study.get(z.id),z):esc(z.explanation||''))+'</div>'+
    (z.modeForm?cbtExtras(modeBank.study.get(z.id),z):(z.conceptsHtml?'<div class="concept-box">'+z.conceptsHtml+'</div>':'')+renderImgsHtml(z.expImgs,'해설 도판'))+'</details></div></details>').join('');
  xpModal('연관 기출 '+list.length+'문항',body||'<p>같은 주제나 중복 문항으로 연결된 기출이 없습니다.</p>',true);
}
function xpGrid(root){
  if(!root.querySelector)return;
  const grid=root.querySelector('.q-grid'),cell=grid&&grid.querySelector('.curr');
  if(!cell||!grid.clientHeight)return;
  const view=grid.getBoundingClientRect(),r=cell.getBoundingClientRect();
  if(r.top<view.top||r.bottom>view.bottom)grid.scrollTop+=r.top-view.top-(grid.clientHeight-r.height)/2;
}

// Use the same unmodified illustration as the reader when showing a saved mask.
async function loadDriveImage(imgEl,figKey,fig,onMissing){
 const id=String(fig?.id||''),file=String(fig?.file||''),key=id||file||figKey;
 const data=await srReadDb('RobbinsImgCacheDB','imgs',key);
 function use(src){if(typeof src==='string'&&/^data:image\/(?:jpeg|jpg|png|gif|webp|avif|bmp);base64,/i.test(src)){imgEl.src=src;return true;}return false;}
 if(use(data))return;
 const url=StudyBank.endpoint;
 if(url){
  try{
   const param=id?'id='+encodeURIComponent(id):'file='+encodeURIComponent(file||figKey+'.jpg');
   const r=await fetch(url+(url.includes('?')?'&':'?')+'action=img&'+param);
   const result=await r.json();
   if(result.ok&&use(result.dataUrl))return;
  }catch(_){}
 }
 if(/^[A-Za-z0-9_-]{12,220}$/.test(id)){
  const earlier=imgEl.onerror;
  imgEl.onerror=()=>{
   if(!imgEl.src.includes('thumbnail'))imgEl.src='https://drive.google.com/thumbnail?id='+id+'&sz=w1800';
   else{imgEl.onerror=null;onMissing?.();earlier?.call(imgEl)}
  };
  imgEl.src='https://lh3.googleusercontent.com/d/'+id+'=w1800';
 }else onMissing?.();
}




// Only the original transcription supplies question content in this view.
// The authored exam version cannot become the fallback text for a blank slide.
// Render supplements at reveal time. Never merge them into the exam itself or its version identity.
function cbtSupplements(entry,form){
  
  const id=entry?.sourceId||form?.id;
  const prev=id?findItemById(id):null;
  const seen=new Set([...(entry?.qImgs||[]),...(form?.qImgs||[])].map(o=>o.id));
  const supplied=form?.expImgs?.length?form.expImgs:entry?.expImgs;
  // The old pictures for these two records belong to adjacent questions.
  const fallback=id==='Q0617'||id==='Q0969'?[]:prev?.expImgs;
  const photos=normalizeImgs(supplied?.length?supplied:fallback).filter(o=>{
    if(!/^[\w-]{16,200}$/.test(o.id)||seen.has(o.id))return false;
    seen.add(o.id);return true;
  });
  const concepts=sourceGuide[id]?'':entry?.study?.concepts||(!entry?.review?.holdReason?prev?.conceptsHtml:'');
  return {photos,concepts};
}
// Original text is encoded at build time from verified slide pages. Clinical notes live separately.

function srcPicture(page,box,corner){
 const [fid,j]=sourcePages[page].a;
 const [x,y,w,h]=box||[0,0,720,540];
 const desc=(box?'관련 도판':'원본 슬라이드')+' '+page.slice(1)+'쪽';
 const width=1440*100/w,height=1080*100/h,left=-(x+720*(j%2))*100/w,top=-(y+540*Math.floor(j/2))*100/h;
 // A few captions on the source slide overlap an empty corner of a figure.
 const margin=corner?'<span aria-hidden="true" style="position:absolute;top:0;left:0;background:#fff;width:'+corner[0]+'%;height:'+corner[1]+'%"></span>':'';
 const img='<img alt="'+esc(desc)+'" data-src-plate="'+fid+'" width="3456" height="2592" style="width:'+width+'%;height:'+height+'%;left:'+left+'%;top:'+top+'%" loading="lazy" decoding="async" referrerpolicy="no-referrer" src="https://lh3.googleusercontent.com/d/'+fid+'=s0">';
 return '<div class="src-slide"><button type="button" aria-pressed="false" aria-busy="true" aria-label="'+esc(desc)+' 확대" class="src-view" style="--ratio:'+w+'/'+h+';--natural:'+Math.max(320,Math.round(w*2.4))+'px;--zoom:'+Math.max(960,Math.round(w*3))+'px">'+img+margin+'</button></div>';
}
function srcGrid(lines){
 const x=Math.min(...lines.map(a=>a[0]))-3,y=Math.min(...lines.map(a=>a[1]-a[3]))-3;
 const w=Math.ceil(Math.max(...lines.map(a=>a[0]+a[2]))-x+4),h=Math.ceil(Math.max(...lines.map(a=>a[1]+a[3]*.36))-y+4);
 const width=Math.min(1350,Math.round(w*15/Math.max(7,lines.map(a=>a[3]).sort((a,b)=>a-b)[Math.floor(lines.length*.45)])));
 const parts=lines.map(([px,py,l,s,f,t])=>'<text x="'+px+'" y="'+py+'" style="--svg-size:'+s+'px" textLength="'+l+'" lengthAdjust="spacingAndGlyphs"'+((f&1)?' font-weight="700"':'')+((f&2)?' data-ink="1"':'')+((f&4)?' font-style="italic"':'')+'>'+esc(t)+'</text>');
 // Retain merged cells as a single scalable region. Start fitted, zoom on tap.
 return '<div class="src-slide src-grid"><button type="button" class="src-view" aria-label="원문 표 확대" aria-pressed="false" '+
  'style="--ratio:'+w+'/'+h+';--natural:100%;--zoom:max(145%,'+Math.max(960,Math.ceil(width*1.25))+'px)">'+
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="'+[x,y,w,h].join(' ')+'">'+parts.join('')+'</svg></button></div>';
}
// Text and side notes use ordinary flow. Only list levels retain an indent.
function srcParagraphs(lines,layout){
 const {side=[],only,cuts={},join=[]}=layout||{};
 const ids=only||lines.map((_,i)=>i);
 const column=indices=>{
  if(!indices.length)return '';
  const start=Math.min(...indices.map(i=>lines[i][0]));
  const rows=[];
  for(const i of indices){
   const [x,raw]=lines[i];
   const t=cuts[i]?Array.from(raw).filter((c,j)=>!(/\s/.test(c)&&cuts[i].includes(j))).join(''):raw;
   if(rows.length&&(join.includes(-i)||join.includes(i))){
    const prev=rows[rows.length-1];
    prev.html+=(join.includes(-i)?'':' ')+t;
    continue;
   }
   const list=/^(?:\s|<[^>]+>)*(?:[▪■●•◆◼–▶]|\(?\d+[.)])/.test(t);
   rows.push({html:t,indent:list?Math.min(2,Math.round((x-start)/24)):0});
  }
  return '<div class="src-group">'+rows.map(({html,indent})=>{
   const numbered=/^(?:\s|<[^>]+>)*\d+[.)]/.test(html);
   return '<div class="src-line'+(numbered?' src-item':'')+'" style="--indent:'+indent+'">'+html+'</div>';
  }).join('')+'</div>';
 };
 return column(ids.filter(i=>!side.includes(i)))+column(side);
}

// Each run comes from the same private source as the original slide. Preserve
// emphasis without treating a font change as a new paragraph or a new word.
function srcRuns(lines,indices,layout){
 let prev='';
 return indices.map(i=>{
  const [,,,,flags,raw]=lines[i];
  const t=raw.trim();
  if(!t)return '';
  const tight=!prev||layout.tight?.includes(i)||/^[,.;:!?)\]}%]/.test(t)||/[(\[{/-]$/.test(prev);
  const sep=prev&&(layout.br?.includes(i)||/^[•·]$/.test(t))?'<br>':tight?'':' ';
  let value=esc(t);
  if(flags&1)value='<b>'+value+'</b>';
  if(flags&2)value='<em>'+value+'</em>';
  if(flags&4)value='<i>'+value+'</i>';
  prev=t;
  return sep+value;
 }).join('');
}
function srcFlowTable(rows,layout,render){
 const headers=rows[0].map(render);
 const cols=headers.map((_,i)=>'<col style="width:'+(layout.widths?.[i]||100/headers.length)+'%">').join('');
 const paired=!!layout.sections;
 // Keep a shared response label across distinct mechanism/example pairs.
 const body=rows.slice(1).map((row,n)=>{
  if(layout.sections?.includes(n+1))return '<tr><th colspan="'+headers.length+'">'+render(row[0])+'</th></tr>';
  const span=layout.rowSpans?.[n+1]||1;
  return '<tr>'+row.map((cell,i)=>{
   if(cell===null)return '';
   const label=(i||paired)&&headers[i]?'<span class="src-cell-label" aria-hidden="true">'+headers[i]+'</span>':'';
   return i||paired?'<td>'+label+render(cell)+'</td>' :'<th '+(span>1?'scope="rowgroup" rowspan="'+span+'"':'scope="row"')+'>'+render(cell)+'</th>';
  }).join('')+'</tr>';
 }).join('');
 return '<div class="src-flow-wrap"><table class="src-table src-flow-table"><colgroup>'+cols+
  '</colgroup><thead><tr>'+headers.map(t=>'<th scope="col">'+t+'</th>').join('')+
  '</tr></thead><tbody>'+body+'</tbody></table></div>';
}
function srcFlow(page,r,layout){
 const render=indices=>srcRuns(r.m,indices,layout);
 return layout.flow.map(([kind,part,corner])=>{
  if(kind==='f')return srcPicture(page,part||r.b,corner);
  if(kind==='v')return srcGrid(part.map(i=>r.m[i]));
  if(kind==='t')return srcFlowTable(part,layout,render);
  return '<div class="src-group">'+part.map(indices=>{
   const first=r.m[indices[0]][5].trim();
   const cls=/^\d+[.)]/.test(first)?' src-item':/^[▪■●•]$/.test(first)?' src-bullet':'';
   return '<div class="src-line'+cls+'">'+render(indices)+'</div>';
  }).join('')+'</div>';
 }).join('');
}
// Structured notes retain merged cells and the order of text and figures.
function srcNoteTable(block,label){
 const {widths,head,rows,kind,minEm}=block;
 const columns=widths.map(n=>'<col style="width:'+n+'%">').join('');
 const row=(cells,isHead)=>'<tr>'+cells.map((cell,i)=>{
  const {text,colSpan=1,rowSpan=1}=typeof cell==='string'?{text:cell}:cell;
  const rowTitle=!isHead&&i===0&&kind!=='plain'&&colSpan===1;
  const tag=isHead||rowTitle?'th':'td';
  const scope=isHead?(colSpan>1?'colgroup':'col'):rowTitle?'row':'';
  const value=esc(text).replace(/\*\*([^*\n]+)\*\*/g,'<b>$1</b>').replace(/\n/g,'<br>');
  return '<'+tag+(scope?' scope="'+scope+'"':'')+(colSpan>1?' colspan="'+colSpan+'"':'')+
   (rowSpan>1?' rowspan="'+rowSpan+'"':'')+'>'+value+'</'+tag+'>';
 }).join('')+'</tr>';
 const name=esc(label);
 return '<div class="src-table-wrap" tabindex="0" role="region" aria-label="'+name+'">'+
  '<table class="src-table src-table-'+kind+'" aria-label="'+name+'" style="min-width:'+minEm+'em">'+
  '<colgroup>'+columns+'</colgroup>'+(head.length?'<thead>'+head.map(r=>row(r,true)).join('')+'</thead>':'')+
  '<tbody>'+rows.map(r=>row(r,false)).join('')+'</tbody></table></div>';
}
function srcNoteBlocks(page,r){
 let label='원본 슬라이드 '+page.slice(1)+'쪽 표';
 return r.blocks.map(b=>{
  if(typeof b==='string')return '<div class="src-line">'+esc(b)+'</div>';
  if(b.heading){label=b.heading;return '<div class="src-subhead">'+esc(label)+'</div>'}
  if(b.image)return srcPicture(page,r.b);
  return srcNoteTable(b,label);
 }).join('');
}
function srcNotes(id){
 const g=sourceGuide[id];if(!g)return '';
 // Keep original slides available when a duplicated question has a clearer
 // explanation in a different source volume. Local previews may omit it.
 const pages=[...new Set([...g.pages,...(g.extraSlides||[]).filter(p=>sourcePages[p])])];
 const sources=g.conceptPages?.length&&g.conceptPages.every(p=>sourcePages[p])?g.conceptPages:g.pages;
 const volume=p=>({G:'총론',S:'각론 I',K:'각론 II',E:'각론 III'})[p[0]]||'각론';
 const origin=sources===g.pages?'기출 슬라이드 원문':volume(sources[0])+' 원문';
 const notes=sources.map((page,n)=>{
  const r=sourcePages[page];
  if(!r)return '';
  let text='',tag=n?'<small class="src-page-tag">추가 자료 · '+page.slice(1)+'쪽</small>':'';
  const layout=conceptLayout(page,r);
  if(r.blocks)text=srcNoteBlocks(page,r);
  else if(layout?.flow)text=srcFlow(page,r,layout);
  else{
   if(r.t)text=srcParagraphs(r.t,layout);
   else if(r.m)text=srcGrid(r.m);
   if(r.b)text+=srcPicture(page,layout?.box||r.b);
  }
  return text?'<div class="src-notes">'+tag+text+'</div>':'';
 }).join('');
 const originals=pages.map((page,n)=>'<small class="src-caption">'+(n?'추가 자료':'기출')+' · '+volume(page)+' '+page.slice(1)+'쪽</small>'+srcPicture(page)).join('');
 return '<section class="src-section"><div class="src-title">관련 개념<small>'+origin+' · '+sources[0].slice(1)+'쪽</small></div>'+
  (notes||'<div class="src-empty">원본 슬라이드에 별도 개념 설명이 없습니다.</div>')+'</section>'+
  '<details class="src-fold"><summary>원본 슬라이드<small>'+pages.length+'장</small></summary>'+originals+'</details>';
}
document.addEventListener('load',ev=>{
 if(ev.target?.matches?.('img[data-src-plate]'))ev.target.parentElement?.removeAttribute('aria-busy');
},true);
document.addEventListener('error',ev=>{
 const img=ev.target;if(!img?.matches?.('img[data-src-plate]'))return;
 const btn=img.parentElement;if(!btn)return;
 const step=Number(img.dataset.step||0),fid=img.dataset.srcPlate;
 const paths=['https://lh3.googleusercontent.com/d/'+fid+'=w3456','https://drive.google.com/thumbnail?id='+fid+'&sz=w3456','https://drive.google.com/uc?export=view&id='+fid];
 if(step<paths.length){img.dataset.step=String(step+1);img.src=paths[step];return}
 btn.removeAttribute('aria-busy');btn.dataset.fail='1';
},true);
document.addEventListener('click',ev=>{
 const btn=ev.target?.closest?.('button.src-view');if(!btn)return;
 const img=btn.querySelector('img');
 if(btn.dataset.fail){delete btn.dataset.fail;btn.setAttribute('aria-busy','true');img.dataset.step='0';img.src='https://lh3.googleusercontent.com/d/'+img.dataset.srcPlate+'=s0';return}
 const box=btn.parentElement,old=btn.getBoundingClientRect(),large=btn.getAttribute('aria-pressed')!=='true';
 const x=ev.detail?(ev.clientX-old.left)/old.width:.5,y=ev.detail?(ev.clientY-old.top)/old.height:.5;
 btn.setAttribute('aria-pressed',String(large));btn.setAttribute('aria-label',(img?.alt||'원문 표')+(large?' 축소':' 확대'));
 box.scrollLeft=large?Math.max(0,btn.offsetWidth*x-box.clientWidth/2):0;
 const dy=(btn.getBoundingClientRect().height-old.height)*y;
 if(Math.abs(dy)>2){
   const wrap=btn.closest('.modal-box,.sr-body');if(wrap)wrap.scrollTop+=dy;else window.scrollBy(0,dy);
 }
});
function srcReason(entry,q,order){
 const id=entry?.sourceId||q?.id,g=sourceGuide[id],study=!q;
 if(!g)return q?.explanation?'<div class="cbt-why">'+esc(q.explanation)+'</div>':'';
 const type=study?g.s:g.e;
 const held=study&&!!entry.review?.holdReason;
 const section=(title,body)=>body?'<section class="src-reasons"><h4>'+title+'</h4>'+body+'</section>':'';
 const row=(label,text)=>'<div class="src-reason"><span class="src-label">'+esc(String(label))+'</span><span>'+esc(text)+'</span></div>';
 if(held&&g.reviewOnly)return section('보기별 검토',g.reviewOnly.map(([l,t])=>row(l,t)).join(''));
 if(type==='pos'){
  if(held)return '';
  if(study&&g.key&&!Object.keys(g.study||{}).length&&!g.parts?.length)return section('정답 해설','<div class="cbt-why">'+esc(g.key)+'</div>');
  let parts='';
  if(study){
   (entry.study.options||[]).forEach((o,i)=>{
    const t=g.study?.[i];if(t&&o?.text?.trim()&&!entry.study.answerConceptIds.includes(o.id))parts+=row(o.label||i+1,t);
   });
   for(const [label,t] of g.parts||[])parts+=row(label,t);
  }else{
   const same=g.v?.[0]===q.modeForm?.formId&&g.v?.[1]===q.modeForm?.version;
   const list=order?.length===q.options.length?order:q.options.map((_,i)=>i+1);
   list.forEach((num,i)=>{
    const o=q.options[num-1];if(!o||q.answers.includes(num))return;
    const t=(same?g.exam?.[o.id]:'')||o.rationale;
    if(t)parts+=row(i+1,t);
   });
  }
  const answer=g.showCorrectReason===true&&g.key?section('정답 해설','<div class="cbt-why">'+esc(g.key)+'</div>'):'';
  return answer+section('오답 해설',parts);
 }
 const reason=g.key||(study?entry.review?.readerText||entry.study.explanation:q.explanation)||'';
 return section(held?'보충 설명':'정답 해설',reason?'<div class="cbt-why">'+esc(reason)+'</div>':'');
}
function cbtExtras(entry,form){
  const id=entry?.sourceId||form?.id;
  if(sourceGuide[id])return srcNotes(id);
  const {photos,concepts}=cbtSupplements(entry,form);
  return renderImgsHtml(photos,'해설 도판')+(concepts?'<section class="cbt-concepts"><h4>관련 개념</h4><div class="concept-box">'+srQRich(concepts)+'</div></section>':'');
}
function cbtAnswerLabel(entry){
  const s=entry.study,r=entry.review;
  if(r.learningKey)return r.learningKey.label;
  if(r.verifiedKey)return r.verifiedKey.label;
  if(!r.holdReason&&typeof sourceGuide!=='undefined'&&sourceGuide[entry.sourceId]?.answerLabel&&
     modeBank?.study?.get(entry.sourceId)?.study.page===s.page)return sourceGuide[entry.sourceId].answerLabel;
  const notes=(s.answerNotes||[]).filter(a=>a.text?.trim());
  const fixed=notes.find(n=>n.kind==='explicitCorrection');
  if(!notes.length||r.keyBasis==='별도 답 미확인')return '미복원';
  const labels=(s.options||[]).filter(o=>o?.text?.trim()&&o.id&&(s.answerConceptIds||[]).includes(o.id));
  const label=o=>[o.label,o.text.trim().replace(/\s+‘’$/,'')].filter(Boolean).join('. ');
  let key=(fixed?.text||notes[0].text).trim();
  if(!fixed&&notes.length>1&&r.holdReason)return '미확정';
  if(!fixed&&notes.length>1&&!labels.length)return [...new Set(notes.map(a=>a.text.trim()))].join(' / ');
  if(/^(?:메모 |[?？]+|독립 답 미표기|개별 답 없음|독립 답 미확인|없음\b|별도 답안 없음|독립 답란 없음)/.test(key)||key==='없음'||key.startsWith('없음 '))return '미확정';
  key=key.replace(/^(?:(?:지문 말미의|두 문항 공통|같은 페이지의 공통|하단|20\d\d-\d+)\s*답[) ]*|메모\s+)/,'')
    .replace(/\s*\([^()]*공통[^()]*\)\s*$/,'').trim();
  if(/^(?:개별 답 미기재|별도 답 미표기|.*년 별도 표기 없음)|문항 귀속 불명/.test(key))return '미확정';
  key=key.replace(/^(?:하단 공통 표기|두 문항 공통 하단|페이지 하단|하단|한 페이지 하단에)\s*/,'')
    .replace(/ \(큰 물음표 병기\)$/,'?').replace(/ \(마\?\? \/\/ 나 중 위 문항\)$/, '')
    .replace(/ \(하단에 .+메모\)$/,'?').replace(/ 병기$/,'')
    .replace(/^2017년 1\) \(쪽 하단 5 \/ 1\). 2020년 유사 문제는 가만 기재$/,'2017년 1번 · 2020년 미확정');
  const short=/^(?:[가나다라마바사아자차카타파하A-H]|\d{1,2})[.)]?$/.test(key);
  if(labels.length&&(short||fixed||notes.length>1||/취소선|아래 문항|위 문항|하단 병기|굵게 표시|굵은 표시|보기군|하단 표기/.test(key)))return labels.map(label).join(', ');
  if(short&&!labels.length){
    const match=(s.options||[]).find(o=>o.label===key.replace(/[.)]$/,'')&&o.text?.trim());
    if(match)return label(match);
  }
  return key||'미복원';
}
function cbtLearningAnswer(entry){
  const r=entry.review,s=entry.study;
  const key=cbtAnswerLabel(entry);
  if(r.learningKey){
   const conflict=/^(Q0038|Q0648)$/.test(entry.sourceId);
   return '<div class="exp-wrap cbt-key"><div class="exp-top"><span>답　'+esc(key)+'</span></div><div class="pad stack"><section class="src-reasons"><h4>해설</h4><div class="cbt-why">'+esc(r.learningKey.note)+'</div></section>'+
   (conflict?'<small>슬라이드 답 표기 · '+esc(r.learningKey.trace)+'</small>':'')+'</div></div>';
  }
  const caution=!!r.holdReason||/^(미확정|미복원)$/.test(key);
  // General and systemic packs have different review-note conventions.
  const text=sourceGuide[entry.sourceId]?srcReason(entry,null):esc(r.readerText||s.explanation||'');
  const opinion=(r.readerConcern||'').replace(/복원답/g,'기출 답').replace(/원보기/g,'기출 보기');
  return '<div class="exp-wrap cbt-key"><div class="exp-top'+(caution?'':' ok')+'"><span>답　'+esc(key.replace(/ \(원보기 A\)$/, ""))+'</span></div>'+
    (text||opinion?'<div class="pad stack">'+
     (text||'')+
     (opinion?'<div class="cbt-comment"><b>검토 의견</b> '+esc(opinion)+'</div>':'')+'</div>':'')+'</div>';
}

const modeOriginal = (() => {
  const previews = new Map();
  const arr = v => Array.isArray(v) ? v : [];
  const str = v => typeof v === 'string' || typeof v === 'number' ? String(v) : '';
  function para(v) {
    if(Array.isArray(v))return v.map(para).join('');
    return str(v).trim() ? '<p class="ms-copy">'+esc(str(v))+'</p>' : '';
  }
  function ref(r) {
    const raw = str(r) || str(r?.url);
    const title = str(r?.title) || str(r?.text);
    if(/^https:\/\//i.test(raw)) {
      try {
        const u = new URL(raw);
        if(u.protocol==='https:'&&!u.username&&!u.password){
          const pm = u.hostname==='pubmed.ncbi.nlm.nih.gov' && u.pathname.match(/^\/(\d+)\/?$/);
          const label = title || (pm ? 'PubMed · PMID '+pm[1] : u.hostname+u.pathname);
          return '<a href="'+esc(u.href)+'" target="_blank" rel="noopener noreferrer">'+esc(label)+'</a>';
        }
      } catch (_) {}
    }
    return esc(title||raw);
  }
  function source(entry) {
    if(!entry)return '';
    const s=entry.study||{}, url=modeSourceURL(entry);
    const pos=s.page?'원본 '+esc(s.page)+'쪽':'원본';
    const control=url?'<a class="ms-link" href="'+esc(url)+'" target="_blank" rel="noopener noreferrer">원본 슬라이드 열기</a>':'<span class="ms-muted">원본 파일 미연결</span>';
    return '<div class="ms-source-link"><span>'+pos+'</span>'+control+(url?'<small>슬라이드에 답이 표시될 수 있습니다.</small>':'')+'</div>';
  }
  function location(s) {
    if(!s)return '';
    return s.length>22 ? '<details class="ms-location"><summary>표기 위치와 메모</summary>'+para(s)+'</details>' : '<small>'+esc(s)+'</small>';
  }
  function answers(entry) {
    const s=entry.study||{}, notes=arr(s.answerNotes).filter(n=>str(n?.text).trim());
    const official=s.answerIsOfficial===true&&str(s.officialAnswerSource).trim();
    const labels=new Map([['explicitCorrection','수정 답'],['originalNote','최초 표기'],['sharedFooter','공통 답란'],['inline','지문 내 표기']]);
    const mapped=!entry.review?.verifiedKey&&notes.length===1&&['key','sharedFooter'].includes(notes[0].kind) ?
      arr(s.options).filter(o=>o?.id&&o.text&&arr(s.answerConceptIds).includes(o.id)).map(o=>o.text) : [];
    let html='<section class="ms-answer"><h4>PPT 복원답 및 수정 이력</h4>';
    if(!notes.length)html+=para('원본에 기록된 답이 없습니다.');
    for(const n of notes){
      const key=labels.get(n.kind)||(entry.review?.keyBasis==='별도 답 미확인'?'원본 메모':'복원답');
      html+='<div class="ms-key'+(n.kind==='explicitCorrection'?' ms-changed':'')+'"><b>'+key+'</b><div>'+para(n.text)+
        (mapped.length?'<span class="ms-mapped">원보기 · '+esc(mapped.join(', '))+'</span>':'')+
        location(str(n.location))+'</div></div>';
    }
    const reviewed=entry.review?.verifiedKey;
    if(reviewed)html+='<div class="ms-key ms-changed"><b>채점 답</b><div>'+para(reviewed.label)+para(reviewed.originalNote)+para(reviewed.ref)+'</div></div>';
    if(entry.review?.keyBasis==='교차 확인')html+='<small>복원답 교차 확인</small>';
    if(official)html+='<p>공식 정답 근거 · '+ref(s.officialAnswerSource)+'</p>';
    else if(notes.length)html+='<small>공식 정답 여부 미확인</small>';
    return html+'</section>';
  }
  function comments(entry) {
    const r=entry.review||{}, evidence=r.externalEvidence;
    const notes=[...new Set([r.note,r.correction,r.holdReason].map(str).filter(v=>v.trim()))];
    if(entry.reason&&!r.holdReason&&!r.textbookPending&&!notes.includes(entry.reason))notes.push(entry.reason);
    const refs=[...new Set(arr(r.references).map(str).filter(Boolean))].filter(u=>u!==evidence?.url).map(ref);
    if(evidence?.url||evidence?.title)refs.unshift(ref(evidence));
    const books=[...new Set(arr(r.bookReferences).map(b=>[b.chapter?'Ch '+str(b.chapter).padStart(2,'0'):'',str(b.section),str(b.figureOrTable)].filter(Boolean).join(' · ')).filter(Boolean))];
    const bookHtml=books.length?'<p class="ms-evidence-title">'+esc(r.bookTitle||'교재 근거')+'</p><ul>'+books.map(b=>'<li>'+esc(b)+'</li>').join('')+'</ul>':'';
    const evidenceHtml=bookHtml+(refs.length?'<p class="ms-evidence-title">외부 문헌</p><ul>'+refs.map(v=>'<li>'+v+'</li>').join('')+'</ul>':'');
    const reason=r.textbookPending?'외부 문헌만 확인되어 학습 전용입니다.':r.holdReason?'채점 보류':'';
    if(!notes.length&&!reason&&!evidenceHtml&&!r.imageNote)return '';
    return '<section class="ms-review"><h4>검토 해설</h4>'+
      (reason?'<span class="bdg b-warn ms-caution">'+esc(reason)+'</span>':'')+
      notes.map(para).join('')+
      (r.imageNote?'<small class="ms-img-note">도판 메모 · '+esc(r.imageNote)+'</small>':'')+
      (evidenceHtml?'<details class="ms-evidence"><summary>검토 근거 및 출처</summary>'+evidenceHtml+'</details>':'')+'</section>';
  }
  function relatedOriginal(s){
    const extra=s.additionalSource;
    if(!extra)return '';
    const body=arr(extra.options).map(o=>'<li>'+esc([o.label,o.text||'원문 공란'].filter(Boolean).join(' '))+'</li>').join('');
    return '<details class="ms-extra-source"><summary>관련 문항 · '+esc(extra.examLabel)+'</summary>'+
      para(extra.stem)+(body?'<ul class="ms-original-choices">'+body+'</ul>':'')+
      (extra.answerNotes.length?'<b>답</b>'+para(extra.answerNotes):'')+'</details>';
  }
  function reveal(entry,preview) {
    const s=entry.study||{},id=entry.sourceId;
    if(!preview){
      const legacy=findItemById(id);
      return cbtLearningAnswer(entry)+cbtExtras(entry,null)+relatedOriginal(s)+
        renderWrongReleaseBar(id)+xpLinks({id,chId:entry.chapter||legacy?.chId});
    }
    if(sourceGuide[id] && entry.sourceFileSha256===modeBank.study.get(id)?.sourceFileSha256 && entry.study.page===modeBank.study.get(id)?.study.page){
      return cbtLearningAnswer(entry)+srcNotes(id)+relatedOriginal(s)+'<details class="ms-trace-open"><summary>관리자 검토 기록</summary>'+answers(entry)+comments(entry)+'</details>';
    }
    const concepts=para(s.explanation)+para(s.concepts)+renderImgsHtml(entry.expImgs||[],'원본 해설 도판');
    const trace=[str(entry.sourceFile),s.page?'원본 '+s.page+'쪽':''].filter(Boolean);
    return answers(entry)+(concepts?'<section><h4>PPT 해설 및 관련 개념</h4>'+concepts+'</section>':'')+
      comments(entry)+relatedOriginal(s)+(trace.length?'<div class="ms-trace">'+esc(trace.join(' · '))+location(str(s.location))+'</div>':'');
  }
  function paintRead(button,id) {
    const read=modeHasRead(id);
    button.setAttribute('aria-pressed',String(read));
    button.textContent=read?'✓ 학습 완료':'학습 완료 표시';
  }
  document.addEventListener('click',ev=>{
    const b=ev.target?.closest?.('button');
    if(!b||b.disabled)return;
    if(b.dataset?.msOpt!==undefined){
      b.setAttribute('aria-pressed',String(b.getAttribute('aria-pressed')!=='true'));
    }else if(b.dataset?.msRead!==undefined){
      const id=b.dataset.msRead;
      if(!findItemById(id))return;
      modeMarkRead(id);
      paintRead(b,id);
    }
  });
  // A native disclosure keeps the current selection and scroll position.
  document.addEventListener('toggle',ev=>{
    const d=ev.target;
    if(!d?.matches?.('details.ms-reveal')||!d.isConnected)return;
    const id=d.closest('[data-ms-source]')?.dataset.msSource;
    const preview=d.hasAttribute('data-ms-preview');
    const entry=(preview?previews:modeBank.study).get(id);
    if(!entry)return;
    const body=d.querySelector('.ms-content');
    if(!d.open)body.replaceChildren();
    else if(!body.firstChild)body.innerHTML=reveal(entry,preview);
    if(!preview&&state.tab==='quiz'&&state.session?.mode==='study'&&state.studyHideAns&&Boolean(state.studyRevealed[id])!==d.open){
      state.studyRevealed[id]=d.open;
      resumeKeep();
    }
  },true);
  function study(q,entry,idxLabel,navFooterHtml,preview=false) {
    const s=entry.study||{}, id=entry.sourceId, opts=arr(s.options), label=str(s.examLabel);
    const approved=!preview&&modeBank.exam.has(id);
    const open=!preview&&state.tab==='quiz'&&state.session?.mode==='study'&&(!state.studyHideAns||!!state.studyRevealed[id]);
    const read=!preview&&modeHasRead(id);
    if(preview)previews.set(id,entry);
    const tools=preview?'':'<div class="row">'+(approved?srQPinButton(srQKey(id),'sbtn'):'')+
      renderBookmarkBtn(id)+questionReports.control(id,'원본 학습',entry.chapter,{number:idxLabel,part:label})+
      renderAdminEditBtn(id,q?.kind==='E'?'E':'Q')+'</div>';
    const chapter=CH_MAP[entry.chapter]||entry.chapter;
    const badges=(idxLabel?'<span class="bdg b-pri pc-index">'+esc(idxLabel)+'</span>':'')+
      [id,chapter,label].filter(Boolean).map(v=>'<span class="bdg b-mut">'+esc(v)+'</span>').join('')+
      (preview?'<span class="bdg b-warn">미리보기</span>':'');
    const rows=(preview||opts.some(o=>str(o?.text).trim())?opts:[]).map((o,i)=>{
      const text=str((!preview&&entry.review?.verifiedKey?.displayOptions?.[o?.id])||o?.text),origLabel=str(o?.label);
      const mark=!preview&&!entry.review.holdReason&&text.trim()&&o?.id&&arr(s.answerConceptIds).includes(o.id);
      return '<button type="button" class="choice-btn ms-option" data-ms-opt="'+(i+1)+'" aria-pressed="false"'+
        (mark?' data-key-match':'')+(!text.trim()?' disabled':'')+'><span class="ms-option-label">'+(origLabel?esc(origLabel):'·')+'</span><span>'+
        (text.trim()?esc(text):preview?'<i>원문 공란</i>':'<i>—</i>')+'</span></button>';
    }).join('');
    const disclosure='<details class="ms-reveal"'+(open?' open':'')+(preview?' data-ms-preview':'')+'>'+
      '<summary><span class="ms-show">답 · 해설 보기</span><span class="ms-hide">답 · 해설 접기</span></summary>'+
      '<div class="ms-content">'+(open?reveal(entry,preview):'')+'</div></details>';
    return '<div class="card pad ms-source" data-ms-source="'+esc(id)+'">'+
      '<div class="row ms-top"><div class="row">'+badges+'</div>'+tools+'</div>'+
      '<div class="ms-row">'+(preview?source(entry):'<button type="button" data-ms-read="'+esc(id)+'" class="sbtn" aria-pressed="'+read+'">'+(read?'✓ 학습 완료':'학습 완료 표시')+'</button>')+'</div>'+
      arr(entry.headers).filter(t=>preview||!/^Q\d+.*동일 문항$/.test(t)).map(t=>'<div class="ms-heading">'+esc(t)+'</div>').join('')+
      '<div class="q-stem">'+(str(s.stem).trim()?esc(s.stem):'<i>원문 지문 누락</i>')+'</div>'+
      renderImgsHtml(entry.qImgs||[],'문제 도판')+
      (s.questionImageRequired&&!entry.qImgs?.length?'<p class="ms-trace">원본 문제 도판 누락</p>':'')+
      (rows?'<div class="choice-list">'+rows+'</div>':'')+
      (navFooterHtml ? studyControls(disclosure) : disclosure)+(navFooterHtml||'')+'</div>';
  }
  function after(q,entry,order) {
    const f=q.modeForm;
    if(!f)return '';
    const options=arr(q.options);
    const origin=new Map([['slide','원보기'],['editor','보완 보기'],['slideCorrection','수정 답'],['slideAnswer','원본 답안']]);
    const numbers=Array.isArray(order)&&order.length===options.length?order:options.map((o,i)=>i+1);
    const rows=numbers.map((n,i)=>{
      const o=options[n-1];
      return !o?'':'<li><b>'+(i+1)+'번</b><div><small>'+esc(origin.get(o.origin)||str(o.origin)||'출제본')+'</small> '+esc(o.t)+para(o.rationale)+'</div></li>';
    }).join('');
    const set=f.format==='extendedMatching'?para(f.origin==='slide'?'원본 공통보기 세트':'편집자가 구성한 공통보기 세트'):'';
    const original=arr(entry?.study?.options).map(o=>'<li>'+esc([str(o?.label),str(o?.text).trim()?o.text:'원문 공란'].filter(Boolean).join(' '))+'</li>').join('');
    const trace=entry?'<details class="ms-trace-open"><summary>원문 및 복원답 확인</summary>'+
        para(entry.headers)+para(entry.study?.stem)+(original?'<ul class="ms-original-choices">'+original+'</ul>':'')+
        answers(entry)+comments(entry)+relatedOriginal(entry.study)+'</details>':'';
    return '<div class="ms-after"><div class="ms-version"><b>출제본</b><span>'+esc(f.formId)+' · v'+esc(f.version)+'</span></div>'+
      (f.robbinsRef?'<section><h4>교재 근거</h4>'+para(f.robbinsRef)+'</section>':'')+
      '<section><h4>편집 이력</h4>'+set+para(f.editNote)+
      (rows?'<details><summary>보기별 출처와 해설</summary><ul class="ms-map">'+rows+'</ul></details>':'')+'</section>'+
      source(entry)+trace+'</div>';
  }
  return {study,after};
})();
function modeStudyCard(q,entry,idxLabel,navFooterHtml,preview=false){
  return modeOriginal.study(q,entry,idxLabel,navFooterHtml,preview);
}
function modeAfterExam(q,entry,order){
  return modeOriginal.after(q,entry,order);
}

export {
  StudyBank, cbtSupplements, loadDriveImage, modeAfterExam, modeStudyCard, renderAll, renderBookmarkBtn,
  renderMain, renderWrongReleaseBar, srcNotes, srcReason, xpModal, xpRelated, xpSetURL,
  xpStudy
};
