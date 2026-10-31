---
name: yapi-cli
description: 使用 yapi-cli 查询 YApi 文档、验证登录态、读取项目结构和接口详情。当用户提供 YApi 链接、要求读取 YApi 接口、需要给 agent 提供接口契约，或询问 YApi CLI 登录、profile、缓存、安装方式时使用。
---

# YApi CLI

用 `yapi-cli` 获取 YApi 的结构化文档数据。CLI 负责安装检查、认证、缓存和查询；根据返回的接口详情生成业务代码时，结合目标项目现有请求封装、命名约定和类型风格自行判断。

## 检查与安装

先执行：

```bash
command -v yapi-cli && yapi-cli --version
```

如果命令不存在，默认使用 pnpm 安装：

```bash
pnpm add -g yapi-to-code-cli
```

安装后再次执行 `yapi-cli --version` 和 `yapi-cli --help`。只有用户明确要求 npm 时才使用 `npm install -g yapi-to-code-cli`。

## 登录态与配置

先执行：

```bash
yapi-cli auth status
```

未配置时执行 `yapi-cli config init`。命令会创建基础配置文件并输出路径；再执行 `yapi-cli config path` 获取路径，打开文件填写：

```json
{
  "host": "https://yapi.example.com",
  "username": "",
  "password": "",
  "token": "",
  "cookie": "",
  "loginPath": "/api/user/login",
  "loginMethod": "password",
  "projectId": "",
  "projectIds": [],
  "timeout": 30000
}
```

配置文件默认位于 `~/.config/yapi-to-code/config.json`，权限为 `0600`。`config show` 只显示路径、域名、登录方式和凭证是否存在，不输出密码、token 或 cookie。也可以用 `YAPI_HOST`、`YAPI_USERNAME`、`YAPI_PASSWORD`、`YAPI_TOKEN`、`YAPI_COOKIE` 环境变量覆盖配置。

配置支持多个 profile。默认命中配置文件中的 `currentProfile`，命令行 `--profile <name>` 优先级更高：

```bash
yapi-cli config init --profile 公司
yapi-cli config profile list
yapi-cli config profile use 公司
yapi-cli --profile 个人 auth status
```

profile 之间的账号、cookie、项目 ID 和缓存相互隔离。旧版扁平配置会自动迁移为 `default` profile。

填写账号密码后执行：

```bash
yapi-cli login
yapi-cli auth status
```

标准 YApi 登录接口没有通用的二维码登录协议。若部署方提供 SSO 或扫码登录 URL，先在浏览器完成该部署方的登录，再把获得的 cookie/token 写入配置；CLI 不生成伪造二维码，也不要求 agent 记录凭证。当前稳定入口是配置文件路径、账号密码和 token/cookie。

## 项目缓存与链接查询

在配置中填写 `projectId` 或 `projectIds` 后，CLI 每次启动查询命令都会尝试预热这些项目的元数据和目录/接口树；也可以显式执行：

```bash
yapi-cli warm
```

项目结构默认先请求远程，失败时使用缓存并返回 `source: "cache"` 与 `warning`。接口详情更新频繁，每次优先请求远程，失败时再使用详情缓存。

每个 HTTP 请求失败后最多自动重试 2 次（总计最多 3 次请求），重试间隔递增。重试耗尽后，查询类命令才会尝试使用本地缓存；确认结果中的 `source` 和 `warning`，不要把缓存结果描述为实时数据。

常用查询：

```bash
yapi-cli group list
yapi-cli project list
yapi-cli project tree --project-id 123
yapi-cli api list --category-id 456
yapi-cli api get --api-id 789
yapi-cli api get --url 'https://yapi.example.com/project/1/interface/api/789'
yapi-cli api search --query '/api/user/login'
```

拿到 YApi 链接时优先使用 `api get --url`。页面地址和 API 参数的对应关系如下：

| 页面地址 | 识别结果 | CLI 请求 |
| --- | --- | --- |
| `/project/:projectId/interface/api` | 项目接口页 | `/api/interface/list_menu?project_id=:projectId` |
| `/project/:projectId/interface/api/cat_:categoryId` | 分类页 | `/api/interface/list_cat?page=1&limit=20&catid=:categoryId` |
| `/project/:projectId/interface/api/:apiId` | 单接口页 | `/api/interface/get?id=:apiId` |
| 任意页面带 `?id=:apiId` | 单接口 | `/api/interface/get?id=:apiId` |

CLI 会在结果中返回 `resource.kind`、`resource.projectId`、`resource.id`。分类链接返回分类下的接口摘要；当结果包含多个接口时，结合 PRD 与后端技术方案判断实际调用接口，无法判断时向用户确认，再对选定的接口使用 `api get --api-id <id>`。项目页中的 `activity`、`data`、`members`、`setting`、`wiki` 是项目管理页面，不应当当作接口详情链接。

## 数据映射

成功结果包含 `ok: true`、`data`，并可能包含 `source` 和 `warning`；失败结果写到 stderr，包含 `ok: false` 与 `error`。项目结构按以下关系消费：

```text
group list -> group._id / group.id
project list --group-id <groupId> -> project._id / project.id
project tree --project-id <projectId> -> 分类节点和接口节点
api list --category-id <categoryId> -> 接口摘要和接口 id
api get --api-id <apiId> 或 --url <详情链接> -> 完整接口详情
```

接口详情与当前 VS Code 扩展的映射保持一致：

- `path`、`method`、`title`、`desc`、`markdown`：接口基本信息和注释。
- `req_query`：查询参数，读取 `name`、`required`、`desc`。
- `req_body_other`：JSON 请求体，通常是 JSON 字符串，先解析后映射类型。
- `req_body_form`：表单请求体，按字段数组映射。
- `res_body`：响应体，通常是 JSON 字符串，先解析后映射类型。
- `req_headers`、`req_params`：请求头和路径参数，按目标项目请求封装决定是否生成。

当前扩展的类型映射可作为参考：对象映射为对象类型或 `Record<string, any>`，数组保留元素结构，`integer`/`number` 映射为 `number`，`boolean` 映射为 `boolean`，`string`/`text` 映射为 `string`，`long` 映射为 `string | number`。最终代码应服从目标项目的类型和请求函数约定。

完成标准：`yapi-cli --version` 可用；`auth status` 返回 `authenticated: true`，或明确告知配置文件路径和下一步；查询结果保留原始 YApi 字段，并在使用缓存时保留 `source` 和 `warning`。
