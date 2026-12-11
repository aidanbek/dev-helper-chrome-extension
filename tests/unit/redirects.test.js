const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load, plain } = require('./support/load');

const { DevHelper } = load(['common/redirects.js']);
const { redirects } = DevHelper;

const ADMIN = { title: 'В админку', page: '{env}.example.com/product/*-{id:num}', target: 'https://{env}-admin.example.com/products/{id}' };
const SEARCH = { title: 'В поиск', page: '{env}.example.com/product/{slug}', target: 'https://{env}.example.com/search?q={slug}' };

test('apply: переменные из хоста и пути', () => {
  assert.equal(redirects.apply(ADMIN, 'https://stage.example.com/product/brake-pad-42?x=1#h'), 'https://stage-admin.example.com/products/42');
});

test('apply: не подходит — null', () => {
  assert.equal(redirects.apply(ADMIN, 'https://stage.example.com/product/brake-pad'), null);
  assert.equal(redirects.apply(ADMIN, 'chrome://extensions'), null);
  assert.equal(redirects.apply(ADMIN, 'not a url'), null);
});

test('resolveAll: все подошедшие правила по порядку', () => {
  assert.deepEqual(plain(redirects.resolveAll([SEARCH, ADMIN], 'https://dev.example.com/product/pad-7')), [
    { index: 0, title: 'В поиск', url: 'https://dev.example.com/search?q=pad-7' },
    { index: 1, title: 'В админку', url: 'https://dev-admin.example.com/products/7' }
  ]);
});

test('isValidRule: кривые шаблоны и ссылки', () => {
  assert.equal(redirects.isValidRule(ADMIN), true);
  assert.equal(redirects.isValidRule({ page: 'example.com', target: 'https://a.example.com' }), false);
  assert.equal(redirects.isValidRule({ page: 'example.com/{id}/{id}', target: 'https://a.example.com' }), false);
  assert.equal(redirects.isValidRule({ page: 'example.com/{id}', target: 'https://a.example.com/{other}' }), false);
  assert.equal(redirects.isValidRule({ page: 'example.com/{id}', target: 'ftp://a.example.com' }), false);
});

test('titleOf: без названия — по хосту ссылки', () => {
  assert.equal(redirects.titleOf({ target: 'https://admin.example.com/x' }), 'Открыть admin.example.com');
});

test('urlPatterns: переменная в первом сегменте хоста — поддомены', () => {
  assert.deepEqual(plain(redirects.urlPatterns(ADMIN)), ['*://*.example.com/product/*-**']);
  assert.deepEqual(plain(redirects.urlPatterns({ page: 'a.{env}.example.com/p', target: 'https://x.example.com' })), ['*://*/p*']);
  assert.deepEqual(plain(redirects.urlPatterns({ page: 'bad', target: 'https://x.example.com' })), []);
});
