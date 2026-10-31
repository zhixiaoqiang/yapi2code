# yapi-to-code-cli

面向 agent 和自动化脚本的 YApi 查询 CLI。CLI 只负责认证和读取 YApi 文档，返回结构化 JSON；代码生成由调用方结合目标项目自行决定。

## 安装

```bash
npm install -g yapi-to-code-cli
```

## 配置

凭证可以通过环境变量提供，也可以写入用户级配置文件：

```bash
export YAPI_HOST=https://yapi.example.com
export YAPI_USERNAME=your-account
export YAPI_PASSWORD=your-password
yapi-cli config init
yapi-cli login
```

也支持 `YAPI_TOKEN` 或 `YAPI_COOKIE`。`config show` 不会打印任何凭证，配置文件默认位于 `~/.config/yapi-to-code/config.json`，权限为 `0600`。

检查登录态和配置路径：

```bash
yapi-cli auth status
yapi-cli config path
```

配置支持多个账号 profile：

```bash
yapi-cli config init --profile 公司
yapi-cli config profile list
yapi-cli config profile use 公司
yapi-cli --profile 个人 api get --url 'https://yapi.example.com/project/1/interface/api/100'
```

在配置中填写 `projectId` 或 `projectIds` 后执行 `yapi-cli warm`，CLI 会预热项目结构缓存。接口详情可以直接使用 YApi 链接：

```bash
yapi-cli api get --url 'https://yapi.example.com/project/1/interface/api/100'
```

## 查询

```bash
yapi-cli group list
yapi-cli project list
yapi-cli project tree --project-id 1
yapi-cli api list --category-id 10
yapi-cli api get --api-id 100
yapi-cli api search --query /api/user/login
```

项目、目录和接口列表默认先刷新远程数据；刷新失败时使用本地缓存，并在 JSON 结果中返回 `source: "cache"` 与 `warning`。接口详情也会缓存，便于离线恢复。

单次 HTTP 请求失败后最多自动重试 2 次（总计最多 3 次）；重试耗尽后，查询命令再尝试从缓存回退。
