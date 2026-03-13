**简体中文** | [**English**](./README_EN.md)

## 网页转 PDF 接口文档

该服务提供一个 RESTful API，可将指定网页生成 PDF 文件，并以 Base64 编码的形式返回。

## 新特性 (v2)

- 浏览器单例模式，服务启动时初始化，支持崩溃自动重建
- 页面池复用，减少每次请求的启动开销
- 并发控制和任务队列，防止过载
- 完整的 URL 安全校验和 SSRF 防护
- 优雅关闭支持 (SIGINT/SIGTERM)
- 结构化日志输出
- 统一的错误响应格式

## Docker 部署

```bash
docker run -itd -p 3000:3000 -e BROWSER_NO_SANDBOX=true hj212223/generatepdf:latest
```

> ⚠️ 注意：`BROWSER_NO_SANDBOX=true` 是为了在 Docker 容器环境中运行，存在安全风险，请仅在可信环境中使用。

## 请求方式

- **方法**：`POST`
- **接口地址**：`/generatepdf`

## 请求头

```
Content-Type: application/json
```

## 请求体示例

```json
{
    "url": "https://pkg.go.dev/strings"
}
```

## 成功响应

```json
{
    "message": "ok",
    "code": "success",
    "data": "JVBERi0xLj4..."
}
```

- `message`：成功信息
- `code`：成功状态码，固定为 `"success"`
- `data`：以 Base64 编码的 PDF 文件数据

---

## 异常响应

```json
{
    "message": "Navigation timeout",
    "code": "failure",
    "data": ""
}
```

- `message`：异常信息
- `code`：状态码，可能的值:
  - `"failure"` - 通用失败
  - `"validation_error"` - 参数验证失败
  - `"queue_full"` - 任务队列已满
  - `"timeout"` - 任务超时
- `data`：失败时为空字符串

---

## 健康检查接口

```
GET /health
```

返回服务状态和统计信息。

---

## 示例代码

使用 `curl` 命令的示例：

```bash
curl -X POST \
  -H "Content-Type: application/json" \
  -d '{"url":"https://pkg.go.dev/strings"}' \
  http://localhost:3000/generatepdf
```

返回的 Base64 数据可使用以下命令转换回 PDF 文件：

```bash
echo "JVBERi0xLj4..." | base64 --decode > output.pdf
```

---

## 环境变量配置

| 变量名 | 默认值 | 说明 |
|--------|--------|------|
| `PORT` | `3000` | 服务监听端口 |
| `BROWSER_POOL_SIZE` | `5` | 页面池大小 |
| `MAX_CONCURRENCY` | `5` | 最大并发渲染任务数 |
| `MAX_QUEUE_SIZE` | `20` | 任务队列最大长度 |
| `PAGE_GOTO_TIMEOUT_MS` | `30000` | 页面加载超时 (ms) |
| `PDF_TIMEOUT_MS` | `30000` | PDF生成超时 (ms) |
| `TASK_TIMEOUT_MS` | `60000` | 任务总超时 (ms) |
| `PAGE_GOTO_RETRY` | `2` | 页面加载重试次数 |
| `BROWSER_NO_SANDBOX` | `false` | 是否启用 --no-sandbox 模式 (⚠️ 安全风险) |
| `ALLOWED_DOMAINS` | (空) | 允许的域名列表，逗号分隔，例如 `example.com,google.com` |
| `BLOCKED_DOMAINS` | (空) | 禁止的域名列表，逗号分隔 |
| `ENABLE_SSRF_PROTECTION` | `true` | 是否启用SSRF防护 |
| `PDF_FORMAT` | `A4` | PDF格式 |
| `PDF_SCALE` | `0.5` | PDF缩放比例 |

---

## 安全说明

### 高风险参数 (已默认禁用)

以下参数默认已禁用，仅在特殊环境下需要显式启用：

| 参数 | 说明 | 风险 |
|------|------|------|
| `--no-sandbox` | 需要设置 `BROWSER_NO_SANDBOX=true` 启用 | 禁用浏览器沙箱，可能导致恶意网页逃逸 |
| `--disable-web-security` | 已完全移除 | 允许跨域请求，可能导致安全漏洞 |
| `--ignore-certificate-errors` | 已完全移除 | 忽略SSL证书错误，可能导致中间人攻击 |
| `--allow-insecure-localhost` | 已完全移除 | 允许不安全的localhost连接 |

### URL安全校验

- 只允许 `http://` 和 `https://` 协议
- 禁止 `file://`、`ftp://`、`data://`、`javascript:` 等危险协议
- 支持域名白名单和黑名单配置
- 默认启用SSRF防护

### SSRF防护

默认禁止访问以下地址：
- `localhost`, `127.0.0.1`, `0.0.0.0`, `::1`
- 内网网段 (`10.x.x.x`, `172.16-31.x.x`, `192.168.x.x`, `fc00::/7`)
- 本地链接地址 (`169.254.x.x`, `fe80::/10`)
- 云厂商元数据服务 (`169.254.169.254`)

---

## Star History

[![Star History Chart](https://api.star-history.com/svg?repos=hj21222/generatepdf&type=Timeline)](https://star-history.com/#hj21222/generatepdf&Timeline)
