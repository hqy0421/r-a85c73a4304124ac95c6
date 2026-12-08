function bytes(value) {
  if (value === 0) return '0 B';
  return value < 1024 ? value + ' B' : (value / 1024).toFixed(1) + ' KiB';
}

function duration(value) {
  return Number.isFinite(value) ? value.toFixed(1) + ' ms' : '待观测';
}

function resourceLine(item) {
  const line = document.createElement('li');
  const name = document.createElement('code');
  name.textContent = item.path;
  const amounts = document.createElement('span');
  amounts.textContent = [
    '传输 ' + bytes(item.transfer),
    '资源体 ' + bytes(item.encoded),
    '耗时 ' + duration(item.duration)
  ].join(' · ');
  line.append(name, amounts);
  return line;
}

const kinds = [
  { role: 'editor', label: '区域编辑器' },
  { role: 'capture', label: '早期输入捕获' },
  { role: 'bootstrap', label: '浏览器启动模块' },
  { role: 'style', label: '服务端页面样式' }
];

export class ResourceList {
  constructor(root) {
    this.root = root;
    this.key = null;
    this.open = new Set(['editor']);
  }

  render({ files, groups }) {
    const key = JSON.stringify(files);
    if (key === this.key) return;
    this.key = key;
    const details = [];
    for (const kind of kinds) {
      const group = groups.find(item => item.role === kind.role);
      if (!group) continue;
      const section = document.createElement('details');
      section.open = this.open.has(kind.role);
      section.addEventListener('toggle', () => {
        if (section.open) this.open.add(kind.role);
        else this.open.delete(kind.role);
      });
      const heading = document.createElement('summary');
      heading.textContent = kind.label + ' · ' + group.count + ' 项 · ' + bytes(group.transfer);
      const items = document.createElement('ul');
      items.className = 'resource-list';
      items.append(...files.filter(item => item.role === kind.role).map(resourceLine));
      section.append(heading, items);
      details.push(section);
    }
    if (details.length === 0) {
      const empty = document.createElement('p');
      empty.textContent = '等待浏览器提供资源观测。';
      details.push(empty);
    }
    this.root.replaceChildren(...details);
  }
}
