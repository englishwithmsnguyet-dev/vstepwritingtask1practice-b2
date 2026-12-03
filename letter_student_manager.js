/**
 * ============================================================================
 * LETTER PRACTICE — TEACHER STUDENT MANAGEMENT & CLOUD RESULTS SYNC
 * Dự án: PHÒNG VIẾT THƯ B1 & B2 (English with Miss Nguyet)
 * Cloud Sync: Firebase Realtime Database (vstep6868) + LocalStorage Backup
 * ============================================================================
 */
(function (root) {
  'use strict';

  const RTDB_BASE = 'https://vstep6868-default-rtdb.firebaseio.com';
  const RTDB_NODE = 'letter_practice_results';
  const LOCAL_BACKUP_KEY = 'vstep_letter_results_backup_v1';

  const managerState = {
    isTeacherMode: false,
    activeTab: 'students', // 'students' | 'logs'
    levelFilter: 'ALL',    // 'ALL' | 'B1' | 'B2'
    classFilter: 'ALL',
    searchQuery: '',
    showUnsubmittedRoster: false,
    records: [],
    lastSyncedAt: '',
    detailStudentKey: null,
    highlightRecordId: null
  };

  function detectLevel() {
    try {
      const t = (document.title || '').toUpperCase();
      if (t.includes('B2')) return 'B2';
    } catch (e) {}
    return 'B1';
  }

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function norm(str) {
    return String(str || '')
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[đĐ]/g, 'd')
      .replace(/\s+/g, ' ');
  }

  function slug(str) {
    return norm(str).replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 36) || 'hv';
  }

  function formatDateTimeVi(ts) {
    try {
      const d = ts ? new Date(ts) : new Date();
      if (isNaN(d.getTime())) return String(ts || '');
      const hh = String(d.getHours()).padStart(2, '0');
      const mm = String(d.getMinutes()).padStart(2, '0');
      const dd = String(d.getDate()).padStart(2, '0');
      const mo = String(d.getMonth() + 1).padStart(2, '0');
      const yr = d.getFullYear();
      return `${hh}:${mm} • ${dd}/${mo}/${yr}`;
    } catch (e) {
      return '';
    }
  }

  function getLocalBackup() {
    try {
      const raw = localStorage.getItem(LOCAL_BACKUP_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (e) {
      return {};
    }
  }

  function saveLocalBackup(mapObj) {
    try {
      localStorage.setItem(LOCAL_BACKUP_KEY, JSON.stringify(mapObj || {}));
    } catch (e) {}
  }

  function getRosterMap() {
    try {
      if (typeof VALID_STUDENTS !== 'undefined' && VALID_STUDENTS && typeof VALID_STUDENTS === 'object') {
        return VALID_STUDENTS;
      }
      if (root.VALID_STUDENTS && typeof root.VALID_STUDENTS === 'object') {
        return root.VALID_STUDENTS;
      }
    } catch (e) {}
    return {};
  }

  function isPassScore(score, level) {
    const s = Number(score);
    if (isNaN(s)) return false;
    return level === 'B2' ? s >= 6.0 : s >= 4.0;
  }

  // --------------------------------------------------------------------------
  // 1. CLOUD SYNC (PUT / PATCH / GET / DELETE)
  // --------------------------------------------------------------------------
  async function recordSubmission(payload) {
    if (!payload || !payload.studentName) return null;
    const ts = Date.now();
    const lvl = String(payload.level || detectLevel()).toUpperCase() === 'B2' ? 'B2' : 'B1';
    const cls = String(payload.studentClass || '').trim().toUpperCase();
    const id = `${lvl}_${slug(cls || 'noclass')}_${slug(payload.studentName)}_t${payload.topicId || 'x'}_${ts}`;

    const record = {
      id: id,
      submittedAt: ts,
      date: payload.date || formatDateTimeVi(ts),
      level: lvl,
      studentName: String(payload.studentName).trim(),
      studentClass: cls,
      topicId: payload.topicId != null ? String(payload.topicId) : '',
      topicTitle: String(payload.topicTitle || '').trim(),
      categoryTitle: String(payload.categoryTitle || '').trim(),
      wordCount: Number(payload.wordCount || 0),
      score: typeof payload.score === 'number' && !isNaN(payload.score) ? Number(payload.score.toFixed(1)) : null,
      scoreSource: payload.scoreSource || 'system',
      scores: payload.scores || null,
      content: String(payload.content || ''),
      diagnosis: String(payload.diagnosis || ''),
      revisedEssay: String(payload.revisedEssay || ''),
      inlineErrorCount: typeof payload.inlineErrorCount === 'number' ? payload.inlineErrorCount : null
    };

    const localMap = getLocalBackup();
    localMap[id] = record;
    saveLocalBackup(localMap);

    try {
      await fetch(`${RTDB_BASE}/${RTDB_NODE}/${encodeURIComponent(id)}.json`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(record)
      });
    } catch (err) {
      console.warn('[LetterStudentManager] Cloud PUT warning:', err);
    }

    return id;
  }

  async function patchSubmissionWithAI(recordId, aiData) {
    if (!recordId || !aiData || typeof aiData.overallScore === 'undefined') return;
    const aiScore = Number(aiData.overallScore);
    if (isNaN(aiScore)) return;

    const patch = {
      score: Number(aiScore.toFixed(1)),
      scoreSource: 'ai',
      scores: aiData.scores || null,
      diagnosis: (aiData.diagnosis && aiData.diagnosis.overallDiagnosis) ? String(aiData.diagnosis.overallDiagnosis) : '',
      revisedEssay: aiData.revisedEssay ? String(aiData.revisedEssay) : '',
      inlineErrorCount: Array.isArray(aiData.inlineErrors) ? aiData.inlineErrors.length : null,
      gradedAt: Date.now()
    };

    const localMap = getLocalBackup();
    if (localMap[recordId]) {
      localMap[recordId] = Object.assign({}, localMap[recordId], patch);
      saveLocalBackup(localMap);
    }

    try {
      await fetch(`${RTDB_BASE}/${RTDB_NODE}/${encodeURIComponent(recordId)}.json`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch)
      });
    } catch (err) {
      console.warn('[LetterStudentManager] Cloud PATCH warning:', err);
    }
  }

  async function fetchAllRecords() {
    let cloudMap = {};
    try {
      const resp = await fetch(`${RTDB_BASE}/${RTDB_NODE}.json?ts=${Date.now()}`, {
        method: 'GET',
        cache: 'no-store'
      });
      if (resp.ok) {
        const data = await resp.json();
        if (data && typeof data === 'object') cloudMap = data;
      }
    } catch (err) {
      console.warn('[LetterStudentManager] Cloud GET warning:', err);
    }

    const localMap = getLocalBackup();
    const mergedMap = Object.assign({}, localMap, cloudMap);
    const list = Object.keys(mergedMap)
      .map(k => mergedMap[k])
      .filter(r => r && typeof r === 'object' && r.studentName)
      .sort((a, b) => Number(b.submittedAt || 0) - Number(a.submittedAt || 0));

    managerState.records = list;
    managerState.lastSyncedAt = formatDateTimeVi(Date.now());
    return list;
  }

  async function deleteRecord(recordId) {
    if (!recordId) return false;
    const localMap = getLocalBackup();
    if (localMap[recordId]) {
      delete localMap[recordId];
      saveLocalBackup(localMap);
    }
    try {
      await fetch(`${RTDB_BASE}/${RTDB_NODE}/${encodeURIComponent(recordId)}.json`, {
        method: 'DELETE'
      });
    } catch (err) {
      console.warn('[LetterStudentManager] Cloud DELETE warning:', err);
    }
    managerState.records = managerState.records.filter(r => r.id !== recordId);
    updateCountBadges();
    return true;
  }

  // --------------------------------------------------------------------------
  // 2. STYLES & DOM INJECTION
  // --------------------------------------------------------------------------
  function injectStyles() {
    if (document.getElementById('lsm-manager-styles')) return;
    const style = document.createElement('style');
    style.id = 'lsm-manager-styles';
    style.textContent = `
      .btn-lsm-teacher-sidebar {
        width: calc(100% - 1.5rem);
        margin: 0.55rem 0.75rem 0.35rem;
        padding: 0.68rem 0.9rem;
        border: 1px solid rgba(99, 102, 241, 0.35);
        border-radius: 12px;
        background: linear-gradient(135deg, #4f46e5, #6366f1);
        color: #ffffff;
        font-family: inherit;
        font-size: 0.82rem;
        font-weight: 800;
        letter-spacing: 0.02em;
        cursor: pointer;
        display: none;
        align-items: center;
        justify-content: center;
        gap: 0.5rem;
        box-shadow: 0 6px 16px rgba(79, 70, 229, 0.28);
        transition: transform 0.16s ease, box-shadow 0.16s ease, filter 0.16s ease;
      }
      .btn-lsm-teacher-sidebar:hover {
        transform: translateY(-1px);
        box-shadow: 0 10px 22px rgba(79, 70, 229, 0.36);
        filter: brightness(1.05);
      }
      .btn-lsm-teacher-header {
        display: none;
        align-items: center;
        gap: 0.45rem;
        padding: 0.44rem 0.85rem;
        border-radius: 999px;
        border: 1px solid rgba(99, 102, 241, 0.35);
        background: linear-gradient(135deg, #4f46e5, #6366f1);
        color: #ffffff;
        font-family: inherit;
        font-size: 0.8rem;
        font-weight: 700;
        cursor: pointer;
        box-shadow: 0 3px 10px rgba(79, 70, 229, 0.22);
        transition: transform 0.15s ease, filter 0.15s ease;
        white-space: nowrap;
      }
      .btn-lsm-teacher-header:hover {
        transform: translateY(-1px);
        filter: brightness(1.06);
      }
      .lsm-badge-count {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        min-width: 20px;
        height: 20px;
        padding: 0 6px;
        border-radius: 999px;
        background: rgba(255, 255, 255, 0.24);
        color: #ffffff;
        font-size: 0.72rem;
        font-weight: 800;
      }

      .lsm-overlay {
        position: fixed;
        inset: 0;
        background: rgba(15, 23, 42, 0.65);
        backdrop-filter: blur(5px);
        z-index: 99990;
        display: none;
        align-items: center;
        justify-content: center;
        padding: 1rem;
      }
      .lsm-overlay.is-open { display: flex; }

      .lsm-card {
        position: relative;
        width: min(1160px, 96vw);
        max-height: 92vh;
        background: #ffffff;
        color: #0f172a;
        border-radius: 20px;
        border: 1px solid #cbd5e1;
        box-shadow: 0 24px 60px rgba(15, 23, 42, 0.35);
        display: flex;
        flex-direction: column;
        overflow: hidden;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      }
      .lsm-close {
        position: absolute;
        top: 14px;
        right: 16px;
        width: 36px;
        height: 36px;
        border-radius: 10px;
        border: none;
        background: rgba(255, 255, 255, 0.18);
        color: #ffffff;
        font-size: 1.45rem;
        line-height: 1;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        transition: background 0.15s;
      }
      .lsm-close:hover { background: rgba(255, 255, 255, 0.32); }

      .lsm-header {
        background: linear-gradient(135deg, #312e81 0%, #4f46e5 55%, #0284c7 100%);
        color: #ffffff;
        padding: 1.2rem 3.5rem 1.15rem 1.5rem;
        display: flex;
        align-items: center;
        gap: 0.95rem;
      }
      .lsm-header-icon {
        width: 46px;
        height: 46px;
        border-radius: 13px;
        background: rgba(255, 255, 255, 0.18);
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: 1.35rem;
        flex-shrink: 0;
      }
      .lsm-header h3 {
        margin: 0;
        font-size: 1.12rem;
        font-weight: 800;
        letter-spacing: 0.02em;
        color: #ffffff !important;
      }
      .lsm-header p {
        margin: 0.22rem 0 0;
        font-size: 0.84rem;
        color: rgba(255, 255, 255, 0.88) !important;
      }

      .lsm-kpi-grid {
        display: grid;
        grid-template-columns: repeat(4, minmax(0, 1fr));
        gap: 0.75rem;
        padding: 1rem 1.4rem 0.65rem;
        background: #f8fafc;
        border-bottom: 1px solid #e2e8f0;
      }
      .lsm-kpi {
        background: #ffffff;
        border: 1px solid #e2e8f0;
        border-radius: 12px;
        padding: 0.75rem 0.95rem;
        text-align: center;
      }
      .lsm-kpi.is-accent { border-color: #c7d2fe; background: #eef2ff; }
      .lsm-kpi.is-green { border-color: #a7f3d0; background: #ecfdf5; }
      .lsm-kpi.is-amber { border-color: #fde68a; background: #fffbeb; }
      .lsm-kpi-val {
        font-size: 1.5rem;
        font-weight: 900;
        color: #1e293b;
        line-height: 1.15;
      }
      .lsm-kpi.is-accent .lsm-kpi-val { color: #4338ca; }
      .lsm-kpi.is-green .lsm-kpi-val { color: #047857; }
      .lsm-kpi.is-amber .lsm-kpi-val { color: #b45309; }
      .lsm-kpi-lbl {
        margin-top: 0.2rem;
        font-size: 0.75rem;
        font-weight: 600;
        color: #64748b;
      }

      .lsm-toolbar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 0.65rem;
        padding: 0.75rem 1.4rem 0.55rem;
        background: #ffffff;
      }
      .lsm-tabs {
        display: inline-flex;
        gap: 0.4rem;
        background: #f1f5f9;
        padding: 0.25rem;
        border-radius: 10px;
      }
      .lsm-tab {
        border: none;
        background: transparent;
        color: #475569;
        padding: 0.45rem 0.9rem;
        border-radius: 8px;
        font-size: 0.83rem;
        font-weight: 700;
        cursor: pointer;
        font-family: inherit;
        transition: all 0.15s;
      }
      .lsm-tab.is-active {
        background: #ffffff;
        color: #4338ca;
        box-shadow: 0 2px 6px rgba(15, 23, 42, 0.08);
      }
      .lsm-actions {
        display: flex;
        align-items: center;
        gap: 0.5rem;
      }
      .lsm-btn {
        border: 1px solid #cbd5e1;
        background: #ffffff;
        color: #1e293b;
        padding: 0.44rem 0.82rem;
        border-radius: 9px;
        font-size: 0.8rem;
        font-weight: 700;
        cursor: pointer;
        font-family: inherit;
        display: inline-flex;
        align-items: center;
        gap: 0.35rem;
        transition: all 0.15s;
      }
      .lsm-btn:hover { background: #f8fafc; border-color: #94a3b8; }
      .lsm-btn.is-green {
        background: #059669;
        border-color: #059669;
        color: #ffffff;
      }
      .lsm-btn.is-green:hover { background: #047857; }

      .lsm-filters {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 0.55rem;
        padding: 0.45rem 1.4rem 0.85rem;
        border-bottom: 1px solid #e2e8f0;
        background: #ffffff;
      }
      .lsm-pills {
        display: inline-flex;
        gap: 0.3rem;
      }
      .lsm-pill {
        border: 1px solid #cbd5e1;
        background: #ffffff;
        color: #475569;
        padding: 0.35rem 0.72rem;
        border-radius: 999px;
        font-size: 0.78rem;
        font-weight: 700;
        cursor: pointer;
        font-family: inherit;
      }
      .lsm-pill.is-active {
        background: #4f46e5;
        border-color: #4f46e5;
        color: #ffffff;
      }
      .lsm-select, .lsm-search {
        padding: 0.4rem 0.75rem;
        border: 1px solid #cbd5e1;
        border-radius: 9px;
        font-size: 0.82rem;
        font-family: inherit;
        color: #0f172a;
        background: #ffffff;
      }
      .lsm-search {
        flex: 1;
        min-width: 200px;
      }
      .lsm-roster-chk {
        display: inline-flex;
        align-items: center;
        gap: 0.38rem;
        font-size: 0.8rem;
        font-weight: 600;
        color: #334155;
        cursor: pointer;
        user-select: none;
      }

      .lsm-body, .lsm-detail {
        flex: 1;
        overflow-y: auto;
        padding: 1rem 1.4rem 1.35rem;
        background: #f8fafc;
      }
      .lsm-loading, .lsm-empty {
        text-align: center;
        padding: 2.5rem 1rem;
        color: #64748b;
        font-size: 0.92rem;
        font-weight: 600;
      }

      .lsm-table-wrap {
        background: #ffffff;
        border: 1px solid #e2e8f0;
        border-radius: 14px;
        overflow-x: auto;
      }
      .lsm-table {
        width: 100%;
        border-collapse: collapse;
        font-size: 0.84rem;
      }
      .lsm-table th {
        background: #f1f5f9;
        color: #334155;
        font-weight: 800;
        text-align: left;
        padding: 0.72rem 0.75rem;
        border-bottom: 1px solid #e2e8f0;
        white-space: nowrap;
        font-size: 0.78rem;
        text-transform: uppercase;
        letter-spacing: 0.03em;
      }
      .lsm-table td {
        padding: 0.68rem 0.75rem;
        border-bottom: 1px solid #f1f5f9;
        color: #0f172a;
        vertical-align: middle;
      }
      .lsm-table tr:hover td { background: #f8faff; }
      .lsm-table tr.is-roster-only td { opacity: 0.68; background: #fafafa; }
      .lsm-center { text-align: center !important; }
      .lsm-muted { color: #94a3b8; font-size: 0.8rem; }

      .lsm-cls-badge {
        display: inline-block;
        padding: 0.16rem 0.52rem;
        border-radius: 999px;
        background: #e0e7ff;
        color: #3730a3;
        font-size: 0.74rem;
        font-weight: 800;
      }
      .lsm-lvl-badge {
        display: inline-block;
        padding: 0.16rem 0.5rem;
        border-radius: 6px;
        font-size: 0.73rem;
        font-weight: 800;
      }
      .lsm-lvl-badge.is-b1 { background: #dbeafe; color: #1d4ed8; }
      .lsm-lvl-badge.is-b2 { background: #ede9fe; color: #6d28d9; }

      .lsm-pill-num {
        display: inline-block;
        padding: 0.18rem 0.55rem;
        border-radius: 999px;
        font-size: 0.76rem;
        font-weight: 800;
      }
      .lsm-pill-num.is-done { background: #dcfce7; color: #166534; }
      .lsm-pill-num.is-zero { background: #f1f5f9; color: #64748b; }

      .lsm-score-val { font-weight: 900; font-size: 0.92rem; color: #1e3a8a; }
      .lsm-score-sub { display: block; font-size: 0.71rem; color: #64748b; }
      .lsm-src-tag {
        display: inline-block;
        margin-top: 2px;
        padding: 1px 6px;
        border-radius: 999px;
        font-size: 0.67rem;
        font-weight: 700;
      }
      .lsm-src-tag.is-ai { background: #dbeafe; color: #1d4ed8; }
      .lsm-src-tag.is-sys { background: #fef3c7; color: #92400e; }

      .lsm-btn-view {
        border: 1px solid #c7d2fe;
        background: #eef2ff;
        color: #4338ca;
        padding: 0.32rem 0.68rem;
        border-radius: 8px;
        font-size: 0.77rem;
        font-weight: 700;
        cursor: pointer;
        font-family: inherit;
        white-space: nowrap;
      }
      .lsm-btn-view:hover { background: #4f46e5; color: #ffffff; border-color: #4f46e5; }

      .lsm-btn-del {
        border: 1px solid #fecaca;
        background: #fef2f2;
        color: #b91c1c;
        padding: 0.3rem 0.52rem;
        border-radius: 8px;
        font-size: 0.76rem;
        cursor: pointer;
        margin-left: 0.25rem;
      }
      .lsm-btn-del:hover { background: #dc2626; color: #ffffff; border-color: #dc2626; }

      .lsm-detail-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 0.75rem;
        margin-bottom: 1rem;
        padding-bottom: 0.75rem;
        border-bottom: 1px solid #e2e8f0;
      }
      .lsm-detail-info {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 0.5rem;
        font-size: 0.92rem;
      }
      .lsm-letter-card {
        background: #ffffff;
        border: 1px solid #e2e8f0;
        border-radius: 14px;
        padding: 1rem 1.15rem;
        margin-bottom: 0.85rem;
        box-shadow: 0 2px 8px rgba(15, 23, 42, 0.04);
      }
      .lsm-letter-card.is-highlight {
        border: 2px solid #4f46e5;
        box-shadow: 0 6px 20px rgba(79, 70, 229, 0.14);
      }
      .lsm-letter-head {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 1rem;
        flex-wrap: wrap;
      }
      .lsm-letter-meta {
        font-size: 0.79rem;
        color: #64748b;
        margin-top: 0.25rem;
      }
      .lsm-letter-score {
        text-align: right;
        background: #eff6ff;
        border: 1px solid #bfdbfe;
        padding: 0.42rem 0.78rem;
        border-radius: 10px;
        min-width: 112px;
      }
      .lsm-letter-score strong { font-size: 1.2rem; color: #1d4ed8; }
      .lsm-criteria-strip {
        display: flex;
        flex-wrap: wrap;
        gap: 0.45rem;
        margin-top: 0.65rem;
      }
      .lsm-crit-chip {
        background: #f1f5f9;
        color: #334155;
        border-radius: 7px;
        padding: 0.22rem 0.58rem;
        font-size: 0.75rem;
        font-weight: 700;
      }
      .lsm-details {
        margin-top: 0.75rem;
        border: 1px solid #e2e8f0;
        border-radius: 10px;
        overflow: hidden;
      }
      .lsm-details summary {
        padding: 0.55rem 0.85rem;
        background: #f8fafc;
        font-size: 0.82rem;
        font-weight: 700;
        color: #334155;
        cursor: pointer;
        user-select: none;
      }
      .lsm-letter-text {
        padding: 0.9rem 1rem;
        white-space: pre-wrap;
        line-height: 1.72;
        font-size: 0.92rem;
        color: #0f172a;
        background: #ffffff;
        border-top: 1px solid #e2e8f0;
      }
      .lsm-diag-box {
        margin-top: 0.65rem;
        padding: 0.68rem 0.9rem;
        background: #fefce8;
        border: 1px solid #fde68a;
        border-radius: 9px;
        font-size: 0.83rem;
        line-height: 1.55;
        color: #713f12;
      }

      .lsm-footer {
        padding: 0.65rem 1.4rem;
        background: #ffffff;
        border-top: 1px solid #e2e8f0;
        font-size: 0.78rem;
        color: #64748b;
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 0.5rem;
      }

      @media (max-width: 768px) {
        .lsm-kpi-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
        .lsm-header { padding: 1rem 3rem 1rem 1rem; }
        .lsm-body, .lsm-detail { padding: 0.8rem; }
      }
    `;
    document.head.appendChild(style);
  }

  function ensureManagerDom() {
    injectStyles();

    // 1. Sidebar button right after #studentProfileCard
    const profileCard = document.getElementById('studentProfileCard');
    if (profileCard && profileCard.parentNode && !document.getElementById('btn-lsm-teacher-sidebar')) {
      const btn = document.createElement('button');
      btn.id = 'btn-lsm-teacher-sidebar';
      btn.type = 'button';
      btn.className = 'btn-lsm-teacher-sidebar';
      btn.innerHTML = `<i class="fa-solid fa-users-viewfinder"></i><span>QUẢN LÝ HỌC VIÊN</span><span class="lsm-badge-count" id="lsm-badge-sidebar" style="display:none;">0</span>`;
      btn.addEventListener('click', openModal);
      profileCard.insertAdjacentElement('afterend', btn);
    }

    // 2. Top header quick button inside .top-header .header-actions
    const headerActions = document.querySelector('.top-header .header-actions');
    if (headerActions && !document.getElementById('btn-lsm-teacher-header')) {
      const hBtn = document.createElement('button');
      hBtn.id = 'btn-lsm-teacher-header';
      hBtn.type = 'button';
      hBtn.className = 'btn-lsm-teacher-header';
      hBtn.innerHTML = `<i class="fa-solid fa-users-viewfinder"></i><span>Quản lý HV</span><span class="lsm-badge-count" id="lsm-badge-header" style="display:none;">0</span>`;
      hBtn.addEventListener('click', openModal);
      headerActions.insertBefore(hBtn, headerActions.firstChild);
    }

    // 3. Full Modal
    if (!document.getElementById('lsm-overlay')) {
      const overlay = document.createElement('div');
      overlay.id = 'lsm-overlay';
      overlay.className = 'lsm-overlay';
      overlay.innerHTML = `
        <div class="lsm-card" role="dialog" aria-modal="true" aria-labelledby="lsm-title">
          <button type="button" class="lsm-close" id="btn-lsm-close" aria-label="Đóng">&times;</button>

          <div class="lsm-header">
            <div class="lsm-header-icon"><i class="fa-solid fa-envelope-open-text"></i></div>
            <div>
              <h3 id="lsm-title">QUẢN LÝ HỌC VIÊN — PHÒNG VIẾT THƯ (B1 &amp; B2)</h3>
              <p>Xem danh sách học viên đã nộp thư, điểm Trợ lý Miss Nguyệt (4 tiêu chí), đọc toàn bộ bài thư và xuất Excel.</p>
            </div>
          </div>

          <div class="lsm-kpi-grid">
            <div class="lsm-kpi">
              <div class="lsm-kpi-val" id="lsm-kpi-students">0</div>
              <div class="lsm-kpi-lbl">Học viên đã nộp bài</div>
            </div>
            <div class="lsm-kpi is-accent">
              <div class="lsm-kpi-val" id="lsm-kpi-letters">0</div>
              <div class="lsm-kpi-lbl">Tổng bài thư đã nộp</div>
            </div>
            <div class="lsm-kpi is-green">
              <div class="lsm-kpi-val" id="lsm-kpi-avg">--</div>
              <div class="lsm-kpi-lbl">Điểm trung bình (/10)</div>
            </div>
            <div class="lsm-kpi is-amber">
              <div class="lsm-kpi-val" id="lsm-kpi-pass">0</div>
              <div class="lsm-kpi-lbl">Số bài đạt chuẩn</div>
            </div>
          </div>

          <div class="lsm-toolbar">
            <div class="lsm-tabs" id="lsm-tabs">
              <button type="button" class="lsm-tab is-active" data-tab="students">📋 Tổng hợp học viên</button>
              <button type="button" class="lsm-tab" data-tab="logs">📝 Nhật ký bài thư mới nhất</button>
            </div>
            <div class="lsm-actions">
              <button type="button" class="lsm-btn" id="btn-lsm-refresh">🔄 Làm mới</button>
              <button type="button" class="lsm-btn is-green" id="btn-lsm-export">📥 Xuất Excel (.CSV)</button>
            </div>
          </div>

          <div class="lsm-filters">
            <div class="lsm-pills" id="lsm-level-pills">
              <button type="button" class="lsm-pill is-active" data-level="ALL">Tất cả (B1 &amp; B2)</button>
              <button type="button" class="lsm-pill" data-level="B1">Phòng B1</button>
              <button type="button" class="lsm-pill" data-level="B2">Phòng B2</button>
            </div>
            <select id="lsm-class-filter" class="lsm-select" title="Lọc theo lớp">
              <option value="ALL">Tất cả các lớp</option>
            </select>
            <input type="search" id="lsm-search-input" class="lsm-search" placeholder="Tìm theo tên học viên, lớp hoặc tên đề thư...">
            <label class="lsm-roster-chk" title="Hiển thị thêm học viên trong danh sách lớp chưa nộp bức thư nào">
              <input type="checkbox" id="lsm-show-roster">
              <span>Hiện cả HV chưa nộp bài</span>
            </label>
          </div>

          <div id="lsm-body" class="lsm-body">
            <div class="lsm-loading">Đang tải kết quả học viên...</div>
          </div>

          <div id="lsm-detail" class="lsm-detail" style="display:none;"></div>

          <div class="lsm-footer">
            <span id="lsm-sync-note">Đồng bộ trực tiếp Cloud (Firebase RTDB)</span>
            <span>Dành riêng cho Giáo viên (PTMN)</span>
          </div>
        </div>
      `;
      document.body.appendChild(overlay);

      overlay.addEventListener('click', (e) => {
        if (e.target === overlay) closeModal();
      });
      document.getElementById('btn-lsm-close').addEventListener('click', closeModal);
      document.getElementById('btn-lsm-refresh').addEventListener('click', () => refreshModal(false));
      document.getElementById('btn-lsm-export').addEventListener('click', exportFilteredCsv);

      document.getElementById('lsm-tabs').addEventListener('click', (e) => {
        const btn = e.target.closest('.lsm-tab');
        if (!btn) return;
        managerState.activeTab = btn.getAttribute('data-tab') || 'students';
        document.querySelectorAll('#lsm-tabs .lsm-tab').forEach(b => b.classList.toggle('is-active', b === btn));
        hideDetailView();
        renderContent();
      });

      document.getElementById('lsm-level-pills').addEventListener('click', (e) => {
        const btn = e.target.closest('.lsm-pill');
        if (!btn) return;
        managerState.levelFilter = btn.getAttribute('data-level') || 'ALL';
        document.querySelectorAll('#lsm-level-pills .lsm-pill').forEach(b => b.classList.toggle('is-active', b === btn));
        hideDetailView();
        renderContent();
      });

      document.getElementById('lsm-class-filter').addEventListener('change', (e) => {
        managerState.classFilter = e.target.value || 'ALL';
        hideDetailView();
        renderContent();
      });

      document.getElementById('lsm-search-input').addEventListener('input', (e) => {
        managerState.searchQuery = e.target.value || '';
        hideDetailView();
        renderContent();
      });

      document.getElementById('lsm-show-roster').addEventListener('change', (e) => {
        managerState.showUnsubmittedRoster = Boolean(e.target.checked);
        hideDetailView();
        renderContent();
      });
    }
  }

  function updateCountBadges() {
    const uniqueStudents = new Set(managerState.records.map(r => `${r.level}|${slug(r.studentName)}`));
    const count = uniqueStudents.size;
    ['lsm-badge-sidebar', 'lsm-badge-header'].forEach(id => {
      const el = document.getElementById(id);
      if (!el) return;
      if (count > 0) {
        el.textContent = String(count);
        el.style.display = 'inline-flex';
      } else {
        el.style.display = 'none';
      }
    });
  }

  function populateClassOptions() {
    const sel = document.getElementById('lsm-class-filter');
    if (!sel) return;
    const prev = managerState.classFilter || 'ALL';
    const classSet = new Set();
    const roster = getRosterMap();
    Object.keys(roster).forEach(k => {
      if (k && k !== 'B2') classSet.add(k.toUpperCase());
    });
    managerState.records.forEach(r => {
      if (r.studentClass) classSet.add(String(r.studentClass).toUpperCase());
    });
    const sorted = Array.from(classSet).sort();
    sel.innerHTML = `<option value="ALL">Tất cả các lớp</option>` +
      sorted.map(c => `<option value="${esc(c)}">Lớp ${esc(c)}</option>`).join('');
    if (sorted.includes(prev)) {
      sel.value = prev;
    } else {
      sel.value = 'ALL';
      managerState.classFilter = 'ALL';
    }
  }

  function buildStudentSummaries(records) {
    const map = new Map();
    records.forEach(r => {
      const key = `${r.level || 'B1'}|${slug(r.studentName)}`;
      if (!map.has(key)) {
        map.set(key, {
          key: key,
          level: r.level || 'B1',
          fullName: r.studentName,
          classCode: String(r.studentClass || '').toUpperCase(),
          letters: [],
          latestAt: 0,
          latestDate: '',
          latestTopic: '',
          isRosterOnly: false
        });
      }
      const st = map.get(key);
      st.letters.push(r);
      if (Number(r.submittedAt || 0) >= st.latestAt) {
        st.latestAt = Number(r.submittedAt || 0);
        st.latestDate = r.date || formatDateTimeVi(r.submittedAt);
        st.latestTopic = (r.topicId ? `Đề ${r.topicId}: ` : '') + (r.topicTitle || 'Bài thư VSTEP');
        if (r.studentClass) st.classCode = String(r.studentClass).toUpperCase();
      }
    });

    const list = Array.from(map.values()).map(st => {
      const scored = st.letters.filter(x => typeof x.score === 'number' && !isNaN(x.score));
      st.avgScore = scored.length > 0
        ? Number((scored.reduce((acc, x) => acc + x.score, 0) / scored.length).toFixed(1))
        : null;
      st.lettersCount = st.letters.length;
      return st;
    });

    if (managerState.showUnsubmittedRoster) {
      const roster = getRosterMap();
      const existingNameClass = new Set(list.map(s => `${s.classCode}|${slug(s.fullName)}`));
      const existingNames = new Set(list.map(s => slug(s.fullName)));
      const targetLvl = managerState.levelFilter === 'ALL' ? detectLevel() : managerState.levelFilter;

      Object.keys(roster).forEach(cls => {
        if (!cls || cls === 'B2') return;
        const arr = roster[cls];
        if (!Array.isArray(arr)) return;
        arr.forEach(name => {
          const sl = slug(name);
          const upCls = cls.toUpperCase();
          if (!existingNameClass.has(`${upCls}|${sl}`) && !existingNames.has(sl)) {
            list.push({
              key: `${targetLvl}|${sl}`,
              level: targetLvl,
              fullName: name,
              classCode: upCls,
              letters: [],
              lettersCount: 0,
              avgScore: null,
              latestAt: 0,
              latestDate: '',
              latestTopic: '',
              isRosterOnly: true
            });
          }
        });
      });
    }

    list.sort((a, b) => {
      if (a.isRosterOnly !== b.isRosterOnly) return a.isRosterOnly ? 1 : -1;
      return Number(b.latestAt || 0) - Number(a.latestAt || 0);
    });
    return list;
  }

  function getFilteredRecords() {
    const lvl = managerState.levelFilter;
    const cls = managerState.classFilter;
    const rawQ = (managerState.searchQuery || '').toLowerCase().trim();
    const normQ = norm(rawQ);

    return managerState.records.filter(r => {
      if (lvl !== 'ALL' && (r.level || 'B1') !== lvl) return false;
      if (cls !== 'ALL' && String(r.studentClass || '').toUpperCase() !== cls) return false;
      if (rawQ) {
        const hay = `${r.studentName} ${r.studentClass} ${r.topicTitle} ${r.categoryTitle} ${r.topicId}`;
        if (!hay.toLowerCase().includes(rawQ) && !norm(hay).includes(normQ)) return false;
      }
      return true;
    });
  }

  function renderContent() {
    const bodyEl = document.getElementById('lsm-body');
    if (!bodyEl) return;

    const lvl = managerState.levelFilter;
    const cls = managerState.classFilter;
    const rawQ = (managerState.searchQuery || '').toLowerCase().trim();
    const normQ = norm(rawQ);

    const filteredLogs = getFilteredRecords();
    const allStudents = buildStudentSummaries(managerState.records);
    const filteredStudents = allStudents.filter(st => {
      if (lvl !== 'ALL' && !st.isRosterOnly && st.level !== lvl) return false;
      if (cls !== 'ALL' && st.classCode !== cls) return false;
      if (rawQ) {
        const hay = `${st.fullName} ${st.classCode} ${st.latestTopic}`;
        if (!hay.toLowerCase().includes(rawQ) && !norm(hay).includes(normQ)) return false;
      }
      return true;
    });

    // KPIs
    const syncedStudents = filteredStudents.filter(s => !s.isRosterOnly);
    const scoredLogs = filteredLogs.filter(r => typeof r.score === 'number' && !isNaN(r.score));
    const avgScore = scoredLogs.length > 0
      ? (scoredLogs.reduce((acc, r) => acc + r.score, 0) / scoredLogs.length).toFixed(1)
      : '--';
    const passCount = filteredLogs.filter(r => isPassScore(r.score, r.level)).length;

    const elSt = document.getElementById('lsm-kpi-students');
    const elLt = document.getElementById('lsm-kpi-letters');
    const elAv = document.getElementById('lsm-kpi-avg');
    const elPs = document.getElementById('lsm-kpi-pass');
    if (elSt) elSt.textContent = String(syncedStudents.length);
    if (elLt) elLt.textContent = String(filteredLogs.length);
    if (elAv) elAv.textContent = avgScore;
    if (elPs) elPs.textContent = String(passCount);

    if (managerState.activeTab === 'students') {
      if (filteredStudents.length === 0) {
        bodyEl.innerHTML = `<div class="lsm-empty">Chưa có học viên nào nộp thư khớp bộ lọc hiện tại.<br><small>Khi học viên nộp bài ở Phòng Viết Thư B1 hoặc B2, kết quả sẽ tự động đồng bộ về đây ngay lập tức.</small></div>`;
        return;
      }

      const rows = filteredStudents.map((st, idx) => {
        const scoreHtml = typeof st.avgScore === 'number'
          ? `<span class="lsm-score-val">${st.avgScore.toFixed(1)}</span><span class="lsm-score-sub">(${((st.avgScore * 3) / 10).toFixed(1)}/3.0)</span>`
          : `<span class="lsm-muted">--</span>`;
        const countPill = st.lettersCount > 0
          ? `<span class="lsm-pill-num is-done">${st.lettersCount} thư</span>`
          : `<span class="lsm-pill-num is-zero">0 thư</span>`;
        const lvlBadge = `<span class="lsm-lvl-badge is-${st.level === 'B2' ? 'b2' : 'b1'}">${esc(st.level)}</span>`;
        const clsBadge = st.classCode ? `<span class="lsm-cls-badge">${esc(st.classCode)}</span>` : `<span class="lsm-muted">--</span>`;
        const actionBtn = st.isRosterOnly
          ? `<span class="lsm-muted">Chưa nộp</span>`
          : `<button type="button" class="lsm-btn-view" data-student-key="${esc(st.key)}">👁️ Xem bài</button>`;

        return `
          <tr class="${st.isRosterOnly ? 'is-roster-only' : ''}">
            <td class="lsm-center">${idx + 1}</td>
            <td><strong>${esc(st.fullName)}</strong></td>
            <td class="lsm-center">${clsBadge}</td>
            <td class="lsm-center">${lvlBadge}</td>
            <td class="lsm-center">${countPill}</td>
            <td class="lsm-center">${scoreHtml}</td>
            <td style="max-width:260px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${esc(st.latestTopic)}">${esc(st.latestTopic || '—')}</td>
            <td style="white-space:nowrap;font-size:0.78rem;color:#64748b;">${esc(st.latestDate || '—')}</td>
            <td class="lsm-center">${actionBtn}</td>
          </tr>
        `;
      }).join('');

      bodyEl.innerHTML = `
        <div class="lsm-table-wrap">
          <table class="lsm-table">
            <thead>
              <tr>
                <th class="lsm-center">#</th>
                <th>Họ và tên</th>
                <th class="lsm-center">Lớp</th>
                <th class="lsm-center">Phòng</th>
                <th class="lsm-center">Số bài</th>
                <th class="lsm-center">Điểm TB</th>
                <th>Bài thư gần nhất</th>
                <th>Cập nhật</th>
                <th class="lsm-center">Chi tiết</th>
              </tr>
            </thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
      `;

      bodyEl.querySelectorAll('.lsm-btn-view').forEach(btn => {
        btn.addEventListener('click', () => {
          openStudentDetail(btn.getAttribute('data-student-key'), null);
        });
      });
    } else {
      if (filteredLogs.length === 0) {
        bodyEl.innerHTML = `<div class="lsm-empty">Chưa có bài thư nào được nộp khớp bộ lọc hiện tại.</div>`;
        return;
      }

      const rows = filteredLogs.map((r, idx) => {
        const stKey = `${r.level || 'B1'}|${slug(r.studentName)}`;
        const scoreHtml = typeof r.score === 'number'
          ? `<span class="lsm-score-val">${r.score.toFixed(1)}</span>
             <span class="lsm-score-sub">(${((r.score * 3) / 10).toFixed(1)}/3.0)</span>
             <span class="lsm-src-tag ${r.scoreSource === 'ai' ? 'is-ai' : 'is-sys'}">${r.scoreSource === 'ai' ? 'Trợ lý MN' : 'Hệ thống'}</span>`
          : `<span class="lsm-muted">--</span>`;
        const lvlBadge = `<span class="lsm-lvl-badge is-${r.level === 'B2' ? 'b2' : 'b1'}">${esc(r.level || 'B1')}</span>`;
        const clsBadge = r.studentClass ? `<span class="lsm-cls-badge">${esc(r.studentClass)}</span>` : `<span class="lsm-muted">--</span>`;
        const topicLbl = (r.topicId ? `Đề ${r.topicId}: ` : '') + (r.topicTitle || 'Bài thư VSTEP');

        return `
          <tr>
            <td class="lsm-center">${idx + 1}</td>
            <td style="white-space:nowrap;font-size:0.78rem;color:#64748b;">${esc(r.date || formatDateTimeVi(r.submittedAt))}</td>
            <td><strong>${esc(r.studentName)}</strong></td>
            <td class="lsm-center">${clsBadge}</td>
            <td class="lsm-center">${lvlBadge}</td>
            <td style="max-width:280px;">${esc(topicLbl)}</td>
            <td class="lsm-center">${Number(r.wordCount || 0)} từ</td>
            <td class="lsm-center">${scoreHtml}</td>
            <td class="lsm-center" style="white-space:nowrap;">
              <button type="button" class="lsm-btn-view" data-student-key="${esc(stKey)}" data-record-id="${esc(r.id)}">👁️ Đọc thư</button>
              <button type="button" class="lsm-btn-del" data-del-id="${esc(r.id)}" title="Xóa bài nộp này">🗑️</button>
            </td>
          </tr>
        `;
      }).join('');

      bodyEl.innerHTML = `
        <div class="lsm-table-wrap">
          <table class="lsm-table">
            <thead>
              <tr>
                <th class="lsm-center">#</th>
                <th>Thời gian</th>
                <th>Học viên</th>
                <th class="lsm-center">Lớp</th>
                <th class="lsm-center">Phòng</th>
                <th>Đề thư</th>
                <th class="lsm-center">Số từ</th>
                <th class="lsm-center">Điểm</th>
                <th class="lsm-center">Xem / Xóa</th>
              </tr>
            </thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
      `;

      bodyEl.querySelectorAll('.lsm-btn-view').forEach(btn => {
        btn.addEventListener('click', () => {
          openStudentDetail(btn.getAttribute('data-student-key'), btn.getAttribute('data-record-id'));
        });
      });

      bodyEl.querySelectorAll('.lsm-btn-del').forEach(btn => {
        btn.addEventListener('click', async () => {
          const rid = btn.getAttribute('data-del-id');
          if (!rid) return;
          if (!confirm('Cô có chắc muốn xóa bài nộp này khỏi danh sách quản lý không?')) return;
          await deleteRecord(rid);
          renderContent();
        });
      });
    }
  }

  function hideDetailView() {
    managerState.detailStudentKey = null;
    managerState.highlightRecordId = null;
    const detailEl = document.getElementById('lsm-detail');
    const bodyEl = document.getElementById('lsm-body');
    if (detailEl) detailEl.style.display = 'none';
    if (bodyEl) bodyEl.style.display = 'block';
  }

  function openStudentDetail(studentKey, highlightRecordId) {
    const detailEl = document.getElementById('lsm-detail');
    const bodyEl = document.getElementById('lsm-body');
    if (!detailEl || !bodyEl || !studentKey) return;

    managerState.detailStudentKey = studentKey;
    managerState.highlightRecordId = highlightRecordId || null;

    const studentRecords = managerState.records
      .filter(r => `${r.level || 'B1'}|${slug(r.studentName)}` === studentKey)
      .sort((a, b) => Number(b.submittedAt || 0) - Number(a.submittedAt || 0));

    bodyEl.style.display = 'none';
    detailEl.style.display = 'block';

    if (studentRecords.length === 0) {
      detailEl.innerHTML = `
        <div class="lsm-detail-top">
          <button type="button" class="lsm-btn" id="btn-lsm-back">← Quay lại danh sách</button>
        </div>
        <div class="lsm-empty">Không có bài thư nào của học viên này.</div>
      `;
      document.getElementById('btn-lsm-back').addEventListener('click', hideDetailView);
      return;
    }

    const first = studentRecords[0];
    const scored = studentRecords.filter(x => typeof x.score === 'number' && !isNaN(x.score));
    const avg = scored.length > 0
      ? (scored.reduce((acc, x) => acc + x.score, 0) / scored.length).toFixed(1)
      : '--';

    const cardsHtml = studentRecords.map((r, idx) => {
      const isTarget = highlightRecordId ? (r.id === highlightRecordId) : (idx === 0);
      const sc = typeof r.score === 'number' ? r.score : null;
      const scHtml = sc !== null
        ? `<strong>${sc.toFixed(1)}</strong> / 10<div style="font-size:0.73rem;color:#475569;">Task 1: ${((sc * 3) / 10).toFixed(1)} / 3.0</div>`
        : `<strong>--</strong>`;
      const s = r.scores || null;
      const critHtml = s ? `
        <div class="lsm-criteria-strip">
          <span class="lsm-crit-chip">Task Fulfillment: ${Number(s.tf || 0).toFixed(1)}</span>
          <span class="lsm-crit-chip">Organization: ${Number(s.org || 0).toFixed(1)}</span>
          <span class="lsm-crit-chip">Vocabulary: ${Number(s.voc || 0).toFixed(1)}</span>
          <span class="lsm-crit-chip">Grammar: ${Number(s.gram || 0).toFixed(1)}</span>
          ${typeof r.inlineErrorCount === 'number' ? `<span class="lsm-crit-chip" style="background:#fee2e2;color:#991b1b;">⚠️ ${r.inlineErrorCount} lỗi cần sửa</span>` : ''}
        </div>
      ` : '';

      const diagHtml = r.diagnosis ? `
        <div class="lsm-diag-box">
          <strong>🩺 Chẩn đoán Trợ lý Miss Nguyệt:</strong> ${esc(r.diagnosis)}
        </div>
      ` : '';

      const revisedHtml = r.revisedEssay ? `
        <details class="lsm-details" style="margin-top:0.55rem;">
          <summary>✨ Xem bản thư hoàn chỉnh sau khi sửa</summary>
          <div class="lsm-letter-text">${esc(r.revisedEssay)}</div>
        </details>
      ` : '';

      return `
        <div class="lsm-letter-card ${isTarget ? 'is-highlight' : ''}">
          <div class="lsm-letter-head">
            <div style="flex:1;min-width:220px;">
              <div style="font-size:0.95rem;font-weight:800;color:#0f172a;">
                #${idx + 1} • ${r.topicId ? `Đề ${esc(r.topicId)}: ` : ''}${esc(r.topicTitle || 'Bài thư VSTEP')}
              </div>
              <div class="lsm-letter-meta">
                🕒 ${esc(r.date || formatDateTimeVi(r.submittedAt))} • ${esc(r.categoryTitle || 'Task 1')} • <strong>${Number(r.wordCount || 0)} từ</strong>
                <span class="lsm-src-tag ${r.scoreSource === 'ai' ? 'is-ai' : 'is-sys'}" style="margin-left:6px;">
                  ${r.scoreSource === 'ai' ? '🎓 Điểm Trợ lý Miss Nguyệt' : '📊 Điểm hệ thống'}
                </span>
              </div>
              ${critHtml}
            </div>
            <div style="display:flex;align-items:flex-start;gap:0.45rem;">
              <div class="lsm-letter-score">${scHtml}</div>
              <button type="button" class="lsm-btn-del" data-detail-del="${esc(r.id)}" title="Xóa bài này">🗑️</button>
            </div>
          </div>

          <details class="lsm-details" ${isTarget ? 'open' : ''}>
            <summary>📖 Đọc toàn bộ bức thư học viên đã viết (${Number(r.wordCount || 0)} từ)</summary>
            <div class="lsm-letter-text">${esc(r.content || '(Không có nội dung)')}</div>
            <div style="padding:0.45rem 0.9rem;background:#f8fafc;border-top:1px solid #e2e8f0;text-align:right;">
              <button type="button" class="lsm-btn" data-copy-letter="${esc(r.id)}" style="font-size:0.75rem;padding:0.28rem 0.65rem;">📋 Sao chép bài thư</button>
            </div>
          </details>

          ${diagHtml}
          ${revisedHtml}
        </div>
      `;
    }).join('');

    detailEl.innerHTML = `
      <div class="lsm-detail-top">
        <button type="button" class="lsm-btn" id="btn-lsm-back">← Quay lại danh sách</button>
        <div class="lsm-detail-info">
          <strong>${esc(first.studentName)}</strong>
          ${first.studentClass ? `<span class="lsm-cls-badge">Lớp ${esc(first.studentClass)}</span>` : ''}
          <span class="lsm-lvl-badge is-${first.level === 'B2' ? 'b2' : 'b1'}">Phòng ${esc(first.level || 'B1')}</span>
          <span class="lsm-pill-num is-done">${studentRecords.length} bài thư</span>
          <span class="lsm-muted">Điểm TB: <strong>${avg}/10</strong></span>
        </div>
      </div>
      ${cardsHtml}
    `;

    document.getElementById('btn-lsm-back').addEventListener('click', hideDetailView);

    detailEl.querySelectorAll('[data-copy-letter]').forEach(btn => {
      btn.addEventListener('click', () => {
        const rid = btn.getAttribute('data-copy-letter');
        const found = studentRecords.find(x => x.id === rid);
        if (found && found.content && navigator.clipboard) {
          navigator.clipboard.writeText(found.content).then(() => {
            btn.textContent = '✅ Đã sao chép!';
            setTimeout(() => { btn.textContent = '📋 Sao chép bài thư'; }, 1600);
          }).catch(() => {});
        }
      });
    });

    detailEl.querySelectorAll('[data-detail-del]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const rid = btn.getAttribute('data-detail-del');
        if (!rid) return;
        if (!confirm('Cô có chắc muốn xóa bài nộp này khỏi hệ thống quản lý không?')) return;
        await deleteRecord(rid);
        openStudentDetail(studentKey, null);
      });
    });
  }

  function exportFilteredCsv() {
    const logs = getFilteredRecords();
    if (logs.length === 0) {
      alert('Không có dữ liệu bài nộp phù hợp bộ lọc để xuất file!');
      return;
    }
    const headers = [
      'STT', 'Thời gian nộp', 'Họ và tên', 'Lớp', 'Phòng', 'Mã đề', 'Tên đề thư',
      'Dạng thư', 'Số từ', 'Điểm (/10)', 'Quy đổi Task 1 (/3.0)', 'Nguồn điểm',
      'Task Fulfillment', 'Organization', 'Vocabulary', 'Grammar', 'Nội dung bài viết'
    ];
    const csvCell = (val) => `"${String(val == null ? '' : val).replace(/"/g, '""')}"`;
    const rows = logs.map((r, i) => {
      const s = r.scores || {};
      const sc = typeof r.score === 'number' ? r.score.toFixed(1) : '';
      const sc3 = typeof r.score === 'number' ? ((r.score * 3) / 10).toFixed(1) : '';
      return [
        i + 1,
        r.date || formatDateTimeVi(r.submittedAt),
        r.studentName,
        r.studentClass,
        r.level || 'B1',
        r.topicId,
        r.topicTitle,
        r.categoryTitle,
        r.wordCount || 0,
        sc,
        sc3,
        r.scoreSource === 'ai' ? 'Trợ lý Miss Nguyệt' : 'Hệ thống',
        s.tf != null ? s.tf : '',
        s.org != null ? s.org : '',
        s.voc != null ? s.voc : '',
        s.gram != null ? s.gram : '',
        r.content || ''
      ].map(csvCell).join(',');
    });

    const csvContent = '\uFEFF' + headers.map(csvCell).join(',') + '\n' + rows.join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const d = new Date();
    const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
    a.href = url;
    a.download = `QuanLyHocVien_PhongVietThu_${stamp}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2500);
  }

  async function refreshModal(silent) {
    const bodyEl = document.getElementById('lsm-body');
    if (!silent && bodyEl) {
      bodyEl.innerHTML = `<div class="lsm-loading">🔄 Đang đồng bộ danh sách học viên &amp; bài thư từ Cloud...</div>`;
    }
    await fetchAllRecords();
    updateCountBadges();
    populateClassOptions();
    const noteEl = document.getElementById('lsm-sync-note');
    if (noteEl) {
      noteEl.textContent = `Đồng bộ trực tiếp Cloud lúc ${managerState.lastSyncedAt} • Tổng ${managerState.records.length} bài thư`;
    }
    if (!silent) {
      hideDetailView();
      renderContent();
    }
  }

  function openModal() {
    ensureManagerDom();
    const overlay = document.getElementById('lsm-overlay');
    if (overlay) overlay.classList.add('is-open');
    hideDetailView();
    refreshModal(false);
  }

  function closeModal() {
    const overlay = document.getElementById('lsm-overlay');
    if (overlay) overlay.classList.remove('is-open');
  }

  function setTeacherMode(isTeacher) {
    managerState.isTeacherMode = Boolean(isTeacher);
    ensureManagerDom();
    const sBtn = document.getElementById('btn-lsm-teacher-sidebar');
    const hBtn = document.getElementById('btn-lsm-teacher-header');
    if (sBtn) sBtn.style.display = managerState.isTeacherMode ? 'flex' : 'none';
    if (hBtn) hBtn.style.display = managerState.isTeacherMode ? 'inline-flex' : 'none';
    if (managerState.isTeacherMode) {
      refreshModal(true);
    } else {
      closeModal();
    }
  }

  function autoDetectTeacherFromState() {
    try {
      // B2 check: sessionStorage AUTH
      const authB2 = sessionStorage.getItem('vstep_letters_b2_auth_v2') || sessionStorage.getItem('vstep_b2_letter_auth_v1') || sessionStorage.getItem('vstep_b2_auth');
      if (authB2) {
        const p = JSON.parse(authB2);
        if (p && p.isTeacher) {
          setTeacherMode(true);
          return;
        }
      }
      // B1 check: localStorage letter_student_profile
      const profB1 = localStorage.getItem('letter_student_profile');
      if (profB1) {
        const p = JSON.parse(profB1);
        const nm = String((p && p.name) || '').trim().toUpperCase();
        const cl = String((p && p.class) || '').trim().toUpperCase();
        if (nm === 'PTMN' || cl === 'GV') {
          setTeacherMode(true);
          return;
        }
      }
    } catch (e) {}
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      ensureManagerDom();
      autoDetectTeacherFromState();
    });
  } else {
    ensureManagerDom();
    autoDetectTeacherFromState();
  }

  root.LetterStudentManager = {
    recordSubmission,
    patchSubmissionWithAI,
    setTeacherMode,
    openModal,
    closeModal,
    refresh: refreshModal
  };
})(window);
