# 星橙里工作台 2.0

本次为前端体验升级，继续使用 React + TypeScript + Vite，与原站同一数据键 `xc-orders-v1` 兼容。

## 已实现

- 橙色品牌视觉、清晰状态色、手机底部导航和固定操作区。
- 我的任务 / 我创建的 / 全部工单，维修 / 保洁两类模块。
- 项目、执行人、状态、关键词筛选，逾期提醒，优先处理 / 最新创建 / 费用最高排序。
- 新建表单自主选择一名执行人，不再固定默认人员；常用任务模板，按身份自动保存草稿，可继续填写。
- 工单详情的处理 / 信息 / 时间线，开始任务后填写处理结果。
- 材料可添加、修改、删除，人工费可编辑，实时合计，金额与数量校验。
- 同类照片最多六张，JPG/PNG/WebP 自动缩放；照片可放大。
- 完工前核对材料和人工费，上传成功后自动完成，无需验收；失败不改变状态。
- 异常任务报备与主管重新安排，财务确认结算。
- 统计月份默认当前月，项目 / 模块筛选与导出一致；费用按完成日期，历史缺失完成日期回退到创建日期。
- JSON 数据备份与合并恢复，CSV 公式转义，存储满时明确阻止未保存的更改。
- 弹窗 Escape、焦点约束、关闭时未保存提醒，照片处理期间避免误关闭。

## 使用边界

这不是企业微信登录或共享数据库接入：身份切换是体验功能，不能作为权限控制。工单与草稿仍在当前浏览器，跨设备不共享，不会自动读取服务器 SQLite。
没有新增推送通知、真实通讯录或伪装已登录；未添加等待验收步骤。
演示人员与示例任务不代表真实公司人员和业务。
已有记录优先读取；缺失数据才生成带 DEMO 编号的示例。不要清除浏览器数据。

## 发布到当前腾讯云服务器

服务器：122.152.194.49。网站目录：/var/www/xingcheng。
1. 发布前在旧网页的当前浏览器备份本地工单；升级后可用“数据与使用说明”导出 JSON。
2. 将 xingcheng-ui-v2.tar.gz 上传到新服务器 /home/ubuntu。
3. Shell 运行：

```bash
mkdir -p /home/ubuntu/xingcheng-ui-v2
 tar -xzf /home/ubuntu/xingcheng-ui-v2.tar.gz -C /home/ubuntu/xingcheng-ui-v2
cd /home/ubuntu/xingcheng-ui-v2
sudo bash scripts/install-ui.sh
```

脚本先备份 /var/www/xingcheng，再先复制资源、最后原子替换首页。旧资源保留以免已打开页面加载失败。
不会修改 SQLite、server 目录、systemd、SSL、Nginx 或域名解析。无需重启后端，也不需要服务器再次 npm install。
若失败脚本自动还原；成功时输出备份位置与回退命令。

4. 打开 https://xingchengliwork.com，强制刷新，测试搜索、创建、材料修改、完工照片和结算。
5. 验证 https://xingchengliwork.com/api/health 仍正常。

## 验证与参考

- `npm ci`，`npm run build`，`node --experimental-strip-types --test tests/model.test.mjs`。
- 10 项测试：历史字段兼容、旧状态转换、自选人员、逾期边界、优先级排序、CSV 转义、损坏备份、照片来源约束、示例完整性、费用排序。
- 当前环境的浏览器无法连接本地预览，未将响应式截图或真实照片上传声称为已通过验收。
- 借鉴公开产品的任务视图、筛选和草稿操作理念，并按本项目流程简化：
  - https://help.getmaintainx.com/view-and-filter-work-orders
  - https://help.onupkeep.com/en/articles/7265245-how-to-create-work-order-drafts-on-mobile

正式使用仍需下一阶段完成企业微信 OAuth、服务端权限、共享工单和照片存储。


2026-12-03：上传完工照片仅保存照片，保持进行中；照片下方新增确认完成任务按钮，无完工照片时不可完成。
