// ==UserScript==
// @name         延河课堂 录播课堂优化：修复移动端课程名 · 隐藏大物实验 · 自动点击登录 · 顶栏按钮去重
// @namespace    aita-yanhekt-enhancer
// @version      1.5.0
// @description  「我的课程」隐藏「大学物理实验」系列课程（可在页面上一键临时显示）；修复手机上课程名称被挤成 0 宽、完全看不见的问题；隐藏无信息量的课程封面与容易误触的「退选课程」按钮；登录页自动选择「北京理工大学」并点击登录；学习空间「最近学习 · 查看更多」直接打开全部课程；修复手机端课程列表只占半屏；去掉侧边栏无用的「锁」并把折叠按钮做成整条底栏；顶部导航（portal 与学习空间两处）只留「学习空间 / 新乐学 / 新樂學」三个入口，首页改为点左上角 logo。
// @match        https://aita.yanhekt.cn/*
// @run-at       document-idle
// @grant        none
// ==/UserScript==

(function () {
  'use strict';

  const CONFIG = {
    // 我的课程：隐藏指定关键字课程
    hide: {
      enabled: true,
      // 课程名包含任一关键字即隐藏（"大学物理实验"/"大学物理实验Ⅰ"/"大学物理实验 Ⅱ" 都会命中）
      keywords: ['大学物理实验'],
      // 在「全部课程（N）」旁边显示隐藏数量，并提供临时「显示」按钮
      notice: true,
      // 整页课程都被隐藏时（本站前几页全是实验课）自动跳到下一个有内容的页
      autoSkipEmptyPage: true,
      maxAutoSkip: 10,
    },
    // 我的课程：窄屏布局修复
    mobile: {
      enabled: true,
      // 站点 Element UI 的 xs 断点
      breakpoint: 767,
      // 封面在手机上的高度
      coverHeight: 150,
    },
    // 课程封面：站点用的都是同一张占位图，没有有效信息，直接去掉
    covers: {
      enabled: true,
    },
    // 退选课程按钮紧挨着「开始学习」，很容易误触，直接隐藏
    dropCourse: {
      enabled: true,
    },
    // 顶部导航：只留「学习空间 / 新乐学 / 新樂學」，首页交给左上角 logo
    nav: {
      enabled: true,
      // 只留这几个入口（重命名之后的标题），其余一律收掉
      keep: ['学习空间', '新乐学', '新樂學'],
      // 站点后台原文 -> 想显示的文字
      rename: { '教学管理（新乐学）': '新乐学', '首页': '新樂學' },
      // 改造过的入口点开去哪（站点把「首页」指向 /portal，这里换成 zy-cdc 新前端）
      repoint: { '新樂學': 'https://zy-cdc.bit.edu.cn/' },
      // 点左上角 logo 回首页
      logoHome: true,
    },
    // 登录页：自动选择学校并点击登录，省掉每次两道手工操作
    autoLogin: {
      enabled: true,
      // 要自动选择的学校（只认这一所，其它学校保持原样）
      school: '北京理工大学',
      // 学校列表接口还没回来时站点会用这个短名兜底
      schoolAliases: ['北京理工'],
      // 选中学校后等 React 重渲染再点登录的间隔
      submitDelay: 250,
      // 点过登录后短时间内不再重复（防止 CAS 回跳导致死循环）
      guardMs: 10 * 1000,
    },
  };

  /* ============ 顶部导航：只留 学习空间 / 新乐学 / 新樂學，首页交给 logo ============ */

  // 两套顶栏，规则一样、DOM 不一样：
  //   /portal/*       .nav-container > .header-btn：纯 div，地址在 Vue 的 onClick 里
  //                   算好再 window.open（DOM 没 href），标题是 Vue 的文本节点
  //   /workbenchAi?…  .first-menu > a.menu-left：真链接，改 href 就行
  // 站点两处都把「教学空间」「学习空间」配到 /workbenchAi；这里只留「学习空间」一个，
  // 腾出来的「首页」按钮改造成 zy-cdc 的入口（首页改成点左上角 logo）。
  const NAV_ITEM = '.nav-container .header-btn, a.menu-left, .el-dropdown-menu__item';
  const NAV_TAG = 'data-zy-aita-nav';
  const NAV_LOGO = '.header-top .logo, .header-title, img[alt="logo"]';

  // 标题可能是直接文本节点，也可能包在 ul/span 里（「更多」下拉项）
  function navText(el) {
    for (const h of [el, ...el.querySelectorAll('ul, span')]) {
      const n = [...h.childNodes].find((c) => c.nodeType === 3 && c.textContent.trim());
      if (n) return n;
    }
    return null;
  }

  function applyNav() {
    const cfg = CONFIG.nav;
    for (const el of document.querySelectorAll(NAV_ITEM)) {
      const text = navText(el);
      if (!text) continue;
      const label = text.textContent.trim();
      if (cfg.rename[label]) text.textContent = cfg.rename[label];
      // 改名之后再查：repoint 针对的是改完之后的标题
      const url = cfg.repoint[text.textContent.trim()];
      if (url) {
        el.setAttribute(NAV_TAG, url);
        el.title = url;
        if (el.tagName === 'A') el.href = url; // 学习空间那套顶栏是真链接
      }
      el.style.display = cfg.keep.includes(text.textContent.trim()) ? '' : 'none';
    }
  }

  // 改造过的入口要挡掉站点自带的跳转；左上角 logo 回首页（站点自己没绑）
  function onNavClick(event) {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const hit = target.closest(`[${NAV_TAG}]`);
    if (hit) {
      event.preventDefault();
      event.stopImmediatePropagation();
      window.open(hit.getAttribute(NAV_TAG), '_blank');
    } else if (CONFIG.nav.logoHome && target.closest(NAV_LOGO)) {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (location.pathname === '/portal/' && /^#\/?$/.test(location.hash)) window.scrollTo(0, 0);
      else location.href = `${location.origin}/portal/#/`;
    }
  }

  function initNav() {
    if (!CONFIG.nav.enabled) return;

    // logo 现在能点了，鼠标移上去要变手型（站点自己没设）
    const style = document.createElement('style');
    style.textContent = `${NAV_LOGO} { cursor: pointer !important; }`;
    document.head.appendChild(style);

    document.addEventListener('click', onNavClick, true);
    // 滚动时站点会整个重建 header，重建后标题和隐藏都会还原，每轮补一遍
    new MutationObserver(applyNav).observe(document.documentElement, { childList: true, subtree: true });
    applyNav();
  }

  /* ============ 0. 教育外壳：手机上右侧内容区铺满可视高度 ============ */

  // 外壳布局：html/body/#app/.layoutContent 一路 height:100%，article 再
  // calc(100% - 60px) 让出顶部导航。它的内容宽 820px（左菜单 200 + iframe 620），
  // 手机上会被整体缩小到约 0.48 倍，此时「可视区」在 CSS 像素里比 100% 高得多，
  // 于是 article 只占上半屏、下面一大片空白。
  // 这里在「页面确实被缩小」时，改用 visualViewport 的高度来定 article 的高度。
  function initEducationShell() {
    if (document.getElementById('zy-aita-shell-style')) return;
    const style = document.createElement('style');
    style.id = 'zy-aita-shell-style';
    style.textContent = `
.layoutContent > article {
  height: calc(var(--zy-aita-vh, 100%) - 60px) !important;
  min-height: 0 !important;
}
.mainView,
.mainViewContainer { height: 100% !important; min-height: 0 !important; }
#inlineFrameExample { display: block !important; height: 100% !important; }

/* 侧边栏：撑满整栏高度，内部改为纵向流式，让折叠按钮紧跟菜单。
   站点原本用 #firstMenu{height:calc(100% - 50px)} 把菜单撑满整栏，
   整栏被拉高后菜单和折叠按钮之间会空出上千像素，按钮被推到页面最底部。 */
.layoutContent > article > .el-aside {
  height: 100% !important;
  position: relative !important;
  display: flex !important;
  flex-direction: column !important;
}
#firstMenu {
  height: auto !important;
  flex: 0 1 auto !important;
  min-height: 0 !important;
}

/* 底栏：右侧那个「锁」点了会把折叠功能锁死（lockAside 之后 setAsideFold 直接 return），
   留着只有误触风险，去掉；折叠箭头则铺满整条底栏，手机上点哪儿都能折叠。 */
.asideCollapse .lock { display: none !important; }
.asideCollapse {
  position: relative !important;
  top: auto !important;
  bottom: auto !important;
  left: auto !important;
  right: auto !important;
  width: 100% !important;
  flex: 0 0 auto !important;
  box-sizing: border-box !important;
  padding: 0 !important;
  justify-content: center !important;
}
.asideCollapse .fold {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  -webkit-tap-highlight-color: rgba(0, 0, 0, .06);
}`;
    (document.head || document.documentElement).appendChild(style);

    const sync = () => {
      const vv = window.visualViewport;
      // 只有被整体缩小时才接管；正常 1:1 显示保持站点原样
      const zoomed = !!vv && vv.scale < 0.99;
      document.documentElement.style.setProperty(
        '--zy-aita-vh',
        zoomed ? `${Math.round(vv.height)}px` : ''
      );
    };
    sync();
    window.visualViewport?.addEventListener('resize', sync);
    window.addEventListener('resize', sync);
  }

  if (/^\/education\//.test(location.pathname)) {
    initEducationShell();
    return;
  }

  /* ============ 0. 学习空间：最近学习的「查看更多」改为全部课程 ============ */

  // 学习空间首页的「我的课程」卡片有两个 tab：最近学习 / 全部课程，右上角共用一个「查看更多」。
  // 站点原本按当前 tab 决定去哪：
  //   最近学习 -> /personal/#/myStudy/learnRecord?hideHead=true （又是一个最近的课程列表，冗余）
  //   全部课程 -> /education/?tenant_code=… #/home?menu_code=C-xswdkc,-1 （我的课程列表）
  // 但最近学习的课程在卡片上已经能直接看到，所以「查看更多」统一去全部课程列表。

  // 站点把租户 id 写在 window.CONFIG 里，未加载完时退到 localStorage / URL 上
  function tenantId() {
    const cfg = window.CONFIG || {};
    let tenant = cfg.TENANT_ID;
    if (!tenant) {
      try {
        tenant = localStorage.getItem('tenant_id');
      } catch (e) {
        tenant = null;
      }
    }
    if (!tenant) {
      const m = location.search.match(/[?&]tenant_code=(\d+)/);
      tenant = m ? m[1] : '';
    }
    return tenant || '';
  }

  function educationCoursesUrl() {
    const cfg = window.CONFIG || {};
    const domain = cfg.EDUCATION_DOMAIN || 'aita.yanhekt.cn/education';
    const tenant = tenantId();
    const query = tenant ? `?tenant_code=${encodeURIComponent(tenant)}` : '';
    return `${location.protocol}//${domain}/${query}#/home?menu_code=C-xswdkc,-1`;
  }

  let moreCourseGuardAt = 0;

  function onSeeMoreCourseClick(event) {
    const more = event.target instanceof Element ? event.target.closest('.more-course') : null;
    if (!more) return;

    // 只在「最近学习」tab 上改写；「全部课程」保持站点原行为
    const wrap = more.closest('.my-course-wrapper');
    const active = wrap && wrap.querySelector('.el-tabs__item.is-active');
    if (!active || active.textContent.trim() !== '最近学习') return;

    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();

    const now = Date.now();
    if (now - moreCourseGuardAt < 1000) return;
    moreCourseGuardAt = now;

    window.open(educationCoursesUrl(), '_blank');
  }

  function initWorkbench() {
    document.addEventListener('click', onSeeMoreCourseClick, true);
  }

  if (/^\/workbenchAi/.test(location.pathname)) {
    initWorkbench();
    initNav();
    return;
  }

  /* ===================== 0. 登录页：自动选校 + 登录 ===================== */

  // 从「首页 / 教学空间 / 学习空间」等入口进来时，站点总会先跳到一个登录页，
  // 要求手工选学校再点登录（本校走 CAS 单点，选完学校登录按钮就不再要账号密码）。
  // 这里直接把这步代劳。
  const LOGIN_GUARD_KEY = 'zy-aita:auto-login';

  function loginGuardState() {
    try {
      return JSON.parse(sessionStorage.getItem(LOGIN_GUARD_KEY) || 'null') || { at: 0, count: 0, win: 0 };
    } catch (e) {
      return { at: 0, count: 0, win: 0 };
    }
  }

  function loginBlocked() {
    const g = loginGuardState();
    const now = Date.now();
    // 刚点过：防止 CAS 往返时立刻重复提交
    if (now - g.at < CONFIG.autoLogin.guardMs) return true;
    // 一分钟内已经自动提交过两次：多半是认证失败在来回跳，交回用户处理
    if (now - g.win < 60 * 1000 && g.count >= 2) return true;
    return false;
  }

  function markLoginSubmitted() {
    const g = loginGuardState();
    const now = Date.now();
    const sameWindow = now - g.win < 60 * 1000;
    const next = {
      at: now,
      win: sameWindow ? g.win : now,
      count: sameWindow ? g.count + 1 : 1,
    };
    try {
      sessionStorage.setItem(LOGIN_GUARD_KEY, JSON.stringify(next));
    } catch (e) {
      /* 存不了就只在内存里生效 */
    }
  }

  function schoolOption() {
    const options = [...document.querySelectorAll('.custom-select-option')];
    const names = [CONFIG.autoLogin.school, ...CONFIG.autoLogin.schoolAliases];
    for (const name of names) {
      // 必须完全相等：列表里还有「北京理工大学研究生院」这种相近项
      const hit = options.find((o) => o.textContent.trim() === name);
      if (hit) return hit;
    }
    return null;
  }

  function selectedSchool() {
    const label = document.querySelector('.custom-select-trigger .selected');
    return label ? label.textContent.trim() : '';
  }

  function loginForm() {
    return document.querySelector('.component-form');
  }

  function submitLogin(form) {
    // 本校是 CAS 单点，选完学校后表单里只剩一个「登录」按钮。
    // 如果还留着账号/密码输入框（说明是别的学校或列表 id 变了），
    // 就不要替用户提交空表单。
    if (form.querySelector('input[name="account"], input[name="password"]')) return false;
    const button = [...form.querySelectorAll('button')].find((b) => b.textContent.trim() === '登录');
    if (!button || button.disabled) return false;
    markLoginSubmitted();
    button.click();
    return true;
  }

  function submitWhenReady(attempt = 0) {
    const form = loginForm();
    if (form && submitLogin(form)) return;
    if (attempt >= 6) return;
    setTimeout(() => submitWhenReady(attempt + 1), 200);
  }

  function tryAutoLogin() {
    if (!CONFIG.autoLogin.enabled || loginBlocked()) return true;

    const form = loginForm();
    if (!form) return false;

    if (!selectedSchool()) {
      const option = schoolOption();
      if (!option) return false;
      option.click();
      // 选校后表单会重渲染，稍等再点登录
      setTimeout(() => submitWhenReady(), CONFIG.autoLogin.submitDelay);
      return true;
    }

    // 已经选中了别的学校：不要替用户做决定
    if (selectedSchool() !== CONFIG.autoLogin.school) return true;

    submitWhenReady();
    return true;
  }

  function initAutoLogin() {
    if (tryAutoLogin()) return;
    // 学校列表是异步拉的，DOM 变化后再试
    const observer = new MutationObserver(() => {
      if (tryAutoLogin()) observer.disconnect();
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });
    setTimeout(() => observer.disconnect(), 15000);
  }

  if (/^\/yjlogin\//.test(location.pathname)) {
    initAutoLogin();
    return;
  }

  const HIDE_CLASS = 'zy-aita-hidden';
  const DROP_CLASS = 'zy-aita-drop';
  const REVEAL_KEY = 'zy-aita:reveal-hidden';

  // 课程封面统一是一张占位图；去掉后把腾出的空间还给文字。
  // 注意两种卡片的高度都是被封面撑起来的，隐藏封面时必须一起把高度收掉，
  // 否则会留下大片空白。
  const COVER_CSS = !CONFIG.covers.enabled
    ? ''
    : `
.my-course-wrapper .cover-img,
.my-course-wrapper .my-course-list > .courseInfo .courseImg {
  display: none !important;
}
.my-course-wrapper .lastest-study-content { height: auto !important; }
.my-course-wrapper .lastest-study-content .course-item-wrapper { height: auto !important; }
.my-course-wrapper .lastest-study-content .course-item-wrapper .info {
  height: auto !important;
  min-height: 0 !important;
}
/* 末尾那个 300x280 的空白占位块只在有封面时才有意义 */
.my-course-wrapper .lastest-study-content .course-item-empty { display: none !important; }
.my-course-wrapper .my-course-list > .courseInfo { height: auto !important; }
.my-course-wrapper .my-course-list > .courseInfo > .courseLeft { height: auto !important; }
.my-course-wrapper .my-course-list > .courseInfo .courseDesc {
  width: 100% !important;
  height: auto !important;
  padding-left: 0 !important;
}
`;

  // ---------------------------------------------------------------- utils

  let revealed = false;
  try {
    revealed = sessionStorage.getItem(REVEAL_KEY) === '1';
  } catch (e) {
    revealed = false;
  }

  function setRevealed(value) {
    revealed = value;
    try {
      sessionStorage.setItem(REVEAL_KEY, value ? '1' : '0');
    } catch (e) {
      /* 存不了就只在内存里生效 */
    }
  }

  function injectStyle() {
    if (document.getElementById('zy-aita-style')) return;
    const style = document.createElement('style');
    style.id = 'zy-aita-style';
    style.textContent = `
.${HIDE_CLASS} { display: none !important; }
.${DROP_CLASS} { display: none !important; }

.zy-aita-notice {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  margin-left: 12px;
  font-size: 13px;
  line-height: 20px;
  color: rgba(0, 0, 0, .45);
  vertical-align: middle;
}
.zy-aita-toggle {
  padding: 0 10px;
  border: 1px solid #dcdfe6;
  border-radius: 4px;
  background: #fff;
  color: #409eff;
  font: inherit;
  font-size: 12px;
  line-height: 20px;
  cursor: pointer;
}
.zy-aita-toggle:hover { border-color: #c6e2ff; background: #ecf5ff; }
.zy-aita-toggle:focus-visible { outline: 2px solid #409eff; outline-offset: 1px; }

${COVER_CSS}

@media (max-width: ${CONFIG.mobile.breakpoint}px) {
  /* 站点把课程卡写成了「封面 300px + 描述 calc(100% - 300px)」的桌面布局，
     窄屏下描述宽度算成负数，课程名被压成 0 宽，等于看不见。这里改成垂直排列。 */
  .my-course-list > .courseInfo {
    height: auto !important;
    padding: 16px 0 !important;
  }
  .my-course-list > .courseInfo > .courseLeft {
    width: 100% !important;
    height: auto !important;
    flex-direction: column;
  }
  .my-course-list > .courseInfo .courseImg {
    width: 100% !important;
    height: ${CONFIG.mobile.coverHeight}px !important;
    flex: 0 0 auto !important;
  }
  .my-course-list > .courseInfo .courseDesc {
    width: 100% !important;
    height: auto !important;
    padding: 12px 0 0 !important;
    box-sizing: border-box;
  }
  /* 按钮原本绝对定位在右下角，会浮在封面上 */
  .my-course-list > .courseInfo .courseRight {
    position: static !important;
    justify-content: flex-end;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 12px;
  }
  .my-course-list > .courseInfo .courseRight > .el-button { margin: 0 !important; }
  /* 详情点击热区原本从 left:200px 开始，窄屏下会跑到屏幕外 */
  .my-course-list > .courseInfo .detail-tigger {
    left: 0 !important;
    top: 0 !important;
    width: 100% !important;
    height: 100% !important;
  }
}`;
    (document.head || document.documentElement).appendChild(style);
  }

  // ---------------------------------------------------------------- model

  function enabled() {
    return (
      CONFIG.hide.enabled ||
      CONFIG.mobile.enabled ||
      CONFIG.covers.enabled ||
      CONFIG.dropCourse.enabled
    );
  }

  function courseCardTitle(card) {
    const label = card.querySelector('.course-title .course-label');
    if (label) return label.textContent.trim();
    const title = card.querySelector('.course-title');
    return title ? title.textContent.trim() : '';
  }

  function isHiddenCourse(card) {
    const name = courseCardTitle(card);
    return !!name && CONFIG.hide.keywords.some((k) => name.includes(k));
  }

  function listCards(list) {
    if (!list) return [];
    return [...list.querySelectorAll(':scope > .courseInfo')];
  }

  function applyHideToCards(cards) {
    let hidden = 0;
    for (const card of cards) {
      const matched = isHiddenCourse(card);
      if (matched) hidden++;
      const on = matched && !revealed;
      if (card.classList.contains(HIDE_CLASS) !== on) card.classList.toggle(HIDE_CLASS, on);
    }
    return hidden;
  }

  // 最近学习：隐藏命中的卡片；当整块都命中且未展开时，把标题和容器一起收起。
  // 注意只能「单向收起」：站点在容器被隐藏后会渲染空状态，
  // 如果此时又因为「没有卡片」把类去掉，就会和站点来回切换、导致页面闪烁。
  const recentCollapsed = { value: false };

  function setRecentCollapsed(on) {
    const wrap = document.querySelector('.lastest-study-content');
    if (!wrap) return;
    const header = wrap.previousElementSibling;
    if (header && header.classList.contains('my-course-common-header')) {
      header.classList.toggle(HIDE_CLASS, on);
    }
    wrap.classList.toggle(HIDE_CLASS, on);
    recentCollapsed.value = on;
  }

  function applyHideToRecent() {
    const wrap = document.querySelector('.lastest-study-content');
    if (!wrap) return 0;
    const cards = [...wrap.querySelectorAll(':scope > .course-item-wrapper')];
    let hidden = 0;
    for (const card of cards) {
      const matched = isHiddenCourse(card);
      if (matched) hidden++;
      const on = matched && !revealed;
      if (card.classList.contains(HIDE_CLASS) !== on) card.classList.toggle(HIDE_CLASS, on);
    }

    if (revealed) {
      if (recentCollapsed.value) setRecentCollapsed(false);
    } else if (cards.length && hidden === cards.length && !recentCollapsed.value) {
      setRecentCollapsed(true);
    }
    return hidden;
  }

  function findTotalHeader() {
    return [...document.querySelectorAll('.my-course-common-header')].find((h) =>
      h.querySelector('.el-tag--dark') && /全部课程/.test(h.textContent)
    );
  }

  function updateNotice(hiddenCount) {
    const header = findTotalHeader();
    const existing = header && header.querySelector('.zy-aita-notice');
    if (!header || !CONFIG.hide.notice || hiddenCount <= 0) {
      if (existing) existing.remove();
      return;
    }

    let notice = existing;
    if (!notice) {
      notice = document.createElement('span');
      notice.className = 'zy-aita-notice';
      notice.appendChild(document.createElement('span'));
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'zy-aita-toggle';
      button.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        setRevealed(!revealed);
        applyAll();
      });
      notice.appendChild(button);
      header.appendChild(notice);
    }

    const text = notice.firstElementChild;
    const label = revealed ? `已显示 ${hiddenCount} 门` : `已隐藏 ${hiddenCount} 门`;
    if (text.textContent !== label) text.textContent = label;

    const button = notice.querySelector('.zy-aita-toggle');
    const action = revealed ? '隐藏' : '显示';
    if (button.textContent !== action) button.textContent = action;
    button.setAttribute('aria-pressed', revealed ? 'true' : 'false');
    const tip = revealed
      ? '重新隐藏这些课程；仅当前标签页有效'
      : '临时显示被隐藏的课程；仅当前标签页有效';
    if (button.title !== tip) button.title = tip;
  }

  // --------------------------------------------------------- empty page skip

  // 本站「全部课程」前几页全是大学物理实验，隐藏后整页空白，
  // 所以要自动往后翻到第一个有内容的页。
  // 关键：按「列表内容特征」而不是页码判断是否已经点过下一页，
  // 否则在新一页数据回来之前就会连续点击，导致分页与实际内容错位。
  const skipState = { count: 0, signature: '', at: 0 };

  function nextPageButton() {
    const btn = document.querySelector('.course-pagination .btn-next');
    return btn && !btn.disabled ? btn : null;
  }

  function listSignature(cards) {
    return cards.map((card) => (card.querySelector('.course-label') || card).textContent.trim()).join('\u00a7');
  }

  function maybeSkipEmptyPage(visibleCount, cards) {
    if (!CONFIG.hide.autoSkipEmptyPage || revealed) return;
    if (!cards.length || visibleCount > 0) {
      skipState.count = 0;
      skipState.signature = '';
      return;
    }
    if (skipState.count >= CONFIG.hide.maxAutoSkip) return;
    if (!nextPageButton()) return;

    const signature = listSignature(cards);
    const now = Date.now();
    // 同一批内容只点一次；点击没生效时 2.5 秒后再试
    if (signature === skipState.signature && now - skipState.at < 2500) return;
    // 连续点击会让站点分页状态和列表数据错位，这里留出足够间隔
    if (now - skipState.at < 1500) return;

    skipState.signature = signature;
    skipState.at = now;
    skipState.count++;
    setTimeout(() => {
      nextPageButton()?.click();
      // 换页时如果列表没有明显 DOM 变化，观察器不会触发，
      // 这里主动补两次检查，保证能一路跳过空白页
      setTimeout(scheduleApply, 1600);
      setTimeout(scheduleApply, 3000);
    }, 150);
  }

  // 退选课程紧挨着「开始学习」，很容易点错，直接隐藏。
  // 按文字判断而不是按位置/样式，避免站点调整按钮顺序后误伤「开始学习」。
  function applyDropCourseGuard() {
    if (!CONFIG.dropCourse.enabled) return;
    for (const btn of document.querySelectorAll('.my-course-wrapper .courseRight > .el-button')) {
      const off = btn.textContent.replace(/\s+/g, '') === '退选课程';
      if (btn.classList.contains(DROP_CLASS) !== off) btn.classList.toggle(DROP_CLASS, off);
    }
  }

  // ---------------------------------------------------------------- apply

  function applyAll() {
    if (!enabled()) return;
    injectStyle();

    applyDropCourseGuard();

    const list = document.querySelector('.my-course-list');
    let cards = [];
    if (CONFIG.hide.enabled) {
      cards = listCards(list);
      const hidden = applyHideToCards(cards);
      applyHideToRecent();
      updateNotice(hidden);
    }

    if (cards.length) {
      const visible = cards.filter((c) => !c.classList.contains(HIDE_CLASS)).length;
      maybeSkipEmptyPage(visible, cards);
    }
  }

  let scheduled = false;
  function scheduleApply() {
    if (scheduled) return;
    scheduled = true;
    setTimeout(() => {
      scheduled = false;
      applyAll();
    }, 80);
  }

  new MutationObserver(scheduleApply).observe(document.documentElement, {
    childList: true,
    subtree: true,
  });

  if (window.matchMedia) {
    const mq = window.matchMedia(`(max-width: ${CONFIG.mobile.breakpoint}px)`);
    if (mq.addEventListener) mq.addEventListener('change', scheduleApply);
    else if (mq.addListener) mq.addListener(scheduleApply);
  }
  window.addEventListener('resize', scheduleApply);
  window.addEventListener('load', scheduleApply);

  initNav();
  applyAll();
  setTimeout(applyAll, 300);
  setTimeout(applyAll, 1000);
})();
