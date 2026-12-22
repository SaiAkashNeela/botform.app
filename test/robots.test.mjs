import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { blockFor, build, check, checkCrawler, lint, normalisePath, parse, pathMatches, productToken, toPath } from '../src/js/lib/robots.js';

const allowed = (file, agent, url) => check(parse(file), agent, url).allowed;

// RFC 9309, section 5.1
const SIMPLE = `User-Agent: *
Disallow: *.gif$
Disallow: /example/
Allow: /publications/

User-Agent: foobot
Disallow:/
Allow:/example/page.html
Allow:/example/allowed.gif

User-Agent: barbot
User-Agent: bazbot
Disallow: /example/page.html

User-Agent: quxbot
`;

test('RFC 9309 5.1: simple example', () => {
  const cases = [
    ['anybot', '/publications/x', true], ['anybot', '/example/x', false], ['anybot', '/a/b.gif', false],
    ['anybot', '/a/b.gif?x', true], ['anybot', '/other', true],
    ['foobot', '/', false], ['foobot', '/example/page.html', true], ['foobot', '/example/allowed.gif', true], ['foobot', '/example/other.gif', false],
    ['barbot', '/example/page.html', false], ['bazbot', '/example/page.html', false], ['bazbot', '/a.gif', true],
    ['quxbot', '/example/page.html', true], ['quxbot', '/a.gif', true],
  ];
  for (const [ua, url, want] of cases) assert.equal(allowed(SIMPLE, ua, url), want, `${ua} ${url}`);
});

test('RFC 9309 5.2: longest match', () => {
  const file = 'User-Agent: foobot\nAllow: /example/page/\nDisallow: /example/page/disallowed.gif\n';
  const r = check(parse(file), 'foobot', 'https://example.com/example/page/disallowed.gif');
  assert.equal(r.allowed, false);
  assert.equal(r.rule.n, 3);
  assert.equal(allowed(file, 'foobot', '/example/page/x.gif'), true);
});

test('RFC 9309 2.2.2: percent-encoding table', () => {
  const same = [
    ['/foo/bar?baz=quz', '/foo/bar?baz=quz'],
    ['/foo/bar?baz=https://foo.bar', '/foo/bar?baz=https%3A%2F%2Ffoo.bar'],
    ['/foo/bar/ツ', '/foo/bar/%E3%83%84'],
    ['/foo/bar/%E3%83%84', '/foo/bar/%E3%83%84'],
    ['/foo/bar/%62%61%7A', '/foo/bar/baz'],
  ];
  for (const [a, b] of same) {
    assert.equal(normalisePath(a), normalisePath(b), a);
    assert.ok(pathMatches(a, b), `${a} ~ ${b}`);
    assert.ok(pathMatches(b, a), `${b} ~ ${a}`);
  }
  assert.ok(pathMatches('/%e3%83%84', '/ツ'), 'hex case does not matter');
  assert.ok(!pathMatches('/a%2Fb', '/a/b'), 'reserved characters stay encoded');
});

test('RFC 9309 2.2.3: special characters', () => {
  assert.ok(pathMatches('/path/file-with-a-%2A.html', '/path/file-with-a-*.html'));
  assert.ok(!pathMatches('/path/file-with-a-%2A.html', '/path/file-with-a-b.html'));
  assert.ok(pathMatches('/path/foo-%24', '/path/foo-$'));
  assert.ok(pathMatches('/this/path/exactly$', '/this/path/exactly'));
  assert.ok(!pathMatches('/this/path/exactly$', '/this/path/exactly/not'));
  assert.ok(pathMatches('/this/*/exactly', '/this/a/b/exactly'));
  assert.ok(allowed('User-agent: *\nDisallow: /x # y\n', 'a', '/z'));
  assert.ok(!allowed('User-agent: * # all\nDisallow: /x # y\n', 'a', '/x'));
});

test('Google: URL matching based on path values', () => {
  const fish = [['/fish', '/fish.html', '/fish/salmon.html', '/fishheads', '/fishheads/yummy.html', '/fish.php?id=anything'], ['/Fish.asp', '/catfish', '/?id=fish', '/desert/fish']];
  const table = {
    '/': [['/', '/a', '/a/b?c'], []],
    '/*': [['/', '/a', '/a/b?c'], []],
    '/$': [['/'], ['/a', '/?x']],
    '/fish': fish,
    '/fish*': fish,
    '/fish/': [['/fish/', '/fish/?id=anything', '/fish/salmon.htm'], ['/fish', '/fish.html', '/animals/fish/', '/Fish/Salmon.asp']],
    '/*.php': [['/index.php', '/filename.php', '/folder/filename.php', '/folder/filename.php?parameters', '/folder/any.php.file.html', '/filename.php/'], ['/', '/windows.PHP']],
    '/*.php$': [['/filename.php', '/folder/filename.php'], ['/filename.php?parameters', '/filename.php/', '/filename.php5', '/windows.PHP']],
    '/fish*.php': [['/fish.php', '/fishheads/catfish.php?parameters'], ['/Fish.PHP']],
  };
  for (const [rule, [yes, no]] of Object.entries(table)) {
    for (const u of yes) assert.ok(pathMatches(rule, u), `${rule} should match ${u}`);
    for (const u of no) assert.ok(!pathMatches(rule, u), `${rule} should not match ${u}`);
  }
});

test('Google: order of precedence for rules', () => {
  const table = [
    ['https://example.com/page', 'allow: /p', 'disallow: /', 'allow', 2],
    ['https://example.com/folder/page', 'allow: /folder', 'disallow: /folder', 'allow', 2],
    ['https://example.com/page.htm', 'allow: /page', 'disallow: /*.htm', 'disallow', 3],
    ['https://example.com/page.php5', 'allow: /page', 'disallow: /*.ph', 'allow', 2],
    ['https://example.com/', 'allow: /$', 'disallow: /', 'allow', 2],
    ['https://example.com/page.htm', 'allow: /$', 'disallow: /', 'disallow', 3],
  ];
  for (const [url, a, b, want, line] of table) {
    for (const [first, second, n] of [[a, b, line], [b, a, line === 2 ? 3 : 2]]) {
      const r = check(parse(`user-agent: *\n${first}\n${second}`), 'x', url);
      assert.equal(r.allowed ? 'allow' : 'disallow', want, url);
      assert.equal(r.rule.n, n);
    }
  }
});

test('Google: grouping', () => {
  const a = parse('user-agent: a\ndisallow: /c\nuser-agent: b\ndisallow: /d\nuser-agent: e\nuser-agent: f\ndisallow: /g\nuser-agent: h');
  assert.deepEqual(a.groups.map((g) => g.agents.map((x) => x.token)), [['a'], ['b'], ['e', 'f'], ['h']]);

  const c = 'user-agent: googlebot-news\ndisallow: /fish\nuser-agent: *\ndisallow: /carrots\nuser-agent: googlebot-news\ndisallow: /shrimp';
  assert.equal(allowed(c, 'Googlebot-News', '/fish'), false);
  assert.equal(allowed(c, 'googlebot-news', '/shrimp'), false);
  assert.equal(allowed(c, 'googlebot-news', '/carrots'), true, 'specific and * groups are not combined');
  assert.equal(allowed(c, 'otherbot', '/carrots'), false);

  const d = 'user-agent: a\nsitemap: https://example.com/sitemap.xml\nuser-agent: b\ndisallow: /';
  assert.equal(allowed(d, 'a', '/x'), false, 'Sitemap does not end a group');
  assert.equal(allowed('user-agent: a\ncrawl-delay: 5\nuser-agent: b\ndisallow: /', 'a', '/x'), false);
});

test('tokens', () => {
  assert.equal(productToken('googlebot/1.2'), 'googlebot');
  assert.equal(productToken('googlebot*'), 'googlebot');
  assert.equal(productToken('AI2Bot'), 'ai2bot');
  assert.equal(productToken('*'), '*');
  assert.equal(allowed('User-agent: GPTBOT\nDisallow: /', 'gptbot', '/'), false);
  assert.equal(allowed('User-agent: Applebot-Extended\nDisallow: /', 'Applebot', '/'), true);
});

test('edge cases', () => {
  assert.equal(check(parse(''), 'x', '/').reason, 'no-group');
  assert.equal(check(parse('User-agent: *\nDisallow: /'), 'x', '/robots.txt').reason, 'robots-file');
  assert.equal(allowed('User-agent: *\nDisallow:', 'x', '/'), true, 'empty rule matches nothing');
  assert.equal(allowed('Disallow: /\nUser-agent: a\nAllow: /', 'b', '/'), true, 'orphan rules are ignored');
  assert.equal(allowed('\uFEFFUser-agent: *\r\nDisallow: /x\r\n', 'b', '/x'), false, 'BOM and CRLF');
  assert.equal(toPath('https://example.com'), '/');
  assert.equal(toPath('https://example.com?a=1#b'), '/?a=1');
  assert.equal(toPath('blog/post'), '/blog/post');
  const slow = 'a'.repeat(4000);
  assert.ok(!pathMatches('/' + '*a'.repeat(200) + '*b$', '/' + slow), 'no catastrophic backtracking');
});

test('lint', () => {
  const at = (file, line) => lint(file).filter((i) => i.line === line).map((i) => i.level);
  assert.deepEqual(at('Disallow: /', 1), ['error']);
  assert.deepEqual(at('User-agent: *\nDisallow /', 2), ['error']);
  assert.deepEqual(at('User-agent: *\nDisallow: private', 2), ['error']);
  assert.deepEqual(at('User-agent: *\nDisallow: *.gif$', 2), [], 'the RFC itself uses this form');
  assert.deepEqual(at('User-agent: *\nDissallow: /', 2), ['error']);
  assert.deepEqual(at('User-agent: *\nNoindex: /', 2), ['error']);
  assert.deepEqual(at('User-agent: *\nAllow: /\nCrawl-delay: 5', 3), ['warn']);
  assert.deepEqual(at('Sitemap: /sitemap.xml', 1), ['error']);
  assert.deepEqual(at('User-agent: Mozilla/5.0 (GPTBot)\nAllow: /', 1), ['warn']);
});

test('build', () => {
  const bots = [{ token: 'TrainBot', category: 'training' }, { token: 'AskBot', category: 'user' }];
  const text = build({ groups: [{ agents: ['*'], rules: [{ type: 'disallow', path: '/admin/' }], delay: '' }], blocked: ['TrainBot', 'AskBot'], sitemaps: ['https://example.com/sitemap.xml', ''], comments: true }, bots);
  assert.equal(text, 'User-agent: *\nDisallow: /admin/\n\n# AI training\nUser-agent: TrainBot\n# User-triggered\nUser-agent: AskBot\nDisallow: /\n\nSitemap: https://example.com/sitemap.xml\n');
  assert.deepEqual(lint(text), []);
  assert.equal(allowed(text, 'trainbot', '/'), false);
  assert.equal(allowed(text, 'askbot', '/'), false);
  assert.equal(allowed(text, 'x', '/'), true);
  assert.deepEqual(blockFor([]), []);
});

test("botform.app's own robots.txt passes its own tester", () => {
  const own = readFileSync(new URL('../src/static/robots.txt', import.meta.url), 'utf8');
  assert.deepEqual(lint(own), []);
  assert.equal(allowed(own, 'GPTBot', '/ai-crawlers/'), true);
  assert.equal(parse(own).sitemaps[0].url, 'https://botform.app/sitemap.xml');
});

test('documented fallbacks', () => {
  const at = (file, agent) => checkCrawler(parse(file), agent, '/x');
  const google = 'User-agent: Googlebot\nDisallow: /\n';
  assert.equal(at(google, 'Applebot').allowed, false);
  assert.equal(at(google, 'Applebot').follows, 'Googlebot');
  assert.equal(at(`${google}\nUser-agent: Applebot\nAllow: /`, 'Applebot').allowed, true);
  assert.equal(at('User-agent: *\nDisallow: /', 'YandexAdditional').allowed, true);
  assert.equal(at('User-agent: YandexAdditional\nDisallow: /', 'YandexAdditional').allowed, false);
  assert.equal(at('User-agent: *\nDisallow: /', 'GPTBot').allowed, false);
});
