# 使用边界与免责声明 / Usage Boundaries & Disclaimer

> **先说清楚一件事**：本节不是许可证的一部分，也**不在 Apache-2.0 之外增加任何使用限制**。
> 软件的复制、修改、分发（含商用）条件只由 [`LICENSE`](../LICENSE) 规定，任何人对 Voxril 代码
> 的合法使用都不需要另行取得作者许可。
>
> 本节要说的是另一件事：**使用本工具产出的内容涉及第三方权利和你所在地的法律**，
> 这部分风险由使用者承担，工具本身不会替你解决。

---

## 1. Voxril 是什么，不是什么

- **是**一台电脑上运行的工具软件：分离人声、转换音色、混音导出。
- **不是**服务：不托管你的内容、不上传音频、不审核你训练出的音色、不介入你发布什么。
- **不是**权利来源：它只会处理你提供给它的音频，不会替你取得任何授权。

## 2. 发布或商用前，你需要自行确认的四项权利

| 对象 | 通常需要的许可 |
|---|---|
| 词曲（旋律与歌词） | 复制权、改编权 |
| 原录音 | 录音制作者权 |
| 被模仿的声音 | 声音权人的明确同意 |
| 公开发布的平台 | 该平台的 AI 生成内容标识与申报要求 |

个人学习与私下研究之外的任何公开传播，都应先把上面四项确认清楚。**软件可以商用，不等于产出内容可以随意商用** —— 这两件事的许可方完全不同。

## 3. 明确不建议的用途

未经授权克隆可识别的真人声音，并用于以下场景：

- 冒充他人身份、诈骗或胁迫
- 伪造证据、证言或录音
- 未经同意的商业代言、广告
- 损害他人名誉、隐私或肖像的内容
- 规避人脸识别、声纹核身等安全验证

这是**使用边界的说明，不是可执行的许可条款**。相关行为的法律后果由行为人自行承担，且很可能已经构成侵权或违法。

## 4. AI 生成内容的合规提示

不同法域要求不同，发布前请自行确认：

- **中国大陆**：《互联网信息服务深度合成管理规定》与《生成式人工智能服务管理暂行办法》要求对合成、生成的内容进行**显著标识**，编辑他人生物识别信息（含声音）通常需取得本人同意，且不得用于违法违规活动。
- **欧盟**：AI Act 对深度伪造有透明度与标识要求，GDPR 覆盖声纹这类生物特征数据的处理。
- **其他地区**：对 AI 生成内容、声音权益的规定差异很大，美国各州即不一致。

Voxril 作为本地工具**不代你履行**上述义务，也不内置标识、审核或授权功能。

## 5. 责任归属

软件按 **AS IS** 提供，不含任何明示或默示担保（包括适销性与特定用途适用性）。在法律允许的最大范围内，作者与贡献者不对使用本软件产生的任何直接、间接、偶然或后果性损失负责。完整条款见 [`LICENSE`](../LICENSE) 第 7、8 条。

## 6. 名称与商标

"Voxril" 名称与图标**不随 Apache-2.0 授予**（见 [`LICENSE`](../LICENSE) 第 6 条）。你可以如实说明自己「使用 Voxril」或「基于 Voxril 开发」，但不要把产品命名为 Voxril，也不要暗示获得官方认可或背书。

---

## English

**This section is not part of the license.** It adds no restriction beyond
Apache-2.0. Copying, modifying, distributing and commercially using Voxril's code
is governed solely by [`LICENSE`](../LICENSE) — nobody needs the author's
permission to do it.

What this section is about is different: **the content you produce involves other
people's rights and the law where you are**, and the tool cannot solve that for you.

**What Voxril is.** A tool that runs on your own machine. It is not a service: it
hosts nothing, uploads nothing, and never reviews the voices you train or what you
publish. It is not a source of rights.

**Clear these four before you publish or sell anything:** the composition
(reproduction and adaptation), the original sound recording (producer's rights),
the consent of whoever's voice you imitated, and your platform's rules on labeling
AI-generated content. The software being commercially usable does not mean the
output is.

**Not intended for** cloning an identifiable person without permission in order to
impersonate, defraud, coerce, fabricate evidence, run unauthorized endorsements,
damage someone's reputation, or bypass face/voice verification. This is a boundary
statement, not an enforceable license term; whoever does it carries the liability.

**AI content rules vary.** Mainland China requires conspicuous labeling of synthetic
media and typically consent before editing someone's voice
(Deep Synthesis Provisions; Interim Measures for Generative AI). The EU imposes
deepfake transparency duties under the AI Act and treats voiceprints as biometric
data under the GDPR. Other jurisdictions differ. Voxril does not satisfy any of
these on your behalf and ships no labeling or review feature.

**Liability.** The software is provided AS IS without warranties. To the maximum
extent permitted by law, the authors and contributors are not liable for any damages
arising from its use — see sections 7 and 8 of [`LICENSE`](../LICENSE).

**Name and trademarks.** "Voxril" and its logo are not granted by Apache-2.0
(section 6). Saying you use or built on Voxril is fine; naming your product Voxril
or implying official endorsement is not.
