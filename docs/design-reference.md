# Driftwood 设计参考

设计决策的公开规范来源、单位换算裁定、借用基线值与现状差清单。本文件是参考与地板，不是讨论记录；实施进度在 topicbox plan/note。

## 1. 来源规范

| 规范              | 链接                                                                                                                   | 本文件借用的数值                                                                 |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Apple HIG         | https://developer.apple.com/design/human-interface-guidelines/typography.md ・ /buttons.md ・ /accessibility.md        | iOS 默认正文 17pt／最小 11pt；按钮命中区 44×44pt（极限 28×28）；控件留白 12–24pt |
| Material Design 3 | https://m3.material.io/foundations/designing/structure ・ /styles/spacing/overview ・ /styles/typography/applying-type | 触摸目标 48×48dp、间距 ≥8dp；间距系统 8dp 倍率；行高比正文类 1.5、标题类 1.2     |
| WCAG 2.2          | https://www.w3.org/TR/WCAG22/#target-size-minimum                                                                      | 指针目标 ≥24×24 CSS px（AA）、增强档 44；对比度 AA 小字 4.5:1、大字与纯图形 3:1  |

## 2. 单位换算裁定

**1 pt ≡ 1 CSS px，不做系数换算。** 依据：iOS 浏览器中布局点与 CSS 像素 1:1 映射；WCAG 2.5.5 以 44 CSS px 与 HIG 44pt 同值对齐；Material dp 同为密度无关逻辑像素。物性英寸差异（pt=1/72in、CSS px=1/96in）仅计量学脚注：触摸舒适取决于持握距离下的角尺寸，两平台已各自用逻辑单位校准过该角尺寸。实现一律写 CSS px / rem（rem 基 16），不引入乘数。

## 3. 借用基线（driftwood 地板）

- **触摸目标**：粗指针交互元素命中盒 ≥44×44 CSS px；目标间距 ≥8px；视觉字形可小于命中盒（靠 padding 扩）。极限地板 WCAG AA 24×24。
- **字号五步**：caption 12（仅徽章与法务行）、secondary 14、body 16、title 18、display 20–24。表单控件计算字号 ≥16（iOS 聚焦缩放阈值）。正文行高 1.5、标题行高 1.2。
- **对比度**：WCAG AA 为地板；meta 灰不用裸 opacity，改用达标 muted token（暗色主题单独验）。
- **间距**：8px 倍率系统（Material space100 = 8dp → 8px）。

## 4. 现状审计差清单（2026-12-29 生产实测）

| 现状                           | 位置                               | 基线要求                                         |
| ------------------------------ | ---------------------------------- | ------------------------------------------------ |
| 正文 15px                      | PostCard text-[15px]               | body 16                                          |
| meta/日期/footer 12px 当正文用 | text-xs 多处                       | secondary 14；footer 可留 caption 但需对比度达标 |
| 预览层计数器 12px              | Lightbox span text-xs              | secondary 14                                     |
| 关闭按钮命中盒 ≈36×36          | Lightbox p-2 text-xl               | ≥44×44                                           |
| 轮播圆点命中盒 6×6             | MediaCarousel dots h-1.5 w-1.5     | 视觉可小、命中盒 ≥24（padding 扩）               |
| 轮播箭头命中盒 ≈28             | MediaCarousel / Lightbox p-1.5/p-2 | ≥44×44                                           |
| 平台徽章 10px                  | badge badge-outline badge-xs       | caption 步统一（12 或定稿值）                    |
| opacity-50/60 灰字             | 多处                               | muted token 达 AA                                |
| 404 标题 20px 孤例             | [...404].tsx text-xl               | 归 display 步                                    |

## 5. 未决项裁决记录（2026-12-29 晚，Hao 放行「按参考文档实施」）

- body 取 **16**（网页惯例；17 的 iOS 原生手感方案留档不采用）。
- 徽章与 caption 步统一 **12px**（app.css `.badge` 钉住字号）。
- muted token 命名 **--color-muted / text-muted**：light oklch(42% 0.015 170)、dark oklch(75% 0.01 170)，对各自底色过 AA。

## 6. 实施记录

- 2026-12-29 晚（Hao 指令）：预览层 × 关闭钮移除——背景点按、Esc、下滑三路径保留；按钮属冗余控件。
- 同轮：Skeleton 与壳骨架改为镜像 PostCard chrome（同 .timeline-item padding、divide、头像行 41px、正文线 24px、含页脚行），壳骨架排版全走内联 style 自包含于关键 CSS 之前；延迟 fetch 探针下骨架相与真实相同构零位移（高度序列与 footer top 完全一致）。残余差仅来自内容本身（如纯文本帖无媒体块），属可接受方差。
