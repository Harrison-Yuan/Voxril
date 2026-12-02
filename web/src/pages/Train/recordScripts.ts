/**
 * 训练录音脚本：固定文本才能做逐句重录、时长预估和音素覆盖。
 *
 * 写作约束（改动前先读）：
 * - 原创、无版权；不要用歌词、小说原文、新闻通稿
 * - 每句 8–20 字，口语句式，句间留半秒停顿
 * - 覆盖四声、常见声母韵母，并包含疑问、列举、数字
 * - 避免生僻字、多音字、绕口令；读错一句只影响一句
 */

export type ScriptLang = 'zh' | 'en'
export type PackageId = 'quick' | 'standard' | 'singing'

export interface ScriptSet {
  /** 热身：数字、日期、声调 */
  warmup: string[]
  chapter1: string[]
  chapter2: string[]
  chapter3: string[]
  /** 第四组只用于标准套餐，把总时长撑到 10 分钟以上 */
  chapter4: string[]
  /** 长音、音阶与哼鸣，给唱歌向使用 */
  singing: string[]
}

export const SCRIPT_ZH: ScriptSet = {
  warmup: [
    '一、二、三、四、五、六、七、八、九、十。',
    '十一、二十、三十五、一百零八、两千零二十六。',
    '二〇二六年十二月二日，下午三点半。',
    '百分之五十，三点一四，两百三十七块五。',
    '妈、麻、马、骂。花、华、画、话。汤、糖、躺、烫。',
  ],
  chapter1: [
    '今天早上我七点起床，先打开窗户透气。',
    '楼下那家面包店刚出炉的吐司特别香。',
    '请帮我把桌上的蓝色文件夹拿过来。',
    '他一边煮面，一边听着厨房里的收音机。',
    '我们约好周六下午去江边骑车。',
    '你觉得这个颜色更适合客厅还是卧室？',
    '小猫蹲在窗台上，盯着飞过的麻雀。',
    '春风吹过，树上的花瓣落了一地。',
    '麻烦你再说一遍刚才的地址，我没记清。',
    '冰箱里有鸡蛋、青菜、酸奶和半盒草莓。',
    '他说话不快，但每个字都听得很清楚。',
    '周末我一般在家看书，偶尔出去走走。',
    '前面在修路，开车的话最好绕行。',
    '孩子们在操场上跑步、跳绳、踢足球。',
    '我要一杯不加糖的咖啡，谢谢。',
    '雨停以后，空气里有一股清新的味道。',
    '请在明天中午之前把表格发给我。',
    '他把钥匙放在鞋柜上，转身出了门。',
    '这次旅行的照片我整理好了，存进了电脑。',
    '如果你有空，我们下周一起去看展览吧。',
  ],
  chapter2: [
    '早上出门的时候，天还有点阴。',
    '公交车到站了，大家排着队上车。',
    '我在便利店买了一个饭团和一瓶水。',
    '会议改到了下午两点，地点在三楼会议室。',
    '这个小区的绿化做得不错，晚上散步很舒服。',
    '你能帮我看一下这份清单有没有漏项吗？',
    '他把电脑合上，揉了揉眼睛，站起来活动肩膀。',
    '秋天到了，路边的银杏叶慢慢变黄。',
    '快递放在门口了，麻烦你回来的时候拿一下。',
    '厨房里传来炒菜的声音，还有淡淡的葱花香。',
    '她做事很细致，连标点符号都会检查一遍。',
    '这家书店不大，但选书很有品味。',
    '电梯坏了两天，物业说今天下午会修好。',
    '我们在公园里找到一片草地，坐下来晒太阳。',
    '麻烦给我一张靠窗的票，谢谢。',
    '雪下了一夜，屋顶和树枝都白了。',
    '请在周五之前确认一下参会名单。',
    '他把外套挂在门后，换了一双拖鞋。',
    '这首歌的旋律很轻，适合晚上一个人听。',
    '如果明天不下雨，我们就去爬山吧。',
  ],
  chapter3: [
    '清晨的菜市场很热闹，摊主们大声招呼客人。',
    '我习惯先列一个清单，再去超市买东西。',
    '他在地图上找了半天，才发现走反了方向。',
    '这杯茶有点烫，稍微放一会儿再喝。',
    '你觉得周末去海边，还是留在家里休息？',
    '阳台上那盆花开了，颜色比想象中好看。',
    '她一边打电话，一边在纸上记下几个数字。',
    '夏天的傍晚，蝉鸣声一直没有停。',
    '能不能把音乐声音调小一点，我在接电话。',
    '桌上有苹果、香蕉、橘子和一小袋坚果。',
    '他讲话有条理，遇到问题也从不着急。',
    '我最近在学做菜，先从简单的家常菜开始。',
    '这条路晚上没有路灯，骑车要小心一些。',
    '孩子们围坐在一起，认真地听老师讲故事。',
    '请给我一杯温水，不要加冰，谢谢。',
    '雨后的街道很干净，路灯照在水面上。',
    '请在周四下午之前把预算表发给我。',
    '她把书放回书架，关灯离开了房间。',
    '这次考试的题目不难，但时间有点紧。',
    '如果周末有空，我们可以一起去逛书店。',
  ],
  chapter4: [
    '傍晚的时候，街道上的灯一盏一盏亮起来。',
    '他提着一个旧行李箱，慢慢走上楼梯。',
    '这家店的豆浆很浓，配上油条刚刚好。',
    '你能告诉我最近的药店在哪个方向吗？',
    '窗外的雨越下越大，屋檐下积起了小水洼。',
    '她把头发扎起来，系上围裙开始准备晚饭。',
    '地铁里人很多，大家都安静地看着手机。',
    '院子里的桂花开花了，香气飘得很远。',
    '麻烦你帮我把这个箱子搬到楼上去。',
    '桌上有几个橘子、一把香蕉和一袋饼干。',
    '他讲话慢条斯理，遇到争论也很少提高声音。',
    '我打算这个周末把房间彻底收拾一遍。',
    '前面路口在施工，公交车临时改道了。',
    '孩子们蹲在河边，看小鱼在水草间游来游去。',
    '请给我一份不加辣的牛肉面，谢谢。',
    '雪后的清晨很安静，只能听见踩雪的声音。',
    '请在周一上午之前回复这封邮件。',
    '她把窗帘拉开，让阳光照进客厅。',
    '这次活动的安排比较紧，大家需要提前准备。',
    '如果天气好的话，我们可以在院子里吃晚饭。',
  ],
  singing: [
    '用舒服的音高唱「啊——」，保持五秒，重复三次。',
    '再用「咿——」和「呜——」各唱三次。',
    '跟着音阶唱：一、二、三、四、五、四、三、二、一，全部用「啊」。',
    '嘴唇放松，哼「嗯——」，从低到高慢慢滑上去，再滑下来。',
    '最后唱两句：月亮慢慢升起来，风把树叶轻轻吹开。',
  ],
}

export const SCRIPT_EN: ScriptSet = {
  warmup: [
    'One, two, three, four, five, six, seven, eight, nine, ten.',
    'Eleven, twenty, thirty-five, one hundred and eight, two thousand and twenty-six.',
    'December second, twenty twenty-six, three thirty in the afternoon.',
    'Fifty percent, three point one four, two hundred thirty-seven and fifty.',
    'Please read the following slowly: ah, ay, ee, oh, oo.',
  ],
  chapter1: [
    'The weather was clear this morning, so I walked to the office.',
    'Please open the window and let some fresh air in.',
    'She makes a cup of tea before checking her email.',
    'We met at the library around three in the afternoon.',
    'Do you think this color works better in the living room or the bedroom?',
    'The cat jumped onto the windowsill and watched the street below.',
    'After the rain stopped, the air smelled of wet soil.',
    'Could you repeat the address a little more slowly?',
    'There are eggs, vegetables, yogurt, and half a box of strawberries in the fridge.',
    'He speaks quietly, but every word is easy to understand.',
    'On weekends I usually read at home or take a short walk.',
    'The road ahead is under construction, so you may want to take a detour.',
    'The children were running, skipping, and playing football on the field.',
    'I would like a coffee with no sugar, please.',
    'Please send me the file before noon tomorrow.',
    'He left the keys on the shoe rack and walked out the door.',
    'I sorted all the photos from the trip and saved them on my laptop.',
    'If you have time, let us visit the exhibition together next week.',
    'The bakery downstairs sells fresh bread every morning.',
    'My neighbor waters the plants on the balcony before breakfast.',
  ],
  chapter2: [
    'The bus arrived right on time, and everyone lined up to get on.',
    'I bought a sandwich and a bottle of water at the convenience store.',
    'The meeting moved to two o’clock in the room on the third floor.',
    'This neighborhood has a lot of trees, so it is pleasant to walk here in the evening.',
    'Could you check this list and tell me if anything is missing?',
    'He closed the laptop, rubbed his eyes, and stood up to stretch.',
    'Autumn arrived, and the ginkgo leaves along the road slowly turned yellow.',
    'The package is by the door; please bring it in when you get back.',
    'I could hear something frying in the kitchen, with a faint smell of scallions.',
    'She is very careful and checks every punctuation mark before sending a document.',
    'The bookstore is small, but the selection is excellent.',
    'The elevator has been broken for two days; the building manager says it will be fixed this afternoon.',
    'We found a patch of grass in the park and sat down in the sun.',
    'One window seat, please.',
    'It snowed all night, and the roofs and branches are white this morning.',
    'Please confirm the attendee list before Friday.',
    'He hung his coat behind the door and put on a pair of slippers.',
    'The melody is light and quiet, good for listening alone at night.',
    'If it does not rain tomorrow, let us go hiking.',
    'The morning market is busy, with vendors calling out to customers.',
  ],
  chapter3: [
    'I usually make a list before I go grocery shopping.',
    'He stared at the map for a while before realizing he was walking the wrong way.',
    'This tea is a little hot, so let it sit for a moment.',
    'Would you rather go to the beach this weekend or stay home and rest?',
    'The flower on the balcony opened, and the color is nicer than I expected.',
    'She took notes on a piece of paper while talking on the phone.',
    'On summer evenings, the cicadas never seem to stop.',
    'Could you turn the music down a bit? I am on a call.',
    'There are apples, bananas, oranges, and a small bag of nuts on the table.',
    'He speaks clearly and never seems to panic when a problem comes up.',
    'I have been learning to cook, starting with simple home-style dishes.',
    'There are no streetlights on this road at night, so ride carefully.',
    'The children sat in a circle and listened carefully to the teacher’s story.',
    'A glass of warm water with no ice, please.',
    'After the rain, the street was clean and the lamps reflected on the wet ground.',
    'Please send me the budget sheet before Thursday afternoon.',
    'She put the book back on the shelf, turned off the light, and left the room.',
    'The exam questions were not hard, but the time was a little tight.',
    'If you are free this weekend, we could browse the bookstore together.',
    'The train was delayed by twenty minutes because of the snow.',
  ],
  chapter4: [
    'The streetlights came on one by one in the evening.',
    'He carried an old suitcase up the stairs.',
    'The soy milk at this shop is rich, and the fried dough sticks go well with it.',
    'Could you tell me which way the nearest pharmacy is?',
    'The rain grew heavier, and puddles formed under the eaves.',
    'She tied her hair back, put on an apron, and started making dinner.',
    'The subway was crowded, and everyone looked quietly at their phones.',
    'The osmanthus in the yard is blooming, and the scent carries far.',
    'Please help me carry this box upstairs.',
    'There are a few oranges, a bunch of bananas, and a bag of biscuits on the table.',
    'He speaks slowly and rarely raises his voice, even in an argument.',
    'I plan to clean my room thoroughly this weekend.',
    'The intersection ahead is under construction, so the bus took a detour.',
    'The children crouched by the river, watching small fish swim among the water plants.',
    'A bowl of beef noodles without chili, please.',
    'The morning after the snow was quiet; you could only hear footsteps on the snow.',
    'Please reply to this email before Monday morning.',
    'She opened the curtains and let the sunlight into the living room.',
    'The schedule for this event is tight, so everyone needs to prepare in advance.',
    'If the weather is good, we can have dinner in the yard.',
  ],
  singing: [
    'Sustain an “ah” on a comfortable pitch for five seconds. Repeat three times.',
    'Do the same with “ee” and “oo”, three times each.',
    'Sing the scale one, two, three, four, five, four, three, two, one on “ah”.',
    'Hum softly, sliding from your lowest comfortable note to your highest and back.',
    'Finally, sing: the moon is rising slowly, and the wind is moving through the leaves.',
  ],
}

export function scriptFor(lang: ScriptLang): ScriptSet {
  return lang === 'zh' ? SCRIPT_ZH : SCRIPT_EN
}

/** 一段连续录制的素材：整段一起录，不再逐句按按钮。 */
export interface RecordingTrack {
  key: string
  titleKey: string
  lines: string[]
  /** 第几轮；同一内容读两遍，第二遍通常更放松 */
  pass: number
}

interface PackageSpec {
  parts: Array<{ id: keyof ScriptSet; titleKey: string }>
  passes: number
}

/**
 * quick 与 standard 只差一章；两轮是为了把时长撑到可用区间，
 * 同时让第二遍更自然。singing 额外放长音与音阶。
 */
const PACKAGE_SPECS: Record<PackageId, PackageSpec> = {
  quick: {
    parts: [
      { id: 'warmup', titleKey: 'record.track_warmup' },
      { id: 'chapter1', titleKey: 'record.track_chapter1' },
      { id: 'chapter2', titleKey: 'record.track_chapter2' },
    ],
    passes: 2,
  },
  standard: {
    parts: [
      { id: 'warmup', titleKey: 'record.track_warmup' },
      { id: 'chapter1', titleKey: 'record.track_chapter1' },
      { id: 'chapter2', titleKey: 'record.track_chapter2' },
      { id: 'chapter3', titleKey: 'record.track_chapter3' },
      { id: 'chapter4', titleKey: 'record.track_chapter4' },
    ],
    passes: 2,
  },
  singing: {
    parts: [
      { id: 'warmup', titleKey: 'record.track_warmup' },
      { id: 'chapter1', titleKey: 'record.track_chapter1' },
      { id: 'singing', titleKey: 'record.track_singing' },
    ],
    passes: 2,
  },
}

/** 单句预计朗读时间（秒）：中文按 5.2 字/秒，英文按 14 字符/秒，另加停句。 */
export function lineSeconds(text: string, lang: ScriptLang): number {
  const charsPerSecond = lang === 'zh' ? 5.2 : 14
  return Math.max(2, text.length / charsPerSecond + 0.8)
}

export function buildTracks(set: ScriptSet, pkg: PackageId): RecordingTrack[] {
  const spec = PACKAGE_SPECS[pkg]
  const tracks: RecordingTrack[] = []
  for (let pass = 1; pass <= spec.passes; pass += 1) {
    for (const part of spec.parts) {
      tracks.push({
        key: `${pkg}-${part.id}-${pass}`,
        titleKey: part.titleKey,
        lines: set[part.id],
        pass,
      })
    }
  }
  return tracks
}

export function trackSeconds(track: RecordingTrack, lang: ScriptLang): number {
  return track.lines.reduce((sum, line) => sum + lineSeconds(line, lang), 0) + 2
}

/** 整个套餐的预计时长，用于套餐卡片。 */
export function packageMinutes(set: ScriptSet, pkg: PackageId, lang: ScriptLang): number {
  const seconds = buildTracks(set, pkg).reduce(
    (sum, track) => sum + trackSeconds(track, lang),
    0,
  )
  return Math.max(1, Math.round(seconds / 60))
}

export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000))
  const minutes = Math.floor(total / 60)
  const seconds = total % 60
  return `${minutes}:${String(seconds).padStart(2, '0')}`
}
