/* GV 리포트: 학생별 HTML 내보내기 (11/30)
   - 고른 학생마다 로그인 없이 열리는 HTML 한 파일을 만든다. 학부모 보기 화면만 담고, 이미지는 파일 안에 넣는다.
   - 파일 이름은 학생 ID가 아니라 DB에 저장된 무작위 이름(share_slug)이다. 다시 내보내도 같은 이름이라 주소가 바뀌지 않는다.
   - manifest.csv(학생 ID ↔ 파일 이름 ↔ URL 칸)와 README.txt를 함께 zip으로 내려받는다.
   - 학생 데이터는 내려받는 사람의 컴퓨터에만 생긴다. 이 파일(저장소)에는 학생 데이터가 없다. */
(function () {
  "use strict";
  var JSZIP = "https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js";
  var FONTS = '<link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css">' +
    '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Gaegu:wght@400;700&family=Urbanist:wght@700;800;900&display=swap">';
  /* 관리 화면용 휴대폰 틀을 풀고, 의견 남기기 표시를 지운다 */
  var EXTRA_CSS = "body{background:#E9EEEB}" +
    "body{padding-block:0!important}" +
    "#report>.app{width:auto!important;height:auto!important;zoom:1!important;overflow:visible!important;max-width:480px;margin:0 auto;min-height:100vh;min-height:100dvh;border-radius:0!important;box-shadow:none!important}" +
    "#report [data-item]{cursor:auto!important}#report [data-item]::after{display:none!important}#report [data-item]:hover{box-shadow:none!important}" +
    "#chatOpen,.test{display:none!important}";
  /* 리포트 안 동작만 담은 작은 스크립트: 탭, 팝업, 레벨 안내, 고정 탭바, 하단 버튼 */
  var RUNTIME = '(function(){var $=function(i){return document.getElementById(i)};' +
    'function ids(){return [].map.call(document.querySelectorAll("#report [role=tab]"),function(b){return b.id.slice(2)})}' +
    'function show(n,sc){var T=ids();if(T.indexOf(n)<0)n=T[0];T.forEach(function(t){var b=$("t-"+t),p=$("p-"+t);if(!b||!p)return;var on=t===n;b.setAttribute("aria-selected",String(on));b.tabIndex=on?0:-1;p.hidden=!on});' +
    'if(sc){var bar=document.querySelector("#report .tabbar"),head=document.querySelector("#report .top");if(bar&&head){var y=Math.round(head.getBoundingClientRect().bottom+window.scrollY-(parseFloat(getComputedStyle(bar).top)||0));if(window.scrollY>y)window.scrollTo(0,y)}}}' +
    'var pf=null;function ph(k){["cefr","cur"].forEach(function(x){var s=$(x+"Sheet");if(!s||s.hidden)return;s.hidden=true;$(x+"Bg").hidden=true;if(!k&&pf)pf.focus()})}' +
    'function ps(b){var k=b.getAttribute("data-pop");ph(true);if(!b.closest(".sheet"))pf=b;var s=$(k+"Sheet");if(!s)return;s.hidden=false;$(k+"Bg").hidden=false;var bd=s.querySelector(".sheet-body");if(bd)bd.scrollTop=0;var c=s.querySelector("[data-popclose]");if(c)c.focus()}' +
    'function ct(k){document.querySelectorAll("#curSheet [data-cur]").forEach(function(b){var on=b.getAttribute("data-cur")===k;b.setAttribute("aria-pressed",String(on));var p=$("cup-"+b.getAttribute("data-cur"));if(p)p.hidden=!on})}' +
    'function lo(){var s=$("lvSheet");if(!s)return;s.hidden=false;$("lvBg").hidden=false;$("lvClose").focus()}function lc(){var s=$("lvSheet");if(!s||s.hidden)return;s.hidden=true;$("lvBg").hidden=true;var o=$("lvOpen");if(o)o.focus()}' +
    'document.addEventListener("click",function(e){var t=e.target;if(!t.closest)return;var a=t.closest("#report [role=tab]");if(a){show(a.id.slice(2),true);return}a=t.closest("#report [data-go]");if(a){show(a.getAttribute("data-go"),true);return}' +
    'a=t.closest("[data-pop]");if(a){ps(a);return}a=t.closest("[data-cur]");if(a){ct(a.getAttribute("data-cur"));return}if(t.closest("[data-popclose]")){ph();return}if(t.closest("#lvOpen")){lo();return}if(t.closest("#lvClose")||t.closest("#lvBg")){lc();return}});' +
    'document.addEventListener("keydown",function(e){if(e.key==="Escape"){lc();ph()}});' +
    'var bar=document.querySelector("#report .tabbar");if(bar&&"IntersectionObserver"in window){var s=document.createElement("div");s.style.height="1px";s.style.marginBottom="-1px";bar.parentNode.insertBefore(s,bar);new IntersectionObserver(function(es){bar.classList.toggle("stuck",!es[0].isIntersecting)},{rootMargin:"-1px 0px 0px 0px"}).observe(s)}' +
    'var cta=document.querySelector("#report .ctabar"),fw=$("miniBar");if(cta&&fw&&"IntersectionObserver"in window){var seen=new Set(),o=new IntersectionObserver(function(es){es.forEach(function(x){if(x.isIntersecting)seen.add(x.target);else seen.delete(x.target)});fw.classList.toggle("off",seen.size>0)},{rootMargin:"0px 0px 72px 0px"});o.observe(cta);var rc=$("recCta");if(rc)o.observe(rc)}' +
    'show("summary",false)})();';

  function loadZip() {
    if (window.JSZip) return Promise.resolve(window.JSZip);
    return new Promise(function (ok, no) { var s = document.createElement("script"); s.src = JSZIP; s.onload = function () { ok(window.JSZip); }; s.onerror = function () { no(new Error("zip")); }; document.head.appendChild(s); });
  }
  var imgCache = {};
  function dataUri(path) {
    if (imgCache[path]) return imgCache[path];
    return (imgCache[path] = fetch(path).then(function (r) { if (!r.ok) throw new Error(path); return r.blob(); }).then(function (b) {
      return new Promise(function (ok) { var fr = new FileReader(); fr.onload = function () { ok(fr.result); }; fr.readAsDataURL(b); });
    }));
  }
  async function inlineImages(html) {
    var paths = {}; html.replace(/(["'(])(img\/[A-Za-z0-9_\-]+\.(?:png|jpg|jpeg|svg|webp))/g, function (m, q, p) { paths[p] = 1; return m; });
    for (var p in paths) { var uri = await dataUri(p); html = html.split(p).join(uri); }
    return html;
  }
  function pageCss() { var s = document.querySelector("head style"); return s ? s.textContent : ""; }
  function sprite() { var s = document.querySelector("body > svg"); return s ? s.outerHTML : ""; }
  function page(body) {
    return '<!doctype html>\n<html lang="ko" class="pv"><head><meta charset="utf-8">' +
      '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">' +
      '<meta name="robots" content="noindex, nofollow"><meta name="referrer" content="no-referrer">' +
      "<title>GV 라이팅 학습 리포트</title>" + FONTS + "<style>" + pageCss() + "\n" + EXTRA_CSS + "</style></head><body>" +
      sprite() + '<div id="report">' + body + "</div><script>" + RUNTIME + "</script></body></html>";
  }
  function csvCell(v) { v = v == null ? "" : String(v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
  function ymd(d) { return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
  function stamp(t) { if (!t) return ""; var d = new Date(t); return isNaN(d) ? "" : ymd(d) + " " + String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0"); }
  function save(blob, name) { var a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 4000); }

  var README = [
    "GV 라이팅 학습 리포트 · 학생별 HTML",
    "",
    "1. 들어 있는 것",
    "  - reports/ : 학생 한 명당 HTML 파일 하나. 이미지까지 파일 안에 들어 있어 그대로 올리면 돼요.",
    "  - manifest.csv : 학생 ID와 파일 이름을 짝지은 목록. 엑셀로 열 수 있어요.",
    "",
    "2. 주소(URL) 만드는 법",
    "  - 파일 이름(예: gv-3f9a1c2b7d4e.html)을 그대로 주소 끝에 쓰면 돼요.",
    "    예) https://(올릴 곳)/gv-3f9a1c2b7d4e.html",
    "  - 주소에 학생 ID를 넣지 않았어요. 학생 ID는 이어지는 7자리 숫자라, 숫자 하나만 바꿔도 다른 학생 리포트가 열릴 수 있어서예요.",
    "  - 올린 뒤 manifest.csv의 'URL' 칸을 채워 주세요. 발송할 때는 이 칸을 보고 학생 ID에 맞는 주소를 보내면 돼요.",
    "",
    "3. 다시 내보낼 때",
    "  - 같은 학생은 다시 내보내도 파일 이름이 같아요. 같은 자리에 덮어쓰면 주소가 그대로 유지돼요.",
    "  - 파일 내용은 내보낸 시점의 리포트 데이터 기준이에요.",
    "",
    "4. 참고",
    "  - 검색 엔진에 나오지 않도록 noindex가 들어 있어요.",
    "  - 글꼴은 인터넷에서 불러와요(jsdelivr, Google Fonts). 인터넷이 안 되면 기본 글꼴로 보여요.",
    "  - '사전 연장 신청', '리얼 코칭 상담' 버튼은 리포트 사이트와 같은 신청 페이지로 연결돼요.",
    ""
  ].join("\r\n");

  /* opts: { api, reports(학생 목록), ids, changeOf, CHN, onStep(text) } */
  window.gvExport = async function (o) {
    var list = o.ids.map(function (id) { return o.reports.filter(function (x) { return x.id === id; })[0]; }).filter(Boolean);
    var skip = list.filter(function (x) { return x.status !== "ready"; });
    list = list.filter(function (x) { return x.status === "ready"; });
    if (!list.length) throw { msg: "내보낼 수 있는 리포트가 없어요. 완성된 리포트만 내보낼 수 있어요." };
    o.onStep("준비하는 중…");
    var JSZip = await loadZip();
    var slugs = await o.api("rpc/gv_reports_share_slugs", { method: "POST", body: { rids: list.map(function (x) { return x.id; }) } }) || [];
    var slugOf = {}; slugs.forEach(function (r) { slugOf[r.id] = r.slug; });
    var zip = new JSZip(), dir = zip.folder("reports"), now = new Date(), rows = [];
    rows.push(["학생 ID", "리포트 이름", "파일 이름", "URL (올린 뒤 채우기)", "레벨", "변화 구분", "검수", "검수한 사람", "검수 시각", "학습 기간", "내보낸 시각", "발송일", "메모"]);
    for (var i = 0; i < list.length; i += 5) {
      var part = list.slice(i, i + 5);
      o.onStep((i + 1) + "~" + (i + part.length) + " / " + list.length + "명 만드는 중…");
      var got = await o.api("gv_reports?select=id,student_id,data&id=in.(" + part.map(function (x) { return encodeURIComponent(x.id); }).join(",") + ")") || [];
      for (var j = 0; j < part.length; j++) {
        var x = part[j], row = got.filter(function (r) { return r.id === x.id; })[0], d = row && row.data;
        if (!d || !slugOf[x.id]) { skip.push(x); continue; }
        var html = window.renderReport(x.student_id, d).replace(/<button[^>]*id="chatOpen"[\s\S]*?<\/button>/, "");
        html = await inlineImages(html);
        var file = slugOf[x.id] + ".html";
        dir.file(file, page(html));
        var c = o.changeOf(x), per = (d.period || []).join(" ~ ");
        rows.push([x.student_id, x.name || "", file, "", x.level || "", o.CHN[c.k] || "", x.reviewed_at ? "완료" : "아직", x.reviewed_by_name || "", stamp(x.reviewed_at), per, stamp(now), "", ""]);
      }
    }
    var csv = "﻿" + rows.map(function (r) { return r.map(csvCell).join(","); }).join("\r\n");
    zip.file("manifest.csv", csv);
    zip.file("README.txt", "﻿" + README);
    o.onStep("파일을 묶는 중…");
    var blob = await zip.generateAsync({ type: "blob", compression: "DEFLATE", compressionOptions: { level: 6 } });
    var made = rows.length - 1;
    save(blob, "GV리포트_HTML_" + ymd(now) + "_" + made + "명.zip");
    return { made: made, skipped: skip.map(function (x) { return x.student_id; }) };
  };
})();
