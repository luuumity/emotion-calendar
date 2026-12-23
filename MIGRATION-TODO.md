# 迁移与上线收尾清单（临时）

> **临时文档**：用于腾讯云迁移与上线收尾，完成后删除，或把仍有价值的内容并入 [DEPLOY-TENCENT.md](./DEPLOY-TENCENT.md) / [DEPLOY-ALI.md](./DEPLOY-ALI.md)。

当前状态：腾讯云已作为唯一数据源（应用、systemd、Nginx、本地备份、COS 备份均跑通）；阿里云香港已停写并完成最终同步；ICP 备案已通过，等待公安联网备案；`emotion.cinnamon.xin` 尚未恢复解析，腾讯侧暂用 IP `42.194.247.104` 访问；公开注册与公开分享已关闭。

---

## 1. ICP 备案（已完成）

- [x] 确认域名 `cinnamon.xin` 已完成实名认证，持有者与备案主体一致
- [x] 确认 `.xin` 后缀能在腾讯云备案系统通过校验
- [x] 腾讯云账号完成实名认证
- [x] 轻量实例状态正常，剩余时长满足备案要求，生成**备案授权码**
- [x] 准备主体证件、负责人信息、手机号、邮箱、应急联系方式
- [x] 按管局要求完成人脸 / 视频核验
- [x] 网站名称、服务内容按**个人非经营性**填写
- [x] 提交备案并等待管局审核
- [x] 收到 ICP 备案号

注意事项：

- 备案按**主体住所地**归属管局，不按服务器地域。
- 网站简介口径为个人生活与心情随笔、个人作品、学习笔记、家庭日常记事；仅限本人查看使用，不面向公众开放注册和访问。
- 域名解析仍需等公安备案准备阶段再恢复，当前继续用 IP 访问。

---

## 1.1 公安联网备案（下一步）

- [ ] 把 ICP 备案号写入服务器 `.env.production` 的 `ICP_NUMBER`，确认页脚展示并链接到工信部备案系统
- [ ] 确认公开注册已关闭：`ALLOW_REGISTRATION=0`
- [ ] 确认公开分享已关闭：`ALLOW_PUBLIC_SHARE=0`
- [ ] 在阿里云 DNS 添加 A 记录：`@`、`emotion` → `42.194.247.104`
- [ ] 解析生效后申请 HTTPS 证书，并设置 `COOKIE_SECURE=1`
- [ ] 用域名验证网站可正常访问，首页底部有 ICP 备案号
- [ ] 打开 [全国互联网安全管理服务平台](https://www.beian.gov.cn)，注册并选择属地（按主体住所地 / 常住地，广东需按当地网安要求准备居住证等材料）
- [ ] 填写主体信息、网站信息（网站名称与 ICP 一致：个人记录与作品主页；域名 `cinnamon.xin`；IP `42.194.247.104`；接入商腾讯云）
- [ ] 上传身份证、域名证书、ICP 备案号截图、网站首页截图、安全责任书等材料
- [ ] 等待审核，通过后下载公安备案号并加入页脚
- [ ] 办理公安联网备案后，页面底部同时展示 ICP 备案号与公安备案号

注意：

- 公安备案审核通常会访问域名，需先恢复解析并签发证书。
- 有账号登录如实填写；使用范围写“仅本人使用，不面向公众开放注册和访问”。
- 审核期间不要开放公开注册或公开分享；相关代码已提交（`5308c0b`），回滚标签为 `pre-icp-audit`，开关见 `ALLOW_REGISTRATION`、`ALLOW_PUBLIC_SHARE`。

---

## 2. 域名与 HTTPS

- [ ] DNS 添加 A 记录：`cinnamon.xin`、`emotion.cinnamon.xin` → `42.194.247.104`（`www` 可选）
- [ ] 验证解析：`dig +short cinnamon.xin`、`dig +short emotion.cinnamon.xin`
- [ ] 安装 certbot：`apt-get install -y certbot python3-certbot-nginx`
- [ ] 申请证书：`certbot --nginx -d cinnamon.xin -d emotion.cinnamon.xin --redirect --keep-until-expiring`
- [ ] 把 certbot 写入的监听改为 HTTP/2，`nginx -t && systemctl reload nginx`
- [ ] 验证：`curl -sI --http2 https://emotion.cinnamon.xin | head -1` 应为 `HTTP/2 200`
- [ ] `.env.production` 改 `COOKIE_SECURE=1`，`systemctl restart emotion-calendar`
- [ ] 浏览器验证 HTTPS 下登录、刷新后会话保持
- [ ] 确认 `certbot.timer` 正常：`systemctl status certbot.timer --no-pager`

注意：

- 从 IP 换成域名后，旧 Cookie 失效，需要重新登录。
- Web Push 订阅绑定 origin，换域名后旧订阅作废，需要用户重新开启一次；VAPID 密钥不用更换。

---

## 3. 回归测试

### 3.1 现在就能测（IP 访问，`COOKIE_SECURE=0`）

- [ ] 注册、登录、退出；两个账号数据互不串
- [ ] 月视图：日期色块、我的/对方对照、情绪曲线、同感指数
- [ ] 日视图：扭蛋机拖拽、物理碰撞、点击扭蛋查看/编辑理由、分值微调
- [ ] 授权：生成「仅颜色」和「颜色 + 理由」凭证，对方兑换后只读，撤销后立即失效
- [ ] 聊一聊：发送消息、链接读取、待确认提议（事实 / 标签 / 报告 / 新增某天的球）、编辑后采纳、作废
- [ ] 设置 → 长期记忆：增删改、置顶、对另一半可见开关
- [ ] AI 报告：单人报告、双人报告、增量水位
- [ ] 标签、设置、每日提醒开关（先看界面，不测真实推送）
- [ ] 手动跑一次本地备份脚本，检查 `backups/` 产物
- [ ] 手动跑一次 COS 备份脚本，检查云端对象
- [ ] 用手机浏览器检查布局与操作

### 3.2 域名证书生效后再测

- [ ] HTTPS 下登录、Cookie `Secure` 生效
- [ ] PWA「添加到主屏幕」、独立窗口启动
- [ ] Web Push：订阅、测试通知、按设定时间提醒（iOS 必须从主屏幕打开）
- [ ] 证书自动续期

### 3.3 测试数据注意

- 腾讯云已是唯一数据源，阿里云香港已停写；测试时请使用测试账号，避免污染正式库。
- 2026-12-07 已用阿里云最终备份覆盖腾讯库，腾讯原测试库保留在 `/opt/emotion-calendar/backups/pre-final-sync-20261207-172357/`。

---

## 4. 切换：香港 → 腾讯

- [x] 香港停写：`systemctl stop emotion-calendar`（未禁用开机自启）
- [x] 香港做最后一次备份并下载：`emotion-2026-12-07-1723-v18.db.gz`（SHA256 校验一致）
- [x] 腾讯停服务，替换 `data/emotion.db`（含最终快照），启动
- [x] 腾讯本机验证：`curl -s http://127.0.0.1:3100/api/health`、表数据量核对
- [ ] DNS A 记录切到腾讯公网 IP（待公安备案阶段恢复解析）
- [ ] 域名验证：`curl -I https://emotion.cinnamon.xin`、登录、记录、授权、聊一聊
- [x] 确认腾讯的本地备份 cron（03:10）与 COS 备份 cron（03:40）已启用
- [x] 补做一次本地备份与 COS 备份（2026-12-07 17:24）
- [x] 香港服务保持停止但**不要立即释放**，留作回滚窗口

回滚方式：DNS 切回香港 → 启动香港服务。注意腾讯切换后新写入的数据会丢失，回滚前先导出。

---

## 5. 切换后收尾

- [ ] 观察 `journalctl -u emotion-calendar -f`，确认无迁移或接口异常
- [ ] 次日确认本地备份与 COS 备份都有新对象
- [ ] 确认 `certbot.timer` 自动续期正常
- [ ] 按需轮换密钥：`DEEPSEEK_API_KEY`、COS SecretId/SecretKey、SSH key
- [ ] 办理公安联网备案，页面底部展示 ICP 备案号与公安备案号
- [ ] 香港服务器保留一段时间后按需释放；释放前确认云端备份可恢复
- [ ] 删除本临时文档，把长期有效的结论并入 [DEPLOY-TENCENT.md](./DEPLOY-TENCENT.md) / [DEPLOY-ALI.md](./DEPLOY-ALI.md)

---

## 6. 相关文档

- 通用部署：[DEPLOY.md](./DEPLOY.md)
- 腾讯云差异：[DEPLOY-TENCENT.md](./DEPLOY-TENCENT.md)
- 阿里云现场记录：[DEPLOY-ALI.md](./DEPLOY-ALI.md)
- COS 备份配置：[COS-SETUP.md](./COS-SETUP.md)
- 上线与合规：[docs/launch-compliance.md](./docs/launch-compliance.md)
