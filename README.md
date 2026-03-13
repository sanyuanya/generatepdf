**简体中文** | [**English**](./README_EN.md)

## 网页转 PDF 接口文档

该服务提供一个 RESTful API，可将指定网页生成 PDF 文件，并以 Base64 编码的形式返回。

## 主要特性

- **浏览器单例管理**：整个服务只维护一个可复用的 browser 实例
- **页面池复用**：实现页面池管理，避免每次请求都新建页面
- **并发控制**：支持并发限制和任务队列，防止服务过载
- **安全加固**：SSRF 防护、协议校验、域名限制
- **优雅关闭**：支持 SIGINT/SIGTERM 信号处理，安全释放资源
- **超时重试**：页面加载支持可配置超时和重试机制

## Docker 部署

```bash
docker run -itd -p 3000:3000 \
  -e BROWSER_POOL_SIZE=3 \
  -e MAX_CONCURRENCY=5 \
  -e MAX_QUEUE_SIZE=100 \
  hj212223/generatepdf:latest
```

## 环境变量配置

| 变量名 | 默认值 | 说明 |
|--------|--------|------|
| `PORT` | 3000 | 服务端口 |
| `HOST` | 0.0.0.0 | 服务监听地址 |
| `BROWSER_POOL_SIZE` | 3 | 页面池大小 |
| `MAX_CONCURRENCY` | 5 | 最大并发处理数 |
| `MAX_QUEUE_SIZE` | 100 | 任务队列最大长度 |
| `PAGE_GOTO_TIMEOUT_MS` | 30000 | 页面加载超时时间(毫秒) |
| `PDF_TIMEOUT_MS` | 60000 | PDF 生成超时时间(毫秒) |
| `RETRY_ATTEMPTS` | 2 | 页面加载重试次数 |
| `RETRY_DELAY_MS` | 1000 | 重试延迟基数(毫秒) |
| `ENABLE_NO_SANDBOX` | false | 是否启用 --no-sandbox(容器环境可能需要) |
| `ENABLE_DANGEROUS_ARGS` | false | 是否启用危险参数(生产环境不建议) |
| `URL_ALLOWLIST` | null | 允许的域名列表，逗号分隔，如 `example.com,*.example.com` |
| `URL_DENYLIST` | null | 禁止的域名列表，逗号分隔 |
| `PDF_FORMAT` | A4 | PDF 页面格式 |
| `PDF_SCALE` | 100 | PDF 缩放比例(百分比) |
| `PDF_PRINT_BACKGROUND` | true | 是否打印背景 |

## 安全说明

### 默认安全配置

服务默认启用以下安全限制：

1. **协议限制**：只允许 `http://` 和 `https://`，禁止 `file://`、`ftp://`、`data://`、`javascript:` 等危险协议
2. **SSRF 防护**：禁止访问以下地址：
   - localhost, 127.0.0.1, 0.0.0.0, ::1
   - 内网网段 (10.x.x.x, 172.16-31.x.x, 192.168.x.x)
   - 链路本地地址 (169.254.x.x, fe80::, fc00::)
   - 云厂商 metadata 地址
3. **危险参数默认禁用**：`--disable-web-security`、`--ignore-certificate-errors` 等参数默认不启用

### 容器环境配置

如果在 Docker 容器中运行遇到权限问题，可以设置：

```bash
# 仅当容器环境需要时启用
docker run -itd -p 3000:3000 \
  -e ENABLE_NO_SANDBOX=true \
  hj212223/generatepdf:latest
```

**警告**：`--no-sandbox` 会降低浏览器的安全隔离，仅在受信任的容器环境中使用。

## 请求方式

- **方法**：`POST`
- **接口地址**：`/generatepdf`

## 请求头

```
Content-Type: application/json
```

## 请求体

### 必需参数

| 字段 | 类型 | 说明 |
|------|------|------|
| `url` | string | 要转换为 PDF 的网页 URL |

### 可选参数

| 字段 | 类型 | 默认值 | 说明 |
|------|------|--------|------|
| `format` | string | A4 | PDF 页面格式 |
| `scale` | number | 1 | 缩放比例(0.1-2.0) |
| `printBackground` | boolean | true | 是否打印背景 |
| `margin` | object | - | 页面边距 |
| `margin.top` | string | 50px | 上边距 |
| `margin.left` | string | 40px | 左边距 |
| `margin.right` | string | 40px | 右边距 |
| `margin.bottom` | string | 50px | 下边距 |
| `waitUntil` | string | networkidle2 | 页面加载完成条件 |
| `timeout` | number | 30000 | 页面加载超时(毫秒) |

### 请求体示例

```json
{
    "url": "https://pkg.go.dev/strings"
}
```

### 完整参数示例

```json
{
    "url": "https://pkg.go.dev/strings",
    "format": "A4",
    "scale": 1.0,
    "printBackground": true,
    "margin": {
        "top": "50px",
        "left": "40px",
        "right": "40px",
        "bottom": "50px"
    },
    "waitUntil": "networkidle2",
    "timeout": 30000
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

## 错误响应

### URL 验证失败

```json
{
    "message": "Access to 'localhost' is not allowed.",
    "code": "validation_error",
    "data": "",
    "errorCode": "INVALID_URL"
}
```

### 服务器繁忙

```json
{
    "message": "Server is busy. Queue limit (100) reached.",
    "code": "failure",
    "data": "",
    "errorCode": "SERVER_BUSY"
}
```

### 导航超时

```json
{
    "message": "Navigation failed after 3 attempts: TimeoutError...",
    "code": "failure",
    "data": "",
    "errorCode": "TIMEOUT_ERROR"
}
```

## 健康检查

```bash
curl http://localhost:3000/health
```

响应示例：

```json
{
    "status": "healthy",
    "browser": "connected",
    "pool": {
        "poolSize": 3,
        "available": 2,
        "active": 1,
        "queueLength": 0
    }
}
```

## 示例代码

以下是一个使用 `curl` 命令的示例：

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

## 项目结构

```
src/
├── index.ts              # 服务入口
├── config.ts             # 配置管理
├── logger.ts             # 日志工具
├── browser/
│   ├── manager.ts        # Browser 单例管理
│   └── page-pool.ts      # 页面池和并发控制
├── security/
│   └── url-validator.ts  # URL 安全校验
├── services/
│   └── pdf-service.ts    # PDF 生成服务
└── routes/
    └── pdf-route.ts      # API 路由
```

## Star History

[![Star History Chart](https://api.star-history.com/svg?repos=hj21222/generatepdf&type=Timeline)](https://www.star-history.com/#hj21222/generatepdf&Timeline)
