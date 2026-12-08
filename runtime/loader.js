const editorPaths = {
  count: '../islands/count.js',
  grade: '../islands/grade.js',
  check: '../islands/check.js'
};

export class EditorLibrary {
  constructor(delay, importer = url => import(url)) {
    this.delay = delay;
    this.importer = importer;
    this.packages = new Map();
  }

  address(kind) {
    if (!Object.hasOwn(editorPaths, kind)) throw new Error('找不到此区域编辑器');
    const url = new URL(editorPaths[kind], import.meta.url);
    if (this.delay) url.searchParams.set('pace', String(this.delay));
    return url.href;
  }

  async bind(owner) {
    const url = this.address(owner.area.kind);
    let job = this.packages.get(url);
    if (!job) {
      job = this.importer(url);
      this.packages.set(url, job);
    }
    const module = await job;
    if (typeof module.mount !== 'function') throw new Error('编辑器缺少挂载入口');
    return module.mount(owner.root, owner.area);
  }
}
