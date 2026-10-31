#!/usr/bin/env node
import fs from 'node:fs';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { input, password, select } from '@inquirer/prompts';
import { DEFAULT_CONFIG, getCurrentProfile, getEffectiveConfig, getProfileConfig, getProfileNames, getSafeConfig, readConfig, useProfile, writeConfig, writeProfile, getConfigPath } from './config.js';
import { YapiClient } from './client.js';

const VERSION = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const HELP = `YApi CLI

用法：yapi-cli <command> [options]

命令：
  config path                         显示全局配置路径
  config show                         显示配置来源（不显示凭证）
  config init                         从环境变量写入全局配置
  config profile list                 列出 profile 并显示当前 profile
  config profile use <name>           切换全局当前 profile
  auth status                         检测当前登录态
  login                               使用当前账号密码登录并保存 cookie
  warm                                拉取配置项目结构并写入缓存
  group list                          查询分组
  project list [--group-id <id>]      查询项目
  project tree --project-id <id>     查询项目目录和接口树
  api list --category-id <id>         查询分类下接口
  api get --api-id <id>               查询接口详情
  api get --url <yapi-url>            从 YApi 接口或分类链接查询数据
  api search --query <text>           按路径或名称搜索接口

认证环境变量：YAPI_HOST、YAPI_USERNAME、YAPI_PASSWORD、YAPI_TOKEN、YAPI_COOKIE
缓存环境变量：YAPI_CONFIG_PATH、YAPI_CACHE_DIR
所有查询命令默认先请求远程；远程失败且有缓存时返回缓存，并标记 source=cache。`;

function parseArgs(argv) {
  const positional = [];
  const options = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '-h' || token === '--help') options.help = true;
    else if (token === '-v' || token === '--version') options.version = true;
    else if (token === '--interactive' || token === '--non-interactive') options[token.slice(2).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase())] = true;
    else if (token.startsWith('--')) {
      const key = token.slice(2).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
      const value = argv[i + 1];
      if (!value || value.startsWith('--')) throw new Error(`${token} 缺少参数值`);
      options[key] = value;
      i += 1;
    } else positional.push(token);
  }
  return { positional, options };
}

async function promptConfig(current) {
  const host = await input({ message: 'YApi 域名', default: current.host || undefined, validate: value => value.trim() ? true : '域名不能为空' });
  const username = await input({ message: '账号', default: current.username || undefined });
  const passwordValue = await password({ message: '密码（留空表示不修改）', mask: '*', validate: () => true });
  const tokenValue = await password({ message: 'Token（可选，留空表示不修改）', mask: '*', default: undefined });
  const loginMethod = await select({ message: '优先登录方式', choices: [{ name: '普通登录', value: 'password' }, { name: 'LDAP 登录', value: 'ldap' }], default: current.loginMethod || 'password' });
  const projectIdsValue = await input({ message: '项目 ID（逗号分隔，可留空）', default: current.projectIds?.join(',') || current.projectId || '' });
  const projectIds = projectIdsValue.split(',').map(value => value.trim()).filter(Boolean);
  return { ...current, host, username, password: passwordValue || current.password, token: tokenValue || current.token, loginMethod, projectId: projectIds[0] || '', projectIds };
}

function output(value, io) { io.stdout(JSON.stringify(value, null, 2)); }
function success(data, source = undefined, warning = undefined) { return { ok: true, ...(source ? { source } : {}), ...(warning ? { warning } : {}), data }; }

function configuredProjectIds(config) {
  return [...new Set([config.projectId, ...(Array.isArray(config.projectIds) ? config.projectIds : [])].filter(Boolean).map(String))];
}

function parseYapiResource(value) {
  try {
    const url = new URL(value);
    const project = url.pathname.match(/\/project\/([^/]+)/);
    const projectId = project?.[1];
    if (projectId && /\/interface\/api\/?$/.test(url.pathname)) return { kind: 'project', id: projectId, projectId };
    const queryId = url.searchParams.get('id');
    if (queryId) return { kind: 'api', id: queryId, projectId };
    const category = url.pathname.match(/\/interface\/api\/cat_([^/]+)/);
    if (category) return { kind: 'category', id: category[1], projectId };
    const match = url.pathname.match(/\/interface\/api\/(\d+)/);
    if (match) return { kind: 'api', id: match[1], projectId };
  } catch {
    // The command reports a normal missing/invalid link error.
  }
  return undefined;
}

function saveSession(config, client, env) {
  if (!client.config.cookie || client.config.cookie === config.cookie) return;
  const current = readConfig(env).values.profiles[config.profile] || {};
  writeProfile(config.profile, { ...current, host: client.config.host, cookie: client.config.cookie }, env);
}

async function runCommand(argv, io) {
  const { positional, options } = parseArgs(argv);
  if (options.help || positional.length === 0) { io.stdout(HELP); return 0; }
  if (options.version) { io.stdout(VERSION); return 0; }
  if (positional[0] === 'config') {
    const action = positional[1] || 'show';
    const profile = options.profile || getCurrentProfile(io.env);
    if (action === 'path') { io.stdout(getConfigPath(io.env)); return 0; }
    if (action === 'profile') {
      const profileAction = positional[2] || 'list';
      if (profileAction === 'list') { output(success({ currentProfile: getCurrentProfile(io.env), profiles: getProfileNames(io.env) }), io); return 0; }
      if (profileAction === 'use') {
        const target = positional[3] || required(options, 'name');
        output(success({ currentProfile: target, path: useProfile(target, io.env) }), io);
        return 0;
      }
      throw new Error('未知 profile 命令，请执行 yapi-cli config profile list');
    }
    if (action === 'show') { output(getSafeConfig(getProfileConfig(io.env, profile)), io); return 0; }
    if (action === 'init') {
      const current = readConfig(io.env).values.profiles[profile] || { ...DEFAULT_CONFIG };
      const next = { ...current };
      const mapping = { host: 'YAPI_HOST', username: 'YAPI_USERNAME', password: 'YAPI_PASSWORD', token: 'YAPI_TOKEN', cookie: 'YAPI_COOKIE', loginPath: 'YAPI_LOGIN_PATH', timeout: 'YAPI_TIMEOUT' };
      for (const [key, envName] of Object.entries(mapping)) if (io.env[envName] !== undefined) next[key] = key === 'timeout' ? Number(io.env[envName]) : io.env[envName];
      const interactive = options.interactive || (!options.nonInteractive && process.stdin.isTTY && !io.env.CI);
      const configured = interactive ? await promptConfig(next) : next;
      output({ ok: true, profile, path: writeProfile(profile, configured, io.env), config: getSafeConfig({ ...configured, profile, configPath: getConfigPath(io.env) }) }, io);
      return 0;
    }
    throw new Error('未知 config 命令，请执行 yapi-cli --help');
  }

  const profile = options.profile || getCurrentProfile(io.env);
  const config = getEffectiveConfig(io.env, profile);
  if (positional[0] === 'auth' && positional[1] === 'status') {
    const configured = Boolean(config.host && (config.cookie || config.token || (config.username && config.password)));
    if (!configured) {
      output(success({ authenticated: false, configured: false, configPath: getConfigPath(io.env), nextSteps: ['yapi-cli config init', '编辑配置文件后再次执行 yapi-cli auth status'] }), io);
      return 0;
    }
    const client = new YapiClient({ ...config, host: options.host || config.host, token: options.token || config.token, cookie: options.cookie || config.cookie }, { env: io.env });
    const auth = await client.checkAuth();
    saveSession(config, client, io.env);
    output(success({ authenticated: auth.authenticated, configured: true, host: client.config.host, authMethod: auth.method, retry: auth.retry || false }), io);
    return 0;
  }
  const client = new YapiClient({ ...config, host: options.host || config.host, token: options.token || config.token, cookie: options.cookie || config.cookie }, { env: io.env });
  if (positional[0] === 'login') {
    if (options.username) client.config.username = options.username;
    if (options.password) client.config.password = options.password;
    const result = await client.loginWithFallback();
    writeProfile(profile, { ...config, host: client.config.host, username: client.config.username, password: client.config.password, cookie: result.cookie, loginMethod: client.lastLoginMethod }, io.env);
    output(success({ user: result.data, profile, loginMethod: client.lastLoginMethod, configPath: getConfigPath(io.env) }), io);
    return 0;
  }
  if (positional[0] === 'warm') {
    await client.ensureAuth();
    saveSession(config, client, io.env);
    const result = await client.warmProjects(configuredProjectIds(config));
    output(success(result, result.every(item => item.project.source === 'remote' && item.tree.source === 'remote') ? 'remote' : 'cache'), io);
    return 0;
  }
  await client.ensureAuth();
  saveSession(config, client, io.env);
  const projectIds = configuredProjectIds(config);
  if (projectIds.length && positional[0] !== 'warm') await client.warmProjects(projectIds).catch(() => undefined);
  let result;
  let resourceInfo;
  if (positional[0] === 'group' && positional[1] === 'list') result = await client.groupsCached();
  else if (positional[0] === 'project' && positional[1] === 'list') {
    const groups = await client.groupsCached();
    const groupData = Array.isArray(groups.data) ? groups.data : groups.data?.list || [];
    const selected = options.groupId ? groupData.filter(item => String(item._id ?? item.id) === String(options.groupId)) : groupData;
    const projects = await Promise.all(selected.map(group => client.projectsCached(group._id ?? group.id)));
    result = { data: { groups: groupData, projects: projects.map(item => item.data).flat() }, source: [groups, ...projects].every(item => item.source === 'remote') ? 'remote' : 'cache' };
  } else if (positional[0] === 'project' && positional[1] === 'tree') result = await client.menuCached(required(options, 'projectId'));
  else if (positional[0] === 'api' && positional[1] === 'list') result = await client.itemsCached(required(options, 'categoryId'));
  else if (positional[0] === 'api' && positional[1] === 'get') {
    const resource = options.apiId ? { kind: 'api', id: options.apiId } : parseYapiResource(required(options, 'url'));
    if (!resource) throw new Error('--url 不是可识别的 YApi 接口或分类链接');
    resourceInfo = resource;
    result = resource.kind === 'category'
      ? await client.itemsCached(resource.id)
      : resource.kind === 'project'
        ? await client.menuCached(resource.id)
        : await client.detailCached(resource.id);
  }
  else if (positional[0] === 'api' && positional[1] === 'search') result = await client.searchCached(required(options, 'query'));
  else throw new Error('未知命令，请执行 yapi-cli --help');
  output(success(resourceInfo ? { resource: resourceInfo, data: result.data } : result.data, result.source, result.warning), io);
  return 0;
}

function required(options, name) {
  if (!options[name]) throw new Error(`缺少必填选项：--${name.replace(/[A-Z]/g, letter => `-${letter.toLowerCase()}`)}`);
  return options[name];
}

export async function runCli(argv = process.argv.slice(2), io = {}) {
  const runtime = { env: io.env || process.env, stdout: io.stdout || console.log, stderr: io.stderr || console.error };
  try { return await runCommand(argv, runtime); } catch (error) {
    runtime.stderr(JSON.stringify({ ok: false, error: { message: error.message, code: error.code, status: error.status } }, null, 2));
    return 1;
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) process.exitCode = await runCli();
