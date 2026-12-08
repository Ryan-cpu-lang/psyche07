# 异常精神状态研究总局 · 临床档案库

> BUREAU OF ANOMALOUS COGNITION · PSYCHE-07
> 一个以「机密临床档案」为外壳的虚构恐怖主题网站。所有机构、病例、数据与人物均不存在，仅作展示与体验。

## 打开方式

**直接双击 `index.html` 即可。**纯静态站点，无依赖、无构建、无需联网，也不会向任何服务器发送数据。

- 建议使用 Chrome / Edge；手机浏览器同样适配。

## 两个登录入口（当前状态）

| 入口 | 认证方式 | 账号 |
|---|---|---|
| 主站内置 `index.html#/login` | 本地演示（`js/auth.js`） | 编号 `07-DELTA` / 凭证 `psyche07`，或点「注册」建本地账号（只存本机） |
| 独立登录页 `login.html` | **云端 Supabase**（朋友搭建） | 观测员编号 → 自动映射为 `编号@example.com`；需先在页面注册 |

云端登录页目前的行为：

- Supabase 项目：`nxncqhyxjcoyarftnorp.supabase.co`；认证走 GoTrue `/auth/v1/token`、`/auth/v1/signup`、`/auth/v1/logout`。
- 用户资料读 `profiles` 表（`username` / `minecraft_name` / `role`），登录成功后写入会话。
- 会话键为 `psyche.login.session.v2`，含 access_token / refresh_token / 过期时间；页面加载时自动刷新令牌。
- 连续 5 次失败锁 30 秒；服务端 400/401 会被映射成「编号或凭证不正确」。
- `redirectUrl` 目前留空：登录成功停在结果面板。填成 `index.html#/overview` 即可登录后直接进站。
- **两套登录尚未打通**：在 `login.html` 登录成功，不会自动让主站认账。要打通，要么把云端逻辑搬进 `js/auth.js`，要么让主站入口改成 `login.html`。
- Supabase 的 publishable key 出现在前端属正常设计；真正的权限控制必须依赖 RLS / 服务端校验，不能只靠页面。

> 主站内置登录页（`#/login`）的「接入云端」配置见下方 `js/auth.js`。

## 主站内置登录页（`index.html#/login`）

- 前端本地认证：编号 + 凭证 + 图形核验码；支持保持登录；5 次失败锁 30 秒；注册 / 找回 / 路由守卫 / 退出登录。
- 演示账号：`07-DELTA` / `psyche07`。
- 想接到自建 API 时，改 `js/auth.js` 顶部这一处即可：

```js
var CONFIG = {
  mode: 'api',                          // 从 'local' 改成 'api'
  apiBase: 'https://your-server.com',   // 你的服务地址
  loginPath: '/api/auth/login',         // POST { id, password } -> { token, user }
  registerPath: '/api/auth/register',   // POST { id, name, password } -> { token, user }
  mePath: '/api/auth/me',               // GET  Authorization: Bearer <token> -> { user }
  logoutPath: '/api/auth/logout'        // POST Authorization: Bearer <token>
};
```

`user` 需要包含：`id`、`name`、`level`（1–5，影响权限展示）。接口返回的 `token` 会存进 localStorage/sessionStorage，并在登出时调用 `logoutPath`。

> 本地模式的密码只是前端轻量散列，仅用于演示，不能当真实安全方案。接上云端后，密码校验与锁定策略应当由服务端负责。

## 页面

| 路由 | 内容 |
|---|---|
| `/` | 着陆页：自检启动动画、局徽、机密等级、打字机引语 |
| `#/overview` | 总览态势：在册/活跃/失联/污染指数、区域态势、值班终端、每日简报、最新档案 |
| `#/cases` | 病例档案：12 份档案，支持搜索、等级筛选、状态筛选，点开看完整病历 |
| `#/spectrum` | 症状图谱：五维认知偏移雷达图、症状分布、分级构成 |
| `#/logs` | 观测日志：终端式实时日志，可按 警报/观测/系统 过滤，自动滚动 |
| `#/self-test` | 症状自测：6 道题 → 偏移值 / 分级 / 档案编号，可复制结果（本地保存） |
| `#/chat` | 内网通讯：B 区值班频道，可发消息；默认本地频道，接上 Supabase 后自动走云端 |
| `#/about` | 研究须知：机构简介、值班守则、免责声明、真实心理援助热线 |

> 总览页顶部新增「值班签到」：连续天数记录在本地，签到会提示观测积分。

## 互动与内网通讯

- **值班签到**（总览页顶部）：记录连续签到天数，跨天自动续接，当天重复点击会提示已签到。
- **症状自测**（`#/self-test`）：6 道题，按最近 7 天真实感受作答；结果给出 0–18 偏移值、五档分级、档案编号，可一键复制。只存本机，不上传。
- **内网通讯**（`#/chat`）：单个频道「#B 区值班频道」。
  - 默认**本地频道**：消息存在浏览器 + `BroadcastChannel` 同源多标签同步，发送后偶尔会有“值班护士 / 档案室 / 未知终端”回你两句话。
  - 接上 Supabase 后自动切**云端频道**：读 `messages` 表、每 5 秒轮询新消息，消息写入数据库。
  - 云端模式需要：① 云端登录会话（在 `login.html` 登录过，同一域名下 localStorage 共享）；② 已经建好 `messages` 表。
- **档案详情彩蛋**：「申请调阅全文」现在可以点，会收到一份驳回批复。

### 开启云端聊天（需要朋友执行一次）

在 Supabase SQL Editor 里执行项目里的 [`supabase/chat.sql`](supabase/chat.sql)：

- 建表 `public.messages`（`channel / author / level / content / created_at`）
- 开启 RLS：所有人可读，**只有登录用户可发**（anon key 不能刷屏）
- 可选：把表加入 `supabase_realtime` 发布，后续可换实时订阅

执行完刷新页面，`#/chat` 右上角会显示「云端频道」。没登录/没建表时自动用本地频道，不影响演示。

## 恐怖感从哪里来

- **视觉**：CRT 扫描线、颗粒噪点、暗角、荧光绿磷光、面板角标、红色警报、故障闪烁。
- **叙事**：病历不是「病人很可怕」，而是「记录本身不对劲」——自动增行的病历、数不对的床位、被归档的归档者。
- **交互**：偶尔的环境低语、标题闪变、未登记访问者提示、可开启的低频环境音（46Hz 嗡鸣）。
- **字体**：中文标题用**宋体**（红头文件的官方感），病历正文用**仿宋**（正式公文 / 纸质病历），数据与编号用 **Courier New**（打字机），界面导航用系统无衬线。不是原站那套 JetBrains Mono 终端字体。

## 字体对照

| 用途 | 字体 |
|---|---|
| 标题、语录、面板标题 | Songti SC / SimSun（宋体） |
| 病历正文、规则、简报 | FangSong / STFangsong（仿宋） |
| 数字、编号、时间戳、日志 | Courier New（打字机） |
| 导航、按钮、标签 | 系统无衬线（MiSans / 苹方 / 微软雅黑） |

全部为系统自带字体，不需要联网加载，也不打包字体文件。

## 快捷键与小功能

- `ESC`：关闭病例详情
- `/`：聚焦病例搜索
- 右上角喇叭按钮：开启/关闭低频环境音（需点击一次，浏览器才允许播放）
- 直接访问 `index.html?probe=1#/overview` 可查看布局诊断信息（开发用）

## 文件结构

```
精神疾病研究档案/
├── index.html          # 入口
├── css/style.css       # 全部样式
├── js/data.js          # 站点文案、12 份病例、日志、图谱数据
├── js/app.js           # 路由、渲染、动效、音频、模态
├── screenshots/        # 预览截图
└── README.md
```

## 重要声明

1. 本站为**虚构创作**，与任何真实医院、研究机构、个人无关。
2. 文中疾病名称仅用于恐怖叙事，不构成任何医学描述、诊断或治疗建议。
3. 如果你或身边的人正在经历持续的情绪困扰、睡眠问题或幻觉，请及时联系专业精神卫生机构（站内「研究须知」页有真实热线）。
