import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getEffectiveConfig, getSafeConfig, writeConfig } from '../src/config.js';
import { YapiClient } from '../src/client.js';
import { runCli } from '../src/cli.js';

function tempEnv() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'yapi-cli-'));
  return { root, env: { YAPI_CONFIG_PATH: path.join(root, 'config.json'), YAPI_CACHE_DIR: path.join(root, 'cache') } };
}

test('environment values override the global config', () => {
  const { env } = tempEnv();
  writeConfig({ host: 'https://file.example', token: 'file-token' }, env);
  const config = getEffectiveConfig({ ...env, YAPI_HOST: 'https://env.example', YAPI_TOKEN: 'env-token' });
  assert.equal(config.host, 'https://env.example');
  assert.equal(config.token, 'env-token');
  assert.deepEqual(getSafeConfig(config), { path: env.YAPI_CONFIG_PATH, host: 'https://env.example', loginPath: '/api/user/login', loginMethod: 'password', profile: 'default', projectId: '', projectIds: [], timeout: 30000, hasUsername: false, hasPassword: false, hasToken: true, hasCookie: false });
});

test('cached structure is returned when refresh fails', async () => {
  const { env } = tempEnv();
  const client = new YapiClient({ host: 'https://yapi.example', token: 'token' }, { env });
  client.cache.write('groups.json', [{ _id: 1, group_name: 'cached' }]);
  const previousFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => { throw new Error('offline'); };
    const result = await client.groupsCached();
    assert.equal(result.source, 'cache');
    assert.equal(result.data[0].group_name, 'cached');
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test('cli emits structured JSON for cached group list', async () => {
  const { env } = tempEnv();
  writeConfig({ host: 'https://yapi.example', token: 'token' }, env);
  const client = new YapiClient({ host: 'https://yapi.example', token: 'token' }, { env });
  client.cache.write('groups.json', [{ _id: 1 }]);
  const lines = [];
  const previousFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => { throw new Error('offline'); };
    const code = await runCli(['group', 'list'], { env, stdout: value => lines.push(value), stderr: value => lines.push(value) });
    assert.equal(code, 0);
    assert.equal(JSON.parse(lines[0]).source, 'cache');
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test('auth status explains how to initialize missing configuration', async () => {
  const { env } = tempEnv();
  const lines = [];
  const code = await runCli(['auth', 'status'], { env, stdout: value => lines.push(value), stderr: value => lines.push(value) });
  const result = JSON.parse(lines[0]);
  assert.equal(code, 0);
  assert.equal(result.data.authenticated, false);
  assert.equal(result.data.configured, false);
  assert.equal(result.data.configPath, env.YAPI_CONFIG_PATH);
});

test('api URL resolves its id and reads the matching cached detail', async () => {
  const { env } = tempEnv();
  writeConfig({ host: 'https://yapi.example', token: 'token' }, env);
  const client = new YapiClient({ host: 'https://yapi.example', token: 'token' }, { env });
  client.cache.write('api-789.json', { _id: 789, path: '/api/user/login' });
  const previousFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => { throw new Error('offline'); };
    const lines = [];
    const code = await runCli(['api', 'get', '--url', 'https://yapi.example/project/1/interface/api/789'], { env, stdout: value => lines.push(value), stderr: value => lines.push(value) });
    const result = JSON.parse(lines[0]);
    assert.equal(code, 0);
    assert.equal(result.data.data._id, 789);
    assert.equal(result.data.resource.kind, 'api');
    assert.equal(result.source, 'cache');
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test('profile selection overrides the current profile', () => {
  const { env } = tempEnv();
  writeConfig({ currentProfile: 'default', profiles: { default: { host: 'https://default.example', token: 'a' }, company: { host: 'https://company.example', token: 'b' } } }, env);
  const config = getEffectiveConfig({ ...env, YAPI_PROFILE: 'company' });
  assert.equal(config.profile, 'company');
  assert.equal(config.host, 'https://company.example');
  assert.equal(config.token, 'b');
});

test('login reports both methods when LDAP and normal login both fail', async () => {
  const { env } = tempEnv();
  writeConfig({ host: 'https://yapi.example', username: 'user', password: 'secret', loginMethod: 'ldap' }, env);
  const previousFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => new Response(JSON.stringify({ errcode: 40011, errmsg: 'invalid credentials' }), { status: 200 });
    const lines = [];
    const code = await runCli(['login'], { env, stdout: value => lines.push(value), stderr: value => lines.push(value) });
    assert.equal(code, 1);
    assert.match(lines[0], /login_by_ldap/);
    assert.match(lines[0], /\/api\/user\/login/);
    assert.doesNotMatch(lines[0], /secret/);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test('request retries twice and returns when a later attempt succeeds', async () => {
  const client = new YapiClient({ host: 'https://yapi.example', token: 'token' });
  const previousFetch = globalThis.fetch;
  let calls = 0;
  try {
    globalThis.fetch = async () => {
      calls += 1;
      if (calls < 3) throw new Error('temporary network failure');
      return new Response(JSON.stringify({ errcode: 0, data: { ok: true } }), { status: 200 });
    };
    const result = await client.request('/api/user/status');
    assert.deepEqual(result.result.data, { ok: true });
    assert.equal(calls, 3);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test('request stops after two retries when every attempt fails', async () => {
  const client = new YapiClient({ host: 'https://yapi.example', token: 'token' });
  const previousFetch = globalThis.fetch;
  let calls = 0;
  try {
    globalThis.fetch = async () => { calls += 1; throw new Error('offline'); };
    await assert.rejects(client.request('/api/user/status'), /请求失败：offline/);
    assert.equal(calls, 3);
  } finally {
    globalThis.fetch = previousFetch;
  }
});
