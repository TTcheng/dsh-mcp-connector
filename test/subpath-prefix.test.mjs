import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import assert from 'node:assert/strict';

/**
 * 子路径挂载回归测试。
 *
 * 平台网关把 DSH 挂在 `/app/Harness/dsh/` 下时，浏览器里的 DSH 页面路径带这个
 * 前缀，而插件自己的路由（`/mcp-connector/…`、`/dsh-market/…`）在宿主里是根
 * 绝对的。根绝对路径会打到站点根路径，拿到网关首页而不是插件面板（同类问题见
 * dshmarket #345）。
 *
 * 这里覆盖两侧：客户端半侧（lib/client.js）与面板半侧（ui/index.html）。
 */

const clientSource = await readFile(new URL('../lib/client.js', import.meta.url), 'utf8');
const panelSource = await readFile(new URL('../ui/index.html', import.meta.url), 'utf8');

/** 取出 lib/client.js 里的宿主路径解析函数。 */
function loadHostPath(document) {
  const start = clientSource.indexOf('\t\tfunction hostBasePath(');
  const end = clientSource.indexOf('\n\t\t/**', clientSource.indexOf('\t\tfunction hostPath('));
  assert.ok(start >= 0 && end > start);
  const body = `${clientSource.slice(start, end)}; return { hostBasePath, hostPath };`;
  return new Function('window', 'document', body)(
    { location: { href: 'http://localhost/', origin: 'http://localhost' } },
    document,
  );
}

/** 取出面板脚本里的插件根前缀解析。 */
function loadPanelRoot(href) {
  const start = panelSource.indexOf('  const CONNECTOR_ROOT = (function () {');
  const end = panelSource.indexOf('  const API =', start);
  assert.ok(start >= 0 && end > start);
  const body = `${panelSource.slice(start, end)}; return CONNECTOR_ROOT;`;
  return new Function('window', body)({ location: { href } });
}

test('根部署时插件路由保持根绝对，行为不变', () => {
  const { hostBasePath, hostPath } = loadHostPath({ baseURI: 'http://localhost/' });
  assert.equal(hostBasePath(), '/');
  assert.equal(hostPath('/mcp-connector/api'), '/mcp-connector/api');
  assert.equal(hostPath('/dsh-market/api/v1/capabilities'), '/dsh-market/api/v1/capabilities');
});

test('子路径挂载时插件路由带上宿主前缀', () => {
  const { hostBasePath, hostPath } = loadHostPath({ baseURI: 'http://host/app/Harness/dsh/' });
  assert.equal(hostBasePath(), '/app/Harness/dsh/');
  assert.equal(hostPath('/mcp-connector/api'), '/app/Harness/dsh/mcp-connector/api');
  assert.equal(hostPath('/mcp-connector/ui/'), '/app/Harness/dsh/mcp-connector/ui/');
  assert.equal(hostPath('/dsh-market/api/v1/capabilities'), '/app/Harness/dsh/dsh-market/api/v1/capabilities');
});

test('已带前缀的路径不被二次拼接', () => {
  const { hostPath } = loadHostPath({ baseURI: 'http://host/app/Harness/dsh/' });
  assert.equal(hostPath('/app/Harness/dsh/mcp-connector/api'), '/app/Harness/dsh/mcp-connector/api');
});

test('面板按自身路径反推插件根前缀', () => {
  assert.equal(loadPanelRoot('http://host/app/Harness/dsh/mcp-connector/ui/'), '/app/Harness/dsh/mcp-connector/');
  assert.equal(loadPanelRoot('http://host/mcp-connector/ui/'), '/mcp-connector/');
});

test('客户端不再使用根绝对的插件路由', () => {
  assert.doesNotMatch(clientSource, /window\.fetch\("\/mcp-connector\/api"/);
  assert.doesNotMatch(clientSource, /window\.location\.origin \+ "\/mcp-connector\/ui\/"/);
  assert.match(clientSource, /hostPath\("\/mcp-connector\/api"\)/);
  assert.match(clientSource, /hostPath\("\/dsh-market\/api\/v1\/capabilities"\)/);
});

test('面板不再使用根绝对的插件路由', () => {
  // 只看真正的调用点，注释里的示例不参与判断。
  assert.doesNotMatch(panelSource, /fetch\('\/mcp-connector\//);
  assert.doesNotMatch(panelSource, /EventSource\('\/mcp-connector\//);
  assert.doesNotMatch(panelSource, /href="\/mcp-connector\//);
  assert.match(panelSource, /`\$\{CONNECTOR_ROOT\}api`/);
});
