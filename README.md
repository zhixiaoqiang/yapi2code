# YAPI TO CODE
<img src="https://socialify.git.ci/zhixiaoqiang/yapi2code/image?description=1&descriptionEditable=%E4%B8%80%E4%B8%AA%20VS%20Code%20%E6%89%A9%E5%B1%95%EF%BC%8C%E6%94%AF%E6%8C%81%E5%9F%BA%E4%BA%8E%20YAPI%20%E7%94%9F%E6%88%90%20JS%2FTS%2FDart%20%E4%BB%A3%E7%A0%81%EF%BC%8C%E5%BC%80%E7%AE%B1%E5%8D%B3%E7%94%A8%EF%BC%8C%E6%94%AF%E6%8C%81%E8%87%AA%E5%AE%9A%E4%B9%89&font=Inter&forks=1&issues=1&language=1&name=1&owner=1&pattern=Plus&stargazers=1&theme=Light" alt="一个基于 YAPI 生成 TS/Dart 的 VS Code 扩展，无需配置即可浏览所有接口，支持自定义模板" width="640" height="320" />

[marketplace.visualstudio](https://marketplace.visualstudio.com/items?itemName=zhixiaoqiang.yapi-to-code)

<center>
中文|<a href="./README.EN.md">ENGLISH</a>
</center>

## 特性

1. 🙈 0配置、开箱即用
2. 🔥 全接口预览
3. ✨ 内网可用
4. 😼 多种登录方式
5. ⚡️ 高性能
6. ✍️ 支持 js 配置自定义输出
7. ⚡️ 极速的开发体验 - Rspack
8. ...

**TODO:**

- [x] 1. 自定义生成模版 & 切换模版预览
- [ ] 2. 项目组可选 - 加快请求 & 提高性能
- [ ] 3. 请求异步加载
- [x] 4. 优化页面性能
- [ ] 5. 支持自定义解析
- [x] 6. yarn 替换为 pnpm
- [x] 7. 迁移到 Rspack
- [ ] 8. 函数类型检测由 `typescript` 替换为 `ts-morph`，有效减少 90% 体积
- [ ] 9. 支持检测接口定义是否有更新
- [x] 10. tree shaking 优化，减少 40% 体积
- [ ] 11. 支持功能引导：[driver.js](https://github.com/kamranahmedse/driver.js)
- [ ] ...

## 登录 YAPI

初次使用，输入 yapi 的服务地址 & 账号密码，进行登录

<img src="./public/login.png" width="300" alt=""/>

## 使用

登录后，vscode 便拥有了访问 yapi 接口的能力，能够自动把任意接口转化为类型

#### 代码诊断功能

Yapi To Code 对文档中未定义参数类型或返回值类型的接口进行波浪形警告，可以通过快速修复（quick fix）直接添加接口类型到项目中。

<img src="https://qnm.hunliji.com/FnOC3c1bW5bzpRu23iArFXKTrMZH" width="800" alt=""/>

#### 接口浏览器

Yapi To Code 还提供了接口预览的功能，可以通过搜索选择接口对接口类型进行预览，然后把类型复制到项目中。

## CLI 查询

仓库同时提供独立的 `yapi-to-code-cli` npm 包，用于给 agent 或自动化脚本查询 YApi 文档。CLI 只返回结构化接口数据，不负责生成业务代码，调用方可以结合目标项目自行决定生成方式。

```bash
pnpm --filter yapi-to-code-cli test
npm install -g yapi-to-code-cli

export YAPI_HOST=https://yapi.example.com
export YAPI_USERNAME=your-account
export YAPI_PASSWORD=your-password
yapi-cli config init
yapi-cli login
yapi-cli project tree --project-id 1
yapi-cli api get --api-id 100
```

项目结构和接口详情会写入用户级缓存。每次查询优先请求 YApi，远程失败时返回缓存数据，并在 JSON 中标记 `source: "cache"`。

<img src="https://qnm.hunliji.com/FtK9IFJlRvKdPCA4jLNoEXs1xyKO" width="800" alt=""/>

##### 新窗口中打开

默认接口都会在一个窗口预览，有时候需要在新窗口中预览则可以点击如下 Icon

<img src="./public/api-blank.png" width="300" alt=""/>

##### 定向刷新 & 清除

有时候部分接口更新了，需要单独刷新部分的接口则可以在 tree 上按右键进行重新请求操作

清除操作仅静态删除子项内容

<img src="./public/tree-contextMenu.png" width="300" alt=""/>

#### 自定义渲染

工作区配置：可以修改 输出的字段、类型填充的位置等

<img src="./public/config.png" width="300" alt=""/>

</br>

配置文件：`yapi-to-code.config.cjs` **优先级更高**

```js
module.exports = () => {
 return {
  /** 域名：优先取工作区缓存的域名(登录成功的域名) */
  host: 'http://yapi.internal.com',
  /** banner 头部内容，可以填写导入的请求实例等 */
  banner: '',
  /** 生成 res 包含的属性，默认 all, 可指定为 data、custom
   * 'all' | 'data' | 'custom' 
   */
  responseKey: 'all',
  /** 生成 res 指定的属性值，仅当 responseKey 选择 custom 是有效，默认 data, 可指定为任意 key(支持链式：data.result) */
  responseCustomKey: 'data',
  /** resDataTypeContent 放置的位置是外层的 Promise<T> 还是作为请求方法的泛型 post<T>
   * 'outerFunction' | 'fetchMethodGeneric'
   */
  responseTypePosition: 'outerFunction',
  /** 开启自动格式化 */
  format: false,
  /** 缩进使用 tab，或者 双空格 */
  useTab: false,
  /** 自定义生成 request 方法 */
  genRequest(
   {
    comment,
    fnName,
    IReqTypeName,
    IResTypeName,
    requestFnName,
    apiPath,
   },
   data
  ) {
  const params = IReqTypeName ? `data: ${IReqTypeName}` : ''
  const dataContent = IResTypeName ? 'data' : ''
   return (
    `\n${comment}\n
export async function ${fnName}(${params}) {
  return request.${requestFnName}<${IResTypeName}>('${apiPath}', ${dataContent})
}`
   )
  }
 }
}

```

## Webview & VS Code Data Flow.png

<img src="./public/webview-vscode-data-flow.png" alt="Webview & VS Code Data Flow" />

## 开发调试

> 需要依赖 src/server src/webview 的资源

### 编译前置依赖

#### Rspack ⚡️⚡️⚡️

```bash
pnpm i
cd src/server && pnpm start
cd src/webview && pnpm start
```

### 选择 Client + Server

<img src="./public/debug.png" alt="debug" />

> Tips: node 日志在源码编辑器的调试控制台查看，webview 日志在唤起的编辑器唤起 devtool 查看

## 打包发布

> 通过 vsce 打包发布 VS Code Extension

```bash
pnpm package

pnpm pub
```
