// ==UserScript==
// @name         新樂學（zy-cdc）增强：隐藏大物实验 + 课件下载按钮
// @namespace    zy-cdc-enhancer
// @version      0.2.0
// @description  「课程」列表与 Explore（iframe 里的 /air）隐藏「大学物理实验」系列课程，右下角可一键临时显示。对服务端下发 allowDownload=false 的课件（含不能预览的），在附件行和课件查看器里补一个「下载」按钮。
// @match        https://zy-cdc.bit.edu.cn/*
// @run-at       document-idle
// @grant        none
// ==/UserScript==

(function () {
  'use strict';

  const CONFIG = {
    // 课程名包含任一关键字即隐藏（"大学物理实验"/"大学物理实验 Ⅱ" 都会命中，"大学物理AⅡ" 不会）
    hide: {
      enabled: true,
      keywords: ['大学物理实验'],
      // 右下角显示隐藏数量 + 临时「显示」开关
      notice: true,
    },
    // 附件行 + 课件查看器补下载按钮（只对服务端标记不可下载的文件生效）
    download: {
      enabled: true,
      label: '下载',
    },
  };

  const HIDE_CLASS = 'zy-cdc-hidden';
  const DOWNLOAD_CLASS = 'zy-cdc-download';
  const REVEAL_KEY = 'zy-cdc:reveal-hidden';
  const VIEWER_PATH = /\/activity\/material\/\d+\/file-viewer\/(\d+)/;
  // 全站两套前端，认卡片的办法不一样：
  //   主站（React）卡片和列表视图都是 <a href="/course/…">，类名是 CSS Modules 哈希值（随发版变），
  //     只能从这个链接往上找；
  //   Explore 是 iframe 里的 /air（Vue），有语义类名 .course-item / .course-item__title。
  const CARD_LINK = 'a[href*="/course/"]';
  const AIR_CARD = '.course-item';
  const AIR_TITLE = '.course-item__title';

  // 课程链接往上走，直到祖先里出现第二个课程链接为止，那个节点就是卡片本身
  function cardOf(link) {
    let el = link;
    while (el.parentElement && el.parentElement.querySelectorAll(CARD_LINK).length === 1) {
      el = el.parentElement;
    }
    return el;
  }

  // 标题前面有个红色「*」标记必修，查关键字前先去掉
  function courseName(link) {
    return link.textContent.replace(/^\s*\*+\s*/, '').trim();
  }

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
    if (document.getElementById('zy-cdc-style')) return;
    const style = document.createElement('style');
    style.id = 'zy-cdc-style';
    style.textContent = `
.${HIDE_CLASS} { display: none !important; }

.zy-cdc-notice {
  position: fixed;
  right: 16px;
  bottom: 16px;
  z-index: 2147483000;
  padding: 6px 12px;
  border: 1px solid #dcdfe6;
  border-radius: 999px;
  background: rgba(255, 255, 255, .95);
  box-shadow: 0 2px 8px rgba(0, 0, 0, .12);
  color: #475467;
  font: inherit;
  font-size: 12px;
  line-height: 18px;
  cursor: pointer;
}
.zy-cdc-notice:hover { border-color: #154fef; color: #154fef; }
.zy-cdc-notice:focus-visible { outline: 2px solid #154fef; outline-offset: 1px; }

.zy-cdc-download {
  flex: none;
  /* 查看器底部「上一个/下一个」那条 bar 是 pointer-events:none，子按钮各自打开 */
  pointer-events: auto;
  padding: 3px 12px;
  border: 1px solid #154fef;
  border-radius: 999px;
  background: rgba(255, 255, 255, .95);
  box-shadow: 0 1px 4px rgba(0, 0, 0, .1);
  color: #154fef;
  font: inherit;
  font-size: 13px;
  line-height: 20px;
  cursor: pointer;
}
.zy-cdc-download:hover { background: #154fef; color: #fff; }
.zy-cdc-download:focus-visible { outline: 2px solid #154fef; outline-offset: 1px; }
`;
    (document.head || document.documentElement).appendChild(style);
  }

  function updateNotice(hidden) {
    const existing = document.querySelector('.zy-cdc-notice');
    if (!CONFIG.hide.notice || hidden <= 0) {
      if (existing) existing.remove();
      return;
    }

    let button = existing;
    if (!button) {
      button = document.createElement('button');
      button.type = 'button';
      button.className = 'zy-cdc-notice';
      button.addEventListener('click', () => {
        setRevealed(!revealed);
        applyAll();
      });
      document.body.appendChild(button);
    }

    const label = revealed ? `已显示 ${hidden} 门 · 重新隐藏` : `已隐藏 ${hidden} 门 · 临时显示`;
    if (button.textContent !== label) button.textContent = label;
    button.title = '仅对当前标签页有效';
  }

  /* ===================== 1. 课件下载按钮 ===================== */

  // 站点的下载按钮条件是 showDownloadButton && attachment.allowDownload，
  // allowDownload 由服务端按课件/角色下发，false 时前端连入口都不留（zip/rar 尤其常见，
  // 点开只会到「暂不支持该文件的预览」页）。这里走站点自己的
  // GET /api/uploads/<id>/url —— 打开查看器时它本来就会请求一次，返回 zy-media 的签名直链。
  async function downloadUpload(id, name, button) {
    if (button.dataset.busy) return;
    button.dataset.busy = '1';
    const label = button.textContent;
    button.textContent = '取链接…';
    try {
      const res = await fetch(`/api/uploads/${id}/url`, {
        credentials: 'same-origin',
        headers: { 'x-requested-with': 'XMLHttpRequest', accept: 'application/json' },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (!data || !data.url) throw new Error('接口没返回 url');
      const link = document.createElement('a');
      link.href = data.url;
      link.rel = 'noopener';
      // 跨源的 download 属性浏览器会忽略，文件名由服务端 Content-Disposition / ?name= 决定
      if (name) link.download = name;
      document.body.appendChild(link);
      link.click();
      link.remove();
      button.textContent = '已开始';
    } catch (error) {
      button.textContent = '下载失败';
      button.title = String((error && error.message) || error);
    }
    setTimeout(() => {
      button.textContent = label;
      delete button.dataset.busy;
    }, 1500);
  }

  function makeDownloadButton(id, name, label) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = DOWNLOAD_CLASS;
    button.textContent = label || CONFIG.download.label;
    button.title = `下载${name ? ` ${name}` : ''}（站点未开放下载入口）`;
    button.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      downloadUpload(id, name, button);
    });
    return button;
  }

  // 附件行的 DOM 上没有 upload id，只能从 React fiber 的 attachment prop 里拿
  function attachmentOf(el) {
    const key = Object.keys(el).find((k) => k.startsWith('__reactFiber$'));
    let fiber = key && el[key];
    for (let hop = 0; fiber && hop < 12; hop++, fiber = fiber.return) {
      const attachment = fiber.memoizedProps && fiber.memoizedProps.attachment;
      if (attachment && attachment.id) return attachment;
    }
    return null;
  }

  function enhanceRows() {
    for (const button of document.querySelectorAll('li button')) {
      // 站点画了自己的下载按钮时不重复加；这里按「有没有我们的按钮」判断，
      // React 重渲染把按钮擦掉后下一轮还能补回来
      const slot = button.nextElementSibling && button.nextElementSibling.classList.contains('shrink-0')
        ? button.nextElementSibling
        : button.parentElement;
      if (!slot || slot.querySelector(`.${DOWNLOAD_CLASS}`)) continue;

      const attachment = attachmentOf(button);
      if (!attachment || attachment.type === 'link' || attachment.allowDownload) continue;

      slot.appendChild(makeDownloadButton(attachment.id, attachment.name));
    }
  }

  // 「暂不支持该文件的预览」那一页：附件行已经不在了，下载入口挂到「上一个/下一个」那条 bar 上
  function enhanceViewer() {
    const match = location.pathname.match(VIEWER_PATH);
    if (!match || document.querySelector(`.${DOWNLOAD_CLASS}`)) return;
    const prev = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === '上一个');
    const next = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === '下一个');
    const anchor = prev || next;
    if (!anchor || !anchor.parentElement) return;
    anchor.parentElement.insertBefore(makeDownloadButton(match[1], null, '下载本件'), prev ? prev.nextSibling : anchor);
  }

  /* ===================== 2. 课程卡片隐藏 ===================== */

  // 两个前端各自的卡片 + 标题
  function courseCards() {
    const cards = [];
    for (const link of document.querySelectorAll(CARD_LINK)) {
      cards.push([cardOf(link), courseName(link)]);
    }
    for (const title of document.querySelectorAll(AIR_TITLE)) {
      const card = title.closest(AIR_CARD);
      if (card) cards.push([card, title.textContent.trim()]);
    }
    return cards;
  }

  function applyAll() {
    injectStyle();

    if (CONFIG.download.enabled) {
      enhanceRows();
      enhanceViewer();
    }

    if (!CONFIG.hide.enabled) return;

    let hidden = 0;
    for (const [card, name] of courseCards()) {
      const matched = CONFIG.hide.keywords.some((k) => name.includes(k));
      if (matched) hidden++;
      const on = matched && !revealed;
      if (card.classList.contains(HIDE_CLASS) !== on) card.classList.toggle(HIDE_CLASS, on);
    }
    updateNotice(hidden);
  }

  // 站点是 React + 无限滚动：滚动加载新卡片、切换视图、站内路由都会重建 DOM，附件行也是异步出来的，全量 observe 必须去抖
  let scheduled = false;
  function scheduleApply() {
    if (scheduled) return;
    scheduled = true;
    setTimeout(() => {
      scheduled = false;
      applyAll();
    }, 100);
  }

  new MutationObserver(scheduleApply).observe(document.documentElement, {
    childList: true,
    subtree: true,
  });
  window.addEventListener('popstate', scheduleApply);
  window.addEventListener('load', scheduleApply);
  // Explore 是 iframe，同源同标签页共用 sessionStorage，切换状态要互相跟上
  window.addEventListener('storage', (event) => {
    if (event.key !== REVEAL_KEY) return;
    revealed = event.newValue === '1';
    applyAll();
  });

  applyAll();
  setTimeout(applyAll, 500);
})();
