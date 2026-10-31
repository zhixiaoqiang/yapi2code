import { createCache, detailCacheName } from './cache.js';

const MAX_RETRIES = 2;
const RETRY_BASE_DELAY_MS = 150;

export class YapiError extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = 'YapiError';
    Object.assign(this, details);
  }
}

function normalizeHost(host) {
  return String(host || '').replace(/\/+$/, '');
}

function hostName(host) {
  try { return new URL(host).hostname; } catch { return ''; }
}

function ensureNoProxy(host) {
  const name = hostName(host);
  if (!name || !/(\.internal|\.local|\.localhost|^localhost$|^127\.)/i.test(name)) return;
  for (const key of ['NO_PROXY', 'no_proxy']) {
    const current = process.env[key] || '';
    const values = current.split(',').map(value => value.trim()).filter(Boolean);
    if (!values.some(value => value === name || value === `.${name}`)) process.env[key] = [...values, name].join(',');
  }
}

function parseSetCookie(value) {
  if (!value) return '';
  return value.split(/,(?=\s*[^;,=]+=[^;,]+)/).map(item => item.split(';', 1)[0]).join('; ');
}

function wait(milliseconds) {
  return new Promise(resolve => setTimeout(resolve, milliseconds));
}

export class YapiClient {
  constructor(config, options = {}) {
    if (!config.host) throw new YapiError('缺少 YAPI_HOST 或配置文件中的 host');
    this.config = { ...config, host: normalizeHost(config.host) };
    ensureNoProxy(this.config.host);
    this.cache = options.cache || createCache(this.config.host, options.env, this.config.profile || options.profile);
  }

  async request(path, { method = 'GET', params, body, headers = {} } = {}) {
    const url = new URL(`${this.config.host}${path.startsWith('/') ? path : `/${path}`}`);
    for (const [key, value] of Object.entries(params || {})) {
      if (value !== undefined && value !== null) url.searchParams.set(key, String(value));
    }
    const requestHeaders = { Accept: 'application/json', ...headers };
    if (this.config.cookie) requestHeaders.Cookie = this.config.cookie;
    if (this.config.token) {
      requestHeaders.Authorization ||= `Bearer ${this.config.token}`;
      requestHeaders['X-Token'] ||= this.config.token;
    }
    if (body !== undefined) requestHeaders['Content-Type'] = 'application/json;charset=UTF-8';
    for (let attempt = 0; attempt <= MAX_RETRIES; attempt += 1) {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), this.config.timeout);
        let response;
        try {
          response = await fetch(url, {
            method,
            headers: requestHeaders,
            body: body === undefined ? undefined : JSON.stringify(body),
            signal: controller.signal,
          });
        } finally {
          clearTimeout(timer);
        }
        const text = await response.text();
        let result;
        try { result = text ? JSON.parse(text) : {}; } catch { throw new YapiError(`YApi 返回了非 JSON 响应（HTTP ${response.status}）`, { status: response.status }); }
        if (!response.ok) throw new YapiError(result.errmsg || `YApi 请求失败（HTTP ${response.status}）`, { status: response.status, result });
        if (result.errcode !== undefined && result.errcode !== 0) throw new YapiError(result.errmsg || `YApi 请求失败（错误码 ${result.errcode}）`, { code: result.errcode, result });
        return { result, setCookie: parseSetCookie(response.headers.get('set-cookie')) };
      } catch (error) {
        const requestError = error instanceof YapiError
          ? error
          : new YapiError(`请求失败：${error.message}`, { cause: error });
        if (attempt === MAX_RETRIES) throw requestError;
        await wait(RETRY_BASE_DELAY_MS * (attempt + 1));
      }
    }
    throw new YapiError('请求失败：重试次数已耗尽');
  }

  async login(loginPath = this.config.loginPath) {
    if (!this.config.username || !this.config.password) throw new YapiError('账号密码未配置，请设置 YAPI_USERNAME 和 YAPI_PASSWORD');
    const { result, setCookie } = await this.request(loginPath, { method: 'POST', body: { email: this.config.username, password: this.config.password } });
    if (!setCookie) throw new YapiError('登录成功但响应未返回 cookie，请使用 YAPI_TOKEN 或 YAPI_COOKIE');
    this.config.cookie = setCookie;
    return { data: result.data, cookie: setCookie };
  }

  async loginWithFallback() {
    const preferred = this.config.loginMethod === 'ldap' ? '/api/user/login_by_ldap' : '/api/user/login';
    const secondary = this.config.loginMethod === 'ldap' ? '/api/user/login' : '/api/user/login_by_ldap';
    const customPath = this.config.loginPath && !['/api/user/login', '/api/user/login_by_ldap'].includes(this.config.loginPath)
      ? this.config.loginPath
      : undefined;
    const paths = [preferred, secondary, customPath].filter(Boolean);
    const attempts = [];
    for (const loginPath of [...new Set(paths)]) {
      try {
        const result = await this.login(loginPath);
        this.lastLoginMethod = loginPath.endsWith('login_by_ldap') ? 'ldap' : 'password';
        return { ...result, loginPath, attempts };
      } catch (error) {
        attempts.push({ loginPath, message: error.message });
      }
    }
    throw new YapiError(`LDAP 和普通登录均失败：${attempts.map(item => `${item.loginPath}：${item.message}`).join('；')}`, { attempts });
  }

  async ensureAuth() {
    if (this.config.cookie || this.config.token) return;
    await this.loginWithFallback();
  }

  async checkAuth() {
    if (!this.config.cookie && !this.config.token) {
      await this.loginWithFallback();
      return { authenticated: true, method: this.lastLoginMethod };
    }
    try {
      const { result } = await this.request('/api/user/status');
      return { authenticated: true, method: this.config.token ? 'token' : 'cookie', data: result.data };
    } catch (error) {
      if (this.config.token || !this.config.username || !this.config.password) throw error;
      this.config.cookie = '';
      const result = await this.loginWithFallback();
      return { authenticated: true, method: this.lastLoginMethod, data: result.data, retry: true };
    }
  }

  async call(path, options) {
    await this.ensureAuth();
    return (await this.request(path, options)).result.data;
  }

  groups() { return this.call('/api/group/list'); }
  projects(groupId) { return this.call('/api/project/list', { params: { group_id: groupId, page: 1, limit: 1000 } }); }
  project(projectId) { return this.call('/api/project/get', { params: { id: projectId } }); }
  menu(projectId) { return this.call('/api/interface/list_menu', { params: { project_id: projectId } }); }
  categoryItems(categoryId) { return this.call('/api/interface/list_cat', { params: { page: 1, limit: 1000, catid: categoryId } }); }
  detail(apiId) { return this.call('/api/interface/get', { params: { id: apiId } }); }
  search(query) { return this.call('/api/project/search', { params: { q: query } }); }

  async warmProjects(projectIds) {
    const ids = [...new Set((projectIds || []).map(String).filter(Boolean))];
    return Promise.all(ids.map(async projectId => ({
      projectId,
      project: await this.cached(`project-${projectId}.json`, () => this.project(projectId)),
      tree: await this.menuCached(projectId),
    })));
  }

  async cached(name, fetcher) {
    try {
      const value = await fetcher();
      this.cache.write(name, value);
      return { data: value, source: 'remote' };
    } catch (error) {
      const value = this.cache.read(name);
      if (value === undefined) throw error;
      return { data: value, source: 'cache', warning: `远程读取失败，已使用缓存：${error.message}` };
    }
  }

  groupsCached() { return this.cached('groups.json', () => this.groups()); }
  projectsCached(groupId) { return this.cached(`projects-${groupId}.json`, () => this.projects(groupId)); }
  menuCached(projectId) { return this.cached(`menu-${projectId}.json`, () => this.menu(projectId)); }
  itemsCached(categoryId) { return this.cached(`category-${categoryId}.json`, () => this.categoryItems(categoryId)); }
  async detailCached(apiId) { return this.cached(detailCacheName(apiId), () => this.detail(apiId)); }
  searchCached(query) { return this.cached(`search-${encodeURIComponent(query)}.json`, () => this.search(query)); }
}
