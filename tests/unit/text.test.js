const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load, plain } = require('./support/load');

const { DevHelper } = load([]);

test('splitList: по умолчанию делит пробелами и запятыми, без пустых', () => {
  assert.deepEqual(plain(DevHelper.splitList(' a, b  c,,d \n e ')), ['a', 'b', 'c', 'd', 'e']);
});

test('splitList: пустые и не строковые значения', () => {
  assert.deepEqual(plain(DevHelper.splitList('')), []);
  assert.deepEqual(plain(DevHelper.splitList(null)), []);
  assert.deepEqual(plain(DevHelper.splitList(undefined)), []);
  assert.deepEqual(plain(DevHelper.splitList(42)), ['42']);
});

test('splitList: свой разделитель сохраняет пробелы внутри элемента', () => {
  assert.deepEqual(plain(DevHelper.splitList('Epic, Sub task ,', { separator: ',' })), ['Epic', 'Sub task']);
  assert.deepEqual(plain(DevHelper.splitList('docs/*.md\nsrc/a b.js, c', { separator: /[\n,]+/ })),
    ['docs/*.md', 'src/a b.js', 'c']);
});

test('splitList: map применяется до отбора пустых', () => {
  assert.deepEqual(plain(DevHelper.splitList('@Jdoe; @ ;other', { separator: /[\s,;]+/, map: (s) => s.replace(/^@/, '').toLowerCase() })),
    ['jdoe', 'other']);
});
