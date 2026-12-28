/**
 * client.js — 页面可视化（Client 半区）
 *
 * 两个挂载点：
 *   1. `main` + `sidebar.panellist` —— 侧边栏一级面板（主从布局，10 组 / 14 页）
 *   2. `conversation.input.dock` —— 输入框上方一行「认知」轻条（本轮注入多少字）
 *
 * 全部数据走 HTTP，**不进模型上下文、不消耗 token**。
 * 轮询节奏：/state 2 秒（计数）、/injected 4 秒（轻条）。
 *
 * 2026-12-06：旧面板（createDock / createSidebarPanel 及其 3000+ 行样式与文案表）
 * 已整体删除。当时用 TypeScript AST 做可达性分析确认零引用，删除后
 * 用 vm 沙箱真实加载 + 13 个页签逐个渲染验证（全部通过）。
 */

// ⚠️ 构建标记：用于肉眼确认「面板加载的是哪一版 client.js」。
// 调试用——每次 build 后这个时间戳会变，面板上能看到就说明是这一版。
const CLIENT_BUILD = "2026-12-29 01:28";

// U1b 无障碍（frontend-design 底线）：focus-visible 焦点环 + prefers-reduced-motion。
// 伪类/媒体查询内联 style 写不了，注入一次 <style>；用 .cog-ui 作用域，避免影响宿主 UI。
let __cogStylesDone = false;
const ensurePluginStyles = () => {
  try {
    if (__cogStylesDone || typeof document === 'undefined') return;
    if (document.getElementById('cog-ui-styles')) { __cogStylesDone = true; return; }
    const st = document.createElement('style');
    st.id = 'cog-ui-styles';
    st.textContent = [
      '.cog-ui button:focus-visible,.cog-ui [role="button"]:focus-visible,.cog-ui [tabindex]:focus-visible,.cog-ui input:focus-visible,.cog-ui textarea:focus-visible{outline:2px solid var(--dsw-alias-brand-primary)!important;outline-offset:2px!important;}',
      '.cog-ui .cog-row:focus{outline:none!important;}',
      '.cog-ui .cog-row:focus-visible{outline:2px solid var(--dsw-alias-brand-primary)!important;outline-offset:-2px!important;}',
      '@media (prefers-reduced-motion: reduce){.cog-ui *{transition-duration:1ms!important;animation-duration:1ms!important;}}',
    ].join('\n');
    document.head.appendChild(st);
    __cogStylesDone = true;
  } catch { /* 注入失败不影响功能 */ }
};
window.__ModuleLoader__.load({
  id: 'dsh-cognition-engine',
  factory(require) {
    const React = require('react');
    const h = React.createElement;

    // 桌面对话的消息缓存（2026-11-30）。
    //
    // **为什么不用 React state**：两次加 useState/useEffect 都让整个面板白屏，
    // 而纯静态版本正常。改成模块级缓存 + 复用已有的 setTick 触发重渲染。
    // 桌面悬浮窗的外观配置缓存（窗口开关 + 两个透明度）。
    // 跟 CHAT_CACHE 同一套思路：模块级缓存，重渲染靠已有的 setTick。



    // U1 尺寸尺度（统一散值；后续卡片/间距逐步替换到这里）
    const TY = { xs: 11, sm: 12, md: 13, lg: 15, xl: 20 };
    const SP = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24 };
    const RD = { control: 6, card: 10, overlay: 14 };
    // 品牌底上的文字色：主题没提供 on-brand token，白字对比度最稳，集中一处便于将来改。





    /** 面板形态的外框样式：整列可用，自己管滚动。 */

    /** 面板里可滚动的正文区（页签栏固定、正文独立滚动）。 */

    /* ---------------- 人格页面（settings.section） ---------------- */






    /* ---------------- 学习面板（预算 / shadow / CPE / 提醒 / 检索） ---------------- */





    /* ---------------- 超级代理页签：只读镜像 dsh-superagent ---------------- */





// ═══════════════════════════════════════════════════════════════════
// R1 全量重构·新版面板（co-exist：旧面板不动，新面板挂独立入口）
// 设计：tokens → primitives → shell（Nav + Panel）→ 注入带（招牌）
// 依据：frontend-design（token-first / 少而克制 / a11y 底线）;
//       §13 实测约束（文字只用 label 色；success/warn 只做填充；on-brand=bg-base）;
//       Shneiderman VISM（Overview→details）；Tufte（data-ink）。
// ═══════════════════════════════════════════════════════════════════
// ═══════════════════════════════════════════════════════════════════
// L6 对话区「认知会话」轻条（conversation.input.dock）
//
// 依据 Pousman & Stasko《A Taxonomy of Ambient Information Systems》与 Weiser 平静技术：
// 常驻在边缘、低对比、不抢注意力；异常/点开才把注意力拉回中心。
// 依据 Shneiderman VISM：这条是 overview，点开才是 details。
// 反面教训：旧版曾在输入框上方放 66%×60vh 浮层，用户明确说"挡视线"被删——本版只做单行。
// ═══════════════════════════════════════════════════════════════════
function createCognitionDock(ctx) {
  const C = {
    label: 'var(--dsw-alias-label-primary)',
    label2: 'var(--dsw-alias-label-secondary)',
    border1: 'var(--dsw-alias-border-l1)',
    border2: 'var(--dsw-alias-border-l2)',
    layer2: 'var(--dsw-alias-bg-layer-2)',
    brand: 'var(--dsw-alias-brand-primary)',
  };
  return function CognitionDock() {
    const [inj, setInj] = React.useState(null);
    const [open, setOpen] = React.useState(false);
    React.useEffect(() => {
      let alive = true;
      const load = () => {
        try {
          fetch('/cognition-engine/injected', { cache: 'no-store' })
            .then((r) => (r.ok ? r.json() : null))
            .then((d) => { if (alive) setInj(d); })
            .catch(() => {});
        } catch (err) { /* 拿不到就不显示 */ }
      };
      load();
      const t = setInterval(load, 4000);
      return () => { alive = false; clearInterval(t); };
    }, []);
    // 没数据 / 本轮没注入 → 整条不渲染（不占位、不吵）
    if (inj === null) return null;
    // 只认「已提交」的注入快照；还没进模型（未提交）时不在输入框上方报数字
    if (inj.committed !== true) return null;
    const chars = inj.chars != null ? Number(inj.chars) : 0;
    if (!(chars > 0)) return null;
    const rules = inj.ruleCount != null ? inj.ruleCount : '—';
    const sysLen = typeof inj.systemText === 'string' ? inj.systemText.length : 0;
    const noteLen = typeof inj.noteText === 'string' ? inj.noteText.length : 0;
    const total = Math.max(1, sysLen + noteLen);
    const pct = Math.round((sysLen / total) * 100);
    return h('div', {
      style: { display: 'flex', flexDirection: 'column', gap: 4, padding: '0 2px 4px', fontSize: 11, lineHeight: '16px', color: C.label2, userSelect: 'none' },
    },
      h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
        h('span', { style: { width: 5, height: 5, borderRadius: 3, background: C.brand, flexShrink: 0 } }),
        h('span', null, '认知 · 本轮注入（已提交）'),
        h('span', { style: { color: C.label, fontVariantNumeric: 'tabular-nums' } }, '准则 ' + String(rules) + ' · ' + String(chars) + ' 字'),
        h('button', {
          type: 'button', onClick: () => setOpen(!open), 'aria-expanded': open,
          style: { font: 'inherit', fontSize: 11, padding: '0 6px', borderRadius: 4, cursor: 'pointer',
            border: '1px solid ' + C.border1, background: 'transparent', color: C.label2 },
        }, open ? '收起' : '详情')),
      open ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: 3, padding: '6px 8px', borderRadius: 6, border: '1px solid ' + C.border1, background: C.layer2 } },
        h('div', { style: { display: 'flex', height: 5, borderRadius: 3, overflow: 'hidden', border: '1px solid ' + C.border1 } },
          h('div', { style: { width: pct + '%', background: 'color-mix(in srgb, ' + C.brand + ' 55%, transparent)' } }),
          h('div', { style: { flex: '1 1 auto', background: 'color-mix(in srgb, ' + C.brand + ' 20%, transparent)' } })),
        h('div', { style: { display: 'flex', justifyContent: 'space-between' } },
          h('span', null, '稳定段 ' + pct + '%（' + sysLen + ' 字，保 cache）'),
          h('span', null, '动态段 ' + (100 - pct) + '%（' + noteLen + ' 字）')),
        h('div', { style: { opacity: 0.8 } }, '详细内容与开关在侧栏「认知引擎 → 注入」。')) : null);
  };
}

function createNextPanel(ctx) {
  // 无障碍底线（frontend-design）：焦点环 + prefers-reduced-motion 只能靠注入 <style> 实现。
  // 2026-12-06 删旧面板时发现这里漏了调用 —— 新面板用了 className 'cog-ui' / 'cog-row'，
  // 但样式注入函数只被旧面板调用，删掉旧面板后焦点环就没了。补回来。
  ensurePluginStyles();
  // ---- 设计 token（只用主题语义别名）----
  const C = {
    label: 'var(--dsw-alias-label-primary)',
    label2: 'var(--dsw-alias-label-secondary)',
    bg: 'var(--dsw-alias-bg-base)',
    layer2: 'var(--dsw-alias-bg-layer-2)',
    overlay: 'var(--dsw-alias-bg-overlay)',
    border1: 'var(--dsw-alias-border-l1)',
    border2: 'var(--dsw-alias-border-l2)',
    brand: 'var(--dsw-alias-brand-primary)',
    onBrand: 'var(--dsw-alias-bg-base)', // §13：on-brand 用 bg-base（brand 近黑/近白）
    err: 'var(--dsw-alias-state-error-primary)',
    ok: 'var(--dsw-alias-state-success-primary)',
    warn: 'var(--dsw-alias-state-warn-primary)',
  };
  const TY = { xs: 11, sm: 12, md: 13, lg: 15, xl: 20 };
  const SP = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24 };
  const RD = { control: 6, card: 10, pill: 999 };
  // 口令头：上锁后所有请求都要带；口令存本机 localStorage（与旧版一致）
  const cogToken = () => { try { return localStorage.getItem('cognition-token') || ''; } catch (err) { return ''; } };
  // POST 参数协议：服务端要求参数走 JSON 对象请求体，不认 query string。
  // 面板里大量调用是 `postAction('/x?a=1&b=2')` 这种历史写法——这里统一转换：
  // 有 query、没有 body 的 POST → 查询串变 JSON body，URL 抹掉查询串。
  const normalizePost = (p, init) => {
    const method = String((init && init.method) || 'GET').toUpperCase();
    const q = typeof p === 'string' ? p.indexOf('?') : -1;
    if (method !== 'POST' || q < 0 || (init && init.body !== undefined)) return [p, init];
    const obj = {};
    new URLSearchParams(p.slice(q + 1)).forEach((v, k) => { obj[k] = v; });
    const next = Object.assign({}, init, {
      headers: Object.assign({ 'content-type': 'application/json' }, (init && init.headers) || {}),
      body: JSON.stringify(obj),
    });
    return [p.slice(0, q), next];
  };
  const fetchT = (p, init) => {
    const tk = cogToken();
    const hd = Object.assign({}, (init && init.headers) || {});
    if (tk) hd['x-cognition-token'] = tk;
    const [url, nextInit] = normalizePost(p, Object.assign({}, init || {}, { headers: hd }));
    return fetch(url, Object.assign({}, nextInit || {}, { headers: Object.assign({}, hd, (nextInit && nextInit.headers) || {}) }));
  };
  // S15：新接口一律 POST + JSON 请求体（禁止把参数拼到 URL query；routes.ts 会 400 QUERY_NOT_ALLOWED）。
  // 返回 Response；调用方用 readJsonResponse 统一处理 401/400/500 与错误文案。
  const postJson = (path, body) => fetchT(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body === undefined ? {} : body),
  });
  // 统一解析响应：非 2xx 或 {ok:false} 抛出带 error 文案的 Error；不把异常当成功/空。
  const readJsonResponse = (r) => r.text().then((txtRaw) => {
    let data = {};
    try { data = txtRaw ? JSON.parse(txtRaw) : {}; } catch (e) { data = {}; }
    if (!r.ok) {
      const base = (data && (data.error || data.code)) || ('HTTP ' + r.status);
      const msg = r.status === 401 ? ('未授权（口令无效或未设置）：' + base) : String(base);
      const err = new Error(msg);
      err.status = r.status;
      err.code = data && data.code;
      throw err;
    }
    if (data && data.ok === false) {
      const err = new Error(String(data.error || '未知原因'));
      err.status = r.status;
      throw err;
    }
    return data;
  });

  // ---- primitives ----
  // Badge：§13 —— success/warn 对比不足，只做「填充底 + label 文字」，绝不当文字色
  const Badge = (text, tone) =>
    h('span', {
      style: {
        display: 'inline-block', padding: '0 8px', borderRadius: RD.pill,
        fontSize: TY.xs, lineHeight: '18px', color: C.label,
        border: '1px solid ' + (tone || C.border2),
        background: 'color-mix(in srgb, ' + (tone || C.border2) + ' 14%, transparent)',
      },
    }, text);
  const Card = (children, style) =>
    h('div', {
      style: {
        border: '1px solid ' + C.border1, borderRadius: RD.card,
        padding: SP.md + 'px ' + SP.lg + 'px', boxSizing: 'border-box', ...(style || {}),
      },
    }, children);
  const SectionTitle = (text, meta) =>
    h('div', { style: { display: 'flex', alignItems: 'baseline', gap: SP.sm, margin: '2px 0 ' + SP.sm + 'px' } },
      h('div', { style: { fontSize: TY.lg, fontWeight: 600, color: C.label } }, text),
      meta ? h('div', { style: { fontSize: TY.xs, color: C.label2 } }, meta) : null);
  const Empty = (text) =>
    h('div', { style: { padding: '28px 12px', textAlign: 'center', color: C.label2, fontSize: TY.sm, lineHeight: '20px' } }, text);
  const Btn = (label, onClick, opts) =>
    h('button', {
      type: 'button', onClick,
      'aria-label': (opts && opts.aria) || label,
      style: {
        font: 'inherit', fontSize: TY.sm, padding: '5px 12px', borderRadius: RD.control, cursor: 'pointer',
        border: '1px solid ' + ((opts && opts.primary) ? C.brand : C.border2),
        color: (opts && opts.primary) ? C.onBrand : C.label,
        background: (opts && opts.primary) ? C.brand : 'transparent',
      },
    }, label);

  // ---- shell：导航 ----
  const GROUPS = [
    ['注入', [['injection', '注入']]],
    ['漫游', [['roam', '漫游']]],
    ['记忆', [['memories', '记忆']]],
    ['规则', [['playbook', '规则']]],
    ['经验', [['episodes', '经验']]],
    ['收件', [['inbox', '资料库'], ['learning', '学习候选']]],
    ['观察', [['sediment', '沉淀'], ['persona', '人格'], ['observe', '超级代理'], ['upgrade', '升级']]],
    ['技能', [['skills', '技能']]],
    ['高级', [['advanced', '诊断']]],
    ['设置', [['settings', '设置']]],
  ];

  function Panel() {
    const [tab, setTab] = React.useState('injection');
    const [inj, setInj] = React.useState(null);
    const [mem, setMem] = React.useState(null);
    const [eps, setEps] = React.useState(null);
    const [err, setErr] = React.useState(null);
    const [showDetail, setShowDetail] = React.useState(false);
    const [detail, setDetail] = React.useState(null);
    const [pb, setPb] = React.useState(null);
    const [pageErr, setPageErr] = React.useState(null);
    const [pageLoading, setPageLoading] = React.useState(false);
    const [lib, setLib] = React.useState(null);
    const [libErr, setLibErr] = React.useState(null);
    const [notice, setNotice] = React.useState('');
    const [snaps, setSnaps] = React.useState(null);
    const [learn, setLearn] = React.useState(null);
    const [learnErr, setLearnErr] = React.useState(null);
    const [learnFilter, setLearnFilter] = React.useState('auto');
    const [upg, setUpg] = React.useState(null);
    const [upgErr, setUpgErr] = React.useState(null);
    const [upgLoading, setUpgLoading] = React.useState(false);
    const [upgTick, setUpgTick] = React.useState(0);
    const [upgPending, setUpgPending] = React.useState(false);
    const [sed, setSed] = React.useState(null);
    const [sedErr, setSedErr] = React.useState(null);
    const [perData, setPerData] = React.useState(null);
    const [perErr, setPerErr] = React.useState(null);
    const [advSel, setAdvSel] = React.useState('/budget');
    const [advData, setAdvData] = React.useState(null);
    const [advErr, setAdvErr] = React.useState(null);
    const [advTick, setAdvTick] = React.useState(0);
    const [sk, setSk] = React.useState(null);
    const [skillErr, setSkillErr] = React.useState(null);
    const [skillHits, setSkillHits] = React.useState(null);
    const [skillQ, setSkillQ] = React.useState('');
    const [skillErr2, setSkillErr2] = React.useState(null);
    const [roamData, setRoamData] = React.useState(null);
    const [roamErr, setRoamErr] = React.useState('');
    const [sa, setSa] = React.useState(null);
    const [saErr, setSaErr] = React.useState(null);
    const [deskCfg, setDeskCfg] = React.useState(null);

    React.useEffect(() => {
      let alive = true;
      const load = async () => {
        try {
          const r = await Promise.all([
            fetchT('/cognition-engine/injected', { cache: 'no-store' }).then((x) => (x.ok ? x.json() : null)).catch(() => null),
            fetchT('/cognition-engine/state', { cache: 'no-store' }).then((x) => (x.ok ? x.json() : null)).catch(() => null),
            fetchT('/cognition-engine/episode/state', { cache: 'no-store' }).then((x) => (x.ok ? x.json() : null)).catch(() => null),
          ]);
          if (!alive) return;
          setInj(r[0]); setMem(r[1]); setEps(r[2]); setErr(null);
        } catch (e) { if (alive) setErr(String((e && e.message) || e)); }
      };
      load();
      const t = setInterval(load, 3000);
      return () => { alive = false; clearInterval(t); };
    }, []);

    React.useEffect(() => {
      let alive = true;
      setPageErr(null); setPageLoading(false);
      const path = tab === 'memories' ? '/cognition-engine/detail' : tab === 'playbook' ? '/cognition-engine/playbook' : null;
      if (path === null) return () => { alive = false; };
      setPageLoading(true);
      fetch(path, { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : Promise.reject('HTTP ' + r.status)))
        .then((d) => { if (!alive) return; if (tab === 'memories') setDetail(d); else setPb(d); })
        .catch((ev) => { if (alive) setPageErr(String((ev && ev.message) || ev)); })
        .finally(() => { if (alive) setPageLoading(false); });
      return () => { alive = false; };
    }, [tab]);

    React.useEffect(() => {
      if (tab !== 'inbox') return () => {};
      let alive = true; setLibErr(null);
      fetchT('/cognition-engine/sources/list', { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : Promise.reject('HTTP ' + r.status)))
        .then((d) => { if (alive) setLib(d); })
        .catch((e) => { if (alive) { setLib(null); setLibErr(String((e && e.message) || e)); } });
      return () => { alive = false; };
    }, [tab]);

    React.useEffect(() => {
      if (tab !== 'roam') return () => {};
      let alive = true;
      const getRoam = (path) => fetchT(path, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      Promise.all([
        getRoam('/cognition-engine/correction/list?limit=200'),
        getRoam('/cognition-engine/learn/list'),
        getRoam('/cognition-engine/success-traces?limit=50'),
        getRoam('/cognition-engine/dreaming'),
        getRoam('/cognition-engine/gaps'),
        getRoam('/cognition-engine/proactive'),
        getRoam('/cognition-engine/events?omitUsage=true&limit=5000'),
        getRoam('/cognition-engine/retrieval/log?limit=30'),
      ]).then((arr) => {
        if (!alive) return;
        setRoamData({ corr: arr[0], learn: arr[1], traces: arr[2], dream: arr[3], gaps: arr[4], proactive: arr[5], events: arr[6], recall: arr[7] });
        setRoamErr('');
      }).catch((e) => { if (alive) setRoamErr(String((e && e.message) || e)); });
      fetchT('/cognition-engine/pet-window/config/read', { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => { if (alive && d) setDeskCfg((d && d.config) || {}); })
        .catch(() => {});
      return () => { alive = false; };
    }, [tab]);
    React.useEffect(() => {
      if (tab !== 'observe') return () => {};
      let alive = true; setSaErr(null);
      fetchT('/cognition-engine/superagent/overview', { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : Promise.reject('HTTP ' + r.status)))
        .then((d) => { if (alive) setSa(d); })
        .catch((e) => { if (alive) { setSa(null); setSaErr(String((e && e.message) || e)); } });
      return () => { alive = false; };
    }, [tab]);

    React.useEffect(() => {
      if (tab !== 'settings') return () => {};
      let alive = true;
      fetchT('/cognition-engine/snapshots', { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => { if (alive && d) setSnaps(Array.isArray(d.items) ? d.items : []); })
        .catch(() => {});
      return () => { alive = false; };
    }, [tab]);

    React.useEffect(() => {
      if (tab !== 'learning') return () => {};
      let alive = true; setLearnErr(null);
      fetchT('/cognition-engine/learn/list', { cache: 'no-store' })
        .then((x) => (x.ok ? x.json() : Promise.reject('HTTP ' + x.status)))
        .then((d) => { if (alive) setLearn(d); })
        .catch((ev) => { if (alive) { setLearn(null); setLearnErr(String((ev && ev.message) || ev)); } });
      return () => { alive = false; };
    }, [tab]);
    React.useEffect(() => {
      if (tab !== 'upgrade') return () => {};
      let alive = true; setUpgLoading(true); setUpgErr(null);
      postJson('/cognition-engine/upgrade/overview', {})
        .then((r) => readJsonResponse(r))
        .then((d) => { if (alive) setUpg(d); })
        .catch((ev) => { if (alive) { setUpg(null); setUpgErr(String((ev && ev.message) || ev)); } })
        .finally(() => { if (alive) setUpgLoading(false); });
      return () => { alive = false; };
    }, [tab, upgTick]);
    React.useEffect(() => {
      if (tab !== 'sediment') return () => {};
      let alive = true; setSedErr(null);
      Promise.all([
        fetchT('/cognition-engine/sediment/log?limit=50', { cache: 'no-store' }).then((x) => (x.ok ? x.json() : null)).catch(() => null),
        fetchT('/cognition-engine/sediment/verify', { cache: 'no-store' }).then((x) => (x.ok ? x.json() : null)).catch(() => null),
      ]).then(([lg, vf]) => { if (alive) setSed({ events: (lg && lg.events) || [], verify: vf }); })
        .catch((ev) => { if (alive) { setSed(null); setSedErr(String((ev && ev.message) || ev)); } });
      return () => { alive = false; };
    }, [tab]);
    React.useEffect(() => {
      if (tab !== 'persona') return () => {};
      let alive = true; setPerErr(null);
      fetchT('/cognition-engine/persona', { cache: 'no-store' })
        .then((x) => (x.ok ? x.json() : Promise.reject('HTTP ' + x.status)))
        .then((d) => { if (alive) setPerData(d); })
        .catch((ev) => { if (alive) { setPerData(null); setPerErr(String((ev && ev.message) || ev)); } });
      return () => { alive = false; };
    }, [tab]);

    React.useEffect(() => {
      if (tab !== 'advanced') return () => {};
      let alive = true; setAdvErr(null);
      fetchT('/cognition-engine' + advSel, { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : Promise.reject('HTTP ' + r.status)))
        .then((d) => { if (alive) setAdvData(d); })
        .catch((ev) => { if (alive) { setAdvData(null); setAdvErr(String((ev && ev.message) || ev)); } });
      return () => { alive = false; };
    }, [tab, advSel, advTick]);

    React.useEffect(() => {
      if (tab !== 'skills') return () => {};
      let alive = true; setSkillErr(null);
      fetchT('/cognition-engine/skill-index', { cache: 'no-store' })
        .then((x) => (x.ok ? x.json() : Promise.reject('HTTP ' + x.status)))
        .then((d) => { if (alive) setSk(d); })
        .catch((ev) => { if (alive) { setSk(null); setSkillErr(String((ev && ev.message) || ev)); } });
      return () => { alive = false; };
    }, [tab]);

    // 计数（拿不到就显示 —，不编）。本轮注入只认「已提交快照」：
    // 服务端 /injected 不再现渲染，未提交时 committed=false（面板显示「未提交」）。
    const committed = !!(inj && inj.committed === true);
    const ruleCount = committed && inj.ruleCount != null ? inj.ruleCount : '—';
    const chars = committed && inj.chars != null ? inj.chars : '—';
    const memCount = mem ? (mem.memory && mem.memory.total != null ? mem.memory.total : (mem.total != null ? mem.total : (Array.isArray(mem.facts) ? mem.facts.length : '—'))) : '—';
    const epCount = eps && eps.stats && eps.stats.total != null ? eps.stats.total : '—';
    const noteLen = committed && typeof inj.noteText === 'string' ? inj.noteText.length : 0;
    const sysLen = committed && typeof inj.systemText === 'string' ? inj.systemText.length : 0;
    const committedAt = committed && typeof inj.at === 'number' ? new Date(inj.at) : null;
    const committedAtText = committedAt ? (committedAt.toTimeString().slice(0, 8)) : '';
    const committedText = committed ? ((inj && inj.restored ? '上次已提交快照（重启前）' : '已提交快照') + ' · 第 ' + String(inj.turn) + ' 轮' + (committedAtText ? ' · ' + committedAtText : '')) : '尚未提交';

    // ---- 招牌：注入带（Overview）—— 只放「本轮真的注入了什么」；库存单列，别混 ----
    const stat = (name, n) => h('div', { style: { display: 'flex', flexDirection: 'column', gap: 2 } },
      h('div', { style: { fontSize: TY.xl, fontWeight: 700, color: C.label, fontVariantNumeric: 'tabular-nums', lineHeight: '24px' } }, String(n)),
      h('div', { style: { fontSize: TY.xs, color: C.label2 } }, name));
    const vsep = h('div', { style: { width: 1, alignSelf: 'stretch', background: C.border1 } });
    const totalLen = Math.max(1, sysLen + noteLen);
    const pctSys = Math.round((sysLen / totalLen) * 100);
    const bar = h('div', { style: { display: 'flex', height: 6, borderRadius: 3, overflow: 'hidden', border: '1px solid ' + C.border1 } },
      h('div', { style: { width: pctSys + '%', background: 'color-mix(in srgb, ' + C.brand + ' 55%, transparent)' } }),
      h('div', { style: { flex: '1 1 auto', background: 'color-mix(in srgb, ' + C.brand + ' 22%, transparent)' } }));
    const ribbon = h('div', { style: { display: 'flex', flexDirection: 'column', gap: SP.sm } },
      h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: SP.sm } },
        h('div', { style: { fontSize: TY.md, fontWeight: 600, color: C.label } }, committed && inj && inj.restored ? '最近一次注入（重启前）' : '本轮注入'),
        h('div', { style: { fontSize: TY.xs, color: C.label2 } }, err ? ('读取失败：' + String(err).slice(0, 36)) : committedText)),
      h('div', { style: { display: 'flex', alignItems: 'stretch', gap: SP.lg } },
        stat('合计字数', chars), vsep,
        stat('准则条数', ruleCount), vsep,
        stat('稳定段字数', sysLen), vsep,
        stat('动态段字数', noteLen)),
      h('div', null,
        bar,
        h('div', { style: { display: 'flex', justifyContent: 'space-between', fontSize: TY.xs, color: C.label2, marginTop: 4 } },
          h('span', null, '稳定段 ' + pctSys + '%（system prompt，保 cache）'),
          h('span', null, '动态段 ' + (100 - pctSys) + '%（hidden note，每轮可变）'))),
      h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: SP.sm } },
        h('div', { style: { fontSize: TY.xs, color: C.label2 } }, '全库库存（非本轮注入）：记忆 ' + String(memCount) + ' 条 · 经验 ' + String(epCount) + ' 条'),
        Btn(showDetail ? '收起细节' : '看全部', () => setShowDetail(!showDetail))));

    // ---- 注入页：Ribbon + details-on-demand ----
    const detailBlocks = showDetail && !committed ? [
      h('div', { key: 'none', style: { fontSize: TY.xs, color: C.label2, lineHeight: '18px' } },
        '尚未提交：宿主接受本轮进入模型（enter）后，这里才会出现实际注入的稳定段/动态段原文。轮询不会改动状态。'),
    ] : showDetail ? [
      h('div', { key: 'h', style: { fontSize: TY.xs, color: C.label2, margin: SP.sm + 'px 0 4px' } },
        '稳定段（进 system prompt，低频变、保 cache）：'),
      h('pre', { key: 's', style: { margin: 0, padding: SP.sm, borderRadius: RD.control, border: '1px solid ' + C.border1,
        background: C.layer2, color: C.label, fontSize: TY.xs, lineHeight: '16px', whiteSpace: 'pre-wrap', wordBreak: 'break-word', maxHeight: 160, overflow: 'auto' } },
        (inj && inj.systemText) || '（空）'),
      h('div', { key: 'h2', style: { fontSize: TY.xs, color: C.label2, margin: SP.sm + 'px 0 4px' } },
        '动态段（走 hidden note，每轮可变、不毁 cache）：'),
      h('pre', { key: 'n', style: { margin: 0, padding: SP.sm, borderRadius: RD.control, border: '1px solid ' + C.border1,
        background: C.layer2, color: C.label, fontSize: TY.xs, lineHeight: '16px', whiteSpace: 'pre-wrap', wordBreak: 'break-word', maxHeight: 200, overflow: 'auto' } },
        (inj && inj.noteText) || '（空）'),
    ] : null;

    const injectionPage = h('div', { style: { display: 'flex', flexDirection: 'column', gap: SP.md } },
      Card(ribbon),
      detailBlocks ? Card(h('div', null, detailBlocks)) : null,
      h('div', { style: { fontSize: TY.xs, color: C.label2, lineHeight: '18px' } },
        '一眼看到这一轮往上下文塞了多少、稳定段/动态段各占多少；库存单独列、不冒充注入。数字来自最近一次「已提交」的注入快照（不是现渲染），尚未提交时显示 —。重启后先显示上次已提交快照（会标明「重启前」），新轮次提交后自动更新。点「看全部」才展开稳定段/动态段。'));


    const curGroup = GROUPS.find((gg) => gg[1].some((mm) => mm[0] === tab)) || GROUPS[0];
    const label = (curGroup[1].find((mm) => mm[0] === tab) || curGroup[1][0])[1];
    const placeholder = h('div', { style: { display: 'flex', flexDirection: 'column', gap: SP.sm } },
      SectionTitle(label),
      Empty('「' + label + '」页在后续接入（数据接口未变，重建中）。'));

    // 枚举 → 中文（§ 文案一致性：禁止界面里蹦英文枚举）
    const L = {
      status: (s) => ({ active: '生效', retired: '已停用', pending: '待审', rejected: '已拒', expired: '过期' }[s] || s || '?'),
      cred: (s) => ({ verified: '已验证', reported: '仅参考', inferred: '推断' }[s] || s || '?'),
      out: (s) => ({ success: '成功', fail: '失败', partial: '部分', blocked: '受阻', open: '进行中' }[s] || s || '?'),
      life: (s) => ({ active: '生效', candidate: '候选', stale: '过期', pruned: '已剪' }[s] || s || '?'),
    };
    // 展示层清洗：剥掉记忆原文里的 markdown 噪声（不改数据）
    const cleanText = (s) => String(s == null ? '' : s)
      .replace(/^\s*场景：\s*/, '')
      .replace(/⏵\s*/g, '')
      .replace(/`+/g, '')
      .replace(/\*\*/g, '')
      .replace(/(^|\s)#{1,6}\s+/g, '$1')
      .replace(/[|｜]/g, ' ')
      .replace(/-{2,}/g, ' ')
      .replace(/\s*\n\s*/g, ' ')
      .replace(/\s{2,}/g, ' ')
      .trim();

    // 长文展开状态（按 id）
    const [openMem, setOpenMem] = React.useState({});
    const [showRetired, setShowRetired] = React.useState(false);
    const toggleMem = (id) => setOpenMem((prev) => { const n = { ...prev }; n[id] = !n[id]; return n; });
    const [pendingDel, setPendingDel] = React.useState(null);
    const [toast, setToast] = React.useState({ text: '', bad: false });
    const showToast = (text, bad) => { setToast({ text: String(text || ''), bad: bad === true }); setTimeout(() => setToast({ text: '', bad: false }), 4200); };
    const [envFor, setEnvFor] = React.useState(null);
    const [editId, setEditId] = React.useState(null);
    const [sel, setSel] = React.useState({});
    // S15：postAction 显式改为 POST + JSON 请求体：历史调用方仍把参数拼在 path 的 query 上，
    // 这里把 query 解析成 JSON 对象，URL 抹掉查询串（与 routes.ts 的 POST 协议一致）。
    const postAction = (path, label, bodyObj) => {
      try {
        let url = String(path || '');
        const payload = Object.assign({}, bodyObj || {});
        const q = url.indexOf('?');
        if (q >= 0) {
          new URLSearchParams(url.slice(q + 1)).forEach((v, k) => {
            if (!Object.prototype.hasOwnProperty.call(payload, k)) payload[k] = v;
          });
          url = url.slice(0, q);
        }
        return postJson(url, payload)
          .then((r) => readJsonResponse(r))
          .then((d) => {
            if (label) showToast(label + ' 已生效');
            return d;
          })
          .catch((ev) => { showToast('未生效：' + String((ev && ev.message) || '请求失败'), true); return null; });
      } catch (err) { showToast('请求失败', true); return Promise.resolve(null); }
    };
    const reloadLib = () => { fetchT('/cognition-engine/sources/list', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((d) => { if (d) setLib(d); }).catch(() => {}); };
    const reloadDetail = () => { fetchT('/cognition-engine/detail', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((d) => { if (d) setDetail(d); }).catch(() => {}); };
    const reloadPb = () => { fetchT('/cognition-engine/playbook', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((d) => { if (d) setPb(d); }).catch(() => {}); };
    const PBACT = { helpful: '标助益', harmful: '标有害', retire: '停用', revive: '恢复', promote: '晋升', accept: '升正' };
    const pbAct = (id, action, extra) => postAction('/cognition-engine/playbook/act?id=' + encodeURIComponent(id) + '&action=' + action + (extra || ''), PBACT[action] || action).then(() => setTimeout(reloadPb, 300));
    const refreshState = () => { fetchT('/cognition-engine/state', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((d) => { if (d) setMem(d); }).catch(() => {}); };
    const reloadLearn = () => { fetchT('/cognition-engine/learn/list', { cache: 'no-store' }).then((x) => (x.ok ? x.json() : null)).then((d) => { if (d) setLearn(d); }).catch(() => {}); };
    const reloadSkills = () => { fetchT('/cognition-engine/skill-index', { cache: 'no-store' }).then((x) => (x.ok ? x.json() : null)).then((d) => { if (d) setSk(d); }).catch(() => {}); };
    const miniBtn = (text, fn, color) => h('button', { type: 'button', onClick: fn, style: { font: 'inherit', fontSize: TY.xs, padding: '2px 9px', borderRadius: RD.control, cursor: 'pointer', border: '1px solid ' + C.border2, background: 'transparent', color: color || C.label2 } }, text);
    // 带语义色的按钮：色边框 + 浅色填充 + label 深字（§13：绿/黄作文字色对比不足，故不直接用彩字）
    const toneBtn = (text, fn, tone) => h('button', { type: 'button', onClick: fn, style: {
      font: 'inherit', fontSize: TY.xs, padding: '2px 9px', borderRadius: RD.control, cursor: 'pointer', fontWeight: 500,
      border: '1px solid color-mix(in srgb, ' + tone + ' 60%, transparent)',
      background: 'color-mix(in srgb, ' + tone + ' 14%, transparent)',
      color: C.label } }, text);
    const execDel = (path, reload) => { setPendingDel(null); postAction(path); setTimeout(reload, 250); };
    const danger = (label, key, run) => pendingDel === key
      ? h('span', { style: { display: 'inline-flex', gap: 6, alignItems: 'center' } }, h('span', { style: { fontSize: TY.xs, color: C.err } }, '确认？'), miniBtn('确认', run, C.err), miniBtn('取消', () => setPendingDel(null)))
      : miniBtn(label, () => setPendingDel(key), C.err);
    const linkBtn = (text, fn) => h('button', { type: 'button', onClick: fn,
      style: { alignSelf: 'flex-start', font: 'inherit', fontSize: TY.xs, padding: '2px 9px', borderRadius: RD.control,
        cursor: 'pointer', border: '1px solid ' + C.border2, background: 'transparent', color: C.label2 } }, text);

    // ── 记忆页（只读；读 /detail.memories）──
    const memList = detail && Array.isArray(detail.memories) ? detail.memories : [];
    const memItem = (m) => {
      if (editId === m.id) {
        return Card(h('div', { style: { display: 'flex', flexDirection: 'column', gap: 6 } },
          h('div', { style: { fontSize: TY.xs, color: C.label2 } }, '编辑记忆'),
          h('textarea', { id: 'em-c-' + m.id, defaultValue: m.content, rows: 4, style: { width: '100%', boxSizing: 'border-box', font: 'inherit', fontSize: TY.sm, padding: 8, borderRadius: RD.control, border: '1px solid ' + C.border2, background: 'transparent', color: C.label, resize: 'vertical' } }),
          h('input', { id: 'em-s-' + m.id, defaultValue: m.subject || '', placeholder: '主题', style: { width: '100%', boxSizing: 'border-box', font: 'inherit', fontSize: TY.sm, padding: '6px 8px', borderRadius: RD.control, border: '1px solid ' + C.border2, background: 'transparent', color: C.label } }),
          h('div', { style: { display: 'flex', gap: 6, marginTop: 2 } },
            miniBtn('保存', () => { const cEl = document.getElementById('em-c-' + m.id); const sEl = document.getElementById('em-s-' + m.id); postAction('/cognition-engine/memory/update?id=' + encodeURIComponent(m.id) + '&content=' + encodeURIComponent(cEl ? cEl.value : '') + '&subject=' + encodeURIComponent(sEl ? sEl.value : '')); setEditId(null); setTimeout(reloadDetail, 250); }),
            miniBtn('取消', () => setEditId(null)))), { marginBottom: SP.sm });
      }
      const full = cleanText(m.content);
      const long = full.length > 120;
      const shown = (!openMem[m.id] && long) ? (full.slice(0, 120) + '…') : full;
      return Card(h('div', { style: { display: 'flex', flexDirection: 'column', gap: 6 } },
        h('div', { style: { fontSize: TY.md, color: C.label, lineHeight: '20px', wordBreak: 'break-word', whiteSpace: 'pre-wrap' } }, shown),
        long ? linkBtn(openMem[m.id] ? '收起' : '展开全文', () => toggleMem(m.id)) : null,
        h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center', fontSize: TY.xs, color: C.label2 } },
          m.current ? Badge('现行', C.ok) : Badge('已失效', C.border2),
          m.revisedAt ? Badge('已修正', C.warn) : null,
          m.mergedInto ? Badge('已并入', C.border2) : null,
          h('span', null, '主题 ' + String(m.subject || '—')),
          h('span', null, new Date(m.recordedAt).toLocaleString()),
          h('span', { style: { fontVariantNumeric: 'tabular-nums', opacity: 0.55 } }, m.id)),
        h('div', { style: { display: 'flex', gap: 6, marginTop: 2 } }, miniBtn('编辑', () => setEditId(m.id)), danger('删除', 'mem:' + m.id, () => { postAction('/cognition-engine/memory/delete?id=' + encodeURIComponent(m.id), '删除记忆'); setTimeout(reloadDetail, 300); }))), { marginBottom: SP.sm });
    };
    const pick = (k, id) => setSel((prev) => { const nx = { ...prev }; nx[k] = id; return nx; });
    const mdPage = (key, title, meta, items, idOf, rowMain, rowMeta, detailFn, emptyText, rowTone) => {
      const rawSel = sel[key];
      const selId = rawSel != null ? rawSel : (items[0] ? idOf(items[0]) : null);
      const selected = items.find((it) => idOf(it) === selId) || null;
      return h('div', { style: { display: 'flex', flexDirection: 'column', gap: SP.sm } },
        SectionTitle(title, meta),
        items.length === 0 ? Empty(emptyText) :
        h('div', { style: { display: 'flex', gap: SP.md, alignItems: 'flex-start', minHeight: 0 } },
          h('div', { style: { width: '38%', minWidth: 150, maxHeight: '66vh', overflowY: 'auto', border: '1px solid ' + C.border1, borderRadius: RD.card, padding: SP.xs, display: 'flex', flexDirection: 'column', gap: 1 } },
            items.map((it) => { const id = idOf(it); const active = id === selId;
              return h('button', { key: id, type: 'button', className: 'cog-row', onClick: () => pick(key, id), 'aria-label': String(rowMain(it)), title: String(rowMain(it)),
                style: { textAlign: 'left', font: 'inherit', cursor: 'pointer', padding: '7px 9px', borderRadius: RD.control,
                  border: 'none', borderLeft: '3px solid ' + (active ? C.brand : 'transparent'),
                  background: active ? 'color-mix(in srgb, ' + C.brand + ' 12%, transparent)' : 'transparent',
                  color: active ? C.label : C.label2, fontSize: TY.sm, lineHeight: '18px' } },
                h('div', { style: { display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 } },
                  rowTone ? h('span', { style: { width: 6, height: 6, borderRadius: 3, flexShrink: 0, background: rowTone(it) || 'transparent' } }) : null,
                  h('span', { style: { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0 } }, String(rowMain(it)))),
                rowMeta ? h('div', { style: { fontSize: TY.xs, opacity: 0.72, marginTop: 2, display: 'flex', gap: 5, flexWrap: 'wrap', alignItems: 'baseline' } }, (() => { const arr = (rowMeta(it) || []).filter((x) => x != null && String(x) !== ''); return arr.map((x, i) => h('span', { key: 'm' + i, style: i === 0 ? { color: C.label2, opacity: 0.9 } : { color: C.label2, opacity: 0.58 } }, String(x))); })()) : null);
            })),
          h('div', { style: { flex: '1 1 auto', minWidth: 0, maxHeight: '66vh', overflowY: 'auto' } },
            selected ? detailFn(selected) : Empty('← 选左边一条看详情'))));
    };
    const memoriesPage = pageErr ? h('div', { style: { display: 'flex', flexDirection: 'column' } }, SectionTitle('记忆'), Empty('读取 /detail 失败：' + pageErr)) :
      (pageLoading && memList.length === 0) ? h('div', { style: { display: 'flex', flexDirection: 'column' } }, SectionTitle('记忆'), Empty('载入中…')) :
      mdPage('memories', '记忆', memList.length + ' 条', memList, (m) => m.id, (m) => cleanText(m.content), (m) => [m.current ? '现行' : '已失效', String(m.subject || '')], (m) => memItem(m), '还没有记忆。', (m) => m.current ? C.ok : C.border2);

    // ── 规则页（只读；读 /playbook.entries）──
    const pbList = pb && Array.isArray(pb.entries) ? pb.entries : [];
    const pbItem = (e) => Card(h('div', { style: { display: 'flex', flexDirection: 'column', gap: 6 } },
      h('div', { style: { fontSize: TY.md, color: C.label, lineHeight: '20px', wordBreak: 'break-word' } }, e.content),
      h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center', fontSize: TY.xs, color: C.label2 } },
        Badge(L.status(e.status), e.status === 'active' ? C.ok : e.status === 'pending' ? C.warn : e.status === 'rejected' ? C.err : C.border2),
        h('span', null, String(e.section || '未分类')),
        h('span', { style: { fontVariantNumeric: 'tabular-nums' } }, '助益 ' + String(e.helpful || 0) + ' · 有害 ' + String(e.harmful || 0)),
        h('span', { style: { fontVariantNumeric: 'tabular-nums', opacity: 0.55 } }, e.id)),
        h('div', { style: { display: 'flex', gap: 6, marginTop: 2, flexWrap: 'wrap', alignItems: 'center' } },
          toneBtn('助益', () => pbAct(e.id, 'helpful'), C.ok),
          toneBtn('有害', () => pbAct(e.id, 'harmful'), C.err),
          e.status === 'retired' ? toneBtn('恢复', () => pbAct(e.id, 'revive'), C.ok) : toneBtn('停用', () => pbAct(e.id, 'retire'), C.warn),
          e.status === 'pending' ? toneBtn('升正', () => setEnvFor(envFor === e.id ? null : e.id), C.brand) : null,
          e.status === 'tentative' ? toneBtn('晋升', () => pbAct(e.id, 'promote'), C.brand) : null),
        envFor === e.id ? h('div', { style: { display: 'flex', gap: 6, marginTop: 4, flexWrap: 'wrap', alignItems: 'center' } },
          h('input', { id: 'env-' + e.id, placeholder: '适用边界，如：本插件|Windows（| 分隔）', style: { flex: 1, minWidth: 160, boxSizing: 'border-box', font: 'inherit', fontSize: TY.xs, padding: '5px 8px', borderRadius: RD.control, border: '1px solid ' + C.border2, background: 'transparent', color: C.label } }),
          miniBtn('确认升正', () => {
            const el = document.getElementById('env-' + e.id);
            const v = el ? el.value.trim() : '';
            if (v.length === 0) { showToast('先填适用边界：没有边界的准则会被到处套用', true); return; }
            pbAct(e.id, 'accept', '&envs=' + encodeURIComponent(v));
            setEnvFor(null);
          }),
          miniBtn('取消', () => setEnvFor(null))) : null), { marginBottom: SP.sm });
    const pbPrio = { active: 0, pending: 1 };
    const pbSorted = pbList.slice().sort((a, b) => ((pbPrio[a.status] != null ? pbPrio[a.status] : 2) - (pbPrio[b.status] != null ? pbPrio[b.status] : 2)));
    const pbPage = pageErr ? h('div', { style: { display: 'flex', flexDirection: 'column' } }, SectionTitle('规则'), Empty('读取 /playbook 失败：' + pageErr)) :
      (pageLoading && pbSorted.length === 0) ? h('div', { style: { display: 'flex', flexDirection: 'column' } }, SectionTitle('规则'), Empty('载入中…')) :
      mdPage('playbook', '规则', (pb && pb.stats) ? ('生效 ' + pb.stats.active + ' · 待审 ' + pb.stats.pending + ' · 共 ' + pbList.length) : (pbList.length + ' 条'), pbSorted, (e) => e.id, (e) => e.content, (e) => [L.status(e.status), String(e.section || '')], (e) => pbItem(e), '还没有准则。', (e) => e.status === 'active' ? C.ok : e.status === 'pending' ? C.warn : e.status === 'rejected' ? C.err : C.border2);

    // ── 经验页（读 /episode/state）──
    const epList = eps && Array.isArray(eps.active) ? eps.active : [];
    const epItem = (e) => Card(h('div', { style: { display: 'flex', flexDirection: 'column', gap: 6 } },
      h('div', { style: { fontSize: TY.md, color: C.label, lineHeight: '20px', wordBreak: 'break-word' } }, (e.outcome === 'fail' ? '别这样：' : '') + e.problem),
      h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center', fontSize: TY.xs, color: C.label2 } },
        Badge(L.out(e.outcome), e.outcome === 'success' ? C.ok : e.outcome === 'fail' ? C.err : C.border2),
        Badge(L.cred(e.credibility), e.credibility === 'verified' ? C.ok : C.border2),
        Badge(L.life(e.lifecycle), C.border2),
        e.mayAutoInject ? Badge('可自动注入', C.brand) : null,
        h('span', { style: { fontVariantNumeric: 'tabular-nums' } }, '权重 ' + String(e.weight)),
        h('span', { style: { fontVariantNumeric: 'tabular-nums', opacity: 0.55 } }, e.id))), { marginBottom: SP.sm });
    const episodesPage = err ? h('div', { style: { display: 'flex', flexDirection: 'column' } }, SectionTitle('经验'), Empty('读取 /episode/state 失败：' + err)) :
      mdPage('episodes', '经验', (eps && eps.stats) ? ('可用 ' + epList.length + ' · 总 ' + eps.stats.total) : (epList.length + ' 条'), epList, (e) => e.id, (e) => (e.outcome === 'fail' ? '别这样：' : '') + e.problem, (e) => [L.out(e.outcome), L.cred(e.credibility)], (e) => epItem(e), '还没有经验。多正常用，遇到明确的「对/不对」会自动记。', (e) => e.outcome === 'success' ? C.ok : e.outcome === 'fail' ? C.err : C.border2);

    // ── 收件页（资料库；读 /sources/list）──
    const libItems = lib && Array.isArray(lib.items) ? lib.items : [];
    const libStats = (lib && lib.stats) || {};
    const srcItem = (it) => {
      const note = it.note;
      const st = (!note) ? '未提炼'
        : note.status === 'ready' ? '已提炼'
          : note.status === 'pending' ? '提炼中'
            : note.status === 'skipped' ? '未提炼' : '失败';
      return Card(h('div', { style: { display: 'flex', flexDirection: 'column', gap: 6 } },
        h('div', { style: { fontSize: TY.md, color: C.label, wordBreak: 'break-word' } },
          String(it.title || '（未命名）') + (it.sourceId ? '（' + it.sourceId + '）' : '')),
        h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center', fontSize: TY.xs, color: C.label2 } },
          Badge(st, (note && note.status === 'ready') ? C.ok : (note && (note.status === 'failed' || note.status === 'suspicious')) ? C.err : C.border2),
          h('span', null, Math.round((it.chars || 0) / 1000) + 'k 字 · ' + String(it.blocks || 0) + ' 块'),
          note && note.topic ? h('span', null, '主题 ' + note.topic) : null),
        note && note.summary ? h('div', { style: { fontSize: TY.xs, color: C.label2, lineHeight: '18px' } }, note.summary) : null,
        it.url ? h('a', { href: String(it.url), target: '_blank', rel: 'noreferrer noopener', style: { fontSize: TY.xs, color: C.brand, wordBreak: 'break-all', textDecoration: 'underline', marginTop: 2 } }, String(it.url).replace(/^https?:\/\//, '').slice(0, 90)) : null,
        h('div', { style: { display: 'flex', gap: 6, marginTop: 2 } }, (!note || note.status === 'failed' || note.status === 'suspicious') ? miniBtn('提炼', () => { postAction('/cognition-engine/sources/redistill?sourceId=' + encodeURIComponent(it.sourceId)); setTimeout(reloadLib, 250); }) : null, danger('删除', 'src:' + it.sourceId, () => { postAction('/cognition-engine/sources/delete?sourceId=' + encodeURIComponent(it.sourceId), '删除资料'); setTimeout(reloadLib, 300); }))), { marginBottom: SP.sm });
    };
    const inboxPage = libErr ? h('div', { style: { display: 'flex', flexDirection: 'column' } }, SectionTitle('资料库'), Empty('读取 /sources/list 失败：' + libErr)) :
      lib === null ? h('div', { style: { display: 'flex', flexDirection: 'column' } }, SectionTitle('资料库'), Empty('载入中…')) :
      mdPage('inbox', '资料库', lib ? ('资料 ' + (libStats.sources || 0) + ' 篇 / ' + (libStats.blocks || 0) + ' 块') : (libItems.length + ' 条'), libItems, (it) => it.sourceId, (it) => String(it.title || '（未命名）'), (it) => { const nt = it.note; return [(!nt) ? '未提炼' : nt.status === 'ready' ? '已提炼' : (nt.status === 'failed' || nt.status === 'suspicious') ? '失败' : '提炼中']; }, (it) => srcItem(it), '资料库还是空的。', (it) => { const nt = it.note; return (!nt) ? C.border2 : nt.status === 'ready' ? C.ok : (nt.status === 'failed' || nt.status === 'suspicious') ? C.err : C.warn; });

    // ── 设置页（读 /state；分组双列；按服务端真实能力）──
    const st = mem || {};
    const mdl = st.model || {};
    const rls = st.rules || {};
    const modelMode = mdl.mode || '—';
    const efforts = Array.isArray(mdl.efforts) ? mdl.efforts : [];
    const snapList = Array.isArray(snaps) ? snaps : [];
    // 设置页用「分隔线 + 标题」分组，而不是 5 张一模一样的圆角卡
    // （frontend-design 原文把 "content chopped into identical rounded cards" 列为 AI tell）
    const setCard = (title, kids, dangerTone) => h('div', {
      style: { display: 'flex', flexDirection: 'column', gap: 8, paddingTop: SP.md + 'px', borderTop: '1px solid ' + C.border1 },
    },
      h('div', { style: { display: 'flex', alignItems: 'baseline', gap: 8 } },
        h('span', { style: { fontSize: TY.md, fontWeight: 600, color: dangerTone ? C.err : C.label } }, title)),
      ...kids);
    const rowF = (...kids) => h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' } }, ...kids);
    const hint = (t) => h('div', { style: { fontSize: TY.xs, color: C.label2, lineHeight: '18px' } }, t);
    const kvRow = (k, v) => h('div', { style: { display: 'flex', gap: SP.sm, fontSize: TY.xs, color: C.label2, alignItems: 'baseline' } },
      h('span', { style: { flexShrink: 0 } }, k), h('span', { style: { color: C.label, fontVariantNumeric: 'tabular-nums', wordBreak: 'break-all' } }, String(v)));
    const fileBtn = (label, accept, onPick) => h('label', { style: { font: 'inherit', fontSize: TY.xs, padding: '2px 9px', borderRadius: RD.control, cursor: 'pointer', border: '1px solid ' + C.border2, color: C.label2 } }, label,
      h('input', { type: 'file', accept, style: { display: 'none' }, onChange: async (ev) => { const f = ev.target.files && ev.target.files[0]; if (!f) return; const txt = await f.text(); onPick(txt); } }));

    const modelCard = setCard('真模型', [
      rowF(
        Btn('真模型', () => { postAction('/cognition-engine/model?mode=real'); setTimeout(refreshState, 300); }, { primary: modelMode === 'real' }),
        Btn('本地', () => { postAction('/cognition-engine/model?mode=local'); setTimeout(refreshState, 300); }, { primary: modelMode === 'local' }),
        Btn('关闭', () => { postAction('/cognition-engine/model?mode=off'); setTimeout(refreshState, 300); }, { primary: modelMode === 'off' })),
      kvRow('当前模式', modelMode),
      kvRow('模型', String(mdl.provider || '—') + ' / ' + String(mdl.model || '—')),
      rowF(Btn(mdl.autoReflect ? '自动反思：开' : '自动反思：关', () => { postAction('/cognition-engine/model?autoReflect=' + (mdl.autoReflect ? 'false' : 'true')); setTimeout(refreshState, 300); }, { primary: !!mdl.autoReflect })),
      hint('自动反思：每轮后自己复盘一次，会多花模型调用。'),
      rowF(h('span', { style: { fontSize: TY.xs, color: C.label2 } }, '思考强度'),
        Btn('自动', () => { postAction('/cognition-engine/model?effort='); setTimeout(refreshState, 300); }, { primary: (mdl.effort || '') === '' }),
        ...efforts.map((e) => Btn(String(e), () => { postAction('/cognition-engine/model?effort=' + encodeURIComponent(String(e))); setTimeout(refreshState, 300); }, { primary: mdl.effort === e }))),
    ]);

    // 记忆规则：服务端 GUARD-02 只放行 transient，其余三项受保护（如实显示，不放假开关）
    const ruleItem = (key, label, editable) => h('label', { key, style: { display: 'flex', gap: 6, alignItems: 'center', fontSize: TY.sm, color: editable ? C.label : C.label2, cursor: editable ? 'pointer' : 'default' } },
      h('input', { type: 'checkbox', checked: rls[key] !== false, disabled: !editable,
        onChange: (ev) => { postAction('/cognition-engine/rules/set?' + key + '=' + ev.target.checked); setTimeout(refreshState, 300); } }),
      h('span', null, label),
      editable ? null : Badge('受保护', C.border2));
    const ruleCard = setCard('记忆规则', [
      ruleItem('transient', '临时信息过滤', true),
      ruleItem('sensitive', '密钥/敏感信息拦截', false),
      ruleItem('injection', '注入攻击防护', false),
      ruleItem('authority', '权威伪造拦截', false),
      hint('只有「临时信息过滤」可在运行时改；其余三项由配置层固定（防止一次调用就把防护关掉）。'),
    ]);

    const dataCard = setCard('数据与快照', [
      rowF(
        miniBtn('合并记忆', () => { postAction('/cognition-engine/consolidate'); setTimeout(refreshState, 600); }),
        miniBtn('导出数据', () => { window.open('/cognition-engine/export', '_blank'); }),
        fileBtn('导入 JSON', 'application/json,.json', (txt) => { postAction('/cognition-engine/import?payload=' + encodeURIComponent(txt)); setTimeout(refreshState, 600); })),
      hint('快照：' + (snapList.length ? snapList.slice(0, 3).map((s) => (typeof s === 'string' ? s : (s.name || s.id || ''))).join('、') : '暂无')),
      rowF(...snapList.slice(0, 3).map((s) => { const nm = (typeof s === 'string') ? s : (s.name || s.id || ''); return miniBtn('恢复 ' + nm, () => { if (!nm) return; postAction('/cognition-engine/snapshot/restore?name=' + encodeURIComponent(nm)); setTimeout(refreshState, 800); }); })),
      rowF(miniBtn('看审计', async () => {
        try {
          const r = await fetchT('/cognition-engine/audit?limit=5', { cache: 'no-store' });
          const d = await r.json();
          const its = Array.isArray(d.items) ? d.items : [];
          setNotice(its.length ? its.map((e) => [e.op, e.subject || e.id || ''].filter(Boolean).join(' ')).join(' ｜ ') : '暂无审计记录');
        } catch (e) { setNotice('读取审计失败'); }
      })),
      notice ? hint('最近操作：' + notice) : null,
    ]);

    const lockCard = setCard('锁定与口令', [
      rowF(h('span', { style: { fontSize: TY.sm, fontWeight: 600, color: st.locked ? C.ok : C.label2 } }, st.locked ? '已锁定' : '未锁定'),
        miniBtn(st.locked ? '解锁' : '上锁', () => { postAction('/cognition-engine/lock?enabled=' + (st.locked ? 'false' : 'true')); setTimeout(refreshState, 400); })),
      rowF(h('input', { id: 'cog-token-in', type: 'password', defaultValue: cogToken(), placeholder: '访问口令（可留空）', autoComplete: 'off',
        style: { flex: 1, minWidth: 120, boxSizing: 'border-box', font: 'inherit', fontSize: TY.sm, padding: '5px 8px', borderRadius: RD.control, border: '1px solid ' + C.border2, background: 'transparent', color: C.label } }),
        miniBtn('显示', () => { const el = document.getElementById('cog-token-in'); if (el) el.type = el.type === 'password' ? 'text' : 'password'; }),
        miniBtn('保存口令', () => { const el = document.getElementById('cog-token-in'); try { localStorage.setItem('cognition-token', el ? el.value.trim() : ''); } catch (e) { /* ignore */ } setNotice('口令已存本机'); })),
      hint('上锁后所有接口都要口令；口令存在本机，随请求头发送。'),
    ]);

    const dangerCard = setCard('危险操作', [
      hint('清空不可撤销：记忆可重建，但当前内容会丢。'),
      rowF(
        danger('清空记忆', 'clear:memory', () => { postAction('/cognition-engine/clear?scope=memory'); setTimeout(refreshState, 600); }),
        danger('清空全部', 'clear:all', () => { postAction('/cognition-engine/clear?scope=all'); setTimeout(refreshState, 600); })),
    ], true);

    const settingsPage = h('div', { style: { display: 'flex', flexDirection: 'column', gap: SP.md } },
      SectionTitle('设置', '存储 ' + String(st.storageFile || '—')),
      h('div', { style: { display: 'flex', flexDirection: 'column', gap: 0, maxWidth: 860 } }, modelCard, ruleCard, dataCard, lockCard),
      dangerCard);

    /**
     * 桌面悬浮窗控制。
     *
     * 旧面板在「漫游」页就有这三样（显示/关闭、背景透明度、气泡透明度），
     * 新版重排时漏掉了 —— 用户 2026-12-06 指出后补回。
     * 写走 POST /pet-window/config，只提交变更的字段（服务端是浅合并）。
     */
    const patchDesk = (next) => {
      setDeskCfg((prev) => ({ ...(prev || {}), ...next }));
      try {
        fetchT('/cognition-engine/pet-window/config', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(next),
        }).catch(() => showToast('窗口设置没保存上', true));
      } catch (e) { /* 忽略 */ }
    };
    const deskCfgV = deskCfg || {};
    const alphaPct = (v, d) => Math.round((typeof v === 'number' ? v : d) * 100) + '%';
    const deskBox = h('div', { style: { display: 'flex', flexDirection: 'column', gap: 8, paddingTop: SP.md, marginTop: SP.md, borderTop: '1px solid ' + C.border1 } },
      h('div', { style: { fontSize: TY.md, fontWeight: 600, color: C.label } }, '桌面悬浮窗'),
      h('div', { style: { fontSize: TY.xs, color: C.label2 } },
        (deskCfgV.windowVisible === false ? '已隐藏' : '显示中') + '（DSH 启动时自动开，想关就点下面）'),
      h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap' } },
        toneBtn(deskCfgV.windowVisible === false ? '显示窗口' : '关闭窗口',
          () => patchDesk({ windowVisible: deskCfgV.windowVisible === false }),
          deskCfgV.windowVisible === false ? C.ok : C.warn)),
      h('div', { style: { fontSize: TY.xs, color: C.label2 } }, '背景透明度 ' + alphaPct(deskCfgV.bgAlpha, 0.96)),
      h('div', { style: { display: 'flex', gap: 4, flexWrap: 'wrap' } },
        [0.4, 0.6, 0.75, 0.85, 0.96, 1].map((v) => h('span', { key: 'bg-' + v },
          miniBtn(Math.round(v * 100) + '%', () => patchDesk({ bgAlpha: v }),
            Math.abs((typeof deskCfgV.bgAlpha === 'number' ? deskCfgV.bgAlpha : 0.96) - v) < 0.01)))),
      h('div', { style: { fontSize: TY.xs, color: C.label2 } }, '气泡透明度 ' + alphaPct(deskCfgV.bubbleAlpha, 1)),
      h('div', { style: { display: 'flex', gap: 4, flexWrap: 'wrap' } },
        [0.5, 0.7, 0.85, 1].map((v) => h('span', { key: 'bub-' + v },
          miniBtn(Math.round(v * 100) + '%', () => patchDesk({ bubbleAlpha: v }),
            Math.abs((typeof deskCfgV.bubbleAlpha === 'number' ? deskCfgV.bubbleAlpha : 1) - v) < 0.01)))));
    // ── 漫游页 = 认知引擎「群聊」（各模块一个头像，按时间混排；只读）──
    // 2026-12-25 用户：反思 + 学到的规则/成功样本/梦/未解/规则史/最近想起 全放上来，群聊方式。
    const SENDERS = {
      refl: { name: '反思', icon: '🪞', color: '#b45309' },
      learn: { name: '学到', icon: '💡', color: '#2563eb' },
      success: { name: '成功', icon: '🏅', color: '#059669' },
      dream: { name: '梦', icon: '🌙', color: '#7c3aed' },
      gap: { name: '未解', icon: '❓', color: '#dc2626' },
      hist: { name: '规则史', icon: '📜', color: '#64748b' },
      recall: { name: '想起', icon: '🧠', color: '#0891b2' },
    };
    const roamTime = (at) => {
      try {
        const d = new Date(Number(at) || 0);
        const p2 = (n) => String(n).padStart(2, '0');
        return (d.getMonth() + 1) + '-' + p2(d.getDate()) + ' ' + p2(d.getHours()) + ':' + p2(d.getMinutes());
      } catch (e) { return ''; }
    };
    const roamFeed = (() => {
      const out = [];
      const d = roamData || {};
      for (const r of ((d.corr && d.corr.items) || [])) {
        if (!(r.verdict === 'accept' || r.verdict === 'partial')) continue;
        const body = [r.wrong ? '错在：' + r.wrong : '', r.diagnosis ? '错因：' + r.diagnosis : '', r.rule ? '改的规则：' + r.rule : ''].filter(Boolean).join('\n');
        out.push({ k: 'refl', at: Number(r.at) || 0, text: body || ('采纳了这条纠正：' + String(r.text || '').slice(0, 120)) });
      }
      for (const x of ((d.learn && d.learn.items) || [])) {
        if (x.status !== 'accepted') continue;
        out.push({ k: 'learn', at: Number(x.createdAt) || 0, text: (x.kind === 'rule' ? '【准则】' : '【事实】') + String(x.content || '') });
      }
      for (const x of ((d.traces && d.traces.traces) || [])) {
        out.push({ k: 'success', at: Number(x.at) || 0, text: '任务：' + String(x.task || '').slice(0, 120) + (x.approval ? '\n' + String(x.approval).slice(0, 160) : '') });
      }
      const dreamReport = d.dream && d.dream.report;
      if (dreamReport) {
        const at = Number(dreamReport.generatedAt) || 0;
        for (const it of (dreamReport.items || [])) out.push({ k: 'dream', at, text: String(it.message || it.suggestion || '') });
      }
      for (const g of ((d.gaps && d.gaps.gaps) || [])) {
        if (g.resolvedAt) continue;
        out.push({ k: 'gap', at: Number(g.createdAt) || 0, text: String(g.text || '') });
      }
      for (const p of ((d.proactive && d.proactive.pending) || [])) {
        out.push({ k: 'gap', at: Number(p.at) || 0, text: String(p.action || '') });
      }
      for (const e of ((d.events && d.events.recent) || [])) {
        out.push({ k: 'hist', at: Number(e.at) || 0, text: String(e.type || '') + ' · ' + String(e.ruleId || '') + (e.by ? ' · ' + e.by : '') });
      }
      for (const q of ((d.recall && d.recall.recent) || [])) {
        out.push({ k: 'recall', at: Number(q.at) || 0, text: '「' + String(q.query || '') + '」 → ' + String(q.count != null ? q.count : (q.ids || []).length) + ' 条（' + String(q.mode || '') + '）' });
      }
      out.sort((a, b) => b.at - a.at);
      return out;
    })();
    const roamCounts = {};
    for (const m of roamFeed) roamCounts[m.k] = (roamCounts[m.k] || 0) + 1;
    // 群主置顶：只读 7 个模块已经取回的数据，做确定性统计（不调模型、不写回、不发消息）。
    const roamHost = (() => {
      const d = roamData || {};
      const learnAll = Array.isArray(d.learn && d.learn.items) ? d.learn.items : [];
      const learnGood = learnAll.filter((x) => x && x.status === 'accepted');
      const learnRule = learnGood.filter((x) => x.kind === 'rule').length;
      const learnFact = learnGood.filter((x) => x.kind === 'fact').length;
      const learnRejected = learnAll.filter((x) => x && x.status === 'rejected').length;
      const dreamItems = Array.isArray(d.dream && d.dream.report && d.dream.report.items) ? d.dream.report.items : [];
      const dreamUntopiced = dreamItems.filter((x) => x && x.kind === 'untopiced-rule').length;
      const traces = Array.isArray(d.traces && d.traces.traces) ? d.traces.traces : [];
      const weakTraces = traces.filter((x) => x && x.strength === 'weak').length;
      const gaps = Array.isArray(d.gaps && d.gaps.gaps) ? d.gaps.gaps : [];
      const openGaps = gaps.filter((g) => g && !g.resolvedAt).length;
      const pendingProactive = Array.isArray(d.proactive && d.proactive.pending) ? d.proactive.pending.length : 0;
      const evByType = (d.events && d.events.stats && d.events.stats.byType) || {};
      const acceptedEvents = Number(evByType.RuleAccepted) || 0;
      const retiredEvents = Number(evByType.RuleRetired) || 0;
      const alerts = [];
      if (learnAll.length > 0) {
        alerts.push('学到：' + learnGood.length + ' 条已采纳，其中准则 ' + learnRule + ' 条、事实 ' + learnFact + ' 条' + (learnRejected > 0 ? '；另有 ' + learnRejected + ' 条被驳回' : '') + '。');
      }
      if (dreamItems.length > 0) {
        alerts.push('梦：' + dreamItems.length + ' 条发现' + (dreamUntopiced === dreamItems.length ? '全是「准则还没挂主题」。' : '，其中未挂主题的准则 ' + dreamUntopiced + ' 条。'));
      }
      if (traces.length > 0 && weakTraces === traces.length) {
        alerts.push('成功：' + traces.length + ' 条轨迹的强度全是 weak（还没有强样本）。');
      }
      if (openGaps + pendingProactive > 0) {
        alerts.push('未解：未决缺口 ' + openGaps + ' 条 · 主动扫描待处理 ' + pendingProactive + ' 条。');
      }
      const evLine = acceptedEvents + retiredEvents > 0 ? '采纳 ' + acceptedEvents + ' 条 · 停用 ' + retiredEvents + ' 条' : '';
      return { alerts, evLine };
    })();
    const ROAM_HOST = { name: '群主', icon: '👑', color: '#854d0e' };
    const roamHostCard = roamData === null ? null : h('div', {
      style: { border: '1px solid ' + C.border1, borderLeft: '3px solid #d97706', borderRadius: RD.card, background: C.layer2, padding: SP.md, display: 'flex', gap: 8, alignItems: 'flex-start' },
    },
      h('div', { 'aria-hidden': true, style: { width: 32, height: 32, borderRadius: 16, background: ROAM_HOST.color, color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 15, flexShrink: 0 } }, ROAM_HOST.icon),
      h('div', { style: { minWidth: 0, flex: 1, display: 'flex', flexDirection: 'column', gap: 3 } },
        h('div', { style: { display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap' } },
          h('span', { style: { fontSize: TY.sm, fontWeight: 600, color: C.label } }, '群主 · 置顶'),
          h('span', { style: { fontSize: TY.xs, color: C.label2 } }, '只读汇总 · 不调模型 · 不改数据')),
        h('div', { style: { fontSize: TY.sm, color: C.label, lineHeight: '19px' } },
          '已载入 ' + roamFeed.length + ' 条：' + Object.keys(SENDERS).map((k) => SENDERS[k].name + ' ' + (roamCounts[k] || 0)).join(' · ') +
          (roamHost.evLine ? '（规则变更：' + roamHost.evLine + '）' : '')),
        roamHost.alerts.map((line, i) => h('div', { key: 'ha' + i, style: { fontSize: TY.sm, color: C.label, lineHeight: '19px' } }, line)),
        roamFeed.length === 0 ? h('div', { style: { fontSize: TY.xs, color: C.label2 } }, '暂无可统计的群聊数据。') : null));
    const roamChat = (m, i) => {
      const s = SENDERS[m.k] || SENDERS.refl;
      return h('div', { key: 'rm' + i, style: { display: 'flex', gap: 8, alignItems: 'flex-start', marginBottom: 8 } },
        h('div', { 'aria-hidden': true, style: { width: 28, height: 28, borderRadius: 14, background: s.color, color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 14, flexShrink: 0 } }, s.icon),
        h('div', { style: { minWidth: 0, flex: 1 } },
          h('div', { style: { display: 'flex', gap: 6, alignItems: 'baseline', fontSize: TY.xs, color: C.label2 } },
            h('span', { style: { fontWeight: 600, color: C.label } }, s.name),
            h('span', null, roamTime(m.at))),
          h('div', { style: { marginTop: 2, padding: '6px 9px', border: '1px solid ' + C.border1, borderRadius: 8, background: C.layer2, fontSize: TY.sm, lineHeight: '18px', whiteSpace: 'pre-wrap', wordBreak: 'break-word' } }, String(m.text || '').slice(0, 800))));
    };
    const roamPage = h('div', { style: { display: 'flex', flexDirection: 'column', gap: SP.sm } },
      SectionTitle('漫游 · 群聊', roamData === null ? (roamErr ? ('读不到：' + roamErr) : '载入中…') : (roamFeed.length + ' 条 · 显示最近 ' + Math.min(150, roamFeed.length))),
      roamHostCard,
      h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap', fontSize: TY.xs, color: C.label2 } },
        Object.keys(SENDERS).map((k) => h('span', { key: 'st' + k }, SENDERS[k].icon + ' ' + SENDERS[k].name + ' ' + (roamCounts[k] || 0)))),
      h('div', { id: 'roam-box', style: { border: '1px solid ' + C.border1, borderRadius: RD.card, padding: SP.md, maxHeight: '52vh', overflowY: 'auto' } },
        roamData === null ? (roamErr ? Empty('读不到漫游数据：' + roamErr) : Empty('载入中…')) :
          roamFeed.length === 0 ? Empty('还没有可显示的内容。') :
          roamFeed.slice(0, 150).map(roamChat)),
      deskBox);

    // ── 观察页（超级代理状态，只读；读 /superagent/overview）──
    /**
     * 派单：把任务描述 + 最小编辑约束拼成 GitHub issue。
     *
     * 依据 arXiv:2604.05963（过度编辑是修复的主要失败模式）：派出去的单子自带
     * 「只改必要的行」约束，比事后 review 便宜。
     *
     * 2026-12-06：删旧面板死代码时这段被连带删掉，但服务端 /superagent/overview
     * 一直返回 repo 字段（注释写着「派活用」）—— 属功能回归，这里接回来。
     */
    const MIN_EDIT_RULE =
      '\n\n约束：只改必要的行，不要顺手重构或统一格式；' +
      '改动行数不得超过必要行数的 3 倍，超了先说明理由。';
    const dispatchIssueUrl = () => {
      const el = document.getElementById('dispatch-draft');
      const draft = el ? String(el.value || '').trim() : '';
      if (draft.length === 0 || sa === null || !sa.repo) return null;
      return 'https://github.com/' + sa.repo + '/issues/new?title=' +
        encodeURIComponent(draft.slice(0, 80)) + '&body=' + encodeURIComponent(draft + MIN_EDIT_RULE);
    };
    const dispatchCard = Card(h('div', { style: { display: 'flex', flexDirection: 'column', gap: 8 } },
      h('div', { style: { fontSize: TY.md, fontWeight: 600, color: C.label } }, '派单'),
      h('div', { style: { fontSize: TY.xs, color: C.label2, lineHeight: '17px' } },
        '派出去的单子自带最小编辑约束：只改必要的行，改动不超过必要行数的 3 倍。'),
      h('textarea', {
        id: 'dispatch-draft', rows: 3, placeholder: '任务描述…',
        style: { width: '100%', boxSizing: 'border-box', font: 'inherit', fontSize: TY.sm, padding: 8,
          borderRadius: RD.control, border: '1px solid ' + C.border2, background: 'transparent',
          color: C.label, resize: 'vertical' },
      }),
      h('div', { style: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' } },
        miniBtn('生成 issue 链接', () => {
          const u = dispatchIssueUrl();
          if (u === null) {
            showToast(sa !== null && sa.repo ? '先写任务描述' : '未配置 superagentRepo', true);
            return;
          }
          try { window.open(u, '_blank', 'noopener'); } catch (e) { showToast('打开链接失败', true); }
        }),
        h('span', { style: { fontSize: TY.xs, color: C.label2, opacity: 0.7 } },
          sa !== null && sa.repo ? '→ github.com/' + sa.repo : '未配置 superagentRepo'))));

    const observePage = h('div', { style: { display: 'flex', flexDirection: 'column' } },
      SectionTitle('观察 · 超级代理'),
      sa === null ? (saErr ? Empty('读取 /superagent/overview 失败：' + saErr) : Empty('载入中…')) :
        Card(h('div', { style: { display: 'flex', flexDirection: 'column', gap: 8 } },
          h('div', { style: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' } },
            Badge(sa.reachable ? (sa.paused ? '已暂停' : '在线') : '未连接', sa.reachable ? (sa.paused ? C.warn : C.ok) : C.err),
            sa.baseUrl ? h('span', { style: { fontSize: TY.xs, color: C.label2, wordBreak: 'break-all' } }, String(sa.baseUrl)) : null),
          sa.load ? h('div', { style: { display: 'flex', gap: SP.lg, fontSize: TY.sm, color: C.label } },
            h('span', null, '运行 ' + String(sa.load.running)), h('span', null, '排队 ' + String(sa.load.queued)), h('span', null, '上限 ' + String(sa.load.maxWorkers))) : null)),
      dispatchCard,
      h('div', { style: { fontSize: TY.xs, color: C.label2, marginTop: SP.sm } }, '沉积 / 人格子页在 R4b-2 细化。'));

    // ── 学习候选页（S15：全量统计 + 筛选 + 历史，禁止空白/误报空态；读 /learn/list 无 status 返回全部 + stats）──
    const learnItems = learn && Array.isArray(learn.items) ? learn.items : [];
    const learnStats = (learn && learn.stats) || {};
    const KIND = { fact: '事实', rule: '准则', skill: '技能', procedure: '流程' };
    const LEARN_STATUS = { pending: '待审', accepted: '已采用', rejected: '已丢弃' };
    const learnTotal = Number(learnStats.total || 0);
    const learnPending = Number(learnStats.pending || 0);
    const learnAccepted = Number(learnStats.accepted || 0);
    const learnRejected = Number(learnStats.rejected || 0);
    const learnByKind = learnStats.byKind || {};
    const learnTime = (t) => { try { return t ? new Date(Number(t)).toLocaleString() : ''; } catch (e) { return ''; } };
    // 默认规则：有待审看待审；无待审但有历史看已采用/历史；total=0 才空态
    const learnEffective = learnFilter === 'auto'
      ? (learnPending > 0 ? 'pending' : (learnTotal > 0 ? 'accepted' : 'all'))
      : learnFilter;
    const learnFiltered = learnEffective === 'all' ? learnItems : learnItems.filter((cd) => cd && cd.status === learnEffective);
    // 有数据但当前筛选为空：必须回退显示最近历史，不得只剩一句“没有待审”
    const learnShowFallback = learnItems.length > 0 && learnFiltered.length === 0;
    const learnShown = (learnShowFallback ? learnItems : learnFiltered).slice(0, 100);
    const learnStatBox = h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' } },
      Badge('总数 ' + learnTotal, C.border2),
      Badge('待审 ' + learnPending, learnPending > 0 ? C.warn : C.border2),
      Badge('已采用 ' + learnAccepted, C.ok),
      Badge('已丢弃 ' + learnRejected, C.border2),
      Badge('事实 ' + Number(learnByKind.fact || 0), C.border2),
      Badge('准则 ' + Number(learnByKind.rule || 0), C.border2),
      Number(learnByKind.skill || 0) > 0 ? Badge('技能 ' + Number(learnByKind.skill || 0), C.border2) : null);
    const learnTabBtn = (key, labelText, n) => h('button', {
      key: 'lt-' + key, type: 'button', onClick: () => setLearnFilter(key),
      style: { font: 'inherit', fontSize: TY.xs, padding: '3px 10px', borderRadius: RD.control, cursor: 'pointer',
        border: '1px solid ' + (learnEffective === key ? C.brand : C.border2),
        background: learnEffective === key ? 'color-mix(in srgb, ' + C.brand + ' 12%, transparent)' : 'transparent',
        color: learnEffective === key ? C.label : C.label2, fontWeight: learnEffective === key ? 600 : 400 },
    }, labelText + ' ' + n);
    const learnItem = (cd) => {
      const st = String(cd.status || '');
      const acceptPending = () => {
        postJson('/cognition-engine/learn/accept', { id: cd.id })
          .then((r) => readJsonResponse(r))
          .then(() => { showToast('已采用'); reloadLearn(); })
          .catch((ev) => showToast('未生效：' + String((ev && ev.message) || '请求失败'), true));
      };
      const rejectPending = () => {
        postJson('/cognition-engine/learn/reject', { id: cd.id, reason: '用户手动拒绝' })
          .then((r) => readJsonResponse(r))
          .then(() => { showToast('已丢弃'); reloadLearn(); })
          .catch((ev) => showToast('未生效：' + String((ev && ev.message) || '请求失败'), true));
      };
      return Card(h('div', { style: { display: 'flex', flexDirection: 'column', gap: 6 } },
        h('div', { style: { fontSize: TY.md, color: C.label, lineHeight: '20px', wordBreak: 'break-word' } }, String(cd.content || '')),
        h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 5, alignItems: 'center', fontSize: TY.xs, color: C.label2 } },
          Badge(LEARN_STATUS[st] || st || '?', st === 'pending' ? C.warn : st === 'accepted' ? C.ok : C.border2),
          Badge(KIND[cd.kind] || String(cd.kind || '?'), C.border2),
          Badge(cd.scope === 'user' ? '关于你' : '世界知识', C.border2),
          h('span', null, '置信 ' + (Math.round((cd.confidence || 0) * 100) / 100)),
          cd.subject ? h('span', { style: { opacity: 0.58 } }, String(cd.subject)) : null,
          cd.needsQuote ? Badge('建议补原文', C.warn) : null,
          (cd.anchorFlags && cd.anchorFlags.length) ? Badge('锚可疑', C.err) : null,
          h('span', { style: { opacity: 0.6 } }, learnTime(cd.createdAt))),
        cd.anchor && cd.anchor.quote ? h('div', { style: { fontSize: TY.xs, color: C.label2, lineHeight: '17px', opacity: 0.85 } }, '引文：' + String(cd.anchor.quote).slice(0, 160)) : null,
        st === 'accepted' ? h('div', { style: { fontSize: TY.xs, color: C.label2 } }, '已采用 → ' + String(cd.acceptedRef || '（无引用）')) : null,
        st === 'rejected' ? h('div', { style: { fontSize: TY.xs, color: C.label2 } }, '丢弃原因：' + String(cd.note || '已丢弃')) : null,
        st === 'pending' ? h('div', { style: { display: 'flex', gap: 6, marginTop: 2, alignItems: 'center' } },
          miniBtn('采用', acceptPending),
          danger('拒绝', 'learn:' + cd.id, rejectPending)) : null), { marginBottom: SP.sm });
    };
    const learningPage = learnErr ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: SP.sm } },
      SectionTitle('学习候选'),
      Empty('读取 /learn/list 失败：' + learnErr),
      h('div', null, miniBtn('重试', () => reloadLearn()))) :
      learn === null ? h('div', { style: { display: 'flex', flexDirection: 'column' } }, SectionTitle('学习候选'), Empty('载入中…')) :
      h('div', { style: { display: 'flex', flexDirection: 'column', gap: SP.sm } },
        SectionTitle('学习候选', '统计来自全量候选；历史不会因为待审为 0 消失'),
        Card(h('div', { style: { display: 'flex', flexDirection: 'column', gap: 8 } },
          learnStatBox,
          h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' } },
            learnTabBtn('all', '全部', learnTotal),
            learnTabBtn('pending', '待审', learnPending),
            learnTabBtn('accepted', '已采用', learnAccepted),
            learnTabBtn('rejected', '已丢弃', learnRejected),
            miniBtn('刷新', () => reloadLearn())),
          hint(learnPending === 0 && learnTotal > 0
            ? ('当前无待审（自动采用默认开启：已采用 ' + learnAccepted + ' / 已丢弃 ' + learnRejected + '）；下面显示历史候选，不是空白。')
            : (learnPending > 0
              ? ('有 ' + learnPending + ' 条待审；只有待审行可「采用/拒绝」。自动采用开启时新候选会很快被消费。')
              : '资料库提炼或对话纠正后会自动产生候选（autoAccept 默认自动采用）；有数据后会显示在这里，不会只显示待审。')))),
        learnItems.length === 0
          ? Empty('还没有学习候选。资料库提炼出的新知识或对话纠正后会自动产生候选（autoAccept 默认自动采用），有数据后会显示在这里。')
          : (learnShowFallback
            ? hint('当前筛选「' + (LEARN_STATUS[learnEffective] || learnEffective) + '」下暂无候选；下面回退显示最近历史（全量 ' + learnTotal + ' 条）。')
            : (learnFiltered.length > 100 ? hint('仅显示最近 100 条（当前筛选共 ' + learnFiltered.length + ' 条，全量 ' + learnTotal + ' 条）。') : null)),
        learnItems.length > 0 ? learnShown.map((cd, i) => h('div', { key: cd.id || ('lc-' + i) }, learnItem(cd))) : null);

    // ── 升级页（S15：自动状态/维度/账本回滚/B 外部维护；只读汇总 + 仅纠正式回滚与 B 开关）──
    const upgData = upg || {};
    const upgProfile = upgData.profile || {};
    const upgCal = upgData.calibration || null;
    const upgDecisions = Array.isArray(upgData.decisions) ? upgData.decisions : [];
    const upgLedger = Array.isArray(upgData.ledger) ? upgData.ledger : [];
    const upgRollbacks = Array.isArray(upgData.rollbacks) ? upgData.rollbacks : [];
    const upgSE = upgData.sourceEvolve || {};
    const upgLatest = upgSE.latest || null;
    const upgQueue = upgSE.queue || { counts: {}, total: 0, recent: [] };
    const upgCandidates = Array.isArray(upgSE.candidates) ? upgSE.candidates : [];
    const upgWarnings = Array.isArray(upgData.warnings) ? upgData.warnings : [];
    const upgTime = (t) => { try { return t ? new Date(Number(t)).toLocaleString() : '—'; } catch (e) { return '—'; } };
    const upgNum = (n) => (typeof n === 'number' && isFinite(n) ? (Math.round(n * 10000) / 10000).toString() : '—');
    const upgRow = (k, v) => h('div', { style: { display: 'flex', gap: 8, fontSize: TY.xs, color: C.label2, alignItems: 'baseline' } },
      h('span', { style: { flexShrink: 0 } }, k),
      h('span', { style: { color: C.label, wordBreak: 'break-word', fontVariantNumeric: 'tabular-nums' } }, String(v)));
    const upgSmall = (t) => h('div', { style: { fontSize: TY.xs, color: C.label2, lineHeight: '18px', wordBreak: 'break-word' } }, t);
    const upgBlock = (title, subtitle, kids) => Card(h('div', { style: { display: 'flex', flexDirection: 'column', gap: 8 } },
      h('div', { style: { display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' } },
        h('div', { style: { fontSize: TY.md, fontWeight: 600, color: C.label } }, title),
        subtitle ? h('div', { style: { fontSize: TY.xs, color: C.label2 } }, subtitle) : null),
      ...kids));
    const UPG_VERDICT = { accepted: '已接受', rejected: '已拒绝', pruned: '已归档', revived: '已恢复', rolled_back: '已回滚', shadow: '影子' };
    const UPG_VERDICT_TONE = { accepted: C.ok, rejected: C.warn, pruned: C.border2, revived: C.ok, rolled_back: C.warn, shadow: C.border2 };
    const UPG_TIER = { explicit_directive: '显式指令', explicit_confirm: '明确确认', explicit_reject: '明确否定', implicit_dissatisfaction: '隐式不满', implicit_accept: '隐式接受', passive: '被动轮次', unknown: '未知' };
    const UPG_QUEUE = { pending: '待处理', claimed: '已领取', completed: '已完成', failed: '失败', rejected: '已拒绝', expired: '已过期' };
    const upgGateOk = upgProfile.gate === 'sufficient';
    const upgDims = Array.isArray(upgProfile.dimensions) ? upgProfile.dimensions : [];
    const upgTiers = upgProfile.tierCounts || {};
    const runUpgRollback = (artifactId) => {
      if (upgPending) return;
      setUpgPending(true);
      postJson('/cognition-engine/upgrade/rollback', { artifactId })
        .then((r) => readJsonResponse(r))
        .then((d) => {
          if (d && d.rolledBack) showToast('已回滚 ' + String(d.artifactType || '产物') + '（' + String(d.reason || '已回滚') + '）');
          else showToast('未回滚：' + String((d && d.reason) || '未知原因'), true);
          setUpgTick((v) => v + 1);
        })
        .catch((ev) => showToast('未生效：' + String((ev && ev.message) || '请求失败'), true))
        .finally(() => setUpgPending(false));
    };
    const runUpgToggle = (enabled) => {
      if (upgPending) return;
      setUpgPending(true);
      postJson('/cognition-engine/upgrade/source-evolve/toggle', { enabled: enabled === true })
        .then((r) => readJsonResponse(r))
        .then((d) => {
          showToast((d && d.enabled ? '已开启' : '已关闭') + '：' + String((d && d.note) || '已保存'));
          setUpgTick((v) => v + 1);
        })
        .catch((ev) => showToast('未生效：' + String((ev && ev.message) || '请求失败'), true))
        .finally(() => setUpgPending(false));
    };
    const upgDecisionsUi = upgDecisions.length === 0
      ? upgSmall('暂无自动决策记录（继续自动采集中）。')
      : h('div', { style: { display: 'flex', flexDirection: 'column', gap: 4 } }, upgDecisions.map((d, i) => h('div', {
        key: 'ud-' + i, style: { display: 'flex', flexDirection: 'column', gap: 2, paddingTop: i === 0 ? 0 : 5, borderTop: i === 0 ? 'none' : '1px solid ' + C.border1 },
      },
        h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', fontSize: TY.xs, color: C.label2 } },
          Badge(d.active ? '生效中' : '未生效', d.active ? C.ok : C.border2),
          h('span', { style: { color: C.label, fontWeight: 500 } }, String(d.feature || '—')),
          h('span', null, 'mode=' + String(d.mode || 'auto')),
          h('span', { style: { opacity: 0.65 } }, upgTime(d.at))),
        upgSmall(String(d.detail || '（无原因）').slice(0, 180)))));
    const upgRollbacksUi = upgRollbacks.length === 0
      ? upgSmall('暂无回滚信号/回滚记录。')
      : h('div', { style: { display: 'flex', flexDirection: 'column', gap: 4 } }, upgRollbacks.map((x, i) => h('div', {
        key: 'ur-' + i, style: { display: 'flex', flexDirection: 'column', gap: 2, paddingTop: i === 0 ? 0 : 5, borderTop: i === 0 ? 'none' : '1px solid ' + C.border1 },
      },
        h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', fontSize: TY.xs, color: C.label2 } },
          Badge(x.op === 'rsi.rollback' ? '已执行回滚' : '回滚信号', x.op === 'rsi.rollback' ? C.warn : C.border2),
          x.artifactId ? h('span', null, String(x.artifactId)) : null,
          h('span', { style: { opacity: 0.65 } }, upgTime(x.at))),
        upgSmall(String(x.detail || '')))));
    const upgLedgerUi = upgLedger.length === 0
      ? upgSmall('暂无账本记录（自动演化产生候选后会写账本）。')
      : h('div', { style: { display: 'flex', flexDirection: 'column', gap: 6 } }, upgLedger.slice().reverse().map((e, i) => h('div', {
        key: 'ul-' + i + '-' + String(e.at || '') + '-' + String(e.candidateId || ''),
        style: { display: 'flex', flexDirection: 'column', gap: 3, paddingTop: i === 0 ? 0 : 6, borderTop: i === 0 ? 'none' : '1px solid ' + C.border1 },
      },
        h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', fontSize: TY.xs, color: C.label2 } },
          Badge(UPG_VERDICT[e.verdict] || String(e.verdict || '?'), UPG_VERDICT_TONE[e.verdict] || C.border2),
          e.artifactType ? Badge(String(e.artifactType), C.border2) : null,
          e.action ? h('span', null, '动作 ' + String(e.action)) : null,
          h('span', { style: { opacity: 0.65 } }, upgTime(e.at)),
          h('span', { style: { opacity: 0.55, fontVariantNumeric: 'tabular-nums' } }, String(e.candidateId || ''))),
        h('div', { style: { fontSize: TY.sm, color: C.label, wordBreak: 'break-word' } },
          '目标 ' + String(e.targetId || '—') + (e.component ? ' · ' + String(e.component) : '')),
        (e.reasons && e.reasons.length) ? upgSmall('原因：' + e.reasons.join('；')) : null,
        (e.deltaS != null || e.S != null || e.C != null)
          ? upgSmall('ΔS ' + upgNum(e.deltaS) + ' · S ' + upgNum(e.S) + ' · C ' + (e.C != null ? upgNum(e.C) : '无费用记录'))
          : upgSmall('C 无费用记录'),
        (e.evidence && e.evidence.length) ? h('div', { style: { fontSize: TY.xs, color: C.label2, opacity: 0.75, wordBreak: 'break-all' } }, '证据（哈希/引用）：' + e.evidence.join(' · ')) : null,
        e.snapshotId ? h('div', { style: { fontSize: TY.xs, color: C.label2, opacity: 0.6, wordBreak: 'break-all' } }, '快照：' + String(e.snapshotId)) : null,
        e.rollbackEligible ? h('div', { style: { display: 'flex', gap: 6, marginTop: 2, alignItems: 'center' } },
          danger('回滚', 'rb:' + String(e.targetId || '') + ':' + String(e.at || '') + ':' + i, () => runUpgRollback(String(e.targetId || '')))) : null)));
    const upgQueueRows = Array.isArray(upgQueue.recent) ? upgQueue.recent : [];
    const upgFailedReports = upgQueueRows.filter((t) => (t.status === 'failed' || t.status === 'rejected' || t.status === 'expired') && t.resultRef);
    const upgCounts = upgQueue.counts || {};
    const upgPage = upgErr
      ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: SP.sm } },
        SectionTitle('升级', '自动演化观察与可纠正控制'),
        Empty('读取 /upgrade/overview 失败：' + upgErr),
        h('div', null, miniBtn('重试', () => setUpgTick((v) => v + 1))))
      : upg === null
        ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: SP.sm } },
          SectionTitle('升级', '自动演化观察与可纠正控制'),
          Empty(upgLoading ? '载入中…（只读汇总）' : '暂无数据。'))
        : h('div', { style: { display: 'flex', flexDirection: 'column', gap: SP.sm } },
          h('div', { style: { display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' } },
            SectionTitle('升级', '自动演化观察与可纠正控制 · 只读汇总，不调模型、不耗 token'),
            miniBtn('刷新', () => setUpgTick((v) => v + 1))),
          upgWarnings.length > 0 ? upgSmall('部分数据源读取异常：' + upgWarnings.join('；')) : null,
          // 1) A 自动状态与最近决策
          upgBlock('A · 自动状态与最近决策', 'A 自动链路始终自动运行；这里只读观察状态与最近决策', [
            h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' } },
              Badge(upgGateOk ? '画像证据充分（sufficient）' : '证据不足（insufficient）', upgGateOk ? C.ok : C.border2),
              Badge('证据 ' + String(upgProfile.evidenceCount != null ? upgProfile.evidenceCount : 0), C.border2),
              Badge('显式 ' + String(upgProfile.explicitCount != null ? upgProfile.explicitCount : 0), C.border2)),
            upgSmall(upgGateOk ? '画像证据充分：仅表示统计门可参与；是否接受仍受确定性/校准门约束。' : '证据不足是当前状态，不是关闭：继续自动采集，证据够了自动参与门控。'),
            upgRow('画像更新用户', String(upgProfile.userId || '—')),
            upgRow('本地校准', upgCal === null
              ? '暂无校准记录（insufficient / 未校准）'
              : ((upgCal.calibrated ? '已校准' : '未校准（insufficient）') + ' · 样本 ' + String(upgCal.sampleCount) + ' · 估计 ΔS ' + upgNum(upgCal.estimate) + ' · δ ' + upgNum(upgCal.delta) + ' · 区间宽 ' + upgNum(upgCal.ciWidth))),
            upgCal !== null && upgCal.insufficientReason ? upgSmall('校准未通过原因：' + String(upgCal.insufficientReason)) : null,
            upgCal !== null ? upgSmall('校准方法：' + String(upgCal.method || '—') + ' · 时间 ' + upgTime(upgCal.at) + (upgCal.fixtureOnly ? ' · 仅夹具数据' : '') + '。校准只作本地统计，不宣称插件收益。') : null,
            h('div', { style: { height: 1, background: C.border1, margin: '2px 0' } }),
            h('div', { style: { fontSize: TY.sm, fontWeight: 600, color: C.label } }, '最近自动门控决策（最多 50 条，来自审计）'),
            upgDecisionsUi,
            h('div', { style: { fontSize: TY.sm, fontWeight: 600, color: C.label, marginTop: 4 } }, '回滚信号 / 最近回滚（最多 50 条）'),
            upgRollbacksUi,
            upgSmall('费用/成本：有 C 值时显示；无精确记录时明确写「无费用记录」，不编造数字。'),
          ]),
          // 2) 每用户 S_i 维度/证据
          upgBlock('每用户 S_i 维度与证据', '只显示维度聚合值与证据计数；不显示总分，不提供手填权重/手动标注', [
            upgDims.length === 0
              ? upgSmall('暂无维度数据（继续自动采集中）。')
              : h('div', { style: { display: 'flex', flexDirection: 'column', gap: 5 } }, upgDims.map((d, i) => h('div', {
                key: 'dim-' + i, style: { display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', fontSize: TY.xs, color: C.label2 },
              },
                Badge(String(d.label || d.id || '维度'), C.border2),
                d.uncertain ? Badge('不确定', C.warn) : null,
                h('span', null, '权重 ' + upgNum(d.weight)),
                h('span', null, '置信 ' + upgNum(d.confidence)),
                h('span', null, '证据 ' + String(d.evidenceCount != null ? d.evidenceCount : 0)),
                h('span', { style: { opacity: 0.55 } }, String(d.id || ''))))),
            h('div', { style: { display: 'flex', gap: 5, flexWrap: 'wrap', alignItems: 'center', fontSize: TY.xs, color: C.label2 } },
              Object.keys(UPG_TIER).map((k) => Badge(UPG_TIER[k] + ' ' + String(upgTiers[k] != null ? upgTiers[k] : 0), C.border2))),
            (upgProfile.evidenceRefs && upgProfile.evidenceRefs.length)
              ? upgSmall('证据引用（哈希/引用短串，最多 20 条）：' + upgProfile.evidenceRefs.join(' · '))
              : upgSmall('暂无证据引用。'),
          ]),
          // 3) 最近账本与回滚
          upgBlock('最近账本与回滚', '最近 ≤50 条；回滚只对已接受的自动产物显示（纠正式，不是启用步骤）', [
            upgLedgerUi,
            upgSmall('回滚调用既有自动回滚适配器（playbook/skill/path_rule/stance_rule/persona）；persona 若已被用户手改（afterHash 不一致）则不覆盖并回显冲突原因。'),
          ]),
          // 4) B 外部自动维护
          upgBlock('B · 外部自动维护', '唯一默认关闭的新手动开关；开启后外部计划任务会消费队列并调用宿主 headless agent', [
            h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' } },
              Badge(upgSE.enabled === true ? 'B 开关：开启' : 'B 开关：关闭（默认）', upgSE.enabled === true ? C.warn : C.border2),
              Btn(upgSE.enabled === true ? '关闭外部自动维护' : '开启外部自动维护', () => runUpgToggle(!(upgSE.enabled === true)))),
            upgSmall('开启后外部计划任务会消费队列并调用宿主 headless agent；关闭后 runner 零动作，S12 队列仍由 A 侧自动写入。本开关只写 cognition-settings.json 与审计，不启动 runner、不建计划任务、不调模型。'),
            upgSmall('反思挡位与思考强度仍在「设置」页，保持原样。'),
            h('div', null, miniBtn('去设置页看反思挡位', () => setTab('settings'))),
            h('div', { style: { height: 1, background: C.border1, margin: '2px 0' } }),
            h('div', { style: { fontSize: TY.sm, fontWeight: 600, color: C.label } }, '最新候选包'),
            upgLatest === null
              ? upgSmall('暂无候选包（仅 ready_for_review 会出现在这里；失败任务不会写成候选通知）。')
              : h('div', { style: { display: 'flex', flexDirection: 'column', gap: 4 } },
                h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', fontSize: TY.xs, color: C.label2 } },
                  Badge(String(upgLatest.candidateState || 'unknown'), C.warn),
                  h('span', { style: { color: C.label } }, 'task ' + String(upgLatest.taskId || '—')),
                  h('span', { style: { opacity: 0.65 } }, upgTime(upgLatest.at))),
                upgRow('改动文件', (upgLatest.changedFiles && upgLatest.changedFiles.length) ? upgLatest.changedFiles.join('、') : '（无）'),
                upgRow('baseCommit', String(upgLatest.baseCommit || '—')),
                upgRow('patchHash', String(upgLatest.patchHash || '—')),
                upgLatest.testsBaseline != null ? upgRow('基线测试', upgLatest.testsBaseline ? '通过' : '未通过') : null,
                upgLatest.testsAfter != null ? upgRow('回归测试', upgLatest.testsAfter ? '通过' : '未通过') : null,
                upgLatest.failureReason ? upgSmall('失败原因：' + String(upgLatest.failureReason)) : null,
                upgLatest.manifestRef ? upgSmall('候选包清单（只读引用）：' + String(upgLatest.manifestRef)) : null,
                upgLatest.reportRef ? upgSmall('候选包报告（只读引用）：' + String(upgLatest.reportRef)) : null,
                upgLatest.patchRef ? upgSmall('候选补丁（只读引用）：' + String(upgLatest.patchRef)) : null,
                upgSmall('候选只读展示：无「运行 runner / 应用补丁 / 合并 / 发布」按钮。')),
            upgCandidates.length > 0
              ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: 4 } },
                h('div', { style: { fontSize: TY.sm, fontWeight: 600, color: C.label } }, '候选包摘要（最近 ' + upgCandidates.length + ' 个）'),
                upgCandidates.map((c, i) => h('div', { key: 'uc-' + i, style: { fontSize: TY.xs, color: C.label2, lineHeight: '17px' } },
                  String(c.taskId || '—') + ' · ' + String(c.candidateState || 'unknown') +
                  ' · 测试 ' + (c.testsBaseline ? '基线通过' : '基线未过') + '/' + (c.testsAfter ? '回归通过' : '回归未过') +
                  (c.failureReason ? ' · ' + String(c.failureReason) : ''))))
              : null,
            h('div', { style: { height: 1, background: C.border1, margin: '2px 0' } }),
            h('div', { style: { fontSize: TY.sm, fontWeight: 600, color: C.label } }, 'S12 源码任务队列'),
            h('div', { style: { display: 'flex', gap: 5, flexWrap: 'wrap', alignItems: 'center', fontSize: TY.xs, color: C.label2 } },
              Badge('总数 ' + String(upgQueue.total != null ? upgQueue.total : 0), C.border2),
              Object.keys(UPG_QUEUE).map((k) => Badge(UPG_QUEUE[k] + ' ' + String(upgCounts[k] != null ? upgCounts[k] : 0), C.border2))),
            upgQueueRows.length === 0
              ? upgSmall('暂无源码任务（S12 队列仅在有可复现失败证据时自动入队；origin 应为 auto）。')
              : h('div', { style: { display: 'flex', flexDirection: 'column', gap: 5 } }, upgQueueRows.map((t, i) => h('div', {
                key: 'uq-' + i, style: { display: 'flex', flexDirection: 'column', gap: 2, paddingTop: i === 0 ? 0 : 5, borderTop: i === 0 ? 'none' : '1px solid ' + C.border1, fontSize: TY.xs, color: C.label2 },
              },
                h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' } },
                  Badge(UPG_QUEUE[t.status] || String(t.status || '?'), t.status === 'failed' ? C.err : t.status === 'completed' ? C.ok : C.border2),
                  h('span', { style: { color: C.label, fontWeight: 500 } }, String(t.id || '—')),
                  t.component ? h('span', null, '组件 ' + String(t.component)) : null,
                  h('span', null, '优先级 ' + String(t.priority != null ? t.priority : 0)),
                  h('span', null, '尝试 ' + String(t.attempts != null ? t.attempts : 0)),
                  h('span', { style: { opacity: 0.65 } }, '过期 ' + upgTime(t.expiresAt))),
                t.lastError ? upgSmall('最后错误：' + String(t.lastError)) : null,
                t.resultRef ? upgSmall('结果引用：' + String(t.resultRef)) : null,
                t.failureSignature ? h('div', { style: { opacity: 0.6 } }, '失败签名 ' + String(t.failureSignature) + ' · origin ' + String(t.origin || '—')) : null))),
            upgFailedReports.length > 0
              ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: 3 } },
                h('div', { style: { fontSize: TY.sm, fontWeight: 600, color: C.label } }, '失败报告（' + upgFailedReports.length + '）'),
                upgFailedReports.slice(0, 10).map((t, i) => h('div', { key: 'uf-' + i, style: { fontSize: TY.xs, color: C.label2, lineHeight: '17px' } },
                  String(t.id || '') + ' · ' + String(UPG_QUEUE[t.status] || t.status) + ' · ' + String(t.lastError || '（无错误摘要）') + ' · 报告：' + String(t.resultRef || '—'))))
              : null,
            upgSmall('失败报告只读展示，不写通知 sink、不显示为可合并。'),
          ]));

    // ── 沉淀页（读 /sediment/log + /sediment/verify）──
    const sedEvents = sed && Array.isArray(sed.events) ? sed.events : [];
    const sedVerify = (sed && sed.verify) || null;
    const SKIND = { tension: '张力', protentionError: '预期落空', settle: '落定', manual: '手动' };
    const sedItem = (ev) => Card(h('div', { style: { display: 'flex', flexDirection: 'column', gap: 6 } },
      h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 5, alignItems: 'center', fontSize: TY.xs, color: C.label2 } },
        Badge(SKIND[ev.kind] || String(ev.kind || '?'), ev.kind === 'settle' ? C.ok : ev.kind === 'tension' ? C.warn : C.border2),
        h('span', null, '#' + String(ev.seq)), h('span', null, new Date(ev.at).toLocaleString()),
        h('span', { style: { fontVariantNumeric: 'tabular-nums' } }, '翻转 ' + String(ev.flip) + ' · 张力 ' + String(ev.tension))),
      h('div', { style: { fontSize: TY.sm, color: C.label } }, '主题 ' + String(ev.subject || '—')),
      ev.from || ev.to ? h('div', { style: { fontSize: TY.xs, color: C.label2, lineHeight: '17px' } },
        (ev.from ? '旧：' + String(ev.from).slice(0, 90) : '旧：（无）') + '  →  ' + (ev.to ? '新：' + String(ev.to).slice(0, 90) : '新：（无）')) : null,
      ev.note ? h('div', { style: { fontSize: TY.xs, color: C.label2 } }, String(ev.note)) : null), { marginBottom: SP.sm });
    const sedimentPage = sedErr ? h('div', { style: { display: 'flex', flexDirection: 'column' } }, SectionTitle('沉淀'), Empty('读取 /sediment/log 失败：' + sedErr)) :
      sed === null ? h('div', { style: { display: 'flex', flexDirection: 'column' } }, SectionTitle('沉淀'), Empty('载入中…')) :
      h('div', { style: { display: 'flex', flexDirection: 'column', gap: SP.sm } },
        SectionTitle('沉淀', sedEvents.length + ' 条事件'),
        sedVerify ? Card(h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', fontSize: TY.xs, color: C.label2 } },
          Badge(sedVerify.ok === false ? '链校验失败' : '链校验通过', sedVerify.ok === false ? C.err : C.ok),
          h('span', null, '条数 ' + String(sedVerify.count != null ? sedVerify.count : sedEvents.length)))) : null,
        sedEvents.length === 0 ? Empty('还没有沉淀事件。记忆被改写/推翻时这里会记一条。') : h('div', null, sedEvents.map(sedItem)));

    // ── 人格页（读 /persona）──
    const per = perData || {};
    const perRender = typeof per.render === 'string' ? per.render : '';
    const personaPage = perErr ? h('div', { style: { display: 'flex', flexDirection: 'column' } }, SectionTitle('人格'), Empty('读取 /persona 失败：' + perErr)) :
      perData === null ? h('div', { style: { display: 'flex', flexDirection: 'column' } }, SectionTitle('人格'), Empty('载入中…')) :
      h('div', { style: { display: 'flex', flexDirection: 'column', gap: SP.sm } },
        SectionTitle('人格', per.present ? ('第 ' + String(per.revision || 0) + ' 版') : '未创建'),
        per.saveError ? Card(h('div', { style: { fontSize: TY.xs, color: C.err } }, '上次写盘失败：' + String(per.saveError))) : null,
        !per.present ? Empty('还没有人格文件。人格决定「它是谁」，创建后每轮注入。') :
          Card(h('div', { style: { display: 'flex', flexDirection: 'column', gap: 8 } },
            h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap', fontSize: TY.xs, color: C.label2 } },
              h('span', null, '更新 ' + (per.updatedAt ? new Date(per.updatedAt).toLocaleString() : '—')),
              h('span', null, '人格 ' + String((per.usage && per.usage.persona && per.usage.persona.chars) || 0) + ' / ' + String((per.usage && per.usage.persona && per.usage.persona.limit) || 0) + ' 字'),
              h('span', null, '用户 ' + String((per.usage && per.usage.human && per.usage.human.chars) || 0) + ' / ' + String((per.usage && per.usage.human && per.usage.human.limit) || 0) + ' 字'),
              h('span', null, '注入 ' + String((per.usage && per.usage.rendered) || 0) + ' 字')),
            perRender ? h('pre', { style: { margin: 0, padding: SP.sm, borderRadius: RD.control, border: '1px solid ' + C.border1, background: C.layer2, color: C.label, fontSize: TY.xs, lineHeight: '17px', whiteSpace: 'pre-wrap', wordBreak: 'break-word', maxHeight: '44vh', overflow: 'auto' } }, perRender) : Empty('（渲染结果为空）'))),
        h('div', { style: { fontSize: TY.xs, color: C.label2 } }, '编辑人格在后续步骤接入（写操作需二次确认）。'));
    // ── 高级页（只读诊断；通用渲染，不猜字段）──
    const ADV = [
      ['预算与用量', [['预算', '/budget'], ['预算信号', '/budget/signals'], ['用量', '/usage'], ['用量预算', '/usage/budget'], ['缓存', '/cache/stats']]],
      ['准则诊断', [['影子准则', '/shadow'], ['成功轨迹', '/success-traces'], ['自我纠正', '/correction/list']]],
      ['记忆诊断', [['孤儿记忆', '/memory/orphans'], ['逐字存档', '/verbatim/stats'], ['缺口', '/gaps'], ['主题', '/topics']]],
      ['学习诊断', [['自动修订', '/autorevise/list'], ['研究', '/research/list'], ['主动提示', '/proactive']]],
      ['资料与检索', [['资料笔记', '/sources/notes'], ['Wiki', '/wiki/list'], ['CPE', '/cpe'], ['检索日志', '/retrieval/log'], ['风格', '/style']]],
      ['其它', [['做梦', '/dreaming'], ['审计维度', '/audit/dimensions'], ['能力边界', '/capability-boundaries'], ['工单', '/tickets'], ['备份', '/backup/list']]],
    ];
    const advFlat = [];
    ADV.forEach(([g2, arr]) => arr.forEach(([nm, p]) => advFlat.push([g2, nm, p])));
    const advCur = advFlat.find((x) => x[2] === advSel) || advFlat[0];
    const diagRows = (d) => {
      const rows = [];
      const walk = (obj, prefix, depth) => {
        if (obj === null || typeof obj !== 'object') { rows.push([prefix || '值', String(obj)]); return; }
        Object.keys(obj).forEach((k) => {
          const v = obj[k];
          const nm = prefix ? prefix + '.' + k : k;
          if (v === null || typeof v !== 'object') rows.push([nm, String(v)]);
          else if (Array.isArray(v)) rows.push([nm, '[' + v.length + ' 项]']);
          else if (depth < 2) walk(v, nm, depth + 1);
          else rows.push([nm, '{…}']);
        });
      };
      walk(d, '', 0);
      return rows;
    };
    const advRow = (text, on, onClick) => h('button', {
      key: text, type: 'button', className: 'cog-row', onClick, 'aria-label': text,
      style: { textAlign: 'left', font: 'inherit', cursor: 'pointer', padding: '6px 9px', borderRadius: RD.control,
        border: 'none', borderLeft: '3px solid ' + (on ? C.brand : 'transparent'),
        background: on ? 'color-mix(in srgb, ' + C.brand + ' 12%, transparent)' : 'transparent',
        color: on ? C.label : C.label2, fontSize: TY.sm },
    }, text);
    const advNav = h('div', { style: { width: '34%', minWidth: 150, maxHeight: '66vh', overflowY: 'auto', border: '1px solid ' + C.border1, borderRadius: RD.card, padding: SP.xs } },
      ADV.map(([gn, arr]) => h('div', { key: 'ag-' + gn, style: { display: 'flex', flexDirection: 'column', gap: 1, marginBottom: 4 } },
        h('div', { style: { fontSize: 10, color: C.label2, opacity: 0.55, padding: '4px 8px 2px' } }, gn),
        arr.map(([nm, p]) => advRow(nm, p === advCur[2], () => setAdvSel(p))))));
    const advKv = (d) => {
      const rows = diagRows(d).slice(0, 60);
      return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 3 } },
        rows.map(([k, v], i3) => h('div', {
          key: 'd' + i3,
          style: { display: 'flex', gap: 8, fontSize: TY.xs, lineHeight: '17px', paddingBottom: 2,
            borderBottom: i3 === 0 ? 'none' : '1px solid color-mix(in srgb, ' + C.border1 + ' 55%, transparent)' },
        },
          h('span', { style: { width: '46%', minWidth: 0, color: C.label2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }, title: k }, k),
          h('span', { style: { flex: '1 1 auto', minWidth: 0, color: C.label, wordBreak: 'break-all' } }, v))));
    };
    const advDetail = advErr ? Empty('读取失败：' + advErr)
      : advData === null ? Empty('载入中…')
        : h('div', { style: { display: 'flex', flexDirection: 'column', gap: SP.sm } },
          Card(advKv(advData)),
          h('details', null,
            h('summary', { style: { cursor: 'pointer', fontSize: TY.xs, color: C.label2, padding: '4px 0' } }, '原始 JSON'),
            h('pre', { style: { margin: 0, padding: SP.sm, borderRadius: RD.control, border: '1px solid ' + C.border1, background: C.layer2, color: C.label, fontSize: 10, lineHeight: '15px', whiteSpace: 'pre-wrap', wordBreak: 'break-all', maxHeight: '30vh', overflow: 'auto' } },
              JSON.stringify(advData, null, 2))));
    const advHead = h('div', { style: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' } },
      h('div', { style: { fontSize: TY.md, fontWeight: 600, color: C.label } }, advCur[1]),
      h('span', { style: { fontSize: TY.xs, color: C.label2 } }, advCur[2]),
      miniBtn('刷新', () => setAdvTick((v) => v + 1)));
    const advMain = h('div', { style: { flex: '1 1 auto', minWidth: 0, maxHeight: '66vh', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: SP.sm } }, advHead, advDetail);
    const advancedPage = h('div', { style: { display: 'flex', flexDirection: 'column', gap: SP.sm } },
      SectionTitle('高级 · 只读诊断', '引擎内部状态，只读，不改任何东西'),
      h('div', { style: { display: 'flex', gap: SP.md, alignItems: 'flex-start' } }, advNav, advMain));
    // ── 技能页（S2：索引 + 人工审查）──
    //
    // 依据 [src-95]：外部 skill 不能自动信任，官方规范自带人工审查清单。
    // 依据 [src-96]：只按关键词跨域匹配会负迁移，所以这里把「冲突」显式提示出来。
    const skillItems = sk && Array.isArray(sk.items) ? sk.items : [];
    const skillStats = (sk && sk.stats) || {};
    const SKSRC = { plugin: '插件自有', imported: '导入' };
    const skillDot = (r) => (r === 'approved' ? C.ok : r === 'pending' ? C.warn : C.err);
    const skillReview = (id, action) => {
      postAction('/cognition-engine/skill-review?id=' + encodeURIComponent(id) + '&action=' + action,
        action === 'approve' ? '已通过' : action === 'reject' ? '已否决' : '已删除')
        .then(() => setTimeout(reloadSkills, 300));
    };
    const skillDetail = (x) => Card(h('div', { style: { display: 'flex', flexDirection: 'column', gap: 8 } },
      h('div', { style: { fontSize: TY.md, fontWeight: 600, color: C.label, wordBreak: 'break-word' } }, x.name || '（未命名）'),
      h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: SP.sm, alignItems: 'center', fontSize: TY.xs, color: C.label2 } },
        Badge(SKSRC[x.source] || x.source, x.source === 'plugin' ? C.brand : C.border2),
        Badge(x.review === 'approved' ? '已通过' : x.review === 'pending' ? '待审查' : '已否决', skillDot(x.review)),
        h('span', null, x.steps + ' 步'),
        x.pulls !== undefined ? h('span', { style: { opacity: 0.7 } }, '使用 ' + x.pulls + ' 次') : null,
        x.successRate !== undefined ? h('span', { style: { opacity: 0.7 } }, '成功率 ' + Math.round(x.successRate * 100) + '%') : null),
      x.description ? h('div', { style: { fontSize: TY.sm, color: C.label, lineHeight: '20px', wordBreak: 'break-word' } }, x.description) : null,
      x.origin ? h('div', { style: { display: 'flex', gap: SP.sm, alignItems: 'center', fontSize: TY.xs, flexWrap: 'wrap' } },
        h('span', { style: { color: C.label2, opacity: 0.6 } }, '来源：'),
        h('a', { href: 'https://www.skills.sh/' + x.origin, target: '_blank', rel: 'noreferrer noopener', style: { color: C.brand, textDecoration: 'underline' } }, 'skills.sh ↗'),
        h('a', { href: 'https://github.com/' + String(x.origin).split('/').slice(0, 2).join('/'), target: '_blank', rel: 'noreferrer noopener', style: { color: C.brand, opacity: 0.85, textDecoration: 'underline' } }, 'GitHub ↗')) : null,
      x.conflictsWith ? h('div', { style: { fontSize: TY.xs, color: C.warn } }, '⚠ 与已有技能 ' + x.conflictsWith + ' 同名或同职责，通过前先确认是否重复') : null,
      x.note ? h('div', { style: { fontSize: TY.xs, color: C.label2, opacity: 0.75 } }, x.note) : null,
      x.source === 'imported'
        ? h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 2 } },
          x.review !== 'approved' ? toneBtn('审查通过', () => skillReview(x.id, 'approve'), C.ok) : null,
          x.review !== 'rejected' ? toneBtn('否决', () => skillReview(x.id, 'reject'), C.warn) : null,
          danger('删除候选', 'skill:' + x.id, () => skillReview(x.id, 'delete')))
        : h('div', { style: { fontSize: TY.xs, color: C.label2, opacity: 0.7 } }, '插件自有技能从成功轨迹蒸馏而来，不走导入审查。')));
    const skillImportBox = h('div', { style: { display: 'flex', flexDirection: 'column', gap: 6 } },
      h('details', null,
        h('summary', { style: { cursor: 'pointer', fontSize: TY.xs, color: C.label2 } }, '＋ 导入外部 SKILL.md'),
        h('div', { style: { display: 'flex', flexDirection: 'column', gap: 6, marginTop: 6 } },
          h('textarea', { id: 'skill-md-in', rows: 6, placeholder: '粘贴 SKILL.md 全文（--- 包住的 frontmatter + 正文）',
            style: { width: '100%', boxSizing: 'border-box', font: 'inherit', fontSize: TY.xs, padding: 8, borderRadius: RD.control, border: '1px solid ' + C.border2, background: 'transparent', color: C.label, resize: 'vertical' } }),
          h('div', { style: { display: 'flex', gap: 6, alignItems: 'center' } },
            miniBtn('解析并加入待审', () => {
              const el = document.getElementById('skill-md-in');
              const txt = el ? el.value : '';
              if (txt.trim().length < 20) { showToast('内容太短', true); return; }
              fetchT('/cognition-engine/skill-import', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: txt }) })
                .then((r) => r.json().catch(() => ({})))
                .then((d) => {
                  if (d && d.ok) { showToast('已加入待审：' + (d.manifest && d.manifest.name ? d.manifest.name : d.id)); if (el) el.value = ''; setTimeout(reloadSkills, 300); }
                  else showToast('导入失败：' + String((d && d.error) || '未知'), true);
                })
                .catch(() => showToast('导入请求失败', true));
            }),
            h('span', { style: { fontSize: TY.xs, color: C.label2, opacity: 0.7 } }, '导入后是「待审查」，不会自动启用')))));
    // ── 技能：联网检索框（skills.sh）──
    //
    // 依据 [src-94]：skills.sh 已有 160 万 skill —— 所以这里只做「找到它」，
    // 不做批量下载；拿到的一律进 pending（[src-95] 人工审查清单）。
    const searchBox = h('div', { style: { display: 'flex', flexDirection: 'column', gap: 6 } },
      h('div', { style: { display: 'flex', gap: 6, alignItems: 'center' } },
        h('input', { id: 'skill-q', placeholder: '联网检索 skills.sh（如 design / react / sql）',
          onKeyDown: (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); const b = document.getElementById('skill-search-btn'); if (b) b.click(); } },
          style: { flex: 1, boxSizing: 'border-box', font: 'inherit', fontSize: TY.sm, padding: '6px 10px', borderRadius: RD.control, border: '1px solid ' + C.border2, background: 'transparent', color: C.label } }),
        h('button', {
          id: 'skill-search-btn', type: 'button',
          onClick: () => {
            const el = document.getElementById('skill-q');
            const q = el ? el.value.trim() : '';
            if (q.length < 2) { showToast('关键词至少 2 个字符', true); return; }
            setSkillHits(null);
            fetchT('/cognition-engine/skill-search?q=' + encodeURIComponent(q))
              .then((r) => r.json().catch(() => ({})))
              .then((d) => {
                if (d && Array.isArray(d.items)) { setSkillHits(d.items); setSkillQ(q); }
                else showToast('检索失败：' + String((d && d.error) || '未知'), true);
              })
              .catch(() => showToast('检索请求失败', true));
          },
          style: { font: 'inherit', fontSize: TY.sm, padding: '6px 12px', borderRadius: RD.control, cursor: 'pointer',
            border: '1px solid ' + C.brand, background: 'color-mix(in srgb, ' + C.brand + ' 14%, transparent)', color: C.label, fontWeight: 500 },
        }, '检索')),
      skillErr2 ? h('div', { style: { fontSize: TY.xs, color: C.err } }, skillErr2) : null,
      skillHits === null ? null
        : skillHits.length === 0 ? h('div', { style: { fontSize: TY.xs, color: C.label2 } }, '没有命中「' + skillQ + '」。')
          : h('div', { style: { display: 'flex', flexDirection: 'column', gap: 1, border: '1px solid ' + C.border1, borderRadius: RD.card, padding: SP.xs, maxHeight: '50vh', overflowY: 'auto' } },
            h('div', { key: 'hitcount', style: { fontSize: TY.xs, color: C.label2, padding: '2px 4px 5px' } }, '共 ' + skillHits.length + ' 条（skills.sh 单次上限 100）· 前 ' + Math.min(12, skillHits.length) + ' 条带简介'),
            skillHits.map((it) => h('div', { key: it.id, style: { display: 'flex', alignItems: 'flex-start', gap: 8, padding: '6px 8px', fontSize: TY.xs, borderBottom: '1px solid color-mix(in srgb, ' + C.border1 + ' 45%, transparent)' } },
              h('div', { style: { flex: '1 1 auto', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 } },
                h('a', {
                  href: 'https://www.skills.sh/' + it.id, target: '_blank', rel: 'noreferrer noopener', title: '在 skills.sh 打开：' + it.id,
                  style: { color: C.label, fontWeight: 500, textDecoration: 'none', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
                }, (it.name || it.skillId) + ' ↗'),
                it.description ? h('span', { style: { color: C.label2, opacity: 0.78, lineHeight: '16px', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' } }, it.description) : null,
                h('div', { style: { display: 'flex', gap: SP.sm, alignItems: 'center', flexWrap: 'wrap', fontSize: TY.xs } },
                  h('a', {
                    href: 'https://github.com/' + String(it.source || ''), target: '_blank', rel: 'noreferrer noopener', title: '源仓库：' + it.source,
                    style: { color: C.brand, opacity: 0.85, textDecoration: 'underline' },
                  }, String(it.source || '（无源）')),
                  h('span', { style: { color: C.label2, opacity: 0.5 } }, '技能页 ↗'))),
              h('span', { style: { color: C.label2, flexShrink: 0, fontVariantNumeric: 'tabular-nums', paddingTop: 1 } }, Math.round(it.installs / 1000) + 'k'),
              miniBtn('抓取并待审', () => {
                fetchT('/cognition-engine/skill-fetch?id=' + encodeURIComponent(it.id))
                  .then((r) => r.json().catch(() => ({})))
                  .then((d) => {
                    if (d && d.ok) { showToast('已加入待审：' + String((d.manifest && d.manifest.name) || d.id)); setTimeout(reloadSkills, 300); }
                    else showToast('抓取失败：' + String((d && d.error) || '未知'), true);
                  })
                  .catch(() => showToast('抓取请求失败', true));
              })))));
    const skillsPage = skillErr ? h('div', { style: { display: 'flex', flexDirection: 'column' } }, SectionTitle('技能'), Empty('读取 /skill-index 失败：' + skillErr))
      : sk === null ? h('div', { style: { display: 'flex', flexDirection: 'column' } }, SectionTitle('技能'), Empty('载入中…'))
        : h('div', { style: { display: 'flex', flexDirection: 'column', gap: SP.sm } },
          mdPage('skills', '技能', '已通过 ' + String(skillStats.approved || 0) + ' · 待审 ' + String(skillStats.pending || 0), skillItems,
            (x) => x.id, (x) => x.name, (x) => [SKSRC[x.source] || x.source, x.steps + ' 步'], (x) => skillDetail(x),
            '还没有技能。插件会从成功轨迹里蒸馏，外部技能可手工导入。', (x) => skillDot(x.review)),
          searchBox,
          skillImportBox);
    const content = tab === 'injection' ? injectionPage
      : tab === 'memories' ? memoriesPage
      : tab === 'playbook' ? pbPage
      : tab === 'episodes' ? episodesPage
      : tab === 'inbox' ? inboxPage
      : tab === 'settings' ? settingsPage
      : tab === 'roam' ? roamPage
      : tab === 'observe' ? observePage
      : tab === 'learning' ? learningPage
      : tab === 'upgrade' ? upgPage
      : tab === 'sediment' ? sedimentPage
      : tab === 'persona' ? personaPage
      : tab === 'advanced' ? advancedPage
      : tab === 'skills' ? skillsPage
      : placeholder;





    // L1 重排：左竖 rail + 右内容（响应式，窄屏 rail 收窄）
    const rail = h('div', { style: { display: 'flex', flexDirection: 'column', gap: 2, padding: '8px 8px',
      borderRight: '1px solid ' + C.border1, minWidth: 132, flexShrink: 0, overflowY: 'auto' } },
      GROUPS.map(([gn, members]) => h('div', { key: 'g-' + gn, style: { display: 'flex', flexDirection: 'column', gap: 1, marginBottom: 6 } },
        members.length > 1 ? h('div', { style: { fontSize: 10, color: C.label2, opacity: 0.55, padding: '4px 10px 2px', letterSpacing: '0.05em' } }, gn) : null,
        members.map(([k, lb2]) => h('button', {
          key: k, type: 'button', onClick: () => setTab(k), 'aria-label': lb2,
          style: { display: 'flex', alignItems: 'center', font: 'inherit', fontSize: TY.sm, padding: '7px 10px', borderRadius: RD.control, cursor: 'pointer', textAlign: 'left',
            border: 'none', borderLeft: '3px solid ' + (tab === k ? C.brand : 'transparent'),
            background: tab === k ? 'color-mix(in srgb, ' + C.brand + ' 12%, transparent)' : 'transparent',
            color: tab === k ? C.label : C.label2, fontWeight: tab === k ? 600 : 400 },
        }, lb2)))));

    return h('div', {
      className: 'cog-ui',
      style: { display: 'flex', flexDirection: 'column', flex: '1 1 auto', minHeight: 0, width: '100%',
        boxSizing: 'border-box', color: C.label2, fontSize: TY.sm, overflow: 'hidden' },
    },
      h('div', { style: { display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: SP.sm, padding: '12px 16px 10px', borderBottom: '1px solid ' + C.border1 } },
        h('div', { style: { fontSize: TY.xl, fontWeight: 700, color: C.label } }, '认知引擎'),
        h('div', { style: { fontSize: 10, color: C.label2, fontVariantNumeric: 'tabular-nums' } }, 'R4 · ' + CLIENT_BUILD)),
      toast.text ? h('div', { role: 'status', style: { display: 'flex', alignItems: 'center', gap: 8, padding: '7px 16px', fontSize: TY.sm,
        borderBottom: '1px solid ' + C.border1,
        background: 'color-mix(in srgb, ' + (toast.bad ? C.err : C.ok) + ' 12%, transparent)',
        color: C.label } },
        h('span', { style: { flex: '1 1 auto', wordBreak: 'break-word' } }, toast.text),
        miniBtn('知道了', () => setToast({ text: '', bad: false }))) : null,
      h('div', { style: { display: 'flex', flex: '1 1 auto', minHeight: 0, width: '100%' } },
        rail,
        h('div', { id: 'cog-content', style: { flex: '1 1 auto', minWidth: 0, minHeight: 0, overflowY: 'auto', padding: SP.lg + 'px ' + SP.lg + 'px' } }, content)),
    );
  }
  return Panel;
}

    return {
      inject: ['slots'],
      apply(ctx) {
        // 降级：手机端或精简渲染层可能没有 slots 服务，此时不显示状态条，但不影响插件其他功能
        if (!ctx || !ctx.slots || typeof ctx.slots.register !== 'function') {
          return;
        }
        // 输入框上方的浮层入口已移除：东西太多反而挡视线，
        // 认知引擎统一走侧边栏一级面板（下方注册）。工具与记忆功能完全不受影响。


        // L6 对话区「认知会话」轻条：挂在输入框上方 dock（id 自取，不与 todo/goal/queue 冲突）
        try {
          const CogDock = createCognitionDock(ctx);
          ctx.slots.inject('conversation.input.dock', () => [
            ctx.slots.register({ name: 'conversation.input.dock', id: 'cognition', order: 15, label: () => '认知' }, CogDock),
          ]);
        } catch (error) {
          if (ctx.logger && typeof ctx.logger.warn === 'function') ctx.logger.warn('cognition-engine: 对话区轻条注册失败');
        }

        // 认知引擎面板（2026-12-06 起是唯一入口；旧面板已撤）。
        try {
          const NextPanel = createNextPanel(ctx);
          const NextIcon = (props) =>
            h('svg', { width: (props && props.size) || 16, height: (props && props.size) || 16, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true, style: { display: 'block' } },
              h('rect', { x: 2, y: 3, width: 12, height: 10, rx: 2, stroke: 'currentColor', strokeWidth: 1.4 }),
              h('path', { d: 'M2 6.5h12', stroke: 'currentColor', strokeWidth: 1.2 }));
          ctx.slots.inject('main', () => [
            ctx.slots.register({ name: 'main', key: 'cognition-engine', label: () => '认知引擎' }, NextPanel),
          ]);
          ctx.slots.inject('sidebar.panellist', () => [
            ctx.slots.register({ name: 'sidebar.panellist', id: 'cognition-engine', order: 30, label: () => '认知引擎' }, NextIcon),
          ]);
        } catch (error) {
          if (ctx.logger && typeof ctx.logger.warn === 'function') ctx.logger.warn('cognition-engine: 新版面板注册失败');
        }

        // 设置里的人格页签已移除：人格就在侧边栏面板的「人格」页签里，
        // 两处入口只会让人困惑「改哪边生效」。设置页保持干净。
      },
    };
  },
});
