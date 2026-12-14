import assert from 'node:assert/strict';
import test from 'node:test';
import {
  parseTraceparent,
  generateTraceparent,
  childTraceparent,
  traceparentHeaders,
} from './trace-context';

const RE = /^00-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})$/;
const Z16 = '0'.repeat(16);
const Z32 = '0'.repeat(32);

test('generateTraceparent 产出合法 header，trace-id/span-id 非全 0，flags=01', () => {
  for (let i = 0; i < 50; i++) {
    const { header, traceId, spanId, flags } = generateTraceparent();
    const m = RE.exec(header);
    assert.ok(m, `header 不符合正则: ${header}`);
    assert.equal(m[1], traceId);
    assert.equal(m[2], spanId);
    assert.equal(m[3], flags);
    assert.notEqual(traceId, Z32, 'trace-id 不能全 0');
    assert.notEqual(spanId, Z16, 'span-id 不能全 0');
    assert.equal(flags, '01');
  }
});

test('parseTraceparent 解析合法 header 成功', () => {
  const header = '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01';
  const parsed = parseTraceparent(header);
  assert.ok(parsed);
  assert.equal(parsed.traceId, '4bf92f3577b34da6a3ce929d0e0e4736');
  assert.equal(parsed.spanId, '00f067aa0ba902b7');
  assert.equal(parsed.flags, '01');
  assert.equal(parsed.raw, header);
});

test('parseTraceparent 对非法输入返回 null（全0 / 长度错 / 乱字符 / 大写）', () => {
  const bad = [
    `00-${Z32}-00f067aa0ba902b7-01`, // trace-id 全 0
    `00-4bf92f3577b34da6a3ce929d0e0e4736-${Z16}-01`, // span-id 全 0
    '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-0', // flags 长度错
    '00-4bf92f3577b34da6a3ce929d0e0e473-00f067aa0ba902b7-01', // trace-id 长度错
    '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b-01', // span-id 长度错
    '00-4bf92f3577b34da6a3ce929d0e0e473g-00f067aa0ba902b7-01', // 非法字符 g
    'ff-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01', // 非 00 版本
    '00-4BF92F3577B34DA6A3CE929D0E0E4736-00f067aa0ba902b7-01', // 大写 hex
    '',
    undefined,
  ];
  for (const h of bad) {
    assert.equal(parseTraceparent(h), null, `非法输入应返回 null: ${h}`);
  }
});

test('childTraceparent 沿用 parent 的 traceId 与 flags，但生成新的 spanId', () => {
  const parent = '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01';
  const child = childTraceparent(parent);
  const p = parseTraceparent(parent)!;
  const c = parseTraceparent(child);
  assert.ok(c, '子 header 应合法');
  assert.equal(c.traceId, p.traceId, 'traceId 应沿用');
  assert.equal(c.flags, p.flags, 'flags 应保留');
  assert.notEqual(c.spanId, p.spanId, 'spanId 应不同');
});

test('childTraceparent 无合法 parent 时生成全新 header', () => {
  for (const parent of [undefined, '', 'garbage', `00-${Z32}-${Z16}-01`]) {
    const child = childTraceparent(parent);
    const c = parseTraceparent(child);
    assert.ok(c, `无合法 parent 时应生成新 header: ${parent}`);
    assert.ok(RE.test(child));
    assert.notEqual(c.traceId, Z32);
    assert.notEqual(c.spanId, Z16);
  }
});

test('traceparentHeaders 返回可 spread 的 traceparent 头', () => {
  const parent = '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01';
  const headers = traceparentHeaders(parent);
  assert.deepEqual(Object.keys(headers), ['traceparent']);
  const p = parseTraceparent(parent)!;
  const c = parseTraceparent(headers.traceparent)!;
  assert.equal(c.traceId, p.traceId);
  assert.notEqual(c.spanId, p.spanId);
});
