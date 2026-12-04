"use strict";Object.defineProperties(exports,{__esModule:{value:!0},[Symbol.toStringTag]:{value:"Module"}});const M=require("@opencode/plugin/gui"),T=require("solid-js"),d="data-plugin-message-time",h="data-plugin-message-banner",$="[data-session-title]",p='[data-timeline-row="UserMessage"][data-message-id]',_='[data-slot="session-turn-message-content"]',b='[data-component="text-part"][data-timeline-part-id]',C=`
[${d}] {
  display: flex;
  justify-content: flex-end;
  align-items: center;
  width: 100%;
  max-width: min(82%, 64ch);
  margin-inline-start: auto;
  margin-top: 4px;
  padding-inline-end: 2px;
  font-family: var(--v2-font-family-sans);
  font-size: 11px;
  font-weight: 440;
  line-height: 16px;
  letter-spacing: 0.05px;
  color: var(--v2-text-text-faint);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  user-select: none;
  pointer-events: none;
}
[${d}][data-running] {
  color: var(--v2-state-fg-warning, #d19a66);
}
[${h}] {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 10;
  display: block;
  height: 16px;
  box-sizing: border-box;
  padding: 0 14px;
  font-family: var(--v2-font-family-sans);
  font-size: 11px;
  font-weight: 440;
  line-height: 16px;
  letter-spacing: 0.05px;
  color: var(--v2-text-text-muted);
  background: var(--v2-background-bg-base);
  border-top: 1px solid var(--v2-border-border-base);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  user-select: none;
  pointer-events: none;
}
`,v=s=>String(s).padStart(2,"0"),D=(s,r)=>{const c=new Date(s),t=new Date(r);return c.getFullYear()===t.getFullYear()&&c.getMonth()===t.getMonth()&&c.getDate()===t.getDate()},S=s=>{const r=new Date(s),c=`${v(r.getHours())}:${v(r.getMinutes())}:${v(r.getSeconds())}`;if(D(s,Date.now()))return c;const t=`${v(r.getMonth()+1)}-${v(r.getDate())}`;return r.getFullYear()===new Date().getFullYear()?`${t} ${c}`:`${r.getFullYear()}-${t} ${c}`},F=s=>{const r=(typeof s=="string"?s:"").replace(/\s+/g," ").trim();return r?r.length>160?`${r.slice(0,159)}…`:r:"（附件消息）"},O=(s,r)=>{const c=new Map;let t;for(const o of s)if(!(!o||typeof o!="object")){if(o.type==="user"){t={sent:o.time&&o.time.created,reply:void 0,pending:!1,lastText:void 0,question:F(o.text)},o.id&&c.set(o.id,t);continue}if(o.type==="assistant"&&t){let w=0;for(const f of o.content||[])f&&f.type==="text"&&(t.lastText=`${o.id}:text:${w++}`);const x=o.time&&o.time.completed;t.reply=x,t.pending=x===void 0}}t&&!t.reply&&!t.pending&&r&&(t.pending=!0);const m=new Map;for(const o of c.values())o.lastText&&m.set(o.lastText,o);const y=[c.size,r?1:0,t&&t.sent||"",t&&t.reply||"",t&&t.pending?1:0,t&&t.lastText||"",t&&t.question||""].join("|"),A=r&&t&&t.pending&&t.lastText?{sent:t.sent,question:t.question}:null;return{turns:c,parts:m,signature:y,banner:A}},R=s=>s&&s.sent?`发 ${S(s.sent)}`:"",N=s=>s?s.reply?`回 ${S(s.reply)}`:s.pending?"回 生成中…":"":"",k=M.Plugin.define({setup(s){if(s.add(M.Style,C),globalThis.__messageTimestampsObserver){try{globalThis.__messageTimestampsObserver.disconnect()}catch{}globalThis.__messageTimestampsObserver=void 0}const r=T.createMemo(()=>{const n=s.sessions.current();if(!n||!n.id)return{turns:new Map,parts:new Map,signature:"",banner:null};const e=n.server.data;return O(e.session.message.list(n.id)||[],e.session.status(n.id)==="running")});let c={turns:new Map,parts:new Map,signature:"",banner:null},t=0,m;const y=(n,e,a)=>{n.textContent!==e&&(n.textContent=e),a?n.setAttribute("data-running",""):n.removeAttribute("data-running")},A=(n,e)=>{const a=n.querySelector(_);if(!a)return;const u=n.getAttribute("data-message-id"),i=R(u?e.get(u):void 0);let l=a.querySelector(`:scope > [${d}="user"]`);if(!i){l&&l.remove();return}l||(l=document.createElement("div"),l.setAttribute(d,"user"),a.appendChild(l)),y(l,i,!1)},o=(n,e)=>{const a=N(e);let u=n.querySelector(`:scope > [${d}="assistant"]`);if(!a){u&&u.remove();return}u||(u=document.createElement("div"),u.setAttribute(d,"assistant"),n.appendChild(u)),y(u,a,!!e.pending)},w=n=>{for(const e of document.querySelectorAll($)){const a=e.querySelector(`:scope > [${h}]`),u=e.getClientRects().length>0;if(!n||!u){a&&a.remove();continue}if(!a){const g=document.createElement("div");g.setAttribute(h,"");const E=e.firstElementChild;e.insertBefore(g,E?E.nextElementSibling:null)}const i=e.querySelector(`:scope > [${h}]`),l=`${n.sent?`发 ${S(n.sent)}`:"发 —"} · 回 生成中… · 问：${n.question}`;i&&i.textContent!==l&&(i.textContent=l)}},x=()=>{const{turns:n,parts:e,banner:a}=c;for(const i of document.querySelectorAll(`[${d}]`)){const l=i.getAttribute(d);l!=="user"&&l!=="assistant"&&i.remove()}w(a);for(const i of document.querySelectorAll(p))A(i,n);const u=new Map;for(const i of document.querySelectorAll(b))u.set(i.getAttribute("data-timeline-part-id"),i);for(const[i,l]of e){const g=u.get(i);g&&o(g,l)}for(const i of document.querySelectorAll(`[${d}="assistant"]`)){const l=i.closest(b),g=l&&l.getAttribute("data-timeline-part-id");(!g||!e.has(g))&&i.remove()}},f=()=>{t||(t=requestAnimationFrame(()=>{t=0,x()}))},q=n=>{if(n.nodeType!==1)return!1;const e=n;return!e.hasAttribute?.("data-timeline-row")&&!e.hasAttribute?.("data-timeline-part-id")&&!e.hasAttribute?.("data-component")&&!e.hasAttribute?.("data-session-title")?!1:e.matches(p)||e.matches(b)||e.matches($)?!0:!!(e.querySelector(p)||e.querySelector(b)||e.querySelector($))};m=new MutationObserver(n=>{for(const e of n){if(e.type==="attributes"){if(e.target instanceof Element&&(e.target.matches(p)||e.target.matches(b))){f();return}continue}for(const a of e.addedNodes)if(q(a)){f();return}for(const a of e.removedNodes)if(q(a)){f();return}if(e.target instanceof Element&&e.target.closest&&e.target.closest(p)&&!e.target.closest(`[${d}]`)){f();return}if(e.target instanceof Element&&e.target.closest&&e.target.closest($)&&!e.target.closest(`[${h}]`)){f();return}}}),m.observe(document.body||document.documentElement,{childList:!0,subtree:!0,attributes:!0,attributeFilter:["data-message-id","data-timeline-part-id"]}),globalThis.__messageTimestampsObserver=m,T.createEffect(()=>{const n=r(),e=n.signature!==c.signature;c=n,e&&f()}),f(),T.onCleanup(()=>{m&&m.disconnect(),globalThis.__messageTimestampsObserver===m&&(globalThis.__messageTimestampsObserver=void 0),t&&cancelAnimationFrame(t);for(const n of document.querySelectorAll(`[${d}]`))n.remove()})}});exports.default=k;
