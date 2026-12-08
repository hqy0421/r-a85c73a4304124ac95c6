const ENTITIES = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
};

export function escapeText(value) {
  return String(value).replace(/[&<>"']/g, char => ENTITIES[char]);
}

export function attributes(values) {
  return Object.entries(values).filter(([, value]) => value !== false && value != null)
    .map(([key, value]) => value === true ? key : key + '="' + escapeText(value) + '"')
    .join(' ');
}

export function seedScript(view) {
  const safe = JSON.stringify(view).replaceAll('<', '\\u003c');
  return '<script id="round-seed" type="application/json">' + safe + '</script>';
}

export function documentPage({ title, assets, content, scripts = '' }) {
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${escapeText(title)} · HydrateLens</title>
  <link rel="icon" href="data:,">
  <link rel="stylesheet" href="${assets}/ssr/field.css">
</head>
<body>
  <a class="skip" href="#main">跳到正文</a>
  <header class="mast">
    <a class="wordmark" href="/">HydrateLens</a>
    <span>现场接管实验室</span>
  </header>
  ${content}
  ${scripts}
</body>
</html>`;
}

export function timeLabel(iso) {
  const date = new Date(iso);
  return new Intl.DateTimeFormat('zh-CN', {
    dateStyle: 'medium',
    timeStyle: 'medium',
    timeZone: 'Asia/Shanghai'
  }).format(date);
}
