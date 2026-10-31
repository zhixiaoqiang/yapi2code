import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const DEFAULT_CONFIG = Object.freeze({
  host: '',
  username: '',
  password: '',
  token: '',
  cookie: '',
  loginPath: '/api/user/login',
  loginMethod: 'password',
  projectId: '',
  projectIds: [],
  timeout: 30000,
});

export function getConfigPath(env = process.env, platform = process.platform) {
  if (env.YAPI_CONFIG_PATH) return env.YAPI_CONFIG_PATH;
  const base = platform === 'win32'
    ? (env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'))
    : (env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'));
  return path.join(base, 'yapi-to-code', 'config.json');
}

export function getCacheDir(env = process.env, platform = process.platform) {
  if (env.YAPI_CACHE_DIR) return env.YAPI_CACHE_DIR;
  const base = platform === 'win32'
    ? (env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'))
    : (env.XDG_CACHE_HOME || path.join(os.homedir(), '.cache'));
  return path.join(base, 'yapi-to-code');
}

export function readConfig(env = process.env) {
  const configPath = getConfigPath(env);
  try {
    const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('配置必须是 JSON 对象');
    if (parsed.profiles && typeof parsed.profiles === 'object' && !Array.isArray(parsed.profiles)) {
      const profiles = Object.fromEntries(Object.entries(parsed.profiles).map(([name, value]) => [name, { ...DEFAULT_CONFIG, ...value }]));
      return { path: configPath, values: { currentProfile: parsed.currentProfile || Object.keys(profiles)[0] || 'default', profiles } };
    }
    const legacy = { ...DEFAULT_CONFIG, ...parsed };
    delete legacy.currentProfile;
    delete legacy.profiles;
    return { path: configPath, values: { currentProfile: 'default', profiles: { default: legacy } } };
  } catch (error) {
    if (error.code === 'ENOENT') return { path: configPath, values: { currentProfile: 'default', profiles: { default: { ...DEFAULT_CONFIG } } } };
    throw new Error(`读取配置失败：${configPath}`);
  }
}

export function writeConfig(values, env = process.env) {
  const configPath = getConfigPath(env);
  fs.mkdirSync(path.dirname(configPath), { recursive: true, mode: 0o700 });
  fs.writeFileSync(configPath, `${JSON.stringify(values, null, 2)}\n`, { mode: 0o600 });
  try { fs.chmodSync(configPath, 0o600); } catch { /* Windows ignores Unix permission bits. */ }
  return configPath;
}

function envValue(env, name) {
  return env[name] === undefined ? undefined : env[name];
}

export function getEffectiveConfig(env = process.env) {
  return getProfileConfig(env, env.YAPI_PROFILE);
}

export function getProfileConfig(env = process.env, profileName) {
  const stored = readConfig(env);
  const selectedProfile = profileName || env.YAPI_PROFILE || stored.values.currentProfile || 'default';
  const values = stored.values.profiles[selectedProfile];
  if (!values) throw new Error(`未找到 profile：${selectedProfile}。可执行 yapi-cli config profile list 查看。`);
  const config = {
    host: envValue(env, 'YAPI_HOST') ?? values.host,
    username: envValue(env, 'YAPI_USERNAME') ?? values.username,
    password: envValue(env, 'YAPI_PASSWORD') ?? values.password,
    token: envValue(env, 'YAPI_TOKEN') ?? values.token,
    cookie: envValue(env, 'YAPI_COOKIE') ?? values.cookie,
    loginPath: envValue(env, 'YAPI_LOGIN_PATH') ?? values.loginPath,
    loginMethod: envValue(env, 'YAPI_LOGIN_METHOD') ?? values.loginMethod,
    projectId: envValue(env, 'YAPI_PROJECT_ID') ?? values.projectId,
    projectIds: values.projectIds,
    timeout: Number(envValue(env, 'YAPI_TIMEOUT') ?? values.timeout),
    profile: selectedProfile,
    configPath: stored.path,
  };
  if (!Number.isFinite(config.timeout) || config.timeout < 1) throw new Error('YAPI_TIMEOUT 必须是正整数');
  return config;
}

export function getProfileNames(env = process.env) {
  return Object.keys(readConfig(env).values.profiles);
}

export function getCurrentProfile(env = process.env) {
  return readConfig(env).values.currentProfile || 'default';
}

export function writeProfile(profileName, values, env = process.env) {
  const stored = readConfig(env).values;
  stored.profiles[profileName] = { ...DEFAULT_CONFIG, ...values };
  if (!stored.currentProfile) stored.currentProfile = profileName;
  return writeConfig(stored, env);
}

export function useProfile(profileName, env = process.env) {
  const stored = readConfig(env).values;
  if (!stored.profiles[profileName]) throw new Error(`未找到 profile：${profileName}`);
  stored.currentProfile = profileName;
  return writeConfig(stored, env);
}

export function getSafeConfig(config) {
  return {
    path: config.configPath,
    host: config.host,
    loginPath: config.loginPath,
    loginMethod: config.loginMethod,
    profile: config.profile,
    projectId: config.projectId,
    projectIds: config.projectIds,
    timeout: config.timeout,
    hasUsername: Boolean(config.username),
    hasPassword: Boolean(config.password),
    hasToken: Boolean(config.token),
    hasCookie: Boolean(config.cookie),
  };
}
