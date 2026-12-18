
    // ---------------------------------------------------------
    // 1. 三门全学科普适课程数据库 (Zero-Token 完整可交互演示)
    // ---------------------------------------------------------
    const UNIVERSAL_COURSES = {
      // 课程 1（默认）：经济学直觉
      economics: {
        title: "经济学直觉：为什么咖啡店第二杯半价？",
        defaultUnitId: "e2",
        welcomeText: "我正在白板上为你分步拆解<strong>《经济学直觉：为什么咖啡店第二杯半价？》</strong>。听讲时任何地方有疑问，随时点击下方问题或自己打字打断我，我会沿着当前板书继续讲解！",
        units: [
          { id: "e1", title: "1. 稀缺性与消费者的支付意愿", completed: true, stages: { lecture: true, learn: true, practice: true, test: true } },
          { id: "e2", title: "2. 边际效用递减与第二杯半价", completed: false, stages: { lecture: true, learn: false, practice: false, test: false } },
          { id: "e3", title: "3. 三级价格歧视与群体筛选", completed: false, stages: { lecture: false, learn: false, practice: false, test: false } },
          { id: "e4", title: "4. 沉没成本与奶茶店会员卡套路", completed: false, stages: { lecture: false, learn: false, practice: false, test: false } },
          { id: "e5", title: "5. 商业定价实战与综合推演", completed: false, stages: { lecture: false, learn: false, practice: false, test: false } }
        ],
        steps: [
          {
            stepNumber: 1,
            tag: "板书 01 · 边际效用递减定律",
            title: "一、为什么第二杯咖啡在你心里不值原价？",
            speech: "我们先来看经济学中最核心的直觉：边际效用递减定律。假设一杯咖啡原价 30 元，当你非常困的时候，第一杯能带给你 35 元的满足感，你毫不犹豫就会买。但喝完第一杯后，你已经不困了，第二杯带给你的额外满足感可能只剩 18 元，所以你绝不会再花 30 元原价购买。",
            narrative: "在微观经济学中，消费者每多消费一单位商品所获得的**新增满足感**称为**边际效用（Marginal Utility, $MU$）**。随着消费数量 $n$ 增加，$MU_n$ 呈现严格递减规律：",
            formula: "MU_n = TU_n - TU_{n-1}, \\quad \\text{且当 } n \\uparrow \\text{ 时，} MU_1 > MU_2 > \\dots > MU_n",
            visualType: "formula-callout",
            calloutLabel: "Consumer Willingness-to-Pay",
            calloutText: "定价核心逻辑：只有当商品售价 $P \\le MU_n$（心理愿意支付的最高价）时，交易才会发生。第二杯降到半价 15 元，刚好跨过你心中 18 元的心理门槛！"
          },
          {
            stepNumber: 2,
            tag: "板书 02 · 消费者剩余与阶梯需求图解",
            title: "二、商家如何通过“阶梯降价”捕获第二份需求？",
            speech: "我们把第一杯和第二杯的心理估值画在白板上对比一下。第一杯定价 30 元，商家赚取全额利润；第二杯因为边际成本只有几块钱的咖啡豆和牛奶，商家只要半价 15 元卖给你，依然能净赚 10 元增量利润，同时让你觉得占了大便宜。",
            narrative: "一杯现磨咖啡的**固定房租与人工**已在第一杯中分摊，第二杯的**边际成本（MC）**极低（约 4 元）。商家通过阶梯定价同时吃下两段需求：",
            visualType: "custom-diagram",
            diagramHtml: `
              <div class="mt-4 bg-slate-50 p-4 rounded-xl border border-slate-200/80 space-y-3">
                <div class="flex items-center justify-between text-[11px] font-bold text-slate-500 uppercase">
                  <span>阶梯定价心理估值 vs 边际成本拆解图</span>
                  <span class="text-indigo-600 font-mono">单杯边际成本 MC ≈ ¥4</span>
                </div>
                
                <!-- 第 1 杯 -->
                <div class="p-3 rounded-xl bg-white border border-slate-200 shadow-2xs">
                  <div class="flex justify-between items-center text-xs mb-1.5">
                    <span class="font-bold text-slate-800">☕ 第 1 杯咖啡（提神刚需）</span>
                    <span class="font-mono text-indigo-700 font-semibold">心理估值 ¥35 &ge; 售价 ¥30 ✅ 成交</span>
                  </div>
                  <div class="w-full h-5 bg-slate-100 rounded-lg overflow-hidden flex text-[10px] font-mono text-white">
                    <div class="bg-slate-400 flex items-center justify-center" style="width: 15%">成本 ¥4</div>
                    <div class="bg-indigo-600 flex items-center justify-center" style="width: 71%">商家毛利 ¥26</div>
                    <div class="bg-emerald-500 flex items-center justify-center" style="width: 14%">省 ¥5</div>
                  </div>
                </div>

                <!-- 第 2 杯 -->
                <div class="p-3 rounded-xl bg-white border border-slate-200 shadow-2xs">
                  <div class="flex justify-between items-center text-xs mb-1.5">
                    <span class="font-bold text-slate-800">☕ 第 2 杯咖啡（边际效用下降）</span>
                    <span class="font-mono text-amber-700 font-semibold">心理估值 ¥18 &lt; 原价 ¥30 ❌ 放弃 ➔ 半价 ¥15 ✅ 成交</span>
                  </div>
                  <div class="w-full h-5 bg-slate-100 rounded-lg overflow-hidden flex text-[10px] font-mono text-white">
                    <div class="bg-slate-400 flex items-center justify-center" style="width: 22%">成本 ¥4</div>
                    <div class="bg-amber-500 flex items-center justify-center" style="width: 61%">新增增量毛利 +¥11</div>
                    <div class="bg-emerald-500 flex items-center justify-center" style="width: 17%">省 ¥3</div>
                  </div>
                </div>
              </div>
            `
          },
          {
            stepNumber: 3,
            tag: "板书 03 · 三种促销策略的商家利润与心理对比",
            title: "三、为什么不直接“全场 7.5 折”或“买一送一”？",
            speech: "很多同学会问，两杯 45 元相当于每杯 22.5 元，为什么商家不直接打 7.5 折呢？我们用表格算一笔账就明白了：直接打折会让原本愿意花 30 元买一杯的人少付钱，而第二杯半价则精准锁定了想买两杯的人。",
            narrative: "对比**直接全场 7.5 折**、**第二杯半价**与**买一送一**在单客营收、利润率与消费心理上的差异：",
            visualType: "comparison-table",
            tableHtml: `
              <table class="w-full text-left border-collapse text-xs">
                <thead>
                  <tr class="bg-slate-100 text-slate-700 border-b border-slate-200">
                    <th class="py-2.5 px-3 font-bold">定价策略</th>
                    <th class="py-2.5 px-3 font-bold">只买1杯的客单价</th>
                    <th class="py-2.5 px-3 font-bold text-indigo-700">买2杯的总营收</th>
                    <th class="py-2.5 px-3 font-bold">经济学效果评估</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-slate-100 bg-white">
                  <tr>
                    <td class="py-2.5 px-3 font-semibold text-slate-700">全场直接 7.5 折</td>
                    <td class="py-2.5 px-3 font-mono text-rose-600">¥22.5（白白损失 ¥7.5）</td>
                    <td class="py-2.5 px-3 font-mono text-slate-600">¥45.0</td>
                    <td class="py-2.5 px-3 text-slate-600">无法区分价格敏感度，高意愿顾客也降价了</td>
                  </tr>
                  <tr class="bg-indigo-50/40">
                    <td class="py-2.5 px-3 font-bold text-indigo-900">第二杯半价 ✅</td>
                    <td class="py-2.5 px-3 font-mono text-emerald-700 font-semibold">¥30.0（守住全额利润）</td>
                    <td class="py-2.5 px-3 font-mono text-indigo-700 font-semibold">¥45.0（毛利 ¥37）</td>
                    <td class="py-2.5 px-3 text-indigo-900 font-medium">完美二级价格歧视，兼顾单杯利润与走量</td>
                  </tr>
                  <tr>
                    <td class="py-2.5 px-3 font-semibold text-slate-700">买一送一</td>
                    <td class="py-2.5 px-3 font-mono text-slate-600">¥30.0</td>
                    <td class="py-2.5 px-3 font-mono text-amber-600">¥30.0（毛利 ¥22）</td>
                    <td class="py-2.5 px-3 text-slate-600">虽刺激裂变传播，但第二杯零收入易拉低品牌定位</td>
                  </tr>
                </tbody>
              </table>
            `
          }
        ],
        quickPrompts: [
          "那为什么超市矿泉水整箱买更便宜，也是同理吗？",
          "如果我和朋友拼单买第二杯半价，商家岂不是亏了？"
        ],
        interruptAnswers: {
          "那为什么超市矿泉水整箱买更便宜，也是同理吗？": {
            chatReply: "完全正确！你已经学会举一反三了。超市整箱买更便宜，在经济学里叫**二级价格歧视（数量折扣）**：因为你一口气喝不完 24 瓶水，第 24 瓶水对你当下的边际效用极低，超市只有把单瓶均价降下来，才会让你愿意把整箱搬回家囤着。",
            boardTitle: "💡 追问补充板书：从“第二杯半价”到“整箱批发折扣”",
            boardExplain: "无论是咖啡店第二杯半价、超市整箱矿泉水，还是手机流量套餐“超量后降速不加价”，本质都是商家根据**购买数量 $Q$** 设计非线性价格曲线 $P(Q)$，让不同消费量的顾客自我筛选：",
            formula: "\\bar{P}(Q) = \\frac{P_1 + P_2 + \\dots + P_Q}{Q} \\quad \\text{随购买数量 } Q \\text{ 增大而平滑下降}"
          },
          "如果我和朋友拼单买第二杯半价，商家岂不是亏了？": {
            chatReply: "非常敏锐的商业洞察！其实商家不仅没亏，甚至**巴不得你拉朋友拼单**。因为你本来可能自己买一杯就走了，为了凑“第二杯半价”，你主动帮商家免费拉来了一位原本不打算进店的新客（裂变获客），商家依然多赚了第二杯的增量毛利！",
            boardTitle: "💡 追问补充板书：拼单行为背后的“社交裂变与增量收益”",
            boardExplain: "当顾客 A 邀请原本无购买计划的顾客 B 拼单时，咖啡店零广告费获得了一个新订单，总利润变化为：",
            formula: "\\Delta \\Pi_{\\text{拼单}} = (P_{\\text{半价}} - MC) - \\text{CAC}_{\\text{获客成本}} = (15 - 4) - 0 = +¥11 > 0"
          }
        },
        quiz: [
          {
            q: "1. 咖啡店推出“第二杯半价”而非“全场 7.5 折”，最核心的经济学目的是什么？",
            options: [
              "因为第二杯咖啡用的咖啡豆品质比第一杯差",
              "对只买一杯的高支付意愿顾客维持原价，同时用低价撬动边际效用下降的第二杯需求",
              "为了清库存，防止牛奶当天过期"
            ],
            answer: 1,
            explanation: "完全正确！这就是经典的二级价格歧视：第一杯赚取高毛利，第二杯只要高于边际成本就能带来额外净利润。"
          },
          {
            q: "2. 假设一杯奶茶原价 20 元，制作一杯的变动边际成本（原料+杯子）为 5 元。推出“第二杯半价（10 元）”后，顾客买两杯时商家总毛利是多少？",
            options: [
              "15 元",
              "20 元",
              "30 元"
            ],
            answer: 1,
            explanation: "算得非常准！第一杯毛利 (20 - 5) = 15 元，第二杯半价毛利 (10 - 5) = 5 元，两杯合计毛利 20 元。"
          }
        ]
      },

      // 课程 2：博弈论入门
      gametheory: {
        title: "博弈论入门：囚徒困境与生活里的“内卷”",
        defaultUnitId: "g2",
        welcomeText: "我正在白板上为你分步拆解<strong>《博弈论入门：囚徒困境与生活里的“内卷”》</strong>。为什么每个人都想早下班，最后大家却都在加班？随时在下方打断追问，我们一起推演！",
        units: [
          { id: "g1", title: "1. 什么是博弈？策略与支付矩阵", completed: true, stages: { lecture: true, learn: true, practice: true, test: true } },
          { id: "g2", title: "2. 囚徒困境与职场/学业“内卷”", completed: false, stages: { lecture: true, learn: false, practice: false, test: false } },
          { id: "g3", title: "3. 纳什均衡：为什么没人敢先停下？", completed: false, stages: { lecture: false, learn: false, practice: false, test: false } },
          { id: "g4", title: "4. 重复博弈与“以牙还牙”合作策略", completed: false, stages: { lecture: false, learn: false, practice: false, test: false } },
          { id: "g5", title: "5. 机制设计：如何打破内卷死局", completed: false, stages: { lecture: false, learn: false, practice: false, test: false } }
        ],
        steps: [
          {
            stepNumber: 1,
            tag: "板书 01 · 纳什均衡的数学定义",
            title: "一、为什么“个人最理性”会导致“集体最糟糕”？",
            speech: "我们用博弈论最核心的纳什均衡公式来解释内卷。在任何一场竞争中，如果别人都不变，单方面改变策略只会让自己吃亏，这个状态就叫纳什均衡。可怕的是，纳什均衡往往不是全局最优解。",
            narrative: "设参与者 $i$ 的策略为 $s_i$，其余所有人的策略组合为 $s_{-i}$。当满足以下不等式时，策略组合 $(s_1^*, \\dots, s_n^*)$ 构成一个**纳什均衡（Nash Equilibrium）**：",
            formula: "u_i(s_i^*, s_{-i}^*) \\ge u_i(s_i, s_{-i}^*), \\quad \\forall s_i \\in S_i",
            visualType: "formula-callout",
            calloutLabel: "Individual Rationality vs Collective Optimum",
            calloutText: "核心洞察：内卷不是因为大家喜欢吃苦，而是因为在一个存量竞争矩阵里，“加倍投入（卷）”是每个人的占优策略（Dominant Strategy）。"
          },
          {
            stepNumber: 2,
            tag: "板书 02 · 职场/考试内卷支付矩阵图解",
            title: "二、四人小组写报告：准点下班 vs 熬夜卷字数",
            speech: "请看白板上的 2×2 支付矩阵。如果大家约定好都写 2000 字精炼报告，每人轻松拿 8 分；但只要有一个人偷偷卷到 5000 字拿了 10 分，守规矩的人就会变成 4 分垫底。于是所有人被迫一起熬夜，最后大家还是拿 6 分。",
            narrative: "观察同学 A 与同学 B 在面对论文/绩效考核时的**收益矩阵（Payoff Matrix）**，箭头指向每个人的占优选择：",
            visualType: "custom-diagram",
            diagramHtml: `
              <div class="mt-4 bg-slate-50 p-4 rounded-xl border border-slate-200/80">
                <div class="text-[11px] font-bold text-slate-500 uppercase mb-3 flex justify-between">
                  <span>2×2 支付矩阵 (收益格式：同学 A , 同学 B)</span>
                  <span class="text-rose-600 font-mono">红框 = 纳什均衡死局</span>
                </div>
                <div class="grid grid-cols-3 gap-2 text-xs text-center">
                  <div class="p-2"></div>
                  <div class="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 font-bold text-emerald-900">B 选择：正常交付</div>
                  <div class="p-2.5 rounded-lg bg-amber-50 border border-amber-200 font-bold text-amber-900">B 选择：熬夜加倍卷</div>

                  <div class="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 font-bold text-emerald-900 flex items-center justify-center">A 选择：正常交付</div>
                  <div class="p-3 rounded-xl bg-white border border-emerald-300 shadow-2xs">
                    <div class="font-mono font-bold text-emerald-700 text-sm">( 8 , 8 )</div>
                    <div class="text-[10px] text-slate-500 mt-0.5">双赢帕累托最优 ✨</div>
                  </div>
                  <div class="p-3 rounded-xl bg-white border border-slate-200">
                    <div class="font-mono font-bold text-slate-700 text-sm">( 4 , 10 )</div>
                    <div class="text-[10px] text-slate-500 mt-0.5">A 吃亏，B 独拿高分</div>
                  </div>

                  <div class="p-2.5 rounded-lg bg-amber-50 border border-amber-200 font-bold text-amber-900 flex items-center justify-center">A 选择：熬夜加倍卷</div>
                  <div class="p-3 rounded-xl bg-white border border-slate-200">
                    <div class="font-mono font-bold text-slate-700 text-sm">( 10 , 4 )</div>
                    <div class="text-[10px] text-slate-500 mt-0.5">A 独拿高分，B 吃亏</div>
                  </div>
                  <div class="p-3 rounded-xl bg-rose-50 border-2 border-rose-400 shadow-2xs">
                    <div class="font-mono font-bold text-rose-700 text-sm">( 6 , 6 ) 🔒</div>
                    <div class="text-[10px] text-rose-700 font-semibold mt-0.5">纳什均衡：全员精疲力竭</div>
                  </div>
                </div>
              </div>
            `
          },
          {
            stepNumber: 3,
            tag: "板书 03 · 合作解与内卷解的效率对比",
            title: "三、单次博弈 vs 无限次重复博弈的结局对比",
            speech: "为什么陌生人之间容易互相内卷，而长期合作的死党却能达成默契？我们通过对比表看看博弈次数如何改变最终结局。",
            narrative: "对比**单次匿名博弈**与**长期重复博弈**在信任建立与整体收益上的差异：",
            visualType: "comparison-table",
            tableHtml: `
              <table class="w-full text-left border-collapse text-xs">
                <thead>
                  <tr class="bg-slate-100 text-slate-700 border-b border-slate-200">
                    <th class="py-2.5 px-3 font-bold">博弈情境</th>
                    <th class="py-2.5 px-3 font-bold">占优策略</th>
                    <th class="py-2.5 px-3 font-bold text-indigo-700">最终均衡收益</th>
                    <th class="py-2.5 px-3 font-bold">现实生活映射</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-slate-100 bg-white">
                  <tr>
                    <td class="py-2.5 px-3 font-semibold text-slate-700">单次匿名博弈</td>
                    <td class="py-2.5 px-3 text-rose-600 font-medium">背叛 / 疯狂加码</td>
                    <td class="py-2.5 px-3 font-mono text-rose-600">(6, 6) 低效内卷</td>
                    <td class="py-2.5 px-3 text-slate-600">景区宰客、期末临时突击抢座位</td>
                  </tr>
                  <tr class="bg-indigo-50/40">
                    <td class="py-2.5 px-3 font-bold text-indigo-900">无限次重复博弈 ✅</td>
                    <td class="py-2.5 px-3 text-emerald-700 font-medium">以牙还牙 (Tit-for-Tat)</td>
                    <td class="py-2.5 px-3 font-mono text-emerald-700 font-semibold">(8, 8) 稳定合作</td>
                    <td class="py-2.5 px-3 text-indigo-900">长期项目搭档、行业协会自律公约</td>
                  </tr>
                </tbody>
              </table>
            `
          }
        ],
        quickPrompts: [
          "怎么打破这种大家一起内卷的死局？",
          "“以牙还牙（Tit-for-Tat）”策略具体怎么操作？"
        ],
        interruptAnswers: {
          "怎么打破这种大家一起内卷的死局？": {
            chatReply: "打破内卷死局有两条最有效的路径：第一是**修改游戏规则（机制设计）**，比如老师直接规定“报告上限 2000 字，超出扣分”；第二是**开辟新赛道（增量博弈）**，从在同一个池子里抢排名，转向做出差异化价值。",
            boardTitle: "💡 追问补充板书：破除囚徒困境的 3 把钥匙",
            boardExplain: "当原有矩阵的纳什均衡锁定在 $(6, 6)$ 时，必须通过外部约束或赛道切换改变支付函数 $u_i$：",
            formula: "\\max_{s_i} \\; u_i^{\\text{new}}(s_i) = \\text{Value}(s_i) - \\lambda \\cdot \\mathbb{I}(\\text{无效加班/超字数})"
          },
          "“以牙还牙（Tit-for-Tat）”策略具体怎么操作？": {
            chatReply: "这是博弈论大师阿克塞尔罗德在计算机锦标赛中验证的最强策略，只有两句话：**第一步永远先释放善意选择合作；从第二步开始，完全复制对手上一轮的行为**——对方合作我就合作，对方背叛我就立刻反击，对方改过我就原谅。",
            boardTitle: "💡 追问补充板书：最强合作算法 Tit-for-Tat 演进公式",
            boardExplain: "在第 $t$ 轮博弈中，我的动作 $a_t$ 严格等于对手在上一轮 $t-1$ 的动作 $b_{t-1}$：",
            formula: "a_1 = \\text{Cooperate}, \\qquad a_t = b_{t-1} \\quad (\\forall t \\ge 2)"
          }
        },
        quiz: [
          {
            q: "1. 在“囚徒困境”的纳什均衡状态下，为什么参与者都不愿意单方面停止内卷？",
            options: [
              "因为大家都不知道其他人在做什么",
              "因为只要其他人继续卷，单方面停止内卷的一方收益会变得更差（从 6 降到 4）",
              "因为纳什均衡已经是所有人能拿到的最高分了"
            ],
            answer: 1,
            explanation: "完全正确！在纳什均衡点上，任何单方面的偏离都会导致自身收益受损，因此系统被锁定在低效均衡中。"
          },
          {
            q: "2. 下列哪种做法最能从根本上缓解班级或团队内部的“无效字数内卷”？",
            options: [
              "口头呼吁大家不要熬夜，但依然按字数多少打分",
              "修改考核机制，设定严格的篇幅上限并奖励创新观点",
              "延长提交截止时间"
            ],
            answer: 1,
            explanation: "非常棒！改变支付矩阵的激励规则（机制设计），才是打破囚徒困境的治本之策。"
          }
        ]
      },

      // 课程 3：高效学习法
      learning: {
        title: "高效学习法：费曼技巧与遗忘曲线",
        defaultUnitId: "l2",
        welcomeText: "我正在白板上为你分步拆解<strong>《高效学习法：费曼技巧与遗忘曲线》</strong>。为什么看书划满荧光笔考试还是记不住？随时打断提问，我们用科学公式拆解高效学习！",
        units: [
          { id: "l1", title: "1. 虚假熟练度：为什么重读课本没用", completed: true, stages: { lecture: true, learn: true, practice: true, test: true } },
          { id: "l2", title: "2. 艾宾浩斯遗忘曲线与费曼输出闭环", completed: false, stages: { lecture: true, learn: false, practice: false, test: false } },
          { id: "l3", title: "3. 主动回忆 (Active Recall) 实战技巧", completed: false, stages: { lecture: false, learn: false, practice: false, test: false } },
          { id: "l4", title: "4. 间隔重复算法与考前冲刺排期", completed: false, stages: { lecture: false, learn: false, practice: false, test: false } },
          { id: "l5", title: "5. 搭建个人终身知识库系统", completed: false, stages: { lecture: false, learn: false, practice: false, test: false } }
        ],
        steps: [
          {
            stepNumber: 1,
            tag: "板书 01 · 艾宾浩斯遗忘曲线指数模型",
            title: "一、大脑如何遗忘？记忆留存率的指数衰减公式",
            speech: "我们首先看德国心理学家艾宾浩斯发现的记忆留存公式 R 等于 e 的负 t 除以 S 次方。刚学完新知识时，记忆强度 S 很小，24 小时内就会遗忘超过 60%。只有通过主动提取复习，才能把分母上的记忆稳定性 S 不断放大。",
            narrative: "记忆留存率 $R$ 随时间 $t$ 呈指数级衰减，而决定遗忘速度的关键参数是**记忆稳定性 $S$（Stability）**：",
            formula: "R(t) = e^{-\\frac{t}{S}} \\qquad \\text{（每次主动回忆复习，都会使稳定性 } S \\text{ 成倍增长）}",
            visualType: "formula-callout",
            calloutLabel: "Ebbinghaus Memory Retention Curve",
            calloutText: "核心结论：单纯反复看笔记只能微弱提升 $S$；只有合上书本强迫大脑检索（主动回忆 + 费曼输出），才能让遗忘曲线显著变平缓。"
          },
          {
            stepNumber: 2,
            tag: "板书 02 · 费曼学习法四步闭环图解",
            title: "二、费曼技巧：用“教给外行”倒逼真正理解",
            speech: "诺贝尔物理学奖得主理查德·费曼提出了一个极简的四步学习闭环：选定概念、模拟教给一个 12 岁的孩子、卡壳时立刻回溯原书、最后用极简类比重写笔记。凡是你讲不明白的地方，就是你还没真正懂的地方。",
            narrative: "费曼学习法的本质是将**被动输入**转化为**高强度的结构化输出检测**：",
            visualType: "custom-diagram",
            diagramHtml: `
              <div class="mt-4 bg-slate-50 p-4 rounded-xl border border-slate-200/80">
                <div class="text-[11px] font-bold text-slate-500 uppercase mb-3">Feynman Technique · 四步深度内化闭环</div>
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                  <div class="p-3 rounded-xl bg-white border border-indigo-200 shadow-2xs flex items-start gap-2.5">
                    <span class="w-6 h-6 rounded-lg bg-indigo-600 text-white font-bold flex items-center justify-center shrink-0">1</span>
                    <div>
                      <div class="font-bold text-slate-900">确立目标概念 (Concept)</div>
                      <p class="text-[11px] text-slate-500 mt-0.5">在白纸顶部写下今天要攻克的知识点名称</p>
                    </div>
                  </div>

                  <div class="p-3 rounded-xl bg-white border border-emerald-200 shadow-2xs flex items-start gap-2.5">
                    <span class="w-6 h-6 rounded-lg bg-emerald-600 text-white font-bold flex items-center justify-center shrink-0">2</span>
                    <div>
                      <div class="font-bold text-slate-900">向外行开口讲授 (Teach)</div>
                      <p class="text-[11px] text-slate-500 mt-0.5">假设听众是小学生，禁止堆砌专业黑话</p>
                    </div>
                  </div>

                  <div class="p-3 rounded-xl bg-white border border-amber-200 shadow-2xs flex items-start gap-2.5">
                    <span class="w-6 h-6 rounded-lg bg-amber-500 text-white font-bold flex items-center justify-center shrink-0">3</span>
                    <div>
                      <div class="font-bold text-slate-900">卡壳处回溯源码 (Review)</div>
                      <p class="text-[11px] text-slate-500 mt-0.5">讲不顺的地方精准暴露知识盲区，立刻重学</p>
                    </div>
                  </div>

                  <div class="p-3 rounded-xl bg-white border border-violet-200 shadow-2xs flex items-start gap-2.5">
                    <span class="w-6 h-6 rounded-lg bg-violet-600 text-white font-bold flex items-center justify-center shrink-0">4</span>
                    <div>
                      <div class="font-bold text-slate-900">极简类比与重构 (Simplify)</div>
                      <p class="text-[11px] text-slate-500 mt-0.5">提炼成生活比喻与一张白板架构图存入长期记忆</p>
                    </div>
                  </div>
                </div>
              </div>
            `
          },
          {
            stepNumber: 3,
            tag: "板书 03 · 被动输入 vs 主动费曼输出效率对比",
            title: "三、为什么“划重点+抄笔记”是最耗时的低效学习？",
            speech: "最后我们用认知科学实验数据对比几种常见学习方法的两周留存率。可以看到，单纯听讲和划重点留存率不到 20%，而结合费曼讲授与间隔测试，留存率可以跃升至 85% 以上。",
            narrative: "对比不同学习策略在**认知负荷、时间投入与两周后长期留存率**上的真实表现：",
            visualType: "comparison-table",
            tableHtml: `
              <table class="w-full text-left border-collapse text-xs">
                <thead>
                  <tr class="bg-slate-100 text-slate-700 border-b border-slate-200">
                    <th class="py-2.5 px-3 font-bold">学习方式</th>
                    <th class="py-2.5 px-3 font-bold">大脑参与度</th>
                    <th class="py-2.5 px-3 font-bold text-indigo-700">两周后知识留存率</th>
                    <th class="py-2.5 px-3 font-bold">典型表现</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-slate-100 bg-white">
                  <tr>
                    <td class="py-2.5 px-3 font-semibold text-slate-700">反复重读 / 荧光笔划重点</td>
                    <td class="py-2.5 px-3 text-slate-500">低（识别幻觉）</td>
                    <td class="py-2.5 px-3 font-mono text-rose-600">~15% - 20%</td>
                    <td class="py-2.5 px-3 text-slate-600">看着全眼熟，合上书本写不出</td>
                  </tr>
                  <tr>
                    <td class="py-2.5 px-3 font-semibold text-slate-700">合书默写 / 自我测验</td>
                    <td class="py-2.5 px-3 text-amber-700 font-medium">高（主动提取）</td>
                    <td class="py-2.5 px-3 font-mono text-amber-600 font-semibold">~65% - 75%</td>
                    <td class="py-2.5 px-3 text-slate-600">有点费脑子，但记忆稳定性大幅增强</td>
                  </tr>
                  <tr class="bg-indigo-50/40">
                    <td class="py-2.5 px-3 font-bold text-indigo-900">费曼输出 + 间隔复习 ✅</td>
                    <td class="py-2.5 px-3 text-emerald-700 font-semibold">极高（重构+讲授）</td>
                    <td class="py-2.5 px-3 font-mono text-emerald-700 font-semibold">~85% - 90%</td>
                    <td class="py-2.5 px-3 text-indigo-900 font-medium">真正内化，能用白话讲透并迁移应用</td>
                  </tr>
                </tbody>
              </table>
            `
          }
        ],
        quickPrompts: [
          "复习时间不够时，间隔多久复习性价比最高？",
          "自己一个人学习时，没有听众怎么练费曼技巧？"
        ],
        interruptAnswers: {
          "复习时间不够时，间隔多久复习性价比最高？": {
            chatReply: "认知科学研究发现，**“快要忘掉但还没完全忘光”的那一刻（留存率降到 80% 左右）**复习性价比最高！具体推荐采用 **1 - 3 - 7 - 21 天扩展间隔法**：学完当天晚上花 5 分钟合书回忆，第 3 天、第 7 天、第 21 天各快速自测一次即可。",
            boardTitle: "💡 追问补充板书：黄金复习时间点（扩展间隔法）",
            boardExplain: "每次在遗忘临界点 $R(t) \\approx 0.8$ 进行主动回忆，下次遗忘所需时间就会呈倍数拉长：",
            formula: "\\Delta t_k = \\Delta t_{k-1} \\times 2.2 \\quad \\Longrightarrow \\quad \\text{第 } 1\\text{天} \\rightarrow 3\\text{天} \\rightarrow 7\\text{天} \\rightarrow 16\\text{天}"
          },
          "自己一个人学习时，没有听众怎么练费曼技巧？": {
            chatReply: "完全不需要真人听众！最推荐两种零门槛做法：第一是**“小黄鸭调试法”**，对着桌上的水杯或录音笔自言自语讲 3 分钟；第二就是**直接像现在这样把 AI 当成学生**，你来给 AI 讲一遍，让 AI 挑出你逻辑跳跃的地方！",
            boardTitle: "💡 追问补充板书：单人自学的“反向费曼提示词”公式",
            boardExplain: "你可以把大语言模型变成你的费曼检验官，输入以下结构化指令进行自测：",
            formula: "\\text{Prompt} = \\text{“我用白话向你解释 [概念]，请你扮演外行不断追问我没讲清的漏洞”}"
          }
        },
        quiz: [
          {
            q: "1. 根据费曼学习法，当你向别人讲解某个概念突然“卡壳”时，说明了什么？",
            options: [
              "说明你口才不好，应该背诵标准定义",
              "精准暴露了你对该知识点的理解盲区，应立刻回到原资料针对性重学",
              "说明这个知识点太难，应该直接跳过"
            ],
            answer: 1,
            explanation: "完全正确！“卡壳”正是费曼技巧最有价值的信号，它帮你把时间精准花在真正没懂的地方。"
          },
          {
            q: "2. 为什么说在“快要遗忘时”进行一次合书自测，比刚学完立刻重读三遍效果更好？",
            options: [
              "因为提取难度（必要难度）越高，大脑重构神经连接后带来的记忆稳定性 S 增长越显著",
              "因为重读三遍会让人产生视觉疲劳",
              "因为艾宾浩斯曲线只对合书自测有效"
            ],
            answer: 0,
            explanation: "完全正确！认知心理学称之为“必要难度（Desirable Difficulty）”，适度的提取阻力能极大加固长期记忆。"
          }
        ]
      }
    };

    // ---------------------------------------------------------
    // 2. 全局应用状态
    // ---------------------------------------------------------
    let appState = {
      currentCourseKey: "economics",
      activeUnitId: "e2",
      activeStage: "lecture", // lecture | learn | practice | test
      steps: [...UNIVERSAL_COURSES.economics.steps],
      renderedStepCount: 0,
      isPlaying: true,
      isInterrupted: false,
      playbackTimer: null,
      ttsEnabled: false,
      ttsRate: 1.25,

    };

    // ---------------------------------------------------------
    // 3. 初始化与生命周期
    // ---------------------------------------------------------
    

    // 更新顶部学习状态机高亮（保留旧内部调用名，避免已有插件脚本失效）
    function setREAState(activeState) {
      const states = ["reason", "execute", "adapt"];
      const labels = {
        reason: "Reason: 课程规划",
        execute: "Execute: 分步板书",
        adapt: "Adapt: 打断响应"
      };
      const colors = {
        reason: { bg: "bg-violet-50", text: "text-violet-700", border: "border-violet-200", dot: "bg-violet-600 text-violet-600" },
        execute: { bg: "bg-indigo-50", text: "text-indigo-700", border: "border-indigo-200", dot: "bg-indigo-600 text-indigo-600" },
        adapt: { bg: "bg-amber-50", text: "text-amber-700", border: "border-amber-200", dot: "bg-amber-500 text-amber-500" }
      };

      states.forEach(st => {
        const el = document.getElementById(`state-${st}`);
        if (!el) return;
        if (st === activeState) {
          const c = colors[st];
          el.className = `state-pill flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold transition-all shadow-2xs border ${c.bg} ${c.text} ${c.border}`;
          el.innerHTML = `<span class="relative w-2 h-2 rounded-full ${c.dot} status-pulse"></span><span>${labels[st]}</span>`;
        } else {
          el.className = "state-pill flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-medium transition-all text-slate-500";
          el.innerHTML = `<span class="w-2 h-2 rounded-full bg-slate-300"></span><span>${labels[st]}</span>`;
        }
      });
    }

    // ---------------------------------------------------------
    // 4. 左侧课程路径渲染与普适课程切换 (Craft Courses / Reason)
    // ---------------------------------------------------------
    function renderCourseOutline() {
      const course = UNIVERSAL_COURSES[appState.currentCourseKey];
      const container = document.getElementById("courseOutlineContainer");
      container.innerHTML = "";
      if (course.chapters && typeof renderChapterOutline === "function") {
        renderChapterOutline(course);
        return;
      }

      let totalStages = 0;
      let doneStages = 0;

      course.units.forEach((unit,unitIndex) => {
        const isCurrentUnit = unit.id === appState.activeUnitId;
        const stageKeys = ["lecture", "learn", "practice", "test"];
        const stageNames = { lecture: "Lecture", learn: "Learn", practice: "Practice", test: "Test" };
        const stageIcons = { lecture: "presentation", learn: "book-open", practice: "pen-tool", test: "check-circle-2" };

        stageKeys.forEach(k => {
          totalStages++;
          if (unit.stages[k]) doneStages++;
        });

        const unitCard = document.createElement("div");
        unitCard.dataset.current = String(isCurrentUnit);
        unitCard.dataset.lesson = unit.id;
        unitCard.className = `rounded-xl border transition-all ${
          isCurrentUnit 
            ? "border-indigo-300 bg-indigo-50/40 shadow-2xs" 
            : "border-slate-200/80 bg-white hover:border-slate-300"
        }`;

        unitCard.innerHTML = `
          <div tabindex="0" role="button" onkeydown="if(event.key==='Enter' || event.key===' '){event.preventDefault();this.click()}" onclick="selectUnit('${unit.id}')" class="p-3 flex items-center justify-between cursor-pointer">
            <div class="flex items-center gap-2 min-w-0">
              <span class="w-5 h-5 rounded-md flex items-center justify-center text-[11px] font-bold shrink-0 ${
                unit.completed 
                  ? "bg-emerald-100 text-emerald-700" 
                  : isCurrentUnit 
                    ? "bg-indigo-600 text-white" 
                    : "bg-slate-100 text-slate-600"
              }">
                ${unit.completed ? "✓" : String(unitIndex + 1).padStart(2, "0")}
              </span>
              <span class="text-xs font-semibold truncate ${isCurrentUnit ? "text-indigo-950" : "text-slate-700"}">
                ${unit.title.replace(/^\d+(?:\.\s+|、\s*)/, "")}
              </span>
            </div>
            <i data-lucide="${isCurrentUnit ? 'chevron-down' : 'chevron-right'}" class="w-3.5 h-3.5 text-slate-400 shrink-0"></i>
          </div>

          ${isCurrentUnit ? `
            <div class="px-3 pb-3 pt-1 grid grid-cols-2 gap-1.5 border-t border-indigo-100/80">
              ${stageKeys.map(sk => {
                const isStageActive = isCurrentUnit && appState.activeStage === sk;
                const isDone = unit.stages[sk];
                return `
                  <button onclick="switchStage('${sk}')" class="flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[11px] font-medium transition-all cursor-pointer ${
                    isStageActive 
                      ? "bg-indigo-600 text-white shadow-2xs" 
                      : "bg-white hover:bg-indigo-50 text-slate-700 border border-slate-200/70"
                  }">
                    <span class="flex items-center gap-1.5">
                      <i data-lucide="${stageIcons[sk]}" class="w-3 h-3"></i>
                      <span>${stageNames[sk]}</span>
                    </span>
                    <span class="w-1.5 h-1.5 rounded-full ${isStageActive ? 'bg-white' : isDone ? 'bg-emerald-500' : 'bg-slate-300'}"></span>
                  </button>
                `;
              }).join("")}
            </div>
          ` : ""}
        `;
        container.appendChild(unitCard);
      });

      const pct = Math.round((doneStages / Math.max(1, totalStages)) * 100);
      document.getElementById("courseProgressText").textContent = `掌握度 ${pct}%`;
      document.getElementById("courseProgressBar").style.width = `${pct}%`;
      lucide.createIcons();
    }

    function updatePresetPillStyles(activeKey) {
      ["economics", "gametheory", "learning"].forEach(k => {
        const btn = document.getElementById(`pill-${k}`);
        if (!btn) return;
        if (k === activeKey) {
          btn.className = "px-2 py-1.5 rounded-xl text-[11px] font-semibold bg-indigo-600 text-white shadow-2xs transition-all cursor-pointer truncate";
        } else {
          btn.className = "px-2 py-1.5 rounded-xl text-[11px] font-medium bg-white text-slate-600 border border-slate-200 hover:bg-slate-100 transition-all cursor-pointer truncate";
        }
      });
    }

    function switchPresetCourse(key) {
      appState.currentCourseKey = key;
      const course = UNIVERSAL_COURSES[key];
      document.getElementById("topicInput").value = course.title;
      updatePresetPillStyles(key);

      // 重置右侧聊天引导与快捷提问气泡
      document.getElementById("chatHistoryList").innerHTML = `
        <div class="bg-indigo-50/70 border border-indigo-100 rounded-xl p-3 text-xs text-slate-700 leading-relaxed">
          <div class="font-semibold text-indigo-800 mb-1 flex items-center gap-1.5">
            <i data-lucide="bot" class="w-3.5 h-3.5"></i>
            <span>1对1 AI 导师已就绪</span>
          </div>
          <span>${course.welcomeText}</span>
        </div>
      `;
      renderQuickPrompts();

      const targetUnitId = course.defaultUnitId || course.units[0].id;
      selectUnit(targetUnitId);
      showToast(`已切换示范课：《${course.title}》`);
    }

    function renderQuickPrompts() {
      const course = UNIVERSAL_COURSES[appState.currentCourseKey];
      const container = document.getElementById("quickPromptsContainer");
      const prompts = course.quickPrompts || [
        "能举一个生活里更直白的例子吗？",
        "这个原理在实际决策中最容易踩的坑是什么？"
      ];

      container.innerHTML = prompts.map((q, idx) => `
        <button onclick="triggerQuickInterrupt('${q.replace(/'/g, "\\'")}')" class="text-left text-xs px-2.5 py-1.5 rounded-lg ${idx === 0 ? 'bg-amber-50/80 hover:bg-amber-100/80 text-amber-900 border border-amber-200/70' : 'bg-slate-100 hover:bg-slate-200/70 text-slate-700 border border-slate-200/70'} transition-colors truncate cursor-pointer">
          ✋ “${q}”
        </button>
      `).join("");
    }

    function selectUnit(unitId) {
      appState.activeUnitId = unitId;
      const course = UNIVERSAL_COURSES[appState.currentCourseKey];
      const unit = course.units.find(u => u.id === unitId);
      if (unit) {
        document.getElementById("lessonTitle").textContent = `第 ${unit.title}`;
        if (unitId === course.defaultUnitId && course.steps) {
          appState.steps = [...course.steps];
        } else {
          appState.steps = generateDynamicUnitSteps(unit.title);
        }
        switchStage("lecture");
        replayBoard();
      }
      renderCourseOutline();
    }

    // 模拟或调用真实 API 生成任意新课程路径 (Reason 阶段)
    function startBoardPlayback() {
      clearInterval(appState.playbackTimer);
      appState.isPlaying = true;
      updatePlayPauseUI();

      if (appState.renderedStepCount === 0) {
        renderNextBoardStep();
      }

      appState.playbackTimer = setInterval(() => {
        if (!appState.isPlaying || appState.isInterrupted) return;
        if (appState.renderedStepCount < appState.steps.length) {
          renderNextBoardStep();
        } else {
          clearInterval(appState.playbackTimer);
          appState.isPlaying = false;
          updatePlayPauseUI();
          markCurrentStageDone();
        }
      }, 4500);
    }

    function renderNextBoardStep() {
      if (appState.renderedStepCount >= appState.steps.length) {
        showToast("本节核心板书已全部演示完毕，可随时追问或进入 Practice 练习！");
        return;
      }

      const step = appState.steps[appState.renderedStepCount];
      appState.renderedStepCount++;
      updateStepIndicator();

      const board = document.getElementById("whiteboardContent");
      const card = document.createElement("div");
      card.className = "board-block-enter bg-white/95 backdrop-blur-xs rounded-2xl border border-slate-200/90 shadow-sm p-5 sm:p-6 relative overflow-hidden";

      let visualHtml = "";
      if (step.visualType === "pdf-figure") {
        visualHtml = step.figureHtml || "";
      } else if (step.visualType === "formula-callout") {
        visualHtml = `
          <div class="my-4 p-4 rounded-xl bg-slate-900 text-slate-50 shadow-inner overflow-x-auto">
            <div class="text-[10px] font-mono uppercase tracking-wider text-indigo-300 mb-1">${step.calloutLabel || "Core Mathematical Formulation"}</div>
            <div class="board-formula text-base sm:text-lg text-center py-1">$$${REAMath.normalizeFormula(step.formula)}$$</div>
          </div>
          ${step.hideRepeatedCallout ? "" : `<div class="flex items-start gap-2.5 p-3.5 rounded-xl bg-indigo-50/80 border border-indigo-100 text-xs text-indigo-950 leading-relaxed">
            <i data-lucide="lightbulb" class="w-4 h-4 text-indigo-600 shrink-0 mt-0.5"></i>
            <span>${formatInlineMarkdown(step.calloutText)}</span>
          </div>`}
        `;
      } else if (step.visualType === "custom-diagram") {
        visualHtml = step.diagramHtml || "";
      } else if (step.visualType === "comparison-table") {
        visualHtml = `
          <div class="mt-4 overflow-x-auto rounded-xl border border-slate-200">
            ${step.tableHtml || ""}
          </div>
        `;
      }

      card.innerHTML = `
        <div class="sky-step">
          ${step.lessonNumber ? '<span>第 ' + String(step.lessonNumber).padStart(2,'0') + ' 讲</span>' : ''}
          <span>${step.tag} / ${String(appState.steps.length).padStart(2,'0')}</span>
        </div>
        <h3 class="text-base sm:text-lg font-bold text-slate-900 mb-2">${step.title}</h3>
        <p id="typewriter-target-${step.stepNumber}" class="text-xs sm:text-sm text-slate-600 leading-relaxed whitespace-pre-wrap typing-cursor"></p>
        ${step.points?.length ? '<ol class="sky-points">' + step.points.map(point => '<li><div>' + formatInlineMarkdown(point) + '</div></li>').join("") + '</ol>' : ""}
        <div id="visual-container-${step.stepNumber}" class="opacity-0 transition-opacity duration-500">
          ${visualHtml}
        </div>
        ${step.trailingNarrative ? `<p id="trailing-target-${step.stepNumber}" class="text-xs sm:text-sm text-slate-600 leading-relaxed whitespace-pre-wrap"></p>` : ""}
        ${step.researchEvidenceHtml || ""}
        <button type="button" class="sky-ask" onclick="Sky.ask(${Number(step.stepNumber)})"><i data-lucide="message-circle"></i>就此提问</button>
      `;

      board.appendChild(card);
      lucide.createIcons();

      const textEl = document.getElementById(`typewriter-target-${step.stepNumber}`);
      const visEl = document.getElementById(`visual-container-${step.stepNumber}`);
      typewriteText(textEl, step.narrative, () => {
        textEl.classList.remove("typing-cursor");
        visEl.classList.remove("opacity-0");
        renderMathInContainer(card);
        const trailingEl = document.getElementById(`trailing-target-${step.stepNumber}`);
        const finishStep = () => {
          renderMathInContainer(card);
          if (card !== board.lastElementChild) return;
          const scroll = document.getElementById("whiteboardScrollArea");
          if (card.offsetHeight >= scroll.clientHeight) card.scrollIntoView({block:"start", behavior:"smooth"});
          else scrollToBoardBottom();
        };
        if (trailingEl) typewriteText(trailingEl, step.trailingNarrative || "", finishStep);
        else finishStep();
      });

      if (appState.ttsEnabled && step.speech) {
        speakText(step.speech);
      }
    }

    function typewriteText(element, rawText, onComplete) {
      let i = 0;
      const speed = 16;
      function tick() {
        if(!element.isConnected)return;
        if (i <= rawText.length) {
          element.innerHTML = formatInlineMarkdown(rawText.slice(0, i));
          i += 2;
          setTimeout(tick, speed);
        } else {
          element.innerHTML = formatInlineMarkdown(rawText);
          if (onComplete) onComplete();
        }
      }
      tick();
    }

    function formatInlineMarkdown(str) {
      if (!str) return "";
      return str
        .replace(/\*\*(.*?)\*\*/g, '<strong class="text-slate-900 font-semibold">$1</strong>')
        .replace(/`(.*?)`/g, '<code class="px-1.5 py-0.5 rounded bg-slate-100 font-mono text-indigo-700 text-[11px]">$1</code>');
    }

    function renderMathInContainer(el) {
      if (window.renderMathInElement) {
        try {
          for (const box of el.querySelectorAll(".board-formula")) {
            if (box.childElementCount) continue;
            const raw = box.textContent.trim();
            // KaTeX treats full-width operators as text without break points.
            // Only normalize plain expressions, never commands such as \; or \text.
            if (!/^\$\$[^\\{}$]+\$\$$/.test(raw)) continue;
            const expression = raw.slice(2, -2).replace(/[＝＋－＜＞]/g, c => c.normalize("NFKC"));
            let depth = 0, start = 0;
            const equations = [];
            for (let i = 0; i < expression.length; i++) {
              const c = expression[i];
              if ("(（[【".includes(c)) depth++;
              if (")）]】".includes(c)) depth--;
              if (depth === 0 && "；;，".includes(c)) {
                equations.push(expression.slice(start, i).trim());
                start = i + 1;
              }
            }
            equations.push(expression.slice(start).trim());
            const lines = depth === 0 && equations.every(s => s.includes("=")) ? equations : [expression];
            box.textContent = lines.map(s => "$$" + s + "$$").join("\n");
          }
          renderMathInElement(el, {
            delimiters: [
              { left: "\\[", right: "\\]", display: true },
              { left: "\\(", right: "\\)", display: false },
              { left: "$$", right: "$$", display: true },
              { left: "$", right: "$", display: false }
            ],
            throwOnError: false
          });
        } catch (e) {}
      }
    }

    function scrollToBoardBottom() {
      const scrollArea = document.getElementById("whiteboardScrollArea");
      scrollArea.scrollTo({ top: scrollArea.scrollHeight, behavior: "smooth" });
    }

    function togglePlayPause() {
      if (appState.isInterrupted) {
        resumeMainLecture();
        return;
      }
      appState.isPlaying = !appState.isPlaying;
      updatePlayPauseUI();
      if (appState.isPlaying) {
        if (appState.renderedStepCount >= appState.steps.length) {
          replayBoard();
        } else {
          startBoardPlayback();
        }
      } else {
        clearInterval(appState.playbackTimer);
        window.speechSynthesis && window.speechSynthesis.cancel();
      }
    }

    function updatePlayPauseUI() {
      const icon = document.getElementById("playPauseIcon");
      const text = document.getElementById("playPauseText");
      if (appState.isPlaying && !appState.isInterrupted) {
        icon.setAttribute("data-lucide", "pause");
        text.textContent = "暂停讲解";
      } else {
        icon.setAttribute("data-lucide", "play");
        text.textContent = "继续讲解";
      }
      lucide.createIcons();
    }

    function stepForwardBoard() {
      if (appState.isInterrupted) {
        resumeMainLecture();
      }
      renderNextBoardStep();
    }

    function replayBoard() {
      clearInterval(appState.playbackTimer);
      window.speechSynthesis && window.speechSynthesis.cancel();
      appState.renderedStepCount = 0;
      appState.isInterrupted = false;
      document.getElementById("interruptBanner").classList.add("hidden");
      document.getElementById("whiteboardContent").innerHTML = "";
      setREAState("execute");
      startBoardPlayback();
    }

    function updateStepIndicator() {
      document.getElementById("stepIndicator").textContent = `板书进度 ${appState.renderedStepCount} / ${appState.steps.length}`;
    }

    // ---------------------------------------------------------
    // 6. 随时打断追问机制 (Adapt Loop)
    // ---------------------------------------------------------
    function triggerQuickInterrupt(questionText) {
      document.getElementById("interruptInput").value = questionText;
      handleInterruptSubmit(new Event("submit"));
    }

    function insertAdaptBoardBlock(question, replyObj) {
      const board = document.getElementById("whiteboardContent");
      const block = document.createElement("div");
      block.className = "board-block-enter rounded-2xl border-2 border-amber-300 bg-gradient-to-br from-amber-50/95 to-orange-50/60 shadow-sm p-5 sm:p-6 relative";

      block.innerHTML = `
        <div class="flex flex-wrap items-center justify-between gap-2 mb-2.5">
          <span class="inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-amber-500 text-white">
            <i data-lucide="corner-down-right" class="w-3 h-3"></i>
            ADAPT · 课堂打断补充板书
          </span>
          <span class="text-[11px] font-medium text-amber-800">针对提问：“${question.slice(0, 22)}${question.length > 22 ? '...' : ''}”</span>
        </div>

        <h4 class="text-base font-bold text-slate-900 mb-2">${replyObj.boardTitle}</h4>
        <p class="text-xs sm:text-sm text-slate-700 leading-relaxed mb-3">${formatInlineMarkdown(replyObj.boardExplain)}</p>

        ${replyObj.formula ? `
          <div class="board-formula p-3.5 rounded-xl bg-white/90 border border-amber-200/80 text-slate-900 overflow-x-auto text-center">
            $$${REAMath.normalizeFormula(replyObj.formula)}$$
          </div>
        ` : ""}

        <div class="mt-4 pt-3 border-t border-amber-200/60 flex items-center justify-between">
          <span class="text-[11px] text-amber-800">已结合当前板书完成解答</span>
          <button onclick="resumeMainLecture()" class="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold flex items-center gap-1 shadow-2xs transition-colors cursor-pointer">
            <span>继续原课程讲解</span>
            <i data-lucide="play" class="w-3 h-3 fill-current"></i>
          </button>
        </div>
      `;

      board.appendChild(block);
      lucide.createIcons();
      renderMathInContainer(block);
      scrollToBoardBottom();
    }

    function resumeMainLecture() {
      appState.isInterrupted = false;
      document.getElementById("interruptBanner").classList.add("hidden");
      setREAState("execute");
      
      if (appState.renderedStepCount < appState.steps.length) {
        showToast("已恢复主线课程讲解 ▶");
        startBoardPlayback();
      } else {
        appState.isPlaying = false;
        updatePlayPauseUI();
        showToast("主线板书已全部讲完，你可以切换至 Practice 进行随堂测验！");
      }
    }

    function appendChatMessage(role, text, isLoading = false) {
      const list = document.getElementById("chatHistoryList");
      const id = "msg_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6);
      const div = document.createElement("div");

      if (role === "user") {
        div.className = "flex justify-end";
        div.innerHTML = `
          <div class="max-w-[85%] rounded-2xl rounded-tr-sm bg-amber-500 text-white px-3.5 py-2.5 text-xs shadow-2xs leading-relaxed">
            <div class="text-[10px] font-bold opacity-85 mb-0.5 flex items-center gap-1">
              <i data-lucide="hand" class="w-3 h-3"></i> 举手打断追问
            </div>
            <div>${text}</div>
          </div>
        `;
      } else {
        div.id = id;
        div.className = "flex justify-start";
        div.innerHTML = `
          <div class="max-w-[90%] rounded-2xl rounded-tl-sm bg-white border border-slate-200 text-slate-700 px-3.5 py-2.5 text-xs shadow-2xs leading-relaxed">
            <div class="text-[10px] font-bold text-indigo-600 mb-1 flex items-center gap-1">
              <i data-lucide="sparkles" class="w-3 h-3"></i> AI 老师响应
            </div>
            <div class="msg-body ${isLoading ? 'text-slate-400 italic' : ''}">${formatInlineMarkdown(text)}</div>
          </div>
        `;
      }

      list.appendChild(div);
      lucide.createIcons();
      renderMathInContainer(div);
      list.scrollTo({ top: list.scrollHeight, behavior: "smooth" });
      return id;
    }

    function updateChatMessage(id, newText) {
      const el = document.getElementById(id);
      if (!el) return;
      const body = el.querySelector(".msg-body");
      if (body) {
        body.classList.remove("text-slate-400", "italic");
        body.innerHTML = formatInlineMarkdown(newText);
        renderMathInContainer(el);
      }
      const list = document.getElementById("chatHistoryList");
      list.scrollTo({ top: list.scrollHeight, behavior: "smooth" });
    }

    // ---------------------------------------------------------
    // 7. Practice & Test 阶段切换与随堂测验
    // ---------------------------------------------------------
    function switchStage(stage) {
      appState.activeStage = stage;
      renderCourseOutline();

      const wbScroll = document.getElementById("whiteboardScrollArea");
      const wbCtrl = document.getElementById("whiteboardControls");
      const quizArea = document.getElementById("quizArea");
      const badge = document.getElementById("stageBadge");

      if (stage === "practice" || stage === "test") {
        clearInterval(appState.playbackTimer);
        appState.isPlaying = false;
        updatePlayPauseUI();

        wbScroll.classList.add("hidden");
        wbCtrl.classList.add("hidden");
        quizArea.classList.remove("hidden");

        badge.textContent = stage === "practice" ? "PRACTICE · 互动练习" : "TEST · 单元测试";
        document.getElementById("quizTag").textContent = stage === "practice" ? "PRACTICE · 随堂巩固练习" : "TEST · 单元掌握度测评";
        renderQuiz();
      } else {
        quizArea.classList.add("hidden");
        wbScroll.classList.remove("hidden");
        wbCtrl.classList.remove("hidden");
        badge.textContent = stage === "learn" ? "LEARN · 深度拆解" : "LECTURE · 白板讲解";
      }
    }

    function renderQuiz() {
      const course = UNIVERSAL_COURSES[appState.currentCourseKey];
      const quizList = course.quiz || UNIVERSAL_COURSES.economics.quiz;
      const body = document.getElementById("quizBody");

      body.innerHTML = quizList.map((item, qIdx) => `
        <div class="p-4 rounded-xl bg-slate-50 border border-slate-200/80 space-y-3">
          <p class="text-sm font-semibold text-slate-800">${item.q}</p>
          <div class="space-y-2">
            ${item.options.map((opt, oIdx) => `
              <button onclick="checkQuizAnswer(${qIdx}, ${oIdx}, this)" class="quiz-opt-${qIdx} w-full text-left px-3.5 py-2.5 rounded-xl bg-white border border-slate-200 hover:border-indigo-400 text-xs text-slate-700 transition-all cursor-pointer">
                ${String.fromCharCode(65 + oIdx)}. ${opt}
              </button>
            `).join("")}
          </div>
          <div id="quiz-feedback-${qIdx}" class="hidden text-xs p-3 rounded-lg"></div>
        </div>
      `).join("");
    }

    function checkQuizAnswer(qIdx, selectedIdx, btnEl) {
      const course = UNIVERSAL_COURSES[appState.currentCourseKey];
      const quizList = course.quiz || UNIVERSAL_COURSES.economics.quiz;
      const item = quizList[qIdx];

      const allBtns = document.querySelectorAll(`.quiz-opt-${qIdx}`);
      allBtns.forEach(b => {
        b.classList.remove("border-emerald-500", "bg-emerald-50", "border-rose-400", "bg-rose-50");
      });

      const fb = document.getElementById(`quiz-feedback-${qIdx}`);
      fb.classList.remove("hidden");

      if (selectedIdx === item.answer) {
        btnEl.classList.add("border-emerald-500", "bg-emerald-50", "font-semibold");
        fb.className = "text-xs p-3 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200";
        fb.innerHTML = `✅ <strong>回答正确！</strong> ${item.explanation}`;
        markCurrentStageDone();
      } else {
        btnEl.classList.add("border-rose-400", "bg-rose-50");
        fb.className = "text-xs p-3 rounded-lg bg-rose-50 text-rose-800 border border-rose-200";
        fb.innerHTML = `❌ <strong>再想想看：</strong> 结合刚才白板上的推导逻辑再分析一下选项哦。`;
      }
      renderMathInContainer(fb);
    }

    function markCurrentStageDone() {
      const course = UNIVERSAL_COURSES[appState.currentCourseKey];
      const unit = course.units.find(u => u.id === appState.activeUnitId);
      if (unit) {
        unit.stages[appState.activeStage] = true;
        if (unit.stages.lecture && unit.stages.practice) {
          unit.completed = true;
        }
        renderCourseOutline();
      }
    }

    // ---------------------------------------------------------
    // 8. 语音朗读 (Web Speech API) 与 Markdown 板书导出
    // ---------------------------------------------------------
    function toggleTTS() {
      appState.ttsEnabled = !appState.ttsEnabled;
      const icon = document.getElementById("ttsIcon");
      const text = document.getElementById("ttsText");
      const btn = document.getElementById("ttsBtn");

      if (appState.ttsEnabled) {
        icon.setAttribute("data-lucide", "volume-2");
        icon.className = "w-3.5 h-3.5 text-indigo-600";
        text.textContent = "语音讲解: 开";
        btn.classList.add("border-indigo-300", "bg-indigo-50/60", "text-indigo-700");
        showToast("已开启同步语音讲课（浏览器原生 TTS）");
      } else {
        window.speechSynthesis && window.speechSynthesis.cancel();
        icon.setAttribute("data-lucide", "volume-x");
        icon.className = "w-3.5 h-3.5 text-slate-400";
        text.textContent = "语音讲解: 关";
        btn.classList.remove("border-indigo-300", "bg-indigo-50/60", "text-indigo-700");
      }
      lucide.createIcons();
    }

    function updateTTSRate() {
      appState.ttsRate = parseFloat(document.getElementById("ttsRateSelect").value);
    }

    function speakText(text) {
      if (!("speechSynthesis" in window)) return;
      window.speechSynthesis.cancel();
      const clean = text.replace(/[$*`#]/g, "");
      const utter = new SpeechSynthesisUtterance(clean);
      utter.lang = "zh-CN";
      utter.rate = appState.ttsRate;
      window.speechSynthesis.speak(utter);
    }

    function exportMarkdown() {
      const title = document.getElementById("lessonTitle").textContent;
      let md = `# ${title}\n> 由 SJTUKnow 1对1 AI 老师自动生成板书笔记\n\n---\n\n`;

      appState.steps.slice(0, appState.renderedStepCount).forEach(s => {
        md += `## ${s.title}\n\n${s.narrative}\n\n`;
        if (s.formula) {
          md += `$$\n${s.formula}\n$$\n\n`;
        }
      });

      const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `SJTUKnow_板书笔记_${Date.now()}.md`;
      a.click();
      URL.revokeObjectURL(url);
      showToast("板书笔记已导出为 Markdown 文件！");
    }

    // ---------------------------------------------------------
    // 9. 真实 LLM API 接入配置与调用
    // ---------------------------------------------------------
    function toggleMobileSidebar() {
      const sb = document.getElementById("leftSidebar");
      sb.classList.toggle("-translate-x-full");
    }

    function toggleMobileChat() {
      const rb = document.getElementById("rightSidebar");
      rb.classList.toggle("translate-x-full");
    }

    function showToast(msg) {
      const container = document.getElementById("toastContainer");
      const toast = document.createElement("div");
      toast.className = "px-4 py-2 rounded-xl bg-slate-900/90 text-white text-xs font-medium shadow-lg backdrop-blur-xs transition-all duration-300";
      toast.textContent = msg;
      container.appendChild(toast);
      setTimeout(() => {
        toast.style.opacity = "0";
        toast.style.transform = "translateY(8px)";
        setTimeout(() => toast.remove(), 300);
      }, 2800);
    }
  
