# 周末错题本 · 家庭版（Family Wrong Notebook）

> 面向初高中家庭的自托管 AI 错题整理与周末微练系统：**整份扫描 PDF 自动挑错 + 去红蓝笔迹裁图 + 每周一键生成 ≤10 题（30 分钟内）原题与变式可打印 Word 小卷 + 双模批改反馈闭环。**

基于开源项目 [wttwins/wrong-notebook](https://github.com/wttwins/wrong-notebook) (`v1.9.1`) 深度改造，专为平时住校/忙碌、只有周末有空复盘错题的家庭场景设计。

---

## 为什么做这个项目？

很多家庭都会把孩子的错题本、试卷扫描成 PDF，但往往面临四个现实卡点：
1. **录入太累**：一叠试卷几十页，手动一题题拍照、框选裁剪根本坚持不下去；
2. **配图带答案**：物理光路图、实验图上往往画满了红笔订正或原答案，直接打印重做会“剧透”；
3. **刷题太重**：孩子周末时间紧张，一次性导出一百道错题根本做不完，需要的是**30 分钟内搞定 10 道高价值题**；
4. **做了没闭环**：纸质卷做完后，错题本不知道哪些题已经真正掌握、哪些题下周还要出变式死磕。

---

## 核心特性

```mermaid
flowchart LR
  A["上传整份扫描 PDF"] --> B["自动拆页 + 视觉挑错<br/>去除配图红蓝笔迹"]
  B --> C["一键勾选入库<br/>自动匹配单元与知识点"]
  C --> D["周末一键组卷<br/>≤10 题（原题+变式）"]
  D --> E["下载 Word (.docx)<br/>或网页 A4 打印"]
  E --> F["批改与反馈<br/>10秒快选 / 拍照 AI 批改"]
  F -->|"推进复习状态机"| C
```

1. **整份扫描 PDF 自动视觉挑错 + 去红蓝笔迹裁图**
   - 内置 `poppler-utils` (`pdftoppm`) 与 `sharp`：上传整份试卷/练习册扫描 PDF，后台自动逐页调用多模态大模型（支持 DeepSeek Flash、OpenAI 兼容接口）识别红/蓝笔叉圈、订正及漏批错题；
   - 自动按归一化坐标裁剪物理光路图、实验装置图与坐标图，并**滤除红蓝批注墨水**生成干净打印图（`cleanImageUrl`），保留原图存档；
   - 基于文件哈希 + 页码题号幂等去重，避免重复导入。

2. **周末 ≤10 题（30 分钟内）智能组卷**
   - 一键按科目（英语 / 物理 / 数学 / 语文等）均衡抽取，默认上限 10 题（支持 6/8/10 题切换）；
   - 同知识点在同一张试卷内最多抽 1 道原题，避免重复刷同一类题；
   - 自动匹配或实时生成相似知识点**变式题**，内置分年级/教材防超纲约束（例如严禁给初二学生使用高中公式），物理图题支持“共用去批注原图 + 换角度设问”。

3. **一键下载可打印 Word（`.docx`）与网页 A4 打印**
   - 第 1–2 页为干净作答卷（无原错答、无内部字段泄露）；
   - 强制分页后文末附带参考答案、解析、避坑提醒以及 1–10 题快捷批改格，直接双面打印即可给孩子做。

4. **双模批改反馈闭环**
   - **⚡ 10 秒手动快选**：默认全对，只需把孩子做错或看提示的 1–3 道题点选为「提示后对」或「仍做错」（可选填错因备注）；
   - **📷 拍照上传纸卷 AI 批改**：把孩子写完的纸质小卷拍 1–3 张照片上传，AI 自动比对答案预填 1–10 题批改结果，家长核对一遍即可提交；
   - **周末轮次状态机**：提交反馈后自动推进每道题的掌握阶段（`新错题 → 待巩固[下周出变式] → 抽查期[3周后抽查] → 已掌握[移出日常卷]`）。

5. **清爽三标签工作台 & 多账号隔离**
   - **周末小卷 / 扫描 PDF 入库 / 错题库** 三标签清晰分区，顶部实时展示总池与各阶段数量；
   - 家长账号可切换管理多名孩子，孩子账号登录后只能查看和练习自己的错题与试卷；
   - 模型配置、教材章节进度与备份导出统一收纳在右上角「设置」弹窗，所有数据保存在本地 SQLite。

---

## 快速部署（Docker Compose）

### 1. 准备环境变量

```bash
git clone https://github.com/yayum820/family-wrong-notebook.git
cd family-wrong-notebook
cp .env.example .env
```

编辑 `.env`，至少修改以下项：
- `NEXTAUTH_SECRET`：用 `openssl rand -base64 32` 生成随机密钥；
- `NEXTAUTH_URL`：填写实际访问地址（如 `http://192.168.1.10:3000` 或你的 HTTPS 域名）；
- `BOOTSTRAP_ADMIN_PASSWORD` / `BOOTSTRAP_GRADE7_PASSWORD` / `BOOTSTRAP_GRADE8_PASSWORD`：设置 12 位以上的初始账号密码。

### 2. 启动服务

```bash
docker compose up -d --build
```

服务启动后会自动执行 Prisma SQLite 数据库迁移、初始化系统知识点标签和家庭账号：
- 默认管理员登录账号：`admin@localhost`（家长管理端）
- 默认学生登录账号：`grade7@family.local`、`grade8@family.local`

### 3. 配置视觉大模型

打开网页 `http://localhost:3000/family` 使用家长账号登录，点击右上角 **「设置 → 模型设置」**，填写支持图片输入的 OpenAI 兼容接口（推荐配置 **DeepSeek Flash**：接口 `https://api.deepseek.com/v1`，模型 `deepseek-flash`），保存后即可使用扫描 PDF 整理、拍照批改和智能变式出题。

---

## 批量导入本地扫描 PDF（可选）

如果已有大量历史扫描 PDF，可以直接在容器内运行批量整理脚本，一次性按文件名识别学科与单元并整理入库：

```bash
docker cp ./my-pdfs family-wrong-notebook:/tmp/ingest_pdfs
docker exec family-wrong-notebook node /app/scripts/ingest-local-pdfs.js /tmp/ingest_pdfs <孩子的userId>
```

---

## 本地开发与测试

```bash
npm install --legacy-peer-deps
npx prisma generate
npx prisma migrate deploy

# 运行核心单元测试（AI 校验、PDF 清洗、Word 生成、周末状态机）
npx vitest run src/__tests__/unit/family-weekend-pipeline.test.ts \
  src/__tests__/unit/family-ai.test.ts \
  src/__tests__/unit/family-ai-evals.test.ts \
  src/__tests__/unit/family.test.ts \
  src/__tests__/unit/family-increment.test.ts

# 生产构建
npm run build
```

---

## 技术栈

- **框架**：Next.js 16 (App Router) + React 19 + TypeScript + Tailwind CSS v4
- **数据库**：Prisma + SQLite
- **文档与图像处理**：`poppler-utils` (`pdftoppm`)、`sharp`、`docx`
- **AI 能力**：OpenAI SDK（兼容 DeepSeek Flash 等多模态接口）+ Zod 结构化校验 + `jsonrepair` 容错

---

## 致谢

本项目基于开源错题本 [wttwins/wrong-notebook](https://github.com/wttwins/wrong-notebook) (`v1.9.1`) 进行家庭场景化改造，感谢原作者提供的优秀基础架构。
