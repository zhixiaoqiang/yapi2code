# YApi CLI 与 Agent Skill 使用指南

本文与飞书文档《YApi CLI 与 Agent Skill 使用指南》同步，文档地址：

<https://ecnj5070ng8v.feishu.cn/docx/LlQid2tgfoapdNxOoRvcPc9fnxc>

## 能力概览

yapi-to-code-cli 用于让 agent 或自动化脚本读取 YApi 文档。CLI 负责安装检查、认证、页面链接识别、项目结构缓存和接口详情查询；业务代码生成由 agent 结合当前项目、PRD 和后端技术方案自行判断。

## 安装 CLI 与 Skill

发布后优先使用 pnpm：

```bash
pnpm add -g yapi-to-code-cli
yapi-cli --version
yapi-cli --help
```

从当前仓库集成 Skill：

```bash
pnpm install
mkdir -p ~/.agents/skills
cp -R packages/yapi-cli/skills/yapi-cli ~/.agents/skills/
```

安装 Skill 后重新打开 agent 会话。CLI 包已声明 @inquirer/prompts，npm 安装时会自动安装运行依赖。

## 登录与配置

```bash
yapi-cli auth status
yapi-cli config init
yapi-cli login
yapi-cli auth status
```

默认配置文件为 ~/.config/yapi-to-code/config.json，权限为 0600。配置包含域名、账号、密码、Token、Cookie、登录方式和项目 ID：

```json
{
  "currentProfile": "default",
  "profiles": {
    "default": {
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
  }
}
```

loginMethod 为 password 时先尝试普通登录，为 ldap 时先尝试 LDAP 登录；失败后继续尝试另一种方式，成功后立即停止。两种方式都失败时，CLI 返回两个登录接口和脱敏错误摘要。

也可以使用环境变量覆盖配置：YAPI_HOST、YAPI_USERNAME、YAPI_PASSWORD、YAPI_TOKEN、YAPI_COOKIE、YAPI_PROFILE。

## Profile

不同账号使用不同 profile，账号、Cookie、项目 ID 和缓存相互隔离：

```bash
yapi-cli config init --profile 公司
yapi-cli config profile list
yapi-cli config profile use 公司
yapi-cli --profile 个人 auth status
yapi-cli --profile 公司 api get --url 'http://yapi.example.com/project/1/interface/api/100'
```

默认使用配置中的 currentProfile，命令行 --profile 只覆盖当前命令。旧版扁平配置会自动兼容为 default profile。

## 根据页面链接读取 YApi

```bash
yapi-cli api get --url 'http://yapi.example.com/project/332/interface/api/cat_17694'
```

页面地址与请求映射：

| 页面地址 | 识别结果 | CLI 请求 |
| --- | --- | --- |
| /project/:projectId/interface/api | 项目接口页 | /api/interface/list_menu?project_id=:projectId |
| /project/:projectId/interface/api/cat_:categoryId | 分类接口页 | /api/interface/list_cat?page=1&limit=1000&catid=:categoryId |
| /project/:projectId/interface/api/:apiId | 单接口页 | /api/interface/get?id=:apiId |
| 任意页面带 ?id=:apiId | 单接口 | /api/interface/get?id=:apiId |

结果中的 data.resource 会包含 kind、projectId 和 id，原始接口数据位于 data.data。分类页可能包含多个接口，应结合 PRD 和后端方案选择；无法判断时向用户确认。

项目页的 activity、data、members、setting、wiki 是项目管理页面，不应当当作接口详情读取。

## 缓存与重试

项目结构变化较少，接口详情更新较频繁：

```bash
yapi-cli warm
yapi-cli project tree --project-id 332
```

每个 HTTP 请求失败后最多重试 2 次，总计最多 3 次，等待间隔为 150ms、300ms。重试耗尽后，查询命令才回退到本地缓存。

- source: remote：本次读取远程数据。
- source: cache：远程失败后使用缓存，并附带 warning。

当前使用 JSON 文件缓存，数据量较小时读取直接、易排查；需要大规模索引、复杂搜索、并发写入或历史版本时再考虑 SQLite。

## 数据映射

CLI 返回原始 YApi 字段，agent 结合目标项目决定最终实现：

| 字段 | 用途 |
| --- | --- |
| path、method、title、desc、markdown | 请求路径、HTTP 方法、注释和业务说明 |
| req_query | 查询参数，读取 name、required、desc |
| req_body_other | JSON 请求体，通常是 JSON 字符串，先解析 |
| req_body_form | 表单请求体字段数组 |
| res_body | 响应体，通常是 JSON 字符串，先解析 |
| req_headers、req_params | 请求头和路径参数 |

基础类型参考：integer/number -> number，boolean -> boolean，string/text -> string，long -> string | number；对象保留属性结构，数组保留元素结构。

## Agent 使用顺序

1. 检查 yapi-cli，不存在时使用 pnpm add -g yapi-to-code-cli。
2. 执行 yapi-cli auth status，必要时初始化或切换 profile。
3. 对用户提供的项目、分类或接口链接执行 api get --url。
4. 分类结果包含多个接口时，结合 PRD 和后端方案选择；无法判断时向用户确认。
5. 检查 source 和 warning，区分远程数据与缓存数据。
6. 读取选定接口的完整详情，再结合目标项目生成代码。
